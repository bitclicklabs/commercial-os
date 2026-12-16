/**
 * EnrichService: provider + lookup budget + cost accounting.
 *
 * Budget (tanda 27; the provider is the source of truth):
 * 1. Before searching, the provider account is read (Hunter `GET /v2/account`, free), once per
 *    run (`EnrichContext.runKey`) and then decremented by one per lookup. If the searches left are
 *    at or below `ENRICH_RESERVE_SEARCHES` (kept for the user's manual searches) nothing is asked:
 *    `budget_exhausted` (`enrich_budget_exhausted` in the outputs) and the generic mailbox stays.
 * 2. Our own caps, counted on markers that survive a restart (`audit_log`
 *    `contact.enrich_lookup`, src/contact-finder/enrich/budget.ts): `ENRICH_MAX_LOOKUPS_PER_DAY`
 *    per local day (Europe/Madrid) and `ENRICH_MAX_LOOKUPS_PER_CYCLE` since the start of the
 *    provider cycle (the last `reset_date`, NOT the 1st of the month).
 * 3. If the account cannot be read: prudent mode, only the daily cap and at most
 *    `ENRICH_PRUDENT_MAX_PER_RUN` (2) lookups per run.
 *
 * Env:
 * - `ENRICH_PROVIDER`: `stub` (default; fixtures of reserved test domains only) or `hunter`.
 *   `hunter` without `ENRICH_API_KEY` falls back to the stub (and says so in `warning`).
 * - `ENRICH_API_KEY`: Hunter.io key.
 * - `ENRICH_MAX_LOOKUPS_PER_DAY` (default 25), `ENRICH_MAX_LOOKUPS_PER_CYCLE` (default 45),
 *   `ENRICH_RESERVE_SEARCHES` (default 5).
 * - `ENRICH_COST_PER_LOOKUP_EUR` (default 0.10): cost recorded per lookup with results (Hunter
 *   only counts a search that returns something; the stub costs 0).
 *
 * The real provider needs the persistent ledger (the worker registers its database with
 * `registerEnrichDb`); without it no lookup is made (`ENRICH_BUDGET_UNAVAILABLE`): fail closed.
 */
import type { Db } from '../../db/client.js';
import { AuditLookupLedger, cycleStartOf, ENRICH_TIMEZONE, LedgerUnavailableError, MemoryLookupLedger, type LookupLedger } from './budget.js';
import { HunterProvider } from './hunter.js';
import { StubEnrichProvider } from './stub.js';
import { EnrichError, type BudgetExhaustedScope, type EnrichBudgetState, type EnrichContext, type EnrichOutcome, type EnrichProvider, type ProviderAccount } from './types.js';

export * from './types.js';
export * from './budget.js';
export { HunterProvider, HUNTER_BASE_URL, HUNTER_DEPARTMENTS, HUNTER_SENIORITY } from './hunter.js';
export { StubEnrichProvider, STUB_ENRICH_FIXTURES, STUB_DEFAULT_QUOTA } from './stub.js';

export const DEFAULT_ENRICH_MAX_LOOKUPS_PER_DAY = 25;
export const DEFAULT_ENRICH_MAX_LOOKUPS_PER_CYCLE = 45;
export const DEFAULT_ENRICH_RESERVE_SEARCHES = 5;
export const ENRICH_PRUDENT_MAX_PER_RUN = 2;
export const DEFAULT_ENRICH_COST_PER_LOOKUP_EUR = 0.1;
export { ENRICH_TIMEZONE };

/** Caps + ledger. The ledger defaults to memory (stub, tests). */
export class DailyLookupBudget {
  readonly ledger: LookupLedger;
  readonly cycleCap: number | null;
  readonly timeZone: string;

  constructor(
    /** Lookups per local day. */
    readonly cap: number,
    readonly now: () => Date = () => new Date(),
    opts: { ledger?: LookupLedger; cycleCap?: number | null; timeZone?: string } = {},
  ) {
    this.timeZone = opts.timeZone ?? ENRICH_TIMEZONE;
    this.ledger = opts.ledger ?? new MemoryLookupLedger(this.timeZone);
    this.cycleCap = opts.cycleCap ?? null;
  }

  /** Lookups made today (local day). */
  async used(): Promise<number> {
    return (await this.ledger.usage(this.now(), null)).usedToday;
  }
}

export interface EnrichLogger {
  info(msg: string, meta?: object): void;
}

export interface EnrichServiceOptions {
  costPerLookupEur?: number;
  logger?: EnrichLogger;
  warning?: string | null;
  /** Searches always left in the provider account (default 5). */
  reserveSearches?: number;
  /** Prudent mode (account unreadable): lookups per run (default 2). */
  prudentMaxPerRun?: number;
  /** The real provider refuses to search without a persistent ledger (default: true unless stub). */
  requirePersistentLedger?: boolean;
}

interface RunState {
  /** undefined = not read yet; null = could not be read (prudent mode). */
  account: ProviderAccount | null | undefined;
  accountError: string | null;
  lookups: number;
}

const RUN_STATE_MAX = 200;

export class EnrichService {
  private readonly runs = new Map<string, RunState>();

  constructor(
    readonly provider: EnrichProvider,
    readonly budget: DailyLookupBudget,
    private readonly opts: EnrichServiceOptions = {},
  ) {}

  get warning(): string | null {
    return this.opts.warning ?? null;
  }

  get reserveSearches(): number {
    return this.opts.reserveSearches ?? DEFAULT_ENRICH_RESERVE_SEARCHES;
  }

  private runState(runKey: string | null | undefined): RunState {
    if (!runKey) return { account: undefined, accountError: null, lookups: 0 };
    let st = this.runs.get(runKey);
    if (!st) {
      st = { account: undefined, accountError: null, lookups: 0 };
      this.runs.set(runKey, st);
      if (this.runs.size > RUN_STATE_MAX) this.runs.delete(this.runs.keys().next().value!);
    }
    return st;
  }

  private async readAccount(st: RunState, signal: AbortSignal): Promise<void> {
    if (st.account !== undefined) return;
    if (!this.provider.account) {
      st.account = null;
      st.accountError = 'el proveedor no informa de su cuota';
      return;
    }
    try {
      st.account = await this.provider.account(AbortSignal.any([signal, AbortSignal.timeout(8_000)]));
      st.accountError = null;
    } catch (err) {
      if (signal.aborted) throw err;
      st.account = null;
      st.accountError = err instanceof EnrichError ? `${err.code}: ${err.message}` : err instanceof Error ? err.message : String(err);
    }
  }

  /**
   * Budget state without searching (dry runs, reports): reads the account (free) and our counters.
   * `runKey` shares the cached account with a later `lookup` of the same run.
   */
  async status(signal: AbortSignal, ctx: Pick<EnrichContext, 'runKey'> = {}): Promise<EnrichBudgetState> {
    const st = this.runState(ctx.runKey);
    await this.readAccount(st, signal);
    const cycleStart = st.account?.resetDate ? cycleStartOf(st.account.resetDate, this.budget.timeZone) : null;
    const usage = await this.budget.ledger.usage(this.budget.now(), cycleStart);
    return this.state(st, usage.usedToday, usage.usedCycle, cycleStart);
  }

  private state(st: RunState, usedToday: number, usedCycle: number | null, cycleStart: Date | null): EnrichBudgetState {
    const acc = st.account ?? null;
    return {
      mode: acc ? 'account' : 'prudent',
      lookupsToday: usedToday,
      dailyCap: this.budget.cap,
      cycleUsed: acc ? usedCycle : null,
      cycleCap: acc ? this.budget.cycleCap : null,
      cycleStart: acc && cycleStart ? cycleStart.toISOString() : null,
      resetDate: acc?.resetDate ?? null,
      providerRemaining: acc ? acc.searches.remaining : null,
      reserve: this.reserveSearches,
      runLookups: st.lookups,
      runCap: acc ? null : (this.opts.prudentMaxPerRun ?? ENRICH_PRUDENT_MAX_PER_RUN),
      accountError: st.accountError,
    };
  }

  async lookup(domain: string, signal: AbortSignal, ctx: EnrichContext = { tenantId: 'publiexpe' }): Promise<EnrichOutcome> {
    const provider = this.provider.name;
    const cap = this.budget.cap;
    const requirePersistent = this.opts.requirePersistentLedger ?? provider !== 'stub';
    if (requirePersistent && !this.budget.ledger.persistent) {
      return { status: 'error', provider, code: 'ENRICH_BUDGET_UNAVAILABLE', message: 'sin contador persistente de consultas: no se consulta el proveedor', lookupsToday: 0, cap, budget: null };
    }
    const st = this.runState(ctx.runKey);
    const now = this.budget.now();
    const exhausted = (scope: BudgetExhaustedScope, message: string, b: EnrichBudgetState): EnrichOutcome => {
      this.opts.logger?.info('enrich lookup skipped: budget exhausted', { provider, domain, scope, remaining: b.providerRemaining, reserve: b.reserve });
      return { status: 'budget_exhausted', provider, scope, message, lookupsToday: b.lookupsToday, cap, budget: b };
    };
    try {
      await this.readAccount(st, signal);
      const acc = st.account ?? null;
      const cycleStart = acc?.resetDate ? cycleStartOf(acc.resetDate, this.budget.timeZone) : null;
      // 1. The provider quota (source of truth) or, when unknown, the prudent per-run cap.
      if (acc && acc.searches.remaining <= this.reserveSearches) {
        const usage = await this.budget.ledger.usage(now, cycleStart);
        return exhausted('provider_reserve', `quedan ${acc.searches.remaining} búsquedas en la cuenta de ${provider} y se reservan ${this.reserveSearches} para uso manual${acc.resetDate ? ` (se renueva el ${acc.resetDate})` : ''}`, this.state(st, usage.usedToday, usage.usedCycle, cycleStart));
      }
      const runCap = this.opts.prudentMaxPerRun ?? ENRICH_PRUDENT_MAX_PER_RUN;
      if (!acc && st.lookups >= runCap) {
        const usage = await this.budget.ledger.usage(now, null);
        return exhausted('prudent_run_cap', `no se pudo leer la cuota de ${provider} (${st.accountError ?? 'sin detalle'}): modo prudente, máximo ${runCap} consultas por ejecución`, this.state(st, usage.usedToday, null, null));
      }
      // 2. Our caps (persistent markers) + the marker of this lookup, atomically.
      const r = await this.budget.ledger.reserve({
        now,
        dailyCap: cap,
        cycleStart: acc ? cycleStart : null,
        cycleCap: acc ? this.budget.cycleCap : null,
        marker: { tenantId: ctx.tenantId, provider, domain, runKey: ctx.runKey ?? null, hypothesisId: ctx.hypothesisId ?? null, resetDate: acc?.resetDate ?? null, origin: ctx.origin ?? 'contact_step' },
      });
      if (!r.ok) {
        const b = this.state(st, r.usedToday, r.usedCycle, cycleStart);
        if (r.reason === 'daily') {
          this.opts.logger?.info('enrich lookup skipped: daily cap reached', { provider, cap });
          return { status: 'cap_reached', provider, lookupsToday: r.usedToday, cap, budget: b };
        }
        return exhausted('cycle_cap', `tope propio del ciclo alcanzado (${r.usedCycle}/${this.budget.cycleCap} desde el ${acc?.resetDate ? `reinicio anterior al ${acc.resetDate}` : 'último reinicio'})`, b);
      }
      const before = this.state(st, r.usedToday + 1, r.usedCycle === null ? null : r.usedCycle + 1, cycleStart);
      st.lookups += 1;
      if (acc) acc.searches = { ...acc.searches, used: acc.searches.used + 1, remaining: Math.max(0, acc.searches.remaining - 1) };
      const lookupsToday = r.usedToday + 1;
      try {
        const candidates = await this.provider.lookup(domain, signal);
        const costEur = provider === 'stub' || candidates.length === 0 ? 0 : (this.opts.costPerLookupEur ?? DEFAULT_ENRICH_COST_PER_LOOKUP_EUR);
        this.opts.logger?.info('enrich lookup', { provider, domain, results: candidates.length, lookupsToday, cap, costEur, remaining: acc?.searches.remaining ?? null });
        return { status: 'ok', provider, candidates, costEur, lookupsToday, cap, budget: before };
      } catch (err) {
        if (signal.aborted) throw err;
        const e = err instanceof EnrichError ? err : new EnrichError('ENRICH_ERROR', err instanceof Error ? err.message : String(err));
        this.opts.logger?.info('enrich lookup failed', { provider, domain, code: e.code, lookupsToday, cap });
        return { status: 'error', provider, code: e.code, message: e.message, lookupsToday, cap, budget: before };
      }
    } catch (err) {
      if (signal.aborted) throw err;
      const code = err instanceof LedgerUnavailableError ? 'ENRICH_BUDGET_UNAVAILABLE' : 'ENRICH_BUDGET_ERROR';
      return { status: 'error', provider, code, message: `no se pudo contar el presupuesto de consultas: ${err instanceof Error ? err.message : String(err)}`, lookupsToday: 0, cap, budget: null };
    }
  }
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return raw !== undefined && raw.trim() !== '' && Number.isInteger(n) && n >= 0 ? n : fallback;
}

function nonNegative(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return raw !== undefined && raw.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Builds the service from env (see the module comment). */
export function enrichServiceFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  opts: { fetch?: typeof fetch; logger?: EnrichLogger; now?: () => Date; ledger?: LookupLedger } = {},
): EnrichService {
  const wanted = (env.ENRICH_PROVIDER ?? 'stub').trim().toLowerCase() || 'stub';
  const key = env.ENRICH_API_KEY?.trim() ?? '';
  let provider: EnrichProvider;
  let warning: string | null = null;
  if (wanted === 'hunter' && key) {
    provider = new HunterProvider({ apiKey: key, ...(opts.fetch ? { fetch: opts.fetch } : {}) });
  } else {
    provider = new StubEnrichProvider();
    if (wanted === 'hunter') warning = 'ENRICH_PROVIDER=hunter sin ENRICH_API_KEY: se usa el stub (sin datos reales)';
    else if (wanted !== 'stub') warning = `ENRICH_PROVIDER=${wanted} desconocido: se usa el stub (valores: stub, hunter)`;
  }
  // The real provider counts on audit_log (persistent); the stub in memory.
  const ledger = opts.ledger ?? (provider.name === 'stub' ? new MemoryLookupLedger() : new AuditLookupLedger(() => enrichDb));
  const budget = new DailyLookupBudget(positiveInt(env.ENRICH_MAX_LOOKUPS_PER_DAY, DEFAULT_ENRICH_MAX_LOOKUPS_PER_DAY), opts.now, {
    ledger,
    cycleCap: positiveInt(env.ENRICH_MAX_LOOKUPS_PER_CYCLE, DEFAULT_ENRICH_MAX_LOOKUPS_PER_CYCLE),
  });
  return new EnrichService(provider, budget, {
    costPerLookupEur: nonNegative(env.ENRICH_COST_PER_LOOKUP_EUR, DEFAULT_ENRICH_COST_PER_LOOKUP_EUR),
    reserveSearches: positiveInt(env.ENRICH_RESERVE_SEARCHES, DEFAULT_ENRICH_RESERVE_SEARCHES),
    ...(opts.logger ? { logger: opts.logger } : {}),
    warning,
  });
}

let processService: EnrichService | null = null;
let enrichDb: Db | null = null;

/** The runtime database of this process: the lookup markers go to its audit_log (main.ts, CLIs). */
export function registerEnrichDb(db: Db | null): void {
  enrichDb = db;
}

/** One service per process, so the daily counter is shared by every run of this worker. */
export function defaultEnrichService(): EnrichService {
  processService ??= enrichServiceFromEnv(process.env, {
    logger: { info: (msg, meta) => console.log(JSON.stringify({ level: 'info', component: 'contact-enrich', msg, ...(meta ?? {}) })) },
  });
  return processService;
}
