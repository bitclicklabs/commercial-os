/**
 * Lookup budget of the enrichment provider (tanda 27): how many searches we have made, counted
 * where a restart cannot lose them.
 *
 * Every real lookup leaves ONE marker BEFORE the provider is called (a reservation: a crash or an
 * error after it still counts, which errs on the safe side). The persistent ledger writes it as an
 * `audit_log` row `contact.enrich_lookup` (ids and domain only, no personal data) inside a
 * transaction that holds an advisory lock, so two workers cannot both take the last search.
 * Counts:
 * - today: markers since 00:00 of the local day (Europe/Madrid);
 * - cycle: markers since the start of the provider's billing cycle (the last `reset_date` known
 *   from Hunter `/v2/account`, NOT the first day of the calendar month).
 * Markers of every tenant count: the provider account is one.
 *
 * The in-memory ledger (stub provider, tests) has the same rules and forgets on restart.
 */
import { and, eq, gte, lt, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { auditLog } from '../../db/schema.js';
import { localDate } from '../../inbound/suppression-list.js';
import { addDays, localMidnight } from '../../metrics/twenty-sync.js';

export const ENRICH_LOOKUP_AUDIT_ACTION = 'contact.enrich_lookup';
export const ENRICH_LOOKUP_SUBJECT_TYPE = 'enrich_lookup';
export const ENRICH_TIMEZONE = 'Europe/Madrid';
/** pg advisory lock key of the reservation (any constant: only this code takes it). */
const LOCK_KEY = 727_001;

export interface LookupMarker {
  tenantId: string;
  provider: string;
  domain: string;
  /** Execution / run that made the lookup (per-run caps). */
  runKey: string | null;
  hypothesisId: string | null;
  /** Provider cycle the lookup belongs to (`reset_date` of `/account`), when known. */
  resetDate: string | null;
  /** `contact_step`, `upgrade_generic`... */
  origin: string | null;
}

export interface ReserveRequest {
  now: Date;
  dailyCap: number;
  /** Start of the provider billing cycle (null: unknown, no cycle cap). */
  cycleStart: Date | null;
  cycleCap: number | null;
  marker: LookupMarker;
}

export interface LookupUsage {
  usedToday: number;
  /** null when the cycle start is unknown. */
  usedCycle: number | null;
}

export type ReserveResult = ({ ok: true } | { ok: false; reason: 'daily' | 'cycle' }) & LookupUsage;

export interface LookupLedger {
  /** True when the counts survive a restart. */
  readonly persistent: boolean;
  usage(now: Date, cycleStart: Date | null): Promise<LookupUsage>;
  /** Checks the caps and, if they allow it, records the marker, atomically. */
  reserve(req: ReserveRequest): Promise<ReserveResult>;
}

export class LedgerUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LedgerUnavailableError';
  }
}

/** UTC instant of 00:00 (local) of the day of `now`. */
export function localDayStart(now: Date, timeZone = ENRICH_TIMEZONE): Date {
  return localMidnight(localDate(now, timeZone), timeZone);
}

/** UTC instant of 00:00 (local) of the day after `now` (upper bound of every count). */
export function localDayEnd(now: Date, timeZone = ENRICH_TIMEZONE): Date {
  return localMidnight(addDays(localDate(now, timeZone), 1), timeZone);
}

/**
 * Start of the billing cycle that ENDS at `resetDate` (YYYY-MM-DD, the next reset Hunter
 * announces): the same day of the previous month (clamped to its last day), 00:00 local.
 * `2027-01-16` -> `2026-12-16`; `2027-03-31` -> `2027-02-28`.
 */
export function cycleStartOf(resetDate: string, timeZone = ENRICH_TIMEZONE): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(resetDate);
  if (!m) return null;
  let y = Number(m[1]);
  let mo = Number(m[2]) - 1; // previous month, 1-based
  const d = Number(m[3]);
  if (mo === 0) {
    mo = 12;
    y -= 1;
  }
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const day = `${y}-${String(mo).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
  return localMidnight(day, timeZone);
}

function decide(req: ReserveRequest, usage: LookupUsage): ReserveResult {
  if (usage.usedToday >= req.dailyCap) return { ok: false, reason: 'daily', ...usage };
  if (req.cycleCap !== null && usage.usedCycle !== null && usage.usedCycle >= req.cycleCap) return { ok: false, reason: 'cycle', ...usage };
  return { ok: true, ...usage };
}

/** Per process (stub provider, tests): lost on restart. */
export class MemoryLookupLedger implements LookupLedger {
  readonly persistent = false;
  readonly markers: Array<LookupMarker & { at: Date }> = [];

  constructor(private readonly timeZone = ENRICH_TIMEZONE) {}

  async usage(now: Date, cycleStart: Date | null): Promise<LookupUsage> {
    const day = localDayStart(now, this.timeZone).getTime();
    const end = localDayEnd(now, this.timeZone).getTime();
    const within = (from: number) => this.markers.filter((m) => m.at.getTime() >= from && m.at.getTime() < end).length;
    return { usedToday: within(day), usedCycle: cycleStart ? within(cycleStart.getTime()) : null };
  }

  async reserve(req: ReserveRequest): Promise<ReserveResult> {
    const r = decide(req, await this.usage(req.now, req.cycleStart));
    if (r.ok) this.markers.push({ ...req.marker, at: req.now });
    return r;
  }
}

/**
 * `audit_log` markers (append-only table: nothing is ever updated or deleted). `db` may be a
 * function: the process-wide service is built before the worker opens its database.
 */
export class AuditLookupLedger implements LookupLedger {
  readonly persistent = true;

  constructor(
    private readonly db: Db | (() => Db | null),
    private readonly timeZone = ENRICH_TIMEZONE,
  ) {}

  private handle(): Db {
    const db = typeof this.db === 'function' ? this.db() : this.db;
    if (!db) throw new LedgerUnavailableError('sin base de datos para contar las consultas de enriquecimiento (audit_log)');
    return db;
  }

  private async count(db: Pick<Db, 'select'>, since: Date, until: Date): Promise<number> {
    const [row] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(auditLog)
      .where(and(eq(auditLog.action, ENRICH_LOOKUP_AUDIT_ACTION), gte(auditLog.occurredAt, since), lt(auditLog.occurredAt, until)));
    return Number(row?.n ?? 0);
  }

  private async read(db: Pick<Db, 'select'>, now: Date, cycleStart: Date | null): Promise<LookupUsage> {
    const until = localDayEnd(now, this.timeZone);
    return { usedToday: await this.count(db, localDayStart(now, this.timeZone), until), usedCycle: cycleStart ? await this.count(db, cycleStart, until) : null };
  }

  usage(now: Date, cycleStart: Date | null): Promise<LookupUsage> {
    return this.read(this.handle(), now, cycleStart);
  }

  reserve(req: ReserveRequest): Promise<ReserveResult> {
    return this.handle().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_KEY})`);
      const r = decide(req, await this.read(tx, req.now, req.cycleStart));
      if (!r.ok) return r;
      const m = req.marker;
      await tx.insert(auditLog).values({
        tenantId: m.tenantId,
        occurredAt: req.now,
        actor: 'system',
        actorLabel: 'contact-finder',
        action: ENRICH_LOOKUP_AUDIT_ACTION,
        subjectType: ENRICH_LOOKUP_SUBJECT_TYPE,
        subjectId: m.domain,
        method: 'INTERNAL',
        route: 'contact-finder/enrich',
        requestId: m.runKey,
        payload: { provider: m.provider, domain: m.domain, hypothesis_id: m.hypothesisId, run_key: m.runKey, origin: m.origin },
        result: 'ok',
        statusCode: 200,
        details: { reset_date: m.resetDate, used_today_before: r.usedToday, used_cycle_before: r.usedCycle },
      });
      return r;
    });
  }
}
