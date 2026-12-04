/**
 * «Bandeja de salida» (tanda 26): the drafts the runtime prepares become `outboundEmail` records
 * (Twenty App object, status DRAFT) that the commercial approves and sends with ONE click: the
 * App workflow sends the record as a reply in the thread (`inReplyTo`) and sets it SENT. Nothing
 * leaves without that human action (autonomy level 1): the runtime only CREATES drafts here.
 *
 * `prepareOutboundEmail` is called right after the Task that carries the same draft:
 *   1. recipients: at least one valid address, else nothing is created (`no_recipient`);
 *   2. suppression list (PM decision of tanda 26): a recipient in «Lista de supresión — NO
 *      contactar» (exact address or `@domain`) never gets an `outboundEmail` (`suppressed`); a list
 *      that cannot be read FAILS CLOSED (`suppression_unavailable`). The draft stays in the Task;
 *   3. idempotency: one record per Task and touch. A record of the tenant with the same `name`,
 *      `kind` and `inReplyTo` that is already linked to this Task (TaskTarget
 *      `targetOutboundEmailId`), or linked to no Task at all (a call that died between the two
 *      POSTs: adopted), is reused. A Task reused for a NEW reply gets a new record (another
 *      `inReplyTo` / `name`);
 *   4. otherwise POST `outboundEmails` (DRAFT) + the TaskTarget;
 *   5. one line appended to the Task body (once, by its text): «Apruébalo y envíalo desde la Bandeja
 *      de salida: <enlace>», or why there is no record («Bandeja de salida no disponible…»).
 *
 * Before the App is synced the object does not exist (REST 400/404): the outcome is `unavailable`,
 * the Task keeps its draft as before and says so. Never throws on a Twenty error of the outbox
 * itself: the caller's run goes on. Never deletes anything and never sends anything.
 */
import { TwentyApiError, filterValue, type TwentyClient } from '../integrations/twenty/client.js';
import { TWENTY_OBJECTS, type OutboundEmailKind, type TwentyOutboundEmail, type TwentyTask, type TwentyTaskTarget } from '../integrations/twenty/objects.js';
import { parseRecipients, suppressionMatch } from '../email-ops/recipients.js';
import { loadSuppressionList } from '../email-ops/twenty-io.js';
import { twentyRecordUrl } from './reply-task.js';

export const OUTBOX_APPROVE_LINE_PREFIX = 'Apruébalo y envíalo desde la Bandeja de salida:';
export const OUTBOX_UNAVAILABLE_LINE = 'Bandeja de salida no disponible: envía el borrador de esta tarea desde tu correo, respondiendo en el mismo hilo.';
export const OUTBOX_SUPPRESSED_LINE = 'Bandeja de salida: no se ha preparado el envío porque el destinatario está en la lista de supresión. No lo envíes.';
export const OUTBOX_SUPPRESSION_UNAVAILABLE_LINE = 'Bandeja de salida: no se ha preparado el envío porque no se pudo comprobar la lista de supresión. Compruébala tú antes de enviar el borrador.';
export const OUTBOX_NO_RECIPIENT_LINE = 'Bandeja de salida: no se ha preparado el envío porque falta un destinatario válido.';
export const OUTBOUND_NAME_MAX = 255;
export const OUTBOUND_SUBJECT_MAX = 255;
export const OUTBOUND_BODY_MAX = 20_000;

export type OutboxOutcome = 'created' | 'reused' | 'unavailable' | 'suppressed' | 'suppression_unavailable' | 'no_recipient';

export interface PrepareOutboundInput {
  tenantId: string;
  /** The Task that carries the same draft (created / reused just before). */
  taskId: string;
  kind: OutboundEmailKind;
  /** Record name: the task title without the emoji (plus the receive time of a reply). */
  name: string;
  emailTo: string;
  emailSubject: string;
  /** Final body, the same text already validated and finalised by code that goes into the Task. */
  emailBody: string;
  /** Message-ID of the last email of the thread (RFC 2822, `<…>`); null when unknown. */
  inReplyTo: string | null;
  companyId?: string | null | undefined;
  personId?: string | null | undefined;
  opportunityId?: string | null | undefined;
  hypothesisId?: string | null | undefined;
  suppressionNoteId?: string | undefined;
  suppressionNoteTitle?: string | undefined;
}

export interface PrepareOutboundResult {
  outcome: OutboxOutcome;
  outboundEmailId: string | null;
  url: string | null;
  /** The line for the Task body. */
  line: string;
  /** The line was appended now (false: already there, or the Task could not be updated). */
  appended: boolean;
  /** The TaskTarget Task -> outboundEmail exists. */
  linked: boolean;
  /** Twenty error behind `unavailable` / a failed link or append (code + short message). */
  error: { code: string; message: string } | null;
}

const clean = (v: string, max: number) => {
  const t = v.replace(/["\\]/g, '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
};

/** Record name as stored (filter values cannot carry quotes or backslashes). */
export function outboundName(name: string): string {
  return clean(name, OUTBOUND_NAME_MAX) || 'Borrador';
}

/** The approve line of the Task body. */
export function outboxApproveLine(url: string): string {
  return `${OUTBOX_APPROVE_LINE_PREFIX} ${url}`;
}

function errorOf(err: unknown): { code: string; message: string } {
  if (err instanceof TwentyApiError) return { code: err.code, message: err.message.slice(0, 300) };
  return { code: 'ERROR', message: (err instanceof Error ? err.message : String(err)).slice(0, 300) };
}

/** Appends `line` to the Task body once (by its text). Never throws. */
async function appendLine(twenty: TwentyClient, taskId: string, line: string, signal?: AbortSignal): Promise<{ appended: boolean; error: { code: string; message: string } | null }> {
  try {
    const task = await twenty.get<TwentyTask>(TWENTY_OBJECTS.task, taskId, { depth: 0, ...(signal ? { signal } : {}) });
    if (!task) return { appended: false, error: { code: 'TASK_NOT_FOUND', message: `task ${taskId} does not exist` } };
    const current = task.bodyV2?.markdown ?? '';
    if (current.includes(line)) return { appended: false, error: null };
    await twenty.update<TwentyTask>(TWENTY_OBJECTS.task, taskId, { bodyV2: { markdown: `${current.replace(/\s+$/, '')}\n\n${line}` } }, signal ? { signal } : {});
    return { appended: true, error: null };
  } catch (err) {
    return { appended: false, error: errorOf(err) };
  }
}

export async function prepareOutboundEmail(twenty: TwentyClient, input: PrepareOutboundInput, opts: { signal?: AbortSignal; env?: NodeJS.ProcessEnv } = {}): Promise<PrepareOutboundResult> {
  const signal = opts.signal ? { signal: opts.signal } : {};
  const finish = async (outcome: OutboxOutcome, line: string, extra: Partial<PrepareOutboundResult> = {}): Promise<PrepareOutboundResult> => {
    const a = await appendLine(twenty, input.taskId, line, opts.signal);
    return { outcome, outboundEmailId: null, url: null, line, linked: false, ...extra, appended: a.appended, error: extra.error ?? a.error };
  };

  // 1. Recipients.
  const recipients = parseRecipients(input.emailTo).valid;
  if (recipients.length === 0) return finish('no_recipient', OUTBOX_NO_RECIPIENT_LINE);

  // 2. Suppression list: fails closed.
  let list: Awaited<ReturnType<typeof loadSuppressionList>>;
  try {
    list = await loadSuppressionList(twenty, { ...(input.suppressionNoteId ? { noteId: input.suppressionNoteId } : {}), ...(input.suppressionNoteTitle ? { title: input.suppressionNoteTitle } : {}), ...signal });
  } catch (err) {
    return finish('suppression_unavailable', OUTBOX_SUPPRESSION_UNAVAILABLE_LINE, { error: errorOf(err) });
  }
  if (!list) return finish('suppression_unavailable', OUTBOX_SUPPRESSION_UNAVAILABLE_LINE);
  if (recipients.some((r) => suppressionMatch(r, list.list) !== null)) return finish('suppressed', OUTBOX_SUPPRESSED_LINE);

  const name = outboundName(input.name);
  const inReplyTo = input.inReplyTo && input.inReplyTo.trim().length > 0 ? input.inReplyTo.trim() : null;
  let record: TwentyOutboundEmail | null = null;
  let linked = false;
  try {
    // 3. Same name + kind (+ inReplyTo) of the tenant, linked to this Task or to none.
    const { records } = await twenty.list<TwentyOutboundEmail>(TWENTY_OBJECTS.outboundEmail, {
      filter: `and(name[eq]:${filterValue(name)},kind[eq]:${filterValue(input.kind)})`,
      limit: 20,
      tenantId: input.tenantId,
      ...signal,
    });
    let orphan: TwentyOutboundEmail | null = null;
    for (const r of records) {
      if (r.deletedAt || (r.inReplyTo ?? null) !== inReplyTo) continue;
      const { records: targets } = await twenty.list<TwentyTaskTarget>(TWENTY_OBJECTS.taskTarget, { filter: `targetOutboundEmailId[eq]:${filterValue(r.id)}`, limit: 20, ...signal });
      if (targets.some((t) => t.taskId === input.taskId)) {
        record = r;
        linked = true;
        break;
      }
      if (targets.length === 0 && !orphan) orphan = r;
    }
    const reused = record !== null || orphan !== null;
    record ??= orphan;
    // 4. New record (DRAFT), same text format as the draft fields of the hypothesis.
    record ??= await twenty.create<TwentyOutboundEmail>(
      TWENTY_OBJECTS.outboundEmail,
      {
        name,
        kind: input.kind,
        status: 'DRAFT',
        emailTo: recipients.join(', '),
        emailSubject: clean(input.emailSubject, OUTBOUND_SUBJECT_MAX),
        emailBody: input.emailBody.length <= OUTBOUND_BODY_MAX ? input.emailBody : input.emailBody.slice(0, OUTBOUND_BODY_MAX),
        ...(inReplyTo ? { inReplyTo } : {}),
        tenantId: input.tenantId,
        ...(input.companyId ? { companyId: input.companyId } : {}),
        ...(input.personId ? { personId: input.personId } : {}),
        ...(input.opportunityId ? { opportunityId: input.opportunityId } : {}),
        ...(input.hypothesisId ? { commercialHypothesisId: input.hypothesisId } : {}),
      },
      signal,
    );
    const url = twentyRecordUrl(twenty.baseUrl, 'outboundEmail', record.id, opts.env);
    // The link Task -> record (the webhook SENT closes the Task through it).
    let linkError: { code: string; message: string } | null = null;
    if (!linked) {
      try {
        await twenty.create<TwentyTaskTarget>(TWENTY_OBJECTS.taskTarget, { taskId: input.taskId, targetOutboundEmailId: record.id }, signal);
        linked = true;
      } catch (err) {
        linkError = errorOf(err);
      }
    }
    return finish(reused ? 'reused' : 'created', outboxApproveLine(url), { outboundEmailId: record.id, url, linked, ...(linkError ? { error: linkError } : {}) });
  } catch (err) {
    // The object does not exist yet (App not synced: 400 / 404) or Twenty failed: the Task keeps the draft.
    return finish('unavailable', OUTBOX_UNAVAILABLE_LINE, { error: errorOf(err) });
  }
}

// ---------------------------------------------------------------------------
// Failed sends (tanda 26): records left in SENDING (the workflow died half way).
// ---------------------------------------------------------------------------

export const OUTBOX_SENDING_STUCK_MINUTES = 30;

export interface StuckOutbound {
  id: string;
  name: string | null;
  kind: string | null;
  emailSubject: string | null;
  updatedAt: string;
  companyId: string | null;
  personId: string | null;
  opportunityId: string | null;
  hypothesisId: string | null;
}

export type StuckRead = { status: 'ok'; records: StuckOutbound[]; truncated: boolean } | { status: 'unavailable'; code: string; message: string };

/**
 * The tenant's `outboundEmail` records in SENDING whose last change is older than `minutes`.
 * Read only. A missing object (App not synced) or no permission is `unavailable`; transient errors throw.
 */
export async function readStuckOutbound(twenty: TwentyClient, q: { tenantId: string; now: Date; minutes?: number; limit?: number }, signal?: AbortSignal): Promise<StuckRead> {
  const cutoff = q.now.getTime() - (q.minutes ?? OUTBOX_SENDING_STUCK_MINUTES) * 60_000;
  const limit = q.limit ?? 50;
  try {
    const { records, pageInfo } = await twenty.list<TwentyOutboundEmail>(TWENTY_OBJECTS.outboundEmail, {
      filter: `and(status[eq]:"SENDING",updatedAt[lt]:${filterValue(new Date(cutoff).toISOString())})`,
      limit,
      tenantId: q.tenantId,
      ...(signal ? { signal } : {}),
    });
    const out = records
      .filter((r) => !r.deletedAt && r.status === 'SENDING' && typeof r.updatedAt === 'string' && Date.parse(r.updatedAt) < cutoff)
      .map((r) => ({
        id: r.id,
        name: r.name ?? null,
        kind: r.kind ?? null,
        emailSubject: r.emailSubject ?? null,
        updatedAt: r.updatedAt,
        companyId: r.companyId ?? null,
        personId: r.personId ?? null,
        opportunityId: r.opportunityId ?? null,
        hypothesisId: r.commercialHypothesisId ?? null,
      }));
    return { status: 'ok', records: out, truncated: pageInfo.hasNextPage === true };
  } catch (err) {
    if (err instanceof TwentyApiError && !err.retryable && (err.code === 'TWENTY_BAD_REQUEST' || err.code === 'TWENTY_NOT_FOUND' || err.code === 'TWENTY_UNAUTHORIZED')) {
      return { status: 'unavailable', code: err.code, message: err.message.slice(0, 300) };
    }
    throw err;
  }
}

/** «Revisar envío fallido — <name> ⚠️» (text first, emoji at the end). */
export const FAILED_SEND_TASK_PREFIX = 'Revisar envío fallido — ';
export const FAILED_SEND_TASK_EMOJI = '⚠️';
export function failedSendTaskTitle(name: string | null): string {
  const room = OUTBOUND_NAME_MAX - FAILED_SEND_TASK_PREFIX.length - FAILED_SEND_TASK_EMOJI.length - 1;
  const w = clean(name ?? '', room) || 'borrador de la Bandeja de salida';
  return `${FAILED_SEND_TASK_PREFIX}${w} ${FAILED_SEND_TASK_EMOJI}`;
}

export function failedSendTaskBody(r: StuckOutbound, url: string, localUpdated: string, timezone: string): string {
  const plain = (s: string) => s.replace(/[`*_[\]()<>|~#\\]/g, '').replace(/\s+/g, ' ').trim();
  return [
    `**El envío de «${plain(r.name ?? 'borrador')}» se quedó a medias.** La Bandeja de salida lo marcó como «Enviando» el ${localUpdated} (${timezone}) y no ha terminado.`,
    '',
    ...(r.emailSubject ? [`- Asunto: ${plain(r.emailSubject)}`, ''] : []),
    `Revisa en tu carpeta de Enviados si salió. Si no salió, vuelve a dejarlo en «Listo» y lánzalo otra vez desde la Bandeja de salida: ${url}`,
    '',
    'El Commercial OS no reenvía nada por su cuenta.',
  ].join('\n');
}
