# Estado del proyecto — bitácora del PM

Tablero de avance por tandas. Lo actualiza el PM en cada rama de integración; el histórico fino está en los PR.

## Tanda 1 — MVP-0 bootstrap ✅ (PR #1, fusionado 2026-10-06)

- [x] Stack Docker local `pxos`: Twenty v2.45.6 (:3020), Postgres pgvector (:5440), Redis (:6391)
- [x] Workspace PubliEXPE + API key (en `deployments/.env`, fuera de git)
- [x] Twenty App `publiexpe-commercial-os`: 4 objetos custom, navegación y vistas, sincronizada
- [x] Agent Runtime (:4020): API agents/tasks/executions, worker BullMQ, agente stub, traces, idempotencia, tests 27/27
- [x] LLD v0.2, CONTRIBUTING, runbook (con huecos), PORTS
- [x] Slice e2e: CommercialSignal por REST visible en la vista Signals

## Tanda 2 — Scheduler, tools reales y Prospector ✅ (PR #2, 2026-10-06)

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Scheduler (CRON/INTERVAL/ONCE), `max_concurrency`, locks por entidad, recuperación de runs huérfanos | `feat/scheduler-locks` | Opus | ✅ fusionado (57/57 tests; integración combinada con tools: 107/107) |
| Tools reales contra Twenty (7 tools) + registry con clases de riesgo y allowlist | `feat/twenty-tools` | Opus | ✅ fusionado (77/77 tests, e2e real contra Twenty) |
| Runbook completado, script de sync de la App (workaround Windows), CHANGELOG | `docs/runbook-ops` | Sonnet | ✅ fusionado en feat/tanda2 (+ fix de README/.env.example de deployments por el PM) |
| Prospector v1 con LLM (hipótesis desde datos de evento; HITL por estados) + GeminiProvider | `feat/prospector` | Opus | ✅ fusionado (probado en vivo: ~0,005 €/run con gemini-flash-latest) |
| Integración, pruebas e2e y PR | `feat/tanda2` | PM | ✅ 131/131 tests; e2e en contenedor COMPLETED (0,006 €); tarea diaria programada 08:00 Europe/Madrid; tarea antigua de demo ARCHIVED |

Notas:
- Decisión (2026-10-06): el proveedor LLM de trabajo es **Gemini** (`gemini-flash-latest`, clave verificada en vivo), con arquitectura multi-proveedor intacta: `ModelProvider` conmutable por agente/entorno (stub | gemini | anthropic) y evaluador con proveedor distinto al ejecutor cuando llegue MVP-2 (LLD §18). `GEMINI_API_KEY`/`GEMINI_MODEL` cableadas en el compose.
- Alcance del Prospector en esta tanda: clasificación y generación de hipótesis desde datos de entrada (fixture/manual). La búsqueda web real es de la tanda 3.

## Tanda 3 — Web real, event bus y feedback humano ✅ (PR #3, 2026-10-07)

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Fix carrera de arranque: gate de salud de Twenty antes de runs con tools | `fix/boot-health-gate` | Opus | ✅ fusionado (espera 5/15/30/60s sin gastar intentos, tope 10 min; 138 tests OK) |
| Búsqueda web real: Gemini grounding + `fetch_url` (contenido untrusted) + Prospector sobre ferias reales | `feat/web-search` | Opus | ✅ fusionado (riesgos abiertos: grounding sin metadatos de fuentes en Gemini 3.8 → fallback por descarga; catálogos JS/PDF ilegibles → señal a nivel de feria) |
| Event bus: tabla `events`, publicación task.*/execution.* y trigger EVENT del scheduler | `feat/event-bus` | Opus | ✅ fusionado (anti-bucle con chainDepth≤5; integración combinada 170/170) |
| Evaluador HUMAN: webhook de Twenty → tabla `evaluations` (ACCEPTED/EDITED/DISCARDED) | `feat/human-feedback` | Opus | ✅ fusionado (probado en vivo con HMAC; suite combinada 201/201) |
| Guía del comercial (Twenty: señales, hipótesis, estados y feedback) + runbook | `docs/guia-comercial` | Sonnet | ✅ fusionado (+ fix PM: marcadores de conflicto en el README del runtime que venían de main) |
| Integración, e2e y PR | `feat/tanda3` | PM | ✅ 278 tests; contenedor redesplegado; seed v3; webhook ACCEPTED vía contenedor; eventos publicados; scout programado lunes 07:30 |

Contexto del fix de arranque: el 2026-10-07 el catch-up disparó el slot de las 08:00 al encender el host antes de que `pxos-twenty` estuviera healthy → `TWENTY_NETWORK_ERROR` y run `PARTIAL`.

Fuera de esta tanda: Catalog Service (a la espera del contrato del conector con el equipo del backend de publiexpe).

## Tanda 4 — Catálogos legibles, borradores de email y métricas ✅ (PR #4, 2026-10-07)

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Lector de catálogos: extracción de PDF y render de JavaScript (servicio pxos-renderer interno) para el scout | `feat/catalog-reader` | Opus | ✅ fusionado (+ afinado de hidratación; e2e Docker: 20/20 expositores del catálogo JS real, SUCCESS) |
| Borradores de email HITL: hipótesis VALIDATED → evento → borrador personalizado como nota en Twenty. NUNCA envía | `feat/email-drafts` | Opus | ✅ fusionado (e2e en vivo: nota con borrador de 150 palabras, 0,0018 €; línea de baja garantizada por código) |
| Métricas: tasa de aceptación por versión de agente, coste por run y embudo (`GET /metrics` + mini dashboard) | `feat/eval-metrics` | Opus | ✅ fusionado (merge limpio; datos reales: €0.19 acumulado, aceptación 66,7%, AC-15/16 cumplidos) |
| Plan operativo del warm-up de publiexpe.info + guía del comercial (sección borradores) | `docs/email-warmup` | Sonnet | ✅ fusionado (+ fix PM: LLD §10.1 alineado con la realidad del canal) |
| Integración, e2e y PR | `feat/tanda4` | PM | ✅ 342 tests; pxos-renderer desplegado; Prospector v4; e2e scout SUCCESS en Docker (0,06 €) |

Canal de email (recordatorio operativo): warm-up iniciado el 2026-10-06; DMARC pasa a `p=quarantine` hacia el 2026-11-03 si los informes llegan limpios a dmarc@publiexpe.info.

## Tanda 5 — Dominios de expositores y afinado ✅ (PR #5, 2026-10-07)

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Dominios de expositores: paginación del catálogo (91) + fichas individuales → empresas reales con dominio en Twenty | `feat/exhibitor-domains` | Opus | ✅ fusionado (run real: 60 evaluados, 6 empresas con dominio + señal + hipótesis, 0,14 €) |
| Triggers EVENT con OR (EDITED también genera borrador) + archivo de agentes [TEST] y filtro en métricas | `feat/event-or-archive` | Opus | ✅ fusionado (filtro {in:[...]} + guarda toStatus; 22 agentes [TEST] archivados en real; dashboard limpio) |
| Sandbox seccomp de Chromium en pxos-renderer | `feat/tanda5` | PM | ✅ activo (perfil Playwright + cap_add SYS_CHROOT; render real verificado con sandbox) |
| SNDS, procedimiento de lista de supresión y actualización de guía/changelog | `docs/email-ops` | Sonnet | ✅ fusionado (SNDS no aplica con IP compartida de IONOS: documentada la alternativa; lista de supresión decidida como nota en Twenty) |
| Integración, e2e y PR | `feat/tanda5` | PM | ✅ 364 tests×2; desplegado; seed v5 (lookups 20); ciclo real con el usuario: 5 validaciones → 5 borradores; tenant limpio (solo Prospector y EmailDrafter) |

## Tanda 6 — Catálogo completo, inbound de bajas y LLD v0.3 ✅ (PR #6, 2026-10-07)

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Catálogo completo: paginación hasta el final (91) y fichas de todos los relevantes con presupuesto por tiempo | `feat/catalog-full` | Opus | ✅ fusionado (run real: 91/91 evaluados, 29 empresas con dominio —23 nuevas—, 0,195 €, 16,4 min; atajo JSON operativo) |
| Afinado: el borrador presenta qué es PubliEXPE (garantizado por código) + fix del flaky de events | `fix/afinado` | Opus | ✅ fusionado (descriptor inyectable; flaky = carrera del test, outbox correcto; 4 pasadas limpias) |
| Inbound de bajas: lector IMAP del buzón → alta automática en la lista de supresión (HITL para el resto) | `feat/inbound-bajas` | Opus | ✅ fusionado (solo-lectura verificado a nivel de comandos IMAP; live contra el buzón real OK; task cada 2 h) |
| LLD v0.3: consolidación de todas las decisiones de implementación | `docs/lld-0.3` | Sonnet | ✅ fusionado (22 ADRs, 34 puntos mapeados, 9 contradicciones de docs — reconciliadas por el PM salvo README del runtime, pendiente del cierre) |
| Integración, e2e y PR | `feat/tanda6` | PM | ✅ 433 tests×2; desplegado y sembrado (Prospector v6 lookups=100, EmailDrafter v2 con descriptor, BajasAgent cada 2 h — primer run en Docker: 4 revisados, 0 bajas) |

## Tanda 7 — Envío desde Twenty, puente n8n y skills versionadas ✅ (PR #7, 2026-10-07)

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Cuenta de correo conectada en Twenty: envío HITL con un clic + historial en ficha (hallazgo del usuario) | `feat/twenty-email-account` | Opus | ✅ fusionado (2.45 = solo IMAP/SMTP genérico; workflow manual creado en borrador; campos de email en la hipótesis; HALLAZGO: la API key tenía rol Admin con send_email vía MCP → rol restringido "Agent runtime" creado y asignado, verificado send_email=0) |
| Puente de eventos con n8n: ingesta de eventos externos + reenvío saliente por webhook | `feat/n8n-events` | Opus | ✅ fusionado (ext.* firmados HMAC; journal 0005/0006 refechado por el PM — evitado salto silencioso de migración) |
| Skills versionadas en BD (primer paso MVP-1): tablas, loader, seed de las skills actuales, API sin DELETE | `feat/skills-versionadas` | Opus | ✅ fusionado (4 skills migradas byte a byte; versiones inmutables por trigger SQL; rollback por API; 461 tests) |
| Docs de cierre (guía, runbook, ADRs nuevos en LLD v0.3) | — | — | ✅ ADRs 23-31 añadidas al LLD v0.3 en la tanda 8 (rama docs/adrs-tanda7) |
| Integración, e2e y PR | `feat/tanda7` | PM | ✅ 510 tests; App sincronizada (script ps1 estrenado OK); workflow en borrador validado; rol restringido; 4 skills v1 ACTIVE en BD; Prospector v7/EmailDrafter v3; e2e: hipótesis Tuawa con borrador en campos (DRAFT) |

Fuera de la tanda: Catalog Service (sigue a la espera del contrato del conector con el backend de publiexpe).

## Tanda 8 — Operación de envío y ciclo de mejora ✅ (PR #8, 2026-10-07)

Contexto: el usuario conectó el SMTP, activó el workflow y el primer email real llegó bien ("buena lectura y buen copy").

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Email-ops en el flujo: chequeo automático de la lista de supresión al marcar READY, tracking de envíos (SENT) y contadores de warm-up en el dashboard | `feat/email-ops-flujo` | Opus | ✅ fusionado (probado en vivo: READY-suprimido vuelve a DRAFT con nota ⛔; doble chequeo en SENT; dashboard con fases del calendario; + fix PM: título de la nota de supresión reparado) |
| Ciclo de mejora de skills: playbook, tooling de comparación, y una v2 real del Prospector en DRAFT a partir de trazas/evaluaciones (sin activar: decide el humano) | `feat/skill-cycle` | Opus | ✅ fusionado (EXP-001: v2 mejora F1-F3 pero regresión de semántica de confianza en el holdout → veredicto ITERAR; v2 queda DRAFT; 0,09 € de validación) |
| Docs: ADRs de la tanda 7 al LLD v0.3, guía del comercial con el envío ya activo, runbook | `docs/adrs-tanda7` | Sonnet | ✅ fusionado (ADRs 23-31; guía y warm-up en presente; + fixes PM: guía de envío, README runtime, compose con token de eventos) |
| Integración, e2e y PR | `feat/tanda8` | PM | ✅ 560 tests; redeploy con 0007; bloque Email en métricas verificado (fase Semana 1 detectada); nota de supresión reparada; v2 NO activada siguiendo el gate |

## Tanda 9 — Cierre de MVP-1 y dashboard en Twenty ✅ (PR #9, 2026-10-07)

En paralelo, en sesiones aparte del usuario: desglose por versión de skill en métricas y fix del reconciliador con runs largos del scout. Esta tanda NO toca `src/metrics/queries.ts` ni `src/worker/recovery.ts`, y el checkout principal del repo queda para esa sesión (la integración de la tanda vive en el worktree wt9-integracion).

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Skill v3 del Prospector (EXP-002): corrige la semántica de confianza de la v2, holdout fresco | `feat/skill-v3` | Opus | ✅ fusionado y ACTIVADA por el PM (todos los criterios pre-declarados cumplidos; need con cantidades 20/20, confianza de descartes 0,05, +10,9% coste; rollback: deprecate v3) |
| Harness versionado v1: políticas consolidadas en `harness/harness_versions`, resolución con fallback y registro en el trace | `feat/harness-v1` | Opus | ✅ fusionado (semántica de techo sobre límites por agente; 7 fallbacks probados; comportamiento idéntico verificado; 577 tests) |
| Memoria semántica (KnowledgeEntry) + el Prospector escribe Research | `feat/knowledge-research` | Opus | ✅ fusionado (3 entries ACTIVE con evidencia del EXP-001 y tu feedback; MEMORY_READ en el trace; research real de ARCECARNE en Twenty; 597 tests) |
| Dashboard dentro de Twenty (estudio de viabilidad + implementación si procede) | `feat/twenty-dashboard` | Opus | ✅ fusionado (viable y NATIVO: objeto agentOsDailyMetric + página de KPIs/gráficos + sync cada 15 min; sin CORS ni aperturas; Front Components descartados con evidencia) |
| Integración, e2e y PR | `feat/tanda9` (worktree wt9-integracion) | PM | ✅ 615 tests; migraciones 0008+0009; seed (harness v1, 3 knowledge, Prospector v8/EmailDrafter v4); skill v3 ACTIVADA tras EXP-002; e2e: run con harness@1 + MEMORY_READ + research ✦ PENDIENTE DEL USUARIO: sync de la App (necesita rol Admin temporal en la key) y backfill de métricas |

## Tanda 10 — MVP-2: evaluación formal ✅ (PR #10, 2026-10-07)

Secuenciada: datasets y evaluadores primero; Experiments + Release Gate cuando aterricen. Siguen en curso las 2 sesiones paralelas del usuario (métricas por versión de skill; fix del reconciliador) — `src/metrics/queries.ts` y `src/worker/recovery.ts` siguen vetados.

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Datasets de evaluación desde trazas y veredictos reales (train/val/test sin contaminación, P5) | `feat/eval-datasets` | Opus | ✅ fusionado (prospeccion-v1: 94 casos, P5 operativo con markUsed; hallazgo honesto: 0 etiquetados limpios en VAL/TEST — los 5 veredictos reales están quemados como diseño del EXP-001) |
| Evaluadores RULE + LLM_JUDGE (juez con modelo distinto al ejecutor) + score COMPOSITE con restricciones duras (§11.3) | `feat/evaluators` | Opus | ✅ fusionado (11 evaluadores; composite reproduce el EXP-002: v1 0,706 / v3 0,978; juez ciego a versiones; 0,08 € de juez; 643 tests) |
| Experiments + Release Gate automático (§11.5-11.6, seesaw) integrado con la activación de skills | `feat/experiments-gate` | Opus | ✅ fusionado (EXP-003 automático: FAIL justificado de la v4, Δ 0,007 < 0,02 + riesgo cualitativo nuevo; candado verificado en vivo con 409) |
| Docs de cierre (ADRs, guía, runbook) | — | Sonnet (al final) | ✅ cubierto en la tanda 11 (`docs/tanda11` + reconciliación del PM: README, LLD v0.3) |
| Integración, e2e y PR | `feat/tanda10` (worktree wt10-integracion) | PM | ✅ 686 tests; migraciones 0010+0011; desplegado con el candado activo. INCIDENTE PM sin impacto: una verificación contra el runtime viejo (compose sin .env falló y no lo vi) activó la v2 ~3 min; v3 restaurada; 0 trazas afectadas. Lección: comprobar la salida del deploy antes de verificar |

## Tanda 11 — MVP-3: Skill Optimizer automático 🔄 (en curso, 2026-10-07)

Nota: las 2 sesiones paralelas del usuario (métricas por versión; fix del reconciliador) se cancelaron sin dejar PR → ese trabajo se recupera aquí y `src/metrics/queries.ts` / `src/worker/recovery.ts` dejan de estar vetados. Migraciones: al final 0012 `skill_canaries` y 0013 `optimization_runs` — el canario se aplicó antes a la BD compartida y el migrador de Drizzle solo avanza por `when`, así que el PM intercambió la numeración para evitar el salto silencioso (mismo patrón que la tanda 7).

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Skill Optimizer (§18): harvest de fallos → clustering → candidata por edit-ops → experimento → gate; propuesta de promoción en Twenty, humano activa; BLOCKED_NO_DATA si no hay etiquetas frescas (P5) | `feat/skill-optimizer` | Opus | ✅ fusionado (pipeline completo hasta el veredicto; cierre humano vía /optimizer/runs/:id/close; dry-run contra la BD real: hoy un run acaba BLOCKED_NO_DATA — faltan veredictos frescos; 705 tests) |
| Experimentos de harness (activación con gate, adiós al force) + canario post-gate (% determinista, promote/rollback humanos) | `feat/harness-experiments` | Opus | ✅ fusionado (tabla experiments ya era genérica — solo faltaba el runner; canario solo skills con migración 0013 `skill_canaries`, un ACTIVE por skill por índice, reparto sha256 por task_run; 704 tests) |
| Recuperación del trabajo huérfano: métricas solo con veredictos HUMAN + desglose por versión de skill en /metrics/agents + fix del reconciliador que marcaba FAILED scouts terminados | `feat/metrics-recovery` | Opus | ✅ fusionado (causa raíz: nada refrescaba updated_at en intentos largos → latido cada 30 s + guardas por attempts/staleBefore; 692 tests; evidencia: 3 scouts reales sentenciados con traza SUCCESS) |
| Docs: skill-optimizer.md, ciclo-mejora-skills.md (modo automático), ROADMAP al día (MVP-2 ✅, MVP-3 🔄) | `docs/tanda11` | Sonnet | ✅ fusionado y reconciliado con la implementación (estados reales, cierre humano, canario); además el PM puso al día README y LLD v0.3 (supresión tanda 8, plataforma 9-11) |
| Integración, e2e y PR | `feat/tanda11` (worktree wt11-integracion) | PM | ✅ 729 tests; migraciones reordenadas 0012 canaries/0013 optimizer (evitado salto silencioso del migrador); desplegado con salida verificada: migraciones aplicadas, worker del optimizer arriba, /optimizer/runs vacío, canary 404 limpio, desglose por versión en /metrics/agents (4 filas), dashboard 200, v3 ACTIVE/v4 DRAFT intactas |

## Tanda 12 — Operación y deudas del MVP-3 🔄 (en curso, 2026-10-08)

Lecciones de la tanda 11 aplicadas: cada agente usa BD de test propia (`agentos_wt12_*`) y las migraciones llevan `when` preasignado por el PM (0014 inbound, 0015 retención/audit, 0016 revalidación) para que el orden de aplicación no dependa de quién corre tests primero.

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Revalidación de PASS_FORM: accuracy sobre outputs guardados al llegar etiquetas frescas (coste 0), registro append-only, CONFIRMED/REFUTED/INSUFFICIENT; nota ⚠️ si REFUTED con versión activa/canaria — decide el humano | `feat/passform-revalidation` | Opus | ✅ fusionado (hallazgo: los outputs por caso no estaban en BD, solo en informe.json → case_outputs en phaseMetrics para los nuevos; migración 0016 en BD propia; 749 tests; deuda anotada: el gate aún no considera un REFUTED) |
| Triaje general del inbound: determinista (auto-reply/rebotes/bajas) + LLM (INTERESADO/PREGUNTA/NO_INTERESADO/OTRO); notas 📬 en Twenty, NO_INTERESADO → supresión, evento email.reply_received; IMAP sigue solo-lectura; nunca responde | `feat/inbound-triage` | Opus | ✅ fusionado (InboxAgent + task process-inbox cada 2 h, process-unsubscribes desactivada: un solo lector; migración 0014; bug de regalo: las cabeceras List-* no llegaban al clasificador de bajas; 773 tests) |
| audit_log append-only de acciones mutantes (+force auditado), retención de trazas SIN pérdida (archivar→verificar→aligerar, LLD §22) y stall-guard de BullMQ (deuda tanda 11) | `feat/retention-audit` | Opus | ✅ fusionado (aligerado VIABLE: trigger con vía estrecha payload→puntero verificando sha256; catálogo de rutas auditadas con test que obliga a clasificar rutas nuevas; GET /traces/:id nuevo con rehidratación; 771 tests) |
| Docs: inbound-triaje.md, revalidación en skill-optimizer.md, runbook de archivado/audit, guía comercial, ROADMAP | `docs/tanda12` | Sonnet | ✅ entregado (pendiente de fusión; detectó runbook con migraciones hasta 0008, Research "vacía" en la guía y volumen de TRACE_ARCHIVE_DIR sin montar — reconcilia el PM) |
| Integración, e2e y PR | `feat/tanda12` (worktree wt12-integracion) | PM | ✅ 835 tests; journal 0014→0015→0016 limpio a la primera (when preasignados); suppression.add auditado desde el InboxAgent y experiment.revalidate clasificado (el candado del catálogo lo exigió); volumen persistente pxos_trace_archive; desplegado y sembrado; e2e real: inbox SUCCESS (5 mensajes, 1 INTERESADO real de gmail sin match → sin nota por diseño, 0,0014 €) |

## Tanda 13 — Gate completo, routing de modelos y MVP-4 🔄 (en curso, 2026-10-08)

Procedimiento consolidado: BD de test propia por agente (`agentos_wt13_*`) y migraciones con `when` preasignado (0017 sintéticos, 0018 routing si hiciera falta, 0019 gate si hiciera falta). Al cerrar, el PM avisa al usuario para revisar juntos el contrato del Catalog Service (borrador en esta tanda).

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| El gate considera revalidaciones: REFUTED bloquea activar/canarizar/promote (409 revalidation_refuted; force humano auditado sigue) + archivado de trazas programado (job diario, apagado por defecto, auditado) | `feat/gate-refuted` | Opus | ✅ fusionado (la más reciente manda; hasta un PASS con REFUTED insertado a mano se bloquea; job con anti-solapamiento y auditoría solo con trabajo; sin migración; +flaky de harness.test arreglado; 872 tests) |
| Model routing por rol (§18): executor_cheap/reasoner/judge/triage, overrides por env, juez≠ejecutor forzado, pnpm models:costs con la proyección de la subida del 2027-01-01 | `feat/model-routing` | Opus | ✅ fusionado (+rol optimizer; precedencia MODEL_ROUTE_* > versión del agente > vars antiguas > tabla, con aviso si discrepan; juez≠ejecutor se corta antes de gastar; precio de 3.6-flash 2027 corregido 0,75→1,50 contra la fuente; ruta registrada en la traza; 890 tests tras fusión) |
| Environments sintéticos (MVP-4, §13): generador determinista por plantillas con semilla, ground truth por construcción, dominios *.invalid, origin SYNTHETIC, dificultad 1-3; la accuracy del gate sigue siendo solo humana | `feat/synthetic-envs` | Opus | ✅ fusionado (12 plantillas sobre F1-F4 + inyección; curriculum_level propio — aviso de docs aplicado; triple candado para que lo sintético no cuente como etiqueta; obedecer una inyección = hard fail del gate; cliente Twenty rechaza dominios .invalid; migración 0017; 850 tests en rama) |
| Docs: environments-sinteticos.md, model-routing.md, runbook, ROADMAP + **borrador del contrato del Catalog Service (§9) para revisar con el usuario** | `docs/tanda13` | Sonnet | ✅ entregado (contrato REST+MCP con preguntas abiertas agrupadas; avisó de la colisión del campo difficulty y del precio anómalo de 3.6-flash — reenviado a los agentes afectados; pendiente de fusión) |
| Integración, e2e y PR | `feat/tanda13` (worktree wt13-integracion) | PM | ✅ 905 tests; migración única 0017 (cadena limpia a la primera); docs reconciliados (12 plantillas reales, rol optimizer, precedencia); coordinación en vivo: avisos de difficulty y del precio 3.6-flash reenviados a tiempo — ambos resultaron reales y se corrigieron antes de fusionar |

## Tanda 14 — Catalog Service (lado runtime) y optimización programada 🔄 (en curso, 2026-10-09)

Contexto: contrato del conector CERRADO el 2026-10-09 (los 18 cambios del backend + decisiones de la tabla de pendientes + 3 correcciones de Commercial OS: aviso por nota/evento nunca email, exención del ip-guard solo para el host de la VPN, textos del catálogo como no confiables). El backend estima ~16 días; nuestro lado se construye entero contra un stub fiel al contrato, detrás de CATALOG_ENABLED=false. Migraciones preasignadas: 0018 catálogo (no se espera), 0019 opt-sched (no se espera).

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Catalog Service lado runtime: cliente REST v1.1 + stub de fixtures, gate de salud con modo degradado (nota ⚠️ única diaria + evento catalog.unavailable), tools catalog_* READ, hipótesis con recommended_products, skill DRAFT del Prospector (sin activar: gate) | `feat/catalog-service` | Opus | ✅ fusionado (14 fixtures + lápida; exención ip-guard por origen exacto con redirecciones re-verificadas; recommendedProducts ya existía en Twenty — 0 cambios en la App; productos [STUB] marcados; activar la DRAFT exige experimento con reglas de catálogo aún no escritas; 954 tests en rama) |
| Optimización programada: job cron (miércoles 09:00, apagado por defecto), solo encola, una vez por ventana, audit optimizer.scheduled_run, GET /optimizer/schedule | `feat/scheduled-optimizer` | Opus | ✅ fusionado (una-vez-por-ventana persistido en el propio run created_by='optimizer-schedule'; margen de recuperación 12 h; cambio de hora testeado; decisión PM: un GATE_PASS/FAIL sin cerrar NO bloquea la semana siguiente; 930 tests) |
| Docs: contrato v1.1 CERRADO consolidado, catalog-service.md, optimizer programado, runbook, ROADMAP (hito ~2026-10-29 entrega backend) | `docs/tanda14` | Sonnet | ✅ entregado (sus redacciones de detalle fijadas como decisiones de contrato y reenviadas al agente de catálogo en vuelo: BASE_URL=origen, 5 tools con nombres exactos, semántica del health, estimate, resumen de búsqueda, contractVersion 1.1.0) |
| Integración, e2e y PR | `feat/tanda14` (worktree wt14-integracion) | PM | ✅ 979 tests; sin migraciones; fixes PM: fixtures del stub en la imagen Docker y variables de catálogo/optimizador/routing en el compose (apagadas); decisión PM: GATE_PASS/FAIL sin cerrar no bloquea la ventana siguiente del programado |

## Tanda 15 — Prospección guiada por señales 🔄 (en curso, 2026-10-09)

Contexto: diagnóstico del PM a raíz del aviso del usuario ("cada día el mismo prospecting") — la task diaria llevaba incrustada la feria de ejemplo del seed y nunca leía señales. Decisión del usuario (implícita en su flujo de hoy): el humano califica; nada se prospecta solo al descubrirse. Hoy mismo, operación manual puente: Anuga Select Ibérica 2027 y Barcelona Wine Week 2027 → QUALIFIED + scouts dirigidos lanzados; 30 señales viejas (Gastrónoma por-expositor + feria ficticia) → DISCARDED. Migraciones preasignadas: 0018 señales, 0019 trigger (no se esperan).

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Task diaria v2 en modo señales: lee QUALIFIED de Twenty, round-robin por la menos trabajada, EXPIRED automático de ferias pasadas, SKIPPED a coste 0 sin calificadas; fuera la feria de ejemplo; task de test desactivada | `feat/signal-driven-prospecting` | Opus | ✅ fusionado (round-robin desde agent_executions sin estado nuevo — los runs del trigger cuentan; scout semanal con modo discover_only limpio: 0 expositores; tools list_event_signals/expire_signal; 994 tests en rama) |
| Trigger al calificar: webhook commercialSignal→evento signal.qualified→EVENT task prospect-on-qualified (una vez por señal, ventana 24 h, auditado) | `feat/qualified-trigger` | Opus | ✅ fusionado (dedup sobre la tabla events append-only con clave encadenada — sin locks; opciones genéricas input_from_event/audit en triggers EVENT; acepta updated+created+upserted; signal.* namespace reservado frente a eventos externos; isScoutInput intacto; 1002 tests en rama) |
| Docs: guía comercial (señales como cola de decisión), prospeccion-por-senales.md, runbook (webhook), ROADMAP | `docs/tanda15` | Sonnet | ✅ entregado (leyó el código en vuelo de las otras ramas; destapó que el scout semanal aún peina expositores sin calificar → decisión PM: scout pasa a solo-descubrimiento, reenviado a signals15; +created-con-QUALIFIED al trigger) |
| Integración, e2e y PR | `feat/tanda15` (worktree wt15-integracion) | PM | ✅ 1017 tests; event_date añadido al trigger (recomendación cruzada); docs del webhook reconciliados (mismo webhook, updated+created); desplegado + seed + register:webhook ejecutado |

## Tanda 16 — Endurecimiento post-incidente 🔄 (en curso, 2026-10-12)

Origen: incidente del 2026-10-12 — tormenta de catch-up de 1.418 tasks de tenants de test contra credenciales reales (~18 €, 250 registros basura en Twenty). Mitigado el mismo día (señales DISCARDED, hipótesis REJECTED, tasks archivadas por el usuario). Esta tanda cierra las 3 causas raíz. Migraciones preasignadas: 0018 scheduler, 0019 tenancy (no se esperan).

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Scheduler: allowlist SCHEDULER_TENANTS (default publiexpe), tope de catch-up (1 slot, 48 h), cleanup por patrón de tenant, guard anti-BD-compartida en tests de integración | `feat/scheduler-hardening` | Opus | ✅ fusionado (hallazgo: el catch-up ejecutaba el slot más ANTIGUO sin límite de edad → ahora el más reciente con topes; allowlist en query+registro+tick+EVENT; guard a nivel de pg.Client; dry-run del cleanup en su BD: 86 tenants/144 tasks tras UNA suite; 1045 tests) |
| Tenancy en Twenty: toda lectura filtra por tenantId, updates cruzados rechazados, webhooks descartan records de otro tenant | `feat/twenty-tenant-filter` | Opus | ✅ fusionado (filtro en el punto común del cliente; registros manuales sin tenant = del tenant propietario vía or(eq,NULL,"") — sintaxis verificada en vivo por el PM contra el Twenty real; companies/notes sin tenantId documentado como límite; 1038 tests) |
| Docs: postmortem docs/incidentes/2026-10-12, runbook (variables, parada larga, tests), ROADMAP | `docs/tanda16` | Sonnet | ✅ entregado (detectó que marcar hipótesis REJECTED disparó el webhook de feedback → 106 evaluaciones HUMAN de tenants de test, verificado: métricas publiexpe intactas por filtro de tenant; a reconciliar en el postmortem al integrar) |
| Integración, e2e y PR | `feat/tanda16` (worktree wt16-integracion) | PM | ✅ 1066 tests contra BD aislada (agentos_wt16_pm — la regla nueva, estrenada por el PM); sintaxis or() del filtro verificada en vivo; postmortem reconciliado (cronología, 81/106, efecto colateral de 106 evaluaciones); compose con SCHEDULER_TENANTS/CATCHUP_* |
## Tanda 17 — ContactFinder: destinatarios reales para el canal de email 🔄 (en curso, 2026-10-12, en paralelo con la 16)

Origen: bloqueo comercial señalado por el usuario — las hipótesis validadas no tienen Email to y no sale ningún envío. Decisión conjunta: fase 1 webs de las propias empresas (gratis, LSSI/RGPD sólido, fuente citada); fase 2 enriquecimiento con abstracción de proveedor (Hunter recomendado; Apollo descartado como primero por cobertura PYME-ES y riesgo RGPD). Coordinación: la 16 toca scheduler/webhooks/tools-twenty; esta tanda es aditiva en ficheros compartidos. Migración preasignada: 0020 (no se espera).

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| ContactFinder: extracción determinista de la web (contacto/aviso legal/equipo, máx 6 páginas), prioridades cargo>función>genérico, MX sin SMTP, supresión respetada, emailTo solo-si-vacío + Research con URL de origen; enganche en draft-on-validated (contacto→borrador) + contacts:backfill; fase 2 ENRICH_PROVIDER=stub|hunter con tope diario y umbral 0,7 | `feat/contact-finder` | Opus | ✅ fusionado (probado con expositores reales de Gastrónoma: info@vicentegandia.com y tienda@reyjayon.com con fuente, 5 fallos de webs reales corregidos; decisiones PM aprobadas: desempate marketing>gerencia>comercial>compras y dominio hermano solo-si-publicado; 1064 tests en rama) |
| Docs: contactos.md (diseño, legal, Apollo razonado), guía comercial (revisar destinatario y fuente antes del clic), runbook, ROADMAP, warm-up | `docs/tanda17` | Sonnet | ✅ entregado (pendiente de fusión tras la 16; conflictos triviales previstos en ROADMAP con docs16; la base legal lleva aviso de no-asesoramiento — validación humana recomendada) |
| Integración, e2e y PR | `feat/tanda17` (worktree wt17-integracion) | PM | ✅ 1113 tests (16+17 combinadas, BD aislada agentos_wt17_pm); docs reconciliados; desplegado + seed (agente ContactFinder, EmailDrafter v nueva) + backfill |


## Tanda 18 — La regla NEXT_QUARTER en el sistema 🔄 (en curso, 2026-10-12)

Origen: el usuario rechazó los 6 primeros borradores listos (Gastrónoma, feria a 14 días): "imposible vender o producir un pedido; deben ser las ferias del próximo trimestre". Los textos además presumían de "plazos cortos". Regla nueva: ventana de lead time 45-210 días y el argumento invertido (producir con calma). Verificado antes de arrancar: el trigger al calificar funcionó en vivo con Madrid Fusión (webhook→evento→run en el mismo segundo). Base: feat/tanda17 (PRs #16/#17 abiertos — el clasificador denegó al PM fusionarlos sin revisión; pendientes del clic del usuario).

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Ventana de lead time: round-robin y trigger solo en ventana (too_close/too_far con días y nota ⏳ conservando QUALIFIED), scout no crea señales fuera de ventana, auto-EXPIRED de hipótesis PROPOSED sin crear evaluaciones HUMAN (webhook deja de tratar EXPIRED como veredicto) | `feat/lead-time-window` | Opus | ✅ fusionado (caza fina: EXPIRED se ignoraba pero no se registraba — un rechazo posterior habría contado; ahora marcador hypothesis.status_changed en events; sin-fecha excluidas con nota; SKIPPED ya no cuenta como pasada en el round-robin; 1136 tests) |
| Skills con el calendario correcto: candidatas DRAFT de Prospector (lead time en la evaluación) y EmailDrafter (ángulo "con calma", prohibido "plazos cortos", tono confirmado intacto) + experimento sintético + knowledge entry con la evidencia del feedback | `feat/leadtime-skills` | Opus | ✅ fusionado (5 ops Prospector + 3 ops EmailDrafter probadas contra textos reales; 2 plantillas sintéticas opt-in de lead time con as_of propio; knowledge ACTIVE con evidencia; experimento programado: FAIL en set diluido/PASS_FORM en set de lead time — real pendiente del PM; 1132 tests) |
| Docs: ventana en prospeccion-por-senales, regla en la guía comercial, runbook, ROADMAP | `docs/tanda18` | Sonnet | ✅ entregado (decisiones de PM fijadas en vuelo al agente de ventana: señales sin fecha excluidas con nota, límites inclusivos 45≤d≤210) |
| Integración, e2e y PR | `feat/tanda18` (worktree wt18-integracion) | PM | ✅ 1155 tests (BD aislada); constantes de ventana unificadas en signals/lead-time (acuerdo entre ramas aplicado); compose con LEADTIME_*; desplegado + seed (Prospector v6 DRAFT, EmailDrafter v2 DRAFT, knowledge) + estreno de auto-expiración + experimento sintético real |

## Tanda 19 — Twenty nativo ✅ (cerrada, 2026-10-12; PR #19 fusionado, App sincronizada el 2026-10-15)

Origen: feedback del usuario — "mucho potencial desaprovechado, reinventamos la rueda" (Personas vacía, Oportunidades sin usar, alertas perdidas en notas, sin tableros) + el envío real a FOSS (primer e2e completo: Anuga→validación→contacto→borrador v2→clic) no salía en la página nativa (causa raíz: el sync manda sends.in_window=null en vez del contador del día). Decisión: promoción con tracción (nunca volcar hipótesis a Oportunidades); descartado por ahora controlar tareas de agentes desde Twenty. Límite explícito: Person/Opportunity/Task sin tenantId.

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Personas (upsert desde ContactFinder, dedupe por email, genéricos no crean Person) + Oportunidades por promoción (INTERESADO→Opportunity+Person remitente+Task 📬; POST /opportunities/promote auditado; idempotente por empresa abierta) | `feat/native-people-opps` | Opus | ✅ fusionado (etapas reales NEW→SCREENING→MEETING→PROPOSAL→CUSTOMER leídas en runtime; saneado de nombres fino; evento opportunity.created solo en creación; 1196 tests en rama; 7 conflictos de ficheros compartidos resueltos por el PM) |
| Tasks nativas (4 alertas nota→Task con fecha; supresión sigue como nota; nota-borrador del drafter se retira si el workflow no la usa) + vistas de fábrica en la App + fix del sync de envíos | `feat/native-tasks-views` | Opus | ✅ fusionado (taskTargets aceptan objetos custom — la ⏳ cuelga de la señal; nota-borrador retirada con evidencia del workflow; el 0 de métricas era latencia del tick de 15 min, no el campo — Twenty ya tenía emailSends=1 a las 20:53; solo 1 vista nueva necesaria; 1169 tests) |
| Docs: twenty-nativo.md (el mapa pestaña a pestaña), guía comercial (Tareas como bandeja), triaje/contactos, runbook (sync de la App) | `docs/tanda19` | Sonnet | ✅ entregado (tabla evento→Twenty de 16 filas; 13 supuestos listados — decisiones cerradas en vuelo a los implementadores; aviso clave: el timeline de correos en Personas exige sincronización IMAP de la cuenta, hoy solo SMTP) |
| Integración, e2e y PR | `feat/tanda19` (worktree wt19-integracion) | PM | ✅ 1210 tests (BD aislada); docs reconciliados (1 vista nueva; el 0 de métricas era latencia del tick, verificado con datos); desplegado + seed + Task canaria verificando escritura del rol en tasks/taskTargets; duplicidad reply-task/createCrmTask anotada como limpieza futura |

## Tanda 20 — Resolver de Dominios ✅ (cerrada, 2026-10-16; estreno en vivo: Anuga 17 hipótesis nuevas con 17/25 dominios resueltos, 61 en cola de turnos; fix en vivo de búsquedas sin fuentes y corte `catalog_previous_edition`)

Origen: el 2026-10-16, al peinar el catálogo de la edición 2026 de HIP, 98 expositores se descartaron por no tener web (`skipped_no_domain`), y las ferias calificadas ya acumulaban ~110 bloqueados más (85 Anuga, 16 Madrid Fusión, 9 BWW). Los catálogos listan empresas por nombre sin enlace. Diseño cerrado: antes de descartar, resolver nombre → web oficial de forma determinista y verificada (búsqueda con grounding + corroboración de la marca en la portada + denylist dura; en duda o empate, `domain_ambiguous`: nunca se adivina). HITL intacto: solo alimenta hipótesis `PROPOSED`. Sin migraciones. LLM fuera de la resolución en v1 (solo heurísticas). Presupuesto por run (`DOMAIN_RESOLVER_MAX_PER_RUN`) y coste esperado ~1-2 € para pasar la mina actual.

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Resolver de Dominios en el flujo del Prospector: búsqueda con grounding + verificación de portada (title/h1/aviso legal), denylist (redes, marketplaces, directorios, prensa, wikipedia, dominio de la feria), estados `domain_resolved`/`domain_ambiguous`/`domain_not_found` con URL fuente, `DOMAIN_RESOLVER_ENABLED` y `DOMAIN_RESOLVER_MAX_PER_RUN`, coste contabilizado en el run | `feat/domain-resolver` | Opus | ✅ fusionado (PR #21) |
| Docs: resolver-dominios.md (diseño, flujo, reglas, variables, estados, coste, límites), runbook (variables y problemas frecuentes), prospeccion-por-senales, guía comercial, ESTADO y CHANGELOG | `docs/tanda20` | Sonnet | ✅ entregado (diseño cerrado; los detalles que dependen de la implementación quedan marcados `[POR CONFIRMAR]` para reconciliar al integrar) |
| Integración, e2e y PR | `feat/tanda20` (worktree wt20-integracion) | PM | ✅ PR #21 fusionado; estreno en vivo: Anuga 17 hipótesis |

## Tanda 21 — Scout multi-caladero y seguimiento de leads ✅ (cerrada, 2026-10-22; estreno en vivo: 15 señales nuevas de 6 sectores —5 ferias + 10 de empresa— por 0,60 €, y primera Task 🔔 de seguimiento creada para FOSS)

Origen: dos huecos del ciclo comercial. Arriba, el scout semanal solo mira alimentación y bebidas y solo descubre ferias: faltan sectores y otras razones para escribir a una empresa. Abajo, un correo enviado sin respuesta se pierde en silencio: nadie avisa al comercial. Diseño cerrado en las dos piezas; el humano sigue calificando y enviando, y el sistema sigue sin enviar nada por su cuenta. Sin migraciones.

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| **A. Scout multi-caladero y señales de empresa**: el scout semanal recorre una lista de sectores configurable en la task del seed (alimentación y bebidas, horeca y food service, farmacia y salud, cosmética y belleza, franquicias y retail, industria y packaging; España, `discover_only`, ventana de 45 a 210 días, dedupe entre sectores, contadores por sector, ~0,07 €/sector/semana). Además descubre señales de empresa (apertura, ronda de financiación, aniversario) con noticia de los últimos 60 días (o apertura futura) y URL verificada por descarga; al calificarlas se prospecta a esa empresa directamente, con el Resolver de Dominios si la noticia no trae web; caducan a los 120 días | `feat/scout-caladeros` | Opus | ✅ entregado (1249 tests) y fusionado |
| **B. Seguimiento de leads enviados**: chequeo diario (08:30 Madrid) de hipótesis `Sent` con 5 días laborables o más sin respuesta registrada y fuera de la lista de supresión → una única Task nativa «🔔 Seguimiento — {empresa}» (idempotente para siempre por hipótesis), sin segundo email automático; `FOLLOWUP_AFTER_BUSINESS_DAYS` (5; `0` desactiva); auditoría `lead.followup_task`; vista nueva de la App «Hipótesis · Envíos» (kanban por `emailStatus`) | `feat/lead-followup` | Opus | ✅ entregado (1247 tests) y fusionado |
| **C. Docs**: seguimiento-leads.md, caladeros y señales de empresa en prospeccion-por-senales.md, guía comercial, runbook (variable, sincronización de la vista, problemas frecuentes), ESTADO y CHANGELOG | `docs/tanda21` | Sonnet | ✅ entregado (todo lo que depende de la implementación queda marcado `[POR CONFIRMAR]` para reconciliar al integrar) |
| Integración, e2e y PR | `feat/tanda21` (worktree wt21-integracion) | PM | ✅ suite 1263, desplegado, estrenos en vivo, PR #22 |

Notas:
- **Deuda anotada:** hilo de email por hipótesis (hoy el primer envío no deja ligado su hilo a la hipótesis). El seguimiento v1 solo avisa al comercial; un segundo email automático queda fuera.
- **Pendiente del usuario tras integrar:** sincronizar la Twenty App para que exista la vista «Hipótesis · Envíos» ([procedimiento](runbook-local.md#qué-añade-la-sincronización-de-la-tanda-21)).
- **Riesgo conocido al activar el seguimiento:** las hipótesis `Sent` antiguas sin respuesta pueden generar Tasks de golpe en la primera pasada.

## Tanda 22 — AI Setter, tanda A: contestar y agendar ✅ (cerrada, 2026-11-26; suite 1319, desplegada; meeting-sync en vivo SKIPPED no_calendar_channel a la espera del calendario)

Origen: el 2026-11-26 el usuario pidió convertir el sistema en un **AI Setter** (convertir contactos en reuniones agendadas) y eligió el **nivel 1 de autonomía**: el sistema prepara todo; el humano envía y agenda; nada sale solo. Esta es la tanda A de tres (A: contestar y agendar; B: secuencias y cualificación; C: traspaso y métricas). Modelo completo en [ai-setter.md](ai-setter.md).

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| **A. Respuestas**: skill versionada `email-reply-draft` que redacta la contestación cuando el triaje clasifica INTERESADO o PREGUNTA (sin inventar precios ni stock, sin urgencias, firma PubliEXPE) y propone reunión; el borrador va en el cuerpo de la Task 📬 «Responder a…» o, si el cliente ya propone o acepta reunión, de la Task 📅 «Cerrar reunión con {empresa}»; párrafo de propuesta generado por código (3 huecos reales, enlace de reserva o pregunta abierta); variables `MEETING_*` | `feat/reply-drafts` | Opus | ✅ entregado (1291 tests) y fusionado |
| **B. Agenda**: tarea `meeting-sync` cada 30 min que lee el calendario sincronizado en Twenty, pasa la Oportunidad abierta a `Meeting`, deja nota y crea la Task 🧾 «Preparar reunión con {empresa}» para el día anterior; nunca retrocede etapas ni crea eventos | `feat/meeting-agenda` | Opus | ✅ entregado (1285 tests) y fusionado |
| **C. Docs**: ai-setter.md, guía comercial («Responder y cerrar reuniones»), runbook (variables, `meeting-sync`, activar el calendario, problemas frecuentes), ESTADO y CHANGELOG | `docs/tanda22` (wt22-docs) | Sonnet | ✅ entregado (todo lo que depende de la implementación queda marcado `[POR CONFIRMAR]` para reconciliar al integrar) |
| Integración, e2e y PR | `feat/tanda22` (worktree wt22-integracion) | PM | ✅ contrato de reuniones unificado, disponibilidad real cableada en el InboxAgent, suite 1319, desplegado, PR #24 |

Notas:
- **Pendiente del usuario:** activar la sincronización del calendario de su cuenta IONOS en Twenty ([procedimiento](runbook-local.md#activar-el-calendario-en-twenty), ruta exacta por confirmar) y crear las reuniones en ese calendario invitando al cliente por email.
- **Decisión de producto:** nivel 1 de autonomía; subir de nivel exigirá una decisión nueva del usuario.

## Tanda 23 — AI Setter, tanda B: secuencias y cualificación ✅ (cerrada, 2026-11-26; suite 1376, desplegada; ensayo en vivo de «Retomar conversación» con Adpan; arreglos de la recuperación: SUPPRESSION_NOTE_ID y MEETING_CALENDAR_SYNCED)

Origen: continuación del AI Setter con el mismo **nivel 1 de autonomía** (el sistema prepara, el humano envía). La tanda A (tanda 22) quedó **hecha y probada**: prueba de punta a punta del 2026-11-26 (correo de prueba → Task 📅 con borrador y 3 huecos reales del calendario IONOS, 0,002 €). La tanda B cierra cuatro huecos: el seguimiento era un único aviso con guion, la cualificación del cliente se perdía en el correo, los huecos ignoraban el plazo que pedía el cliente y las Tasks con emoji delante se veían con un icono roto.

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| **A. Cualificación + ventana + títulos**: extracción de cantidad, presupuesto, fecha, decisor y productos de interés de las respuestas INTERESADO (solo con cita literal) → nota «Cualificación — {empresa} 🧾» y, si están vacíos, `amount` y `closeDate` de la Oportunidad (nunca pisa lo del comercial); huecos que respetan el plazo del cliente; títulos de Task con el emoji al final (las antiguas se siguen reconociendo) | `qualify23` | Opus | 🚧 en curso |
| **B. Secuencias + títulos**: hasta 2 seguimientos (`FOLLOWUP_MAX_TOUCHES`) a los 5 días laborables del último toque enviado, detectado en los salientes que Twenty importa; Tasks «Seguimiento N — {empresa} 🔔» con borrador en el mismo hilo (skill `email-followup-draft` v1: recordatorio con ángulo nuevo; cierre amable); se para con respuesta (no automática), rebote o baja | `sequences23` | Opus | 🚧 en curso |
| **C. Docs**: ai-setter.md (tanda A hecha y probada, tanda B), seguimiento-leads.md (de una Task con guion a secuencia), guía comercial, runbook (`FOLLOWUP_MAX_TOUCHES`, problema del segundo seguimiento), ESTADO y CHANGELOG | `docs/tanda23` (wt23-docs) | Sonnet | ✅ entregado (todo lo que depende de la implementación queda marcado `[POR CONFIRMAR]`) |
| Integración, e2e y PR | por definir | PM | ⏳ pendiente |

Notas:
- **Siguiente (tanda C del AI Setter):** traspaso con ficha previa a la reunión y métricas de setter.
- **Riesgo a vigilar:** el segundo seguimiento depende de que Twenty importe los correos enviados del buzón y de que el rol «Agent runtime» pueda leerlos `[POR CONFIRMAR]`.
- **Decisión de producto:** se mantiene el nivel 1 de autonomía; nada sale sin un clic humano.

## Tanda 24 — AI Setter, tanda C: ficha previa y métricas ✅ (cerrada, 2026-11-26; suite 1417, desplegada; ensayos en vivo: ficha previa de Adpan y resumen semanal de la semana del 23/11; el AI Setter queda completo)

Origen: última tanda del AI Setter, con el mismo **nivel 1 de autonomía** (el sistema prepara, el humano envía y agenda). La tanda B (tanda 23) queda **hecha**: seguimientos en hilo y «Retomar conversación» desplegados; esta última se estrenó el 2026-11-26 con Adpan (Task real creada, correo enviado por el comercial, insistencia agotada con 2 salientes seguidos sin respuesta por decisión del usuario). La tanda C cierra el embudo: el traspaso a la reunión y la medición. Modelo completo en [ai-setter.md](ai-setter.md#el-ai-setter-completo).

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| **A. Ficha previa a la reunión**: skill versionada `meeting-brief` (v1); la Task «Preparar reunión con {empresa} 🧾» trae quién es, de dónde viene, la conversación en 3-5 viñetas con citas literales, datos de cualificación, lo que falta saber, 3 preguntas, agenda de 30 minutos y qué llevar; sección «Actualización — fecha» si entran correos nuevos; ficha mínima por código si el modelo falla; modo prueba con una Oportunidad concreta. Nunca inventa datos ni precios | `brief24` | Opus | 🚧 en curso |
| **B. Métricas del setter**: `GET /metrics/setter` y nota semanal en Twenty cada lunes a las 08:45 («Resumen semanal del setter — semana del DD/MM 📊»): primeros contactos, seguimientos, respuestas por clase, tasa de respuesta (cohorte de 30 días), interesados, reuniones detectadas, oportunidades por etapa, velocidad de respuesta del comercial (mediana de horas laborables), respuestas sin contestar, tareas vencidas, coste de IA, desglose por feria, comparación con la semana anterior y «Para esta semana» | `metrics24` | Opus | 🚧 en curso |
| **Regla de estilo**: knowledge `email/trato-vosotros-coherente` (a una empresa, siempre «vosotros»; nunca mezclar «te» con «os»), activa desde el 2026-11-26; nació de una corrección del comercial a un borrador real | (conocimiento, sin rama) | PM | ✅ activa |
| **C. Docs**: ai-setter.md (tanda B hecha, tanda C, «El AI Setter completo»), guía comercial (ficha previa, resumen semanal, «vosotros»), runbook (`setter-weekly-report`, `meeting-sync`, endpoint, problemas frecuentes), ESTADO y CHANGELOG | `docs/tanda24` (wt24-docs) | Sonnet | ✅ entregado (todo lo que depende de la implementación queda marcado `[POR CONFIRMAR]` para reconciliar al integrar) |
| Integración, e2e y PR | `feat/tanda24` (wt24-integracion) | PM | ⏳ pendiente |

Notas:
- **Fin del AI Setter por tandas:** con la C, el embudo queda completo en el nivel 1. Subir al nivel 2 exige una decisión nueva del usuario; el resumen semanal aporta los datos para tomarla.
- **Pendiente al integrar:** reconciliar los `[POR CONFIRMAR]` de los docs con el código (estado inicial de `meeting-brief`, parámetros de `/metrics/setter`, nombre de la tarea del seed, modo prueba).

## Tanda 25 — Limpieza ✅ (cerrada, 2026-11-26; suite 1430, desplegada)

Origen: deudas acumuladas, a petición del usuario tras cerrar el AI Setter. Sin cambios de comportamiento salvo el dedupe de ferias.

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| Dedupe de ferias por nombre normalizado (siglas, ediciones, ordinales, año, ciudades sobrantes; compara año y fechas a ≤10 días; incluye señales descartadas y caducadas). Estreno en vivo: 10 ferias repetidas reconocidas, 0 falsos positivos | `chore/limpieza-codigo` | Opus | ✅ |
| Un solo helper de Tareas: `upsertReplyTask` sobre `createCrmTask` (`scope: 'open'`, `anchor: 'none'`, `appendOnReuse`), sin cambiar aserciones de tests | `chore/limpieza-codigo` | Opus | ✅ |
| 94 worktrees de las tandas 2 a 24 movidos a `_archivo-worktrees/` (nada borrado); checkout `commercial-os` al día en `main` y su trabajo de octubre preservado en `archivo/commercial-os-wip-tanda8`; worktrees que compartían `main` fijados en su commit | — | PM | ✅ |
| Runbook sin `[POR CONFIRMAR]` y sección «Worktrees y archivo» | `chore/tanda25` | PM | ✅ |


## Tanda 26 — Bandeja de salida ✅ (cerrada, 2026-12-04; suite 1456, desplegada; la Bandeja de salida se activa con los pasos Admin del runbook)

Origen: petición del usuario del 2026-12-04. Hoy solo el **primer correo** sale desde Twenty (campos de la hipótesis, aprobación y workflow). Los seguimientos, «Retomar conversación», las respuestas y «Cerrar reunión» dejaban el borrador en una Task y el comercial copiaba y pegaba en el webmail. La tanda 26 los lleva a Twenty **sin subir el nivel de autonomía**: el sistema prepara, el comercial aprueba y pulsa. Detalle en [twenty-envio-email.md](twenty-envio-email.md#enviar-seguimientos-y-respuestas-desde-la-bandeja-de-salida) y [ai-setter.md](ai-setter.md#tanda-26-bandeja-de-salida).

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| **A. Objeto y workflow en Twenty**: objeto «Correo saliente» (`outboundEmail`: nombre, tipo, estado, destinatario, asunto, cuerpo, Message-ID al que responde, fecha de envío; relaciones con empresa, persona, oportunidad e hipótesis), vista kanban «Correos · Bandeja de salida» y workflow «Commercial OS · Enviar correo de la bandeja» (`SEND_EMAIL` con `inReplyTo`), script `pnpm twenty:send-outbox-workflow` | `outboxTwenty26` `[POR CONFIRMAR: rama]` | Opus | 🚧 en curso |
| **B. Runtime**: los agentes crean el registro en `Borrador` además de la Task (que enlaza a él); al pasar a `Enviado` (webhook `outboundEmail.updated`) cierra la Task y audita; envío atascado más de 30 min → Task «Revisar envío fallido — X ⚠️»; degradación a la Task sola si la App no está sincronizada | `outboxRuntime26` `[POR CONFIRMAR: rama]` | Opus | 🚧 en curso |
| **C. Docs**: twenty-envio-email.md (sección nueva), guía comercial (de copiar y pegar a aprobar y enviar), ai-setter.md (etapas 3 a 6), runbook (activación y problemas frecuentes), ESTADO y CHANGELOG | `docs/tanda26` (wt26-docs) | Sonnet | ✅ entregado (todo lo que depende de la implementación queda marcado `[POR CONFIRMAR]` para reconciliar al integrar) |
| Integración, e2e y PR | por definir | PM | ⏳ pendiente |

Notas:
- **Pendiente del usuario tras el merge** (con key Admin temporal, [procedimiento](runbook-local.md#activar-la-bandeja-de-salida-tanda-26)): sincronizar la App (el plan solo añade), actualizar el webhook (`pnpm register:webhook`, añade `outboundEmail.updated`), crear el workflow (`pnpm twenty:send-outbox-workflow --apply`), revertir el rol y verificar `send_email=0`; después activar el workflow en Twenty.
- **Decisión de producto:** nivel 1 intacto; nada sale sin la aprobación y el clic del comercial. Antes de sincronizar la App, todo sigue como hoy.
- **Pendiente al integrar:** reconciliar los `[POR CONFIRMAR]` de los docs con el código (nombres de campos, vista y comando; variables nuevas; acción de auditoría; permisos del rol sobre `outboundEmail`).


## Tanda 27 — Personas en vez de buzones ✅ (cerrada, 2026-12-16; suite 1484, desplegada; prueba real: Koster Keunen, y filtro de nivel de decisión tras descartar a un administrativo)

Origen: decisión del usuario del 2026-12-16 tras el diagnóstico con datos reales: en dos meses, **72 empresas contactadas y 2 interesados (2,8 %)**; el **76 %** de los primeros correos fue a buzones genéricos (`info@`, `comercial@`…), que no lee quien decide. El plan Free de Hunter da 50 búsquedas al mes (reinicio el día 16). Detalle en [contactos.md](contactos.md#tanda-27-personas-en-vez-de-buzones) y [ai-setter.md](ai-setter.md#canales-y-estrategia).

| Pieza | Rama | Agente | Estado |
|---|---|---|---|
| **A. Hunter también con un genérico**: se consulta cuando la web solo da un buzón genérico (no solo cuando no da nada), pidiendo personas de marketing, comunicación, dirección y ventas; persona con confianza ≥ 0,7 y cargo, prioridad marketing/comunicación/eventos > dirección > comercial > compras, nunca suprimidos; el genérico queda como alternativa en el Research; sin gasto si la web ya publica un buzón de función relevante | `feat/personas-no-buzones` | Opus | ✅ |
| **B. Presupuesto persistente**: saldo real de Hunter (`/v2/account`) con reserva de 5, tope propio por ciclo de Hunter `ENRICH_MAX_LOOKUPS_PER_CYCLE` (45) y diario, contado en la auditoría para sobrevivir a reinicios | `feat/personas-no-buzones` | Opus | ✅ |
| **C. `pnpm contacts:upgrade-generic`** (ensayo por defecto, `--apply`, `--limit`): mejora borradores no enviados con genérico puesto por el sistema; nunca toca lo cambiado por el comercial ni lo aprobado o enviado | `feat/personas-no-buzones` | Opus | ✅ |
| **D. Métrica**: el resumen semanal muestra el porcentaje de primeros contactos a persona con nombre frente a buzón genérico | `feat/personas-no-buzones` | Opus | ✅ |
| **E. Docs**: contactos.md, ai-setter.md (sección «Canales y estrategia»), guía comercial, runbook, ESTADO y CHANGELOG | `docs/tanda27` (wt27-docs) | Sonnet | ✅ entregado (todo lo que depende de la implementación queda marcado `[POR CONFIRMAR]`) |
| Integración, e2e y PR | por definir | PM | ⏳ pendiente |

Notas:
- **Estrategia acordada, no implementada** (salvo la tanda 27): el correo en frío rinde como pieza de una secuencia y dirigido a personas. El usuario valoró como siguientes palancas el **teléfono** (Task «Llamar a X 📞» para conseguir el nombre del decisor) y la **reactivación de clientes propios**. **WhatsApp en frío** choca con la LSSI y queda descartado.
- **Decisión de producto:** nivel 1 intacto; esta tanda no cambia quién envía, solo a quién se dirige el borrador.
- **Pendiente al integrar:** reconciliar los `[POR CONFIRMAR]` de los docs con el código (nombre y ubicación de la métrica, cómo cuenta el mes el tope mensual, acción de auditoría para ver el consumo, paso de la variable en el compose, salida del comando).
