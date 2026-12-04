/**
 * In-memory CRM behind the real TwentyClient (injected `fetch`), for runs that must never
 * reach Twenty: the experiments the Skill Optimizer launches from the worker
 * (src/optimizer/). Same behaviour as the test helper `test/helpers/fake-twenty.ts` (which
 * `pnpm skill:compare` and `pnpm experiment:run` use from scripts/), but inside `src/` so the
 * runtime build can use it: the image does not ship `test/`.
 *
 * Understands the filters the tools generate: `field[eq]:"v"`, `field[ilike]:"%v%"`,
 * `field[is]:NULL`, nested `a.b` paths, `and(...)` and `or(...)` (the tenant filter). Strips the scheme from
 * Company.domainName and enforces its uniqueness, rejects unknown SELECT values and returns
 * 404 for unknown ids, like the server. No DELETE (the tools never delete). Since tanda 19 it also
 * holds the standard `opportunities` / `tasks` / `taskTargets` and serves the stage options of
 * `GET /rest/open-api/core`. Since tanda 22 it also has the (empty) calendar objects and the `[in]`
 * and range filters: an experiment run sees «no calendar channel», like a workspace without one.
 * Since tanda 23 the (empty) mail objects too: «no messages», like a workspace without a mailbox.
 * Since tanda 26 the App object `outboundEmails` («Bandeja de salida»).
 */
import { randomUUID } from 'node:crypto';
import { TwentyClient } from './client.js';

type Rec = Record<string, unknown>;

const SINGULAR: Record<string, string> = {
  companies: 'Company',
  commercialSignals: 'CommercialSignal',
  researches: 'Research',
  commercialHypotheses: 'CommercialHypothesis',
  agentRunSummaries: 'AgentRunSummary',
  people: 'Person',
  notes: 'Note',
  noteTargets: 'NoteTarget',
  opportunities: 'Opportunity',
  tasks: 'Task',
  taskTargets: 'TaskTarget',
  calendarEvents: 'CalendarEvent',
  calendarEventParticipants: 'CalendarEventParticipant',
  calendarChannelEventAssociations: 'CalendarChannelEventAssociation',
  messages: 'Message',
  messageParticipants: 'MessageParticipant',
  messageThreads: 'MessageThread',
  outboundEmails: 'OutboundEmail',
};
/** `opportunity.stage` options of a default Twenty workspace, in order (tanda 19). */
const OPPORTUNITY_STAGES = ['NEW', 'SCREENING', 'MEETING', 'PROPOSAL', 'CUSTOMER'];
const SELECTS: Record<string, Record<string, string[]>> = {
  commercialSignals: {
    signalType: ['FAIR', 'CONGRESS', 'EVENT', 'NEW_PRODUCT', 'HIRING', 'EXPANSION', 'REBRANDING', 'SPONSORSHIP', 'CAMPAIGN', 'ANNIVERSARY', 'OTHER'],
    status: ['NEW', 'REVIEWING', 'QUALIFIED', 'DISCARDED', 'EXPIRED'],
  },
  commercialHypotheses: { status: ['PROPOSED', 'VALIDATED', 'REJECTED', 'EXPIRED'] },
  agentRunSummaries: { outcome: ['SUCCESS', 'PARTIAL', 'FAILED', 'CANCELLED'] },
  opportunities: { stage: OPPORTUNITY_STAGES },
  tasks: { status: ['TODO', 'IN_PROGRESS', 'DONE'] },
  // Tanda 26: the «Bandeja de salida» of the Twenty App.
  outboundEmails: { kind: ['FOLLOW_UP', 'RECONNECT', 'REPLY', 'MEETING'], status: ['DRAFT', 'READY', 'SENDING', 'SENT', 'DISCARDED'] },
};

function splitTopLevel(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = '';
  for (const ch of s) {
    if (ch === '"') quoted = !quoted;
    if (!quoted && ch === '(') depth++;
    if (!quoted && ch === ')') depth--;
    if (!quoted && depth === 0 && ch === ',') {
      parts.push(current);
      current = '';
    } else current += ch;
  }
  if (current) parts.push(current);
  return parts;
}

function getPath(rec: Rec, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, k) => (acc && typeof acc === 'object' ? (acc as Rec)[k] : undefined), rec);
}

function matches(rec: Rec, filter: string): boolean {
  const f = filter.trim();
  if (f.startsWith('and(') && f.endsWith(')')) return splitTopLevel(f.slice(4, -1)).every((c) => matches(rec, c));
  if (f.startsWith('or(') && f.endsWith(')')) return splitTopLevel(f.slice(3, -1)).some((c) => matches(rec, c));
  const inList = /^([\w.]+)\[in\]:\[(.*)\]$/.exec(f);
  if (inList) {
    const values = [...inList[2]!.matchAll(/"([^"]*)"/g)].map((x) => x[1]);
    return values.includes(getPath(rec, inList[1]!) as string);
  }
  const m = /^([\w.]+)\[(eq|ilike|is|gte|lte|gt|lt)\]:(?:"(.*)"|(NULL))$/.exec(f);
  if (!m) throw new Error(`memory-twenty: unsupported filter ${f}`);
  const [, path, op, value] = m;
  const actual = getPath(rec, path!);
  if (op === 'is') return actual === null || actual === undefined;
  if (op === 'eq') return actual === value;
  // Range filters (ISO dates): compared as instants when both parse, else as strings.
  if (op === 'gte' || op === 'lte' || op === 'gt' || op === 'lt') {
    if (typeof actual !== 'string' || value === undefined) return false;
    const a = Date.parse(actual);
    const b = Date.parse(value);
    const cmp = Number.isNaN(a) || Number.isNaN(b) ? actual.localeCompare(value) : a - b;
    return op === 'gte' ? cmp >= 0 : op === 'lte' ? cmp <= 0 : op === 'gt' ? cmp > 0 : cmp < 0;
  }
  const needle = (value ?? '').replace(/^%|%$/g, '').toLowerCase();
  return typeof actual === 'string' && actual.toLowerCase().includes(needle);
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const richText = (v2: Rec) => ({ markdown: v2.markdown ?? null, blocknote: v2.blocknote ?? (v2.markdown ? '[blocknote]' : null) });

export class MemoryTwenty {
  readonly tables: Record<string, Rec[]> = Object.fromEntries(Object.keys(SINGULAR).map((k) => [k, [] as Rec[]]));

  /** Records written (POST) to any table: the CRM writes the run would have made. */
  writes(): number {
    return Object.values(this.tables).reduce((n, t) => n + t.length, 0);
  }

  private insert(plural: string, rec: Rec): Rec {
    const now = new Date().toISOString();
    const full = { id: randomUUID(), createdAt: now, updatedAt: now, deletedAt: null, ...rec };
    this.tables[plural]!.push(full);
    return full;
  }

  fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(String(init.body)) as Rec) : undefined;
    if (method === 'GET' && url.pathname === '/rest/open-api/core') {
      return json(200, { components: { schemas: { Opportunity: { type: 'object', properties: { stage: { type: 'string', enum: OPPORTUNITY_STAGES } } } } } });
    }
    const [, rest, plural, id] = url.pathname.split('/');
    if (rest !== 'rest' || !plural || !this.tables[plural]) return json(404, { messages: ['Unknown object'] });
    const table = this.tables[plural]!;

    if (method === 'GET' && id) {
      const rec = table.find((r) => r.id === id);
      if (!rec) return json(404, { statusCode: 404, error: 'NotFoundException', messages: ['Record not found'] });
      const singular = SINGULAR[plural]!;
      let out: Rec = rec;
      if (url.searchParams.get('depth') === '1') {
        const byId = (t: string, v: unknown) => this.tables[t]!.find((r) => r.id === v) ?? null;
        if (plural === 'commercialHypotheses') {
          out = {
            ...rec,
            company: byId('companies', rec.companyId),
            commercialSignal: byId('commercialSignals', rec.commercialSignalId),
            decisionMaker: byId('people', rec.decisionMakerId),
            noteTargets: this.tables.noteTargets!.filter((t) => t.targetCommercialHypothesisId === id),
          };
        }
        if (plural === 'companies') {
          out = {
            ...rec,
            commercialSignals: this.tables.commercialSignals!.filter((s) => s.companyId === id),
            researches: this.tables.researches!.filter((s) => s.companyId === id),
            commercialHypotheses: this.tables.commercialHypotheses!.filter((s) => s.companyId === id),
            agentRunSummaries: this.tables.agentRunSummaries!.filter((s) => s.companyId === id),
          };
        }
      }
      return json(200, { data: { [singular[0]!.toLowerCase() + singular.slice(1)]: out } });
    }
    if (method === 'GET') {
      const filter = url.searchParams.get('filter');
      const limit = Number(url.searchParams.get('limit') ?? 60);
      const rows = filter ? table.filter((r) => matches(r, filter)) : table;
      return json(200, { data: { [plural]: rows.slice(0, limit) }, totalCount: rows.length, pageInfo: { hasNextPage: rows.length > limit } });
    }
    if (method === 'POST' && body) {
      for (const [field, allowed] of Object.entries(SELECTS[plural] ?? {})) {
        const v = body[field];
        if (v !== undefined && !allowed.includes(String(v))) {
          return json(400, { statusCode: 400, error: 'BadRequestException', messages: [`Invalid value "${String(v)}" for field "${field}"`] });
        }
      }
      if (plural === 'companies') {
        const links = body.domainName as Rec | undefined;
        if (links && typeof links.primaryLinkUrl === 'string') {
          const stripped = links.primaryLinkUrl.replace(/^https?:\/\//, '');
          body.domainName = { ...links, primaryLinkUrl: stripped };
          if (stripped && table.some((c) => getPath(c, 'domainName.primaryLinkUrl') === stripped)) {
            return json(400, { statusCode: 400, error: 'BadRequestException', messages: ['A duplicate entry was detected: unique constraint company.IDX_UNIQUE was violated'] });
          }
        }
      }
      if ((plural === 'notes' || plural === 'tasks') && body.bodyV2) body.bodyV2 = richText(body.bodyV2 as Rec);
      const defaults: Rec =
        plural === 'noteTargets'
          ? { noteId: null, targetCompanyId: null, targetPersonId: null, targetOpportunityId: null, targetCommercialHypothesisId: null }
          : plural === 'outboundEmails'
            ? { name: null, kind: null, status: 'DRAFT', emailTo: null, emailSubject: null, emailBody: null, inReplyTo: null, sentAt: null, tenantId: null, companyId: null, personId: null, opportunityId: null, commercialHypothesisId: null }
            : plural === 'taskTargets'
            ? { taskId: null, targetCompanyId: null, targetPersonId: null, targetOpportunityId: null, targetCommercialHypothesisId: null, targetCommercialSignalId: null }
            : plural === 'tasks'
              ? { title: null, bodyV2: null, dueAt: null, status: 'TODO', assigneeId: null }
              : plural === 'opportunities'
                ? { name: null, stage: OPPORTUNITY_STAGES[0], companyId: null, pointOfContactId: null, amount: { amountMicros: null, currencyCode: null } }
              : plural === 'notes' || plural === 'people'
                ? {}
                : { companyId: null, commercialSignalId: null };
      const rec = this.insert(plural, { ...defaults, ...body });
      return json(201, { data: { [`create${SINGULAR[plural]}`]: rec } });
    }
    if (method === 'PATCH' && id && body) {
      const rec = table.find((r) => r.id === id);
      if (!rec) return json(404, { statusCode: 404, error: 'NotFoundException', messages: ['Record not found'] });
      if ((plural === 'notes' || plural === 'tasks') && body.bodyV2) body.bodyV2 = richText(body.bodyV2 as Rec);
      Object.assign(rec, body, { updatedAt: new Date().toISOString() });
      return json(200, { data: { [`update${SINGULAR[plural]}`]: rec } });
    }
    return json(405, { messages: ['Method not supported by the in-memory CRM'] });
  };

  client(): TwentyClient {
    return new TwentyClient({ baseUrl: 'http://memory-twenty.invalid', apiKey: 'memory', fetch: this.fetch, sleep: async () => {} });
  }
}
