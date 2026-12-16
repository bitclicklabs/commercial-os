/**
 * `contacts:upgrade-generic` (tanda 27): people, not mailboxes, for the drafts already written.
 *
 * Which hypotheses (tenant, `status = VALIDATED`):
 * - the draft is NOT sent and nobody marked it: `emailStatus = DRAFT` (never READY / SENDING /
 *   SENT: those belong to a person);
 * - `emailTo` is a GENERIC mailbox (`info@`, `contacto@`, `general@`...);
 * - without a decision maker (that recipient is a person's choice) and with a company;
 * - and the generic address was put there by the SYSTEM: the contact Research of that hypothesis
 *   records it as chosen and written (`chosen.email` = `emailTo`, `email_to = written`). If the
 *   Research proves a person typed or changed it, nothing is touched and it is reported
 *   (`human_owned`); without a Research it is only skipped (nobody can tell who put it).
 *
 * Dry run (default): lists the eligible ones and the budget (the provider account is read with
 * `/v2/account`, which uses no search); nothing is searched, nothing written.
 * `--apply`: per eligible hypothesis (up to `--limit`), the ContactFinder again with phase 2
 * allowed (web + people from the provider, within the budget: daily cap, provider reserve, cycle
 * cap). When it finds a PERSON with a name on the company domain (confidence >= 0.7, job title or
 * department, MX, not suppressed), and right before writing the draft is still DRAFT with the same
 * `emailTo`: `emailTo` = the person, the greeting «Hola:» / «Hola, equipo de X:» becomes
 * «Hola, {nombre}:» (any other greeting is left as is and reported), the native Person is
 * created / completed, a new Research documents it (the generic one stays as the alternative) and
 * an `audit_log` row `contact.upgrade_generic` is written. Without a person: nothing changes.
 * When the budget is exhausted the run stops (the rest stays pending). Nothing is deleted and
 * nothing is sent.
 */
import { recordAudit } from '../audit/service.js';
import type { Db } from '../db/client.js';
import { upsertPerson } from '../crm/people.js';
import { loadSuppressionList } from '../email-ops/twenty-io.js';
import { companyDomain, TWENTY_OBJECTS, type TwentyClient, type TwentyCommercialHypothesis, type TwentyCompany, type TwentyResearch } from '../integrations/twenty/index.js';
import { localKind } from './classify.js';
import { contactResearchOf, listValidatedHypotheses } from './backfill.js';
import type { EnrichBudgetState, EnrichService } from './enrich/index.js';
import { ContactFinder, type ContactFinderDeps, type FinderResult } from './finder.js';
import { buildContactResearchSummary, buildContactStructuredResult, contactResearchSources, CONTACT_RESEARCH_TYPE, researchConfidence } from './research.js';
import { chosenPerson } from './step.js';

export const UPGRADE_GENERIC_AUDIT_ACTION = 'contact.upgrade_generic';
export const UPGRADE_DEFAULT_LIMIT = 10;
export const UPGRADE_MAX_LIMIT = 45;

export interface UpgradeDeps {
  db: Db;
  twenty: TwentyClient;
  enrich: EnrichService;
  /** Web / MX deps of the ContactFinder (tests). */
  finder?: Omit<ContactFinderDeps, 'enrich'>;
}

export interface UpgradeOptions {
  tenantId: string;
  apply?: boolean;
  limit?: number;
  now?: () => Date;
  signal?: AbortSignal;
  /** Run id (the provider account is read once per run). */
  runKey?: string;
}

export interface UpgradeItem {
  hypothesis_id: string;
  hypothesis_name: string;
  company_id: string | null;
  generic: string;
}

export interface UpgradeDone extends UpgradeItem {
  outcome: 'upgraded' | 'no_person' | 'budget_exhausted' | 'changed_meanwhile' | 'error';
  detail: string;
  person_email?: string;
  person_id?: string | null;
  greeting?: 'personalised' | 'unchanged';
  research_id?: string | null;
  enrich_status?: string;
}

export interface UpgradeResult {
  tenant_id: string;
  dry_run: boolean;
  limit: number;
  scanned: number;
  /** Generic + DRAFT + written by the system. */
  eligible: UpgradeItem[];
  /** Generic but the address was typed or changed by a person: not touched. */
  human_owned: Array<UpgradeItem & { reason: string }>;
  /** Generic but not a case (draft READY/SENT, decision maker, no company...). */
  skipped: Array<UpgradeItem & { reason: string }>;
  processed: UpgradeDone[];
  /** Eligible left for another pass (limit or budget). */
  pending: number;
  budget: EnrichBudgetState | null;
  budget_error: string | null;
  /** Lookups the budget allows now (dry run estimate). */
  lookups_possible: number | null;
}

const filled = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/** `info@x.es` and friends (tier 3 of classify.ts). */
export function isGenericMailbox(email: string): boolean {
  return email.includes('@') && localKind(email.trim().toLowerCase()).kind === 'generic';
}

/** Greeting written by the drafter for an unknown contact: «Hola:» / «Hola, equipo de X:» (also «Buenos días:»). */
const GENERIC_GREETING_RE = /^(hola|buenos d[ií]as|buenas tardes|buenas)\s*(,\s*equipo(\s+de\s+.{1,120})?)?\s*[:,.]?\s*$/i;

/** The first line greets by name when it was the generic greeting; otherwise null (left as is). */
export function personaliseGreeting(body: string, firstName: string): string | null {
  const lines = body.split('\n');
  const idx = lines.findIndex((l) => l.trim().length > 0);
  if (idx < 0) return null;
  if (!GENERIC_GREETING_RE.test(lines[idx]!.trim())) return null;
  lines[idx] = `Hola, ${firstName}:`;
  return lines.join('\n');
}

/** The system wrote `emailTo` (the Research of this hypothesis says so). */
function writtenBySystem(research: TwentyResearch | null, emailTo: string): { ok: boolean; human?: boolean; reason: string } {
  if (!research) return { ok: false, reason: 'omitida: sin Research de contacto, no consta quién puso «Email to»; no se toca' };
  const sr = (research.structuredResult ?? {}) as { chosen?: { email?: unknown } | null; email_to?: unknown };
  const chosen = typeof sr.chosen?.email === 'string' ? sr.chosen.email.trim().toLowerCase() : null;
  if (chosen !== emailTo.trim().toLowerCase()) return { ok: false, human: true, reason: `puesto por una persona: el Research «${research.name}» eligió ${chosen ?? 'ninguna dirección'} y «Email to» es otro; no se toca` };
  if (sr.email_to !== 'written') return { ok: false, human: true, reason: `puesto por una persona: el Research «${research.name}» no escribió «Email to» (${String(sr.email_to ?? 'sin dato')}); no se toca` };
  return { ok: true, reason: '' };
}

export async function runUpgradeGeneric(deps: UpgradeDeps, opts: UpgradeOptions): Promise<UpgradeResult> {
  if (!deps.twenty.isConfigured()) throw new Error('TWENTY_API_KEY no está configurada');
  const now = opts.now ?? (() => new Date());
  const limit = Math.max(1, Math.min(UPGRADE_MAX_LIMIT, Math.floor(opts.limit ?? UPGRADE_DEFAULT_LIMIT)));
  const runKey = opts.runKey ?? `upgrade-generic:${now().toISOString()}`;
  const signal = opts.signal ?? new AbortController().signal;
  const result: UpgradeResult = {
    tenant_id: opts.tenantId,
    dry_run: opts.apply !== true,
    limit,
    scanned: 0,
    eligible: [],
    human_owned: [],
    skipped: [],
    processed: [],
    pending: 0,
    budget: null,
    budget_error: null,
    lookups_possible: null,
  };

  const hypotheses = await listValidatedHypotheses(deps.twenty, opts.tenantId, { signal });
  result.scanned = hypotheses.length;
  const eligible: Array<{ h: TwentyCommercialHypothesis; item: UpgradeItem }> = [];
  for (const h of hypotheses) {
    signal.throwIfAborted();
    if (!filled(h.emailTo) || !isGenericMailbox(h.emailTo)) continue;
    const item: UpgradeItem = { hypothesis_id: h.id, hypothesis_name: h.name, company_id: h.companyId ?? null, generic: h.emailTo.trim().toLowerCase() };
    if (h.emailStatus !== 'DRAFT') {
      result.skipped.push({
        ...item,
        reason: h.emailStatus ? `omitida: el borrador ya está aprobado o enviado (${h.emailStatus}); no se toca` : 'omitida: no tiene borrador (emailStatus vacío)',
      });
      continue;
    }
    if (h.decisionMakerId) {
      result.skipped.push({ ...item, reason: 'omitida: la hipótesis tiene decisor asignado; no se toca' });
      continue;
    }
    if (!h.companyId) {
      result.skipped.push({ ...item, reason: 'omitida: sin empresa' });
      continue;
    }
    const research = await contactResearchOf(deps.twenty, h, opts.tenantId, signal);
    const sys = writtenBySystem(research, h.emailTo);
    if (!sys.ok) {
      // «Puesto por una persona» only when the Research proves it; otherwise just skipped.
      if (sys.human) result.human_owned.push({ ...item, reason: sys.reason });
      else result.skipped.push({ ...item, reason: sys.reason });
      continue;
    }
    eligible.push({ h, item });
  }
  result.eligible = eligible.map((e) => e.item);

  try {
    result.budget = await deps.enrich.status(signal, { runKey });
    const b = result.budget;
    const byProvider = b.providerRemaining === null ? Infinity : Math.max(0, b.providerRemaining - b.reserve);
    const byCycle = b.cycleCap === null || b.cycleUsed === null ? Infinity : Math.max(0, b.cycleCap - b.cycleUsed);
    const byDay = Math.max(0, b.dailyCap - b.lookupsToday);
    const byRun = b.runCap === null ? Infinity : Math.max(0, b.runCap - b.runLookups);
    result.lookups_possible = Math.min(byProvider, byCycle, byDay, byRun);
  } catch (err) {
    result.budget_error = err instanceof Error ? err.message : String(err);
  }

  if (!opts.apply) {
    result.pending = eligible.length;
    return result;
  }

  const suppression = (await loadSuppressionList(deps.twenty, { signal }))?.list ?? null;
  if (!suppression) throw new Error('no se pudo leer la lista de supresión: no se cambia ningún destinatario');
  const finder = new ContactFinder({ ...(deps.finder ?? {}), enrich: deps.enrich, now });
  let stopped = false;
  for (const { h, item } of eligible) {
    if (stopped || result.processed.length >= limit) {
      result.pending += 1;
      continue;
    }
    signal.throwIfAborted();
    const done = await upgradeOne(deps, { h, item, finder, suppression, runKey, tenantId: opts.tenantId, now, signal });
    result.processed.push(done);
    if (done.outcome === 'budget_exhausted') stopped = true;
    await recordAudit(deps.db, {
      tenantId: opts.tenantId,
      occurredAt: now(),
      actor: 'system',
      actorLabel: 'contacts:upgrade-generic',
      action: UPGRADE_GENERIC_AUDIT_ACTION,
      subjectType: 'commercial_hypothesis',
      subjectId: h.id,
      method: 'CLI',
      route: 'contacts:upgrade-generic',
      requestId: runKey,
      payload: { hypothesis_id: h.id, company_id: h.companyId, generic_local: item.generic.split('@')[0], domain: item.generic.split('@')[1] ?? null },
      result: done.outcome === 'error' ? 'error' : 'ok',
      statusCode: done.outcome === 'error' ? 500 : 200,
      details: { outcome: done.outcome, changed: done.outcome === 'upgraded', person_id: done.person_id ?? null, research_id: done.research_id ?? null, greeting: done.greeting ?? null, enrich_status: done.enrich_status ?? null },
    });
  }
  try {
    result.budget = await deps.enrich.status(signal, { runKey });
  } catch {
    /* keep the first reading */
  }
  return result;
}

async function upgradeOne(
  deps: UpgradeDeps,
  a: {
    h: TwentyCommercialHypothesis;
    item: UpgradeItem;
    finder: ContactFinder;
    suppression: NonNullable<Awaited<ReturnType<typeof loadSuppressionList>>>['list'];
    runKey: string;
    tenantId: string;
    now: () => Date;
    signal: AbortSignal;
  },
): Promise<UpgradeDone> {
  const { h, item } = a;
  try {
    const company = await deps.twenty.get<TwentyCompany>(TWENTY_OBJECTS.company, h.companyId!, { depth: 0, signal: a.signal });
    const domain = company ? companyDomain(company) : null;
    if (!company || !domain) return { ...item, outcome: 'no_person', detail: 'la empresa no tiene dominio en el CRM' };
    const result: FinderResult = await a.finder.find(
      { companyName: company.name, domain, allowEnrich: true, suppression: a.suppression, enrichContext: { tenantId: a.tenantId, runKey: a.runKey, hypothesisId: h.id, origin: 'upgrade_generic' } },
      a.signal,
    );
    const enrichStatus = result.enrich.status;
    const person = chosenPerson(result);
    if (!person || person.email === item.generic) {
      if (enrichStatus === 'budget_exhausted' || enrichStatus === 'cap_reached') {
        return { ...item, outcome: 'budget_exhausted', detail: result.enrich.message ?? 'presupuesto de consultas agotado', enrich_status: enrichStatus };
      }
      return { ...item, outcome: 'no_person', detail: result.chosen ? `sin persona válida: se mantiene ${item.generic} (${result.chosen.reason})` : `sin persona válida: ${result.noChoiceReason ?? 'sin candidatos'}`, enrich_status: enrichStatus };
    }
    // Re-read right before writing: a person may have reviewed or edited the draft meanwhile.
    const fresh = await deps.twenty.get<TwentyCommercialHypothesis>(TWENTY_OBJECTS.commercialHypothesis, h.id, { depth: 0, signal: a.signal });
    if (!fresh || fresh.emailStatus !== 'DRAFT' || (fresh.emailTo ?? '').trim().toLowerCase() !== item.generic) {
      return { ...item, outcome: 'changed_meanwhile', detail: 'el borrador cambió mientras se buscaba (estado o destinatario): no se toca', enrich_status: enrichStatus };
    }
    const body = typeof fresh.emailBody === 'string' ? fresh.emailBody : null;
    const newBody = body ? personaliseGreeting(body, person.firstName) : null;
    await deps.twenty.update(TWENTY_OBJECTS.commercialHypothesis, h.id, { emailTo: person.email, ...(newBody ? { emailBody: newBody } : {}) }, { signal: a.signal });

    let personId: string | null = null;
    let personOutcome = 'error';
    try {
      const up = await upsertPerson(deps.twenty, { email: person.email, fullName: [person.firstName, person.lastName].filter(Boolean).join(' '), jobTitle: person.jobTitle, companyId: company.id }, a.signal);
      personOutcome = up.outcome;
      personId = up.outcome === 'skipped' ? null : up.person.id;
    } catch {
      /* the Research says it */
    }
    const people = [{ email: person.email, chosen: true, outcome: personOutcome, personId }];
    const state = { hypothesisName: h.name, emailTo: 'upgraded' as const, replaced: item.generic, triage: null, people };
    const summary = [
      `Mejora del destinatario: ${item.generic} (buzón genérico que había elegido el sistema) → ${person.email} (persona con nombre${person.jobTitle ? ` y cargo: ${person.jobTitle}` : ''}).`,
      newBody ? 'Saludo del borrador: «Hola, ' + person.firstName + ':».' : 'Saludo del borrador: no se cambia (no era el saludo genérico del sistema).',
      '',
      buildContactResearchSummary(result, state),
    ].join('\n');
    let researchId: string | null = null;
    try {
      const created = await deps.twenty.create<TwentyResearch>(
        TWENTY_OBJECTS.research,
        {
          name: `Contacto (persona) — ${company.name}`.slice(0, 255),
          researchType: CONTACT_RESEARCH_TYPE,
          query: `contacto:hipotesis:${h.id} dominio:${domain} mejora:generico`,
          summary: summary.slice(0, 19_000),
          structuredResult: { ...buildContactStructuredResult(result, { ...state, hypothesisId: h.id }), upgrade_generic: { replaced: item.generic, greeting: newBody ? 'personalised' : 'unchanged', run_key: a.runKey } },
          sources: contactResearchSources(result),
          confidence: researchConfidence(result),
          tenantId: a.tenantId,
          companyId: company.id,
          ...(h.commercialSignalId ? { commercialSignalId: h.commercialSignalId } : {}),
        },
        { signal: a.signal },
      );
      researchId = created.id;
    } catch {
      /* the audit row and the output still say it */
    }
    return {
      ...item,
      outcome: 'upgraded',
      detail: `«Email to» = ${person.email}; ${item.generic} queda como alternativa en el Research`,
      person_email: person.email,
      person_id: personId,
      greeting: newBody ? 'personalised' : 'unchanged',
      research_id: researchId,
      enrich_status: enrichStatus,
    };
  } catch (err) {
    if (a.signal.aborted) throw err;
    return { ...item, outcome: 'error', detail: err instanceof Error ? err.message.slice(0, 300) : String(err) };
  }
}
