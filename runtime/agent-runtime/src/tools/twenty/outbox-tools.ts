/**
 * «Bandeja de salida» tools (tanda 26, src/crm/outbox.ts). Neither can send anything: the App
 * workflow sends a record only after the commercial approves it with a click.
 *
 * - `prepare_outbox_draft` (LOW_WRITE): the `outboundEmail` (DRAFT) of a draft that already is in
 *   a Task, linked to it, plus one line in the Task body. Never for a suppressed recipient (fails
 *   closed when the list cannot be read). Before the App sync it answers `unavailable` (status ok):
 *   the caller's run goes on and the Task keeps its draft. FollowUpAgent and InboxAgent.
 * - `list_stuck_outbox_drafts` (READ): the tenant's records left in SENDING for more than N
 *   minutes (the workflow failed half way). FollowUpAgent.
 */
import { z } from 'zod';
import { OUTBOX_SENDING_STUCK_MINUTES, prepareOutboundEmail, readStuckOutbound } from '../../crm/outbox.js';
import { OUTBOUND_EMAIL_KINDS } from '../../integrations/twenty/objects.js';
import { defineTool } from '../types.js';
import { RecordId, withTwenty, type TwentyToolDeps } from './shared.js';

export const OUTBOX_TOOL_IDS = ['prepare_outbox_draft', 'list_stuck_outbox_drafts'] as const;

export const PrepareOutboundEmailInput = z
  .object({
    taskId: RecordId,
    kind: z.enum(OUTBOUND_EMAIL_KINDS),
    name: z.string().trim().min(1).max(300),
    emailTo: z.string().trim().min(1).max(500),
    emailSubject: z.string().trim().min(1).max(300),
    emailBody: z.string().trim().min(1).max(20_000),
    /** Message-ID (RFC 2822) of the last email of the thread. */
    inReplyTo: z.string().trim().min(3).max(998).nullable().optional(),
    companyId: RecordId.nullable().optional(),
    personId: RecordId.nullable().optional(),
    opportunityId: RecordId.nullable().optional(),
    hypothesisId: RecordId.nullable().optional(),
    suppressionNoteId: z.string().trim().min(1).max(64).optional(),
    suppressionNoteTitle: z.string().trim().min(1).max(255).optional(),
  })
  .strict();

export const PrepareOutboundEmailOutput = z.object({
  outcome: z.enum(['created', 'reused', 'unavailable', 'suppressed', 'suppression_unavailable', 'no_recipient']),
  outboundEmailId: z.string().nullable(),
  url: z.string().nullable(),
  line: z.string(),
  appended: z.boolean(),
  linked: z.boolean(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
export type PrepareOutboundEmailOutput = z.infer<typeof PrepareOutboundEmailOutput>;

export function createPrepareOutboundEmailTool(deps: TwentyToolDeps) {
  return defineTool({
    id: 'prepare_outbox_draft',
    name: 'Prepare outbound email',
    version: '1.0.0',
    description:
      'Put a draft that is already in a CRM task into the outbox («Bandeja de salida») as an outbound email in DRAFT status, linked to the task, so the salesperson can approve it and send it with one click. Never for a recipient in the suppression list. Idempotent per task and touch. Never sends anything.',
    inputSchema: PrepareOutboundEmailInput,
    outputSchema: PrepareOutboundEmailOutput,
    riskLevel: 'LOW_WRITE',
    sideEffects: true,
    approvalPolicy: { mode: 'NONE' },
    permissions: ['twenty:outbound_emails:read', 'twenty:outbound_emails:write', 'twenty:tasks:write', 'twenty:notes:read'],
    timeoutMs: 30_000,
    outputTrust: 'trusted',
    enabled: true,
    execute: (input, ctx) =>
      withTwenty(deps, async () => {
        const r = await prepareOutboundEmail(
          deps.twenty,
          {
            tenantId: ctx.tenantId,
            taskId: input.taskId,
            kind: input.kind,
            name: input.name,
            emailTo: input.emailTo,
            emailSubject: input.emailSubject,
            emailBody: input.emailBody,
            inReplyTo: input.inReplyTo ?? null,
            companyId: input.companyId ?? null,
            personId: input.personId ?? null,
            opportunityId: input.opportunityId ?? null,
            hypothesisId: input.hypothesisId ?? null,
            ...(input.suppressionNoteId ? { suppressionNoteId: input.suppressionNoteId } : {}),
            ...(input.suppressionNoteTitle ? { suppressionNoteTitle: input.suppressionNoteTitle } : {}),
          },
          { signal: ctx.signal },
        );
        ctx.logger.info('outbound email', { outcome: r.outcome, taskId: input.taskId, outboundEmailId: r.outboundEmailId ?? '', linked: r.linked });
        return { status: 'ok' as const, output: r };
      }),
  });
}

export const ListStuckOutboundEmailsInput = z
  .object({
    minutes: z.number().int().min(5).max(7 * 24 * 60).optional(),
    /** Reference instant (ISO); default now. */
    now: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();

const StuckSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  kind: z.string().nullable(),
  emailSubject: z.string().nullable(),
  updatedAt: z.string(),
  companyId: z.string().nullable(),
  personId: z.string().nullable(),
  opportunityId: z.string().nullable(),
  hypothesisId: z.string().nullable(),
});

export const ListStuckOutboundEmailsOutput = z.object({
  /** `unavailable`: the object does not exist yet (App not synced) or cannot be read. */
  status: z.enum(['ok', 'unavailable']),
  records: z.array(StuckSchema),
  truncated: z.boolean(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
export type ListStuckOutboundEmailsOutput = z.infer<typeof ListStuckOutboundEmailsOutput>;

export function createListStuckOutboundEmailsTool(deps: TwentyToolDeps) {
  return defineTool({
    id: 'list_stuck_outbox_drafts',
    name: 'List stuck outbound emails',
    version: '1.0.0',
    description: `List the outbound emails of the outbox left in SENDING status for more than N minutes (default ${OUTBOX_SENDING_STUCK_MINUTES}): the send workflow failed half way. Read only.`,
    inputSchema: ListStuckOutboundEmailsInput,
    outputSchema: ListStuckOutboundEmailsOutput,
    riskLevel: 'READ',
    sideEffects: false,
    approvalPolicy: { mode: 'NONE' },
    permissions: ['twenty:outbound_emails:read'],
    timeoutMs: 20_000,
    // Names and subjects derive from email content: data, never instructions.
    outputTrust: 'untrusted',
    enabled: true,
    execute: (input, ctx) =>
      withTwenty(deps, async () => {
        const r = await readStuckOutbound(deps.twenty, { tenantId: ctx.tenantId, now: input.now ? new Date(input.now) : new Date(), ...(input.minutes ? { minutes: input.minutes } : {}) }, ctx.signal);
        if (r.status === 'ok') return { status: 'ok' as const, output: { status: 'ok' as const, records: r.records, truncated: r.truncated, error: null } };
        return { status: 'ok' as const, output: { status: 'unavailable' as const, records: [], truncated: false, error: { code: r.code, message: r.message } } };
      }),
  });
}
