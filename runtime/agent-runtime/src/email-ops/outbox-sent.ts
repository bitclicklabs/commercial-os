/**
 * Closing of the «Bandeja de salida» (tanda 26), driven by the Twenty webhook
 * `outboundEmail.updated` (`.upserted` too). When a record of the runtime's tenant (tenancy rule of
 * the webhooks: an empty `tenantId` is the runtime's, any other is ignored) arrives with
 * `status = SENT` (the App workflow sent it after the commercial approved it):
 *   1. every Task linked to it (TaskTarget `targetOutboundEmailId`) that is still open is set DONE
 *      (a DONE or deleted Task is left alone);
 *   2. audit `email.outbound_sent` (ids only) and the domain event `email.outbound_sent` (ids, the
 *      kind and the recipient DOMAINS, never an address), both once per record: a repeated SENT
 *      (Twenty redelivers, or the record is edited after SENT) finds the audit row and writes
 *      nothing again (the Task step is idempotent anyway and is retried, in case it failed before).
 *
 * The suppression list is NOT checked again here: the record passed it when it was created.
 * Nothing is recorded in `email_sends`: those are the FIRST emails of a hypothesis. A follow-up or a
 * reply sent from the Bandeja reaches the setter metrics only as the copy that Twenty imports from
 * the «Sent» folder of the connected mailbox, like any email sent from the webmail: counted once.
 */
import { and, eq } from 'drizzle-orm';
import { recordAudit } from '../audit/service.js';
import type { Db } from '../db/client.js';
import { auditLog } from '../db/schema.js';
import type { EventPublisher } from '../events/event-bus.js';
import type { TwentyWebhookPayload } from '../evaluations/human-feedback.js';
import { foreignTenantOf, foreignTenantReason } from '../evaluations/twenty-webhook.js';
import { TWENTY_OBJECTS, filterValue, type TwentyClient, type TwentyTask, type TwentyTaskTarget } from '../integrations/twenty/index.js';
import { parseRecipients, recipientDomains } from './recipients.js';

export const OUTBOUND_SENT_ACTION = 'email.outbound_sent';
export const OUTBOUND_SENT_EVENT = 'email.outbound_sent';
export const OUTBOUND_EMAIL_SUBJECT_TYPE = 'outbound_email';

const UPDATE_EVENTS = new Set(['outboundEmail.updated', 'outboundEmail.upserted']);

export type OutboxSentOutcome =
  | { status: 'ignored'; reason: string; foreign_tenant?: string }
  | {
      status: 'processed' | 'deduplicated';
      outboundEmailId: string;
      taskIds: string[];
      tasksClosed: string[];
      /** `twenty_unavailable`: no Twenty client, the Tasks could not be read. */
      tasks: 'checked' | 'twenty_unavailable';
      eventId: string | null;
    }
  | { status: 'error'; outboundEmailId: string; message: string };

export interface OutboxSentOptions {
  defaultTenantId: string;
  twenty?: TwentyClient | undefined;
  events?: EventPublisher | undefined;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim().length > 0 ? v.trim() : null);

/** True for an `outboundEmail` webhook payload (whatever its status). */
export function isOutboundEmailPayload(payload: TwentyWebhookPayload): boolean {
  return (payload.objectMetadata?.nameSingular ?? payload.eventName.split('.')[0]) === 'outboundEmail';
}

/** Closes the open Tasks linked to the record. Throws on Twenty errors. */
async function closeTasks(twenty: TwentyClient, outboundEmailId: string): Promise<{ taskIds: string[]; closed: string[] }> {
  const { records } = await twenty.list<TwentyTaskTarget>(TWENTY_OBJECTS.taskTarget, { filter: `targetOutboundEmailId[eq]:${filterValue(outboundEmailId)}`, limit: 50 });
  const taskIds = [...new Set(records.filter((t) => !t.deletedAt && typeof t.taskId === 'string').map((t) => t.taskId as string))];
  const closed: string[] = [];
  for (const id of taskIds) {
    const task = await twenty.get<TwentyTask>(TWENTY_OBJECTS.task, id, { depth: 0 });
    if (!task || task.deletedAt || task.status === 'DONE') continue;
    await twenty.update<TwentyTask>(TWENTY_OBJECTS.task, id, { status: 'DONE' });
    closed.push(id);
  }
  return { taskIds, closed };
}

export async function processOutboundEmailSent(db: Db, payload: TwentyWebhookPayload, opts: OutboxSentOptions): Promise<OutboxSentOutcome | null> {
  if (!isOutboundEmailPayload(payload)) return null;
  if (!UPDATE_EVENTS.has(payload.eventName)) return { status: 'ignored', reason: `event ${payload.eventName} not handled` };
  const record = payload.record;
  const id = str(record.id);
  if (!id) return { status: 'ignored', reason: 'record has no id' };
  if (record.status !== 'SENT') return { status: 'ignored', reason: `status ${String(record.status ?? 'empty').slice(0, 30)} is not SENT` };
  const foreign = foreignTenantOf(record, opts.defaultTenantId);
  if (foreign !== null) return { status: 'ignored', reason: foreignTenantReason(foreign, opts.defaultTenantId), foreign_tenant: foreign };
  const tenantId = opts.defaultTenantId;

  const [done] = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(and(eq(auditLog.tenantId, tenantId), eq(auditLog.action, OUTBOUND_SENT_ACTION), eq(auditLog.subjectType, OUTBOUND_EMAIL_SUBJECT_TYPE), eq(auditLog.subjectId, id)))
    .limit(1);

  let tasks: { taskIds: string[]; closed: string[] } = { taskIds: [], closed: [] };
  let tasksState: 'checked' | 'twenty_unavailable' = 'twenty_unavailable';
  if (opts.twenty && opts.twenty.isConfigured()) {
    try {
      tasks = await closeTasks(opts.twenty, id);
      tasksState = 'checked';
    } catch (err) {
      return { status: 'error', outboundEmailId: id, message: (err as Error).message.slice(0, 300) };
    }
  }
  if (done) return { status: 'deduplicated', outboundEmailId: id, taskIds: tasks.taskIds, tasksClosed: tasks.closed, tasks: tasksState, eventId: null };

  const kind = str(record.kind);
  const sentAt = str(record.sentAt) ?? str(record.updatedAt) ?? payload.eventDate ?? new Date().toISOString();
  const rel = {
    company_id: str(record.companyId),
    person_id: str(record.personId),
    opportunity_id: str(record.opportunityId),
    hypothesis_id: str(record.commercialHypothesisId),
  };
  let eventId: string | null = null;
  if (opts.events) {
    try {
      const published = await opts.events.publish({
        tenantId,
        type: OUTBOUND_SENT_EVENT,
        correlationId: `outbound_email:${id}`,
        producer: 'agent-runtime',
        occurredAt: Number.isNaN(Date.parse(sentAt)) ? new Date() : new Date(sentAt),
        idempotencyKey: `evt:${OUTBOUND_SENT_EVENT}:${id}`,
        data: {
          outboundEmailId: id,
          kind,
          // Domains only, never addresses (same rule as the other email.* events).
          toDomains: recipientDomains(parseRecipients(record.emailTo).valid),
          companyId: rel.company_id,
          personId: rel.person_id,
          opportunityId: rel.opportunity_id,
          hypothesisId: rel.hypothesis_id,
          taskIds: tasks.taskIds,
          tasksClosed: tasks.closed,
          sentAt,
        },
      });
      eventId = published.event.id;
    } catch {
      eventId = null;
    }
  }
  await recordAudit(db, {
    tenantId,
    actor: 'system',
    actorLabel: 'twenty-webhook',
    action: OUTBOUND_SENT_ACTION,
    subjectType: OUTBOUND_EMAIL_SUBJECT_TYPE,
    subjectId: id,
    method: 'WEBHOOK',
    route: 'POST /webhooks/twenty',
    result: 'ok',
    statusCode: 200,
    payload: { outbound_email_id: id, kind, ...rel, task_ids: tasks.taskIds, tasks_closed: tasks.closed, tasks: tasksState, event_id: eventId, sent_at: sentAt, twenty_webhook_id: payload.webhookId ?? null },
  });
  return { status: 'processed', outboundEmailId: id, taskIds: tasks.taskIds, tasksClosed: tasks.closed, tasks: tasksState, eventId };
}
