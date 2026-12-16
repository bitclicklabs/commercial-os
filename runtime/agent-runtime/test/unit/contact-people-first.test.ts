/**
 * Tanda 27, «personas, no buzones», unit level: phase 2 also when the web only gives a generic
 * mailbox; Hunter asked for people (type=personal + departments); choice of the person (confidence,
 * title or department, priority, domain, suppression, MX); the budget (Hunter `/v2/account` as the
 * source of truth with a reserve, our cycle cap counted from the last `reset_date`, the daily cap,
 * the prudent mode when the account cannot be read, fail closed without a persistent ledger);
 * `contacts:upgrade-generic` (dry run, only system-written generics of DRAFT drafts, greeting,
 * Person, Research, audit, stops at the budget); the setter metric. No real Hunter call: local
 * HTTP stub and the stub provider. Clock frozen where dates matter.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  cycleStartOf,
  DailyLookupBudget,
  EnrichService,
  enrichServiceFromEnv,
  HunterProvider,
  MemoryLookupLedger,
  StubEnrichProvider,
  type EnrichCandidate,
  type ProviderAccount,
} from '../../src/contact-finder/enrich/index.js';
import { ContactFinder, enrichedJobTitle, enrichTrigger, positionOf, type ContactFinderDeps } from '../../src/contact-finder/finder.js';
import { decisionVerdict, roleKindOf } from '../../src/contact-finder/classify.js';
import type { MxResolver } from '../../src/contact-finder/mx.js';
import { buildContactResearchSummary } from '../../src/contact-finder/research.js';
import { chosenPerson } from '../../src/contact-finder/step.js';
import { isGenericMailbox, personaliseGreeting, runUpgradeGeneric, UPGRADE_GENERIC_AUDIT_ACTION } from '../../src/contact-finder/upgrade-generic.js';
import { contactResearchQuery } from '../../src/contact-finder/research.js';
import type { Db } from '../../src/db/client.js';
import { SUPPRESSION_NOTE_TITLE, type SuppressionList } from '../../src/inbound/suppression-list.js';
import { recipientKind, recipientMix } from '../../src/metrics/setter.js';
import { randomUUID } from 'node:crypto';
import type { AgentContext } from '../../src/agents/agent.js';
import { EmailDrafterAgent } from '../../src/agents/email-drafter.js';
import { StubProvider } from '../../src/providers/index.js';
import { desiredEmailDrafterVersion } from '../../src/seed/email-drafter-seed.js';
import { createDefaultToolRegistry, parseToolPolicy, ToolExecutor } from '../../src/tools/index.js';
import { FakeTwenty } from '../helpers/fake-twenty.js';
import { FakeWeb } from '../helpers/fake-web.js';

const EMPTY: SuppressionList = { emails: new Set(), domains: new Set() };
const mxOk: MxResolver = async () => 'ok';
const signal = () => new AbortController().signal;
const filler = 'Llevamos cuarenta años elaborando conservas artesanas en la costa. '.repeat(6);

/** A web that publishes only `info@` (the 76 % case). */
function genericWeb(domain: string, local = 'info'): FakeWeb {
  return new FakeWeb().page(`https://${domain}/`, `<html><body><p>${filler}</p><p>Escríbenos: <a href="mailto:${local}@${domain}">${local}@${domain}</a></p></body></html>`);
}

const person = (email: string, o: Partial<EnrichCandidate> = {}): EnrichCandidate => ({
  email,
  firstName: 'Ana',
  lastName: 'Ruiz',
  position: 'Responsable de Marketing',
  department: 'marketing',
  confidence: 0.9,
  sources: [],
  ...o,
});

function finder(web: FakeWeb, extra: Partial<ContactFinderDeps> = {}): ContactFinder {
  return new ContactFinder({ web: web.deps(), render: { endpoint: null }, mx: mxOk, allowReservedDomains: true, ...extra });
}

function service(fixtures: Record<string, EnrichCandidate[]>, opts: { quota?: ProviderAccount | null; cap?: number; cycleCap?: number | null; reserve?: number; now?: () => Date } = {}) {
  const stub = new StubEnrichProvider(fixtures, opts.quota === undefined ? { resetDate: '2027-01-16', searches: { used: 0, available: 50, remaining: 50 } } : opts.quota);
  const ledger = new MemoryLookupLedger();
  const svc = new EnrichService(stub, new DailyLookupBudget(opts.cap ?? 25, opts.now ?? (() => new Date()), { ledger, cycleCap: opts.cycleCap ?? 45 }), {
    reserveSearches: opts.reserve ?? 5,
  });
  return { stub, ledger, svc };
}

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// Phase 2 trigger and the choice of the person
// ---------------------------------------------------------------------------

describe('phase 2 when the web only gives a generic mailbox', () => {
  const D = 'bodegas-genericas.example';

  it('generic only + VALIDATED: Hunter is asked, the person wins, the generic stays as the alternative', async () => {
    const { stub, svc } = service({ [D]: [person(`ana.ruiz@${D}`)] });
    const r = await finder(genericWeb(D), { enrich: svc }).find({ companyName: 'Bodegas', domain: D, allowEnrich: true, suppression: EMPTY, enrichContext: { tenantId: 't', runKey: 'run-1', hypothesisId: 'h-1' } }, signal());
    expect(stub.calls).toEqual([D]);
    expect(r.enrich).toMatchObject({ status: 'ok', trigger: 'generic_only' });
    expect(r.chosen).toMatchObject({ email: `ana.ruiz@${D}`, origin: 'stub' });
    expect(r.alternative).toMatchObject({ email: `info@${D}` });
    expect(chosenPerson(r)).toMatchObject({ email: `ana.ruiz@${D}`, firstName: 'Ana', lastName: 'Ruiz', jobTitle: 'Responsable de Marketing' });
    const summary = buildContactResearchSummary(r, { hypothesisName: 'H', emailTo: 'written', triage: null });
    expect(summary).toContain(`Alternativa: info@${D} (buzón genérico publicado en la web`);
    expect(summary).toContain('la web solo publica un buzón genérico; se buscan personas');
  });

  it('a relevant function mailbox on the web is enough: no lookup', async () => {
    for (const local of ['marketing', 'eventos', 'comunicacion', 'mkt', 'comercial']) {
      const { stub, svc } = service({ [D]: [person(`ana.ruiz@${D}`)] });
      const r = await finder(genericWeb(D, local), { enrich: svc }).find({ companyName: 'B', domain: D, allowEnrich: true, suppression: EMPTY }, signal());
      expect(r.chosen?.email).toBe(`${local}@${D}`);
      expect(r.enrich.status).toBe('not_needed');
      expect(stub.calls).toEqual([]);
    }
  });

  it('not VALIDATED (allowEnrich false): the generic is kept and nothing is asked', async () => {
    const { stub, svc } = service({ [D]: [person(`ana.ruiz@${D}`)] });
    const r = await finder(genericWeb(D), { enrich: svc }).find({ companyName: 'B', domain: D, allowEnrich: false, suppression: EMPTY }, signal());
    expect(r.chosen?.email).toBe(`info@${D}`);
    expect(r.enrich.status).toBe('not_asked');
    expect(stub.calls).toEqual([]);
  });

  it('enrichTrigger: none -> no_contact, generic -> generic_only, function or person -> null', () => {
    expect(enrichTrigger(null)).toBe('no_contact');
    expect(enrichTrigger({ tier: 3 })).toBe('generic_only');
    expect(enrichTrigger({ tier: 4 })).toBe('generic_only');
    expect(enrichTrigger({ tier: 2 })).toBeNull();
    expect(enrichTrigger({ tier: 1 })).toBeNull();
  });

  it('invalid people are never chosen: the generic stays (confidence < 0.7, no title nor department, other domain, suppressed)', async () => {
    const cases: Array<[string, EnrichCandidate, SuppressionList]> = [
      ['low confidence', person(`ana.ruiz@${D}`, { confidence: 0.65 }), EMPTY],
      ['no title nor department', person(`ana.ruiz@${D}`, { position: null, department: null }), EMPTY],
      ['other domain', person('ana.ruiz@gmail.com'), EMPTY],
      ['suppressed', person(`ana.ruiz@${D}`), { emails: new Set([`ana.ruiz@${D}`]), domains: new Set() }],
    ];
    for (const [why, cand, list] of cases) {
      const { svc } = service({ [D]: [cand] });
      const r = await finder(genericWeb(D), { enrich: svc }).find({ companyName: 'B', domain: D, allowEnrich: true, suppression: list }, signal());
      expect(r.chosen?.email, why).toBe(`info@${D}`);
      expect(r.alternative ?? null, why).toBeNull();
    }
  });

  it('a domain without MX: the person is not chosen', async () => {
    const { svc } = service({ [D]: [person(`ana.ruiz@mail.${D}`)] });
    const mx: MxResolver = async (d) => (d === `mail.${D}` ? 'none' : 'ok');
    const r = await finder(genericWeb(D), { enrich: svc, mx }).find({ companyName: 'B', domain: D, allowEnrich: true, suppression: EMPTY }, signal());
    expect(r.chosen?.email).toBe(`info@${D}`);
  });

  it('priority: marketing/communication > management > sales > purchasing, whatever the confidence', async () => {
    const { svc } = service({
      [D]: [
        person(`compras@x.${D}`, { email: `luis.compras@${D}`, firstName: 'Luis', position: 'Jefe de Compras', department: 'procurement', confidence: 0.99 }),
        person(`x@${D}`, { email: `pedro.ventas@${D}`, firstName: 'Pedro', position: 'Director Comercial', department: 'sales', confidence: 0.97 }),
        person(`x@${D}`, { email: `carmen.ceo@${D}`, firstName: 'Carmen', position: null, department: 'executive', confidence: 0.95 }),
        person(`x@${D}`, { email: `eva.com@${D}`, firstName: 'Eva', position: 'Communications Manager', department: 'communication', confidence: 0.75 }),
      ],
    });
    const r = await finder(genericWeb(D), { enrich: svc }).find({ companyName: 'B', domain: D, allowEnrich: true, suppression: EMPTY }, signal());
    expect(r.chosen?.email).toBe(`eva.com@${D}`);
    const ranked = r.candidates.filter((c) => c.origin === 'stub').map((c) => [c.email, c.roleKind]);
    expect(ranked).toEqual([
      [`eva.com@${D}`, 'marketing'],
      [`carmen.ceo@${D}`, 'gerencia'],
      [`pedro.ventas@${D}`, 'comercial'],
      [`luis.compras@${D}`, 'compras'],
    ]);
  });

  it('decision level with real titles (live test 2026-12-16): no administrators nor assistants', () => {
    const verdict = (position: string, department: string, seniority: string | null = null) => {
      const title = enrichedJobTitle(position, department);
      return decisionVerdict({ position: positionOf(title), roleKind: roleKindOf(title), seniority }).ok;
    };
    expect(verdict('Project Management Administrator', 'management', 'senior')).toBe(false);
    expect(verdict('Sales Assistant', 'sales', 'senior')).toBe(false);
    expect(verdict('Marketing Intern', 'marketing')).toBe(false);
    expect(verdict('Office Administrative', 'executive', 'executive')).toBe(false);
    expect(verdict('Marketing Manager', 'marketing')).toBe(true);
    expect(verdict('Brand Manager', 'marketing')).toBe(true);
    expect(verdict('Head of Events', 'marketing')).toBe(true);
    expect(verdict('Director General', 'executive')).toBe(true);
    expect(verdict('CEO', 'executive')).toBe(true);
    expect(verdict('Marketing Specialist', 'marketing')).toBe(true);
    expect(verdict('Key Account', 'sales', 'senior')).toBe(false); // sales without a decision word
    expect(verdict('Jefa de Compras', 'procurement')).toBe(true);
    // Department only: marketing needs seniority; management needs a title.
    expect(decisionVerdict({ position: null, roleKind: 'marketing', seniority: 'senior' }).ok).toBe(true);
    expect(decisionVerdict({ position: null, roleKind: 'gerencia', seniority: 'executive' }).ok).toBe(false);
  });

  it('the Koster Keunen case: only an administrator -> the generic stays (better a mailbox than the wrong person)', async () => {
    const { svc } = service({
      [D]: [person(`agermain@${D}`, { firstName: 'Adam', lastName: 'Germain', position: 'Project Management Administrator', department: 'management', seniority: 'senior', confidence: 0.95 })],
    });
    const r = await finder(genericWeb(D), { enrich: svc }).find({ companyName: 'B', domain: D, allowEnrich: true, suppression: EMPTY }, signal());
    expect(r.chosen?.email).toBe(`info@${D}`);
    const adam = r.candidates.find((c) => c.email === `agermain@${D}`)!;
    expect(adam.decision).toEqual({ ok: false, reason: 'cargo de apoyo, no decide' });
    expect(buildContactResearchSummary(r, { hypothesisName: 'H', emailTo: 'written', triage: null })).toContain('sin nivel de decisión (cargo de apoyo, no decide): no se escribe en Email to');
    // With a real decision maker next to him, she wins.
    const both = service({
      [D]: [
        person(`agermain@${D}`, { firstName: 'Adam', position: 'Project Management Administrator', department: 'management', seniority: 'senior', confidence: 0.95 }),
        person(`lucia.mora@${D}`, { firstName: 'Lucía', lastName: 'Mora', position: 'Directora General', department: 'executive', seniority: 'executive', confidence: 0.8 }),
      ],
    });
    const r2 = await finder(genericWeb(D), { enrich: both.svc }).find({ companyName: 'B', domain: D, allowEnrich: true, suppression: EMPTY }, signal());
    expect(r2.chosen?.email).toBe(`lucia.mora@${D}`);
  });

  it('department words the role patterns understand', () => {
    expect(enrichedJobTitle(null, 'executive')).toBe('departamento: dirección general');
    expect(enrichedJobTitle(null, 'management')).toBe('departamento: gerencia');
    expect(enrichedJobTitle('Brand Lead', 'marketing')).toBe('Brand Lead (departamento: marketing)');
    expect(enrichedJobTitle('Marketing Director', 'marketing')).toBe('Marketing Director');
    expect(enrichedJobTitle(null, null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Hunter client: people query and /v2/account
// ---------------------------------------------------------------------------

describe('Hunter client: people query and the account quota (local HTTP stub)', () => {
  let server: http.Server;
  let base = '';
  const seen: string[] = [];
  let account: unknown = null;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      seen.push(req.url ?? '');
      res.setHeader('content-type', 'application/json');
      if ((req.url ?? '').startsWith('/v2/account')) {
        if (account === null) {
          res.statusCode = 500;
          res.end(JSON.stringify({ errors: [{ id: 'server_error', code: 500, details: 'boom' }] }));
        } else res.end(JSON.stringify(account));
        return;
      }
      res.end(JSON.stringify({ data: { domain: 'x.es', emails: [{ value: 'ana.ruiz@x.es', type: 'personal', confidence: 92, first_name: 'Ana', last_name: 'Ruiz', position: 'CMO', department: 'marketing', sources: [] }] }, meta: { results: 1 } }));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('GET /v2/account -> reset_date and searches left (available - used); free, no search consumed', async () => {
    account = { data: { plan_name: 'Free', reset_date: '2027-01-16', requests: { searches: { used: 12, available: 50 }, verifications: { used: 0, available: 100 } } } };
    const hunter = new HunterProvider({ apiKey: 'k', baseUrl: base, minIntervalMs: 0 });
    expect(await hunter.account(signal())).toEqual({ resetDate: '2027-01-16', searches: { used: 12, available: 50, remaining: 38 } });
    expect(seen.at(-1)).toBe('/v2/account?api_key=k');
    account = { data: { reset_date: '2027-01-16', requests: { searches: { used: 49, available: 50, remaining: 1 } } } };
    expect((await hunter.account(signal())).searches.remaining).toBe(1);
  });

  it('the service reads the account before searching and refuses at the reserve (enrich_budget_exhausted)', async () => {
    account = { data: { reset_date: '2027-01-16', requests: { searches: { used: 45, available: 50 } } } };
    const hunter = new HunterProvider({ apiKey: 'k', baseUrl: base, minIntervalMs: 0 });
    const svc = new EnrichService(hunter, new DailyLookupBudget(25, () => new Date(), { ledger: new MemoryLookupLedger(), cycleCap: 45 }), { reserveSearches: 5, requirePersistentLedger: false });
    const before = seen.length;
    const out = await svc.lookup('x.es', signal(), { tenantId: 't', runKey: 'r' });
    expect(out).toMatchObject({ status: 'budget_exhausted', scope: 'provider_reserve', budget: { providerRemaining: 5, reserve: 5, resetDate: '2027-01-16', mode: 'account' } });
    expect(seen.slice(before)).toEqual(['/v2/account?api_key=k']);
  });

  it('the real provider is never asked without a persistent ledger (fail closed)', async () => {
    account = { data: { reset_date: '2027-01-16', requests: { searches: { used: 0, available: 50 } } } };
    const hunter = new HunterProvider({ apiKey: 'k', baseUrl: base, minIntervalMs: 0 });
    const svc = new EnrichService(hunter, new DailyLookupBudget(25));
    const before = seen.length;
    expect(await svc.lookup('x.es', signal())).toMatchObject({ status: 'error', code: 'ENRICH_BUDGET_UNAVAILABLE' });
    expect(seen.length).toBe(before);
  });

  it('account down -> prudent mode: at most 2 lookups per run, the daily cap still applies', async () => {
    account = null;
    const hunter = new HunterProvider({ apiKey: 'k', baseUrl: base, minIntervalMs: 0 });
    const svc = new EnrichService(hunter, new DailyLookupBudget(3, () => new Date(), { ledger: new MemoryLookupLedger(), cycleCap: 45 }), { requirePersistentLedger: false });
    const ctx = { tenantId: 't', runKey: 'run-a' };
    expect((await svc.lookup('a.es', signal(), ctx)).status).toBe('ok');
    expect((await svc.lookup('b.es', signal(), ctx)).status).toBe('ok');
    expect(await svc.lookup('c.es', signal(), ctx)).toMatchObject({ status: 'budget_exhausted', scope: 'prudent_run_cap', budget: { mode: 'prudent', runCap: 2 } });
    expect((await svc.lookup('c.es', signal(), { tenantId: 't', runKey: 'run-b' })).status).toBe('ok');
    expect(await svc.lookup('d.es', signal(), { tenantId: 't', runKey: 'run-b' })).toMatchObject({ status: 'cap_reached', lookupsToday: 3, cap: 3 });
  });
});

// ---------------------------------------------------------------------------
// Budget: provider quota, cycle cap since the last reset, daily cap, per-run cache
// ---------------------------------------------------------------------------

describe('lookup budget', () => {
  it('cycle start = same day of the previous month at 00:00 Madrid (clamped), not the 1st', () => {
    expect(cycleStartOf('2027-01-16')!.toISOString()).toBe('2026-12-15T23:00:00.000Z');
    expect(cycleStartOf('2027-03-31')!.toISOString()).toBe('2027-02-27T23:00:00.000Z');
    expect(cycleStartOf('2026-07-16')!.toISOString()).toBe('2026-06-15T22:00:00.000Z');
    expect(cycleStartOf('roto')).toBeNull();
  });

  it('the account is read once per run and decremented locally; the reserve stops the third lookup', async () => {
    const D = 'a.example';
    const { stub, svc } = service({ [D]: [person(`ana@${D}`)], 'b.example': [person('ana@b.example')], 'c.example': [] }, { quota: { resetDate: '2027-01-16', searches: { used: 43, available: 50, remaining: 7 } } });
    const ctx = { tenantId: 't', runKey: 'run-1' };
    expect((await svc.lookup(D, signal(), ctx)).status).toBe('ok');
    expect((await svc.lookup('b.example', signal(), ctx)).status).toBe('ok');
    expect(await svc.lookup('c.example', signal(), ctx)).toMatchObject({ status: 'budget_exhausted', scope: 'provider_reserve' });
    expect(stub.accountCalls).toBe(1);
    expect(stub.calls).toEqual([D, 'b.example']);
  });

  it('our cycle cap counts markers since the last reset (a marker of the previous cycle does not count)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T21:00:00Z')); // 22:00 Madrid, 15/12: previous cycle
    const { svc, ledger } = service({}, { cycleCap: 2, cap: 25 });
    expect((await svc.lookup('a.example', signal(), { tenantId: 't' })).status).toBe('ok');
    vi.setSystemTime(new Date('2026-12-16T10:00:00Z')); // new cycle (reset on the 16th)
    expect((await svc.lookup('b.example', signal(), { tenantId: 't' })).status).toBe('ok');
    expect((await svc.lookup('c.example', signal(), { tenantId: 't' })).status).toBe('ok');
    expect(await svc.lookup('d.example', signal(), { tenantId: 't' })).toMatchObject({ status: 'budget_exhausted', scope: 'cycle_cap', budget: { cycleUsed: 2, cycleCap: 2 } });
    expect(ledger.markers.map((m) => m.domain)).toEqual(['a.example', 'b.example', 'c.example']);
    expect(ledger.markers[1]).toMatchObject({ tenantId: 't', resetDate: '2027-01-16', origin: 'contact_step' });
  });

  it('daily cap per local day (Madrid), from the ledger', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T10:00:00Z'));
    const { svc } = service({}, { cap: 1 });
    expect((await svc.lookup('a.example', signal())).status).toBe('ok');
    expect(await svc.lookup('b.example', signal())).toMatchObject({ status: 'cap_reached', lookupsToday: 1, cap: 1 });
    vi.setSystemTime(new Date('2026-12-16T23:30:00Z')); // 00:30 on the 17th in Madrid
    expect((await svc.lookup('b.example', signal())).status).toBe('ok');
  });

  it('budget exhausted in the finder: generic kept, the output says enrich_budget_exhausted', async () => {
    const D = 'bodegas-genericas.example';
    const { stub, svc } = service({ [D]: [person(`ana.ruiz@${D}`)] }, { quota: { resetDate: '2027-01-16', searches: { used: 46, available: 50, remaining: 4 } } });
    const r = await finder(genericWeb(D), { enrich: svc }).find({ companyName: 'B', domain: D, allowEnrich: true, suppression: EMPTY }, signal());
    expect(r.chosen?.email).toBe(`info@${D}`);
    expect(r.enrich.status).toBe('budget_exhausted');
    expect(r.enrich.message).toMatch(/^enrich_budget_exhausted: quedan 4 búsquedas/);
    expect(stub.calls).toEqual([]);
    expect(buildContactResearchSummary(r, { hypothesisName: 'H', emailTo: 'written', triage: null })).toContain('presupuesto agotado (enrich_budget_exhausted');
  });

  it('env: cycle cap and reserve; hunter counts on audit_log, the stub in memory', () => {
    const svc = enrichServiceFromEnv({ ENRICH_MAX_LOOKUPS_PER_CYCLE: '30', ENRICH_RESERVE_SEARCHES: '8' });
    expect(svc.budget.cycleCap).toBe(30);
    expect(svc.reserveSearches).toBe(8);
    expect(svc.budget.ledger.persistent).toBe(false);
    expect(enrichServiceFromEnv({}).budget.cycleCap).toBe(45);
    expect(enrichServiceFromEnv({}).reserveSearches).toBe(5);
    expect(enrichServiceFromEnv({ ENRICH_PROVIDER: 'hunter', ENRICH_API_KEY: 'k' }).budget.ledger.persistent).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// contacts:upgrade-generic
// ---------------------------------------------------------------------------

function fakeDb(): { db: Db; rows: Array<Record<string, unknown>> } {
  const rows: Array<Record<string, unknown>> = [];
  const db = { insert: () => ({ values: (row: Record<string, unknown>) => ({ returning: async () => (rows.push(row), [row]) }) }) } as unknown as Db;
  return { db, rows };
}

const links = (d: string) => ({ primaryLinkUrl: d, primaryLinkLabel: '', secondaryLinks: [] });

describe('contacts:upgrade-generic', () => {
  const TENANT = 'publiexpe';
  const D = 'bodegas-genericas.example';
  const D2 = 'quesos-genericos.example';

  function world() {
    const fake = new FakeTwenty();
    fake.seed('notes', { title: SUPPRESSION_NOTE_TITLE, bodyV2: { markdown: '- @competidor.es — 2026-09-01 — no contactar', blocknote: null } });
    const c1 = fake.seed('companies', { name: 'Bodegas Genéricas', domainName: links(D) });
    const c2 = fake.seed('companies', { name: 'Quesos Genéricos', domainName: links(D2) });
    const base = { status: 'VALIDATED', tenantId: TENANT, decisionMakerId: null, commercialSignalId: null };
    const body = 'Hola, equipo de Bodegas Genéricas:\n\nOs escribo por la feria.\n\nJesús';
    const research = (h: { id?: unknown }, companyId: unknown, chosen: string, emailTo = 'written') =>
      fake.seed('researches', { name: `Contacto — X`, researchType: 'CONTACT_DISCOVERY', query: contactResearchQuery(String(h.id), D), companyId, tenantId: TENANT, structuredResult: { chosen: { email: chosen }, email_to: emailTo } });
    const hSys = fake.seed('commercialHypotheses', { ...base, name: 'Sistema', companyId: c1.id, emailTo: `info@${D}`, emailStatus: 'DRAFT', emailBody: body });
    research(hSys, c1.id, `info@${D}`);
    const hHuman = fake.seed('commercialHypotheses', { ...base, name: 'Humano', companyId: c1.id, emailTo: `contacto@${D}`, emailStatus: 'DRAFT', emailBody: body });
    research(hHuman, c1.id, `info@${D}`);
    const hReady = fake.seed('commercialHypotheses', { ...base, name: 'Revisado', companyId: c1.id, emailTo: `info@${D}`, emailStatus: 'READY', emailBody: body });
    research(hReady, c1.id, `info@${D}`);
    const hSent = fake.seed('commercialHypotheses', { ...base, name: 'Enviado', companyId: c1.id, emailTo: `info@${D}`, emailStatus: 'SENT', emailBody: body });
    const hPerson = fake.seed('commercialHypotheses', { ...base, name: 'Ya persona', companyId: c1.id, emailTo: `luis@${D}`, emailStatus: 'DRAFT', emailBody: body });
    const hNoPerson = fake.seed('commercialHypotheses', { ...base, name: 'Sin persona', companyId: c2.id, emailTo: `info@${D2}`, emailStatus: 'DRAFT', emailBody: 'Hola:\n\nTexto.' });
    research(hNoPerson, c2.id, `info@${D2}`);
    const web = genericWeb(D);
    web.page(`https://${D2}/`, `<html><body><p>${filler}</p><p>info@${D2}</p></body></html>`);
    return { fake, hSys, hHuman, hReady, hSent, hPerson, hNoPerson, web };
  }

  it('dry run: lists only system-written generics of DRAFT drafts, reports the human ones, searches and writes nothing', async () => {
    const w = world();
    const { svc, stub } = service({ [D]: [person(`ana.ruiz@${D}`)] });
    const { db, rows } = fakeDb();
    const r = await runUpgradeGeneric({ db, twenty: w.fake.client(), enrich: svc, finder: { web: w.web.deps(), render: { endpoint: null }, mx: mxOk, allowReservedDomains: true } }, { tenantId: TENANT });
    expect(r.dry_run).toBe(true);
    expect(r.eligible.map((e) => e.hypothesis_name).sort()).toEqual(['Sin persona', 'Sistema']);
    expect(r.human_owned).toEqual([expect.objectContaining({ hypothesis_name: 'Humano', reason: expect.stringContaining('puesto por una persona') })]);
    expect(r.skipped.map((s) => s.hypothesis_name).sort()).toEqual(['Enviado', 'Revisado']);
    // Already approved or sent: skipped for that reason, never labelled «puesto por una persona».
    expect(r.skipped.find((x) => x.hypothesis_name === 'Enviado')!.reason).toBe('omitida: el borrador ya está aprobado o enviado (SENT); no se toca');
    expect(r.skipped.find((x) => x.hypothesis_name === 'Revisado')!.reason).toBe('omitida: el borrador ya está aprobado o enviado (READY); no se toca');
    expect(r.budget).toMatchObject({ providerRemaining: 50, reserve: 5 });
    expect(r.lookups_possible).toBe(25);
    expect(stub.calls).toEqual([]);
    expect(rows).toEqual([]);
    expect(w.fake.count('PATCH', 'commercialHypotheses')).toBe(0);
    expect(w.web.requests).toEqual([]);
  });

  it('--apply: person found -> emailTo + greeting + Person + Research + audit; no person -> nothing changes', async () => {
    const w = world();
    const { svc, stub } = service({ [D]: [person(`ana.ruiz@${D}`)] });
    const { db, rows } = fakeDb();
    const r = await runUpgradeGeneric({ db, twenty: w.fake.client(), enrich: svc, finder: { web: w.web.deps(), render: { endpoint: null }, mx: mxOk, allowReservedDomains: true } }, { tenantId: TENANT, apply: true, limit: 10 });
    const byName = Object.fromEntries(r.processed.map((p) => [p.hypothesis_name, p]));
    expect(byName.Sistema).toMatchObject({ outcome: 'upgraded', person_email: `ana.ruiz@${D}`, greeting: 'personalised' });
    expect(byName['Sin persona']).toMatchObject({ outcome: 'no_person' });
    expect(stub.calls.sort()).toEqual([D, D2]);

    const hSys = w.fake.tables.commercialHypotheses.find((h) => h.id === w.hSys.id)!;
    expect(hSys.emailTo).toBe(`ana.ruiz@${D}`);
    expect(hSys.emailStatus).toBe('DRAFT');
    expect(String(hSys.emailBody).split('\n')[0]).toBe('Hola, Ana:');
    expect(String(hSys.emailBody)).toContain('Os escribo por la feria.');
    for (const h of [w.hHuman, w.hReady, w.hSent, w.hPerson, w.hNoPerson]) {
      const now = w.fake.tables.commercialHypotheses.find((x) => x.id === h.id)!;
      expect(now.emailTo).toBe(h.emailTo);
      expect(now.emailBody).toBe(h.emailBody);
    }
    const people = w.fake.tables.people;
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ name: { firstName: 'Ana', lastName: 'Ruiz' }, jobTitle: 'Responsable de Marketing' });
    const research = w.fake.tables.researches.find((x) => String(x.query).endsWith('mejora:generico'))!;
    expect(research.name).toBe('Contacto (persona) — Bodegas Genéricas');
    expect(String(research.summary)).toContain(`Mejora del destinatario: info@${D}`);
    expect(String(research.summary)).toContain(`Alternativa: info@${D}`);
    expect(rows.map((x) => [x.action, x.subjectId, (x.details as { outcome: string }).outcome]).sort()).toEqual(
      [
        [UPGRADE_GENERIC_AUDIT_ACTION, w.hNoPerson.id, 'no_person'],
        [UPGRADE_GENERIC_AUDIT_ACTION, w.hSys.id, 'upgraded'],
      ].sort(),
    );
    expect(JSON.stringify(rows)).not.toContain('ana.ruiz');
    // Nothing deleted.
    expect(w.fake.count('DELETE', 'commercialHypotheses') + w.fake.count('DELETE', 'researches')).toBe(0);
  });

  it('--apply stops at the budget: the rest stays pending, nothing changed', async () => {
    const w = world();
    const { svc, stub } = service({ [D]: [person(`ana.ruiz@${D}`)] }, { quota: { resetDate: '2027-01-16', searches: { used: 45, available: 50, remaining: 5 } } });
    const { db } = fakeDb();
    const r = await runUpgradeGeneric({ db, twenty: w.fake.client(), enrich: svc, finder: { web: w.web.deps(), render: { endpoint: null }, mx: mxOk, allowReservedDomains: true } }, { tenantId: TENANT, apply: true });
    expect(r.processed).toHaveLength(1);
    expect(r.processed[0]).toMatchObject({ outcome: 'budget_exhausted' });
    expect(r.pending).toBe(1);
    expect(stub.calls).toEqual([]);
    expect(w.fake.count('PATCH', 'commercialHypotheses')).toBe(0);
  });

  it('greeting: only the generic greeting of the drafter is replaced', () => {
    expect(personaliseGreeting('Hola:\n\nTexto', 'Ana')).toBe('Hola, Ana:\n\nTexto');
    expect(personaliseGreeting('\nHola, equipo de Bodegas Genéricas:\nTexto', 'Ana')).toBe('\nHola, Ana:\nTexto');
    expect(personaliseGreeting('Buenos días:\nTexto', 'Ana')).toBe('Hola, Ana:\nTexto');
    expect(personaliseGreeting('Hola, Marta:\nTexto', 'Ana')).toBeNull();
    expect(personaliseGreeting('Estimado equipo, os escribo...', 'Ana')).toBeNull();
    expect(isGenericMailbox('info@x.es')).toBe(true);
    expect(isGenericMailbox('marketing@x.es')).toBe(false);
    expect(isGenericMailbox('ana.ruiz@x.es')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// EmailDrafter: the person found is greeted by name
// ---------------------------------------------------------------------------

describe('EmailDrafter: generic web + person from the provider', () => {
  it('emailTo = the person, the prompt carries her as the contact, the step says the alternative', async () => {
    const D = 'bodegas-genericas.example';
    const fake = new FakeTwenty();
    fake.seed('notes', { title: SUPPRESSION_NOTE_TITLE, bodyV2: { markdown: '- @otra.es', blocknote: null } });
    const company = fake.seed('companies', { name: 'Bodegas Genéricas', domainName: links(D) });
    const hyp = fake.seed('commercialHypotheses', { name: 'Bodegas — Feria', status: 'VALIDATED', need: 'Regalos', whyNow: 'Feria', evidence: [], companyId: company.id, commercialSignalId: null, decisionMakerId: null, tenantId: 'publiexpe' });
    const { svc, ledger } = service({ [D]: [person(`ana.ruiz@${D}`)] });
    const v = desiredEmailDrafterVersion();
    const provider = new StubProvider({ responses: [JSON.stringify({ asunto: 'Material para vuestro stand', cuerpo: 'Hola, Ana:\n\nSoy Jesús, de PubliEXPE, expertos en merchandising. Os escribo por la feria.\n\n¿Te mando dos propuestas?\n\nUn saludo,' })] });
    const executionId = `exec-${randomUUID().slice(0, 8)}`;
    const ctx: AgentContext = {
      tenantId: 'publiexpe',
      executionId,
      agent: { id: 'agent-1', name: 'Agent', role: null },
      version: { id: 'v1', version: 1, model: v.model, modelProvider: 'stub', systemPrompt: v.systemPrompt, configuration: v.configuration },
      input: { hypothesis_id: hyp.id },
      provider,
      signal: signal(),
      tools: new ToolExecutor(
        createDefaultToolRegistry({ twenty: fake.client(), contacts: { web: genericWeb(D).deps(), render: { endpoint: null }, mx: mxOk, allowReservedDomains: true, enrich: svc } }),
        parseToolPolicy(v.configuration),
        { tenantId: 'publiexpe', executionId, agentId: 'agent-1', stage: 'TEST' },
        signal(),
      ),
    };
    const { output } = await new EmailDrafterAgent().run(ctx);
    expect(output).toMatchObject({ outcome: 'SUCCESS', contact: { status: 'done', email: `ana.ruiz@${D}`, person: { firstName: 'Ana', lastName: 'Ruiz' }, alternative: `info@${D}`, warnings: [] } });
    expect(hyp).toMatchObject({ emailTo: `ana.ruiz@${D}` });
    expect(provider.requests[0]!.messages[0]!.content).toContain('"firstName": "Ana"');
    expect(ledger.markers).toEqual([expect.objectContaining({ tenantId: 'publiexpe', runKey: executionId, hypothesisId: hyp.id, domain: D })]);
  });
});

// ---------------------------------------------------------------------------
// Setter metric
// ---------------------------------------------------------------------------

describe('setter metric: first contacts to a named person vs a generic mailbox', () => {
  it('classifies by the address and gives percentages', () => {
    expect(recipientKind('maria.lopez@x.es')).toBe('persona');
    expect(recipientKind('info@x.es')).toBe('buzon_generico');
    expect(recipientKind('marketing@x.es')).toBe('buzon_funcion');
    expect(recipientKind('rrhh@x.es')).toBe('otros');
    expect(recipientMix(['maria.lopez@x.es', 'info@x.es', 'contacto@y.es', 'marketing@z.es'])).toEqual({
      persona: 1,
      buzon_generico: 2,
      buzon_funcion: 1,
      otros: 0,
      pct_persona: 25,
      pct_generico: 50,
    });
    expect(recipientMix([])).toMatchObject({ pct_persona: null, pct_generico: null });
  });
});
