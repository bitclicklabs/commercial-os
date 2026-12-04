/**
 * Tanda 26: the Twenty webhook `outboundEmail.updated` with status SENT (the App workflow sent the
 * record after the commercial approved it) closes the linked Task (only if still open), writes the
 * audit `email.outbound_sent` (ids only) and the event `email.outbound_sent` once per record; a
 * repeated SENT duplicates nothing; another tenant's record is ignored; nothing goes to
 * `email_sends` (the setter metrics count the email once, as the copy imported from «Sent»).
 * PostgreSQL + FakeTwenty, signed like Twenty.
 */
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../../src/api/server.js';
import { createDb, type DbHandle } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { auditLog, emailSends, events } from '../../src/db/schema.js';
import { signTwentyPayload } from '../../src/evaluations/twenty-webhook.js';
import { EventBus, MemoryEventQueue } from '../../src/events/event-bus.js';
import { MemoryRunQueue } from '../../src/queue/run-queue.js';
import { FakeTwenty } from '../helpers/fake-twenty.js';

const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://agentos:agentos_dev@127.0.0.1:5440/agentos';
const SECRET = 'it-secret-outbox-0123456789';

async function databaseReachable(url: string): Promise<boolean> {
  if (process.env.SKIP_DB_TESTS === '1') return false;
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 2000 });
  try {
    await client.connect();
    await client.query('select 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}
const dbAvailable = await databaseReachable(DATABASE_URL);

describe.skipIf(!dbAvailable)('Bandeja de salida: outboundEmail SENT over the Twenty webhook', () => {
  const tenant = `it-${randomUUID().slice(0, 8)}`;
  const fake = new FakeTwenty();
  let handle: DbHandle;
  let app: FastifyInstance;

  function deliver(record: Record<string, unknown>, eventName = 'outboundEmail.updated') {
    const raw = JSON.stringify({
      targetUrl: 'http://runtime/webhooks/twenty',
      eventName,
      objectMetadata: { id: 'meta', nameSingular: eventName.split('.')[0] },
      workspaceId: 'ws',
      webhookId: 'wh-1',
      eventDate: new Date().toISOString(),
      record,
      updatedFields: ['status', 'sentAt'],
    });
    const ts = String(Date.now());
    return app.inject({ method: 'POST', url: '/webhooks/twenty', payload: raw, headers: { 'content-type': 'application/json', 'x-twenty-webhook-timestamp': ts, 'x-twenty-webhook-signature': signTwentyPayload(SECRET, ts, raw) } });
  }

  function outbound(status: string, extra: Record<string, unknown> = {}) {
    const company = fake.seed('companies', { name: `[TEST] Outbox ${randomUUID().slice(0, 6)}` });
    const task = fake.seed('tasks', { title: 'Seguimiento 1 — Outbox SA 🔔', status: 'TODO', bodyV2: { markdown: 'b', blocknote: null } });
    const box = fake.seed('outboundEmails', { name: 'Seguimiento 1 — Outbox SA', kind: 'FOLLOW_UP', status, tenantId: tenant, emailTo: 'carmen@cliente.example', companyId: company.id, ...extra });
    fake.seed('taskTargets', { taskId: task.id, targetOutboundEmailId: box.id });
    fake.seed('taskTargets', { taskId: task.id, targetCompanyId: company.id });
    return { company, task, box };
  }

  const auditsOf = (id: string) => handle.db.select().from(auditLog).where(and(eq(auditLog.tenantId, tenant), eq(auditLog.action, 'email.outbound_sent'), eq(auditLog.subjectId, id)));
  const eventsOf = () => handle.db.select().from(events).where(and(eq(events.tenantId, tenant), eq(events.type, 'email.outbound_sent')));

  beforeAll(async () => {
    handle = createDb(DATABASE_URL);
    await runMigrations(handle.db);
    app = await buildServer({
      db: handle.db,
      queue: new MemoryRunQueue(),
      // The runtime serves `tenant`: records of another tenant are ignored.
      config: { defaultTenantId: tenant, defaultModelProvider: 'stub', twentyWebhookSecret: SECRET, evaluationDedupeWindowMs: 600_000 },
      events: new EventBus(handle.db, new MemoryEventQueue(), { tenantId: tenant }),
      twenty: fake.client(),
    });
  });

  afterAll(async () => {
    await app?.close();
    await handle?.close();
  });

  it('SENT closes the open task, audit + event once (ids and domains only); a repeated SENT duplicates nothing', async () => {
    const { task, box, company } = outbound('SENT');
    const res = await deliver({ ...box, sentAt: '2026-12-04T09:00:00.000Z' });
    expect(res.statusCode).toBe(200);
    expect(res.json().outbox).toMatchObject({ status: 'processed', outboundEmailId: box.id, taskIds: [task.id], tasksClosed: [task.id], tasks: 'checked' });
    expect(task.status).toBe('DONE');
    const [a] = await auditsOf(String(box.id));
    expect(a).toMatchObject({ subjectType: 'outbound_email', result: 'ok', payload: { outbound_email_id: box.id, kind: 'FOLLOW_UP', company_id: company.id, tasks_closed: [task.id] } });
    expect(JSON.stringify(a!.payload)).not.toContain('carmen@');
    const evs = await eventsOf();
    expect(evs).toHaveLength(1);
    expect(evs[0]!.payload).toMatchObject({ outboundEmailId: box.id, kind: 'FOLLOW_UP', toDomains: ['cliente.example'], tasksClosed: [task.id] });
    expect(JSON.stringify(evs[0]!.payload)).not.toContain('carmen@');

    const patches = fake.count('PATCH', 'tasks');
    const again = await deliver({ ...box, sentAt: '2026-12-04T09:00:00.000Z' });
    expect(again.json().outbox).toMatchObject({ status: 'deduplicated', tasksClosed: [] });
    expect(fake.count('PATCH', 'tasks')).toBe(patches);
    expect(await auditsOf(String(box.id))).toHaveLength(1);
    expect(await eventsOf()).toHaveLength(1);
    // Never a row in email_sends (first emails only): the metrics count the imported copy once.
    expect(await handle.db.select().from(emailSends).where(eq(emailSends.tenantId, tenant))).toHaveLength(0);
  });

  it('a task already DONE is left alone; other statuses and another tenant are ignored', async () => {
    const done = outbound('SENT');
    done.task.status = 'DONE';
    const patches = fake.count('PATCH', 'tasks');
    expect((await deliver(done.box)).json().outbox).toMatchObject({ status: 'processed', taskIds: [done.task.id], tasksClosed: [] });
    expect(fake.count('PATCH', 'tasks')).toBe(patches);

    const draft = outbound('READY');
    expect((await deliver(draft.box)).json().outbox).toMatchObject({ status: 'ignored', reason: 'status READY is not SENT' });
    expect(draft.task.status).toBe('TODO');

    const foreign = outbound('SENT', { tenantId: 'otro-tenant' });
    const r = await deliver(foreign.box);
    expect(r.statusCode).toBe(200);
    expect(r.json().outbox).toMatchObject({ status: 'ignored', foreign_tenant: 'otro-tenant' });
    expect(foreign.task.status).toBe('TODO');
    expect(await auditsOf(String(foreign.box.id))).toHaveLength(0);

    // A hypothesis webhook still answers as before (no `outbox` key).
    const h = await deliver({ id: randomUUID(), name: 'x', status: 'PROPOSED', tenantId: tenant }, 'commercialHypothesis.updated');
    expect(h.json().outbox).toBeUndefined();
  });
});
