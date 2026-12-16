/**
 * Tanda 27: the enrichment lookup budget on a real PostgreSQL (`audit_log` markers
 * `contact.enrich_lookup`). The counts survive a "restart" (a new ledger and service on the same
 * database), two concurrent reservations never take the same last search (advisory lock), the
 * cycle counts from the last Hunter reset (not the 1st), and the markers carry ids and domain
 * only. Each run uses its own far-future day, so earlier runs never count; nothing is deleted
 * (audit_log is append-only). Skipped when the database is not reachable.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditLookupLedger, DailyLookupBudget, ENRICH_LOOKUP_AUDIT_ACTION, EnrichService, StubEnrichProvider } from '../../src/contact-finder/enrich/index.js';
import { createDb, type DbHandle } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { auditLog } from '../../src/db/schema.js';

const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://agentos:agentos_dev@127.0.0.1:5440/agentos';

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
const signal = () => new AbortController().signal;

describe.skipIf(!dbAvailable)('enrichment budget on audit_log (PostgreSQL)', () => {
  let handle: DbHandle;
  const tenant = `it-${randomUUID().slice(0, 8)}`;
  // A day of its own, far in the future (12:00 Madrid), different on every run.
  const year = 2200 + Math.floor(Math.random() * 600);
  const day = `${year}-03-${String(10 + Math.floor(Math.random() * 15)).padStart(2, '0')}`;
  const noon = new Date(`${day}T11:00:00Z`);
  const reset = `${year}-04-${day.slice(8)}`; // the cycle started on the same day of March
  const fixtures = { 'a.example': [{ email: 'ana@a.example', firstName: 'Ana', lastName: null, position: 'CMO', department: 'marketing', confidence: 0.9, sources: [] }] };

  const svc = (now: () => Date, cap: number, cycleCap: number) => {
    const stub = new StubEnrichProvider(fixtures, { resetDate: reset, searches: { used: 0, available: 50, remaining: 50 } });
    return { stub, svc: new EnrichService(stub, new DailyLookupBudget(cap, now, { ledger: new AuditLookupLedger(handle.db), cycleCap })) };
  };

  beforeAll(async () => {
    handle = createDb(DATABASE_URL);
    await runMigrations(handle.db);
  });
  afterAll(async () => {
    await handle?.close();
  });

  it('survives a restart, caps by day and by cycle, and the marker holds ids and domain only', async () => {
    const first = svc(() => noon, 3, 4);
    expect((await first.svc.lookup('a.example', signal(), { tenantId: tenant, runKey: 'run-1', hypothesisId: 'h-1' })).status).toBe('ok');
    expect((await first.svc.lookup('a.example', signal(), { tenantId: tenant, runKey: 'run-1', hypothesisId: 'h-2' })).status).toBe('ok');

    // "Restart": a new service and ledger on the same database see the two lookups.
    const second = svc(() => new Date(noon.getTime() + 3_600_000), 3, 4);
    expect(await second.svc.status(signal())).toMatchObject({ lookupsToday: 2, cycleUsed: 2, cycleCap: 4, resetDate: reset });
    expect((await second.svc.lookup('a.example', signal(), { tenantId: tenant })).status).toBe('ok');
    expect(await second.svc.lookup('a.example', signal(), { tenantId: tenant })).toMatchObject({ status: 'cap_reached', lookupsToday: 3, cap: 3 });

    // Next day: the daily count starts again, the cycle one does not.
    const nextDay = svc(() => new Date(noon.getTime() + 86_400_000), 3, 4);
    expect((await nextDay.svc.lookup('a.example', signal(), { tenantId: tenant })).status).toBe('ok');
    expect(await nextDay.svc.lookup('a.example', signal(), { tenantId: tenant })).toMatchObject({ status: 'budget_exhausted', scope: 'cycle_cap', budget: { cycleUsed: 4, cycleCap: 4 } });

    const rows = await handle.db.select().from(auditLog).where(and(eq(auditLog.tenantId, tenant), eq(auditLog.action, ENRICH_LOOKUP_AUDIT_ACTION)));
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ actor: 'system', subjectType: 'enrich_lookup', subjectId: 'a.example', result: 'ok' });
    expect(Object.keys(rows[0]!.payload).sort()).toEqual(['domain', 'hypothesis_id', 'origin', 'provider', 'run_key']);
    expect(JSON.stringify(rows)).not.toContain('ana@');
  });

  it('two concurrent workers never take the same last search (advisory lock)', async () => {
    const at = new Date(noon.getTime() + 5 * 86_400_000); // a day of this run without markers
    const ledgerA = new AuditLookupLedger(handle.db);
    const ledgerB = new AuditLookupLedger(handle.db);
    const marker = (i: number) => ({ tenantId: tenant, provider: 'stub', domain: `c${i}.example`, runKey: `r${i}`, hypothesisId: null, resetDate: null, origin: 'test' });
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => (i % 2 ? ledgerA : ledgerB).reserve({ now: at, dailyCap: 3, cycleStart: null, cycleCap: null, marker: marker(i) })),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect((await ledgerA.usage(at, null)).usedToday).toBe(3);
  });
});
