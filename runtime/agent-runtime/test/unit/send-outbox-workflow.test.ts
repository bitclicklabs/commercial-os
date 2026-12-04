/**
 * Tanda 26 — outbox (Twenty App object `outboundEmail`): the runtime defines, but never
 * activates, the manual Twenty workflow that a PERSON runs on one approved record to send it.
 * Nothing here sends email.
 */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createSendOutboxWorkflow, REQUIRED_OUTBOUND_EMAIL_FIELDS } from '../../src/integrations/twenty/create-send-outbox-workflow.js';
import { DEFAULT_OPERATIONS } from '../../src/integrations/twenty/register-webhook.js';
import { BODY_PRE_STYLE, TRIGGER_RECORD_ID, TRIGGER_WORKSPACE_MEMBER_ID, sendDraftEmailBodyDocument } from '../../src/integrations/twenty/send-draft-workflow.js';
import {
  OUTBOUND_EMAIL_KINDS,
  OUTBOUND_EMAIL_OBJECT,
  OUTBOUND_EMAIL_STATUSES,
  SENT_AT_VARIABLE,
  SEND_OUTBOX_STEP_IDS,
  SEND_OUTBOX_WORKFLOW_NAME,
  buildSendOutboxWorkflow,
} from '../../src/integrations/twenty/send-outbox-workflow.js';

const ids = SEND_OUTBOX_STEP_IDS;
const fresh = (field: string) => `{{${ids.find}.first.${field}}}`;

describe('send-outbox workflow definition (Twenty 2.45)', () => {
  const wf = buildSendOutboxWorkflow({ outboundEmailIdFieldMetadataId: randomUUID() });
  const step = (id: string) => wf.steps.find((s) => s.id === id)! as unknown as { type: string; nextStepIds: string[]; settings: { input: Record<string, unknown>; errorHandlingOptions: unknown } };

  it('starts ONLY by hand on one outboundEmail and is never activated by code', () => {
    expect(wf.activate).toBe(false);
    expect(wf.name).toBe(SEND_OUTBOX_WORKFLOW_NAME);
    expect(wf.trigger).toMatchObject({ type: 'MANUAL', settings: { objectType: 'outboundEmail', availability: { type: 'SINGLE_RECORD', objectNameSingular: 'outboundEmail' } } });
    expect(JSON.stringify(wf)).not.toMatch(/DATABASE_EVENT|CRON|WEBHOOK/);
  });

  it('matches the SELECT values of the Twenty App object', () => {
    expect(OUTBOUND_EMAIL_OBJECT).toBe('outboundEmail');
    expect([...OUTBOUND_EMAIL_STATUSES]).toEqual(['DRAFT', 'READY', 'SENDING', 'SENT', 'DISCARDED']);
    expect([...OUTBOUND_EMAIL_KINDS]).toEqual(['FOLLOW_UP', 'RECONNECT', 'REPLY', 'MEETING']);
  });

  it('re-reads the record, filters, marks SENDING, sends, marks SENT, in that order', () => {
    expect(wf.steps.map((s) => s.type)).toEqual(['FIND_RECORDS', 'FILTER', 'UPDATE_RECORD', 'SEND_EMAIL', 'UPDATE_RECORD']);
    expect((wf.trigger as { nextStepIds: string[] }).nextStepIds).toEqual([ids.find]);
    expect(step(ids.find).nextStepIds).toEqual([ids.filter]);
    expect(step(ids.filter).nextStepIds).toEqual([ids.markSending]);
    expect(step(ids.markSending).nextStepIds).toEqual([ids.send]);
    expect(step(ids.send).nextStepIds).toEqual([ids.markSent]);
    expect(step(ids.markSent).nextStepIds).toEqual([]);
    const find = step(ids.find).settings.input as { objectName: string; filter: { recordFilters: Array<{ value: string }> } };
    expect(find.objectName).toBe('outboundEmail');
    expect(find.filter.recordFilters[0]!.value).toBe(TRIGGER_RECORD_ID);
    for (const id of [ids.markSending, ids.markSent]) expect(step(id).settings.input).toMatchObject({ objectName: 'outboundEmail', objectRecordId: fresh('id') });
  });

  it('sends only when status = READY and To / Subject / Body are filled (fresh values)', () => {
    const filters = (step(ids.filter).settings.input as { stepFilters: Array<{ stepOutputKey: string; operand: string; value: string }> }).stepFilters;
    expect(filters).toHaveLength(4);
    const by = (field: string) => filters.find((f) => f.stepOutputKey === fresh(field));
    expect(by('status')).toMatchObject({ operand: 'IS', value: '["READY"]' });
    for (const f of ['emailTo', 'emailSubject', 'emailBody']) expect(by(f)).toMatchObject({ operand: 'IS_NOT_EMPTY' });
    // inReplyTo is optional: an empty one is a new email, not a reason to stop.
    expect(by('inReplyTo')).toBeUndefined();
  });

  it('marks SENDING before sending and SENT with sentAt in a single update after it', () => {
    expect(step(ids.markSending).settings.input).toMatchObject({ objectRecord: { status: 'SENDING' }, fieldsToUpdate: ['status'] });
    expect(step(ids.markSent).settings.input).toMatchObject({ objectRecord: { status: 'SENT', sentAt: SENT_AT_VARIABLE }, fieldsToUpdate: ['status', 'sentAt'] });
    expect(SENT_AT_VARIABLE).toBe(`{{${ids.markSending}.updatedAt}}`);
  });

  it('sends from the mailbox of whoever clicked, as a reply when inReplyTo is set, with no retry', () => {
    const send = step(ids.send);
    expect(send.settings.input).toEqual({
      connectedAccountId: TRIGGER_WORKSPACE_MEMBER_ID,
      recipients: { to: fresh('emailTo'), cc: '', bcc: '' },
      subject: fresh('emailSubject'),
      body: sendDraftEmailBodyDocument(fresh('emailBody')),
      inReplyTo: fresh('inReplyTo'),
      files: [],
    });
    for (const s of wf.steps) expect((s.settings as { errorHandlingOptions: unknown }).errorHandlingOptions).toEqual({ retryOnFailure: { value: 0 }, continueOnFailure: { value: false } });
    expect(buildSendOutboxWorkflow({ outboundEmailIdFieldMetadataId: randomUUID(), senderId: 'acct-1' }).steps[3]!.settings).toMatchObject({ input: { connectedAccountId: 'acct-1' } });
  });

  it('the body is the same <pre> email document as the first email', () => {
    const body = (step(ids.send).settings.input as { body: string }).body;
    expect(JSON.parse(body)).toEqual({ type: 'doc', version: 1, content: [{ type: 'html', attrs: { html: `<pre style="${BODY_PRE_STYLE}">${fresh('emailBody')}</pre>` } }] });
  });

  it('uses step ids distinct from the first-email workflow', async () => {
    const { SEND_DRAFT_STEP_IDS } = await import('../../src/integrations/twenty/send-draft-workflow.js');
    const draft = new Set<string>(Object.values(SEND_DRAFT_STEP_IDS));
    for (const id of Object.values(ids)) expect(draft.has(id)).toBe(false);
  });
});

describe('register:webhook (tanda 26)', () => {
  it('subscribes outboundEmail.updated by default, keeping the previous operations', () => {
    expect(DEFAULT_OPERATIONS).toEqual(['commercialHypothesis.updated', 'commercialSignal.updated', 'commercialSignal.created', 'outboundEmail.updated']);
  });
});

describe('createSendOutboxWorkflow (pnpm twenty:send-outbox-workflow)', () => {
  type Call = { method: string; url: string; body?: unknown };
  function fakeTwentyHttp(opts: { object?: boolean; fields: string[]; existing?: boolean }) {
    const calls: Call[] = [];
    const idFieldId = randomUUID();
    const sse = (payload: unknown) =>
      new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify(payload) }] } })}\n\n`, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      });
    const f: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
      calls.push({ method, url, body });
      if (url.includes('/rest/metadata/objects')) {
        const fields = [{ id: idFieldId, name: 'id', type: 'UUID' }, ...opts.fields.map((n) => ({ id: randomUUID(), name: n, type: 'TEXT' }))];
        const others = [{ id: randomUUID(), nameSingular: 'commercialHypothesis', fields: [] }];
        return Response.json({ data: opts.object === false ? others : [...others, { id: randomUUID(), nameSingular: 'outboundEmail', fields }] });
      }
      if (url.includes('/rest/workflows')) return Response.json({ data: { workflows: opts.existing ? [{ id: 'wf-9', name: SEND_OUTBOX_WORKFLOW_NAME, deletedAt: null }] : [] } });
      if (url.endsWith('/mcp')) {
        const tool = (body as { params: { arguments: { toolName: string } } }).params.arguments.toolName;
        if (tool === 'create_complete_workflow') return sse({ success: true, result: { coreWorkflowId: 'cw-9', coreWorkflowVersionId: 'cv-9' } });
        if (tool === 'validate_workflow') return sse({ success: true, message: 'The workflow version can be activated.' });
      }
      return new Response('not found', { status: 404 });
    };
    return { f, calls, idFieldId };
  }

  it('dry run (default) before the App sync: only GETs, reports the missing object, no definition', async () => {
    const { f, calls } = fakeTwentyHttp({ object: false, fields: [] });
    const out = await createSendOutboxWorkflow({ baseUrl: 'http://twenty.test', apiKey: 'k', apply: false, fetch: f });
    expect(out).toEqual({ action: 'dry-run', objectFound: false, missingFields: [...REQUIRED_OUTBOUND_EMAIL_FIELDS], existingWorkflowId: null, definition: null });
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('dry run with the object: embeds the id field metadata and writes nothing', async () => {
    const { f, calls, idFieldId } = fakeTwentyHttp({ fields: [...REQUIRED_OUTBOUND_EMAIL_FIELDS] });
    const out = await createSendOutboxWorkflow({ baseUrl: 'http://twenty.test', apiKey: 'k', apply: false, fetch: f });
    expect(out).toMatchObject({ action: 'dry-run', objectFound: true, missingFields: [], existingWorkflowId: null });
    expect(JSON.stringify(out)).toContain(idFieldId);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('--apply is blocked until the object and its fields exist, and never duplicates an existing workflow', async () => {
    const noObject = fakeTwentyHttp({ object: false, fields: [] });
    expect(await createSendOutboxWorkflow({ baseUrl: 'http://twenty.test', apiKey: 'k', apply: true, fetch: noObject.f })).toMatchObject({ action: 'blocked' });
    expect(noObject.calls.some((c) => c.method === 'POST')).toBe(false);
    const partial = fakeTwentyHttp({ fields: ['status', 'emailTo'] });
    expect(await createSendOutboxWorkflow({ baseUrl: 'http://twenty.test', apiKey: 'k', apply: true, fetch: partial.f })).toMatchObject({
      action: 'blocked',
      missingFields: ['emailSubject', 'emailBody', 'inReplyTo', 'sentAt'],
    });
    expect(partial.calls.some((c) => c.method === 'POST')).toBe(false);
    const existing = fakeTwentyHttp({ fields: [...REQUIRED_OUTBOUND_EMAIL_FIELDS], existing: true });
    expect(await createSendOutboxWorkflow({ baseUrl: 'http://twenty.test', apiKey: 'k', apply: true, fetch: existing.f })).toEqual({ action: 'exists', existingWorkflowId: 'wf-9' });
    expect(existing.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('--apply creates the workflow as a DRAFT (activate: false) and only validates it', async () => {
    const { f, calls } = fakeTwentyHttp({ fields: [...REQUIRED_OUTBOUND_EMAIL_FIELDS] });
    const out = await createSendOutboxWorkflow({ baseUrl: 'http://twenty.test', apiKey: 'k', apply: true, fetch: f });
    expect(out).toMatchObject({ action: 'created', validation: { success: true } });
    const mcp = calls.filter((c) => c.url.endsWith('/mcp')).map((c) => (c.body as { params: { name: string; arguments: { toolName: string; arguments: Record<string, unknown> } } }).params);
    expect(mcp.map((p) => [p.name, p.arguments.toolName])).toEqual([
      ['execute_tool', 'create_complete_workflow'],
      ['execute_tool', 'validate_workflow'],
    ]);
    expect(mcp[0]!.arguments.arguments).toMatchObject({ name: SEND_OUTBOX_WORKFLOW_NAME, activate: false });
    expect(mcp[1]!.arguments.arguments).toEqual({ coreWorkflowVersionId: 'cv-9' });
    // Never asks Twenty to send or activate anything.
    expect(JSON.stringify(mcp)).not.toMatch(/send_email|draft_email|activate_workflow/);
  });
});
