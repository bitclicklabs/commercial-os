/**
 * `pnpm contacts:upgrade-generic [--apply] [--limit=10] [--tenant=publiexpe]`
 *
 * Dry run by default: lists the VALIDATED hypotheses whose unsent draft (DRAFT) goes to a
 * generic mailbox written by the system, and the lookup budget (Hunter `/v2/account`, which uses
 * no search). `--apply` searches people for them and replaces `emailTo` (and the generic
 * greeting) when it finds one: src/contact-finder/upgrade-generic.ts. Needs DATABASE_URL and
 * TWENTY_API_KEY (same .env as the runtime) and the ENRICH_* of the worker. Nothing is sent and
 * nothing deleted.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.js';
import { createDb } from '../db/client.js';
import { twentyClientFromEnv } from '../integrations/twenty/index.js';
import { enrichServiceFromEnv, registerEnrichDb } from './enrich/index.js';
import { runUpgradeGeneric, UPGRADE_DEFAULT_LIMIT } from './upgrade-generic.js';

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const config = loadConfig();
  const tenantId = arg('tenant') ?? config.defaultTenantId;
  const limitArg = arg('limit') ?? (process.argv.includes('--limit') ? process.argv[process.argv.indexOf('--limit') + 1] : undefined);
  const limit = limitArg !== undefined ? Number(limitArg) : UPGRADE_DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1) {
    console.error(`[contacts:upgrade-generic] --limit debe ser un entero >= 1 (recibido: ${limitArg})`);
    process.exit(2);
  }
  const apply = process.argv.includes('--apply');
  const handle = createDb(config.databaseUrl);
  registerEnrichDb(handle.db);
  const enrich = enrichServiceFromEnv(process.env, {
    logger: { info: (msg, meta) => console.error(JSON.stringify({ level: 'info', component: 'contact-enrich', msg, ...(meta ?? {}) })) },
  });
  if (enrich.warning) console.error(`[contacts:upgrade-generic] aviso: ${enrich.warning}`);
  runUpgradeGeneric({ db: handle.db, twenty: twentyClientFromEnv(), enrich }, { tenantId, apply, limit })
    .then((r) => {
      console.log(JSON.stringify(r, null, 2));
      const up = r.processed.filter((p) => p.outcome === 'upgraded').length;
      const b = r.budget;
      const budget = b
        ? `presupuesto: ${b.mode === 'account' ? `${b.providerRemaining} búsquedas en la cuenta (reserva ${b.reserve}, renueva ${b.resetDate ?? '¿?'}), ciclo ${b.cycleUsed ?? '?'}/${b.cycleCap ?? '-'}` : `cuota no disponible (${b.accountError ?? 'sin detalle'}): modo prudente`}, hoy ${b.lookupsToday}/${b.dailyCap}`
        : `presupuesto: no disponible (${r.budget_error ?? 'sin detalle'})`;
      console.log(
        apply
          ? `[contacts:upgrade-generic] ${up} destinatarios mejorados de ${r.processed.length} procesados (${r.eligible.length} elegibles, ${r.pending} pendientes, ${r.human_owned.length} puestos por una persona y no tocados). ${budget}.`
          : `[contacts:upgrade-generic] DRY-RUN: ${r.eligible.length} borradores DRAFT con buzón genérico puesto por el sistema (se procesarían ${Math.min(r.eligible.length, r.limit, r.lookups_possible ?? r.limit)} con --apply); ${r.human_owned.length} puestos por una persona (no se tocan); ${r.skipped.length} omitidos. ${budget}. No se ha consultado ninguna búsqueda ni escrito nada.`,
      );
    })
    .catch((err: unknown) => {
      console.error('[contacts:upgrade-generic] failed:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await handle.close();
    });
}
