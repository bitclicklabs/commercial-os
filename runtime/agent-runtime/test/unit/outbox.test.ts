/**
 * Tanda 26: the «Bandeja de salida». The drafts of the follow-ups («Seguimiento N — X 🔔»,
 * «Retomar conversación con X 🔔») also become `outboundEmail` records (DRAFT) linked to their
 * Task, with `inReplyTo` = the Message-ID of the last email of the thread; never for a suppressed
 * recipient (fails closed); before the App sync (object missing: 400) the Task keeps its draft and
 * says «Bandeja de salida no disponible»; records left in SENDING get «Revisar envío fallido — X ⚠️»
 * once. Fake Twenty + in-memory store + scripted provider: no database, no network.
 */
import { describe, expect, it } from 'vitest';
import type { AgentContext } from '../../src/agents/agent.js';
import { FollowUpAgent, FOLLOWUP_TOOLS } from '../../src/agents/followup-agent.js';
import { INBOX_TOOLS } from '../../src/agents/inbox-agent.js';
import type { AuditInsert } from '../../src/audit/service.js';
import {
  failedSendTaskTitle,
  OUTBOX_APPROVE_LINE_PREFIX,
  OUTBOX_NO_RECIPIENT_LINE,
  OUTBOX_SUPPRESSED_LINE,
  OUTBOX_SUPPRESSION_UNAVAILABLE_LINE,
  OUTBOX_UNAVAILABLE_LINE,
  prepareOutboundEmail,
  readStuckOutbound,
  type PrepareOutboundInput,
} from '../../src/crm/outbox.js';
import { MemoryFollowUpStore } from '../../src/crm/followup-store.js';
import { SUPPRESSION_NOTE_ID, SUPPRESSION_NOTE_TITLE } from '../../src/inbound/suppression-list.js';
import { headerMessageIdOf, readMailMessages } from '../../src/integrations/twenty/messages.js';
import { NULL_AVAILABILITY } from '../../src/meetings/types.js';
import { StubProvider } from '../../src/providers/index.js';
import { desiredFollowUpVersion } from '../../src/seed/followup-seed.js';
import { desiredInboxVersion } from '../../src/seed/inbox-seed.js';
import { createDefaultToolRegistry, parseToolPolicy, ToolExecutor } from '../../src/tools/index.js';
import { FakeTwenty } from '../helpers/fake-twenty.js';

const TENANT = 'publiexpe';
const ME = 'jesus.abril@publiexpe.info';
const BODY =
  'Hola:\n\nTe escribo para retomar lo de los regalos para el stand. Se me ha ocurrido que unas bolsas de algodón con vuestro logo funcionan muy bien para que los visitantes se lleven los catálogos de la feria.';
const DRAFT_JSON = JSON.stringify({ cuerpo: BODY });

function suppressionNote(fake: FakeTwenty, markdown = 'baja@suprimida.example — 2026-10-06 — manual\n\n@vetada.example — 2026-10-07 — toda la empresa') {
  return fake.seed('notes', { id: SUPPRESSION_NOTE_ID, title: SUPPRESSION_NOTE_TITLE, bodyV2: { markdown, blocknote: '[bn]' } });
}

const md = (t: Record<string, unknown>) => (t.bodyV2 as { markdown: string }).markdown;

// ---------------------------------------------------------------------------
// prepareOutboundEmail
// ---------------------------------------------------------------------------

describe('prepareOutboundEmail (src/crm/outbox.ts)', () => {
  function base(fake: FakeTwenty) {
    const company = fake.seed('companies', { name: 'Cliente SA' });
    const task = fake.seed('tasks', { title: 'Responder a Carmen 📬', status: 'TODO', bodyV2: { markdown: 'Borrador aquí', blocknote: null } });
    const input: PrepareOutboundInput = {
      tenantId: TENANT,
      taskId: String(task.id),
      kind: 'REPLY',
      name: 'Responder a Carmen (2026-10-20 10:15)',
      emailTo: 'Carmen@Cliente.example',
      emailSubject: 'Re: Material para vuestro stand',
      emailBody: 'Hola Carmen,\n\nGracias.\n\nUn saludo,\n\nJesús Abril',
      inReplyTo: '<abc@cliente.example>',
      companyId: String(company.id),
    };
    return { company, task, input };
  }

  it('creates ONE DRAFT record linked to the task, with the approve line; a second call reuses it', async () => {
    const fake = new FakeTwenty();
    suppressionNote(fake);
    const { company, task, input } = base(fake);
    const r = await prepareOutboundEmail(fake.client(), input, { env: { TWENTY_PUBLIC_URL: 'http://localhost:3020' } });
    expect(r).toMatchObject({ outcome: 'created', linked: true, appended: true, error: null });
    expect(fake.tables.outboundEmails).toHaveLength(1);
    const box = fake.tables.outboundEmails[0]!;
    expect(box).toMatchObject({
      name: 'Responder a Carmen (2026-10-20 10:15)',
      kind: 'REPLY',
      status: 'DRAFT',
      emailTo: 'carmen@cliente.example',
      emailSubject: 'Re: Material para vuestro stand',
      emailBody: input.emailBody,
      inReplyTo: '<abc@cliente.example>',
      tenantId: TENANT,
      companyId: company.id,
    });
    expect(fake.tables.taskTargets).toEqual([expect.objectContaining({ taskId: task.id, targetOutboundEmailId: box.id })]);
    expect(md(task)).toBe(`Borrador aquí\n\n${OUTBOX_APPROVE_LINE_PREFIX} http://localhost:3020/object/outboundEmail/${String(box.id)}`);

    const again = await prepareOutboundEmail(fake.client(), input, { env: { TWENTY_PUBLIC_URL: 'http://localhost:3020' } });
    expect(again).toMatchObject({ outcome: 'reused', outboundEmailId: box.id, linked: true, appended: false });
    expect(fake.tables.outboundEmails).toHaveLength(1);
    expect(fake.tables.taskTargets).toHaveLength(1);
    expect(md(task).match(/Bandeja de salida/g)).toHaveLength(1);
    // Nothing is ever sent nor deleted: only POST / PATCH / GET.
    expect(fake.requests.every((q) => ['GET', 'POST', 'PATCH'].includes(q.method))).toBe(true);
  });

  it('a task reused for a NEW reply gets a NEW record; an orphan record (died before the link) is adopted', async () => {
    const fake = new FakeTwenty();
    suppressionNote(fake);
    const { task, input } = base(fake);
    await prepareOutboundEmail(fake.client(), input);
    const second = await prepareOutboundEmail(fake.client(), { ...input, name: 'Responder a Carmen (2026-10-22 09:00)', inReplyTo: '<def@cliente.example>' });
    expect(second.outcome).toBe('created');
    expect(fake.tables.outboundEmails).toHaveLength(2);
    expect(fake.tables.taskTargets.filter((t) => t.taskId === task.id)).toHaveLength(2);
    expect(md(task).match(/Apruébalo y envíalo/g)).toHaveLength(2);

    const orphan = fake.seed('outboundEmails', { name: 'Seguimiento 1 — Otra SA', kind: 'FOLLOW_UP', status: 'DRAFT', inReplyTo: null, tenantId: TENANT });
    const t2 = fake.seed('tasks', { title: 'Seguimiento 1 — Otra SA 🔔', status: 'TODO', bodyV2: { markdown: 'b', blocknote: null } });
    const adopted = await prepareOutboundEmail(fake.client(), { ...input, taskId: String(t2.id), kind: 'FOLLOW_UP', name: 'Seguimiento 1 — Otra SA', inReplyTo: null });
    expect(adopted).toMatchObject({ outcome: 'reused', outboundEmailId: orphan.id, linked: true });
    expect(fake.tables.outboundEmails).toHaveLength(3);
  });

  it('never for a suppressed recipient (address or @domain); a list that cannot be read fails closed', async () => {
    const fake = new FakeTwenty();
    suppressionNote(fake);
    const { task, input } = base(fake);
    for (const to of ['baja@suprimida.example', 'compras@vetada.example', 'ok@libre.example, baja@suprimida.example']) {
      expect(await prepareOutboundEmail(fake.client(), { ...input, emailTo: to })).toMatchObject({ outcome: 'suppressed', outboundEmailId: null });
    }
    expect(fake.tables.outboundEmails).toHaveLength(0);
    expect(md(task)).toContain(OUTBOX_SUPPRESSED_LINE);
    expect(md(task).match(/lista de supresión/g)).toHaveLength(1);

    const noList = new FakeTwenty();
    const b = base(noList);
    expect(await prepareOutboundEmail(noList.client(), b.input)).toMatchObject({ outcome: 'suppression_unavailable', outboundEmailId: null });
    expect(noList.tables.outboundEmails).toHaveLength(0);
    expect(md(b.task)).toContain(OUTBOX_SUPPRESSION_UNAVAILABLE_LINE);
    expect(md(b.task)).toContain('Borrador aquí');

    expect(await prepareOutboundEmail(fake.client(), { ...input, emailTo: 'no-es-un-email' })).toMatchObject({ outcome: 'no_recipient' });
    expect(md(task)).toContain(OUTBOX_NO_RECIPIENT_LINE);
  });

  it('before the App sync (object missing: 400) -> unavailable; the task keeps its draft and says so', async () => {
    const fake = new FakeTwenty();
    suppressionNote(fake);
    fake.hiddenObjects.add('outboundEmails');
    const { task, input } = base(fake);
    const r = await prepareOutboundEmail(fake.client(), input);
    expect(r).toMatchObject({ outcome: 'unavailable', outboundEmailId: null, appended: true, error: { code: 'TWENTY_BAD_REQUEST' } });
    expect(md(task)).toBe(`Borrador aquí\n\n${OUTBOX_UNAVAILABLE_LINE}`);
    expect(fake.tables.taskTargets).toHaveLength(0);
    // After the sync the same task gets its record and the approve line.
    fake.hiddenObjects.delete('outboundEmails');
    expect((await prepareOutboundEmail(fake.client(), input)).outcome).toBe('created');
    expect(md(task)).toContain(OUTBOX_APPROVE_LINE_PREFIX);
  });

  it('Message-ID helpers: headerMessageId of the imported messages, normalised to <…>', async () => {
    expect(headerMessageIdOf('<a.b@c.es>')).toBe('<a.b@c.es>');
    expect(headerMessageIdOf('a.b@c.es')).toBe('<a.b@c.es>');
    for (const bad of [null, '', 'sin-arroba', 'FIELD_RESTRICTED_X', '<a b@c>', '<<a@b>>']) expect(headerMessageIdOf(bad)).toBeNull();
    const fake = new FakeTwenty();
    fake.seed('messages', { id: 'm1', subject: 's', text: 't', receivedAt: '2026-10-22T05:13:00.000Z', messageThreadId: 't1', headerMessageId: '<1584479801.576052@email.ionos.es>' });
    fake.seed('messageParticipants', { messageId: 'm1', role: 'FROM', handle: ME });
    fake.seed('messageParticipants', { messageId: 'm1', role: 'TO', handle: 'c@cliente.example' });
    const r = await readMailMessages(fake.client(), { addresses: ['c@cliente.example'], since: new Date(0), ownDomains: ['publiexpe.info'] });
    expect(r.status === 'ok' && r.byAddress['c@cliente.example']![0]!.headerMessageId).toBe('<1584479801.576052@email.ionos.es>');
  });

  it('stuck records: SENDING for more than 30 minutes, of the tenant only; missing object -> unavailable', async () => {
    const fake = new FakeTwenty();
    const now = new Date('2026-12-04T10:00:00Z');
    const stuck = fake.seed('outboundEmails', { name: 'Seguimiento 1 — A', kind: 'FOLLOW_UP', status: 'SENDING', tenantId: TENANT, updatedAt: '2026-12-04T09:00:00.000Z' });
    fake.seed('outboundEmails', { name: 'B', kind: 'REPLY', status: 'SENDING', tenantId: TENANT, updatedAt: '2026-12-04T09:45:00.000Z' });
    fake.seed('outboundEmails', { name: 'C', kind: 'REPLY', status: 'SENT', tenantId: TENANT, updatedAt: '2026-12-04T08:00:00.000Z' });
    fake.seed('outboundEmails', { name: 'D', kind: 'REPLY', status: 'SENDING', tenantId: 'otro', updatedAt: '2026-12-04T08:00:00.000Z' });
    const r = await readStuckOutbound(fake.client(), { tenantId: TENANT, now });
    expect(r.status === 'ok' && r.records.map((x) => x.id)).toEqual([stuck.id]);
    fake.hiddenObjects.add('outboundEmails');
    expect(await readStuckOutbound(fake.client(), { tenantId: TENANT, now })).toMatchObject({ status: 'unavailable' });
    expect(failedSendTaskTitle('Seguimiento 1 — A')).toBe('Revisar envío fallido — Seguimiento 1 — A ⚠️');
  });
});

// ---------------------------------------------------------------------------
// Policies
// ---------------------------------------------------------------------------

describe('tool policies of tanda 26', () => {
  it('FollowUpAgent and InboxAgent get the outbox tools; none can send', () => {
    const fu = parseToolPolicy(desiredFollowUpVersion().configuration);
    expect(fu.allow).toEqual([...FOLLOWUP_TOOLS]);
    expect(fu.allow).toEqual(expect.arrayContaining(['prepare_outbox_draft', 'list_stuck_outbox_drafts']));
    const inbox = parseToolPolicy(desiredInboxVersion().configuration);
    expect(inbox.allow).toEqual([...INBOX_TOOLS]);
    expect(inbox.allow).toContain('prepare_outbox_draft');
    for (const p of [fu, inbox]) expect(p.allow.some((t) => /send|reply_email|smtp|mail/i.test(t))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// FollowUpAgent
// ---------------------------------------------------------------------------

function setup(opts: { now?: string } = {}) {
  const fake = new FakeTwenty();
  suppressionNote(fake);
  const store = new MemoryFollowUpStore();
  const audits: AuditInsert[] = [];
  const configuration = desiredFollowUpVersion().configuration;
  const registry = createDefaultToolRegistry({ twenty: fake.client() });
  const provider = new StubProvider({ responseText: DRAFT_JSON });
  let now = new Date(opts.now ?? '2026-10-19T06:30:00Z');
  const agent = new FollowUpAgent({
    store,
    audit: async (row) => {
      audits.push(row);
      const p = row.payload as { touch?: number; last_outbound_message_id?: string };
      if (row.subjectType === 'opportunity') store.conversations.push({ tenantId: row.tenantId, opportunityId: String(row.subjectId), messageId: String(p.last_outbound_message_id) });
      else if (row.subjectType === 'commercial_hypothesis') store.followedUp.push({ tenantId: row.tenantId, hypothesisId: String(row.subjectId), ...(p.touch ? { touch: p.touch } : {}) });
    },
    env: {},
    clock: () => now,
    availability: NULL_AVAILABILITY,
  });
  let n = 0;
  const run = (input: Record<string, unknown> = {}) => {
    const executionId = `exec-${++n}`;
    const tools = new ToolExecutor(registry, parseToolPolicy(configuration), { tenantId: TENANT, executionId, agentId: 'agent-fu', stage: 'FOLLOW_UP', logger: { info() {}, error() {} } }, new AbortController().signal);
    const ctx: AgentContext = {
      tenantId: TENANT,
      executionId,
      agent: { id: 'agent-fu', name: 'FollowUpAgent', role: 'followup' },
      version: { id: 'v3', version: 3, model: 'gemini-flash-latest', modelProvider: 'stub', systemPrompt: '', configuration },
      input,
      provider,
      signal: new AbortController().signal,
      tools,
    };
    return agent.run(ctx);
  };
  const mail = (id: string, from: string, to: string, at: string, subject = 'Material para vuestro stand') => {
    fake.seed('messages', { id, subject, text: 'texto', receivedAt: at, messageThreadId: 'thread-1', headerMessageId: `<${id}@publiexpe.info>` });
    fake.seed('messageParticipants', { messageId: id, role: 'FROM', handle: from, displayName: null });
    fake.seed('messageParticipants', { messageId: id, role: 'TO', handle: to, displayName: null });
  };
  const sequence = (name = 'Cliente SA', to = 'carmen@cliente.example') => {
    const c = fake.seed('companies', { name });
    const h = fake.seed('commercialHypotheses', { name: `${name} — Anuga`, status: 'VALIDATED', tenantId: TENANT, emailStatus: 'SENT', companyId: c.id, emailTo: to, emailSubject: 'Material para vuestro stand', emailBody: 'Hola, os escribo por Anuga.' });
    store.sendRows.push({ tenantId: TENANT, hypothesisId: String(h.id), companyId: String(c.id), toEmail: to, subject: 'Material para vuestro stand', sentAt: new Date('2026-10-12T08:15:00Z') });
    mail(`first-${String(h.id).slice(0, 6)}`, ME, to, '2026-10-12T08:15:30.000Z');
    return { c, h };
  };
  return { fake, store, audits, run, mail, sequence, setNow: (d: string) => (now = new Date(d)) };
}

describe('FollowUpAgent + Bandeja de salida', () => {
  it('the follow-up draft goes into the outbox (DRAFT, Re:, inReplyTo of the last email), once', async () => {
    const s = setup();
    const { c, h } = s.sequence();
    const r = await s.run();
    expect(r.output).toMatchObject({ outcome: 'SUCCESS', outbox: { prepare: 'allowed', stuck_check: 'checked' }, counters: { tasks_created: 1, outbox_created: 1, outbox_suppressed: 0 } });
    const task = s.fake.tables.tasks.find((t) => t.title === 'Seguimiento 1 — Cliente SA 🔔')!;
    const box = s.fake.tables.outboundEmails[0]!;
    expect(box).toMatchObject({
      name: 'Seguimiento 1 — Cliente SA',
      kind: 'FOLLOW_UP',
      status: 'DRAFT',
      emailTo: 'carmen@cliente.example',
      emailSubject: 'Re: Material para vuestro stand',
      inReplyTo: `<first-${String(h.id).slice(0, 6)}@publiexpe.info>`,
      tenantId: TENANT,
      companyId: c.id,
      commercialHypothesisId: h.id,
    });
    // The same final text as the task: the body of the record is inside the task's draft section.
    expect(String(box.emailBody)).toContain('expertos en merchandising');
    expect(md(task)).toContain(String(box.emailBody).split('\n')[0]!);
    expect(md(task)).toContain(`${OUTBOX_APPROVE_LINE_PREFIX} http://twenty.test/object/outboundEmail/${String(box.id)}`);
    expect(s.fake.tables.taskTargets.filter((t) => t.taskId === task.id && t.targetOutboundEmailId === box.id)).toHaveLength(1);
    expect(s.audits[0]!.payload).toMatchObject({ outbox: 'created', outbound_email_id: box.id });
    // The next run creates nothing (touch already done).
    await s.run();
    expect(s.fake.tables.outboundEmails).toHaveLength(1);
  });

  it('before the App sync: the task is created as today, «Bandeja de salida no disponible», the run succeeds', async () => {
    const s = setup();
    s.fake.hiddenObjects.add('outboundEmails');
    s.sequence();
    const r = await s.run();
    expect(r.output).toMatchObject({ outcome: 'SUCCESS', outbox: { stuck_check: 'unavailable' }, counters: { tasks_created: 1, outbox_unavailable: 1, outbox_created: 0 } });
    const task = s.fake.tables.tasks[0]!;
    expect(md(task)).toContain('### Borrador del seguimiento');
    expect(md(task)).toContain(OUTBOX_UNAVAILABLE_LINE);
  });

  it('a dry run writes nothing in the outbox', async () => {
    const s = setup();
    s.sequence();
    const r = await s.run({ dry_run: true });
    expect((r.output.examined as Array<Record<string, unknown>>)[0]).toMatchObject({ result: 'would_create', outbox: { outcome: 'would_prepare' } });
    expect(s.fake.tables.outboundEmails).toHaveLength(0);
  });

  it('a record stuck in SENDING > 30 min -> ONE «Revisar envío fallido — X ⚠️» task, never twice', async () => {
    const s = setup({ now: '2026-12-04T09:00:00Z' });
    const c = s.fake.seed('companies', { name: 'Cliente SA' });
    const stuck = s.fake.seed('outboundEmails', { name: 'Seguimiento 1 — Cliente SA', kind: 'FOLLOW_UP', status: 'SENDING', tenantId: TENANT, companyId: c.id, emailSubject: 'Re: Material', updatedAt: '2026-12-04T08:00:00.000Z' });
    s.fake.seed('outboundEmails', { name: 'Reciente', kind: 'REPLY', status: 'SENDING', tenantId: TENANT, updatedAt: '2026-12-04T08:50:00.000Z' });
    const r = await s.run();
    expect(r.output).toMatchObject({ outcome: 'SUCCESS', counters: { failed_send_tasks: 1, tasks_created: 1 } });
    const task = s.fake.tables.tasks.find((t) => t.title === 'Revisar envío fallido — Seguimiento 1 — Cliente SA ⚠️')!;
    expect(task).toBeDefined();
    expect(md(task)).toContain('se quedó a medias');
    expect(md(task)).toContain(`/object/outboundEmail/${String(stuck.id)}`);
    expect(s.fake.tables.taskTargets.filter((t) => t.taskId === task.id).map((t) => t.targetOutboundEmailId ?? t.targetCompanyId).sort()).toEqual([String(c.id), String(stuck.id)].sort());
    expect(s.audits.find((a) => a.action === 'email.outbound_failed_task')).toMatchObject({ subjectType: 'outbound_email', subjectId: stuck.id });
    s.setNow('2026-12-05T09:00:00Z');
    const r2 = await s.run();
    // The same record: its task is reused (one per record, ever); «Reciente» is stuck by now: its own task.
    expect(r2.output.counters).toMatchObject({ failed_send_tasks: 1, tasks_reused: 1 });
    expect(s.fake.tables.tasks.filter((t) => String(t.title).startsWith('Revisar envío fallido'))).toHaveLength(2);
  });
});
