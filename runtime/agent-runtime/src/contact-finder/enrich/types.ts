/**
 * External enrichment (phase 2 of the ContactFinder): domain -> PEOPLE known by a data provider.
 * Only asked for VALIDATED hypotheses whose company publishes no address, or only a GENERIC
 * mailbox (`info@`...), on its own website (tanda 27: people, not mailboxes), and OFF by default
 * (`ENRICH_PROVIDER=stub`, whose fixtures only cover reserved test domains).
 */

export interface EnrichCandidate {
  email: string;
  firstName: string | null;
  lastName: string | null;
  position: string | null;
  department: string | null;
  /** Hunter `seniority`: junior | senior | executive (tanda 27). */
  seniority?: string | null;
  /** 0-1 (Hunter answers 0-100). */
  confidence: number;
  /** Public pages where the provider saw the address (http(s) only). */
  sources: string[];
}

export class EnrichError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = 'EnrichError';
  }
}

/** Searches left in the provider account (Hunter `GET /v2/account`, free: it uses no credit). */
export interface ProviderAccount {
  /** Next reset of the plan quota (YYYY-MM-DD), e.g. `2027-01-16`; null when not given. */
  resetDate: string | null;
  searches: { used: number; available: number; remaining: number };
}

export interface EnrichProvider {
  /** `hunter`, `stub`. Recorded in the Research next to every candidate (GDPR traceability). */
  readonly name: string;
  /** One domain search for PEOPLE (personal addresses). Throws EnrichError. */
  lookup(domain: string, signal: AbortSignal): Promise<EnrichCandidate[]>;
  /** Quota of the account. Absent or failing: the service works in prudent mode. Throws EnrichError. */
  account?(signal: AbortSignal): Promise<ProviderAccount>;
}

/** Who asks for a lookup: the marker of the budget and the per-run caps. */
export interface EnrichContext {
  tenantId: string;
  /** Execution / run id: the account is read once per run and the prudent mode caps per run. */
  runKey?: string | null;
  hypothesisId?: string | null;
  /** `contact_step` (default), `upgrade_generic`. */
  origin?: string | null;
}

/** State of the budget at the time of the decision (shown in the Research and the outputs). */
export interface EnrichBudgetState {
  /** `account`: Hunter `/account` read; `prudent`: it failed (daily cap + at most N per run). */
  mode: 'account' | 'prudent';
  lookupsToday: number;
  dailyCap: number;
  /** Our markers since the start of the provider cycle (null when unknown). */
  cycleUsed: number | null;
  cycleCap: number | null;
  cycleStart: string | null;
  resetDate: string | null;
  /** Searches left in the provider account BEFORE this lookup (null in prudent mode). */
  providerRemaining: number | null;
  /** Searches always left for the user's manual use (`ENRICH_RESERVE_SEARCHES`). */
  reserve: number;
  /** Lookups of this run (prudent mode cap). */
  runLookups: number;
  runCap: number | null;
  accountError: string | null;
}

/** Why the budget stopped a lookup: provider quota at the reserve, our cycle cap, prudent run cap. */
export type BudgetExhaustedScope = 'provider_reserve' | 'cycle_cap' | 'prudent_run_cap';

export type EnrichOutcome =
  | { status: 'ok'; provider: string; candidates: EnrichCandidate[]; costEur: number; lookupsToday: number; cap: number; budget: EnrichBudgetState }
  | { status: 'cap_reached'; provider: string; lookupsToday: number; cap: number; budget: EnrichBudgetState }
  | { status: 'budget_exhausted'; provider: string; scope: BudgetExhaustedScope; message: string; lookupsToday: number; cap: number; budget: EnrichBudgetState }
  | { status: 'error'; provider: string; code: string; message: string; lookupsToday: number; cap: number; budget: EnrichBudgetState | null };

/** Code shown in outputs when the budget stops a lookup (`enrich_budget_exhausted`). */
export const ENRICH_BUDGET_EXHAUSTED = 'enrich_budget_exhausted' as const;

/** Below this confidence an enriched address is listed in the Research but never written into `emailTo`. */
export const ENRICH_MIN_CONFIDENCE = 0.7;
