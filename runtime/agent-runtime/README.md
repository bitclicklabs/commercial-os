# Agent Runtime

Servicio del Agent OS de PubliEXPE Commercial OS (LLD v0.1, sección 8). Expone la API HTTP del runtime, planifica tareas (`ONCE`, `CRON`, `INTERVAL`) y ejecuta un worker BullMQ que lanza agentes y persiste `TaskRun`, `AgentExecution`, `Trace` y `TraceStep` en PostgreSQL.

Estado: MVP. Además de `StubAgent` (sin LLM) y `SmokeAgent` (tools reales contra Twenty, consulta [Tools](#tools)), el runtime ejecuta el **Prospector** con Gemini (consulta [Prospector](#prospector)), que también trabaja sobre ferias reales con búsqueda de Google, `fetch_url` (HTML y PDF) y `render_url` (catálogos JavaScript, con el servicio [`pxos-renderer`](../../services/renderer/README.md)) ([modo scout](#modo-scout-ferias-reales)). `AnthropicProvider` existe como esqueleto y no se llama en los tests.

## Stack

- Node.js 22 y TypeScript estricto
- Fastify 5 (API HTTP) y zod 4 (validación de contratos)
- Drizzle ORM sobre PostgreSQL (`pg`) y drizzle-kit para migraciones
- BullMQ sobre Redis
- Vitest

## Estructura

```
runtime/agent-runtime/
├── drizzle/                  Migraciones SQL generadas por drizzle-kit
├── fixtures/catalog/         Fixtures FICTICIOS del stub del catálogo (se sustituyen por los del backend con los mismos nombres)
├── src/
│   ├── main.ts               Entrada: API, worker y/o scheduler según RUNTIME_ROLE o --role=
│   ├── config.ts             Configuración desde variables de entorno
│   ├── api/                  Servidor Fastify, contratos zod y rutas
│   ├── agents/               Interfaz de agente, StubAgent, SmokeAgent, ProspectorAgent (modos directo y scout, prompts, SourceLedger) EmailDrafterAgent (borradores, nunca envía), BajasAgent (inbound de bajas, sin LLM) e InboxAgent (triaje del buzón: reglas + LLM, nunca responde)
│   ├── inbound/              Inbound: lector IMAP de solo lectura, clasificador de bajas, reglas de triaje (rebotes, autorrespuestas), clasificador LLM de respuestas, lista de supresión, enlace con email_sends, cursor (inbound_state) y triaje (inbound_triage)
│   ├── integrations/twenty/  TwentyClient REST tipado, mapeo de objetos de la App y MemoryTwenty (CRM en memoria para los experimentos del optimizador)
│   ├── integrations/catalog/ Catalog Service (contrato v1.1): tipos zod, cliente REST con exención SSRF de un solo origen, stub fiel, caché TTL en memoria y CatalogService
│   ├── crm/                  Objetos estándar de Twenty (tanda 19): Personas (nombres, dedupe por email), Oportunidades (primera etapa real, una abierta por empresa, promoción manual), tareas «Responder a … 📬» y (tanda 23) cualificación de la Oportunidad
│   ├── tools/                Interfaz Tool, registry, tool_policy, executor, tools de Twenty y web/ (fetch_url con texto de PDF, render_url y guarda SSRF)
│   ├── db/                   Esquema Drizzle, cliente y migrador
│   ├── events/               Event bus: sobre event.envelope.v1, EventBus, payloads, triggers EVENT y GET /events; puente externo (POST /events/external, event_subscriptions y webhooks firmados con guarda SSRF)
│   ├── domain/               Estados, máquina de estados e idempotency keys
│   ├── evaluations/          Evaluador HUMAN: mapeo de feedback, vínculo con la ejecución de origen, webhook de Twenty y evento evaluation.recorded
│   ├── evaluators/           Evaluadores automáticos (MVP-2): RULE, EXACT, LLM_JUDGE y COMPOSITE, sujetos (trazas e informes de skill:compare), pipeline y persistencia en evaluations
│   ├── email-ops/            Guardarraíles del envío desde Twenty: chequeo de supresión al marcar READY, registro de envíos (email_sends) y calendario del warm-up
│   ├── metrics/              Consultas SQL de métricas (solo lectura) y HTML del dashboard
│   ├── providers/            ModelProvider, StubProvider, AnthropicProvider, GeminiProvider y tabla de precios
│   ├── queue/                RunQueue (BullMQ y en memoria)
│   ├── scheduler/            TaskScheduler sobre BullMQ, parseo de schedules y rutas
│   ├── seed/                 Seed idempotente del harness default-commercial, las skills, el Prospector (con prospect-on-qualified), el EmailDrafter, el BajasAgent y sus tareas (pnpm seed)
│   ├── skills/               Skills versionadas (MVP-1): render, resolución desde la BD con fallback a las constantes, ciclo de estados
│   ├── harness/              Harness versionado (MVP-1): config v1 por dimensiones, precedencia, resolución desde la BD con fallback y ciclo de estados
│   ├── datasets/             Datasets de evaluación (MVP-2): cosecha de trazas y veredictos, split determinista, registro de exclusiones de EXP-001/EXP-002 y control de contaminación (markUsed)
│   ├── experiments/          Experiments y Release Gate (MVP-2): runner de pnpm experiment:run, criterios del gate (seesaw, PASS_FORM), tabla experiments, candado de la activación y revalidación de los PASS_FORM
│   ├── optimizer/            Skill Optimizer (MVP-3): cosecha de fallos, clustering, candidata con edit-ops, P5, experimento, nota de promoción, tabla optimization_runs y cola {QUEUE_NAME}-optimizer
│   ├── services/             Lanzamiento idempotente de TaskRuns
│   └── worker/               RunProcessor, worker BullMQ, locks por entidad, reconciliador y gates de salud (Twenty, catálogo)
└── test/
    ├── unit/                 Corren siempre, sin BD ni Redis
    ├── integration/          API, worker, scheduler, locks y tools (PostgreSQL, Redis y Twenty); se saltan si falta el servicio
    ├── helpers/              FakeTwenty (API REST de Twenty en memoria), FakeWeb (DNS y HTTP simulados), FakeRenderer (pxos-renderer simulado), FakeImapServer (servidor IMAP en proceso) y makePdf (PDF de prueba en memoria)
    ├── fixtures/             feria-ejemplo.json (evento de demo) y payloads reales de webhooks de Twenty 2.45
    └── setup-env.ts          Carga .env (si existe) antes de los tests
```

## Arranque en desarrollo

Requisitos: Node.js 22, pnpm, y los contenedores `pxos-postgres` (127.0.0.1:5440) y `pxos-redis` (127.0.0.1:6391) de `deployments/`.

1. Instala dependencias:

   ```sh
   cd runtime/agent-runtime
   pnpm install
   ```

1. Copia la configuración de ejemplo. Los valores por defecto ya apuntan a los puertos de desarrollo:

   ```sh
   cp .env.example .env
   ```

1. Aplica las migraciones:

   ```sh
   pnpm db:migrate
   ```

1. Arranca API y worker en el mismo proceso, con recarga en caliente:

   ```sh
   pnpm dev
   ```

   La API escucha en `http://127.0.0.1:4020`. Para separar procesos, usa `pnpm dev:api`, `pnpm dev:worker` y `pnpm dev:scheduler`.

### Variables de entorno

| Variable | Por defecto | Uso |
|---|---|---|
| `RUNTIME_ROLE` | `all` | `all`, `api`, `worker` o `scheduler` |
| `RUNTIME_HOST` / `RUNTIME_PORT` | `127.0.0.1` / `4020` | Escucha de la API |
| `DATABASE_URL` | `postgres://agentos:agentos_dev@127.0.0.1:5440/agentos` | PostgreSQL del Agent OS |
| `REDIS_URL` | `redis://127.0.0.1:6391` | Redis de BullMQ |
| `QUEUE_NAME` | `pxos-agent-runs` | Cola BullMQ |
| `WORKER_CONCURRENCY` | `4` | Jobs simultáneos por worker |
| `SCHEDULER_SYNC_INTERVAL_MS` | `60000` | Cada cuánto el scheduler reconcilia todas las tareas con BullMQ |
| `SCHEDULER_TENANTS` | `DEFAULT_TENANT_ID` | Tenants cuyas tareas programa el scheduler (CRON, INTERVAL, ONCE y triggers `EVENT`), separados por comas. `*` = todos los tenants, **solo para entornos de test**. Consulta [Tenants del scheduler](#tenants-del-scheduler-scheduler_tenants) |
| `CATCHUP_MAX_SLOTS` | `1` | Slots perdidos que recupera cada tarea CRON/INTERVAL tras una parada (los más recientes; mínimo 1) |
| `CATCHUP_MAX_AGE_MS` | `172800000` (48 h) | Un slot perdido más antiguo no se recupera: lo sustituye el siguiente slot natural |
| `RECONCILE_INTERVAL_MS` | `60000` | Cada cuánto el worker busca `TaskRun` huérfanos |
| `RECONCILE_GRACE_MS` | `120000` | Antigüedad mínima de un `TaskRun` para considerarlo huérfano |
| `RUN_HEARTBEAT_MS` | `30000` | Latido de un `TaskRun` `RUNNING`: el worker refresca `updated_at` mientras dura el intento. Debe quedar muy por debajo de `RECONCILE_GRACE_MS`; `0` lo desactiva |
| `CONCURRENCY_DEFER_MS` | `2000` | Espera antes de reintentar un job aplazado por `max_concurrency` |
| `STALLED_INTERVAL_MS` | `30000` | Frecuencia del chequeo de jobs stalled de BullMQ |
| `MAX_STALLED_COUNT` | `1` | Veces que un job puede quedar stalled antes de que BullMQ lo marque `failed` |
| `EVENT_CHAIN_MAX_DEPTH` | `5` | Profundidad máxima de una cadena de tareas disparadas por eventos |
| `EVENT_REPUBLISH_INTERVAL_MS` | `30000` | Cada cuánto el re-publicador encola los eventos sin despachar |
| `EVENT_REPUBLISH_GRACE_MS` | `15000` | Antigüedad mínima de un evento sin despachar para re-publicarlo |
| `EVENT_CONSUMER_CONCURRENCY` | `4` | Eventos simultáneos que procesa el consumidor de triggers `EVENT` |
| `DEFAULT_TENANT_ID` | `publiexpe` | Tenant si la petición no envía `x-tenant-id` |
| `DEFAULT_MODEL_PROVIDER` | `stub` | Proveedor para agentes creados sin `model_provider`: `stub`, `anthropic` o `gemini` |
| `ANTHROPIC_API_KEY` | vacío | Solo para agentes con `model_provider=anthropic` |
| `GEMINI_API_KEY` | vacío | API key de Google AI Studio para agentes con `model_provider=gemini` |
| `GEMINI_MODEL` | `gemini-flash-latest` | Modelo de Gemini si la versión del agente no fija uno. Fallback antiguo del routing: debajo de `MODEL_ROUTE_*` y de la versión. Consulta [Routing de modelos por rol](#routing-de-modelos-por-rol) |
| `MODEL_ROUTE_<ROL>` | vacío | `proveedor:modelo` para un rol (`EXECUTOR_CHEAP`, `EXECUTOR_REASONER`, `TRIAGE`, `JUDGE`, `OPTIMIZER`). Gana a la versión del agente y a `GEMINI_MODEL` / `JUDGE_MODEL`. Se valida al arrancar |
| `JUDGE_MODEL` | `gemini-pro-latest` | Fallback antiguo del rol `judge` (solo el modelo). `MODEL_ROUTE_JUDGE` gana |
| `TWENTY_BASE_URL` | `http://localhost:3020` | API REST de Twenty. En el contenedor: `http://pxos-twenty:3000` |
| `TWENTY_API_KEY` | vacío | API key de Twenty. Sin ella, las tools de Twenty responden `TWENTY_NOT_CONFIGURED` |
| `TWENTY_TIMEOUT_MS` | `10000` | Timeout por petición a Twenty |
| `TWENTY_WAIT_MAX_MS` | `600000` | Tiempo máximo que el worker retiene un run que usa tools de Twenty mientras Twenty no responde a `/healthz`. `0` desactiva la espera |
| `TWENTY_WEBHOOK_SECRET` | vacío | Secreto del webhook de Twenty (mínimo 16 caracteres). Sin él, `POST /webhooks/twenty` responde `503` |
| `TWENTY_WEBHOOK_TARGET_URL` | `http://pxos-runtime:4020/webhooks/twenty` | Destino que registra `pnpm register:webhook` si no pasas `--url` |
| `EVALUATION_DEDUPE_WINDOW_MS` | `600000` | Ventana en la que no se repite el mismo veredicto (sujeto, feedback y estado destino) |
| `FETCH_URL_ALLOWLIST` | vacío | Dominios que `fetch_url` puede descargar, separados por comas (incluye subdominios). Vacío = cualquier host público |
| `FETCH_URL_DENYLIST` | vacío | Dominios que `fetch_url` nunca descarga. Gana sobre la allowlist |
| `FETCH_URL_ALLOWED_PORTS` | `80,443,8080,8443` | Puertos permitidos en las URL de `fetch_url` |
| `IONOS_IMAP_HOST` / `IONOS_IMAP_PORT` | `imap.ionos.es` / `993` | Servidor IMAP del buzón de bajas (siempre TLS) |
| `IONOS_IMAP_USER` / `IONOS_IMAP_PASSWORD` | vacío | Buzón que lee el BajasAgent (`jesus.abril@publiexpe.info`). Sin ellas, `process-unsubscribes` termina `SKIPPED` |
| `IONOS_IMAP_MAILBOX` | `INBOX` | Carpeta que lee el BajasAgent |
| `EXTERNAL_EVENTS_TOKEN` | vacío | Token Bearer de `POST /events/external` (mínimo 16 caracteres). Sin él, la ruta responde `503` |
| `EXTERNAL_EVENT_TYPE_PREFIXES` | `ext.` | Prefijos permitidos en el `type` de los eventos externos, separados por comas. Nunca `task.`, `agent.` ni `evaluation.` |
| `EXTERNAL_WEBHOOK_ALLOW_PRIVATE` | vacío | `host` o `host:puerto` (comas) a los que una suscripción puede apuntar aunque resuelvan a IP privada. Ejemplo para n8n local: `host.docker.internal:5678` |
| `WEBHOOK_DELIVERY_TIMEOUT_MS` | `10000` | Timeout de cada intento de entrega de un webhook saliente |
| `WEBHOOK_DELIVERY_BACKOFF_MS` | `5000` | Base del backoff exponencial entre los 3 intentos de entrega |
| `WEBHOOK_DELIVERY_CONCURRENCY` | `4` | Entregas simultáneas del worker de webhooks (rol `scheduler`) |
| `RENDERER_URL` | `http://pxos-renderer:3000` | Servicio de render JavaScript de `render_url`. En desarrollo, `http://127.0.0.1:4030` si el renderer está publicado ahí. Vacío u `off` = desactivado (`render_url` devuelve `RENDERER_NOT_CONFIGURED`) |
| `CATALOG_ENABLED` | `false` | Catalog Service (contrato v1.1). Solo `true` lo enciende. Con `false` las tools `catalog_*` no se exponen y no hay gate de salud. Consulta [Catálogo](#catálogo-catalog-service) |
| `CATALOG_PROVIDER` | `stub` | `stub` (fixtures de `fixtures/catalog/`, sin red) o `http` (conector de publiexpe por la VPN) |
| `CATALOG_BASE_URL` | vacío | **Solo el origen** (`https://host[:puerto]`); el cliente añade `/api/catalog/v1`. Obligatoria con `http`. Único origen exento del guard anti-SSRF (host y puerto exactos, sin subdominios) |
| `CATALOG_API_TOKEN` | vacío | Token Bearer de solo lectura (`pxcat_…`). Obligatorio con `http`. Nunca aparece en logs, errores ni trace |
| `CATALOG_TIMEOUT_MS` | `10000` | Timeout por intento (el contrato corta a los 10 s) |
| `CATALOG_STUB_FIXTURES_DIR` | `fixtures/catalog` | Directorio de fixtures del stub (para sustituirlos por los del backend sin tocar el código) |
| `ENRICH_PROVIDER` | `stub` | Fase 2 del ContactFinder: `stub` (solo dominios de prueba `.example`: apagado en la práctica) o `hunter` (Hunter.io Domain Search). Consulta [ContactFinder](#contactfinder-destinatario-de-los-borradores) |
| `ENRICH_API_KEY` | vacío | API key de Hunter.io. Sin ella, `hunter` vuelve al stub |
| `ENRICH_MAX_LOOKUPS_PER_DAY` | `25` | Tope diario (día local de Madrid) de consultas de enriquecimiento. Se cuenta en `audit_log` (`contact.enrich_lookup`): sobrevive a reinicios y vale para todos los procesos |
| `ENRICH_MAX_LOOKUPS_PER_CYCLE` | `45` | Tope propio por ciclo de Hunter: consultas desde el último `reset_date` que da `/v2/account` (no desde el día 1 del mes). Consulta [Presupuesto de Hunter](#presupuesto-de-hunter-tanda-27) |
| `ENRICH_RESERVE_SEARCHES` | `5` | Búsquedas que siempre quedan en la cuenta de Hunter para uso manual: si `/v2/account` dice que quedan estas o menos, no se consulta (`enrich_budget_exhausted`) |
| `ENRICH_COST_PER_LOOKUP_EUR` | `0.10` | Coste que se anota por consulta con resultados (Hunter no cobra las vacías; el stub cuesta 0) |
| `DOMAIN_RESOLVER_ENABLED` | `true` | Resolución nombre → web oficial del Prospector (tanda 20) para los expositores relevantes sin dominio: una búsqueda con grounding y verificación de la portada o el aviso legal. `false` la apaga (vuelve `skipped_no_domain` como antes). Consulta [Resolución de dominios](#resolución-de-dominios-por-nombre) |
| `DOMAIN_RESOLVER_MAX_PER_RUN` | `25` | Búsquedas de web por ejecución del Prospector (0 a 50). Al agotarse, el resto queda `skipped_no_domain` en el orden del catálogo y entra en el siguiente turno |
| `TRACE_RETENTION_DAYS` | `90` | Antigüedad (días) por defecto de `pnpm traces:archive`. Consulta [Retención de trazas](#retención-de-trazas-sin-pérdida-pnpm-tracesarchive) |
| `TRACE_ARCHIVE_DIR` | `./data/trace-archive` | Directorio del archivo de trazas (`<tenant>/<YYYY-MM>.jsonl.gz`); en Docker, un volumen persistente |
| `TRACE_ARCHIVE_ENABLED` | `false` | `true` activa el archivado programado de trazas en el rol `scheduler`. Consulta [Archivado programado](#archivado-programado) |
| `TRACE_ARCHIVE_INTERVAL_MS` | `86400000` (24 h) | Frecuencia del archivado programado (mínimo 60 000) |
| `OPTIMIZER_SCHEDULE_ENABLED` | `false` | `true` activa el Skill Optimizer programado en el rol `scheduler`. Consulta [Programado](#programado) |
| `OPTIMIZER_SCHEDULE_CRON` | `0 9 * * 3` | Cuándo se encola el run programado (CRON de 5 campos, hora de `Europe/Madrid`): miércoles a las 09:00 |
| `OPTIMIZER_SCHEDULE_SKILLS` | `prospector-event-exhibitors` | Skills que optimiza el run programado, separadas por comas. Solo las que tienen runner de experimentos |
| `FOLLOWUP_AFTER_BUSINESS_DAYS` | `5` | Días laborables (lunes a viernes, Europe/Madrid, sin festivos) desde el último toque enviado tras los que `lead-followup-check` crea el siguiente seguimiento si no hay respuesta (y plazo de silencio de «Retomar conversación»). `0` desactiva el chequeo; un valor no válido (no entero entre 0 y 60) vuelve a 5. Consulta [Seguimiento de envíos sin respuesta](#seguimiento-de-envíos-sin-respuesta-tanda-21) |
| `FOLLOWUP_MAX_TOUCHES` | `2` | Seguimientos tras el primer email (tanda 23): el primer envío es el toque 1, «Seguimiento 1 — X 🔔» el toque 2 y «Seguimiento 2 — X 🔔» el toque 3. También es el máximo de emails nuestros seguidos sin respuesta en «Retomar conversación». Entero de 0 a 3; `0` = el chequeo corre y no crea ninguna tarea (`max_touches_zero`); un valor no válido vuelve a 2. Consulta [Secuencia de seguimiento](#secuencia-de-seguimiento-y-retomar-conversación-tanda-23) |
| `MEETING_HORIZON_DAYS` | `7` | Días naturales tras hoy en los que se proponen huecos de reunión (1 a 30), empezando por el siguiente día laborable. Consulta [Reuniones: huecos y detección](#reuniones-huecos-y-detección-tanda-22) |
| `MEETING_HOURS` | `10:00-13:30,16:00-18:00` | Franjas locales (Europe/Madrid) para proponer reuniones, `HH:MM-HH:MM` separadas por comas. La primera es la de mañana (preferida). Un valor no válido vuelve al de por defecto |
| `MEETING_DURATION_MIN` | `30` | Duración de la reunión propuesta, en minutos (15 a 240) |
| `MEETING_BOOKING_URL` | _(vacío)_ | Página de reservas (Calendly, citas de Google...). Se ofrece cuando no se puede leer el calendario. Solo `http(s)` |
| `MEETING_VIDEO_URL` | _(vacío)_ | Sala fija de videollamada (Meet, Teams o Zoom) que acompaña a la propuesta. Solo `http(s)` |
| `MEETING_INTERNAL_DOMAINS` | `publiexpe.info,publiexpe.com` | Dominios del propio equipo: sus asistentes nunca casan con una oportunidad de cliente |

## Migraciones

El esquema vive en `src/db/schema.ts`. Todas las tablas llevan `tenant_id` (C6).

- Genera una migración tras cambiar el esquema (no necesita BD):

  ```sh
  pnpm db:generate
  ```

- Aplícalas:

  ```sh
  pnpm db:migrate
  ```

| Migración | Contenido |
|---|---|
| `0000_init` | Esquema inicial (agentes, tareas, runs, ejecuciones, traces) |
| `0001_scheduler_locks` | Tabla `entity_locks` e índice `task_runs (status, updated_at)` para el reconciliador |
| `0002_events` | Tabla `events` (log de eventos de dominio, *append-only* con trigger anti-`DELETE`) |
| `0003_evaluations` | Tabla `evaluations` del evaluador HUMAN. SQL idempotente (`IF NOT EXISTS`) |
| `0004_inbound` | Tabla `inbound_state` (cursor IMAP del inbound de bajas). SQL idempotente (`IF NOT EXISTS`) |
| `0005_skills` | Tablas `skills` y `skill_versions` (triggers anti-`DELETE` y de contenido inmutable) y columna `traces.skill_versions`. SQL idempotente |
| `0006_event_subscriptions` | Tabla `event_subscriptions` (webhooks salientes del event bus, trigger anti-`DELETE`). SQL idempotente. La `0005` la reclama otra rama: el journal salta del idx 4 al 6 hasta la fusión, y la `0006` debe quedar con fecha (`when`) posterior a la `0005` |
| `0007_email_sends` | Tabla `email_sends` (envíos observados desde Twenty, append-only con trigger anti-`DELETE`, dedupe `(tenant_id, hypothesis_id, sent_at)`). SQL idempotente |
| `0008_harness` | Tablas `harnesses` y `harness_versions` (triggers anti-`DELETE` y de contenido inmutable) y columnas `agent_versions.harness_ref` y `traces.harness`. SQL idempotente. La `0009` la reclama otra rama: la `0008` lleva `when` = `1791375700000`, entre la `0007` y la `0009` ([ADR-31](../../docs/LLD-0.3-estado-real.md#adr-31)) |
| `0009_knowledge` | Tabla `knowledge_entries` (memoria semántica, LLD §6.4): triggers anti-`DELETE`, de transiciones válidas y de contenido inmutable fuera de `PROPOSED`/`VALIDATED`; CHECK que impide `ACTIVE` sin evidencia. SQL idempotente. La `0008` es de `feat/harness-v1` (`when` 1791375700000); la `0009` lleva `when` 1791375800000 e idx 9 (ADR-31) |
| `0010_eval_datasets` | Tablas `evaluation_datasets` y `evaluation_cases` (LLD §11.4 y P5): triggers anti-`DELETE`, versión de dataset inmutable salvo el estado, caso inmutable salvo `used_by` (solo crece) y casos solo en datasets `DRAFT`. SQL idempotente. `when` 1791375900000 e idx 10; la `0011` la reserva la rama de experiments (ADR-31). Consulta [Datasets de evaluación](#datasets-de-evaluación) |
| `0011_experiments` | Tabla `experiments` (LLD §11.5-11.6): triggers anti-`DELETE`, un experimento nace `DRAFT` o `RUNNING`, identidad y `config` inmutables, transiciones válidas y un experimento terminado (`COMPLETED`, `FAILED`, `CANCELLED`) inmutable entero. SQL idempotente. `when` 1791376000000 e idx 11. Consulta [Experiments y Release Gate](#experiments-y-release-gate) |
| `0012_skill_canaries` | Tabla `skill_canaries` del canario post-gate: un solo canario `ACTIVE` por skill (índice único parcial); triggers sin `DELETE`, identidad/versiones/porcentaje/experimento inmutables, solo `ACTIVE → PROMOTED | ROLLED_BACK` y un canario terminado es inmutable. SQL idempotente. `when` 1791376200000 e idx 12. Consulta [Canario](#canario-de-skills) |
| `0013_optimization_runs` | Tabla `optimization_runs` del Skill Optimizer (LLD §18): trigger anti-`DELETE`, CHECK de estados y veredicto, e índice único parcial que permite un solo run abierto por skill. Las transiciones son `UPDATE` guardados por estado en el código (sin trigger de inmutabilidad). SQL idempotente. `when` 1791376300000 e idx 13, detrás de `0012_skill_canaries` (ADR-31: la 0012 del canario se aplicó antes a la BD compartida y el migrador solo avanza por `when`). Consulta [Skill Optimizer](#skill-optimizer) |
| `0015_audit_retention` | Tabla `audit_log` (append-only: triggers anti-`UPDATE`, anti-`DELETE` y anti-`TRUNCATE`); triggers anti-`DELETE` en `traces` y `trace_steps`, y `trace_steps` inmutable salvo la transición exacta payload → puntero del archivado. SQL idempotente. `when` 1791450100000; la `0014` la reserva otra rama de la tanda 12 (ADR-31). Consulta [Auditoría y retención de trazas](#auditoría-y-retención-de-trazas) |
| `0016_experiment_revalidations` | Tabla `experiment_revalidations` (revalidación de experimentos `PASS_FORM`): sin `DELETE` (trigger), fila inmutable salvo `consequence` (nota y evento), que se escribe una sola vez desde `{}`; única por `(tenant_id, experiment_id, labels_hash)`; `CHECK` de veredicto (`CONFIRMED`, `REFUTED`, `INSUFFICIENT`), de `outputs_source` y de `cost_eur = 0`. SQL idempotente. `when` 1791450200000, detrás de la 0015 (ADR-31). Consulta [Revalidación de los PASS_FORM](#revalidación-de-los-pass_form) |

Importante: el migrador de Drizzle aplica solo las migraciones con fecha posterior a la última aplicada. Si dos ramas generan migraciones en paralelo contra la misma BD de desarrollo, aplica primero la más antigua o regenera la nueva tras el merge.

El contenedor aplica las migraciones al arrancar si `RUN_MIGRATIONS=true`.

## Tests

```sh
pnpm test              # todo
pnpm test:unit         # sin dependencias externas
pnpm test:integration  # necesita PostgreSQL; los tests del scheduler también Redis
pnpm typecheck
pnpm build
```

Los tests de integración comprueban la conexión a `DATABASE_URL` (y a `REDIS_URL` los del scheduler) y, si falla, se saltan con un aviso. Para forzar el salto, define `SKIP_DB_TESTS=1` o `SKIP_REDIS_TESTS=1`. Cada ejecución usa un tenant nuevo (`it-xxxxxxxx`), así que no borran datos. Los tests del scheduler usan colas BullMQ propias (`it-runs-xxxxxxxx`) y las eliminan al terminar.

Los tests **necesitan una base de datos propia**. `test/setup-env.ts` instala un guard (`test/helpers/shared-db-guard.ts`) que rechaza cualquier conexión a la base llamada exactamente `agentos`, el valor por defecto de `DATABASE_URL` y la base que usa el runtime en local. El 2026-10-12, las tareas `ACTIVE` que las suites habían dejado en tenants de test (`it-*`, `e2e-*`, ...) de esa base las ejecutó el scheduler de producción. Si la apuntas a `agentos`, el fichero falla con `SharedTestDatabaseError` y el remedio:

1. Crea la base una vez en el mismo servidor:

   ```sh
   docker exec pxos-postgres psql -U agentos -d postgres -c "create database agentos_<tuya>"
   ```

1. Apunta los tests a ella y aplica las migraciones:

   ```sh
   export DATABASE_URL=postgres://agentos:agentos_dev@127.0.0.1:5440/agentos_<tuya>
   pnpm db:migrate
   pnpm test
   ```

`ALLOW_SHARED_TEST_DB=1` desactiva el guard. No lo uses salvo para una prueba manual consciente. Los tests unitarios no abren conexiones y no lo notan.

`test/setup-env.ts` carga `runtime/agent-runtime/.env` antes de cada fichero de test, sin sobrescribir variables ya definidas. Los tests de Twenty (`test/integration/twenty-tools.test.ts`) se saltan si `TWENTY_API_KEY` está vacía o si `TWENTY_BASE_URL` no responde. Para ejecutarlos en local:

1. Copia la API key de Twenty a tu `.env` local (está en `.gitignore`):

   ```sh
   grep '^TWENTY_API_KEY=' ../../deployments/.env >> .env
   echo 'TWENTY_BASE_URL=http://localhost:3020' >> .env
   ```

1. Ejecuta los tests:

   ```sh
   pnpm vitest run test/integration/twenty-tools.test.ts
   ```

Los tests crean registros de prueba reconocibles (`[TEST] pxos-it …`, dominio `test-{uuid}.example`) y **no borran nada**: el borrado en el CRM está prohibido. Si además hay PostgreSQL, el último bloque ejecuta el camino completo API → worker → `SmokeAgent` → tools reales → trace.

## API

Cabecera opcional `x-tenant-id` en todas las rutas. Las respuestas usan `snake_case`.

| Método y ruta | Descripción |
|---|---|
| `GET /health` | Estado del servicio y de la BD |
| `POST /agents` | Crea el agente y su versión 1 (`ACTIVE` por defecto) |
| `GET /agents`, `GET /agents/:id` | Lista o detalle con versiones |
| `PATCH /agents/:id` | Metadatos y estado (`ARCHIVED` es definitivo) |
| `POST /agents/:id/pause` | `ACTIVE` a `PAUSED` |
| `POST /agents/:id/{evaluate,promote,rollback}` | `501`, pendiente de MVP-2 |
| `POST /tasks` | Crea la `TaskDefinition` y su versión 1 |
| `GET /tasks`, `GET /tasks/:id` | Lista o detalle con versiones |
| `PATCH /tasks/:id` | Cada cambio crea una `TaskDefinitionVersion` nueva |
| `POST /tasks/:id/run` | Lanza un `TaskRun` idempotente: `202` nuevo, `200` duplicado |
| `POST /tasks/:id/pause`, `/resume`, `/archive` | Ciclo de vida. No hay `DELETE`. Registran o retiran el schedule |
| `GET /tasks/:id/schedule` | Schedule deseado frente al registrado en BullMQ y próximos disparos |
| `GET /scheduler/status` | Job schedulers, jobs `ONCE` y triggers `EVENT` registrados del tenant, y contadores de la cola |
| `GET /events` | Eventos de dominio del tenant (filtros `type`, `since`, `correlation_id`, `limit`, `order`) |
| `POST /events/external` | Ingesta de un evento externo (n8n, Twenty) con token Bearer: `202` nuevo, `200` duplicado. Consulta [Eventos externos](#eventos-externos) |
| `POST /event-subscriptions` | Crea un webhook saliente (`201`; devuelve el secreto una vez si lo genera el runtime) |
| `GET /event-subscriptions`, `GET /event-subscriptions/:id` | Lista o detalle con el estado de entrega. Nunca devuelve el secreto |
| `PATCH /event-subscriptions/:id` | Nombre, URL, tipos, secreto (`rotate_secret`) o `enabled`. No hay `DELETE` |
| `GET /tasks/:id/runs` | Historial de ejecuciones de la tarea |
| `GET /task-runs/:id` | `TaskRun` con su ejecución, trace y pasos |
| `POST /executions` | Ejecuta un agente sin tarea (idempotente con `idempotency_key`) |
| `GET /executions`, `GET /executions/:id` | Lista o detalle con trace y pasos |
| `POST /executions/:id/cancel` | `QUEUED` o `RUNNING` a `CANCELLED` |
| `POST /executions/:id/{pause,resume}` | `501`, requiere harness con checkpoints |
| `POST /webhooks/twenty` | Webhook de Twenty firmado. Convierte cambios de `commercialHypothesis` en evaluaciones HUMAN y, si cambia `emailStatus` a `READY` o `SENT`, ejecuta [email-ops](#email-ops-guardarraíles-del-envío-desde-twenty) (respuesta con `email`; `502` si email-ops falla). Una señal de feria de `commercialSignal` que pasa a `QUALIFIED` emite `signal.qualified` ([prospección al calificar](#señal-calificada--prospección-dirigida-prospect-on-qualified); respuesta con `signal`, `202` si se emitió) |
| `POST /evaluations/human` | Registra un veredicto manual: `201` nuevo, `200` duplicado |
| `GET /evaluations` | Lista evaluaciones. Filtros: `subject_id`, `subject_type`, `feedback`, `agent_execution_id`, `since`, `limit` |
| `GET /metrics/summary` | Runs por estado, tarea y outcome; coste, tokens, latencia, embudo comercial, feedback y bloque `email` (envíos y warm-up). Filtros `since`, `until` |
| `GET /metrics/agents` | Por agente y versión: runs, coste medio, outcome y tasa de aceptación humana. Filtros `since`, `until` |
| `GET /metrics/evaluations` | Veredictos por día y por sujeto. Filtros `since`, `until`, `tz`, `subject_limit` |
| `GET /metrics/setter` | Métricas de negocio del setter (tanda 24) para `from`/`to` (días locales, `to` exclusivo; por defecto los últimos 7 días). Consulta [Métricas de setter](#métricas-de-setter-tanda-24) |
| `GET /metrics/runs` | Últimos `TaskRun` (`limit`, 10 por defecto) con coste, duración y enlace al trace |
| `GET /dashboard` | Mini dashboard HTML. Solo para peticiones locales |
| `GET /skills`, `GET /skills/:id` | Lista de skills o detalle con versiones. `:id` admite el uuid o el nombre |
| `POST /skills` | Crea la skill y su versión 1 en `DRAFT` |
| `POST /skills/:id/versions` | Versión nueva en `DRAFT`, desde texto o copiando la activa (`copy_from`) |
| `POST /skills/:id/versions/:v/activate` | La versión pasa a `ACTIVE` y la anterior a `DEPRECATED`, en una transacción. Pasa por el [Release Gate](#experiments-y-release-gate): exige un experimento `PASS`/`PASS_FORM` o `{ force: true, reason }` (`409 release_gate_blocked` si no) |
| `POST /skills/:id/versions/:v/deprecate` | `DRAFT` a `DEPRECATED`; sobre la `ACTIVE`, vuelve a la versión activa anterior. No hay `DELETE` |
| `GET /datasets`, `GET /datasets/:id` | Datasets de evaluación con conteos por split. Consulta [Datasets de evaluación](#datasets-de-evaluación) |
| `POST /datasets`, `POST /datasets/:id/build` | Cosecha y crea la v1, o la versión siguiente. Nunca modifica una versión |
| `GET /datasets/:id/cases`, `GET /datasets/:id/fixtures` | Casos de un split sin los vetados por P5; `fixtures` en el formato de `skill:compare` |
| `POST /datasets/:id/mark-used` | Registra qué experimento usó qué casos y en qué papel (`design`, `validation`, `test`) |
| `POST /datasets/:id/activate`, `/archive` | Ciclo de vida de una versión. No hay `DELETE` |
| `GET /experiments`, `GET /experiments/:id` | Experimentos (solo lectura; `:id` admite el uuid o `EXP-003`). Filtros `subject_type`, `subject_name`, `candidate_version`, `status`. Consulta [Experiments y Release Gate](#experiments-y-release-gate) |
| `POST /experiments/:id/revalidate` | Revalida un `PASS_FORM` con las etiquetas humanas que llegaron después, sobre las salidas guardadas (sin LLM, coste 0). `201` fila nueva, `200` si ya existía con esas etiquetas. Consulta [Revalidación de los PASS_FORM](#revalidación-de-los-pass_form) |
| `GET /experiments/:id/revalidations`, `GET /experiments/pending-revalidation` | Revalidaciones de un experimento; `PASS_FORM` cuya versión sigue `ACTIVE` o en canario, con las etiquetas utilizables y frescas |
| `POST /optimizer/skills/:name/run` | Lanza un run del [Skill Optimizer](#skill-optimizer) sobre la versión `ACTIVE` (`202`, lo procesa el worker). `409` si la skill ya tiene un run abierto, `422` si no hay runner para la skill |
| `GET /optimizer/runs`, `GET /optimizer/runs/:id` | Runs del optimizador (filtros `skill`, `status`, `limit`); el detalle incluye los fallos cosechados |
| `POST /optimizer/runs/:id/close` | Cierre humano: `PROMOTED` (solo si la candidata ya es la `ACTIVE`) o `DISCARDED`. No hay `DELETE` |
| `GET /optimizer/schedule` | Estado del optimizador [programado](#programado), solo lectura: activado, CRON, zona horaria, skills, último y próximo disparo |
| `POST /contacts/backfill` | Encola el ContactFinder para las hipótesis `VALIDATED` sin **Email to**. Consulta [ContactFinder](#contactfinder-destinatario-de-los-borradores) |
| `POST /opportunities/promote` | Promociona **a mano** una hipótesis a Oportunidad nativa de Twenty `{ hypothesis_id, by? }`: `201` nueva (emite `opportunity.created`), `200` si la empresa ya tenía una abierta. Auditada como `opportunity.promote`. Consulta [Personas y Oportunidades nativas](#personas-y-oportunidades-nativas-de-twenty) |

### Idempotencia

`POST /tasks/:id/run` calcula `taskrun:{task_id}:{scheduled_at}` (LLD sección 21), con `scheduled_at` normalizado a UTC con precisión de segundo. Si omites `scheduled_at`, se usa el instante actual.

- El índice único `(tenant_id, idempotency_key)` de `task_runs` impide un segundo `TaskRun`.
- El job de BullMQ usa un id derivado de la misma clave, así que un re-encolado no duplica el job.
- Si Redis no responde, el `TaskRun` queda `QUEUED` y la API devuelve `503`. Repite la misma petición para re-encolarlo.

### Estados de TaskRun y AgentExecution

```
QUEUED  -> RUNNING | CANCELLED
RUNNING -> COMPLETED | FAILED | TIMED_OUT | CANCELLED | QUEUED (reintento)
COMPLETED, FAILED, TIMED_OUT, CANCELLED: terminales e inmutables
```

Cada intento crea una `AgentExecution` nueva. `task_runs.execution_id` apunta al último intento.

## Scheduler

`TaskDefinition.schedule` admite estos tipos con disparo temporal:

| Tipo | Campos | Ejemplo |
|---|---|---|
| `ONCE` | `run_at` (o `at`), ISO 8601 | `{"type":"ONCE","run_at":"2026-10-07T08:00:00+02:00"}` |
| `CRON` | `expression` (o `cron`), 5 o 6 campos; `timezone` opcional | `{"type":"CRON","expression":"0 8 * * 1-5"}` |
| `INTERVAL` | `every_seconds` (o `interval_seconds`) | `{"type":"INTERVAL","every_seconds":900}` |

`EVENT` se registra como trigger de eventos (consulta [Tareas disparadas por evento](#tareas-disparadas-por-evento)). `MANUAL`, `DEPENDENCY` y `CONDITION` no registran nada en el scheduler. La zona horaria de `CRON` es `schedule.timezone`, si existe, o `task.timezone` (por defecto `Europe/Madrid`). `POST /tasks` y `PATCH /tasks/:id` devuelven `400 invalid_schedule` si el schedule no es válido.

### Funcionamiento

- El registro vive en la cola `{QUEUE_NAME}-schedule`. `CRON` e `INTERVAL` usan un Job Scheduler de BullMQ por tarea (`task__{task_id}`). `ONCE` usa un job diferido (`once__{task_id}__{run_at_ms}`).
- Una tarea tiene schedule registrado solo si está `ACTIVE`, `enabled` y su schedule es temporal y válido.
- La API sincroniza tras `POST /tasks`, `PATCH /tasks/:id` (versión nueva), `pause`, `resume` y `archive`. Si Redis no responde, la petición no falla: la sincronización periódica lo corrige.
- El proceso con rol `scheduler` (o `all`) consume los disparos y ejecuta `syncAll` al arrancar y cada `SCHEDULER_SYNC_INTERVAL_MS`. `syncAll` registra lo que falte, actualiza lo que haya cambiado y retira los schedules de tareas que ya no cumplen. Solo toca BullMQ si el estado deseado difiere del registrado.
- Cada disparo pasa por `requestTaskRun`, el mismo camino que `POST /tasks/:id/run`, con `scheduled_at` igual al instante planificado del slot (no al de entrega). Un disparo repetido por un reinicio o un job stalled genera la misma clave `taskrun:{task_id}:{scheduled_at}` y no duplica el `TaskRun`.
- Si la tarea ya no está activa cuando llega el disparo, se descarta y se retira el schedule. Si el agente no está `ACTIVE`, el slot se omite con un aviso en el log.

### Tenants del scheduler (`SCHEDULER_TENANTS`)

El scheduler solo registra y dispara tareas de los tenants de `SCHEDULER_TENANTS`. Por defecto es `DEFAULT_TENANT_ID` (`publiexpe`). Se añadió tras el incidente del 2026-10-12: el scheduler multi-tenant ejecutó en un catch-up las tareas que los tests de integración habían dejado `ACTIVE` en tenants `it-*`, `e2e-*`, `ev-*` y `ar-*`, con las credenciales reales de Gemini y Twenty.

- `syncAll` solo lee de PostgreSQL las tareas de los tenants permitidos (filtro SQL). Los registros de BullMQ y los triggers `EVENT` de otros tenants se retiran como los de una tarea borrada.
- `syncTask` (los hooks de la API) trata una tarea de otro tenant como si no quisiera schedule: no la registra y retira lo que tuviera. `GET /tasks/:id/schedule` lo indica con `tenant_allowed: false`.
- Un disparo de otro tenant que aún estuviera en la cola no crea `TaskRun` (`skipped_tenant`), y el consumidor de eventos tampoco dispara triggers `EVENT` de otros tenants.
- Lo ignorado se registra en **un solo `WARN` agregado por pasada** de `syncAll` (tareas `ACTIVE` y disparos por tenant), nunca una línea por tarea.
- `SCHEDULER_TENANTS=a,b` programa varios tenants. `SCHEDULER_TENANTS=*` restaura el comportamiento multi-tenant y el proceso lo avisa al arrancar. Úsalo **solo en entornos de test**.
- Las rutas de la API no cambian: `POST /tasks/:id/run` de una tarea de cualquier tenant sigue funcionando, porque es una acción humana y auditada.

Para archivar lo que dejaron los tests en tenants de prueba, usa `pnpm cleanup:archive-test-tenants`. Consulta [Limpieza de tenants de test](#limpieza-de-tenants-de-test-pnpm-cleanuparchive-test-tenants).

### Catch-up tras una parada

BullMQ guarda un solo job pendiente por tarea CRON/INTERVAL. Tras una parada, al volver llega un único disparo tardío por tarea con el slot perdido **más antiguo**, y BullMQ calcula el siguiente a partir de ahora. Hasta la tanda 16, ese slot se ejecutaba siempre, fuera cual fuera su antigüedad.

Ahora, un disparo con más de 5 minutos de retraso pasa por la política de catch-up:

1. Calcula los slots naturales vencidos entre el del disparo y ahora.
1. Descarta los más antiguos que `CATCHUP_MAX_AGE_MS` (48 h por defecto).
1. Ejecuta como mucho los `CATCHUP_MAX_SLOTS` más recientes (1 por defecto), del más antiguo al más nuevo y cada uno con su `scheduled_at` y su clave de idempotencia. Lo registra con un `INFO` (`schedule catch-up after a stop`).
1. Si no queda ninguno, no ejecuta nada (`skipped_stale`, `INFO`) y manda el siguiente slot natural.

Ejemplo: una tarea diaria a las 09:00 con la máquina apagada del viernes al lunes a las 10:00 ejecuta solo el slot del lunes a las 09:00. Antes ejecutaba el del sábado. Los disparos `ONCE` no pasan por esta política.

### Limpieza de tenants de test (`pnpm cleanup:archive-test-tenants`)

`cleanup:archive-test-agents` busca agentes por **nombre** (`[TEST] …`, `… (live test)`) dentro de un tenant y protege `Prospector` y `EmailDrafter`, así que no cubre los tenants de test cuyos agentes tienen nombres normales. `cleanup:archive-test-tenants` busca por **tenant**:

- Prefijos `it-*`, `e2e-*`, `ev-*`, `ar-*` (y el tenant exacto `it`).
- `mt-`, `ms-` y `n8n-` seguidos de 8 caracteres hexadecimales.
- Sufijos `*-run`, `*-empty`, `*-seed`, `*-trig` y `*-skip`.

En cada tenant que coincide, pasa a `ARCHIVED` las tareas `ACTIVE`/`PAUSED` (la misma transición que `POST /tasks/:id/archive`) y los agentes que no lo estén. No borra nada. Nunca toca `publiexpe`, `DEFAULT_TENANT_ID`, los tenants de `SCHEDULER_TENANTS` ni los de `--protect=a,b`, aunque coincidan con el patrón. Es idempotente.

```sh
pnpm cleanup:archive-test-tenants --dry-run   # informe, sin escribir
pnpm cleanup:archive-test-tenants             # archiva
```

El scheduler en marcha retira los registros de BullMQ de las tareas archivadas en su siguiente `syncAll`.

### max_concurrency por tarea

El worker aplica `max_concurrency` antes de pasar un `TaskRun` de `QUEUED` a `RUNNING`:

1. Abre una transacción y toma `pg_advisory_xact_lock` con una clave derivada del `task_id`. Así dos workers no ven el mismo hueco libre.
1. Cuenta los `TaskRun` `RUNNING` de la tarea. Si hay `max_concurrency` o más, el run sigue `QUEUED` y el job pasa a `delayed` durante `CONCURRENCY_DEFER_MS` (con un pequeño jitter) mediante `moveToDelayed` + `DelayedError`. No consume intentos.
1. Si hay hueco, hace la transición guardada a `RUNNING` dentro de la misma transacción.

Se eligió un advisory lock en vez de `SELECT ... FOR UPDATE` sobre `task_definitions` para no bloquear los `PATCH` de la tarea, y en vez de grupos de BullMQ porque son de la versión Pro.

### Locks por entidad

`EntityLocks` (`src/worker/entity-locks.ts`) gestiona arrendamientos sobre la tabla `entity_locks` (`tenant_id`, `entity_type`, `entity_id`, `locked_by_execution`, `expires_at`):

- `acquire({ tenantId, entityType, entityId, executionId, ttlMs })` es un único `INSERT ... ON CONFLICT DO UPDATE ... WHERE` atómico. Devuelve el lock si estaba libre, caducado o ya era de la misma ejecución (reentrante, renueva el TTL). Devuelve `null` si lo tiene otra ejecución. No espera.
- `release(...)`, `releaseAll(executionId)`, `holder(...)` y `withLock(..., fn)`.
- Usa el reloj de PostgreSQL (`now()`). Liberar pone `expires_at = now()`; no hay `DELETE` físico.
- El worker llama a `releaseAll` al terminar cada intento. Si el worker cae, el lock caduca por TTL.

Aún no hay tools que lo usen. El processor expone la instancia en `RunProcessor.locks`.

### Recuperación de huérfanos

El rol `worker` (o `all`) ejecuta `OrphanReconciler` al arrancar y cada `RECONCILE_INTERVAL_MS`. Para cada `TaskRun` `QUEUED` o `RUNNING` sin cambios durante `RECONCILE_GRACE_MS`, consulta el estado de su job en BullMQ:

| Estado del run | Job de BullMQ | Acción |
|---|---|---|
| Cualquiera | `waiting`, `delayed`, `active`, `prioritized` | Nada: BullMQ sigue siendo dueño del job |
| `QUEUED` | No existe, `completed` o `failed` | Re-encola con la misma idempotency key |
| `RUNNING` | No existe, `completed` o `failed` | `RUNNING -> QUEUED` y re-encola, o `RUNNING -> FAILED` si `attempts >= max_attempts` |

La ejecución (`AgentExecution`) del intento muerto pasa a `FAILED` con `error.name = "OrphanedRun"`. Todas las transiciones son `UPDATE` guardados por estado en SQL, así que el reconciliador nunca pisa a un worker que haya terminado entre medias.

El reconciliador solo ve su propia cola: un run procesado en proceso por un test o un script sobre la misma base de datos, o un job que BullMQ marcó `failed` tras un *stall* mientras su worker seguía trabajando, le parece "sin job". Para que no sentencie un intento vivo:

- Mientras dura un intento, el worker refresca `task_runs.updated_at` cada `RUN_HEARTBEAT_MS` (latido guardado por `status = 'RUNNING'` y por el número de intento). Un run vivo nunca supera `RECONCILE_GRACE_MS` sin cambios.
- El `UPDATE` del reconciliador vuelve a comprobar lo que decidió: mismo intento (`attempts`) y `updated_at` todavía anterior al corte. Si entre su lectura y su escritura llega un latido, un reintento o el final del run, la escritura no hace nada.

Antes de este latido, los scouts largos (más de dos minutos) lanzados por los tests en vivo acababan `FAILED` con `orphaned RUNNING run (job missing)` aunque su traza terminaba en `SUCCESS`.

Los jobs `active` de un worker caído los gestiona el chequeo de stalled de BullMQ (`STALLED_INTERVAL_MS`, `MAX_STALLED_COUNT`): los devuelve a `wait`. Cuando el processor recibe un job cuyo run sigue `RUNNING`, solo lo recupera si su latido es más antiguo que `RECONCILE_GRACE_MS` (con la misma guarda `staleBefore` y de intento); con un latido reciente aplaza la entrega, porque el primer worker sigue vivo. Consulta [Stall-guard de BullMQ](#stall-guard-de-bullmq). Si BullMQ lo marca `failed` por superar `MAX_STALLED_COUNT`, lo recoge el reconciliador.

### Espera a Twenty al arrancar

Al encender el host, Docker arranca todos los contenedores a la vez y el catch-up del scheduler puede encolar el slot pendiente mientras `pxos-twenty` aún está en `health: starting`. Para que ese run no gaste sus tools en `TWENTY_NETWORK_ERROR`, el worker aplica una espera antes de pasar un `TaskRun` de `QUEUED` a `RUNNING`:

1. Si la `tool_policy` de la versión del agente permite alguna tool de Twenty (las que declaran permisos `twenty:*`), el worker llama a `TwentyClient.health()`: un `GET /healthz` sin API key, con timeout de 3 s y sin reintentos. El resultado se cachea 5 s y se comparte entre jobs concurrentes del mismo proceso.
1. Si Twenty no responde, el run sigue `QUEUED` y el job pasa a `delayed` con `moveToDelayed` + `DelayedError`, igual que con `max_concurrency`. No consume intentos. Las esperas crecen: 5 s, 15 s, 30 s y luego 60 s. Cada aplazamiento queda en el log (`Twenty not healthy; deferring task run`) y la ventana de espera viaja en los datos del job (`twentyWait`), así que sobrevive a un reinicio del worker.
1. Si pasa `TWENTY_WAIT_MAX_MS` (10 min por defecto) y Twenty sigue sin responder, el run arranca igualmente con un aviso en el log. Las tools fallan y el agente reporta `PARTIAL`, que es el resultado honesto.

Los agentes sin tools de Twenty y las instalaciones sin `TWENTY_API_KEY` no esperan. Las ejecuciones directas (`POST /executions`) tampoco pasan por esta espera.

## Eventos

El runtime publica eventos de dominio (LLD v0.1 sección 21, LLD v0.2 sección 7) y permite disparar tareas con ellos. El código vive en `src/events/` (sobre, bus, payloads, matching y ruta) y en `src/scheduler/event-triggers.ts` (registro y consumidor de triggers `EVENT`).

### Sobre `event.envelope.v1`

Todos los eventos viajan con este sobre. Los campos del sobre y de `data` usan `camelCase` (convención del LLD v0.2 para payloads).

```json
{
  "id": "2f6c1e9a-8b34-4d0f-b5a1-93d7c0e2a611",
  "type": "task.completed",
  "schemaVersion": "task.completed.v1",
  "tenantId": "publiexpe",
  "occurredAt": "2026-10-07T08:00:20.512Z",
  "producer": "agent-runtime",
  "correlationId": "5d2f9c1e-3b6a-4e8f-a1c7-2f9e0b4d6a33",
  "idempotencyKey": "evt:task.completed:5d2f9c1e-3b6a-4e8f-a1c7-2f9e0b4d6a33",
  "data": { "taskRunId": "5d2f9c1e-...", "taskDefinitionId": "a41c7e20-...", "status": "COMPLETED", "costEur": 0.0431, "chainDepth": 0 }
}
```

- `producer`: `agent-runtime`, `scheduler`, `twenty-app` o `n8n`. Se guarda también como `source` (`runtime`, `twenty`, `n8n`).
- `correlationId`: el `TaskRun` raíz, o la ejecución si es directa (`POST /executions`).
- `schemaVersion`: `{type}.v1`. Los payloads son compactos; nunca incluyen el trace ni la salida completa del agente.

### Catálogo emitido

| Evento | Dónde se emite | `data` |
|---|---|---|
| `task.scheduled` | `requestTaskRun`, solo si crea el `TaskRun` (API, ticks del scheduler y triggers `EVENT`) | `taskRunId`, `taskDefinitionId`, `scheduledAt`, `trigger` (`MANUAL`, `SCHEDULE`, `EVENT`), `chainDepth` |
| `task.started` | Processor, tras `QUEUED -> RUNNING` y crear la ejecución del intento | `taskRunId`, `taskDefinitionId`, `executionId`, `attempt`, `startedAt`, `chainDepth` |
| `task.completed` | Processor, al cerrar el run en `COMPLETED` | `taskRunId`, `taskDefinitionId`, `executionId`, `status`, `costEur`, `latencyMs`, `attempts`, `finishedAt`, `outcome` y `funnel` si la salida los trae, `chainDepth` |
| `task.failed` | Processor, al cerrar el run en `FAILED` o `TIMED_OUT` (no en un reintento) | Igual, con `error` (`name`, `code`, `message`) en lugar de coste |
| `agent.execution.started` | Processor, al arrancar cada intento o ejecución directa | `executionId`, `taskRunId`, `taskDefinitionId`, `agentId`, `agentVersionId`, `agentVersion`, `stage`, `chainDepth` |
| `agent.execution.completed` / `.failed` | Processor, al persistir el resultado (si no se canceló antes) | Lo anterior más `status`, `costEur`, `inputTokens`, `outputTokens`, `latencyMs` y `outcome` o `error` |
| `evaluation.recorded` | Servicio de evaluaciones, tras guardar un veredicto humano (webhook de Twenty o `POST /evaluations/human`) | `evaluationId`, `evaluatorId`, `subjectType`, `subjectId`, `feedback`, `score`, `toStatus`, `source`, `agentExecutionId`, `taskRunId`, `companyId` (o `null` si no se pudo resolver), `occurredAt` |
| `email.blocked_suppressed` | Email-ops, al bloquear un `READY` | `hypothesisId`, `companyId`, `reason` (`suppressed`, `missing_recipient`, `invalid_recipient`, `suppression_list_unavailable`), `matchedBy`, `matchedDomains` (`@dominio`), `toDomains`, `reverted`, `revertResult`, `noteId`. Nunca la dirección |
| `email.sent` | Email-ops, al registrar un `SENT` | `hypothesisId`, `companyId`, `toDomain`, `recipients`, `sendId`, `sentAt`. Nunca la dirección |
| `email.sent_suppressed` | Email-ops, si lo enviado iba a una dirección suprimida (el chequeo de `READY` perdió la carrera) | `hypothesisId`, `companyId`, `matchedBy`, `toDomains`, `noteId` |
| `email.warmup_target_exceeded` | Email-ops, cuando los envíos del día superan el objetivo del warm-up (una vez por día local) | `date`, `timezone`, `phase`, `restDay`, `target`, `sendsToday`, `countedSource` |
| `catalog.unavailable` | Gate del catálogo, con `CATALOG_ENABLED=true` y `/health` fallando antes de una ejecución (como mucho una vez al día por tenant, `idempotencyKey` `evt:catalog.unavailable:{tenant}:{día}`) | `day`, `reason`, `code`, `message`, `provider`, `checkedAt`, `executionId` |
| `signal.qualified` | Webhook de Twenty, cuando una persona pasa una señal de feria (`commercialSignal` sin empresa, tipo `FAIR`, `CONGRESS` o `EVENT`, con URL) a `QUALIFIED`, o la crea ya calificada. Como mucho una vez por señal cada 24 h (`idempotencyKey` `evt:signal.qualified:{signal_id}:{evento_anterior\|first}`) | `signal_id`, `name` (sin el sufijo ` (feria)`), `event_url`, `event_date`, `signal_type`, `transition` (`updated_fields` o `status_only`), `twenty` (`webhook_id`, `workspace_id`, `event_date`), `chainDepth` 0 |
| `hypothesis.status_changed` | Webhook de Twenty, cuando una `commercialHypothesis` pasa a `EXPIRED` (o se reabre a `PROPOSED` desde otro estado). Nunca es una evaluación: solo recuerda el estado para el siguiente cambio (`idempotencyKey` `evt:hypothesis.status_changed:{id}:{estado}:{updatedAt}`). Namespace `hypothesis.` reservado | `hypothesis_id`, `to_status`, `verdict` (`false`), `actor_human`, `updated_at`, `twenty_webhook_id` |
| `opportunity.created` | Triaje del buzón (respuesta `INTERESADO`, `origin: "reply"`) o `POST /opportunities/promote` (`origin: "manual"`), solo cuando se **crea** una Oportunidad nativa en Twenty (reutilizar una abierta no emite nada). `idempotencyKey` `evt:opportunity.created:{opportunityId}`. Namespace `opportunity.` reservado | `opportunityId`, `name`, `stage`, `companyId`, `pointOfContactId`, `hypothesisId`, `taskId` (`null`), `origin`. Nunca una dirección |
| `opportunity.meeting_detected` | Tarea `meeting-sync` (tanda 22): una reunión del calendario casó con una Oportunidad abierta y se registró (nota 📅, etapa de reunión si venía de una anterior, tarea 🧾). Una vez por oportunidad y reunión: `idempotencyKey` `evt:opportunity.meeting_detected:{opportunityId}:{eventKey}` | `opportunityId`, `companyId`, `calendarEventId`, `startsAt`, `stageFrom`, `stageTo`, `noteId`, `taskId`, `via`. Nunca una dirección |
| `experiment.revalidation_failed` | Revalidación de un `PASS_FORM` con veredicto `REFUTED` cuya versión sigue `ACTIVE` o en canario (una vez por revalidación nueva) | `revalidationId`, `experimentId`, `experimentName`, `subjectType`, `subjectName`, `baselineVersion`, `candidateVersion`, `verdict`, `baselineAccuracy`, `candidateAccuracy`, `labels`, `versionState` (`ACTIVE` o `CANARY`), `taskId` (tanda 19; `noteId` sigue en el payload, siempre `null`) |


Cada evento del runtime lleva una `idempotencyKey` (`evt:{type}:{task_run_id}`, `evt:task.started:{task_run_id}:{attempt}`, `evt:{type}:{execution_id}`, `evt:evaluation.recorded:{evaluation_id}`): publicar dos veces el mismo hecho devuelve la fila existente.

`evaluation.recorded` no habla de un run: no lleva `taskDefinitionId` y su `chainDepth` es 0. Su `correlationId` es el `TaskRun` de origen de la hipótesis, o la evaluación si no se resolvió. `companyId` sale del registro del webhook o, en `POST /evaluations/human`, de la propuesta original del agente (entrada de `create_hypothesis` en el trace). Se emite también cuando la llamada se deduplica: la clave es la de la evaluación existente, así que no crea otro evento y vuelve a despachar uno que no llegó a la cola.

### Publicación

`EventBus.publish(event)` hace dos pasos (outbox mínimo):

1. `INSERT` en la tabla `events`.
1. Añade un job a la cola `{QUEUE_NAME}-events` con `jobId` igual al id del evento y marca `dispatched_at`.

La publicación es *best-effort*: si Redis falla, la fila queda con `dispatched_at = null` y el re-publicador (rol `scheduler` o `all`, cada `EVENT_REPUBLISH_INTERVAL_MS`) la encola cuando han pasado `EVENT_REPUBLISH_GRACE_MS`. Los puntos de emisión usan `emit()`, que nunca lanza: un fallo del bus no rompe un run. Los consumidores deben tolerar duplicados.

Tabla `events` (migración `0002_events`): `id`, `tenant_id`, `type`, `schema_version`, `occurred_at`, `payload` (el `data` del sobre), `source`, `producer`, `correlation_id`, `idempotency_key` (única por tenant), `dispatched_at`, `dispatch_attempts`, `created_at`. Índices por `(tenant_id, type, occurred_at)`, `(tenant_id, occurred_at)`, `(tenant_id, correlation_id)` y parcial sobre las filas sin despachar. Un trigger rechaza `DELETE`: el log es *append-only*.

### Tareas disparadas por evento

```json
{ "type": "EVENT", "event_type": "task.completed", "filter": { "taskDefinitionId": "a41c7e20-...", "status": "COMPLETED" } }
```

- `event_type` (alias `event`) debe coincidir con el `type` del evento.
- `filter` es opcional. Cada clave es una ruta con puntos dentro de `data` (`funnel.out`, `results.0.status`; se acepta el prefijo `$.`) y el valor se compara por igualdad estricta (objetos y arrays, en profundidad), o con el operador `{"in": [v1, v2, ...]}` (máx. 50 valores) para aceptar varios.
- El registro sigue el mismo camino que `CRON`: la API sincroniza tras `POST /tasks`, `PATCH`, `pause`, `resume` y `archive`, y `syncAll` lo corrige periódicamente. Solo se registran tareas `ACTIVE`, `enabled` y con un `EVENT` válido, en el hash de Redis `pxos:{QUEUE_NAME}-events:triggers`. `GET /tasks/:id/schedule` devuelve `event_trigger` (deseado y registrado) y `GET /scheduler/status` lista los triggers con `kind = "event"`.
- El consumidor (rol `scheduler` o `all`) recibe cada evento, busca los triggers del mismo tenant y tipo, vuelve a leer la tarea en PostgreSQL (un registro obsoleto se retira), aplica el filtro y la guardia anti-bucle y llama a `requestTaskRun` con la clave `taskrun:{task_id}:event:{event_id}`. El mismo evento entregado dos veces devuelve el `TaskRun` existente.
- El `input` del run es `default_input` más el sobre completo bajo la clave `event` (`input.event.data` es el payload).
- Opcional, `input_from_event`: `{"clave_del_input": "ruta.en.data"}` copia valores del evento a claves de primer nivel del `input` (máx. 20; `event` está reservada; las rutas ausentes o `null` se omiten). Ejemplo: `{"event_url": "event_url", "event_name": "name"}`.
- Opcional, `audit`: `{"action": "dominio.accion", "subject_type": "snake_case", "subject_path": "ruta.en.data"}` escribe una fila en `audit_log` (actor `system`, método `EVENT`, ruta `event:{tipo}`, `payload` con el sujeto, `run_id`, `event_id` y `task_id`) por cada run que el trigger **crea**. Una entrega duplicada no crea run ni fila. Si la escritura falla, queda en el log y el run sigue.
- `POST /tasks` y `PATCH /tasks/:id` devuelven `400 invalid_schedule` si falta `event_type`, tiene un formato inválido, el filtro no es un objeto o `input_from_event` / `audit` están mal formados.

### Guardia anti-bucle

- Un evento sobre un run de la tarea T (`data.taskDefinitionId = T`) nunca vuelve a disparar T. Aplica a `task.*` y a `agent.execution.*`.
- Profundidad de cadena: un run que no viene de un evento tiene profundidad 0. Un run disparado por un evento tiene `event.data.chainDepth + 1`, y todos los eventos sobre ese run llevan esa profundidad en `chainDepth`. Un evento con `chainDepth >= EVENT_CHAIN_MAX_DEPTH` (por defecto 5) no dispara nada y deja un aviso en el log. Los eventos externos sin `chainDepth` cuentan como 0.

### Consulta

`GET /events` devuelve los eventos del tenant (`x-tenant-id`) como sobres, más `source`, `dispatched_at` y `dispatch_attempts`.

| Parámetro | Uso |
|---|---|
| `type` | Tipo exacto (`task.completed`) o prefijo (`task.*`) |
| `since` | ISO 8601: `occurred_at >= since` |
| `correlation_id` | Eventos de un `TaskRun` o de una ejecución |
| `limit` | 1 a 500, por defecto 50 |
| `order` | `desc` (por defecto) o `asc`, útil para sondear con `since` |

```sh
curl -s "http://127.0.0.1:4020/events?type=task.*&limit=10" -H 'x-tenant-id: publiexpe'
```

## Eventos externos

El event bus habla con el exterior en las dos direcciones, con n8n como primer consumidor y productor (LLD v0.1 sección 20: n8n integra, nunca contiene la inteligencia). El contrato completo, el ejemplo de firma y el workflow de n8n importable están en [docs/n8n-integracion.md](../../docs/n8n-integracion.md) y [integrations/n8n/ejemplo-eventos.json](../../integrations/n8n/ejemplo-eventos.json). El código vive en `src/events/external.ts`, `external-routes.ts`, `subscriptions.ts`, `webhook-target.ts` y `webhook-delivery.ts`.

### Entrada: `POST /events/external`

```sh
curl -sS -X POST http://127.0.0.1:4020/events/external \
  -H "Authorization: Bearer $EXTERNAL_EVENTS_TOKEN" -H 'Content-Type: application/json' \
  -d '{"type":"ext.lead.created","data":{"channel":"web"},"idempotency_key":"form-98765"}'
```

- Autenticación: `Authorization: Bearer <EXTERNAL_EVENTS_TOKEN>`. Sin token configurado, `503`; sin cabecera o con otro token, `401` (antes de analizar el cuerpo).
- Cuerpo estricto: `type` y `data` obligatorios; `producer` (`n8n` por defecto, o `twenty`), `occurred_at`, `correlation_id` e `idempotency_key` opcionales. Una clave desconocida da `400`.
- `type` debe empezar por un prefijo de `EXTERNAL_EVENT_TYPE_PREFIXES` (`ext.` por defecto) y seguir el formato del bus (minúsculas, puntos y guiones bajos, sin dígitos). `data` admite 64 KB como máximo.
- El runtime completa el sobre, fuerza `data.chainDepth = 0` y lo publica con el `EventBus` normal: `source` es `n8n` o `twenty` según `producer`, la idempotencia funciona (la clave se guarda como `ext:{producer}:{clave}`) y los triggers `EVENT` lo evalúan como a cualquier evento.
- El contenido es **dato no confiable**: se guarda y se compara, nunca se interpreta como instrucciones.

### Salida: `event_subscriptions`

Cada fila es un webhook: los eventos del tenant cuyo tipo case con `event_types` (exacto, `task.completed`, o prefijo, `task.*`) se envían por `POST` a `target_url`, con el sobre completo como cuerpo y estas cabeceras:

| Cabecera | Valor |
|---|---|
| `X-Pxos-Event-Timestamp` | Milisegundos desde epoch |
| `X-Pxos-Event-Signature` | `hex(HMAC-SHA256(secret, "{timestamp}:{cuerpo}"))`, el mismo esquema que Twenty |
| `X-Pxos-Event-Id`, `X-Pxos-Event-Type` | Id y tipo del evento (deduplica por el id: la entrega es al menos una vez) |
| `X-Pxos-Subscription-Id`, `X-Pxos-Delivery-Attempt` | Suscripción e intento (1 a 3) |

- El consumidor de eventos (rol `scheduler` o `all`) pasa cada evento al `WebhookDispatcher`, que encola una entrega por suscripción en `{QUEUE_NAME}-webhooks` (job id `{suscripción}_{evento}`). El `WebhookDeliveryWorker` hace el `POST`.
- Reintentos: 3 intentos con backoff exponencial (`WEBHOOK_DELIVERY_BACKOFF_MS`). Se reintentan red, timeout, `5xx`, `408` y `429`; cualquier otro código (también `3xx`: no se siguen redirecciones) falla a la primera.
- Registro por suscripción: `last_delivery_at` (último `2xx`), `last_error` y `last_error_at` (último intento fallido) y `consecutive_failures` (entregas abandonadas desde el último éxito).
- Guarda SSRF: solo `http(s)`, sin credenciales, y todas las IP del host públicas (mismas reglas que `fetch_url`). Se comprueba al crear o cambiar la URL (`400 invalid_target_url`) y antes de cada entrega, con la conexión fijada a la IP comprobada. Para un destino privado, nómbralo en `EXTERNAL_WEBHOOK_ALLOW_PRIVATE` (`host` o `host:puerto`, coincidencia exacta, sin subdominios). En desarrollo, con el runtime en Docker y n8n en el host: `EXTERNAL_WEBHOOK_ALLOW_PRIVATE=host.docker.internal:5678` y `target_url = http://host.docker.internal:5678/webhook/pxos-eventos`. Con el runtime en el host (`pnpm dev`): `localhost:5678`. Defínela en los procesos `api` (valida la URL) y `scheduler` (entrega).
- Sin `DELETE` (ni ruta ni en BD: un trigger lo rechaza). Apaga una suscripción con `PATCH {"enabled": false}`.

```sh
curl -sS -X POST http://127.0.0.1:4020/event-subscriptions -H 'Content-Type: application/json' \
  -d '{"name":"n8n runs fallidos","target_url":"http://host.docker.internal:5678/webhook/pxos-eventos","event_types":["task.completed"]}'
```

Tabla `event_subscriptions` (migración `0006_event_subscriptions`): `id`, `tenant_id`, `name` (único por tenant), `target_url`, `secret` (en claro: el runtime firma con él; la API solo devuelve `secret_hint`), `event_types` (`text[]`, no vacío), `enabled`, `last_delivery_at`, `last_error`, `last_error_at`, `consecutive_failures`, `created_at`, `updated_at`.

Precaución: los eventos externos entran con `chainDepth = 0`, así que la guardia anti-bucle no corta una cadena que pase por n8n (`task.completed` → n8n → `ext.*` → la misma tarea). No reinyectes desde n8n eventos que vuelvan a disparar la tarea de origen.

Tests: `test/unit/external-events.test.ts` (sin servicios) y `test/integration/external-events.test.ts` (PostgreSQL, Redis y un receptor HTTP local en `127.0.0.1`).

## Ejemplo end-to-end con curl

Necesitas `jq` y el runtime arrancado (`pnpm dev`).

```sh
B=http://127.0.0.1:4020
H='x-tenant-id: publiexpe'
J='Content-Type: application/json'

# 1. Crea un agente (versión 1 ACTIVE, proveedor stub)
AGENT_ID=$(curl -s -X POST $B/agents -H "$H" -H "$J" \
  -d '{"name":"Prospector","role":"prospecting","version":{"model_provider":"stub","system_prompt":"Eres el prospector de PubliEXPE"}}' \
  | jq -r .agent.id)

# 2. Crea una tarea para ese agente
TASK_ID=$(curl -s -X POST $B/tasks -H "$H" -H "$J" \
  -d "{\"name\":\"Prospeccion diaria\",\"agent_id\":\"$AGENT_ID\",\"schedule\":{\"type\":\"CRON\",\"expression\":\"0 8 * * *\"},\"default_input\":{\"query\":\"ferias 2027\"}}" \
  | jq -r .task.id)

# 3. Lanza la ejecución del slot de las 08:00 (202). Repetirla devuelve 200 y el mismo TaskRun.
RUN_ID=$(curl -s -X POST $B/tasks/$TASK_ID/run -H "$H" -H "$J" \
  -d '{"scheduled_at":"2026-10-07T08:00:00Z"}' | jq -r .task_run.id)
curl -s -o /dev/null -w '%{http_code}\n' -X POST $B/tasks/$TASK_ID/run -H "$H" -H "$J" \
  -d '{"scheduled_at":"2026-10-07T08:00:00Z"}'

# 4. Consulta el TaskRun y su trace
curl -s $B/task-runs/$RUN_ID -H "$H" | jq '{status: .task_run.status, cost: .task_run.cost,
  execution: .execution.status, steps: [.trace.steps[] | {sequence, type, tool}]}'
```

Salida esperada del paso 4:

```json
{
  "status": "COMPLETED",
  "cost": 0,
  "execution": "COMPLETED",
  "steps": [
    { "sequence": 1, "type": "THINK", "tool": null },
    { "sequence": 2, "type": "TOOL", "tool": "stub.lookup" },
    { "sequence": 3, "type": "FINAL", "tool": null }
  ]
}
```

Nota: `POST /agents` devuelve `409` si el nombre ya existe en el tenant. Para repetir el ejemplo, cambia el nombre o el valor de `x-tenant-id`.

## Skills

Las skills son objetos versionados en la BD (LLD v0.1 §6.3, MVP-1, sin optimizador). Hasta el MVP-0 eran constantes de TypeScript. Ahora la fuente de verdad es la BD y las constantes quedan como fallback.

| Skill | Agente | Texto de la v1 |
|---|---|---|
| `prospector-event-exhibitors` | Prospector (evaluación de cada expositor) | `PROSPECTOR_SYSTEM_PROMPT` |
| `event-source-discovery` | Prospector, modo scout (búsqueda de ferias) | `SCOUT_SEARCH_SYSTEM_PROMPT` |
| `exhibitor-list-extraction` | Prospector, modo scout (extracción de expositores) | `SCOUT_EXTRACT_SYSTEM_PROMPT` |
| `email-first-contact-draft` | EmailDrafter | `EMAIL_DRAFTER_SYSTEM_PROMPT` |
| `email-reply-draft` | InboxAgent (borrador de la contestación, tanda 22; v2 DRAFT de la tanda 23 con ventana del cliente y cualificación: `REPLY_DRAFT_V2_SYSTEM_PROMPT`) | `REPLY_DRAFT_SYSTEM_PROMPT` |
| `email-followup-draft` | FollowUpAgent (borrador del seguimiento o de «retomar conversación», tanda 23) | `FOLLOWUP_DRAFT_SYSTEM_PROMPT` |
| `meeting-brief` | MeetingSyncAgent (ficha previa de la reunión en la tarea 🧾 y sus actualizaciones, tanda 24) | `MEETING_BRIEF_SYSTEM_PROMPT` |

`exhibitor-list-extraction` formaba parte de `event-source-discovery` v4 en el código; en la BD es una skill propia para poder versionarla por separado.

### Tablas

- `skills`: `id`, `tenant_id`, `name` (kebab-case, único por tenant), `description`, `domain`, `status` (`DRAFT` hasta que se activa una versión, `ACTIVE`, `DEPRECATED`), `active_version_id`, `created_at`, `updated_at`.
- `skill_versions`: `id`, `tenant_id`, `skill_id`, `version` (1, 2, 3… por skill), `status` (`DRAFT`, `ACTIVE`, `DEPRECATED`), `instructions`, `constraints`, `examples` (jsonb), `anti_patterns`, `metadata` (jsonb), `content_hash`, `activated_at`, `deprecated_at`, `created_at`, `created_by`.

Reglas que aplica la BD:

- No hay `DELETE` físico en ninguna de las dos tablas (trigger).
- El contenido de una versión es inmutable (trigger): solo cambian `status`, `activated_at` y `deprecated_at`. Para cambiar una skill, crea una versión nueva.
- Como mucho una versión `ACTIVE` por skill (índice único parcial).

El texto que se inyecta es `instructions` tal cual, seguido de `constraints`, `anti_patterns` y `examples` como secciones (`## Restricciones`, `## Antipatrones (no lo hagas)`, `## Ejemplos`) si existen. `content_hash` es el sha256 de ese texto.

### Referencias desde `agent_versions.skill_refs`

| Ref | Resolución |
|---|---|
| `{"name": "x"}` | Versión `ACTIVE` de la skill `x`, leída al arrancar cada ejecución |
| `{"name": "x", "version": 3}` | Exactamente la versión 3, sea cual sea su estado (sirve para probar un `DRAFT`) |
| `{"skill_id": "x", "version": 2}` | Ref del MVP-0 a una constante de código. No se busca en la BD: su `version` es la del código, no la de `skill_versions` |

Activar una versión no toca los agentes en marcha: las ejecuciones nuevas la recogen al resolver sus skills.

### Fallback

Si una ref no se resuelve (la skill no existe, la versión no existe, no hay versión `ACTIVE` o la BD falla), el agente usa el mismo prompt que en el MVP-0 (su `system_prompt` si no está vacío o la constante) y el runtime registra un aviso (`skill not found in the database; falling back to the code constant`). Una skill que falta no hace fallar ninguna ejecución.

> **Importante:** el código necesita la migración `0005_skills` (añade `traces.skill_versions`). Con `RUN_MIGRATIONS=true` se aplica al arrancar. Si aplicas las migraciones a mano en la BD compartida, aplica la `0005` antes de desplegar.

### Qué guarda la ejecución

`traces.skill_versions` guarda qué se inyectó exactamente (LLD P4). Cada elemento tiene `name`, `version`, `skill_version_id`, `content_hash`, `source` y `requested` (la ref de la versión del agente):

- `source: "db"`: versión de la BD (`skill_version_id` y `content_hash` del texto inyectado).
- `source: "code"`: fallback. Incluye `fallback_reason` y el texto exacto en `text`, porque las constantes no están versionadas en la BD. `version` es la versión de código de la constante.
- `source: "none"`: la ref no se resolvió y el agente no la usó.

`task_runs.skill_versions` guarda lo mismo sin `text`.

### Ciclo de vida por API

1. Crea una versión nueva a partir de la activa, cambiando lo que necesites:

   ```sh
   curl -s -X POST localhost:4020/skills/prospector-event-exhibitors/versions \
     -H 'content-type: application/json' \
     -d '{"copy_from": "active", "instructions": "…texto nuevo…", "change_reason": "Prioriza lanzamientos", "created_by": "jesus"}'
   ```

   La versión se crea en `DRAFT`. La respuesta incluye `warnings` si `instructions` no contiene la regla de contenido web no confiable (`UNTRUSTED_SYSTEM_RULE`).

1. Pásala por un experimento (`pnpm experiment:run`, consulta [Experiments y Release Gate](#experiments-y-release-gate)) y, si el gate da `PASS` o `PASS_FORM` y la persona responsable lo decide, actívala. La versión anterior pasa a `DEPRECATED` en la misma transacción:

   ```sh
   curl -s -X POST localhost:4020/skills/prospector-event-exhibitors/versions/2/activate
   ```

   Sin experimento que la respalde, la llamada responde `409 release_gate_blocked`. Una persona puede forzarla con `-H 'content-type: application/json' -d '{"force": true, "reason": "…", "by": "…"}'`.

1. Para volver atrás, depreca la versión activa. Se reactiva la versión anterior con número menor que se activó más recientemente:

   ```sh
   curl -s -X POST localhost:4020/skills/prospector-event-exhibitors/versions/2/deprecate
   ```

   Si no hay ninguna versión anterior que restaurar, la llamada devuelve `409`. También puedes activar directamente una versión `DEPRECATED`.

Las transiciones son idempotentes: repetir `activate` o `deprecate` devuelve `200` con `changed: false`.

### Ciclo de mejora: `skill:candidate` y `skill:compare`

Dos herramientas de desarrollo (en `scripts/`, fuera de la imagen del runtime) para mejorar una skill con datos reales. El procedimiento completo está en [Ciclo de mejora de skills](../../docs/ciclo-mejora-skills.md) y el primer ejemplo en [EXP-001](../../docs/experimentos/EXP-001-prospector-v2.md).

**`pnpm skill:candidate`** construye una candidata como la versión base más una lista de operaciones acotadas (`ADD`, `REMOVE`, `REPLACE`, `MOVE`, `REORDER`; `src/skills/edit-ops.ts`), cada una anclada en texto único y con su justificación (`why`). Rechaza la candidata si borra o sustituye más del 35 % del texto base o añade más del 50 %: eso sería reescribir la skill.

```sh
# Simulación: imprime el diff y el tamaño de la edición. No escribe nada.
pnpm skill:candidate prospector-event-exhibitors --ops ../../docs/experimentos/EXP-001-prospector-v2.ops.json
# Crea la versión DRAFT por la API (nunca la activa).
pnpm skill:candidate prospector-event-exhibitors --ops ../../docs/experimentos/EXP-001-prospector-v2.ops.json --post --created-by "jesus"
```

El fichero de operaciones lleva `base_version`, `change_reason` (máximo 2.000 caracteres) y `operations`; opcionalmente `experiment`, `design_data` y `validation_data`, que se guardan en `skill_versions.metadata` junto con las operaciones y el tamaño de la edición.

**`pnpm skill:compare`** ejecuta la misma entrada con dos versiones de la skill y compara las salidas:

```sh
pnpm skill:compare prospector-event-exhibitors --versions 1,2 \
  --fixture test/fixtures/feria-ejemplo.json --fixture test/fixtures/gastronoma-holdout.json \
  --repeat 2 --max-cost-eur 0.15 --today 2026-10-07 --out ../../docs/experimentos/EXP-001/compare-v1-v2
```

| Opción | Por defecto | Descripción |
|---|---|---|
| `--versions a,b` | — | Las dos versiones (cualquier estado; se leen con `GET /skills/:id`) |
| `--fixture <ruta>` | — | Entrada del modo directo (`{ event, exhibitors[] }`). Repetible: una comparación por fixture |
| `--repeat N` | `1` | Ejecuciones por versión (1-5); el orden alterna entre repeticiones |
| `--max-cost-eur` | `0.15` | Presupuesto total: al alcanzarlo no se hacen más llamadas y el informe queda marcado como incompleto (código de salida `3`) |
| `--today AAAA-MM-DD` | hoy | Fecha que ve el agente |
| `--out <prefijo>` | — | Escribe `<prefijo>.md` y `<prefijo>.json` |
| `--provider` | `gemini` | `gemini` (necesita `GEMINI_API_KEY`) o `stub` (prueba en seco) |
| `--rerender <informe.json>` | — | Recalcula métricas e informe de una comparación guardada sin llamar al modelo |

Garantías:

- Proveedor real y configuración del agente del seed (`desiredProspectorVersion()`), con la versión de la skill inyectada exactamente (se comprueba su `content_hash`).
- CRM en memoria: un FakeTwenty nuevo por ejecución. Nada llega a Twenty y no se escribe en la BD.
- El informe incluye relevantes y escribibles, confianza por nivel de datos (solo nombre, sector, descripción o dominio), no relevantes con confianza > 0,19, forma de la hipótesis (horquillas repetidas, amplitud, cantidades en `need`, precio unitario implícito), estabilidad entre repeticiones, tokens y coste por versión, y la tabla lado a lado por expositor.

> **Importante:** la herramienta no puede saber si los fixtures se usaron para diseñar la candidata (P5). Usa datos que no aparezcan en el análisis y dilo en el experimento.

Hoy solo hay *harness* para `prospector-event-exhibitors` (modo directo del Prospector). Los tests unitarios (`test/unit/skill-edit-ops.test.ts`, `test/unit/skill-compare.test.ts`) usan un `StubProvider` guionizado y no llaman a ningún servicio.

## Harness

El harness es un objeto versionado en la BD con las políticas con las que se ejecuta un agente (LLD v0.1 §7.1, MVP-1). Sigue el mismo patrón que las skills: resolución al arrancar, fallback total, versiones inmutables y API sin `DELETE`. La v1 **no** implementa el processor graph (§7.3): solo agrupa políticas que antes estaban repartidas entre la tarea, el entorno y la versión del agente. El código está en `src/harness/`.

### Tablas

- `harnesses`: `id`, `tenant_id`, `name` (kebab-case, único por tenant), `description`, `status` (`DRAFT` hasta que se activa una versión, `ACTIVE`, `DEPRECATED`), `active_version_id`, `created_at`, `updated_at`.
- `harness_versions`: `id`, `tenant_id`, `harness_id`, `version` (1, 2, 3… por harness), `status` (`DRAFT`, `ACTIVE`, `DEPRECATED`), `config` (jsonb), `metadata` (jsonb), `content_hash` (sha256 de `config` normalizado), `activated_at`, `deprecated_at`, `created_at`, `created_by`.
- `agent_versions.harness_ref` (jsonb, nullable) y `traces.harness` (jsonb, nullable).

La BD aplica las mismas reglas que en las skills: sin `DELETE` físico (trigger), contenido de una versión inmutable (trigger; solo cambian `status`, `activated_at` y `deprecated_at`) y como mucho una versión `ACTIVE` por harness (índice único parcial).

### Dimensiones de `config`

`config` se normaliza al guardar: todas las claves existen y `null` significa «el harness no lo fija», así que el run mantiene la fuente de hoy. Las claves desconocidas se rechazan con `400` para que una errata no quede ignorada en silencio.

| Dimensión | Campo | Estado | Sustituye a | Regla |
|---|---|---|---|---|
| `execution` | `timeout_seconds` | Viva | `task_definitions.timeout_ms` (300 s en `POST /executions`) | Gana el harness |
| `execution` | `retry` (`{max_attempts, backoff_ms}`) | Viva | `task_definitions.retry_policy` | Gana el harness |
| `execution` | `max_turns` | Placeholder | — | Los agentes orquestan su propio bucle |
| `tools` | `max_calls_per_execution` | Viva | `tool_policy.max_calls_per_execution` de la versión | Techo: el menor de los dos |
| `tools` | `max_risk_level` | Viva | `tool_policy.max_risk_level` de la versión | Techo: el menos permisivo. `DESTRUCTIVE` no se acepta |
| `tools` | `parallel_calls` | Placeholder | — | Las tools se llaman en secuencia |
| `context` | `max_output_tokens` | Viva | `configuration.max_output_tokens` de la versión | Techo; si la versión no lo fija, se aplica el del harness |
| `safety` | `twenty_wait_max_ms` | Viva | Variable de entorno `TWENTY_WAIT_MAX_MS` | Gana el harness. Si el gate está desactivado, sigue desactivado |
| `safety` | `verify_before_commit` | Placeholder | — | No hay validador semántico |

Los placeholders se guardan, pero no tienen efecto en la v1. Si traen un valor, la API lo acepta y devuelve un aviso en `warnings`.

**Precedencia.** Un valor no nulo del harness gana sobre el equivalente de la tarea o del entorno. Los valores que hoy salen de la propia versión del agente (política de tools, tokens de salida) son más específicos que un harness compartido. En esos casos el harness actúa como **techo**: puede endurecer la política del agente, pero nunca relajarla.

Quedan fuera del harness: el modelo y el proveedor (D1 MODEL), que siguen en la versión del agente, y `WORKER_CONCURRENCY`, porque es un ajuste del proceso y no una política por run. Memoria, evaluación, observabilidad y entrenamiento (D3, D6, D8 y D9) no tienen campos todavía.

### Referencias desde `agent_versions.harness_ref`

| Ref | Resolución |
|---|---|
| `null` (por defecto) | Sin harness: las políticas de hoy |
| `{"name": "x"}` | Versión `ACTIVE` del harness `x`, leída al arrancar cada intento |
| `{"name": "x", "version": 3}` | Exactamente la versión 3, sea cual sea su estado (sirve para probar un `DRAFT`) |

`POST /agents` acepta `version.harness_ref`. Activar una versión no toca los intentos en marcha: el siguiente intento la recoge.

Los reintentos son la excepción: BullMQ fija los intentos al encolar, así que `requestTaskRun` lee el `retry` del harness al encolar. Al arrancar, el processor vuelve a leer el harness y nunca reintenta por encima de ninguno de los dos límites. La recuperación de huérfanos (`src/worker/recovery.ts` y el job re-entregado tras un *stall*) sigue usando el `retry_policy` de la tarea.

### Fallback

Si la ref no se resuelve (harness o versión inexistente, sin versión `ACTIVE`, `config` guardado inválido, ref mal formada o error de BD), el run usa exactamente las políticas de hoy y el runtime registra un aviso (`harness not found in the database; running without harness (current policies)`). Un harness que falta no hace fallar ninguna ejecución.

> **Importante:** el código necesita la migración `0008_harness`, que añade `traces.harness` y `agent_versions.harness_ref`. Con `RUN_MIGRATIONS=true` se aplica al arrancar. Si aplicas las migraciones a mano en la BD compartida, aplica la `0008` antes de desplegar.

### Qué guarda la ejecución

- `task_runs.harness_version` y `traces.harness_version`: `name@version` exacto (por ejemplo, `default-commercial@1`). Sin harness, el valor opaco anterior (`agent_versions.harness_version_id`, normalmente `null`).
- `traces.harness`: `name`, `version`, `harness_version_id`, `content_hash`, `source` (`db` o `none`), `requested` (la ref), `fallback_reason` (solo con `source: "none"`), `effective` (valores efectivos del run: `timeout_ms`, `retry`, `twenty_wait_max_ms`, `max_calls_per_execution`, `max_risk_level`, `max_output_tokens`) y `overrides` (campos que fijó o recortó el harness).

### Seed: `default-commercial`

`pnpm seed` crea el harness `default-commercial` con su v1 `ACTIVE` (`DEFAULT_COMMERCIAL_CONFIG`) antes que las skills y los agentes. Si ya existe, no lo toca. Las versiones de agente que crea el seed (Prospector, EmailDrafter y BajasAgent) lo referencian sin versión (`{"name": "default-commercial"}`). Como `harness_ref` forma parte de la comparación del seed, el primer `pnpm seed` tras desplegar añade una versión nueva a cada agente, idéntica salvo por la ref.

La v1 contiene **los valores vigentes**, así que el comportamiento no cambia. Solo fija los valores que hoy son globales:

| Campo | Valor | De dónde sale hoy |
|---|---|---|
| `tools.max_risk_level` | `LOW_WRITE` | Techo por defecto de `parseToolPolicy` y el que declaran los tres agentes |
| `safety.twenty_wait_max_ms` | `600000` | Valor por defecto de `TWENTY_WAIT_MAX_MS` (el compose y `deployments/.env` no lo cambian) |
| Resto | `null` | Varía por tarea o por agente (timeouts de 120 s a 1.800 s, reintentos, límites de llamadas, tokens): se hereda |

> **Nota:** con el harness, `TWENTY_WAIT_MAX_MS` deja de afectar a los agentes que lo referencian. Para cambiar la espera, crea y activa una versión nueva del harness.

### Ciclo de vida por API

`:id` acepta el uuid o el nombre del harness.

| Método y ruta | Qué hace |
|---|---|
| `GET /harnesses` | Lista los harnesses del tenant con su `active_version` (`?status=` opcional) |
| `GET /harnesses/:id` | Harness y todas sus versiones |
| `POST /harnesses` | Crea el harness y su v1 en `DRAFT`. Cuerpo: `name`, `config` y, opcionalmente, `description`, `metadata` y `created_by` |
| `POST /harnesses/:id/versions` | Versión `DRAFT` nueva. Cuerpo: `config` o `copy_from` (`"active"` o un número; las dimensiones enviadas se fusionan sobre la copia) y `change_reason` |
| `POST /harnesses/:id/versions/:v/activate` | `ACTIVE` esa versión y `DEPRECATED` la anterior, en una transacción. Pasa por el Release Gate como las skills: una versión que nunca estuvo activa necesita un experimento de harness `PASS`/`PASS_FORM` (ver [Experimentos de harness](#experimentos-de-harness)) o `force` con motivo |
| `POST /harnesses/:id/versions/:v/deprecate` | Descarta un `DRAFT` o hace rollback de la `ACTIVE`: se reactiva la versión anterior activada más recientemente. Sin versión que restaurar: `409` |

Por ejemplo, para probar un timeout común de 10 minutos en los agentes del seed y volver atrás:

```sh
curl -s -X POST localhost:4020/harnesses/default-commercial/versions \
  -H 'content-type: application/json' \
  -d '{"copy_from": "active", "config": {"execution": {"timeout_seconds": 600}}, "change_reason": "Timeout común de 10 min", "created_by": "jesus"}'
# Experimento: v1 ACTIVE contra la v2, con la skill ACTIVE fija
pnpm experiment:run --subject harness:default-commercial --candidate 2 --dataset prospeccion-v1 --budget 0.30
# Con PASS o PASS_FORM, la activación pasa sin force
curl -s -X POST localhost:4020/harnesses/default-commercial/versions/2/activate
# Rollback: vuelve la v1 (siempre permitido)
curl -s -X POST localhost:4020/harnesses/default-commercial/versions/2/deprecate
```

Las transiciones son idempotentes: repetir `activate` o `deprecate` devuelve `200` con `changed: false`. No hay `DELETE`.

### Tests del harness

- `test/unit/harness.test.ts`: validación y normalización, precedencia y techos, resolución exacta, `ACTIVE` y todos los fallbacks, registro del trace, planes de `activate` y `deprecate` y el tope por run del gate de Twenty. No usa BD.
- `test/integration/harness.test.ts`: seed, triggers, API y runs reales con `RunProcessor`. Una v2 con timeout de 1 s hace expirar un run lento y el trace registra `default-commercial@2`; tras `deprecate`, el mismo run se completa con la v1. Usa su propia base `agentos_wt9_harness`, nunca la compartida (`HARNESS_DATABASE_URL` la cambia):

  ```sh
  docker exec pxos-postgres psql -U agentos -d postgres -c "create database agentos_wt9_harness"   # una vez
  pnpm vitest run test/unit/harness.test.ts test/integration/harness.test.ts
  ```
## Knowledge (memoria semántica)

La capa de conocimiento es la memoria SEMANTIC del LLD v0.1 §16: lo que PubliEXPE ha aprendido, en frases cortas y accionables respaldadas por evidencia. Sigue la separación del §6.4: **RAW EXPERIENCE → KNOWLEDGE → SKILL**. Un trace nunca pasa directo a un prompt: un agente solo ve entradas `ACTIVE`, y una entrada solo se activa con evidencia.

### Tabla `knowledge_entries`

`id`, `tenant_id`, `domain` (minúsculas, p. ej. `prospeccion`, `email`), `topic`, `statement` (máx. 400 caracteres; va tal cual al prompt), `evidence` (jsonb, array de `{ type, ref, note?, doc? }` con `type` `execution`, `evaluation`, `experiment`, `feedback`, `skill_version` o `document`), `confidence` (0-1), `source` (`human`, `experiment`, `agent_proposal`), `status`, `status_reason`, `superseded_by`, `valid_from`, `valid_until`, `activated_at`, `metadata`, `created_at`, `created_by`, `updated_at`.

| Estado | Puede pasar a | Contenido |
|---|---|---|
| `PROPOSED` | `VALIDATED`, `ACTIVE`, `REJECTED` | Editable |
| `VALIDATED` | `ACTIVE`, `REJECTED` | Editable |
| `ACTIVE` | `SUPERSEDED` | Inmutable |
| `SUPERSEDED`, `REJECTED` | (final) | Inmutable |

Reglas que aplica la BD (migración `0009_knowledge`): sin `DELETE` físico, solo las transiciones de la tabla, contenido inmutable fuera de `PROPOSED`/`VALIDATED` y un CHECK que impide `ACTIVE` con `evidence` vacía. Cambiar un conocimiento activo es proponer una entrada nueva y sustituir la anterior.

### API (sin DELETE)

| Método y ruta | Qué hace |
|---|---|
| `GET /knowledge?domain=&status=&topic=&limit=` | Lista (más recientes primero) |
| `GET /knowledge/:id` | Una entrada |
| `POST /knowledge` | Propuesta nueva, siempre `PROPOSED`. Campos: `domain`, `topic`, `statement`, `confidence`, `source`, `evidence?`, `valid_from?`, `valid_until?`, `metadata?`, `created_by?` |
| `PATCH /knowledge/:id` | Edita una entrada `PROPOSED` o `VALIDATED` (`409` si ya no lo es) |
| `POST /knowledge/:id/validate` | `PROPOSED` → `VALIDATED` |
| `POST /knowledge/:id/activate` | → `ACTIVE`. `400` sin evidencia. `valid_from` = ahora si no tenía. Idempotente |
| `POST /knowledge/:id/supersede` | `ACTIVE` → `SUPERSEDED` (`valid_until` = ahora). Con `{ "superseded_by": "<id>" }` activa la sustituta en la misma transacción |
| `POST /knowledge/:id/reject` | `PROPOSED`/`VALIDATED` → `REJECTED`. `{ "reason" }` obligatorio |

```sh
# Proponer, añadir evidencia y activar
curl -s -X POST http://127.0.0.1:4020/knowledge -H 'content-type: application/json' -H 'x-tenant-id: publiexpe' \
  -d '{"domain":"prospeccion","topic":"contacto-marketing","statement":"En industriales de 50-200 empleados que exponen, contacta primero con marketing, no con compras.","confidence":0.6,"source":"agent_proposal"}'
curl -s -X PATCH http://127.0.0.1:4020/knowledge/<id> -H 'content-type: application/json' -H 'x-tenant-id: publiexpe' \
  -d '{"evidence":[{"type":"evaluation","ref":"<evaluation_id>","note":"aceptada por el comercial"}]}'
curl -s -X POST http://127.0.0.1:4020/knowledge/<id>/activate -H 'x-tenant-id: publiexpe'
```

### Inyección en el prompt

1. La versión del agente declara sus dominios en `configuration.knowledge_domains` (seed: Prospector `["prospeccion"]`, EmailDrafter `["email"]`). Sin la clave no se lee nada y el run es idéntico al de antes.
1. Al empezar cada ejecución, el runtime (`RunProcessor.runAgent`) lee las entradas `ACTIVE` de esos dominios vigentes ahora (`valid_from <= now < valid_until`), **las más recientes primero**, con dos límites: **10 entradas y 2.000 caracteres** de bloque. Una entrada que no cabe se omite y se prueba la siguiente.
1. El agente añade el bloque a su system prompt con `useKnowledge(ctx, system)`, detrás de la skill:

   ```text
   ## Conocimiento validado de PubliEXPE
   Aprendizajes de PubliEXPE respaldados por evidencia (experimentos y feedback). Aplícalos; si alguno contradice las reglas anteriores, mandan las reglas.
   - [prospeccion · cantidades-y-presupuesto] Deriva cantidades y presupuesto de un desglose por producto…
   ```

   El Prospector lo usa solo en la decisión por expositor (modo directo y scout), no en la búsqueda ni en la extracción. El EmailDrafter, en la redacción.
1. El trace guarda un paso `MEMORY_READ` (el primero) con `knowledge_entry_ids`, `entries` (`id`, `domain`, `topic`, `confidence`), `omitted_ids`, `block_chars`, `block_hash`, `injected` y `resolution` (`ok`, `empty`, `db_error`).

**Fallback:** si la BD falla (o falta la tabla), el agente corre sin conocimiento, se registra un aviso y el paso `MEMORY_READ` queda con `resolution: "db_error"`. Nada falla por el conocimiento.

> **Importante:** cambiar `knowledge_domains` en el seed crea una versión nueva del agente al ejecutar `pnpm seed`. Activar o sustituir una entrada no toca los agentes en marcha: las ejecuciones nuevas la leen al arrancar.

### Seed

`pnpm seed` crea, si faltan (clave natural `tenant + domain + topic`; una entrada existente no se toca nunca), estas entradas `ACTIVE`:

| Dominio · tema | Statement (resumen) | Evidencia |
|---|---|---|
| `prospeccion` · `cantidades-y-presupuesto` | Cantidades y presupuesto a partir de un desglose por producto, nunca horquillas de plantilla | EXP-001, patrón F1 (0/57 `need` con cantidades; con desglose, 14/14) y las 3 ejecuciones de diseño |
| `prospeccion` · `suposiciones-por-nombre` | Lo deducido del nombre se escribe como suposición, no como hecho | EXP-001, patrón F3 (suposiciones marcadas 2/12 → 8/12) y las 3 ejecuciones |
| `email` · `presentacion-primer-contacto` | Presenta siempre a PubliEXPE como expertos en merchandising para empresas al nombrarla | Feedback del usuario del 2026-10-07 (CHANGELOG, tanda 6) y LLD v0.3 (`company_descriptor`) |

No se siembra el techo de confianza de EXP-001 (OP1): provocó la regresión de semántica de la confianza y el gate decidió iterar.

## Datasets de evaluación

Un dataset de evaluación (LLD v0.1 §11.4) es un objeto versionado con splits `TRAIN` / `VALIDATION` / `TEST` construido desde las trazas reales y el veredicto del comercial, no a mano. Aplica P5 de forma operativa: un caso que un experimento ya ha usado nunca vuelve a servir de validación o test para otro.

### Tablas

- `evaluation_datasets`: `id`, `tenant_id`, `name` (minúsculas, p. ej. `prospeccion-v1`), `domain` (`prospeccion`), `version`, `description`, `status` (`DRAFT` → `ACTIVE` → `ARCHIVED`), `build_info` (reglas, exclusiones, conteos y avisos de la construcción), `created_at`, `created_by`. Única por `(tenant_id, name, version)`.
- `evaluation_cases`: `id`, `dataset_id`, `tenant_id`, `split`, `entity_key` (empresa normalizada: decide el split), `input` (lo que recibió el agente: `{ event, exhibitor }`), `context` (fecha, modo, agente, versiones de skill, nivel de datos, posición), `expected` (del veredicto humano o de una regla), `source` (`origin` `harvested` | `synthetic` | `manual`, `expected_source` `human` | `rule` | `none`, `trace_id`, `execution_id`, `evaluation_id`, `input_fidelity`, ocurrencias), `difficulty` (`easy` datos ricos, `medium` con sector, `hard` solo nombre), `tags`, `content_hash` (sha256 de `input` + `expected`, único por dataset), `used_by` (registro P5) y `created_at`.

Reglas que aplica la BD (migración `0010_eval_datasets`): sin `DELETE` físico; una versión de dataset solo cambia de estado; un caso es inmutable salvo `used_by`, que solo crece (el valor nuevo contiene al anterior); y solo se insertan casos en un dataset `DRAFT`.

### Reglas de cosecha (`prospeccion`)

El cosechador lee en una transacción `READ ONLY`. No lee las decisiones del modelo (`relevant`, `confidence`, hipótesis): solo lo que el agente recibió y el veredicto humano. Así, construir un dataset no expone salidas de casos reservados a quien diseña la siguiente candidata.

1. **Ocurrencias.** Cada paso `MODEL` con `input.exhibitor` de una ejecución real (sin modelo `stub`, sin agentes `[TEST]`) es una ocurrencia, numerada por orden de decisión en su traza (posición 1..n; los reintentos no cuentan). La entrada se reconstruye así:
   - Modo directo: `agent_executions.input` (`{ event, exhibitors[] }`), exacto (`input_fidelity: execution_input`).
   - Modo scout: el JSON del catálogo capturado por `render_url` (con `findExhibitorListInJson`, la misma función del scout) si el evento dice `catalog_source: json_api` (`catalog_json`); si no, los pasos de extracción `scout_extract` (`llm_extraction`). El evento sale de `final_output.events`. Sin datos, solo el nombre (`name_only_fallback`).
1. **Veredicto humano** (`expected_source: human`): una hipótesis con evaluación `HUMAN` y `details.actor.human = true` (sin `[TEST]`, enlazada a una ejecución) da un caso con la entrada del expositor en la ejecución que la escribió. Manda el último veredicto. `expected`: `feedback`, `score`, `relevant` y `writable` (falsos solo con `DISCARDED`), `reference_hypothesis` (la propuesta del agente, con los valores editados si es `EDITED`) y `edited_fields`.
1. **Descarte estructural** (`expected_source: rule`): una entidad sin veredicto cuya entrada coincide con un organismo público (gobiernos, universidades públicas, consejos reguladores DO/IGP, empresas de capital público o con licitación pública en la descripción) da `relevant: false`, `writable: false`, `hypothesis: null`, `confidence_max: 0.19`. Es la regla de la skill: «Administraciones, organismos y empresas públicas: compran por licitación pública». El sector mixto «Organismos públicos, asociaciones» de Feria Valencia no basta: las asociaciones son privadas.
1. **Sin etiquetar** (`expected: { kind: "unlabeled" }`): el resto de entidades, solo con la entrada. Sirven para comparar dos versiones con `skill:compare` sobre datos que nadie ha mirado, como se hizo a mano en EXP-001 y EXP-002.

Hay un caso por entidad (nombre normalizado: sin tildes, sin puntuación, sin forma jurídica) y tipo. De sus ocurrencias se elige la de más datos (rico > sector > solo nombre), luego la más fiel y luego la más antigua.

### Splits y exclusiones

- **Split determinista:** `sha256(nombre_del_dataset \0 entity_key)` reparte 50 / 25 / 25. La semilla es el nombre, no la versión: una empresa cae siempre en el mismo split entre versiones y nunca está en dos a la vez.
- **Exclusiones (P5):** un caso con algún uso en `used_by` va siempre a `TRAIN` (`burned` y una etiqueta `exp-001:design`, `exp-002:validation`…). `used_by` se rellena desde:
  - el registro `src/datasets/exclusions.ts`, que pone por escrito lo que se aplicaba a mano: las trazas de diseño de EXP-001 (`e67cba89` y `44e35e27` enteras, posiciones 1-60 de `7eaa0dd4`), `feria-ejemplo.json`, el holdout de EXP-001 (quemado como diseño de EXP-002) y la validación de EXP-002 (`gastronoma-holdout-2.json` y los 2 sintéticos), por nombre en cualquier traza;
  - `markUsed` (abajo), para los experimentos nuevos;
  - los usos de las versiones anteriores del mismo dataset (`via: inherited`), porque un caso quemado no se des-quema.

### API (sin DELETE)

| Método y ruta | Qué hace |
|---|---|
| `GET /datasets?name=&domain=&status=` | Lista versiones con conteos por split |
| `POST /datasets` | Dataset nuevo: cosecha ahora y crea la v1 `DRAFT`. `{ name, domain, description?, created_by? }`. `409` si el nombre existe |
| `GET /datasets/:id` | Una versión con `counts`: `by_split`, `labeled_by_split` y `burned_by_split` |
| `POST /datasets/:id/build` | Re-cosecha: crea la versión siguiente del mismo nombre (`DRAFT`). Nunca modifica la versión existente |
| `GET /datasets/:id/cases?split=&experiment=&role=&include_vetoed=&tag=` | Casos de un split. En `VALIDATION` y `TEST` omite los vetados para ese experimento y papel (o para un experimento nuevo si no se indica) y devuelve cuántos (`vetoed`) |
| `GET /datasets/:id/fixtures?split=&experiment=` | Los mismos casos como entradas de `skill:compare` (`{ event, exhibitors[] }`, máximo 50, con `case_ids`) |
| `POST /datasets/:id/mark-used` | Registro P5: `{ case_ids, experiment, role: design \| validation \| test, by?, note? }`. Todo o nada |
| `POST /datasets/:id/activate` | `DRAFT` → `ACTIVE`; archiva la `ACTIVE` anterior del mismo nombre |
| `POST /datasets/:id/archive` | → `ARCHIVED` |

Reglas de `mark-used`:

- `design` se acepta siempre y quema el caso: ya no se sirve como `VALIDATION`/`TEST` a ningún experimento.
- `validation` o `test` solo se aceptan si todos los usos anteriores son del mismo experimento y en el mismo papel (repetir la misma comparación). Si no, `409` y no se escribe nada.
- Marcar dos veces lo mismo no hace nada (`already`).

Flujo de un experimento: pide el split, ejecuta la comparación y marca lo usado.

```sh
curl -s "http://127.0.0.1:4020/datasets/<id>/fixtures?split=VALIDATION&experiment=EXP-003" -H 'x-tenant-id: publiexpe'
# ... pnpm skill:compare con esas entradas ...
curl -s -X POST http://127.0.0.1:4020/datasets/<id>/mark-used -H 'content-type: application/json' -H 'x-tenant-id: publiexpe' \
  -d '{"case_ids":["<id>","<id>"],"experiment":"EXP-003","role":"validation","by":"PM"}'
```

### `pnpm dataset:build`

```sh
# Simulación: cosecha y reparte, no escribe nada
DATABASE_URL=postgres://agentos:agentos_dev@127.0.0.1:5440/agentos pnpm dataset:build --dry-run
# Crea prospeccion-v1 (v1, o la versión siguiente si ya existe) y guarda el informe
pnpm dataset:build --name prospeccion-v1 --domain prospeccion --tenant publiexpe --created-by "<quién>" --out informe.json
```

- Escribe solo `evaluation_datasets` y `evaluation_cases` en `DATABASE_URL`. Con `--source-url` cosecha de otra BD (siempre en solo lectura).
- Imprime trazas y decisiones leídas, veredictos usados y omitidos, casos por split, por tipo, etiquetados por split y por nivel de datos.

> **Importante:** un dataset nuevo queda en `DRAFT`. Actívalo (`POST /datasets/:id/activate`) cuando lo hayas revisado.

### Tests

`test/unit/datasets.test.ts` fija las reglas puras (hash, clave de entidad, split 50/25/25 estable, veto P5, registro de exclusiones contra los fixtures, regla de organismo público, plan y entradas de `skill:compare`). `test/integration/datasets.test.ts` cosecha trazas sintéticas en modo directo y scout, recorre la API completa y comprueba los triggers; ejecútalo contra una BD propia:

```sh
DATABASE_URL=postgres://agentos:agentos_dev@127.0.0.1:5440/agentos_wt10_datasets pnpm vitest run test/integration/datasets.test.ts
```

## Experiments y Release Gate

Un experimento (LLD v0.1 §11.5) compara la versión `ACTIVE` de una skill o de una harness (baseline) con una candidata sobre los mismos casos y deja la decisión del Release Gate (§11.6). La activación de una versión pasa por ese gate: ningún agente se promueve a producción a sí mismo (§19). `pnpm experiment:run` hace de forma automática lo que EXP-001 y EXP-002 hicieron a mano.

### Tabla `experiments`

`id`, `tenant_id`, `name` (`EXP-NNN`, numerado por tenant a partir de `EXP-003`: EXP-001 y EXP-002 fueron manuales), `number`, `subject_type` (`skill` | `harness`), `subject_name`, `baseline_version`, `candidate_version`, `dataset_id`, `splits` (casos usados por split y papel, con el resultado de `markUsed`), `config` (versiones con su `content_hash`, dataset, presupuesto, repeticiones, modelos, catálogo de evaluadores con sus hashes y criterios del gate), `metrics` (por fase y por versión: composite, dimensiones, cada evaluador, decisiones, accuracy, tokens y coste), `gate_result` (cada criterio con baseline, candidata, umbral y resultado), `decision` (`PASS`, `PASS_FORM`, `FAIL`, `INCONCLUSIVE`), `status` (`DRAFT` → `RUNNING` → `COMPLETED` | `FAILED` | `CANCELLED`), `cost_eur`, `error`, `started_at`, `finished_at`, `created_at`, `created_by`.

Reglas que aplica la BD (migración `0011_experiments`): sin `DELETE`; un experimento nace `DRAFT` o `RUNNING` (nunca con un resultado ya escrito); identidad y `config` inmutables desde la creación; `decision` existe si y solo si el estado es `COMPLETED`; y un experimento terminado es inmutable entero.

### `pnpm experiment:run`

```sh
# Simulación: versiones, dataset, casos que reservaría y modo del gate. No escribe nada.
pnpm experiment:run --subject skill:prospector-event-exhibitors --candidate 4 --dry-run
# Experimento real (Gemini; escribe en DATABASE_URL)
pnpm experiment:run --subject skill:prospector-event-exhibitors --candidate 4 --dataset prospeccion-v1 --budget 0.30 --today 2026-10-07
```

| Opción | Por defecto | Descripción |
|---|---|---|
| `--subject skill:<nombre>` o `harness:<nombre>` | — | Sujeto. Las skills con runner: `prospector-event-exhibitors` (la maquinaria de `skill:compare`). Cualquier harness |
| `--skill <nombre>` | `prospector-event-exhibitors` | Solo con `harness:`: la skill cuya versión `ACTIVE` se inyecta, fija, en las dos ramas |
| `--candidate <v>` | — | Versión candidata (no puede ser la `ACTIVE`, que es la baseline) |
| `--dataset` | `prospeccion-v1` | Nombre (versión `ACTIVE`, o la última no archivada) o uuid |
| `--budget` | `0.30` | Presupuesto total en euros: ejecutor + juez |
| `--judge-budget` | un tercio de `--budget` | Parte del juez; el resto es del ejecutor |
| `--repeat` | `2` | Ejecuciones por versión (1-5), alternando el orden |
| `--form-sample` | `auto` | En modo forma, casos de `TRAIN` sin quemar que se añaden: `auto` (los que permite el presupuesto, con un 20 % de margen), un número o `0` |
| `--test-on-form` | no | Gastar `TEST` también tras un `PASS_FORM` |
| `--min-delta`, `--max-cost-ratio`, `--seesaw-tolerance` | `0.02`, `1.25`, `0` | Criterios del gate |
| `--no-judge`, `--judge-model` | juez `gemini-pro-latest` | Sin juez el composite redistribuye su peso |
| `--today AAAA-MM-DD` | hoy | Fecha que ve el agente |
| `--out-dir` | `docs/experimentos` | Escribe `EXP-NNN-auto/informe.md`, `informe.json` y `fixtures/` |

Qué hace, en orden:

1. Crea `EXP-NNN` con la `config` inmutable y lo pasa a `RUNNING`.
1. **Reserva los casos (P5).** Pide al servicio de datasets el split `VALIDATION` que este experimento puede usar y lo marca con `markUsed` (`validation`) **antes** de ejecutar nada. Un `409` de contaminación aborta el experimento (`FAILED`, sin marcar nada: `markUsed` es todo o nada). Si el split no tiene casos etiquetados, añade la muestra de forma (casos de `TRAIN` que nadie ha usado, elegidos por hash del experimento y marcados igual, con una nota).
1. **Ejecuta** baseline y candidata con la maquinaria de `skill:compare`: proveedor real, configuración del agente del seed, un FakeTwenty nuevo por ejecución (nada llega a Twenty) y presupuesto compartido.
1. **Evalúa** con el pipeline de evaluadores (RULEs, juez con su presupuesto y COMPOSITE) y guarda las evaluaciones en el tenant `experiments`.
1. **Release Gate** sobre `VALIDATION`. Solo un `PASS` estricto (con etiquetas) reserva y ejecuta `TEST` (marcado `test`); la decisión final es la más débil de las fases. Un `PASS_FORM` no gasta `TEST` salvo `--test-on-form`: es el último dato limpio.
1. Escribe el informe y cierra el experimento en `COMPLETED`. Nunca activa nada.

Código de salida: `0` con `PASS`/`PASS_FORM`, `3` con `FAIL`/`INCONCLUSIVE`, `4` si el experimento se aborta (contaminación o sin casos), `2` si los argumentos no son válidos.

### Criterios del gate

| Criterio | Default | Notas |
|---|---|---|
| `composite_delta` | composite(candidata) ≥ composite(baseline) + 0,02 | Composite del grupo de cada versión (todos sus casos y repeticiones) |
| `hard_failures` | 0 en la candidata | Casos que incumplen un evaluador duro + umbrales por dimensión (§11.3) |
| `seesaw` | 0 regresiones | Ninguna regla (RULE/EXACT) que la baseline resolvía con 1,0 puede bajar en la candidata; si deja de aplicar, también cuenta como regresión. Una regresión es de su dimensión y hace `FAIL` aunque el composite suba |
| `cost_per_decision` | ≤ baseline × 1,25 | Coste del ejecutor por decisión |
| `accuracy` | ≥ baseline | Solo si el split tiene casos etiquetados (veredicto humano o descarte estructural). Una decisión acierta si coincide en `relevant`, `writable` y, en un descarte estructural, `confidence ≤ confidence_max` |

Orden de la decisión: un fallo duro es siempre `FAIL`; si no, una medición incompleta (presupuesto del ejecutor agotado, el juez puntuó una versión y no la otra, sin composite) es `INCONCLUSIVE`; si no, cualquier criterio incumplido es `FAIL`; si no, `PASS` (con etiquetas) o `PASS_FORM`.

> **Importante — `PASS_FORM`:** con 0 casos etiquetados en el split (la realidad de `prospeccion-v1` hoy: los 5 veredictos reales están quemados como diseño del EXP-001), el gate opera en **modo forma**: comprueba reglas, juez, coste y regresiones, pero no puede medir si las decisiones aciertan. `PASS_FORM` basta para activar sin `force`, y el experimento queda registrado como pendiente de re-validar cuando haya etiquetas. El informe y la respuesta de la activación lo dicen (`revalidate: true`). La revalidación no repite el experimento: consulta [Revalidación de los PASS_FORM](#revalidación-de-los-pass_form).

La latencia (§11.6, `latency <= max_latency`) aún no es criterio: `skill:compare` no la mide por decisión.

### Revalidación de los PASS_FORM

Un `PASS_FORM` midió reglas, juez y coste, pero no accuracy. El runner guarda lo que decidió cada versión en cada caso (`metrics.phases.<FASE>.case_outputs`: `case_id`, `version`, `repetition`, `relevant`, `writable`, `confidence`, `status`). Cuando una persona etiqueta después esas mismas entidades (veredictos HUMAN en Twenty, cosechados en una versión nueva del dataset con `POST /datasets/:id/build`), la accuracy de cada brazo se mide **sobre esas salidas guardadas**: no se llama a ningún modelo y el coste es 0. El código está en `src/experiments/revalidation.ts` (reglas puras) y `revalidation-service.ts` (BD, nota y evento).

Qué etiquetas cuentan (P5):

- Solo entidades que el experimento ejecutó: `VALIDATION`, `TEST` y la muestra de forma de `TRAIN` (`splits.*.case_ids` y `form_sample_case_ids`).
- La etiqueta es el último veredicto humano de la entidad (`expected_source: human`, por `evaluated_at`) en cualquier versión del dataset del experimento. Un caso de `VALIDATION`/`TEST` que ya estaba etiquetado al ejecutarse cuenta con su etiqueta.
- **Nunca un caso de diseño de la candidata:** se excluye la entidad con un uso `design` de un run del optimizador de esa candidata (`OPT-*`, por `optimization_runs.experiment_id` o `candidate_version`) o de cualquiera anterior al inicio del experimento. Un uso `design` posterior de otro (el siguiente optimizador) no contamina a esta candidata.
- Se excluye también un caso de la muestra de forma que ya tenía etiqueta al ejecutarse: estaba en `TRAIN`, material de diseño.
- Una etiqueta de otra ocurrencia de la entidad (entrada distinta) cuenta, porque el veredicto es de la entidad, pero se avisa (`input_same: false`).

Veredicto, con el criterio de accuracy del gate del propio experimento (`config.gate.accuracy.min_delta`, 0 por defecto) y la misma regla de acierto (`relevant`, `writable` y `confidence_max`):

| Veredicto | Cuándo |
|---|---|
| `INSUFFICIENT` | Menos de `min_labels` etiquetas utilizables (5 por defecto, como `min_labeled_validation` del optimizador), o una versión sin decisiones sobre ellas. Dice cuántas faltan |
| `CONFIRMED` | accuracy(candidata) ≥ accuracy(baseline) + `min_delta` |
| `REFUTED` | Lo contrario |

Registro: tabla `experiment_revalidations` (migración `0016`). El experimento terminado no se toca (es inmutable): cada revalidación es una fila nueva enlazada con `experiment_id`, las etiquetas usadas (`label_case_ids`, `evaluation_ids` y el detalle en `labels`), las excluidas con su motivo (`excluded`), la accuracy por brazo (`accuracy`, `baseline_accuracy`, `candidate_accuracy`), `criteria`, `summary`, el estado de la versión (`version_state`), `outputs_source` (`metrics` o `artifact`), `consequence`, `cost_eur` (siempre 0), `source`, `requested_by` y `created_at`. `labels_hash` identifica el conjunto de etiquetas y criterios: repetir la petición con las mismas etiquetas devuelve la fila existente (`200`, `created: false`); con etiquetas nuevas, fila nueva (`201`).

**Consecuencia.** Si el veredicto es `REFUTED` y la versión del experimento está hoy `ACTIVE` o en un canario `ACTIVE`, deja en Twenty la **tarea** (desde la tanda 19; antes, una nota) «⚠️ Revalidación fallida — `<skill>` v`<N>`», en estado TODO, con vencimiento al día siguiente y sin registro CRM vinculado (el sujeto es una versión de skill), con los números y las opciones (rollback, canario, iterar), y emite `experiment.revalidation_failed`. **No desactiva ni hace rollback**: decide el humano. La tarea y el evento quedan en `consequence` (una sola vez; las filas anteriores a la tanda 19 conservan `consequence.note`). Sin `TWENTY_API_KEY`, `consequence.task` dice `skipped`.

**Efecto en el Release Gate.** Desde la tanda 13, la revalidación **más reciente** del experimento que apoya una activación, un canario o un promote decide encima de su `PASS_FORM`: `REFUTED` bloquea (`409 release_gate_blocked`, `reason: "revalidation_refuted"`), `CONFIRMED` deja pasar con `revalidated: true` e `INSUFFICIENT` no cambia nada. Consulta [Candado en la activación](#candado-en-la-activación).

| Método y ruta | Qué hace |
|---|---|
| `POST /experiments/:id/revalidate` `{ "min_labels"?, "by"?, "dry_run"?, "note"? }` | Revalida (`:id` uuid o `EXP-NNN`). `409 not_pass_form` si no es un `COMPLETED` `PASS_FORM`; `422 outputs_unavailable` si el experimento es anterior a `case_outputs` y su `informe.json` no está accesible (usa la CLI). `dry_run` calcula sin escribir |
| `GET /experiments/:id/revalidations` | Sus revalidaciones, la más reciente primero |
| `GET /experiments/pending-revalidation?min_labels=` | `PASS_FORM` cuya versión sigue `ACTIVE` o en canario, con etiquetas utilizables, frescas (no usadas por la última revalidación), excluidas y `ready` |

```sh
curl -s -X POST localhost:4020/experiments/EXP-007/revalidate -H 'x-tenant-id: publiexpe' -H 'content-type: application/json' -d '{"by":"jesus"}'
```

```json
{
  "experiment": { "id": "…", "name": "EXP-007", "subject_type": "skill", "subject_name": "prospector-event-exhibitors", "baseline_version": 3, "candidate_version": 4 },
  "verdict": "REFUTED",
  "summary": "REFUTED: la candidata queda por debajo de la baseline en accuracy: v4 0,600 (3/5) frente a v3 1,000 (5/5) sobre 5 caso(s) etiquetado(s) (umbral 1,000).",
  "accuracy": { "baseline": { "value": 1, "correct": 5, "decisions": 5, "labeled_cases": 5 }, "candidate": { "value": 0.6, "correct": 3, "decisions": 5, "labeled_cases": 5 }, "threshold": 1 },
  "labels": { "used": 5, "excluded": 1, "unlabeled": 3, "min_required": 5, "missing": 0, "executed_cases": 9 },
  "version_state": { "state": "ACTIVE", "status": "ACTIVE", "canary": null, "relevant": true },
  "outputs_source": "metrics",
  "cost_eur": 0,
  "warnings": [],
  "dry_run": false,
  "created": true,
  "revalidation": { "id": "…", "verdict": "REFUTED", "label_case_ids": ["…"], "evaluation_ids": ["…"], "labels": [], "excluded": [{ "exhibitor": "…", "reason": "design", "detail": "caso de diseño: OPT-1a2b3c4d design (…)" }], "consequence": { "task": { "id": "…", "title": "⚠️ Revalidación fallida — prospector-event-exhibitors v4", "created": true, "due_at": "…" }, "event": { "id": "…", "type": "experiment.revalidation_failed", "dispatched": true }, "at": "…" }, "cost_eur": 0, "created_at": "…" }
}
```

```sh
pnpm experiment:revalidate --pending                         # lista las revalidaciones posibles
pnpm experiment:revalidate --id EXP-007 --dry-run            # calcula y no escribe
pnpm experiment:revalidate --id EXP-007 --by "<quién>"       # registra; nota y evento si REFUTED y en uso
pnpm experiment:revalidate --id EXP-003 --report ../../docs/experimentos/EXP-003-auto/informe.json
```

La CLI admite `--tenant`, `--min-labels`, `--report` (el `informe.json` de un experimento anterior a `case_outputs`; por defecto, la ruta de `metrics.artifacts.json`), `--by`, `--no-note` y `--dry-run`. Código de salida: `0` `CONFIRMED`, `3` `REFUTED`, `4` `INSUFFICIENT`, `2` argumentos o experimento no válidos, `1` error (también sin salidas accesibles).

**Detección pasiva.** El sync de métricas a Twenty (`METRICS_TWENTY_SYNC_ENABLED=true`, rol `scheduler`) cuenta en cada pasada las revalidaciones listas (`ready`) y escribe en el log «revalidaciones disponibles: N» cuando el número cambia. No lo escribe en Twenty (el objeto `agentOsDailyMetric` no tiene ese campo) y nunca revalida: disparar sigue siendo manual. No hay tarea programada nueva.

> **Importante:** las etiquetas llegan al dataset con una re-cosecha (`POST /datasets/:id/build`): un veredicto en Twenty que aún no se ha cosechado no cuenta. Los experimentos anteriores a esta versión no tienen `case_outputs`: se revalidan desde su `informe.json` (la API lo lee si está en el repositorio; dentro del contenedor, usa la CLI).

### Experimentos de harness

`pnpm experiment:run --subject harness:<nombre> --candidate <v>` compara la versión `ACTIVE` de la harness (baseline) con otra versión (normalmente un `DRAFT`). Lo que cambia respecto a una skill:

- **Las dos ramas inyectan la misma skill:** la versión `ACTIVE` de `--skill`, fija y registrada en `config.fixed_skill`. Solo varían las políticas efectivas de cada harness, calculadas con `applyHarness` sobre la configuración del agente, igual que el worker (`src/experiments/runner.ts`, `resolveHarnessArms`).
- **Cómo se aplica cada dimensión fuera del worker:**

  | Campo | En el experimento |
  |---|---|
  | `context.max_output_tokens` | Techo sobre la configuración del agente: llega al proveedor como `maxTokens` |
  | `tools.max_calls_per_execution`, `tools.max_risk_level` | Techo sobre la `tool_policy`: el FakeTwenty de cada ejecución se crea con la política recortada |
  | `execution.timeout_seconds` | Aborta la ejecución como el worker (`TIMED_OUT`, sin decisiones). Base: 300 s |
  | `execution.retry` | Reintenta una ejecución que lanza un error (no un `TIMED_OUT`), sin la espera de backoff |
  | `safety.twenty_wait_max_ms` | No aplica: no hay Twenty real ni gate de salud |
  | Placeholders | Sin efecto, como en producción |

- **Mismo gate y mismos evaluadores.** `config.baseline` y `config.candidate` guardan el `harness_version_id`, el `content_hash`, los valores `effective` y los `overrides`. Las evaluaciones usan un `subject_id` propio (`<skill>~<harness>@h<v>:…`), que nunca se confunde con una versión de skill.
- **Activación:** `POST /harnesses/:id/versions/:v/activate` aplica el mismo candado que las skills (abajo). El informe propone el `curl` de la harness.

```sh
pnpm experiment:run --subject harness:default-commercial --candidate 2 --dry-run
pnpm experiment:run --subject harness:default-commercial --candidate 2 --dataset prospeccion-v1 --budget 0.30 --today 2026-10-07
```

### Candado en la activación

`POST /skills/:id/versions/:v/activate` (y `POST /harnesses/:id/versions/:v/activate`) comprueba el gate dentro de la transacción de activación, después de bloquear la fila:

| Caso | Resultado | `gate.mode` |
|---|---|---|
| La versión ya es `ACTIVE` | `200`, `changed: false` | `noop` |
| La versión estuvo `ACTIVE` antes (rollback) | `200` | `rollback` |
| Último experimento `COMPLETED` de esa versión **contra la versión activa actual** con `PASS` o `PASS_FORM`, sin revalidaciones o con `INSUFFICIENT` como la más reciente | `200` (`revalidate: true` si es `PASS_FORM`) | `experiment` |
| Lo anterior con `CONFIRMED` como revalidación más reciente | `200`, `revalidated: true`, `revalidate: false` y la revalidación en `gate.revalidation` | `experiment` |
| Lo anterior con `REFUTED` como revalidación más reciente | `409 release_gate_blocked`, `details.reason: "revalidation_refuted"`, con el experimento, la revalidación (`id`, `created_at`, `baseline_accuracy`, `candidate_accuracy`, `labels`) y `details.options` (`force`, `iterate`, `rollback`) | — |
| Sin experimento, con `FAIL`/`INCONCLUSIVE`, o hecho contra otra baseline | `409 release_gate_blocked` con los experimentos encontrados (`details.reason`: `no_experiment`, `experiment_decision` o `baseline_mismatch`) | — |
| Cualquier bloqueo anterior con `{ "force": true, "reason": "≥ 10 caracteres", "by": "…" }` | `200`, línea `WARN` en el log con motivo y autor, `gate.blocked_reason` con lo que se saltó y fila `*.force_activate` en `audit_log` | `override` |

La revalidación que cuenta es la **más reciente** del experimento (`experiment_revalidations` por `created_at`): una `CONFIRMED` posterior a una `REFUTED` desbloquea y al revés. El veredicto guardado del experimento no cambia nunca (es inmutable); `revalidated: true` solo informa de que el `PASS_FORM` ya no es «modo forma» a efectos prácticos. El rollback a una versión que estuvo `ACTIVE` no mira revalidaciones. Hoy solo se revalidan los `PASS_FORM`; si un `PASS` estricto tuviera una fila `REFUTED` (solo insertándola a mano), el gate lo bloquearía igual. En `audit_log`, un `409` guarda `details.reason` y `details.revalidation`, y un paso con revalidación `CONFIRMED` guarda `details.gate_revalidated`.

El humano puede forzar; el sistema no: ningún código del runtime llama a `activate`, y `experiment:run` nunca activa. La API no tiene autenticación, así que el override es auditable (log y respuesta), no imposible. Una skill o harness nueva (v1 sin versión activa) no tiene baseline y necesita `force`. Mientras una skill tiene un canario `ACTIVE`, `activate` devuelve `409`: primero se promueve o se hace rollback del canario.

### Canario de skills

Tras un `PASS` o `PASS_FORM`, en vez de activar la candidata para todas las ejecuciones, un humano puede enviarle un porcentaje (`src/skills/canary.ts`, migración `0012_skill_canaries`). Solo hay canario para skills: el de harness quedaría mezclado con los reintentos que BullMQ fija al encolar.

| Método y ruta | Qué hace |
|---|---|
| `POST /skills/:id/versions/:v/canary` `{ "percent": 1-99, "by"? }` | Arranca el canario de `v`. Exige el mismo gate que la activación (experimento `PASS`/`PASS_FORM` de `v` contra la versión `ACTIVE` actual, cuya revalidación más reciente no sea `REFUTED`) y **no admite `force`** (`400`). Bloqueado: `409 release_gate_blocked` (con `reason: "revalidation_refuted"` si lo bloquea una revalidación; opciones: iterar o rollback del canario). Un solo canario por skill (`409`). Repetir con la misma versión y porcentaje: `200`, `changed: false` |
| `GET /skills/:id/canary` | Canario `ACTIVE` (o el último), su historial y las métricas canaria contra estable |
| `POST /skills/:id/canary/promote` `{ "by"? }` | Decisión humana: re-verifica el gate (también la revalidación más reciente: una `REFUTED` llegada durante el canario bloquea el promote y el canario sigue hasta que un humano haga rollback), `ACTIVE` la versión canaria (la estable pasa a `DEPRECATED`) y cierra el canario como `PROMOTED` |
| `POST /skills/:id/canary/rollback` `{ "by"?, "reason"? }` | Cierra el canario como `ROLLED_BACK`: todas las ejecuciones vuelven a la estable. Siempre permitido e idempotente |

- **Reparto determinista.** Una ref que sigue la versión `ACTIVE` (`{ "name": … }`) recibe la canaria si `sha256(canary_id ":" clave)[0..8] mod 10000 < percent × 100`. La clave es el id del `task_run` (todos los intentos de un run van a la misma rama) o el de la ejecución directa. Nada es aleatorio: el mismo id da siempre la misma versión. Una ref fijada (`{ "name", "version" }`) no participa.
- **Atribución exacta (P4).** `traces.skill_versions[]` y `task_runs.skill_versions[]` guardan la versión resuelta y `canary`: `canary_id`, `arm` (`canary` o `stable`), `percent`, `bucket`, `routing_key`, `stable_version` y `canary_version`.
- **Comparación.** `GET /skills/:id/canary` mide, por rama, solo las ejecuciones que enrutó ese canario: ejecuciones por estado y `outcome`, coste en euros, tokens y latencia medios (las mismas medidas que `/metrics/agents`), el último veredicto humano por sujeto y la media de las evaluaciones automáticas por evaluador, más `delta_canary_minus_stable`.
- **Nada se promueve solo.** No hay tarea programada que promueva ni cierre un canario. Hacer `deprecate` de la versión canaria o de la estable cierra el canario (`ROLLED_BACK`) en la misma transacción.
- **Tabla `skill_canaries`:** `skill_id`, `canary_version_id`/`canary_version`, `stable_version_id`/`stable_version`, `percent`, `status` (`ACTIVE` → `PROMOTED` | `ROLLED_BACK`), `experiment_id`, `gate`, `started_at`/`started_by`, `finished_at`/`finished_by`, `finish_reason`, `finish_gate`. La BD aplica: sin `DELETE`, como mucho un canario `ACTIVE` por skill (índice único parcial), identidad, versiones, porcentaje y experimento inmutables, y un canario terminado es inmutable entero. Para cambiar el porcentaje: rollback y canario nuevo.

```sh
curl -s -X POST localhost:4020/skills/prospector-event-exhibitors/versions/4/canary -H 'content-type: application/json' -d '{"percent": 10, "by": "jesus"}'
curl -s localhost:4020/skills/prospector-event-exhibitors/canary
curl -s -X POST localhost:4020/skills/prospector-event-exhibitors/canary/promote -H 'content-type: application/json' -d '{"by": "jesus"}'
# o
curl -s -X POST localhost:4020/skills/prospector-event-exhibitors/canary/rollback -H 'content-type: application/json' -d '{"by": "jesus", "reason": "más descartes que la estable"}'
```

> **Importante:** el código necesita la migración `0012_skill_canaries` (el resolver lee `skill_canaries`). Con `RUN_MIGRATIONS=true` se aplica al arrancar; a mano, aplícala antes de desplegar.

### Tests

`test/unit/experiments-gate.test.ts` fija cada criterio, el seesaw, el modo forma, el orden de la decisión, la accuracy contra etiquetas, la muestra de forma y el cuerpo del override. `test/unit/skill-canary.test.ts` fija el reparto del canario (mismo id, misma versión; reparto cercano al porcentaje con 10.000 ids; monótono al subir el porcentaje) y las ramas de harness de `skill:compare` (techos, timeout). `test/integration/harness-experiments.test.ts` recorre el experimento de harness y su candado; `test/integration/skill-canary.test.ts`, el ciclo completo del canario con runs reales del worker. `test/integration/experiments.test.ts` ejecuta el runner con proveedores guionizados (sin red) contra una BD propia: `PASS_FORM` con muestra de forma, contaminación (`409` → `FAILED`), `PASS` con `TEST`, `FAIL` por accuracy sin tocar `TEST`, inmutabilidad, y el candado (bloqueo, `PASS_FORM`, baseline obsoleta, override, rollback):

```sh
DATABASE_URL=postgres://agentos:agentos_dev@127.0.0.1:5440/agentos_wt10_experiments pnpm vitest run test/integration/experiments.test.ts
```

La revalidación: `test/unit/experiments-revalidation.test.ts` fija las reglas puras (casos ejecutados, salidas guardadas o del `informe.json`, selección de etiquetas y exclusiones P5, accuracy, veredicto, `labels_hash`, la nota y el contador del sync). `test/integration/experiments-revalidation.test.ts` recorre `PASS_FORM` con 0 etiquetas (`INSUFFICIENT`), etiquetas nuevas (`CONFIRMED`, sin casos de diseño), `REFUTED` sin nota con la versión fuera de uso y con nota y evento en canario, la inmutabilidad del experimento y de la revalidación, los endpoints y el `informe.json`:

```sh
DATABASE_URL=postgres://agentos:agentos_dev@127.0.0.1:5440/agentos_wt12_reval pnpm vitest run test/integration/experiments-revalidation.test.ts
```

El gate con revalidaciones: `test/unit/release-gate-revalidation.test.ts` fija el efecto puro de cada veredicto, `checkActivationGate` sobre una conexión simulada (`409` con `reason`, `force`, la más reciente manda, `PASS` estricto, rollback) y los detalles de `audit_log`. `test/integration/gate-revalidation.test.ts` recorre los cuatro caminos (activar skill, activar harness, arrancar canario y promote) contra una BD propia:

```sh
DATABASE_URL=postgres://agentos:agentos_dev@127.0.0.1:5440/agentos_wt13_gate pnpm vitest run test/integration/gate-revalidation.test.ts
```

## Routing de modelos por rol

El código pide un **rol**, nunca un modelo (LLD v0.1 §18). `src/providers/model-router.ts` resuelve cada rol a `(proveedor, modelo)`. Sin tocar el entorno, el routing reproduce exactamente los modelos de antes del router.

| Rol | Quién lo pide | Modelo por defecto |
|---|---|---|
| `executor_cheap` | EmailDrafter, BajasAgent, borradores de respuesta del InboxAgent (tanda 22), agentes stub y smoke | `gemini:gemini-flash-latest` |
| `executor_reasoner` | Prospector (con EventScout) y el ejecutor de `experiment:run`, `skill:compare` y el Skill Optimizer | `gemini:gemini-flash-latest` |
| `triage` | Clasificador de respuestas del InboxAgent | `gemini:gemini-flash-latest` |
| `judge` | Evaluadores `LLM_JUDGE` (`pnpm evaluate`, experimentos, optimizador) | `gemini:gemini-pro-latest` |
| `optimizer` | Clustering y propuesta del Skill Optimizer | `gemini:gemini-flash-latest` |

El rol de un agente sale de su implementación (`configuration.implementation`). Una versión puede fijar otro rol ejecutor con `configuration.model_role` (`executor_cheap`, `executor_reasoner` o `triage`; nunca `judge`).

### Precedencia

En cada resolución gana lo primero que aplique:

1. `MODEL_ROUTE_<ROL>=proveedor:modelo`, por ejemplo `MODEL_ROUTE_EXECUTOR_REASONER=gemini:gemini-3.5-flash-lite`. Proveedores: `stub`, `anthropic` y `gemini`.
1. El modelo **fijado por la versión del agente** (`agent_versions.model` y `model_provider`). Es estado versionado y gana a cualquier valor por defecto. Las versiones `stub` son fixtures de test y no se re-enrutan nunca, ni siquiera con el paso 1.
1. Las variables **antiguas**, que siguen funcionando como fallback para no romper despliegues:
   - `JUDGE_MODEL` para el rol `judge` (solo el modelo; el proveedor se infiere: `claude-*` es Anthropic y el resto, Gemini).
   - `GEMINI_MODEL` para el resto de roles. **Nunca** re-enruta una versión que fija su modelo: como antes, solo rellena lo que no lo fija (versiones nuevas de Gemini creadas por API, el modelo del optimizador y las peticiones a Gemini con un modelo que no es de Gemini).
1. La tabla del código `DEFAULT_MODEL_ROUTES`.

Si `MODEL_ROUTE_<ROL>` y su variable antigua están las dos puestas y nombran modelos distintos, gana `MODEL_ROUTE_<ROL>` y el arranque deja un aviso en el log (`[model-router] ... discrepan ...`). Las CLI lo imprimen como `aviso:`.

Los valores de `MODEL_ROUTE_*` se validan al arrancar, tanto el proceso como las CLI. Un formato inválido, un proveedor desconocido o un modelo **sin precio** en las tablas (`gemini-pricing.ts`, `ANTHROPIC_PRICING`) detienen el arranque con un mensaje que nombra la variable: un modelo sin precio costaría 0 y dejaría ciegos los presupuestos. Las variables antiguas se validan como antes, sin exigir precio; un modelo sin precio solo deja un aviso.

> **Importante:** el grounding con Google Search (EventScout, Prospector) solo existe en Gemini. Si mueves `executor_reasoner` a Anthropic, esas llamadas pierden la búsqueda.

### Independencia del juez

El juez nunca puede ser el modelo del ejecutor del mismo experimento, y los alias cuentan (`gemini-flash-latest` es `gemini-3.8-flash`). `experiment:run`, `optimize:run` y el worker del optimizador resuelven las dos rutas con `experimentRoutes` y, si coinciden, se paran antes de crear nada con un error claro: exit 2 en las CLI y el run del optimizador en `ERROR`. El runner también lo comprueba al empezar (`ExperimentAbortedError` `invalid`), antes de leer o gastar nada.

### Ejemplo: mover el juez a Anthropic sin tocar código

```sh
# runtime/agent-runtime/.env (o deployments/.env)
ANTHROPIC_API_KEY=sk-ant-...
MODEL_ROUTE_JUDGE=anthropic:claude-sonnet-5-5
```

Reinicia el runtime. El arranque valida la ruta, y `pnpm evaluate`, `pnpm experiment:run` y el optimizador ya usan `claude-sonnet-5-5` como juez. El experimento lo guarda en `config.judge` (`model`, `role` y `route_source`).

### Techo de coste del harness

El router acepta un techo (`ceiling`): nunca resuelve a un modelo más caro (entrada + salida por 1M tokens) que el techo. Si lo haría, usa el techo y la ruta lo indica en `capped`. Hoy **ninguna** harness lleva política de modelo (D1 MODEL vive en la versión del agente), así que el processor no pasa techo. Es el gancho para cuando una versión de harness tenga ese campo: se pasa como `{ ceiling }` a `routeAgentVersion` en `RunProcessor.runAgent`, sin más cambios.

### Traza

Cada llamada ya guarda el modelo exacto que la sirvió (`trace_steps.model`). Además, la traza guarda la ruta resuelta en `traces.harness.model_route` (`role`, `provider`, `model`, `source` y, si aplica, `env`). No hace falta migración: es un campo del jsonb existente.

### Costes y la subida de 2027: `pnpm models:costs`

El 2027-01-01, `gemini-3.6-flash`, `gemini-3.7-flash` y `gemini-3.8-flash` (la que sirve `gemini-flash-latest`) duplican precio: la entrada pasa de 0,75 a 1,50, la salida de 3,75 a 7,50 y la caché de 0,075 a 0,15 USD por 1M tokens. `pnpm models:costs` es de solo lectura y muestra:

- Cada rol con su modelo actual, el precio de hoy, el precio desde la fecha (`--at`, por defecto `2027-01-01`) y el cambio en %.
- El volumen de los últimos `--days` días (30 por defecto) con el routing actual: ejecuciones de agentes (tokens reales, re-tarificados), experimentos (ejecutor y juez) y llamadas propias del optimizador. Los experimentos y el optimizador solo guardan EUR, así que se escalan por el cociente de precios. Cada fila trae el coste real, el proyectado hoy y el proyectado en la fecha, con totales por rol.

```sh
pnpm models:costs                                   # routing actual, último mes, precios 2027
pnpm models:costs -- --tenant publiexpe --days 30 --json
# ¿Y si movemos el Prospector a flash-lite antes de la subida?
MODEL_ROUTE_EXECUTOR_REASONER=gemini:gemini-3.5-flash-lite pnpm models:costs
```

Los mismos datos están por HTTP en `GET /metrics/model-costs?since=&until=&at=2027-01-01` (sin ventana, los últimos 30 días). La proyección es solo de tokens: el grounding (que se cobra por consulta) y las tools no cambian con el precio por token y no se modelan.

## Skill Optimizer

El Skill Optimizer (LLD v0.1 §18, MVP-3) recorre solo el ciclo de mejora de una skill: cosecha sus fallos en producción, los agrupa por patrón, propone una candidata acotada, la pasa por un experimento contra la versión `ACTIVE` y deja la decisión del Release Gate. **Nunca activa nada:** si el gate da `PASS` o `PASS_FORM`, deja en Twenty una tarea (desde la tanda 19; antes, una nota) «Propuesta de promoción — `<skill>` v`<N>`», en estado TODO y con vencimiento a 3 días, y la activación sigue siendo una decisión humana por `POST /skills/:id/versions/:v/activate`, que vuelve a comprobar el gate. El código está en `src/optimizer/`.

Hoy solo hay optimizador para `prospector-event-exhibitors` (la única skill con runner de experimentos), con el dominio de datasets `prospeccion`.

### Tabla `optimization_runs`

`id`, `tenant_id`, `skill_name`, `base_version` (la `ACTIVE` al pedir el run), `status`, `config` (dataset, presupuestos, mínimos), `failure_clusters` (clusters con sus fallos), `proposed_ops` (operaciones aplicadas con su tamaño), `candidate_version`, `experiment_id`, `verdict` (decisión del gate), `cost_eur` (optimizador + experimento), `details` (cosecha, fallos, comprobación de datos, dataset, marcas P5, intentos del modelo, experimento, nota y cierre humano), `error`, `created_at`, `updated_at` y `created_by`. Sin `DELETE` (trigger) y con un solo run abierto por skill (índice único parcial).

```
PENDING → HARVESTING → CLUSTERED → CANDIDATE_CREATED → EXPERIMENT_RUNNING → GATE_PASS | GATE_FAIL
              │                           │                    │
              └──── BLOCKED_NO_DATA ──────┴────────────────────┘     (cualquier estado abierto → ERROR)
GATE_PASS → PROMOTED | DISCARDED (humano)        GATE_FAIL → DISCARDED (humano)
```

Cada transición es un `UPDATE … WHERE status IN (<orígenes válidos>)`: dos procesos nunca mueven el mismo run y una transición no válida no escribe nada.

### Qué hace un run

1. **Cosecha de fallos** (solo lectura) de las ejecuciones reales que inyectaron exactamente la versión `ACTIVE` (`traces.skill_versions` con `source: db`; sin modelo `stub` ni agentes `[TEST]`):
   - Veredictos humanos negativos (`kind = 'HUMAN'`, `details.actor.human = true`). Por hipótesis cuenta el último; `DISCARDED` y `EDITED` son fallos, y el `EDITED` lleva la corrección del comercial (`edited_fields`).
   - Fallos de los evaluadores RULE duros (`rule.discard_confidence_low`, `rule.source_urls_known`) sobre las últimas trazas, como `pnpm evaluate` (sin LLM).

   Con menos de `min_failures` fallos (3 por defecto) termina en `BLOCKED_NO_DATA` sin llamar a ningún modelo.
1. **Comprobación de datos (P5)**, en simulación: cosecha el dataset (`prospeccion-v1` por defecto) sin escribir y cuenta los casos etiquetados de `VALIDATION` sin quemar, quitando las entidades de los fallos (son material de diseño de este run). Con menos de `min_labeled_validation` (5 por defecto) termina en `BLOCKED_NO_DATA` y el mensaje dice cuántos faltan y cuántos están quemados.
1. **Clustering** con el rol `optimizer` del [routing](#routing-de-modelos-por-rol) (`MODEL_ROUTE_OPTIMIZER`, si no `GEMINI_MODEL`, si no `gemini-flash-latest`). Los fallos van en un bloque `DATOS_NO_CONFIABLES`; la respuesta se valida con zod (ids conocidos, un fallo en un cluster como mucho) y se reintenta una vez con el error.
1. **Candidata:** el modelo propone como mucho 5 operaciones (`ADD`, `REMOVE`, `REPLACE`, `MOVE`, `REORDER`) sobre el texto `ACTIVE`, cada una con su `why` y los clusters que ataca. `src/skills/edit-ops.ts` las aplica con los topes de 35 % borrado y 50 % añadido, y la regla de contenido web no confiable debe quedar intacta. Si los topes la rechazan, reintenta una vez pidiendo ser más conservador; si vuelve a fallar, `ERROR` con los dos intentos en `details.proposal_attempts`. La versión se crea `DRAFT` con el servicio de skills, con un `change_reason` que cita el run y los clusters, y `metadata` con las operaciones, su tamaño y los datos de diseño.
1. **Dataset y P5:** construye la versión siguiente del dataset (los casos quemados siguen quemados y van a `TRAIN`) y marca con `markUsed` como `design` (experimento `OPT-xxxxxxxx`) los casos de las entidades de los fallos **antes** del experimento. Vuelve a contar `VALIDATION` y, si no llega al mínimo, `BLOCKED_NO_DATA`.
1. **Experimento:** el runner de `pnpm experiment:run`, con la `ACTIVE` como baseline y la candidata, sobre ese dataset (por uuid) y con un CRM en memoria (`MemoryTwenty`: nada llega a Twenty). Registra `experiment_id` y el veredicto.
1. **Gate:** `PASS` o `PASS_FORM` → `GATE_PASS` y tarea en Twenty (TODO, vence a 3 días, idempotente por título) con los clusters que ataca, el Δ del composite, el coste y los comandos de activación, de cierre del run y de rollback. `FAIL` o `INCONCLUSIVE` → `GATE_FAIL`. Un fallo al escribir la tarea no deshace el `GATE_PASS`: queda en `details.task.error` (los runs anteriores a la tanda 19 guardan `details.note`).

### API y CLI

```sh
# Lanza un run (lo procesa el worker: cola {QUEUE_NAME}-optimizer, un intento, concurrencia 1)
curl -s -X POST localhost:4020/optimizer/skills/prospector-event-exhibitors/run -H 'x-tenant-id: publiexpe' \
  -H 'content-type: application/json' -d '{"datasetName": "prospeccion-v1"}'
curl -s "localhost:4020/optimizer/runs?skill=prospector-event-exhibitors" -H 'x-tenant-id: publiexpe'
# Tras activar la candidata (POST /skills/:id/versions/:v/activate), cierra el run
curl -s -X POST localhost:4020/optimizer/runs/<id>/close -H 'x-tenant-id: publiexpe' \
  -H 'content-type: application/json' -d '{"outcome": "PROMOTED", "by": "<quién>"}'

# Lo mismo en este proceso (Gemini; escribe en DATABASE_URL y la nota en Twenty)
pnpm optimize:run --skill prospector-event-exhibitors --dry-run   # cosecha y comprobación de datos: no escribe ni llama a modelos
pnpm optimize:run --skill prospector-event-exhibitors --dataset prospeccion-v1 --budget 0.30 --today 2026-10-07
```

El cuerpo de `POST /optimizer/skills/:name/run` es opcional: `datasetName` (o `dataset_name`), `budget_eur` (experimento, 0,30), `llm_budget_eur` (clustering y propuesta, 0,05), `repeat` (2), `min_labeled_validation` (5), `min_failures` (3), `today` y `created_by`. La CLI admite las mismas opciones (`--dataset`, `--budget`, `--llm-budget`, `--repeat`, `--min-labeled`, `--min-failures`, `--today`), además de `--tenant`, `--created-by`, `--no-judge` y `--no-note`. Código de salida de la CLI: `0` `GATE_PASS`, `3` `GATE_FAIL`, `4` `BLOCKED_NO_DATA`, `1` `ERROR` y `2` argumentos no válidos.

- Sin cola (rol `api` sin Redis), la API responde `503`. Si Redis falla al encolar, el run pasa a `ERROR` y la API responde `503`: repite la petición.
- Al arrancar, el worker cierra como `ERROR` los runs abiertos sin progreso desde hace 6 horas (un worker que murió), para que la skill se pueda optimizar de nuevo.
- Manual o [programado](#programado). El optimizador no es un agente, así que no se registra como `TaskDefinition`: el run programado lo encola un temporizador del rol `scheduler`, por el mismo camino que la API.
- Coste: el clustering y la propuesta son de dos a cuatro llamadas a Gemini Flash (céntimos, con techo `llm_budget_eur`); el experimento gasta como mucho su presupuesto (`budget_eur`). Un run bloqueado no gasta nada.

> **Importante:** con los datos del 2026-10-07 (`publiexpe`), un run de `prospector-event-exhibitors` termina en `BLOCKED_NO_DATA` sin coste: la v3 activa no tiene fallos registrados y `prospeccion-v1` no tiene casos etiquetados de `VALIDATION` sin quemar (los 10 casos etiquetados ya están quemados por experimentos anteriores). Hacen falta veredictos humanos nuevos en Twenty. Compruébalo con `pnpm optimize:run --skill prospector-event-exhibitors --dry-run`.

### Programado

Con `OPTIMIZER_SCHEDULE_ENABLED=true`, el rol `scheduler` (también `RUNTIME_ROLE=all`) encola un run por cada skill de `OPTIMIZER_SCHEDULE_SKILLS` según `OPTIMIZER_SCHEDULE_CRON`, en hora de `Europe/Madrid`. Por defecto, los miércoles a las 09:00: después del scout del lunes y de que el comercial etiquete el martes. Está desactivado por defecto: actívalo en el compose. El código está en `src/optimizer/schedule-job.ts` y sigue el patrón del [archivado programado](#archivado-programado): un temporizador dentro del proceso.

- **El mismo run que el manual.** La API y el job pasan por `launchOptimizationRun` (`src/optimizer/launch.ts`): mismas comprobaciones, presupuestos por defecto (0,30 € de experimento, 0,05 € del optimizador) y cola `{QUEUE_NAME}-optimizer`. El run lleva `created_by: optimizer-schedule`.
- **Una vez por ventana, también tras reiniciar.** La ventana de un instante va del último disparo del CRON hasta el siguiente. Cada minuto, el job calcula la ventana sin tocar la BD. En el primer tick de cada ventana pregunta a `optimization_runs` si la skill tiene un run abierto o creado dentro de la ventana, por quien sea (el job, una persona u otra réplica). Si lo tiene, la ventana cuenta como disparada; si no, lanza uno. Después recuerda la respuesta en memoria hasta la ventana siguiente. No guarda nada más: el propio run es el registro del disparo.
- **Recuperación limitada.** Si el proceso estaba parado a la hora del disparo, dispara al arrancar si no han pasado más de 12 horas. Pasado ese margen, espera a la ventana siguiente: activar el job un viernes no dispara la ventana del miércoles anterior.
- **Run abierto:** se salta con un log `INFO`, sin `ERROR` ni auditoría. Si dos réplicas compiten, el índice único de run abierto deja pasar una y la otra lo registra como saltado.
- **Auditoría:** cada encolado real deja una fila en `audit_log` con `action: optimizer.scheduled_run`, `actor: system`, `method: JOB`, `route: job:optimizer-schedule` y en `payload` la skill, el id del run, la versión base, el CRON y el inicio de la ventana. Un tick que no dispara no audita.
- **`BLOCKED_NO_DATA` es lo normal muchas semanas** (sin fallos nuevos o sin `VALIDATION` sin quemar): el worker cierra el run antes de llamar a ningún modelo, sin coste, con un log `INFO`. No escribe nada en Twenty: la tarea «Propuesta de promoción» solo aparece con `GATE_PASS`.
- **Nada se promueve solo.** El job solo encola. La activación por el Release Gate y el cierre del run siguen siendo humanos.
- Con un CRON o una skill no válidos, el job no arranca y el log dice por qué (`GET /optimizer/schedule` lo muestra en `errors`).

```sh
curl -s localhost:4020/optimizer/schedule -H 'x-tenant-id: publiexpe'
# {"schedule":{"enabled":true,"cron":"0 9 * * 3","timezone":"Europe/Madrid","skills":["prospector-event-exhibitors"],
#   "next_fire":"2026-10-14T07:00:00.000Z","last_fire":{"run_id":"…","status":"BLOCKED_NO_DATA","fired_at":"…","cost_eur":0},…}}
```

> **Nota:** `GET /optimizer/schedule` muestra la configuración del proceso que responde (rol `api`) y el último disparo leído de `optimization_runs`. El job corre en el rol `scheduler`: comparte las variables `OPTIMIZER_SCHEDULE_*` entre los dos servicios.

### Tests

`test/unit/optimizer-schedule.test.ts` (sin BD) fija la configuración, la ventana del CRON en `Europe/Madrid` con los dos cambios de hora, un disparo por ventana con reinicio simulado, el margen de recuperación, el salto con run abierto y la auditoría. `test/integration/optimizer-schedule.test.ts` (PostgreSQL) dispara de verdad: encola, el run termina en `BLOCKED_NO_DATA` sin coste, deja una fila `optimizer.scheduled_run` y un segundo tick no duplica.

`test/unit/optimizer.test.ts` (sin red ni BD) fija las transiciones, la configuración, la validación del clustering y de la propuesta, los topes rechazados → reintento conservador → error, la comprobación de datos P5, el `change_reason` y la nota (idempotente, sin activar). `test/integration/optimizer.test.ts` (PostgreSQL, proveedores guionizados y CRM en memoria) recorre un run completo hasta `GATE_PASS` con nota, marcas P5 de diseño y activación humana por el Release Gate (`PROMOTED`); `GATE_FAIL`; `BLOCKED_NO_DATA` por `VALIDATION` quemada y por falta de fallos; `ERROR` por los topes; la API y la recuperación de runs huérfanos:

```sh
DATABASE_URL=postgres://agentos:agentos_dev@127.0.0.1:5440/agentos_wt11_optimizer pnpm vitest run test/integration/optimizer.test.ts
```

## Research

Cada expositor relevante que el Prospector escribe en Twenty (llega al paso de la señal) recibe además un registro `research` (LLD v0.1 §5.2; `research.result.v1` del LLD v0.2 §7.4) con la tool `create_research`, vinculado a la empresa y a la señal y con el `agentExecutionId`. Una investigación no se sobrescribe: cada ejecución crea la suya; dentro de una ejecución, la tool deduplica por ejecución + empresa + tipo.

- **Sin llamadas extra al LLM.** El research se compone con lo que el run ya tiene (`src/agents/exhibitor-research.ts`): datos del catálogo, ficha del expositor, dominio verificado y URLs visitadas.
- **El `summary` dice lo observado**, nunca la valoración del modelo (esa está en la hipótesis): en qué feria figura y según qué catálogo, el sector indicado, la web y de dónde sale, y la descripción del catálogo si la hay. El texto del catálogo pasa por `scrubUnknownUrls`.

| Campo | Modo scout | Modo directo |
|---|---|---|
| `researchType` | `COMPANY_PROFILE` (perfil del expositor) | `EVENT_EXHIBITORS` (expositor de la lista recibida) |
| `query` | `Ficha del expositor «X» en el catálogo de {feria} ({URL}) y su página de expositor.` | `Expositor «X» de {feria} en la lista recibida (modo directo).` |
| `sources` | Solo fuentes conocidas del `SourceLedger`: página del catálogo, ficha del expositor y portada de la web si se descargó | `event.source_url` o, sin ella, la web de la empresa |
| `structuredResult` | `profile` (`legalName`, `sector`, `website`), `signals[]` (la feria) y `dataQuality.missingFields` | Igual |

`confidence` mide cuántos datos del perfil están verificados, no el encaje comercial: 0,5 por figurar como expositor en una fuente, +0,2 con web, +0,1 con sector y +0,1 con descripción (máx. 0,9; en modo directo sin `source_url`, 0,1 menos).

Contadores en `output.counters`: `research_created`, `research_existing` y `research_errors`. Un fallo de `create_research` no detiene el expositor ni cuenta en `errors`. El `agentRunSummary` los resume. La política de tools del Prospector incluye `create_research` (8 tools) y `max_calls_per_execution` sube a 1.800.

Prueba en vivo opcional (`RESEARCH_LIVE=1`, ~0,013 €, en tu propia BD): `test/integration/research-live.test.ts` ejecuta el scout sobre `RESEARCH_LIVE_EVENT_URL` (por defecto `https://www.gastronoma.es`) con 3 expositores y comprueba en Twenty cada research, su empresa, su señal y que sus fuentes son URLs visitadas.

## Tools

Capa de tools del LLD v0.2 (secciones 5.2, 5.7 y 10). Los agentes no llaman a Twenty directamente: reciben un `AgentToolbox` (`ctx.tools`) que solo ejecuta las tools permitidas por la versión del agente.

### Contrato

Cada tool (`src/tools/types.ts`) declara `id` (snake_case, el que se usa en la allowlist), `name`, `version`, `description`, `inputSchema` y `outputSchema` (zod), `riskLevel`, `sideEffects`, `approvalPolicy`, `permissions`, `timeoutMs`, `outputTrust` y `enabled`. `toToolSpec()` exporta el `inputSchema` a JSON Schema para el proveedor LLM.

Clases de riesgo: `READ`, `LOW_WRITE`, `HIGH_WRITE`, `EXTERNAL_SIDE_EFFECT` y `DESTRUCTIVE`.

El `ToolRegistry` rechaza al registrar:

- ids que no son snake_case o que ya existen;
- **cualquier tool `DESTRUCTIVE`**, aunque declare `NEVER_AUTONOMOUS`;
- tools con efectos de `HIGH_WRITE` o superior sin `approvalPolicy`.

### Tools disponibles

Las de Twenty usan `TWENTY_BASE_URL` y `TWENTY_API_KEY` y tienen `outputTrust = trusted`. `fetch_url` y `render_url` leen la web y su salida es `untrusted`.

| Tool | Riesgo | Efectos | Idempotencia |
|---|---|---|---|
| `find_company` | `READ` | No | — |
| `get_company` | `READ` | No | — |
| `upsert_company` | `LOW_WRITE` | Sí | Por dominio normalizado: `publi:company:create:domain:{domain}` |
| `create_signal` | `LOW_WRITE` | Sí | Empresa + tipo + `eventDate` + `sourceDomain`; con `dedupeBySourceUrl` (señales de empresa, tanda 21), empresa + tipo + URL exacta del artículo |
| `create_research` | `LOW_WRITE` | Sí | Ejecución + empresa + `researchType` |
| `create_hypothesis` | `LOW_WRITE` | Sí | Empresa + `name` (por defecto `{empresa} — {need}`) |
| `create_agent_run_summary` | `LOW_WRITE` | Sí | `agentExecutionId` |
| `get_hypothesis` | `READ` | No | — (hipótesis con empresa, señal y decision maker, `depth=1`) |
| `set_hypothesis_draft` | `LOW_WRITE` | Sí | Solo escribe si la hipótesis no tiene borrador (`emailStatus` vacío); nunca toca `DRAFT`, `READY`, `SENDING` ni `SENT`. No envía nada |
| `create_note` | `LOW_WRITE` | Sí | Empresa + título; adopta una nota huérfana con el mismo título |
| `get_note` | `READ` | No | — (título y markdown de una nota; salida `untrusted`) |
| `update_note` | `LOW_WRITE` | Sí | Solo añade líneas al final; las que ya están (coincidencia exacta) se omiten. Nunca edita ni borra contenido |
| `revert_hypothesis_draft_status` | `LOW_WRITE` | Sí | Pone `emailStatus = DRAFT` solo si sigue en `READY` (relee antes de escribir) y el `PATCH` lleva solo ese campo. Solo puede hacer el envío menos probable. Ningún agente la tiene en su política: la usa email-ops |
| `upsert_person` | `LOW_WRITE` | Sí | Por email (`emails.primaryEmail`, sin distinguir mayúsculas): una Persona existente solo se **completa** (nombre, cargo o empresa vacíos), nunca se pisa. `info@`, `comercial@`, `rrhh@`, `noreply@`... se omiten sin escribir: no son personas |
| `upsert_opportunity` | `LOW_WRITE` | Sí | Por empresa: reutiliza su Oportunidad **abierta** (etapa que no sea de cierre); si no hay, la crea en la primera etapa del pipeline, sin importe. Engancha la nota de la respuesta. Solo el InboxAgent |
| `create_reply_task` | `LOW_WRITE` | Sí | Título «📬 Responder a <persona/empresa>» + oportunidad (o empresa): una tarea abierta igual se reutiliza; adopta una huérfana. Solo el InboxAgent |
| `list_sent_hypotheses` | `READ` | No | — (hipótesis del tenant con `emailStatus = SENT`, con empresa, `need`, `whyNow`, destinatario y asunto; salida `untrusted`). Solo el FollowUpAgent |
| `list_calendar_events` | `READ` | No | — (eventos del calendario sincronizado en Twenty que empiezan en una ventana, con asistentes; `calendar: no_channel` sin canal sincronizado; salida `untrusted`). **Nunca crea, cambia ni responde un evento**. Solo el MeetingSyncAgent |
| `list_open_opportunities` | `READ` | No | — (oportunidades abiertas con empresa, dominio, Personas y sus emails, punto de contacto e hipótesis del tenant; salida `untrusted`). Solo el MeetingSyncAgent |
| `mark_opportunity_meeting` | `LOW_WRITE` | Sí | Nota «📅 Reunión detectada — <fecha>» por oportunidad (buscada por título): deja la nota y pasa a la etapa de reunión **solo desde una etapa anterior**; nunca retrocede ni toca etapas posteriores o de cierre. Solo el MeetingSyncAgent |
| `get_meeting_brief_context` | `READ` | No | — (tanda 24: etapa, importe y cierre de una Oportunidad, empresa, punto de contacto con cargo, Personas, hipótesis del tenant con su origen, nota de cualificación y, si se pide, el estado de una tarea; salida `untrusted`). Solo el MeetingSyncAgent |
| `append_crm_task_section` | `LOW_WRITE` | Sí | Tanda 24: añade una sección markdown **al final** del cuerpo de una tarea vinculada a la Oportunidad indicada, una vez por cabecera; nunca cambia el texto existente, el título, el estado ni el vencimiento, y no escribe en una tarea `DONE`. Solo el MeetingSyncAgent |
| `read_setter_crm` | `READ` | No | — (una lectura por `op`: buzón de una ventana, direcciones con mensajes anteriores, mensajes de unas direcciones, oportunidades abiertas por etapa, tareas del sistema vencidas, señal de unas hipótesis, nombres de empresa; lo ilegible vuelve como `no_disponible`; salida `untrusted`). Solo el SetterReportAgent |
| `create_report_note` | `LOW_WRITE` | Sí | Nota interna **sin destinos** (no se vincula a ningún registro), idempotente por título entre las notas de los últimos 14 días; una existente se devuelve sin editarla. Solo el SetterReportAgent |
| `prepare_outbox_draft` | `LOW_WRITE` | Sí | Tanda 26: pone en la Bandeja de salida (`outboundEmail`, estado `DRAFT`) el borrador que ya está en una tarea, la enlaza con un TaskTarget y añade al cuerpo la línea «Apruébalo y envíalo desde la Bandeja de salida: <enlace>». Nunca para un destinatario de la lista de supresión (si la lista no se puede leer, no crea nada). Idempotente por tarea y toque. Sin la App sincronizada responde `unavailable`. **No envía nada**. FollowUpAgent e InboxAgent |
| `list_stuck_outbox_drafts` | `READ` | No | — (tanda 26: registros de la Bandeja de salida del tenant que llevan más de 30 minutos en `SENDING`; `unavailable` sin la App sincronizada; salida `untrusted`). Solo el FollowUpAgent |
| `fetch_url` | `READ` | No | — (consulta [Seguridad del contenido web](#seguridad-del-contenido-web)) |
| `render_url` | `READ` | No | — (consulta [Render de JavaScript](#render-de-javascript-render_url)) |
| `catalog_search_products` | `READ` | No | — (consulta [Catálogo](#catálogo-catalog-service); salida `untrusted`) |
| `catalog_get_product` | `READ` | No | — (ficha completa, lápidas incluidas) |
| `catalog_estimate_customization` | `READ` | No | — (estimación orientativa del marcaje; los 4 parámetros obligatorios) |
| `catalog_list_families` | `READ` | No | — |
| `catalog_describe` | `READ` | No | — (vocabulario de filtros y límites) |

`create_signal` acepta `companyId` opcional: sin él crea una **señal a nivel de evento** (una feria sin empresa asociada todavía), deduplicada entre las señales sin empresa por tipo + `eventDate` + `sourceDomain`.

Los objetos de la App no tienen campo `idempotencyKey`, así que cada tool de escritura busca primero un registro con su clave natural. Si existe, devuelve `created: false` y el registro existente en vez de crear un duplicado. Todos los `create_*` escriben `tenantId` (el tenant de la ejecución, `publiexpe` por defecto) y aceptan `companyId` y, según el objeto, `signalId` o `decisionMakerId`.

`upsert_company` nunca sobrescribe una empresa existente: los datos que edita el equipo comercial prevalecen. Si pierde una carrera contra otra escritura (Twenty tiene un índice único sobre `domainName`), devuelve la empresa ganadora.

### Política de tools del agente

La allowlist vive en `configuration.tool_policy` de la `agent_version`. Sin `tool_policy`, el agente no puede usar ninguna tool.

```json
{ "tool_policy": ["find_company", "upsert_company", "create_signal"] }
```

Forma completa (también acepta camelCase):

```json
{
  "tool_policy": {
    "allow": ["find_company", "upsert_company", "create_signal"],
    "max_calls_per_execution": 60,
    "max_calls_per_tool": { "upsert_company": 20 },
    "max_risk_level": "LOW_WRITE"
  }
}
```

El techo de riesgo por defecto es `LOW_WRITE` y nunca puede ser `DESTRUCTIVE`.

### Ejecución y trace

El `ToolExecutor` (uno por ejecución) aplica, en orden: allowlist, registro, `enabled`, techo de riesgo, límites de llamadas, validación de entrada, timeout y validación de salida. Cada llamada, incluidos los rechazos, genera un paso `TOOL` en el trace con `tool`, `tool_input`, `tool_output`, `output` (`status`, `riskLevel`, `sourceTrust`, `idempotencyKey`) y, si falla, `error.code`:

| Código | Causa |
|---|---|
| `TOOL_NOT_ALLOWED` | Fuera de la allowlist, por encima del techo de riesgo o `DESTRUCTIVE` |
| `TOOL_NOT_FOUND` / `TOOL_DISABLED` | No registrada o deshabilitada |
| `TOOL_CALL_LIMIT` | Superado `max_calls_per_execution` o `max_calls_per_tool` |
| `INVALID_INPUT` / `INVALID_OUTPUT` | No cumple el esquema zod |
| `TOOL_TIMEOUT` / `TOOL_ERROR` | Timeout de la tool o excepción |
| `TWENTY_*` | Error de Twenty (`TWENTY_NOT_CONFIGURED`, `TWENTY_BAD_REQUEST`, `TWENTY_RATE_LIMITED`...) |
| `TWENTY_TENANT_MISMATCH` | El registro pedido (lectura por id o escritura) es de otro tenant. Consulta [Tenancy en Twenty](#tenancy-en-twenty) |

### TwentyClient

`src/integrations/twenty/client.ts` es un cliente REST tipado sobre `/rest/{objeto}` con `list`, `get`, `create`, `update`, `ping` y `health` (`GET /healthz`, sin API key, para la espera al arrancar). **No tiene método de borrado.**

- Timeout por petición (`TWENTY_TIMEOUT_MS`) combinado con la cancelación de la ejecución.
- Reintentos con backoff exponencial para `429` y `5xx`; respeta `Retry-After`.
- Los errores de red y los timeouts solo se reintentan en `GET`. Un `POST` ambiguo no se repite a ciegas: la tool vuelve a buscar antes de crear.
- La API key no aparece en logs, errores ni trace.

Formas de campo verificadas contra Twenty 2.45:

| Tipo | Forma en la API REST |
|---|---|
| `LINKS` | `{ primaryLinkUrl, primaryLinkLabel, secondaryLinks: [] }`. En `Company.domainName`, Twenty quita el esquema al guardar (`https://acme.com` → `acme.com`) |
| `CURRENCY` | `{ amountMicros, currencyCode: "EUR" }`, con 1 EUR = 1 000 000 micros |
| `SELECT` | Valor en MAYÚSCULAS; cualquier otro valor devuelve `400` |
| `DATE` / `DATE_TIME` | `YYYY-MM-DD` / ISO 8601 |
| `ARRAY` / `RAW_JSON` | `string[]` / JSON libre |
| `RELATION` N:1 | Columna de unión: `companyId`, `commercialSignalId`, `decisionMakerId` |

### Tenancy en Twenty

Hay un solo workspace de Twenty y en él escriben también los tenants de test (`it-*`, `experiments`...). Los objetos de la App llevan el campo `tenantId` (C6), así que el runtime filtra por tenant en el cliente, no tool a tool:

- **Objetos con `tenantId`** (`TENANT_SCOPED_OBJECTS`): `commercialSignals`, `researches`, `commercialHypotheses`, `agentRunSummaries` y `agentOsDailyMetrics`.
- **Lecturas.** `list(objeto, { tenantId })` añade el filtro `tenantId[eq]` al filtro de la llamada (`and(...)`) y, por si un servidor lo ignorara, descarta en el cliente los registros de otro tenant. `get(objeto, id, { tenantId })` responde `TWENTY_TENANT_MISMATCH` si el registro es de otro tenant: nunca lo devuelve como propio.
- **Registros sin tenant.** Un registro creado a mano en la interfaz de Twenty deja `tenantId` vacío. Esos registros son del tenant al que sirve el runtime (`DEFAULT_TENANT_ID`, por defecto `publiexpe`, el `ownerTenantId` del cliente): su filtro es `or(tenantId[eq]:"publiexpe",tenantId[is]:NULL,tenantId[eq]:"")`. Para cualquier otro tenant, solo `tenantId[eq]`.
- **Escrituras.** Todos los `create_*` escriben `tenantId` y su búsqueda previa (find-before-create) solo mira los registros del tenant: un registro de otro tenant con la misma clave natural nunca se devuelve como "existente". Las tools que modifican (`expire_signal`, `set_hypothesis_draft`, `revert_hypothesis_draft_status`) releen el registro con `tenantId` antes del `PATCH`, así que uno de otro tenant se rechaza con `TWENTY_TENANT_MISMATCH` sin escribir nada. `update(objeto, id, datos, { tenantId })` hace esa misma relectura para quien no lea antes.
- **Tools filtradas.** `list_event_signals` (y con ella el round-robin del [modo señales](#modo-señales-ferias-calificadas)), `expire_signal`, `get_hypothesis` (una señal enlazada de otro tenant sale como `null`), `set_hypothesis_draft`, `revert_hypothesis_draft_status`, `get_company` (solo las señales, investigaciones e hipótesis del tenant) y las búsquedas previas de `create_signal`, `create_research`, `create_hypothesis` y `create_agent_run_summary`. El tenant es el del `ToolExecutor` de la ejecución (`ctx.tenantId`).
- **Webhooks.** El evaluador HUMAN y la [prospección al calificar](#señal-calificada--prospección-dirigida-prospect-on-qualified) ignoran un registro cuyo `tenantId` no esté vacío y no sea `DEFAULT_TENANT_ID`: responden `200` con `status: "ignored"` y `foreign_tenant`, y el runtime lo registra con un `warn`. Antes de la tanda 16 lo procesaban con el tenant del registro.
- **Sin tenant a propósito.** Email-ops (el guardarraíl de `READY` y el registro de `SENT`) no filtra: protege el buzón del workspace, que comparten todos los tenants, y solo puede hacer un envío menos probable. Los `SENT` de otro tenant quedan en `email_sends` bajo ese tenant y el triaje de entrada, que cruza `email_sends` por tenant, no los ve.

#### Limitaciones

- Los objetos estándar de Twenty **no tienen `tenantId`**: `companies`, `people`, `opportunities`, `tasks`, `notes`, `noteTargets` y `taskTargets` son comunes a todos los tenants del workspace. Desde la tanda 19 también `upsert_person`, `upsert_opportunity` y `create_reply_task`: una Persona, Oportunidad o Tarea creada por un tenant de test la ve (y la deduplica) cualquier otro; por ejemplo, la Oportunidad abierta de una empresa es una sola para todos los tenants. Solo la hipótesis que da nombre a la oportunidad se lee con filtro de tenant. `find_company`, `upsert_company`, `get_company` (la empresa en sí), `create_note`, `get_note` y `update_note` no pueden filtrar por tenant; una empresa o una nota creada por un tenant de test la ve cualquier otro. El triaje de entrada busca la empresa por dominio (`find_company`) con este mismo alcance. No se añade el campo a esos objetos desde el runtime: es un cambio de la App.
- El filtro por tenant no protege de un `id` de otro tenant que se pase a un `create_*` como relación (`signalId`, `decisionMakerId`): la relación se escribe tal cual.
- Twenty no tiene escritura condicional: entre la relectura y el `PATCH` queda la ventana de una petición REST.

### Catálogo (Catalog Service)

Lado Commercial OS del [contrato del conector v1.1](../../docs/catalog-connector-contrato.md) (operación: [catalog-service.md](../../docs/catalog-service.md)). Apagado por defecto (`CATALOG_ENABLED=false`).

- `src/integrations/catalog/`: tipos zod del contrato (`types.ts`; todo importe es `basis: "INDICATIVE"` o la respuesta se rechaza), cliente REST (`client.ts`: Bearer `pxcat_`, timeout de 10 s, reintentos suaves, `429` con `Retry-After` hasta 3 veces, cursor, rechazo de un `MAJOR` de contrato distinto de 1), stub fiel (`stub.ts`, fixtures en `fixtures/catalog/`: seis operaciones, lápida `REMOVED` incluida), caché en memoria (`cache.ts`: familias y `describe` 1 h, ficha 10 min, búsqueda 5 min; la estimación no se cachea; nada en base de datos) y `CatalogService` (`service.ts`).
- **Red:** el cliente queda exento del guard anti-SSRF **solo** para el origen exacto de `CATALOG_BASE_URL` (`egress.ts`); cualquier otro host, también tras una redirección, pasa el guard general, y el token nunca sale de ese origen. `fetch_url`, `render_url` y los webhooks no cambian.
- **Confianza:** las tools son `outputTrust: untrusted`. Los textos de proveedor (nombres, descripciones, materiales) llegan al LLM solo dentro de un bloque `<<<DATOS_NO_CONFIABLES …>>>` (`catalogCandidatesPrompt` en `prompt.ts`); ids, SKU, importes y cantidades van fuera.
- **Gate de salud y modo degradado** (`src/worker/catalog-gate.ts`): antes de una ejecución cuya política incluye tools de catálogo, el worker lee `/health` (caché de 60 s). Fallo = sin respuesta, error de red, `503`, `401`/`403` o `MAJOR` desconocido; `degraded` no es fallo. Si falla, la ejecución sigue **sin catálogo** (las tools responden `CATALOG_UNAVAILABLE`) y, como mucho una vez al día por tenant (día de Madrid), deja una tarea ⚠️ «Catálogo no disponible» en Twenty (desde la tanda 19; antes, una nota), en estado TODO y con vencimiento el mismo día, y el evento `catalog.unavailable`. Nunca correo. El trace lleva un paso `THINK` con la decisión del gate.
- **Hipótesis con productos reales** (`src/agents/prospector-catalog.ts`): solo si la skill resuelta lleva la marca `[[capacidad:catalogo]]`. El Prospector busca con `catalog_search_products` (una búsqueda por producto genérico, como mucho 3), una segunda llamada al LLM elige de 0 a 3 candidatos, el código descarta lo que no sea un candidato real (productId **y** sku) y confirma la ficha (`ACTIVE`). La salida lleva `results[].recommended_products` `[{ productId, sku, name, priceHint }]`; en Twenty van al campo existente `recommendedProducts` (`Nombre · ref. SKU · id productId`, antes que las familias genéricas) y a la evidencia con el precio como orden de magnitud («en torno a X-Y €/ud antes de personalización, orientativo, sin IVA»). Cualquier fallo deja la hipótesis como antes.
- **Skill candidata:** `pnpm seed` crea una versión **DRAFT** de `prospector-event-exhibitors` con la sección «Productos reales del catálogo» (`src/seed/catalog-skill-seed.ts`). Nunca se activa sola: pasa por el Release Gate y una persona.
- **API:** `GET /catalog/health[?fresh=true]` (solo lectura): lo que ve el gate; `200` disponible o apagado, `503` encendido y caído.
- **Arranque:** con el catálogo encendido, una configuración inválida (proveedor, origen no http(s), falta de token) detiene el proceso; un host que no resuelve solo avisa (la VPN puede llegar después).

### Probar una tool real con SmokeAgent

`SmokeAgent` (`configuration.implementation = "smoke"`) no usa LLM: ejecuta la lista `input.tool_calls` con el executor real. Un valor `{ "$ref": "0.company.id" }` toma el resultado de una llamada anterior.

```sh
AGENT_ID=$(curl -s -X POST $B/agents -H "$H" -H "$J" -d '{"name":"Smoke tools","version":{"configuration":
  {"implementation":"smoke","tool_policy":["upsert_company","create_signal"]}}}' | jq -r .agent.id)

curl -s -X POST $B/executions -H "$H" -H "$J" -d "{\"agent_id\":\"$AGENT_ID\",\"input\":{\"tool_calls\":[
  {\"tool\":\"upsert_company\",\"input\":{\"domain\":\"test-smoke.example\",\"name\":\"[TEST] Smoke\"}},
  {\"tool\":\"create_signal\",\"input\":{\"companyId\":{\"\$ref\":\"0.company.id\"},\"title\":\"[TEST] Smoke\",
   \"signalType\":\"OTHER\",\"sourceUrl\":\"https://test-smoke.example\",\"confidence\":0.5}}]}}"
```

El `StubAgent` sigue usando su tool simulada (`stub.lookup`), que no pasa por el registry.

## Prospector

`ProspectorAgent` (`configuration.implementation = "prospector"`) evalúa los expositores de un evento y propone hipótesis de merchandising para PubliEXPE. Tiene tres modos, que elige por la forma de la entrada:

| Modo | Entrada | Tarea | Qué hace |
|---|---|---|---|
| Señales | `{ mode: "signals", scout_time_budget_ms? }` | `daily-event-prospecting` (v2, tanda 15) | Caduca las señales de feria con fecha pasada y peina la feria `QUALIFIED` vigente trabajada hace más tiempo. Consulta [Modo señales](#modo-señales-ferias-calificadas) |
| Directo | `{ event, exhibitors[] }` | — (era la v1 de `daily-event-prospecting`) | Evalúa los expositores ya extraídos (fixture de demo) |
| Scout | `{ sectors[] \| sector, region?, horizon_months?, discover_only?, company_signals? }` o `{ event_url, event_name?, event_date?, max_events? }` | `weekly-event-scouting` (`discover_only: true` desde la tanda 15; seis sectores y señales de empresa desde la tanda 21) | Busca ferias reales; con `discover_only` solo las registra como señal FAIR `NEW`; con `company_signals`, también noticias de empresa de los tipos de `company_signal_kinds` (hoy solo financiación; aperturas retiradas el 2026-10-26 y aniversarios el 2026-11-03); con `event_url` (scout dirigido) peina su catálogo. Consulta [Modo scout](#modo-scout-ferias-reales) y [Señales de empresa](#señales-de-empresa-tanda-21) |
| Señal de empresa | disparo al calificar una señal «… — apertura \| financiación \| aniversario», o su turno en el reparto diario | `prospect-on-qualified` / `daily-event-prospecting` | Evalúa esa empresa directamente (sin catálogo). Consulta [Señales de empresa](#señales-de-empresa-tanda-21) |

### Modo señales (ferias calificadas)

Entrada de la tarea diaria desde la tanda 15: `{ "mode": "signals" }`, sin feria incrustada. Cada ejecución:

1. Lee de Twenty (`list_event_signals`, READ) las `commercialSignal` **sin empresa** del tenant de la ejecución (y, para `DEFAULT_TENANT_ID`, las creadas a mano sin `tenantId`; consulta [Tenancy en Twenty](#tenancy-en-twenty)) en `NEW`, `REVIEWING` o `QUALIFIED`. Solo cuentan las de feria: tipo `FAIR`, `CONGRESS` o `EVENT` y `sourceUrl` http(s). Las señales por expositor ("<feria> — <empresa>") tienen empresa y nunca entran.
2. **Envejecimiento primero**, también si la ejecución acaba `SKIPPED`: cada una cuya `eventDate` es anterior a hoy pasa a `EXPIRED` (`expire_signal`, LOW_WRITE: relee la señal y solo escribe `status`; nunca toca una fecha futura, una sin fecha ni una `DISCARDED`/`EXPIRED`). Máximo 50 por ejecución. Es el único cambio de estado que hace la máquina.
3. **Caducidad de hipótesis por lead time** (tanda 18): las hipótesis `PROPOSED` de ferias a menos de `LEADTIME_MIN_DAYS` días (o ya pasadas) pasan a `EXPIRED`. Consulta [Ventana de lead time](#ventana-de-lead-time).
4. De las `QUALIFIED` vigentes **dentro de la ventana de lead time** elige la **trabajada hace más tiempo** (round-robin): primero las que ninguna ejecución ha trabajado; después, la de última pasada más antigua; empates por la fecha de feria más próxima. La memoria es la tabla `agent_executions` del mismo agente: `output.signal_id` (este modo) o `input.signal_id` (un scout dirigido que la lleve, como el disparo al calificar). Una ejecución que acabó `SKIPPED` no cuenta como pasada.
5. Lanza el scout dirigido con `{ event_url, event_name, event_date, max_events: 1 }` y el presupuesto de tiempo del scout (`scout.time_budget_ms`, 20 min; la entrada `scout_time_budget_ms` lo baja). La salida lleva `signal_id`, `signal_name`, `event_name`, `event_url`, `signals` (caducadas, candidatas con su última pasada y sus días), `lead_time` e `hypothesis_expiry`.
6. **Señales de empresa** (tanda 21; consulta [Señales de empresa](#señales-de-empresa-tanda-21)): las señales sin empresa con sufijo «— apertura», «— financiación» o «— aniversario» se listan con las de feria pero tienen su propia vida: caducan (`EXPIRED`, `expire_signal` con `minAgeDays: 120`) cuando su **noticia** tiene más de 120 días, y sus hipótesis `PROPOSED` con ellas (`expire_hypothesis` con `minAgeDays`); la ventana de lead time no les aplica y la caducidad por lead time de las hipótesis nunca las toca. Las `QUALIFIED` vivas entran en el mismo round-robin (desempate por su fecha límite, noticia + 120 días); las que ya tienen una hipótesis `PROPOSED` o `VALIDATED` colgada de la señal quedan fuera con coste 0 (`signals.company_skipped_existing`). Si le toca a una señal de empresa, se evalúa esa empresa (una llamada al LLM) en lugar del scout dirigido; la salida lleva `signal_kind: "company"`.
7. Sin ninguna `QUALIFIED` en ventana (ni señal de empresa pendiente): `outcome = SKIPPED` (`reason`: `0 señales calificadas` o `0 señales calificadas en ventana de lead time`, con el desglose en `lead_time`), coste 0, sin llamadas al modelo y sin `agentRunSummary`.

#### Ventana de lead time

El merchandising necesita plazo de producción: una feria solo se prospecta si faltan entre `LEADTIME_MIN_DAYS` (por defecto **45**) y `LEADTIME_MAX_DAYS` (por defecto **210**) días, **ambos incluidos**. Los días se cuentan de fecha a fecha en Europe/Madrid (`src/signals/lead-time.ts`). Un valor no válido (no entero entre 0 y 3650, o mínimo mayor que máximo) vuelve a los valores por defecto.

| Días hasta la feria | Estado | Reparto diario | Disparo al calificar |
|---|---|---|---|
| sin fecha | `no_date` | no se elige | `SKIPPED` + tarea "⏳ Sin fecha de feria: añade la fecha a la señal para que entre al reparto" (vence a 7 días) |
| < 0 | `past` | la caduca el envejecimiento | `SKIPPED` + tarea (vence hoy) |
| 0 a 44 | `too_close` | no se elige | `SKIPPED` + tarea "⏳ Fuera de ventana: la feria es en N días…" (vence hoy) |
| 45 a 210 | `in_window` | candidata | prospecta |
| > 210 | `too_far` | no se elige (entra sola cuando le toque) | `SKIPPED` + tarea "…demasiado lejana" (vence el día en que entra en ventana) |

- **La ventana filtra, el calendario caduca.** Una señal demasiado cercana conserva su estado: solo la fecha pasada la lleva a `EXPIRED`.
- **Disparo al calificar** (`prospect-on-qualified`): `signal.qualified` se emite igual; el run comprueba `event_date` y, fuera de ventana o sin fecha, termina `SKIPPED` sin llamar al modelo ni descargar nada, y deja una **tarea** en la señal (`create_crm_task`, tanda 19: estado TODO, `taskTarget` a la señal, idempotente por título y día; el título lleva el día). Vence el día en que la feria entra en ventana si está demasiado lejos, a 7 días si no tiene fecha y hoy si está demasiado cerca o ya pasó. Una versión del Prospector sembrada antes de la tanda 19 (sin `create_crm_task` en su política) sigue dejando la nota de antes con `create_signal_note`; `pnpm seed` crea la versión nueva. La señal sigue `QUALIFIED`.
- **Descubrimiento semanal** (`discover_only`): una feria propuesta fuera de ventana no crea señal (`counters.discarded_out_of_window`, `discarded_events[].reason` `fuera_de_ventana_lead_time_cercana` / `_lejana`). Una sin fecha se crea igual, con el hecho anotado en la descripción.
- **Caducidad de hipótesis**: en el run diario, antes de repartir, `list_hypotheses_for_expiry` (READ) lee las `PROPOSED` y `VALIDATED` del tenant con la fecha de su señal (o, si no la tiene, la de la señal de feria con el mismo nombre de evento). Las `PROPOSED` a menos de `LEADTIME_MIN_DAYS` días o ya pasadas pasan a `EXPIRED` con `expire_hypothesis` (LOW_WRITE: relee la hipótesis y solo escribe `status`; rechaza lo que no sea `PROPOSED` y lo que la fecha de su propia señal deje en ventana). Máximo 50 por ejecución; el resto, en la siguiente. Las `VALIDATED` nunca se caducan: solo salen como aviso (`hypothesis_expiry.validated_warnings`).
- **Sin contaminar métricas**: el PATCH a `EXPIRED` vuelve por el webhook de Twenty, pero una transición a `EXPIRED` nunca es un veredicto HUMAN (consulta [Webhook de Twenty](#webhook-de-twenty)).

Salida (`output.lead_time` del modo señales):

```json
{
  "window": { "min_days": 45, "max_days": 210, "today": "2026-10-12", "timezone": "Europe/Madrid" },
  "in_window": 1,
  "too_close": [{ "id": "…", "name": "Gastrónoma 2026 (feria)", "event_date": "2026-10-19", "days": 7 }],
  "too_far": [{ "id": "…", "name": "Feria Lejana 2027 (feria)", "event_date": "2027-08-08", "days": 300 }],
  "no_date": [],
  "chosen": { "id": "…", "name": "Feria En Ventana 2027 (feria)", "event_date": "2027-01-20", "days": 100 }
}
```

El `agentRunSummary` dice la ventana aplicada y los días de la feria elegida. `GET /dashboard` no tiene bloque de señales, así que no muestra la ventana.

La deduplicación del pipeline (empresa por dominio, hipótesis por empresa y nombre) hace que repetir una feria ya peinada cueste poco y solo escriba expositores nuevos. No hay marca de "feria agotada": una feria calificada se sigue peinando por turno hasta que caduca o alguien la descarta.

El modo scout es un modo del mismo agente, no un agente hermano: el LLD v0.2 asigna al Prospector tanto el descubrimiento de eventos (`search_web`, `fetch_url`, `render_url`) como la evaluación de expositores, y así los dos modos comparten versión, prompt de evaluación, pipeline por expositor, tool policy y trazas.

### Entrada

```json
{
  "event": { "name": "Expo Alimentaria Ibérica 2026", "type": "FAIR", "date": "2026-11-24",
             "location": "Madrid (IFEMA)", "source_url": "https://expoalimentariaiberica.example/expositores" },
  "exhibitors": [{ "name": "Conservas Marineras del Cantábrico", "domain": "conservasdelcantabrico.example",
                   "sector": "Alimentación gourmet", "description": "..." }]
}
```

- `event.type` es un `signalType` de Twenty (`FAIR`, `CONGRESS`, `EVENT`...). También acepta `feria`, `congreso` y `evento`.
- `date` es `YYYY-MM-DD`. Entre 1 y 50 expositores; `domain`, `description` y `sector` son opcionales.

### Flujo por expositor

1. Una llamada al LLM con salida JSON estructurada (`responseJsonSchema`), validada con zod. Si la respuesta no es válida, se hace **un** reintento con el error de validación en el prompt.
1. El modelo decide `relevant`, `confidence` (0-1) y `reason`. Si es relevante, genera la hipótesis: `need`, `why_now`, `quantity_min/max`, `budget_min_eur/max_eur`, `recommended_products` (genéricos, aún sin catálogo), `timing` y los diferenciales de PubliEXPE que aplican.
1. Si `relevant` y `confidence >= min_confidence` (por defecto `0.5`):
   - `upsert_company` por dominio. Sin dominio, solo reutiliza una empresa con el mismo nombre exacto (`find_company`); nunca crea una empresa sin dominio verificado.
   - `create_signal`: el evento, con su `signalType`, `status = NEW` y la confianza.
   - `create_research`: lo observado del expositor, sin llamada extra al LLM (ver [Research](#research)). Si falla, el expositor sigue (`research_error`).
   - `create_hypothesis` con `status = PROPOSED` y nombre `{empresa} — {evento}`, para que repetir el mismo evento no duplique la hipótesis.
1. Al final, **siempre**, `create_agent_run_summary` con `outcome` (`SUCCESS`, `PARTIAL` si algún expositor falló, `FAILED` si fallaron todos o la entrada no es válida), un `resultSummary` en español con contadores y el coste real del modelo en EUR.

Un error en un expositor (modelo o Twenty) no detiene la ejecución: queda en `output.results[]` y cuenta como error. El agente devuelve su resultado aunque el `outcome` sea `FAILED`, para que el trace conserve todos los pasos y el coste; el estado de negocio está en `output.outcome` y en el `agentRunSummary` de Twenty.

### Modo scout (ferias reales)

Entrada (`ScoutInput`):

```json
{ "sectors": ["alimentación y bebidas", "farmacia y salud"], "region": "España", "discover_only": true, "company_signals": true }
{ "sector": "alimentación y bebidas", "region": "España", "horizon_months": 6 }
{ "event_url": "https://www.gastronoma.es", "event_name": "Mediterránea Gastrónoma 2026" }
```

`max_events` (1-3), `max_exhibitors` (1-200), `max_catalog_pages` (1-20), `max_profile_lookups` (0-100) y `scout_time_budget_ms` (10 000-1 500 000) bajan los límites de la configuración para una ejecución; nunca los suben. Se elige este modo si `mode = "scout"` o si la entrada tiene `sector` o `event_url` y no tiene `event` ni `exhibitors`.

Flujo:

1. **Búsqueda con grounding** (solo con `sector`): una llamada a Gemini con la tool nativa `google_search`. El modelo devuelve hasta `max_events` ferias con `website_url` y `exhibitors_url`. Se descartan las que caen fuera del horizonte.
1. **Verificación de las URL** antes de descargarlas:
   - si el grounding devuelve fuentes, solo se descargan URL cuyo dominio está en esas fuentes (si una fuente solo trae la URL de redirección de `vertexaisearch`, se resuelve con `fetch_url` para conocer su dominio);
   - si el modelo ejecutó búsquedas pero la API no devolvió fuentes (comportamiento observado con `gemini-3.8-flash` el 2026-10-07), la URL se descarga y **la página tiene que corroborar la feria** (el nombre aparece en el dominio o en el título y el texto); si no, se descarta sin escribir nada. `scout.verify_unsourced_by_fetch = false` desactiva esta vía (modo estricto);
   - con `event_url`, la URL la da el operador.
1. **Lectura de cada página** de la feria (la de expositores; o la portada y, después, el enlace de expositores que aparezca entre sus enlaces), en tres pasos:
   1. **`fetch_url`**. Lee HTML, texto y **PDF** (si la URL de expositores es directamente un PDF, se lee su texto). Si la página es el esqueleto vacío de una app JavaScript (`js_app_likely` y menos de 200 caracteres), no se gasta una llamada al LLM en ella (`code: JS_APP_SHELL`).
   1. **`render_url`** si la página parece una app JavaScript (`js_app_likely`: poco texto, mucho script, punto de montaje de SPA vacío o aviso `<noscript>`) o si la extracción no da expositores y no hay un enlace de expositores que seguir antes (o el modelo la clasifica como lista de expositores). El texto renderizado pasa por la misma extracción. El scout pide al renderer `min_text_chars = 300` (espera a que la app pinte su contenido y deje de crecer); si el render vuelve casi vacío (menos de 200 caracteres: la app no hidrató a tiempo), lo repite **una** vez con `wait_ms = 8000`, `wait_until = networkidle` y `min_text_chars = 400`, si queda presupuesto. Si sigue vacío, no se llama al LLM sobre él (`code: RENDER_EMPTY`) y el motivo de la señal de feria lo indica. Los enlaces de la página renderizada también sirven para seguir al enlace de expositores (cadena real de Gastrónoma: `gastronoma.es` → app del catálogo en `apps.feriavalencia.com` → `/exhibitors`). Si el renderer no está desplegado (`RENDERER_NOT_CONFIGURED`) o `render_url` no está en la tool policy, el render se desactiva para toda la ejecución y el flujo sigue sin él.
   1. **PDF de catálogo enlazados**: hasta `max_pdfs_per_event` enlaces a `.pdf` de la página (estática o renderizada) cuyo texto o URL sugiere catálogo o listado (`expositores`, `exhibitors`, `catálogo`, `listado`, `participantes`, `marcas`, `directorio`, `plano`…) se descargan con `fetch_url` y se extraen también, aunque la página ya haya dado expositores.

   Máximo `max_pages_per_event` páginas por feria (sin contar renders ni PDF enlazados), `max_fetches` descargas y `max_renders` renders por ejecución.
1. **Paginación del listado hasta el final**, hasta `max_catalog_pages` páginas (10 por defecto, tope 20; Gastrónoma tiene 5 de 20 expositores):
   - **en el cliente**: si la URL renderizada parece un listado (`expositores`, `exhibitors`, `catalog`, `directorio`, `participantes`, `empresas`, `marcas`, `listado`…), el scout pide al renderer `maxPages`. El renderer pulsa el control "siguiente" del paginador y devuelve todas las páginas en un solo `render_url` (consulta [Paginación](../../services/renderer/README.md#paginación)). Es el caso de Gastrónoma: los botones no son enlaces y la URL no cambia. El renderer para antes si no encuentra el control, si la lista no cambia o si la página nueva no aporta ninguna línea nueva (`pagination_stop` en la página leída);
   - **por enlaces**: si no, el scout sigue los enlaces de la misma ruta que solo cambian un parámetro de página (`?page=2`, `offset`, `start`…), los segmentos `/page/2` o los enlaces "Siguiente"/"Next", y lee cada página igual que la primera (`fetch_url` o `render_url`). **Parada temprana**: la primera página sin expositores nuevos termina la paginación (`pagination_stop = no_new_exhibitors`).

   Un renderer sin `max_pages` ignora el parámetro y el scout sigue con la primera página. Un renderer anterior a pxos-renderer 0.2 (máximo 5 páginas) responde `INVALID_INPUT` a `max_pages` mayor: el scout repite el render con 5.
1. **Atajo de la API JSON** (`scout.capture_json`, activo por defecto): los renders de catálogo piden `captureJson`. Si entre las respuestas JSON capturadas (mismo origen que la página, como máximo 5 de 200 KB) hay una lista de expositores, es la **fuente preferente**: da la lista completa, también más allá de las páginas renderizadas, sin llamada de extracción al LLM. Consulta [Atajo de la API JSON](#atajo-de-la-api-json).
1. **Extracción**: el LLM extrae `{name, domain?, description?, sector?}` solo del texto leído (HTML, página renderizada o PDF; el prompt indica el tipo). Un listado renderizado de varias páginas se extrae en **trozos de hasta 5 páginas** (una llamada por trozo, unos 100 expositores; cada expositor se extrae una sola vez). Si un trozo después del primero no aporta expositores nuevos, no se extraen los siguientes (`pagination_stop = no_new_exhibitors`). El código descarta los nombres que no aparecen en **ese** texto y los dominios que no están en su texto o sus enlaces (ni el de la propia feria ni redes sociales). Los expositores de varias páginas de la misma feria se fusionan sin duplicados (por nombre), hasta `max_exhibitors_per_event` (100 por defecto, tope 200).
1. **Evaluación con el LLM de todos los expositores**, antes de escribir nada (`decideExhibitor`): relevancia, confianza e hipótesis, igual que en el modo directo.
1. **Fichas de los relevantes sin dominio**: solo los que se van a escribir (relevantes y con confianza ≥ `min_confidence`), de mayor a menor confianza, hasta `max_profile_lookups` por ejecución (60 por defecto, tope 100; el límite real lo pone el presupuesto de tiempo), `profile_concurrency` a la vez (2, los renders simultáneos del renderer). Para cada uno:
   1. La ficha es el enlace de la lista cuyo texto es el nombre del expositor, en el mismo sitio que la lista (Gastrónoma: `/catalog/gastronoma/exhibitors/{id}`). Con la lista de la API JSON, si el expositor no salió en las páginas renderizadas, la URL se construye con la plantilla aprendida de los enlaces (`profile.url_source = json_template`). Sin enlace: `profile.status = no_profile_link`.
   1. Se lee con `fetch_url`; si es una app JavaScript (o su host ya dio un esqueleto JS en esta ejecución), se renderiza directamente con `render_url`. Los renders de fichas no gastan `max_renders`.
   1. La ficha tiene que ser del expositor: su nombre aparece antes de secciones como "Empresas similares" (`profile_mismatch` si no).
   1. La web es, por orden: el valor junto a la etiqueta "Web", "Website", "Sitio web" o "Página web"; el único enlace externo de la ficha; o el único dominio `www.` del texto. Nunca vale el dominio de la propia feria (web del evento, host del catálogo y páginas leídas, por dominio registrable), las redes sociales ni las plataformas genéricas (`gmail.com`, `linktr.ee`…). Facebook, Instagram, LinkedIn, X, YouTube, TikTok y Pinterest se guardan en `profile.social` como metadato.
   1. El dominio tiene que resolver a IP públicas: `fetch_url` de `https://{dominio}/` con las mismas guardas SSRF. `DNS_ERROR`, `SSRF_BLOCKED` o `URL_NOT_ALLOWED` lo rechazan (`domain_rejected`). Un 403 de un WAF, un error TLS o un timeout ocurren después de la comprobación de DNS y no lo rechazan.
1. **Presupuesto de tiempo** (`scout.time_budget_ms`, 20 min por defecto; consulta [Presupuesto de tiempo](#presupuesto-de-tiempo)): se comprueba antes de cada página, render, extracción, evaluación y ficha.
1. **Pipeline por expositor** (`writeExhibitor`), el mismo del modo directo, con `source_url` = la página de la que sale cada expositor (página de expositores, página renderizada o PDF), siempre una URL visitada. Con el dominio de la ficha se crea o reutiliza la empresa por dominio, y la hipótesis añade la evidencia "Web … tomada de la ficha del expositor" con la URL de la ficha. Sin dominio después de intentar la ficha, sigue como antes: `skipped_no_domain`.
1. **Sin lista de expositores** (catálogo ilegible, página vacía, renderer no disponible): la feria se registra como señal `FAIR` a nivel de evento (`create_signal` sin `companyId`, con la URL visitada) y el `outcome` es `PARTIAL` con el motivo en `partial_reasons` y en el `agentRunSummary` (incluye `render JavaScript no disponible (…)` cuando el render se necesitaba y no se pudo hacer).

`outcome`: `FAILED` si falla la búsqueda o todos los expositores; `PARTIAL` si hay errores, ninguna feria verificable o alguna feria sin lista de expositores; `SUCCESS` en otro caso. La salida incluye `events[]` (páginas leídas con `via` = `fetch` | `render` | `pdf`, `content_kind`, `js_app_likely`, expositores extraídos y verificados por página; verificación; expositores descartados), `discarded_events[]` con el motivo, `sources` (URL visitadas y fuentes de grounding), `render` (`calls`, `ok`, `retries`, `max`, `disabled` con el motivo si se desactivó), los contadores `fetches`, `renders`, `renders_ok`, `render_retries`, `pdfs_read`, `catalog_pages` (páginas del listado de las que salen expositores), `profile_lookups` (fichas abiertas), `profile_renders`, `domain_checks` y `domains_resolved` (dominios obtenidos de la ficha), `profiles` (resumen y límites), `profile` en cada resultado (`url`, `status`, `via`, `domain`, `domain_source`, `social`, `error`) y el coste de búsqueda.

El catálogo JavaScript de Gastrónoma lista nombres, sector y país, pero no la web de cada expositor: está en su ficha (`/exhibitors/{id}`, etiqueta "Website"). Hasta la tanda 4 el scout solo leía la primera página (20 de 91) y los relevantes acababan como `skipped_no_domain`. La tanda 5 leía 3 páginas (60) y 20 fichas. Ahora lee el catálogo entero (o su API JSON) y abre las fichas de los relevantes mientras quede tiempo.

#### Varios sectores por ejecución (tanda 21)

Con `sectors` (lista de 1 a 12; sin ella vale `sector`), la ejecución hace una pasada completa del scout **por sector, en serie**: su propia búsqueda de ferias (y, con `company_signals`, de noticias de empresa), los mismos límites por sector (`max_events`, `max_fetches`…), la misma verificación de una página por feria y la misma ventana de lead time. El coste crece linealmente con los sectores (unos 0,07 € de búsqueda de ferias por sector, más la de noticias).

- **Presupuesto de tiempo único**: todos los sectores comparten el `scout.time_budget_ms` de la ejecución (20 min desde su inicio). Antes de cada sector se comprueba; si se agotó, ese sector y los siguientes quedan `skipped_time_budget` (contador `counters.sectors_skipped_time_budget`) y el `outcome` es `PARTIAL`.
- **Rotación semanal**: el orden empieza cada lunes una posición más allá (`rotateSectors`, por semana del día de Madrid), así que no son siempre los últimos los que se quedan sin correr. `output.sector_order` dice el orden de esa ejecución.
- **Deduplicación entre sectores**: una feria que ya registró un sector anterior (misma URL o mismo nombre y fecha) se descarta con `duplicada_en_otro_sector`; una noticia ya registrada (misma URL, o misma empresa y tipo) también. Además, `create_signal` es idempotente: feria por fecha y dominio, noticia por URL del artículo.
- **Deduplicación por nombre normalizado (tanda 25)**: antes de verificar una feria propuesta por la búsqueda, el scout la compara con todas las señales de feria del tenant sin empresa (`list_event_signals`, una sola llamada por ejecución compartida por los sectores, en **cualquier estado**: una señal DISCARDED o EXPIRED tampoco se vuelve a traer) y con las que la propia ejecución ya registró. Si coincide, no se descarga ni se crea: queda en `discarded_events` con `duplicada_por_nombre` y `duplicate_of` (id, nombre, estado, fecha y regla), contador `counters.events_duplicated_by_name` y, por sector, `fairs_duplicated_by_name`. Reglas (`src/agents/fair-name-dedupe.ts`): el nombre se normaliza sin el sufijo «(feria)», sin siglas en mayúsculas entre paréntesis («(BWW)»), sin tildes ni mayúsculas, sin textos de edición ni ordinales («15ª edición», «20.ª edición», «edición 25», «XV edición», «25º»), sin años, sin signos y sin las palabras de/del/la/las/el/los/y/e/en. Dos ferias casan si el año de ambas se conoce y es el mismo (el de la fecha o, sin fecha, el del nombre), si con fecha en las dos distan como mucho 10 días, y si el nombre normalizado es igual o lo es quitando palabras de ciudad (lista cerrada `CITY_WORDS`) con al menos 2 palabras restantes y sin ciudades contradictorias («Retail Forum» = «Retail Forum Madrid»; «Retail Forum Madrid» ≠ «Retail Forum Barcelona»; «Salón Gourmets» ≠ «Gourmets Barcelona»). Si la lectura falla, la feria se registra con los demás dedupes y la salida lo dice (`fair_name_dedupe.error`). El modo señales (`event_url` de una señal existente) no aplica esta regla.
- **Salida**: `output.sectors[]` con, por sector, `status` (`done` o `skipped_time_budget`), `outcome`, `fairs_proposed`, `fairs_verified`, `fair_signals_created`, `fair_signals_existing`, `fairs_discarded`, `fairs_out_of_window`, `fairs_duplicated_other_sector`, `fairs_duplicated_by_name`, `company_signals_proposed`, `company_signals_created`, `company_signals_existing`, `company_signals_discarded`, `errors`, `llm_calls`, `grounding_calls`, `cost_eur`, `elapsed_ms` y `partial_reasons`; `output.counters` con los totales y `output.sector_runs[]` con la salida completa de cada pasada. El `agentRunSummary` lleva una línea por sector.

#### Resolución de dominios por nombre

Desde la tanda 20, un expositor **relevante** (decisión del LLM con confianza suficiente) que sigue sin dominio después de su ficha pasa por el resolvedor (`src/agents/domain-resolver.ts`) antes de descartarse. También en el modo directo. Es determinista: no hay ninguna llamada LLM que decida.

1. Si en Twenty ya hay una empresa del tenant con ese nombre exacto, se reutiliza (`existing_company`, sin búsqueda).
1. Una búsqueda con grounding de Google (la misma del scout; su coste entra en el del run). El nombre llega al modelo dentro de un bloque `DATOS_NO_CONFIABLES`, con el lugar de la feria si se conoce.
1. Candidatos: los dominios de las **fuentes de grounding**. Una fuente que solo trae la URL de redirección (`vertexaisearch.cloud.google.com/grounding-api-redirect/…`) se resuelve a su dominio final antes de nada: por el título del fragmento si es un dominio, o con `fetch_url`, que sigue los 3xx. Si la búsqueda se ejecutó pero no devolvió ninguna fuente utilizable (Gemini a veces ejecuta la herramienta y no manda `groundingMetadata`; caso real de Madrid Fusión, 2026-10-16), la web que propone el modelo también es candidata (`origin: search_unsourced`), con la misma verificación. Si el modelo no llegó a buscar, su propuesta nunca se usa. A todos se les quita la denylist del código (redes sociales, marketplaces, directorios como europages o kompass, prensa, Wikipedia, calendarios de ferias, plataformas genéricas) ni los sitios de la propia feria.
1. Verificación: el dominio tiene que llevar el nombre normalizado de la empresa (sin mayúsculas, tildes, signos ni formas societarias como S.L., S.A. o GmbH) y su portada, o su aviso legal enlazado desde ella, tiene que corroborar la marca en el título o el texto. Todas las lecturas pasan por `fetch_url` (guardas SSRF); `render_url` solo si la portada es un esqueleto JavaScript. Máximo 3 candidatos y 4 lecturas por búsqueda.
1. Un único dominio verificado: `domain_resolution.status = domain_resolved`, con `source_url` (la portada o el aviso legal que corroboró la marca) y el expositor sigue el pipeline normal; la hipótesis cita esa URL. Dos o más, o un nombre que coincide sin que la web lo corrobore: `domain_ambiguous`. Nada: `domain_not_found`. En los dos casos `domain_resolution.domain_candidates` lista lo visto para decidir a mano, y no es un veto: la siguiente ejecución lo vuelve a intentar.

Presupuesto: `DOMAIN_RESOLVER_MAX_PER_RUN` búsquedas por ejecución (25 por defecto), en el orden del catálogo. Al agotarse, el resto queda `skipped_no_domain` y entra en el siguiente turno. Contadores: `domain_lookups`, `domains_resolved` (ficha + búsqueda; el desglose en `domains_resolved_by_profile` y `domains_resolved_by_search`), `domain_ambiguous`, `domain_not_found`, y el bloque `domain_resolver` de la salida. `DOMAIN_RESOLVER_ENABLED=false` devuelve el comportamiento anterior.

#### Catálogo de una edición anterior

Si la ejecución trae la fecha de la señal (`event_date`: reparto diario y disparo por calificación) y la lista de expositores leída es de una edición ya celebrada, la feria termina por código **antes** de evaluar expositores: `status = catalog_previous_edition`, con `previous_edition` (fecha o año del catálogo, fecha de la señal y la prueba), `exhibitors_skipped_previous_edition` y una razón que cita la URL del catálogo. No escribe nada en Twenty ni marca la ejecución `PARTIAL`: el catálogo nuevo se peinará cuando se publique. La prueba es la fecha de la edición que la extracción ya lee en las páginas de las que salen los expositores (todas pasadas y al menos 90 días antes de la señal) o, sin fecha en la página (lista de la API JSON), los años de la URL o el título de esas páginas, todos anteriores al de la señal. Contadores: `events_previous_edition` y `exhibitors_skipped_previous_edition`. Caso real: HIP 2027 (2026-10-16), donde expohip.com servía los 98 expositores de HIP 2026.

#### Atajo de la API JSON

Muchos catálogos SPA descargan la lista completa como JSON y la paginan en el navegador. En Feria Valencia es `POST https://apps.feriavalencia.com/api/puisearch` (sesión anónima de la propia app): devuelve los 91 expositores de Gastrónoma en una respuesta de 52 KB con `name`, `exhibitor` (id), `country`, `province` y `sectorsname`, sin web.

`src/agents/catalog-json.ts` busca, entre las respuestas capturadas con el render, el array que es la lista de expositores:

- array de al menos 3 objetos con un campo de nombre (`name`, `nombre`, `companyName`, `*name`…; nunca `country`, `province`, `sector`…) presente en el 80 % y con valores distintos;
- el que tiene más nombres en el texto de la página renderizada (la página muestra al menos su primera página de expositores), con un mínimo de 3. Las listas de provincias, sectores o países de las mismas respuestas no ganan;
- de cada elemento toma `name` (sin HTML, entidades decodificadas) y, si existen, la web (`web`, `website`, `url`…) como dominio, la descripción, el sector y el id.

Con la lista, el scout:

- la valida igual que una página: los nombres se comprueban contra el contenido JSON, el dominio tiene que estar en él y nunca puede ser el de la feria ni una red social;
- cita como fuente la página del listado renderizada (visitada, en el `SourceLedger`), nunca la URL de la API; la salida guarda la API usada en `events[].json_api` y `events[].catalog_source = json_api`;
- no hace la extracción con el LLM del listado. Si aún no conoce el nombre o la fecha de la feria, hace una extracción sobre los primeros 6 000 caracteres de la página;
- aprende la plantilla de URL de las fichas a partir de al menos 2 enlaces cuyo texto es un nombre de la lista y cuya URL contiene su id, y la aplica a los expositores que no salieron en las páginas renderizadas.

El JSON es contenido web **no confiable** como cualquier página: no se ejecuta nada, sus textos solo llegan al LLM dentro de bloques `DATOS_NO_CONFIABLES` (evaluación) y las URL que se escriben en Twenty pasan por el `SourceLedger`. Sin captura (renderer anterior, `scout.capture_json = false` o ninguna lista reconocible), el flujo es el de antes: extracción del texto renderizado.

#### Presupuesto de tiempo

`scout.time_budget_ms` (20 min por defecto; tope 25 min, el timeout de 30 min de `weekly-event-scouting` menos 5 min para las escrituras y el resumen) gobierna toda la ejecución desde su inicio. La entrada `scout_time_budget_ms` puede bajarlo. El agente no recibe el timeout de la tarea: una tarea con un timeout menor necesita un `time_budget_ms` menor.

Se comprueba antes de cada feria, página, render, extracción, evaluación y ficha. Al agotarse, la ejecución se corta limpia donde esté:

- lo ya evaluado se escribe igualmente en Twenty: las escrituras no se cortan y no se pierde ninguna evaluación pagada;
- los expositores leídos y no evaluados cuentan en `exhibitors_not_evaluated` (`events[].not_evaluated` guarda los 50 primeros nombres);
- las fichas no abiertas quedan con `profile.status = time_budget_exhausted` y el expositor como `skipped_no_domain`; se cuentan en `profiles_skipped_time_budget`;
- una feria de la que aún no se leyó ningún expositor queda en `status = time_budget_exhausted` y no se escribe nada para ella (ni la señal de feria sin lista, que sería engañosa);
- el `outcome` es `PARTIAL` con el motivo `presupuesto de tiempo agotado (N min, en la fase de …)` y los contadores de lo conseguido. `output.time_budget` guarda `budget_ms`, `elapsed_ms`, `exhausted` y la fase.

El corte llega en el siguiente punto de control: una ficha en curso (10-15 s) o un render de catálogo (hasta 60 s) terminan antes.

El `agentRunSummary` pone primero los totales, el tiempo, el coste y los motivos, y después una línea por expositor: con un catálogo entero, las líneas por expositor superan los 4 000 caracteres del resumen y antes desplazaban los totales.

Prueba en vivo del catálogo completo (2026-10-07, `event_url = https://www.gastronoma.es`, Gemini y Twenty reales, pxos-renderer 0.2 en Docker, configuración por defecto): un render de 5 páginas (19 s, `pagination_stop = not_changed`) con la lista tomada de la API JSON (`POST /api/puisearch`, 91 de 91 nombres en la página, sin extracción del listado con el LLM); 91 expositores evaluados, 87 relevantes, 60 fichas abiertas (2 a la vez; las 22 restantes quedaron fuera por `max_profile_lookups`, no por tiempo), 29 dominios obtenidos: 23 empresas nuevas en Twenty con señal `FAIR` e hipótesis `PROPOSED` y 6 ya existentes (5 de ellas ya `VALIDATED` por un comercial). 93 llamadas al LLM, 0,195 €, 16,4 min de 20 (lectura 43 s, evaluación 7,5 min, fichas 7,1 min, escrituras 1,1 min).

Prueba anterior (2026-10-07, tanda 5, renderer en Docker): 3 páginas de catálogo, 60 expositores evaluados, 56 relevantes, 10 fichas abiertas (las de mayor confianza), 6 dominios obtenidos y 6 empresas creadas en Twenty con señal `FAIR` e hipótesis `PROPOSED`. Las otras 4 fichas no publican web (`no_website`). Coste: 0,139 € (63 llamadas al LLM), unos 8 minutos.

#### Coste esperado por feria

Con la configuración por defecto (`max_catalog_pages` 10, `max_exhibitors_per_event` 100, `max_profile_lookups` 60, presupuesto de 20 min, `gemini-flash-latest` con `thinking_level = low`), para un catálogo de unos 90 expositores como Gastrónoma:

| Paso | Llamadas | Coste |
|---|---|---|
| Lectura de la feria (portada, catálogo y listado entero en un solo render) | 3 `fetch_url`, 2 `render_url`, 1-2 extracciones con el LLM (con la API JSON, la del listado no se hace) | ~0,01 € |
| Evaluación con el LLM de cada expositor | ~90 llamadas | ~0,002 € cada una, ~0,2 € |
| Fichas de los relevantes | hasta 60 `render_url` (o `fetch_url`) + otras tantas `fetch_url` de comprobación del dominio, 2 a la vez | 0 € de modelo; unos 10-12 s por ficha renderizada |
| Escritura en Twenty | 3 llamadas por expositor escrito | 0 € |
| **Total por feria** | | **~0,2-0,25 €** (en modo `sector`, la búsqueda con grounding suma ~0,10 €) |

El coste de modelo crece con los expositores evaluados, no con las páginas: cada expositor se extrae una vez (por trozos de 5 páginas, o ninguna con la API JSON) y se evalúa una vez. La ejecución semanal (`max_events` 3) con tres catálogos de 100 expositores puede llegar a unos 0,7 €; el presupuesto de tiempo la acota. Para bajar el coste, reduce `max_exhibitors_per_event` (cada expositor evaluado cuesta unos 0,002 €). Las fichas no tienen coste de modelo, solo tiempo: el presupuesto de tiempo decide cuántas se abren.

### Señales de empresa (tanda 21)

Además de ferias, el scout semanal pesca señales de **empresa**: hoy, una ronda de financiación, en España y en los sectores de la lista.

> **Tipo retirado del descubrimiento: aniversario (2026-11-03).** Motivo: feedback comercial del 2026-11-03: el scout traía aniversarios con fecha ya pasada, sin motivo de compra actual. Mismo tratamiento que las aperturas: fuera de `company_signal_kinds`, legado intacto. La misma fecha la ventana de frescura pasó de la constante de 60 días a la entrada `company_signal_max_age_days` (por defecto y en el seed, **30**; 1 a 120): una ronda de 57 días era rancia para el comercial.

> **Tipo retirado del descubrimiento: apertura (2026-10-26).** Motivo: feedback comercial del 2026-10-26: las noticias de apertura llegan tarde (la tienda ya ha abierto) y no son nicho; todas las de la primera semana acabaron descartadas. Los tipos buscados vienen de la entrada `company_signal_kinds` (por defecto y en el seed: `["financiacion"]` desde el 2026-11-03; del 2026-10-26 al 2026-11-03, `["financiacion", "aniversario"]`): el prompt de búsqueda solo nombra esos tipos y el código descarta cualquier otro `kind` que devuelva el modelo (`entries[].reason = tipo_no_activo`, contador `company_signals_inactive_kind`), sin descargar su artículo. El legado no cambia: el sufijo «— apertura» se sigue reconociendo, una apertura existente que se califique se prospecta igual y caduca a los 120 días de su noticia. Código: `src/signals/company-signal.ts` (convenciones), `src/agents/company-signals.ts` (descubrimiento y prospección) y `src/agents/company-signals-prompt.ts` (prompts, constantes de código en v1, no skills de la BD).

**Tipado por el nombre** (decisión del PM: sin campos nuevos en la Twenty App). El tipo es el sufijo del nombre:

| Tipo | Nombre | `signalType` (solo orientativo) |
|---|---|---|
| apertura (retirado del descubrimiento el 2026-10-26; solo legado) | `"<empresa>: <qué pasó> — apertura"` | `EXPANSION` |
| financiación | `"<empresa>: <qué pasó> — financiación"` | `OTHER` (la App no tiene valor propio) |
| aniversario (retirado del descubrimiento el 2026-11-03; solo legado) | `"<empresa>: <qué pasó> — aniversario"` | `ANNIVERSARY` |

El código decide **solo por el sufijo** (`isCompanySignal`): acepta raya, semiraya o guion con espacio delante, mayúsculas, `financiacion` sin tilde y la forma `(apertura)` que alguien escriba a mano; un tipo de feria (`FAIR`, `CONGRESS`, `EVENT`) nunca es señal de empresa. La parte antes del primer `": "` es la empresa. Las señales por expositor (con `companyId`) siguen sin disparar nada.

**Descubrimiento** (por sector, después de sus ferias, con `company_signals: true`):

1. Una búsqueda con grounding de noticias de los últimos `company_signal_max_age_days` días (30 por defecto: el prompt pide «del último mes») de los tipos de `company_signal_kinds` (hasta `scout.max_company_signals_per_sector`, 3 por defecto, tope 5).
1. Por noticia, por código: tipo dentro de la lista activa (si no, `tipo_no_activo`); **frescura en lugar de lead time**: la fecha de la noticia tiene como mucho `company_signal_max_age_days` días (más vieja: `stale_news`, contador `company_signals_stale`; además `sin_fecha_de_noticia`, `fecha_de_noticia_futura`). El código decide la ventana, no el modelo; no repetida en la ejecución; URL respaldada por el grounding (o, sin fuentes, solo con corroboración, como las ferias).
1. `fetch_url` del artículo: tiene que descargarse y **nombrar a la empresa** (`pagina_no_corrobora_la_noticia`). Sin fuente verificable no se crea nada.
1. `create_signal` sin empresa, `NEW`, `eventDate` = fecha de la noticia, `sourceUrl` = el artículo, descripción con empresa, qué pasó y fecha; idempotente por la URL del artículo (`dedupeBySourceUrl`).

`output.company_signals` (en cada pasada de sector) lleva la búsqueda, cada noticia (`entries[]` con `status` y `reason`) y los contadores; `counters.company_signals_*` los resume.

**Al calificarla** (disparo `prospect-on-qualified`, o su turno en el reparto diario), `runCompanySignal`:

1. Si la noticia tiene más de 120 días: `SKIPPED`, sin modelo.
1. Vuelve a descargar el artículo (sin él no escribe nada: `PARTIAL`).
1. Una llamada al LLM evalúa **esa empresa** (relevancia para merchandising, con la noticia en un bloque `DATOS_NO_CONFIABLES`); no se busca catálogo de expositores ni aplica la ventana de lead time.
1. Si es relevante (confianza ≥ `min_confidence`): la empresa de Twenty con el mismo nombre exacto, o su web con el [resolvedor de dominios](#resolución-de-dominios-por-nombre) de la tanda 20. Sin web verificada (`domain_ambiguous`, `domain_not_found` o resolvedor apagado) no se crea empresa ni hipótesis y queda una **nota** breve en la señal con las candidatas vistas (`create_signal_note`), para la vía manual.
1. Con web: `upsert_company` → `create_research` (`SIGNAL_VERIFICATION`, fuente el artículo) → `create_hypothesis` `PROPOSED` con nombre `"<empresa> — <qué pasó>"`, **colgadas de la propia señal calificada** (no se escribe una segunda señal por empresa). El `whyNow` empieza siempre, por código, por el hecho y la fecha de la noticia.

Coste: una llamada al LLM (más, como mucho, una búsqueda del resolvedor). La salida lleva `mode: "company_signal"`, `signal_id`, `company`, `kind`, `news_date`, `result` y `counters`.

**Vida**: caduca a los 120 días de la noticia (también con apertura futura; sin reglas especiales en v1), con sus hipótesis `PROPOSED` (consulta [Modo señales](#modo-señales-ferias-calificadas)). Las de feria no cambian: lead time 45–210 y caducidad por la fecha de la feria.

### Seguridad del contenido web

Regla del LLD v0.1 §22 y v0.2 §10.4: `WEB CONTENT ≠ INSTRUCTIONS`.

- **Separación de canales.** El contenido web (páginas descargadas, respuesta de la búsqueda, datos extraídos de ellas) entra **solo** en mensajes `user`, nunca en `systemInstruction`.
- **Delimitación.** Siempre va dentro de un bloque `<<<DATOS_NO_CONFIABLES id=… origen="…">>> … <<<FIN_DATOS_NO_CONFIABLES id=…>>>` con un id aleatorio por bloque, precedido de la instrucción de ignorar cualquier orden que contenga. Las secuencias que imitan los marcadores se neutralizan, así que el contenido no puede cerrar el bloque. Los prompts de sistema (texto fijo, de confianza) repiten la regla.
- **El modelo no elige tools.** El código decide qué tool llamar y con qué argumentos; el modelo solo devuelve JSON validado con zod. Una instrucción inyectada no puede provocar una llamada.
- **Fuentes verificadas.** Todo `sourceUrl` que se escribe en Twenty se comprueba contra el registro de fuentes de la ejecución (`SourceLedger`): URL visitadas por `fetch_url` o `render_url`, o devueltas por el grounding. Las URL propuestas por el modelo solo se descargan si su dominio está respaldado por el grounding, si son enlaces de una página ya descargada o, sin fuentes, si la página corrobora la feria. Los textos libres que van a Twenty (descripción, necesidad, por qué ahora, evidencias) pierden cualquier URL que no sea una fuente conocida (`[enlace omitido]`).
- **Elementos ocultos.** `fetch_url` elimina `script`, `style`, `template`, `svg`, `iframe` y los elementos con `hidden`, `aria-hidden="true"` o `display:none`, vehículos habituales de inyección. El renderer hace lo mismo sobre el DOM final (`innerText` ya excluye lo que no se ve).
- **Mismas reglas para todo el texto.** El texto de un PDF o de una página renderizada entra igual que el HTML: en bloques `DATOS_NO_CONFIABLES`, sin elegir tools, con la verificación de nombres y dominios contra esa misma página y con el `SourceLedger`.

Controles de egreso de `fetch_url` (protección SSRF), aplicados a la primera petición **y a cada redirección**:

| Control | Valor |
|---|---|
| Esquemas | Solo `http` y `https`; sin credenciales en la URL |
| Puertos | `FETCH_URL_ALLOWED_PORTS` (por defecto 80, 443, 8080, 8443) |
| Hosts | Allowlist y denylist (`FETCH_URL_ALLOWLIST`, `FETCH_URL_DENYLIST`); siempre bloqueados `localhost`, `*.local`, `*.internal`, `metadata.google.internal` y nombres de una sola etiqueta |
| DNS | **Todas** las IP resueltas deben ser públicas. Se rechazan loopback, privadas, link-local (169.254.169.254 incluida), CGNAT, multicast, documentación, benchmark y reservadas, también incrustadas en IPv6 (`::ffff:`, NAT64, 6to4, Teredo) |
| Rebinding | El socket se conecta a la IP ya comprobada (`lookup` fijado): no hay segunda resolución DNS |
| Redirecciones | Máximo 3 |
| Tiempo | 15 s en total |
| Tamaño | 2 MB, contado tras descomprimir (gzip, deflate, br) |
| Texto devuelto | 40 000 caracteres como máximo; también título y enlaces absolutos |
| Tipos | Texto (HTML, XHTML, XML, JSON, `text/*`) y **PDF** (`application/pdf` o firma `%PDF-`, también como `application/octet-stream`). El resto devuelve `UNSUPPORTED_CONTENT_TYPE` |
| PDF | Texto extraído en memoria con `unpdf` (PDF.js sin binarios nativos, sin `eval`, sin fuentes del sistema ni peticiones externas), máximo 300 páginas, dentro de los mismos 2 MB / 40 000 caracteres / 15 s. Salida con `content_kind = "pdf"`, `pdf_pages`, título de los metadatos y enlaces `http(s)` de las anotaciones |
| Detección de app JS | `js_app_likely` en las páginas HTML: poco texto visible con scripts, mucho más script que texto, punto de montaje de SPA vacío (`#app`, `#root`, `app-root`…), aviso `<noscript>` de JavaScript o marcadores de framework con poco texto |
| Cabeceras | `User-Agent: PubliexpeCommercialOS/0.1` (solo ASCII: un carácter no ASCII provocaba 403 en ifema.es y alimentaria.com), sin cookies ni cabeceras de autenticación |

Códigos de error de `fetch_url`: `URL_NOT_ALLOWED`, `REDIRECT_NOT_ALLOWED`, `SSRF_BLOCKED`, `DNS_ERROR`, `TOO_MANY_REDIRECTS`, `FETCH_TIMEOUT`, `HTTP_ERROR`, `UNSUPPORTED_CONTENT_TYPE`, `NETWORK_ERROR`, `PDF_UNREADABLE`, `PDF_ENCRYPTED` y `PDF_TOO_LARGE` (PDF cortado por el límite de 2 MB que no se puede leer).

### Render de JavaScript (`render_url`)

`render_url` no ejecuta un navegador en el runtime: llama por HTTP al servicio interno `pxos-renderer` (`services/renderer/`, Playwright + Chromium en su propio contenedor), así que la imagen del runtime no crece. Consulta [services/renderer/README.md](../../services/renderer/README.md) para la API, los controles de seguridad del navegador y la integración en Docker.

| Aspecto | Comportamiento |
|---|---|
| Destino | `RENDERER_URL` + `/render` (por defecto `http://pxos-renderer:3000`, dentro de `pxos-net`). Es configuración de confianza: no pasa por la guarda SSRF |
| Antes de llamar | La URL a renderizar pasa `checkUrl` con la misma política de hosts que `fetch_url` (esquema, credenciales, puertos, allow/denylist, nombres internos, IP literales). El renderer repite la comprobación con DNS y la aplica a cada petición del navegador |
| Entrada | `url`, y opcionales `waitMs`, `maxChars`, `minTextChars` (espera de hidratación), `waitUntil` (`domcontentloaded`, `load`, `networkidle`), `maxPages` (1-20, paginación en el cliente) y `captureJson` (respuestas JSON de la página) |
| Respuesta | Validada con zod: texto recortado a 40 000 caracteres, título, hasta 200 enlaces `http(s)`, `finalUrl` comprobada otra vez con `checkUrl`, `content_kind = "rendered"`, `renderMs`, `hydrated`, `pagesRead` y `pageUrls` (también comprobadas con `checkUrl`), `paginationStop` y, con `captureJson`, `jsonResponses` (otra vez filtradas aquí: mismo origen que `finalUrl`, `checkUrl`, 200 KB y 5 como máximo) y `jsonSkipped` (con `refused_here`). Hasta 600 enlaces; los que tienen la misma URL se fusionan conservando el primer texto no vacío |
| Tiempo | 25 s de JavaScript en el renderer, más 3 s por página adicional de `maxPages` (máximo 60 s); 40 s de espera en el cliente, más lo mismo (`RENDER_TIMEOUT`) |
| Sin renderer | `RENDERER_URL` vacío u `off`, o el servicio no responde (DNS, conexión rechazada): `RENDERER_NOT_CONFIGURED`. El scout lo trata como "sin render" y sigue |

Códigos de error de `render_url`: `RENDERER_NOT_CONFIGURED`, `INVALID_URL`, `URL_NOT_ALLOWED`, `REDIRECT_NOT_ALLOWED`, `RENDER_TIMEOUT`, `RENDERER_BAD_RESPONSE` y los del renderer (`SSRF_BLOCKED`, `NAVIGATION_BLOCKED`, `DOWNLOAD_BLOCKED`, `HTTP_ERROR`, `RENDERER_BUSY`…).

### Trace y coste

Cada llamada al LLM es un paso `MODEL` con `model` (el modelo real que respondió, por ejemplo `gemini-3.8-flash`), tokens y `output.cost` (`amount`, `currency` y, con grounding, `grounding` y `grounding_units`). La llamada con búsqueda guarda además `output.grounding` (consultas, fuentes, `source_trust = untrusted`). Cada tool es un paso `TOOL` con `output.costEur`. `AgentExecution.model_cost` y `TaskRun.cost` acumulan el coste del proveedor en USD; `output.cost.eur` y el `agentRunSummary` lo convierten a EUR con `configuration.usd_to_eur` (por defecto `0.86`).

### Configuración de la versión

| Clave de `configuration` | Por defecto | Uso |
|---|---|---|
| `implementation` | — | `prospector` |
| `tool_policy` | — | `find_company`, `upsert_company`, `create_signal`, `create_hypothesis`, `create_agent_run_summary`, `fetch_url` (máximo 430 llamadas: páginas, PDF, redirecciones, fichas, comprobación de dominios y resolución de dominios por nombre) y `render_url` (máximo 115: catálogo y fichas), `list_event_signals` (máximo 2) y `expire_signal` (máximo 50; modo señales); techo `LOW_WRITE`; 1 500 llamadas por ejecución (el límite real de una ejecución scout es su presupuesto de tiempo) |
| `min_confidence` | `0.5` | Umbral para escribir en Twenty |
| `usd_to_eur` | `0.86` | Conversión del coste para Twenty |
| `model_options` | `{}` | `thinking_level` (Gemini 3.x), `thinking_budget` (Gemini 2.5), `temperature` |
| `max_output_tokens` | `4096` | Por llamada; incluye los tokens de razonamiento |
| `task_name` | `daily-event-prospecting` | Campo `task` del `agentRunSummary` (modos señales y directo) |
| `scout.task_name` | `weekly-event-scouting` | Campo `task` del `agentRunSummary` (modo scout) |
| `scout.max_events` | `3` | Ferias por ejecución (máximo 3) |
| `scout.max_exhibitors_per_event` | `100` | Expositores evaluados por feria (máximo 200) |
| `scout.max_fetches` | `18` | Descargas por ejecución (páginas y PDF) |
| `scout.max_pages_per_event` | `3` | Páginas leídas por feria (portada → catálogo → lista); los renders y los PDF enlazados no cuentan |
| `scout.max_renders` | `4` | Renders JavaScript (`render_url`) por ejecución. `0` = nunca renderizar |
| `scout.max_pdfs_per_event` | `2` | PDF de catálogo o listado enlazados que se leen por feria (máximo 2) |
| `scout.max_catalog_pages` | `10` | Páginas del listado de expositores por feria, la primera incluida (máximo 20). `1` = solo la primera |
| `scout.max_profile_lookups` | `60` | Fichas de expositor abiertas por ejecución para buscar la web de los relevantes sin dominio (máximo 100). `0` = no abrir fichas |
| `scout.profile_concurrency` | `2` | Fichas abiertas a la vez (1-4; el renderer hace 2 renders simultáneos) |
| `scout.time_budget_ms` | `1200000` | Presupuesto de tiempo de la ejecución scout, en ms (20 min; mínimo 10 s, máximo 25 min) |
| `scout.capture_json` | `true` | Pedir al renderer las respuestas JSON de las páginas de catálogo (atajo de la API JSON). `false` = solo el texto |
| `scout.max_redirect_resolutions` | `3` | Redirecciones de grounding resueltas para conocer su dominio |
| `scout.event_signal_confidence` | `0.5` | Confianza de la señal de evento sin expositores |
| `scout.verify_unsourced_by_fetch` | `true` | Sin fuentes de grounding, aceptar la URL si la página corrobora la feria. `false` = estricto |
| `scout.max_company_signals_per_sector` | `3` | Señales de empresa (noticias) creadas por sector y ejecución cuando la entrada lleva `company_signals` (máximo 5). `0` = nunca buscarlas |

### Seed

```sh
pnpm seed                                        # tenant DEFAULT_TENANT_ID (publiexpe)
pnpm seed -- --tenant=otro --input=evento.json
```

Es idempotente:

- **Skills** (primero): crea las que faltan con su versión 1 `ACTIVE` y el texto exacto de las constantes de código. No modifica las que ya existen. Consulta [Skills](#skills).
- **Agente `Prospector`**: si no existe, lo crea con la versión 1 `ACTIVE` (`model_provider = gemini`, `model = gemini-flash-latest`, `thinking_level = low`, la tool policy anterior y el prompt en español con los diferenciales de PubliEXPE: ofertas, trato cercano, taller propio y precio). Si existe y su versión activa es distinta, añade una versión nueva, la activa y pasa la anterior a `DEPRECATED`. Si es igual, no cambia nada.
- **Tarea `daily-event-prospecting`** (v2, tanda 15): `CRON 0 8 * * *` en `Europe/Madrid`, `timeout_ms = 1800000`, sin reintentos, `default_input = { "mode": "signals" }` (modo señales). `--input=fichero.json` aún acepta un fixture del modo directo para un tenant de demo. Si cambia, se actualiza y se guarda una `TaskDefinitionVersion` nueva (la v1 con la feria de ejemplo se conserva).
- **Tarea `weekly-event-scouting`** (modo scout, solo descubrimiento desde la tanda 15): `CRON 30 7 * * 1` (lunes 07:30) en `Europe/Madrid`, `timeout_ms = 1800000`, sin reintentos. Desde la tanda 21 (v3), `default_input = { "sectors": ["alimentación y bebidas", "horeca y food service", "farmacia y salud", "cosmética y belleza", "franquicias y retail", "industria y packaging"], "region": "España", "horizon_months": 6, "discover_only": true, "company_signals": true }` (antes, `sector: "alimentación y bebidas"`). Desde el fix del 2026-10-26 (v4) añade `"company_signal_kinds": ["financiacion", "aniversario"]` (`SCOUT_COMPANY_SIGNAL_KINDS`): las aperturas ya no se buscan. Desde el fix del 2026-11-03 (v5), `"company_signal_kinds": ["financiacion"]` y `"company_signal_max_age_days": 30` (`SCOUT_COMPANY_SIGNAL_MAX_AGE_DAYS`): tampoco aniversarios, y solo noticias del último mes: cada feria verificada queda como señal FAIR `NEW` con URL y fecha, sin leer ni evaluar expositores, y cada noticia de empresa verificada como señal `NEW` «… — apertura | financiación | aniversario». Para cambiar la lista, edita `SCOUT_SECTORS` y ejecuta el seed (versión nueva de la tarea) o cambia el `default_input` por la API de tareas.
- **Tareas retiradas** (`RETIRED_TASKS`, hoy `event-scouting-live-test-muxyo7gz`): `enabled = false` con una versión nueva; nunca se borran.
- **Agente `BajasAgent` y tarea `process-unsubscribes`**: `CRON 0 */2 * * *` en `Europe/Madrid`, sin LLM (`model_provider = stub`), tool policy `get_note` + `update_note` (una escritura por ejecución). Desde la tanda 12 la tarea queda **desactivada** (`enabled = false`). Consulta [Inbound de bajas](#inbound-de-bajas).
- **Agente `InboxAgent` y tarea `process-inbox`**: `CRON 0 */2 * * *` en `Europe/Madrid`, Gemini Flash solo para las respuestas que las reglas no deciden, tool policy `get_note` + `update_note` + `create_note` + `find_company`. Consulta [Triaje del buzón](#triaje-del-buzón).
- **Agente `FollowUpAgent` y tarea `lead-followup-check`** (tanda 21): `CRON 30 8 * * *` en `Europe/Madrid`, sin LLM (`model_provider = stub`), tool policy `list_sent_hypotheses` + `get_note` (una cada una) + `create_crm_task` (20). Consulta [Seguimiento de envíos sin respuesta](#seguimiento-de-envíos-sin-respuesta-tanda-21).
- **Agente `MeetingSyncAgent` y tarea `meeting-sync`** (tanda 22): `CRON */30 * * * *` en `Europe/Madrid`, en la tanda 22 sin LLM (`model_provider = stub`), tool policy `list_calendar_events` + `list_open_opportunities` (una cada una) + `mark_opportunity_meeting` y `create_crm_task` (20 cada una). Sin calendario sincronizado termina `SKIPPED` (`no_calendar_channel`) sin coste. Tanda 24: versión nueva con `model_provider = gemini` (rol `executor_cheap`), skill `meeting-brief`, `meeting_brief.enabled` y las tools `get_meeting_brief_context`, `list_crm_messages` y `append_crm_task_section` (10 fichas por ejecución); la versión de la tanda 22 se conserva. Consulta [Reuniones: huecos y detección](#reuniones-huecos-y-detección-tanda-22).
- **Agente `SetterReportAgent` y tarea `setter-weekly-report`** (tanda 24): `CRON 45 8 * * 1` (lunes 08:45) en `Europe/Madrid`, sin LLM (`model_provider = stub`), tool policy `read_setter_crm` (12) + `create_report_note` (1). Consulta [Métricas de setter](#métricas-de-setter-tanda-24).
- **Agente `MeetingSyncAgent` y tarea `meeting-sync`** (tanda 22): `CRON */30 * * * *` en `Europe/Madrid`, sin LLM (`model_provider = stub`), tool policy `list_calendar_events` + `list_open_opportunities` (una cada una) + `mark_opportunity_meeting` y `create_crm_task` (20 cada una). Sin calendario sincronizado termina `SKIPPED` (`no_calendar_channel`) sin coste. Consulta [Reuniones: huecos y detección](#reuniones-huecos-y-detección-tanda-22).

Las dos tareas usan la misma versión del agente. La versión del seed añade `fetch_url` a la tool policy, la configuración `scout` y la skill `event-source-discovery` v1, y sube la skill `prospector-event-exhibitors` a v2 (datos en bloques `DATOS_NO_CONFIABLES`): al ejecutar el seed sobre una BD existente se crea una versión nueva del agente.

La versión actual del seed añade `render_url` a la tool policy, sube los límites del scout (`max_fetches` 18, `max_pages_per_event` 3, `max_renders` 4, `max_pdfs_per_event` 2) y la skill `event-source-discovery` a v2 (PDF y páginas renderizadas): ejecuta `pnpm seed` después de desplegar para crear la versión nueva. Hasta entonces, la versión activa no tiene `render_url` en su política: el scout lee PDF pero no renderiza (`render.disabled = TOOL_NOT_ALLOWED`).

La versión de la tanda 5 sube `max_exhibitors_per_event` a 60, añade `max_catalog_pages` (3) y `max_profile_lookups` (10, hoy 100), amplía la tool policy (`fetch_url` 42, `render_url` 15, 640 llamadas) y sube la skill `event-source-discovery` a v3 (paginación y fichas). Necesita el renderer con `max_pages` (imagen `pxos-renderer` reconstruida desde esta rama). Con un renderer anterior, el scout lee solo la primera página y, como los enlaces del listado llegan sin texto, no encuentra las fichas.

La versión de la tanda 6 (catálogo completo) sube `max_catalog_pages` a 10, `max_profile_lookups` a 60 y `max_exhibitors_per_event` a 100, añade `time_budget_ms` (20 min), `profile_concurrency` (2) y `capture_json` (`true`), amplía la tool policy (`fetch_url` 230, `render_url` 115, 1 500 llamadas) y sube la skill `event-source-discovery` a v4. Para el atajo JSON y más de 5 páginas necesita pxos-renderer 0.2 (imagen reconstruida desde esta rama); con uno anterior, el scout lee 5 páginas y extrae el texto.

La versión de la tanda 21 añade `create_signal_note` a la tool policy (máximo 2; la nota de una señal de empresa sin web verificada) y `scout.max_company_signals_per_sector` (3), sube `weekly-event-scouting` a la lista de sectores con señales de empresa y `prospect-on-qualified` a una versión que pasa `signal_type` y `signal_kind` del evento. Ejecuta `pnpm seed` después de desplegar; las versiones anteriores se conservan. Sin el seed, la tarea semanal sigue con un solo sector y sin noticias, y una señal de empresa calificada se reconoce igual por el sobre del evento (`event.data.signal_kind`), pero su nota sin web falla con `TOOL_NOT_ALLOWED` (queda en `result.error`).

> **Importante:** ejecuta el seed después de desplegar este código. Un runtime anterior trataría la entrada de `weekly-event-scouting` como entrada directa no válida y cerraría la ejecución del lunes como `FAILED`.

La versión de la tanda 20 sube `fetch_url` a 430 llamadas y el techo a 3 012 por ejecución para el resolvedor de dominios (50 búsquedas como máximo × 4 lecturas, más un `find_company` por expositor relevante sin dominio). Ejecuta `pnpm seed` después de desplegar: la versión anterior queda `DEPRECATED`. Sin el seed, el resolvedor funciona con los límites antiguos y, si se agotan, las lecturas devuelven `TOOL_CALL_LIMIT` y el expositor queda dudoso o sin dominio.

La versión MVP-1 del seed deja `system_prompt` vacío y referencia las skills de la BD por nombre y sin versión (`[{"name": "prospector-event-exhibitors"}, {"name": "event-source-discovery"}, {"name": "exhibitor-list-extraction"}]`; en el EmailDrafter, `[{"name": "email-first-contact-draft"}]`): al ejecutar el seed se crea una versión nueva de los dos agentes. El texto que recibe el modelo no cambia.

La fixture tiene tres expositores ficticios: uno claramente relevante (fabricante de conservas con stand propio), uno dudoso (distribuidor de envases que también imprime bolsas promocionales) y uno irrelevante (organismo público que compra por licitación).

### Gemini

`GeminiProvider` usa la API REST v1beta (`models/{model}:generateContent`) con la cabecera `x-goog-api-key`:

- `system` va a `systemInstruction` y los mensajes `assistant` se envían con el rol `model`.
- `options.responseSchema` activa `responseMimeType: application/json` y `responseJsonSchema`.
- Tokens desde `usageMetadata`. Los tokens de razonamiento (`thoughtsTokenCount`) se facturan como salida y los de caché se restan de la entrada.
- Reintenta `429`, `5xx`, errores de red y timeouts con backoff exponencial (1 s, 2 s, 4 s; máximo 3 reintentos) y respeta `Retry-After` y `RetryInfo.retryDelay`.
- Prioridad del modelo: `agent_version.model` (si empieza por `gemini`) > `GEMINI_MODEL` > `gemini-flash-latest`.

El coste se calcula con la tabla editable de `src/providers/gemini-pricing.ts`, por el modelo concreto de `modelVersion` (los alias `*-latest` se resuelven a su modelo real). Precios de la capa de pago, USD por millón de tokens, consultados el 2026-10-06 en [ai.google.dev/gemini-api/docs/pricing](https://ai.google.dev/gemini-api/docs/pricing):

| Modelo | Entrada | Salida (incluye razonamiento) | Caché |
|---|---|---|---|
| `gemini-3.8-flash` (servía `gemini-flash-latest` el 2026-10-06) | 0,75 (1,50 desde 2027-01-01) | 3,75 (7,50 desde 2027-01-01) | 0,075 (0,15) |
| `gemini-3.5-flash` | 1,50 | 9,00 | 0,15 |
| `gemini-2.5-flash` | 0,30 | 2,50 | 0,03 |
| `gemini-2.5-flash-lite` | 0,10 | 0,40 | 0,01 |

Cuando Google cambie un precio, añade un periodo nuevo con su fecha `from` en vez de sobrescribir el anterior.

**Grounding con Google Search.** `options.grounding = true` (por llamada, desactivado por defecto) añade `tools: [{ google_search: {} }]` y `toolConfig.includeServerSideToolInvocations = true`. El resultado trae `grounding` con las consultas ejecutadas y las fuentes web, leídas de `groundingMetadata` (`webSearchQueries`, `groundingChunks[].web`) y de las partes `toolCall` / `toolResponse` de tipo `GOOGLE_SEARCH_WEB`. El coste de búsqueda se suma a `cost.modelCost` y se desglosa en `cost.groundingCost` y `cost.groundingUnits`. Tabla `GEMINI_GROUNDING_PRICING`, consultada el 2026-10-07 en la misma página de precios:

| Familia | Precio (capa de pago) | Unidad facturada |
|---|---|---|
| Gemini 3.x (3.8, 3.7, 3.6, 3.5 Flash, Flash-Lite, 3 Flash Preview) | 5 000 búsquedas gratis al mes compartidas entre modelos 3.x; después **14 USD por 1 000 búsquedas** | Cada consulta a Google que ejecuta el modelo (una llamada puede lanzar varias) |
| Gemini 2.5 Flash / Flash-Lite | 1 500 RPD gratis; después 35 USD por 1 000 prompts con grounding | Cada prompt con grounding |

El runtime cobra al precio de lista y no descuenta la cuota gratuita (no la puede ver): el coste registrado es una cota superior. En la capa gratuita el grounding de Gemini 3.x no está disponible.

Observado el 2026-10-07 con `gemini-3.8-flash`: el modelo ejecuta las búsquedas (7 consultas en una llamada, 0,098 USD) pero la respuesta no incluye `groundingMetadata` y la `toolResponse` solo trae las sugerencias de búsqueda (HTML con enlaces a google.com), sin URL de resultados. Por eso existe la verificación por descarga del modo scout.

### Tests del Prospector

- `test/unit/prospector-agent.test.ts` y `test/unit/gemini-provider.test.ts`: con `StubProvider` (respuestas guionizadas) y `FakeTwenty`. Cubren el parseo, el reintento por JSON inválido, el flujo de tools, la idempotencia y la agregación de coste.
- `test/integration/prospector-live.test.ts`: **en vivo**. Ejecuta el seed y un `TaskRun` con la fixture contra Gemini, Twenty y PostgreSQL reales, y comprueba empresa, señal, hipótesis y `agentRunSummary` en Twenty. Se salta si falta `GEMINI_API_KEY`, `TWENTY_API_KEY`, Twenty o PostgreSQL, o si `SKIP_LLM_TESTS=1`. Usa los nombres de la fixture (datos de demo, sin prefijo `[TEST]`) en el tenant `publiexpe`; como todas las escrituras son idempotentes, repetirlo solo añade un `agentRunSummary`. Cuesta unos 0,005 € por ejecución.

- `test/unit/fetch-url.test.ts`: guardas SSRF (rangos IPv4/IPv6, URL internas, allow/denylist, IP privada en DNS, DNS mixto, redirección a IP privada o a host privado, límite de redirecciones), truncado de texto y de bytes (también tras gzip, con un servidor local real), timeout, tipos de contenido, charset y `htmlToText`; PDF (detección por tipo y por firma, texto, título y enlaces de una fixture generada con `test/helpers/make-pdf.ts`, recorte, PDF corrupto o cortado) y detección de app JavaScript.
- `test/unit/render-url.test.ts`: `render_url` con `FakeRenderer` y con un servidor HTTP local: configuración (`RENDERER_URL`), renderer no configurado o caído, URL rechazadas antes de llamar (privadas, internas, puertos, denylist), validación y recorte de la respuesta, mapeo de errores y timeout.
- `test/unit/gemini-grounding.test.ts`: cuerpo con `google_search`, parseo de `groundingMetadata` y de las partes `toolCall` / `toolResponse`, y precio por consulta.
- `test/unit/event-scout.test.ts`: modo scout con `StubProvider`, `FakeWeb` (DNS y transporte simulados), `FakeRenderer` y `FakeTwenty`: extracción y verificación de expositores, delimitación del contenido web e intento de inyección, validación de `source_url`, URL no respaldadas, señal de evento, redirecciones de grounding, verificación por corroboración, horizonte y fallos; catálogo JavaScript renderizado (y cadena portada → app → lista de Gastrónoma), renderer no configurado o fuera de la tool policy, PDF de catálogo enlazado (inyección incluida) y fusión de expositores de HTML y PDF.
- `test/unit/exhibitor-domains.test.ts`: paginación del listado (en el cliente con `FakeRenderer` y por enlaces con `FakeWeb`), extracción de la web de la ficha (etiqueta, enlace único, texto), redes sociales como metadato, dominio de la feria y plataformas rechazados, ficha de otra empresa, DNS que no resuelve y dominio con IP privada, presupuestos (`max_profile_lookups`, `max_catalog_pages`), orden de coste (todas las evaluaciones antes de la primera ficha y todas las fichas antes de la primera escritura) y renderer sin `max_pages`.
- Integración del renderer (Chromium real): consulta [services/renderer/README.md](../../services/renderer/README.md#tests).
- `test/integration/event-scout-live.test.ts`: **en vivo**, con grounding real. No ejecuta el seed: usa su propio agente (`Prospector Scout (live test)`) y una tarea `MANUAL` (`event-scouting-live-test`), así no programa nada. Limitado a 1 feria y 5 expositores; cuesta unos 0,10 USD (casi todo, búsquedas). `SKIP_LLM_TESTS=1` lo salta. Con `SCOUT_LIVE_EVENT_URL=https://…` (y `-t event_url`) ejecuta el modo `event_url`, sin grounding. Con `SCOUT_LIVE_DOMAINS=1` y `-t "exhibitor domains"` ejecuta la prueba de aceptación de la tanda 5 sobre esa URL (paginación + fichas): exige al menos 5 empresas con dominio de su ficha, cada una con señal `FAIR` e hipótesis `PROPOSED`; cuesta unos 0,14 €. La prueba lleva el agente a la configuración actual del seed (versión nueva si cambió). `SCOUT_LIVE_AGENT_NAME` y `SCOUT_LIVE_TASK_NAME` cambian los nombres del agente y la tarea (un agente archivado no se puede modificar).

Para ejecutarlo en local, copia también la clave de Gemini a tu `.env`:

```sh
grep '^GEMINI_API_KEY=' ../../deployments/.env >> .env
pnpm vitest run test/integration/prospector-live.test.ts
```

## Inbound de bajas

Primera pieza del Inbound Manager ([LLD v0.1, sección 10.2](../../docs/LLD-0.1-publiexpe-commercial-os.md#102-inbound-y-conversaciones)): procesa las peticiones de baja de forma automática, sin LLM y sin aprobación (cumplimiento).

> **Nota:** desde la tanda 12 el buzón lo lee la tarea `process-inbox` (InboxAgent, consulta [Triaje del buzón](#triaje-del-buzón)), que procesa las bajas exactamente con estas reglas y además clasifica el resto del correo. El seed deja `process-unsubscribes` **desactivada** (no se archiva ni se borra; se puede lanzar a mano) para que el buzón tenga un solo lector. Esta sección describe el procesamiento de bajas, común a los dos agentes.

> **Importante:** este componente solo **lee** correo y solo **añade** líneas a la lista de supresión. No envía, responde, reenvía, mueve ni borra mensajes, y el runtime no usa SMTP en ningún sitio.

### Cómo funciona

La tarea `process-unsubscribes` (`CRON 0 */2 * * *`, `Europe/Madrid`, `max_concurrency = 1`) ejecuta el **BajasAgent** (`implementation = "inbound_bajas"`):

1. Conecta por IMAP con TLS a `IONOS_IMAP_HOST` y abre la carpeta con `EXAMINE` (solo lectura).
1. Busca los mensajes con UID mayor que el último procesado (tabla `inbound_state`). En la primera ejecución, o si el servidor cambia `UIDVALIDITY`, busca los recibidos desde `initial_since` (`2026-10-06`, inicio del warm-up).
1. Descarga cada mensaje con `BODY.PEEK[]` (no lo marca como leído), hasta `max_message_bytes` (256 KB) y `max_messages_per_run` (200) por ejecución. Si hay más, la siguiente ejecución continúa.
1. Clasifica cada mensaje con reglas fijas (consulta [Señales](#señales-de-baja)).
1. Si hay bajas, lee la nota `Lista de supresión — NO contactar` (`get_note`), descarta las direcciones que ya están (o cuyo `@dominio` está) y añade al final una línea por dirección nueva con `update_note`:

   ```
   email — AAAA-MM-DD — baja solicitada (asunto: "...")
   ```

   La fecha es la de recepción en el servidor (`INTERNALDATE`), en `Europe/Madrid`. El asunto se limpia (sin comillas, `@`, ni sintaxis markdown o HTML) y se recorta a 80 caracteres.

1. Solo si la escritura en Twenty ha ido bien, guarda el último UID. Si Twenty falla, el cursor no avanza y la siguiente ejecución lo reintenta (la deduplicación lo hace idempotente).

El TaskRun y su trace guardan los contadores (`messages_reviewed`, `bajas_detected`, `new_entries`, `duplicates`, `ignored_*`, `parse_errors`, `marked_seen`). Del correo ignorado el trace solo guarda el UID y el motivo; de la nota, solo su tamaño.

Sin `IONOS_IMAP_USER` o `IONOS_IMAP_PASSWORD`, la ejecución termina `COMPLETED` con `outcome = SKIPPED` y el motivo (`IMAP no configurado: faltan ...`), sin leer nada.

### Señales de baja

El cuerpo del correo es **dato no confiable**: no se interpreta como instrucciones. La dirección que se añade sale siempre de la cabecera `From` parseada, nunca del cuerpo ni de `Reply-To`.

| Señal | Regla |
|---|---|
| `recipient_baja_address` | `baja@publiexpe.info` aparece en `To`, `Cc`, `Delivered-To`, `X-Forwarded-To`, `X-Original-To`, `Envelope-To` o `Resent-To` |
| `subject_keyword` | El asunto, sin prefijos `Re:`/`RV:`/`Fwd:`, es exactamente `baja`, `stop`, `unsubscribe`, `no contactar`... o contiene la palabra `baja` o `unsubscribe`, o una de las frases de baja |
| `body_phrase` | El texto que escribió el remitente contiene una frase como "darme de baja", "me deis de baja", "solicito la baja", "quitarme de la lista", "no me contactéis", "no volváis a escribir", "unsubscribe", "remove me from" |
| `body_keyword_only` | La primera línea del texto es solo `BAJA`, `STOP` o `Unsubscribe` |

Reglas comunes:

- Las frases se comparan en minúsculas, sin tildes y con límites de palabra.
- Del cuerpo se descarta el texto citado (líneas `>`, el bloque "El ... escribió:" y la cabecera "De: / Enviado:" de Outlook), nuestro pie de baja y la firma `-- `. Se analizan como máximo 4.000 caracteres.
- Nunca es baja: el correo automático (`Auto-Submitted`, `List-Unsubscribe`, `List-Id`, `Precedence: bulk`, rebotes `multipart/report`, remitentes `mailer-daemon`, `no-reply`...), el de nuestros dominios (`publiexpe.info`, `publiexpe.com`) y el que no tiene un `From` válido. Las cabeceras `List-*` se buscan en las líneas originales: mailparser las agrupa en una sola entrada `list` (hasta la tanda 12 no se detectaban y solo contaba el remitente).

### Buzón: lo único que se modifica

Por defecto, nada. Con `mark_seen: true` en la configuración de la versión, el agente añade el flag `\Seen` (y solo ese) a los mensajes que ha procesado como baja. El resto no se toca nunca. El valor por defecto es `false` para que un falso positivo no oculte la respuesta de un cliente en la bandeja.

### Configuración de la versión

| Clave | Por defecto | Uso |
|---|---|---|
| `suppression_note_id` | `6658e882-60f9-427f-808d-dc5c255570dc` | Nota de Twenty con la lista |
| `suppression_note_title` | `Lista de supresión — NO contactar` | `update_note` se niega a escribir si el título no coincide |
| `unsubscribe_addresses` | `["baja@publiexpe.info"]` | Destinatarios que significan baja |
| `own_domains` | `["publiexpe.info", "publiexpe.com"]` | Remitentes que nunca son baja |
| `imap_mailbox` | `INBOX` | Carpeta (gana sobre `IONOS_IMAP_MAILBOX`) |
| `initial_since` | `2026-10-06` | Fecha desde la que se lee la primera vez |
| `max_messages_per_run` / `max_message_bytes` | `200` / `262144` | Límites por ejecución y por mensaje |
| `mark_seen` | `false` | Marca `\Seen` en las bajas procesadas |

### Tabla `inbound_state`

Migración `0004_inbound`. Un cursor por `(tenant_id, consumer, mailbox)`; se actualiza en sitio (el historial son los TaskRuns).

| Columna | Tipo | Uso |
|---|---|---|
| `tenant_id` | `text` | Tenant |
| `consumer` | `text` | Lector del buzón: `bajas` (BajasAgent) o `inbox` (InboxAgent, triaje general); cada uno con su cursor |
| `mailbox` | `text` | `usuario@host/CARPETA` (sin contraseña) |
| `uid_validity` | `bigint` | `UIDVALIDITY` de la carpeta cuando se guardó el cursor |
| `last_uid` | `bigint` | Último UID procesado; nunca retrocede con el mismo `UIDVALIDITY` |
| `last_run_at` | `timestamptz` | Última ejecución que avanzó el cursor |
| `last_summary` | `jsonb` | Contadores de esa ejecución (sin contenido de correos) |

### Puesta en marcha

1. Añade `IONOS_IMAP_USER` y `IONOS_IMAP_PASSWORD` (y, si cambian, `IONOS_IMAP_HOST`/`IONOS_IMAP_PORT`) al entorno del runtime. En Docker, el servicio `pxos-runtime` de `deployments/docker-compose.yml` tiene que pasarlas en `environment` (consulta [Docker](#docker)).
1. Ejecuta `pnpm db:migrate` (o arranca con `RUN_MIGRATIONS=true`) y `pnpm seed`.
1. Revisa la primera ejecución: `GET /task-runs/{id}` muestra los contadores y las direcciones añadidas.

### Tests

- `test/unit/inbound-bajas.test.ts`: clasificación con fixtures RFC 822 (incluidos citas, Outlook, HTML en base64, newsletters, rebotes, autorrespuestas e intentos de inyección), formato y deduplicación de la lista, cursor, degradación sin credenciales y el cliente imapflow real contra `FakeImapServer` (comprueba que solo se envían `EXAMINE`, `UID SEARCH` y `UID FETCH ... BODY.PEEK[]`).
- `test/integration/inbound-bajas.test.ts` (PostgreSQL): seed, `process-unsubscribes` → `RunProcessor` → BajasAgent → servidor IMAP falso → nota en FakeTwenty → `inbound_state` y trace.
- `test/integration/inbound-bajas-live.test.ts`: con `IONOS_IMAP_*` en el entorno o en `.env`, conecta al buzón real en solo lectura, lista y clasifica **sin escribir nada** (ni en el buzón ni en Twenty) e imprime lo que añadiría. Con `TWENTY_API_KEY`, prueba además `update_note` sobre una nota de prueba `[TEST] pxos-it ...` (nunca sobre la lista real). Sin credenciales se salta.

## Triaje del buzón

La tarea `process-inbox` (`CRON 0 */2 * * *`, `Europe/Madrid`, `max_concurrency = 1`, la cadencia de la antigua `process-unsubscribes`) ejecuta el **InboxAgent** (`implementation = "inbound_inbox"`). Clasifica cada correo entrante **una sola vez** y prepara al comercial lo que necesita. **Nunca envía ni responde**: el lector IMAP es el mismo de solo lectura (`EXAMINE` + `BODY.PEEK[]`) y no existe ninguna tool de correo.

### Clases

Primero van las reglas deterministas, sin LLM ([src/inbound/triage-rules.ts](src/inbound/triage-rules.ts)), en este orden:

| Clase | Señales (`signals`) |
|---|---|
| `REBOTE` | `dsn_report` (`multipart/report; report-type=delivery-status` o parte `message/delivery-status`); `daemon_sender` (`MAILER-DAEMON`, `postmaster`...) + `bounce_subject` ("Undelivered Mail", "Mail delivery failed", "Delivery Status Notification", "Mensaje no entregado"...); o `Auto-Submitted` + asunto de rebote. `hard_bounce` si el DSN dice `Action: failed` con `Status: 5.x.x` (sin DSN: códigos 55x / 5.x.x o "user unknown", "no existe"...); `soft_or_unknown_bounce` si es 4.x.x, `delayed` o no se sabe. El destinatario fallido sale de `Final-Recipient`, de las cabeceras devueltas (`text/rfc822-headers`) o de la única dirección del texto; nunca de nuestros dominios |
| `AUTO_REPLY` | `read_receipt` (MDN); `auto_submitted`, `x_autoreply`, `precedence_auto_reply`, `precedence_bulk`, `bulk_list` (`List-*`, `Feedback-ID`), `automated_sender` (`no-reply`, `newsletter`...); y, **después** del chequeo de baja, `auto_reply_subject` ("Respuesta automática:", "Automatic reply:", "Fuera de la oficina:", "Out of office"...) |
| `OTRO` | `invalid_sender`, `own_domain`, `empty_text` (solo trae el mensaje citado) |
| `BAJA` | Exactamente el clasificador de bajas ([Señales de baja](#señales-de-baja)) |

El resto va al modelo ([src/inbound/reply-classifier.ts](src/inbound/reply-classifier.ts)): **una** llamada por mensaje, con el modelo de la versión (`gemini-flash-latest`, `thinking_level: low`, `max_output_tokens` 1024), el asunto y como máximo 2.000 caracteres del texto que escribió el remitente. El modelo devuelve `INTERESADO`, `PREGUNTA`, `NO_INTERESADO` u `OTRO` con su confianza. La decisión es conservadora:

- Respuesta inválida o error del modelo: `OTRO` (`llm_invalid_output` / `llm_error`).
- Confianza menor que `min_confidence` (0,6): `OTRO` (`low_confidence`).
- `NO_INTERESADO` con confianza menor que `no_interest_min_confidence` (0,85): `OTRO` (`no_interest_unconfirmed`).
- Un aplazamiento o una redirección es `OTRO`, nunca `NO_INTERESADO`.

> **Importante:** el correo es dato no confiable. Entra en el prompt solo dentro del bloque `<<<DATOS_NO_CONFIABLES id=…>>>` (id aleatorio, marcadores neutralizados), en el mensaje de usuario. El prompt de sistema (sin contenido del correo) ordena ignorar cualquier instrucción del bloque. El modelo solo puede elegir una de cuatro etiquetas: nada de lo que diga el correo dispara otra acción.

### Acciones

| Clase | Acción |
|---|---|
| `BAJA` | Línea `email — AAAA-MM-DD — baja solicitada (asunto: "...")` en la lista de supresión (igual que el BajasAgent) |
| `NO_INTERESADO` | Línea `email — AAAA-MM-DD — no interesado (respuesta) (asunto: "...")` en la lista de supresión **y** nota de respuesta |
| `INTERESADO` | Nota `Respuesta recibida — Interesado (AAAA-MM-DD HH:mm) 📬` + (tanda 19) Persona del remitente, Oportunidad de la empresa y Tarea «Responder a … 📬» + (tanda 22) borrador de la contestación en la tarea + (tanda 23, skill v2) nota «Cualificación — <empresa> 🧾» en la Oportunidad |
| `PREGUNTA` | Nota `Respuesta recibida — Pregunta (AAAA-MM-DD HH:mm) 📬` + (tanda 19) Persona del remitente si el `From` trae nombre y Tarea «Responder a … 📬» + (tanda 22) borrador. **Sin** Oportunidad |
| `REBOTE` duro | Nota `Rebote: el email no existe (AAAA-MM-DD HH:mm) ⚠️`; la lista de supresión no se toca |
| `AUTO_REPLY`, rebote blando, `OTRO` | Solo registro |

Las altas en la lista se escriben con **un** `get_note` + **un** `update_note` por ejecución (append-only, deduplicadas, mismo código que el BajasAgent: [src/inbound/suppression-writer.ts](src/inbound/suppression-writer.ts)).

Las notas se crean con `create_note` sobre la empresa y la hipótesis del envío al que responden. El envío se busca en `email_sends` ([src/inbound/reply-links.ts](src/inbound/reply-links.ts)):

1. Por la dirección del remitente (o, en un rebote, la del destinatario fallido): el último envío anterior a la recepción.
1. Si no hay, por dominio, cuando todos los envíos a ese dominio son de **una** empresa. Nunca en dominios de correo gratuito (`gmail.com`, `hotmail.com`...).
1. Sin envío, una respuesta se enlaza a la empresa de Twenty con ese dominio (`find_company`, solo si hay exactamente una). Sin empresa no hay nota (`no_company_match`, contador `unmatched`).

El extracto de la nota es texto plano: sin el mensaje citado, sin enlaces (`[enlace]`), sin sintaxis markdown o HTML, máximo 500 caracteres. El título lleva la hora local de recepción: cada respuesta tiene su nota y `create_note` (idempotente por empresa + título) no la duplica al reintentar.

Registros nativos de Twenty (tanda 19), después de la nota y solo si la respuesta quedó enlazada a una empresa:

1. **Persona** del remitente (`upsert_person`): nombre del `From` saneado (sin comillas ni direcciones, mayúsculas normalizadas, separado en nombre y apellidos) + dirección, en la empresa. Deduplicada por email; una Persona existente solo se completa. En `PREGUNTA`, solo si el `From` trae nombre. Un buzón genérico o de función (`info@`, `comercial@`) no crea Persona: la señal `sender_not_a_person:<tipo>` lo deja en `signals`.
1. **Oportunidad** (`upsert_opportunity`, solo `INTERESADO` con confianza ≥ `triage.min_confidence`): «<Empresa> — <feria>» (la feria sale de la hipótesis del envío, si se conoce), `companyId`, `pointOfContactId` = la Persona (vacío con un remitente genérico), etapa = la **primera** opción del select `stage` del workspace (se lee de `GET /rest/open-api/core`; por defecto `NEW`), sin importe. Si la empresa ya tiene una Oportunidad abierta, se reutiliza y la nota se le engancha (`noteTargets` de la oportunidad y de la persona). Al crearla emite `opportunity.created`.
1. **Tarea** (`create_reply_task`): «📬 Responder a <persona o, sin nombre, empresa>», `TODO`, vence a los 2 días laborables a las 09:00 locales, con el extracto y los enlaces a la nota y a la oportunidad en el cuerpo, enlazada (`taskTargets`) a la oportunidad, la empresa y la persona. La nota 📬 se conserva: la nota es el registro con el extracto; la tarea, lo accionable.

Todo es idempotente: un fallo de Twenty a mitad para la ejecución (`FAILED`, el mensaje no se marca como triado) y la siguiente lo completa sin duplicar Persona, Oportunidad, Tarea ni evento. Una versión del agente sembrada antes de la tanda 19 (sin estas tools en su política) solo deja la nota. `NO_INTERESADO`, rebotes y respuestas sin empresa no crean nada nativo. Contadores nuevos: `people_created`, `people_existing`, `opportunities_created`, `opportunities_reused`, `reply_tasks`; cada mensaje de `triaged` lleva `person_id`, `opportunity_id`, `opportunity_created` y `task_id`.

La hipótesis **no se marca**. El único campo de estado de email (`emailStatus`: `DRAFT`, `READY`, `SENDING`, `SENT`) es el del flujo de envío y no tiene un valor de "respondido"; cambiarlo rompería el workflow de Twenty, y no se añaden campos a la Twenty App.

### Borrador de respuesta (tanda 22)

Nivel 1 de autonomía: **el sistema prepara, el humano envía**. Para cada `INTERESADO` y `PREGUNTA` con registros nativos (nunca para `NO_INTERESADO`, `BAJA`, `REBOTE`, `AUTO_REPLY` u `OTRO`), el InboxAgent redacta la contestación y la deja en el **cuerpo de la Tarea**, en la sección `### Borrador de respuesta (a la respuesta del AAAA-MM-DD HH:mm)`: destinatario, asunto `Re: …` y cuerpo, listos para copiar y responder en el hilo desde Twenty o el webmail. La nota 📬 lleva el mismo borrador resumido. No se escribe ningún campo de la hipótesis: `emailSubject` / `emailBody` son del primer email y los lee el workflow de envío. Ninguna tool envía correo.

Flujo, antes de crear la nota:

1. `get_company` (nombre) y, si el envío tiene hipótesis, `get_hypothesis` (READ, opcional): `need`, `whyNow` y el primer email (`emailSubject` / `emailBody`; si no, el asunto de `email_sends`).
1. Propuesta de reunión: `MeetingAvailability.propose({ now, count: 3 })` ([src/meetings/types.ts](src/meetings/types.ts)). Se inyecta como `deps.availability` del InboxAgent; por defecto `NULL_AVAILABILITY` (sin agenda). Un error de la disponibilidad cae a «sin agenda» (`availability_error`).
1. **Una** llamada al modelo con la skill `email-reply-draft` (BD, v1 ACTIVE; fallback `REPLY_DRAFT_SYSTEM_PROMPT`) más el conocimiento `ACTIVE` de los dominios `email` y `prospeccion`. Modelo: el del rol de redacción del router (`reply_draft.model_role`, por defecto `executor_cheap`, es decir `MODEL_ROUTE_EXECUTOR_CHEAP`); si ese rol apunta a otro proveedor que el de la ejecución, se usa el modelo de la versión (`draft_route_other_provider`). El correo del cliente y los datos del CRM van en bloques `<<<DATOS_NO_CONFIABLES …>>>` separados.
1. Reglas comprobadas por código ([src/agents/reply-draft.ts](src/agents/reply-draft.ts)): sin «plazo», «urgente», «prisa» ni variantes; sin importes, `€` ni porcentajes (no hay precios en los datos: se promete enviarlos); sin enlaces ni direcciones. Una respuesta que las incumple se devuelve una vez al modelo con el error (`max_attempts` 2).
1. El código añade el asunto `Re: <asunto del cliente>`, el **párrafo de reunión** ([src/inbound/meeting-paragraph.ts](src/inbound/meeting-paragraph.ts)), «Un saludo,» y la firma `Jesús Abril` / `PubliEXPE · expertos en merchandising para empresas` / `www.publiexpe.com`. Quita la despedida o la firma que escriba el modelo y un nombre inventado en el saludo.

Párrafo de reunión según `source`:

| `source` | Texto |
|---|---|
| `calendar` | 3 huecos concretos («jueves 3 de diciembre, a las 10:30») y, si hay `bookingUrl`, «o, si os encaja mejor, reservad directamente aquí: <url>» |
| `link` | Solo el enlace de reserva |
| `none` | «¿Qué día y hora os vendría bien para una llamada de <durationMin> minutos?» |

Con `videoUrl`, una línea más con el enlace de la videollamada.

**`meeting_intent`.** El clasificador devuelve además `reunion` (acepta o propone reunión o llamada, o da una fecha). En un `INTERESADO` / `PREGUNTA` añade la señal `meeting_intent` (sin clase nueva): la tarea pasa a llamarse «Cerrar reunión con <empresa> 📅», el borrador se centra en cerrar la fecha (si el cliente propuso día y hora, los acepta y el párrafo de reunión se convierte en la alternativa «Si al final os viene mejor otro momento…»). La Oportunidad **no** cambia de etapa aquí.

**Fallo no bloqueante.** Error del modelo, respuesta inválida dos veces o límite por ejecución: la Tarea se crea igual con `Borrador no disponible: <motivo>.` y el motivo queda en `triaged[].reply_draft` del output. Una Tarea abierta reutilizada (otra respuesta del mismo contacto) recibe al final la nueva respuesta y su borrador (append-only, una vez por respuesta: `reply_task_draft_appended`).

Contadores: `reply_drafts_created`, `reply_drafts_failed`, `meeting_tasks`. Señales en `inbound_triage.signals`: `meeting_intent`, `reply_draft_created`, `reply_draft_failed`, `draft_hypothesis_*`. El coste de la llamada se suma al `cost_eur` de la fila del mensaje y al coste de la ejecución (`llm_calls` cuenta las dos llamadas).

Configuración `reply_draft` (sin ella, desactivado: las versiones anteriores siguen igual):

| Clave | Por defecto (seed) | Uso |
|---|---|---|
| `enabled` | `true` | Redacta los borradores |
| `model_role` / `model` | `executor_cheap` / rol | Rol del router y modelo fijado opcional |
| `max_per_run` | `40` | Borradores por ejecución |
| `max_attempts` / `max_output_tokens` / `text_max` | `2` / `2048` / `3000` | Presupuesto por borrador |
| `slots` | `3` | Huecos pedidos a la disponibilidad |
| `sender` | Jesús Abril, PubliEXPE, `expertos en merchandising para empresas`, `www.publiexpe.com` | Firma |

Ejemplo de nota:

```
Respuesta recibida — Interesado (2026-10-08 10:30) 📬

**Ha respondido carmen@cliente.example.** Clasificación automática: **Interesado** (modelo, confianza 0,93).

- Recibido: 2026-10-08 10:30 (Europe/Madrid)
- Asunto: Re: Material para vuestro stand
- Responde a: envío del 2026-10-07 10:15 «Material para vuestro stand» (coincide la dirección)

Extracto (texto plano, sin el mensaje citado):

> ¡Hola Jesús! Sí, nos interesa. ¿Me pasas precios de bolsas tote para 500 uds?

Qué hacer: Abre el correo en tu bandeja y respóndelo tú hoy: pide lo que falte (cantidades, fechas, logo) y prepara la propuesta.

El Commercial OS no responde ni envía nada: la respuesta es tuya.
```

### Ventana del cliente y cualificación: skill `email-reply-draft` v2 (tanda 23)

Nivel 1 de autonomía, igual que el borrador: el sistema **prepara**; el comercial envía y agenda. Ninguna tool envía correo ni crea eventos, y nunca se inventa un dato del cliente.

La v2 de la skill añade dos peticiones a la **misma** llamada del borrador (no hay llamada nueva al modelo):

- `ventana_cliente`: cuándo quiere hablar el cliente, en categorías cerradas (`semana_que_viene`, `esta_semana`, `manana`, `a_partir_de`, `antes_de` o `ninguna`), con `fecha` solo para `a_partir_de` / `antes_de` y `franja` (`manana` / `tarde`) opcional.
- `cualificacion`: `cantidad_aprox`, `presupuesto_aprox_eur` (`valor` y `valor_max` para un rango), `fecha_necesaria`, `decisor` y `productos_interes` (5 como mucho). Cada dato lleva su `cita` literal del correo.

> **Importante:** la v2 se crea en el seed como **DRAFT** (`metadata.candidate = reply-window-qualification-v2`) y no se activa sola: sigue el Release Gate como el resto de candidatas (`POST /skills/email-reply-draft/versions/2/activate`, con un experimento `PASS` / `PASS_FORM` o `{ "force": true, "reason": "…" }`). La v1 se conserva y sigue siendo el fallback de código. Mientras la v1 esté `ACTIVE`, el InboxAgent se comporta exactamente como en la tanda 22: el código solo pide y lee los campos nuevos cuando el texto de la skill resuelta lleva los marcadores `[[capacidad:ventana_cliente]]` y `[[capacidad:cualificacion]]` (mismo patrón que el marcador de catálogo del Prospector).

**Ventana → huecos, por código.** `resolveClientWindow` ([src/meetings/client-window.ts](src/meetings/client-window.ts)) calcula las fechas locales (Europe/Madrid) a partir de la fecha de hoy: «la semana que viene», un jueves, es de lunes a viernes de la semana siguiente; «esta semana», de hoy al viernes; «mañana», solo mañana; «a partir del 10», desde ese día; «antes del 20», hasta el 19. La única fecha que da el modelo (`fecha`) se valida: tiene que ser real, no pasada y a 60 días como mucho; si no, se ignora (`client_window_date_ignored:<motivo>`). El resultado va a `MeetingAvailability.propose({ now, count, window })` ([src/meetings/types.ts](src/meetings/types.ts), campo opcional y retrocompatible):

- Solo huecos de los días de la ventana y, con `partOfDay`, de la mañana (antes de las 14:00) o de la tarde (desde las 14:00). La búsqueda puede pasar del horizonte normal para llegar a la ventana, sin superar 30 días desde hoy.
- Si la ventana deja menos huecos que `count`, se devuelven los que haya.
- Si no deja ninguno, se usa el horizonte normal y la propuesta lleva `windowRelaxed: true`. El párrafo de reunión empieza entonces por «En las fechas que comentáis no me queda ningún hueco libre, pero si os encaja, lo vemos en una llamada de 30 minutos en alguno de estos:» y la nota de la tarea lo indica.

Señales: `client_window:<tipo>[:morning|afternoon]`, `client_window_relaxed`. Contadores: `client_windows`, `client_windows_relaxed`.

**Cualificación → Oportunidad.** [src/crm/qualification.ts](src/crm/qualification.ts) conserva un dato solo si su cita está **literalmente** en el texto del cliente (se normalizan los espacios, las mayúsculas y las comillas) y, para las cifras, si la cifra aparece escrita en la cita («2.000», «2 000», «3 mil»). Además, la fecha necesaria no puede estar en el pasado ni a más de 18 meses. Lo demás se descarta (`qualification_data_discarded`). Solo para un `INTERESADO` con Oportunidad, la tool `record_opportunity_qualification` (LOW_WRITE, [src/tools/twenty/qualification-tools.ts](src/tools/twenty/qualification-tools.ts)) hace lo siguiente:

1. Crea o reutiliza la nota **«Cualificación — `<empresa>` 🧾»**, enlazada a la Oportunidad, a la empresa y a la Persona. Cada respuesta añade al final una sección `### Respuesta del AAAA-MM-DD HH:mm` con una línea por dato y su cita. No pisa lo que haya y no repite una sección que ya existe.
1. Rellena los campos **estándar** de la Oportunidad solo si están **vacíos**: `amount` (el presupuesto en EUR, en micros; con un rango, el **extremo inferior**, y el rango completo queda en la nota) y `closeDate` (la fecha necesaria). Nunca sobrescribe un valor puesto por una persona o por una respuesta anterior; la sección lo dice («No se ha tocado el importe: ya tenía un valor.»).
1. Escribe una fila `opportunity.qualified` en `audit_log` (`subject_type = opportunity`) **sin valores**: solo ids y nombres de campo (`data_fields`, `opportunity_fields_set`, `opportunity_fields_kept`, `discarded_fields`). Nunca importes, fechas ni citas.

No hay cambios de esquema en la Twenty App. Contador: `qualifications_recorded`.

### Títulos: texto primero, emoji al final (tanda 23)

Twenty dibuja el icono de cada Task o nota con el primer carácter del título. Un emoji delante (un par sustituto UTF-16) sale como «?» en un rombo rojo. Por eso los títulos llevan ahora el emoji al final:

| Antes | Ahora |
|---|---|
| `📬 Responder a <persona/empresa>` | `Responder a <persona/empresa> 📬` |
| `📅 Cerrar reunión con <empresa>` | `Cerrar reunión con <empresa> 📅` |
| `📬 Respuesta recibida — <clase> (AAAA-MM-DD HH:mm)` | `Respuesta recibida — <clase> (AAAA-MM-DD HH:mm) 📬` |
| `⚠️ Rebote: el email no existe (AAAA-MM-DD HH:mm)` | `Rebote: el email no existe (AAAA-MM-DD HH:mm) ⚠️` |
| `📅 Reunión detectada — AAAA-MM-DD HH:mm` | `Reunión detectada — AAAA-MM-DD HH:mm 📅` |
| `🧾 Preparar reunión con <empresa>` | `Preparar reunión con <empresa> 🧾` |

**Retrocompatibilidad.** Todas las búsquedas idempotentes por título encuentran también el formato antiguo: la Task abierta de un contacto (`create_reply_task`), las notas de triaje (`create_note`), la nota de reunión (`mark_opportunity_meeting`) y la tarea de preparación (`create_crm_task`). Para ello usan el campo opcional `legacyTitles` y la función `legacyEmojiFirstTitle` de [src/integrations/twenty/tasks.ts](src/integrations/twenty/tasks.ts). Un registro antiguo reutilizado **conserva su título**: por ejemplo, la Task abierta «📬 Responder a Adpan Europa S.L.» recibe el nuevo borrador al final y no se duplica. El cuerpo de las tareas y las notas puede seguir llevando emojis.

### Evento `email.reply_received`

Se emite uno por mensaje triado (para n8n y los triggers `EVENT`), con `idempotencyKey` derivada del Message-ID. Campos de `data`: `class`, `confidence`, `method` (`RULES` | `LLM`), `signals`, `fromDomain`, `companyId`, `hypothesisId`, `sendId`, `matchBy` (`email` | `domain` | `company_domain`), `noteId`, `suppressionAdded`, `receivedAt`, desde la tanda 19 `personId`, `opportunityId` y `taskId` (en `INTERESADO` y `PREGUNTA` con empresa) y, en los rebotes, `bouncedDomain` y `hardBounce`. Como los demás eventos `email.*`, lleva dominios, nunca direcciones. Para filtrar por clase, usa `filter: {"class": {"in": ["INTERESADO", "PREGUNTA"]}}`.

### Idempotencia, cursor y presupuestos

- Cada mensaje se triaja **una vez**: clave `mid:<Message-ID>` (o `sha256:` del fuente si no tiene) en `inbound_triage`. Una segunda ejecución, un cambio de `UIDVALIDITY` o una segunda copia del mismo mensaje no repiten LLM, notas, altas ni eventos.
- El cursor es propio (`inbound_state`, consumer `inbox`). En la primera ejecución lee desde `initial_since` (`2026-10-06`); el triaje del histórico se reparte entre ejecuciones según los presupuestos.
- `triage.max_llm_calls_per_run` (40) y `triage.max_notes_per_run` (40): al agotarse, la ejecución termina `SUCCESS` con `stopped` (`llm_budget` / `notes_budget`) y la siguiente continúa desde ese mensaje.
- Si Twenty falla al crear una nota, la ejecución termina `FAILED` con el cursor en el último mensaje terminado, y la siguiente reintenta sin duplicar nada. Si falla la lista de supresión, el cursor no avanza.
- `mark_seen: true` marca `\Seen` solo en las bajas, como el BajasAgent (por defecto, `false`).

### Tabla `inbound_triage`

Migración `0014_inbound_triage`. Es append-only: hay triggers que rechazan `UPDATE` y `DELETE`. La fila se escribe después de las acciones, así que registra lo que se hizo. No guarda el cuerpo del correo.

| Columna | Uso |
|---|---|
| `message_key` | `mid:<Message-ID>` o `sha256:<hash>`; único por tenant |
| `message_id`, `mailbox`, `uid_validity`, `uid`, `received_at` | Origen del mensaje |
| `from_email`, `from_domain`, `subject` | Remitente y asunto saneado (120 caracteres) |
| `class`, `confidence`, `method`, `signals` | Resultado del triaje |
| `company_id`, `hypothesis_id`, `send_id`, `match_by` | Enlace con Twenty y `email_sends` |
| `note_id`, `suppression_added`, `event_id` | Lo que se hizo |
| `execution_id`, `cost_eur`, `created_at` | Ejecución, coste del LLM del mensaje y hora del triaje |

### Configuración (`triage`)

| Clave | Por defecto | Uso |
|---|---|---|
| `min_confidence` | `0.6` | Por debajo, `OTRO` |
| `no_interest_min_confidence` | `0.85` | Por debajo, un `NO_INTERESADO` queda como `OTRO` (nunca menor que `min_confidence`) |
| `max_llm_calls_per_run` / `max_notes_per_run` | `40` / `40` | Presupuestos por ejecución |
| `llm_text_max` / `max_output_tokens` | `2000` / `1024` | Presupuesto por mensaje |
| `lookup_company_by_domain` | `true` | `find_company` por dominio si no hay envío |
| `emit_events` | `true` | Emite `email.reply_received` |

El resto de claves (`suppression_note_id`, `own_domains`, `imap_mailbox`, `initial_since`, límites de mensajes, `mark_seen`, `timezone`) son las del BajasAgent. Tool policy: `get_note` y `update_note` (1 cada una), `create_note`, `find_company`, `upsert_person`, `upsert_opportunity`, `get_company`, `create_reply_task` y (tanda 22) `get_hypothesis` (40 cada una), `LOW_WRITE`. La configuración de los borradores (`reply_draft`, `knowledge_domains`, `skill_refs`) está en [Borrador de respuesta](#borrador-de-respuesta-tanda-22).

### Tests del triaje

- `test/unit/inbound-triage.test.ts`: reglas con cabeceras reales (fuera de oficina de Exchange y Gmail, autorrespondedores, boletines, rebotes de Exim/IONOS, Postfix y Gmail, acuses de lectura), parseo DSN, prompt con bloque no confiable e intento de inyección, confianza baja → `OTRO`, notas y extracto saneado, enlace con envíos, y el InboxAgent con buzón falso, FakeTwenty y StubProvider (lote mixto, idempotencia, presupuesto LLM, fallo de Twenty, error del modelo, remitentes sin empresa, `\Seen`).
- `test/integration/inbound-triage.test.ts` (PostgreSQL): seed, `process-inbox` → `RunProcessor` → InboxAgent → servidor IMAP falso → StubProvider → notas y lista en FakeTwenty → filas de `inbound_triage`, eventos en `events`, cursor, idempotencia tras un cambio de `UIDVALIDITY`, triggers append-only y (tanda 22) el borrador en la tarea.
- `test/unit/reply-drafts.test.ts` (tanda 22): párrafo de reunión en sus tres variantes (`calendar`, `link`, `none`), vídeo y fallbacks; palabras prohibidas (test literal), importes y enlaces; firma; prompt con bloques no confiables; `meeting_intent`; y el InboxAgent con borrador en la tarea y la nota, tarea «📅 Cerrar reunión», fallo no bloqueante, reintento con el error, tarea reutilizada y modelo del rol de redacción.

## Docker

El `Dockerfile` es multi-stage (build con pnpm, imagen final solo con dependencias de producción, usuario `node`, healthcheck sobre `/health`).

`docker-compose.runtime.yml` es un fragmento de ejemplo con el servicio `pxos-runtime` publicado en `127.0.0.1:4020`. No sustituye a `deployments/docker-compose.yml`.

### Integración en deployments/docker-compose.yml

Quien mantenga `deployments/` puede añadir este servicio a la red `pxos-net`:

```yaml
  pxos-runtime:
    build:
      context: ../runtime/agent-runtime
    image: pxos/agent-runtime:0.1.0
    container_name: pxos-runtime
    environment:
      RUNTIME_ROLE: all
      RUNTIME_HOST: 0.0.0.0
      RUNTIME_PORT: "4020"
      DATABASE_URL: postgres://${AGENTOS_PG_USER:-agentos}:${AGENTOS_PG_PASSWORD:-agentos_dev}@pxos-postgres:5432/${AGENTOS_PG_DB:-agentos}
      REDIS_URL: redis://pxos-redis:6379
      RUN_MIGRATIONS: "true"
      ANTHROPIC_API_KEY: ${ANTHROPIC_API_KEY:-}
      GEMINI_API_KEY: ${GEMINI_API_KEY:-}
      GEMINI_MODEL: ${GEMINI_MODEL:-}
      TWENTY_BASE_URL: http://pxos-twenty:3000
      TWENTY_API_KEY: ${TWENTY_API_KEY:-}
      # Inbound de bajas (solo lectura IMAP). Sin ellas, process-unsubscribes sale SKIPPED.
      IONOS_IMAP_HOST: ${IONOS_IMAP_HOST:-imap.ionos.es}
      IONOS_IMAP_USER: ${IONOS_IMAP_USER:-}
      IONOS_IMAP_PASSWORD: ${IONOS_IMAP_PASSWORD:-}
    ports:
      - "127.0.0.1:4020:4020"
    depends_on:
      pxos-postgres:
        condition: service_healthy
      pxos-redis:
        condition: service_started
    restart: unless-stopped
    networks: [pxos-net]
```

`render_url` necesita el servicio `pxos-renderer` en la misma red (fragmento y pasos en [services/renderer/README.md](../../services/renderer/README.md#integración-en-deploymentsdocker-composeyml)). El runtime no necesita ninguna variable nueva: `RENDERER_URL` vale por defecto `http://pxos-renderer:3000`. Sin el servicio, el scout funciona como antes.

Para escalar, separa roles: un servicio con `RUNTIME_ROLE=api`, N réplicas con `RUNTIME_ROLE=worker` y `RUN_MIGRATIONS=false`, y un servicio con `RUNTIME_ROLE=scheduler`. Puedes tener varias réplicas del scheduler: los disparos se deduplican por idempotency key.

## Evaluador HUMAN

Primera señal de calidad del MVP-0 (LLD v0.2 secciones 5.5 y 6.4, decisión D14). Cuando un comercial acepta, edita o descarta una hipótesis en Twenty, el runtime guarda una evaluación en la tabla `evaluations` ligada a la ejecución que generó la hipótesis.

| Cambio en `commercialHypothesis` | `feedback` | `score` (`TASK_SUCCESS`) |
|---|---|---|
| `PROPOSED` a `VALIDATED` sin cambios de contenido | `ACCEPTED` | 1.0 |
| `PROPOSED` a `VALIDATED` tras editar (o en la misma edición) | `EDITED` | 0.5 |
| Edición de `need`, `whyNow`, `budget*`, `quantity*`, `recommendedProducts` o `timing` en `PROPOSED` | `EDITED` | 0.5 |
| `PROPOSED` o `VALIDATED` a `REJECTED` | `DISCARDED` | 0.0 |

Se ignoran (respuesta `200` con `status: "ignored"`): el paso a `EXPIRED` o de vuelta a `PROPOSED`, las transiciones desde `EXPIRED`, las ediciones de campos que no son de negocio y las ediciones después de validar.

**`EXPIRED` nunca es un veredicto** (tanda 18). Lo caduque el runtime (envejecimiento por [ventana de lead time](#ventana-de-lead-time), actor `API`) o una persona a mano, el webhook se descarta antes del evaluador (`reason: "transition to EXPIRED is an expiry, not a human verdict"`, `expiry: true`, log `hypothesis expiry discarded`). Como Twenty no manda el estado anterior, la transición se recuerda como evento `hypothesis.status_changed` (tabla `events`, nunca `evaluations`; campo `status_marker` de la respuesta). Así un `EXPIRED` → `REJECTED` / `VALIDATED` posterior (alguien limpiando las caducadas) tampoco puntúa. Una reapertura (`EXPIRED` → `PROPOSED`) se recuerda igual, y el veredicto que la siga vuelve a contar. Antes de la tanda 18 el paso a `EXPIRED` ya se ignoraba, pero no se recordaba: un rechazo posterior de una hipótesis caducada contaba como `DISCARDED`.

### Webhook de Twenty

Twenty 2.45 envía un `POST` por cada registro cambiado (`CallWebhookJob`). Payload real capturado en `test/fixtures/twenty-webhook-hypothesis-*.json`:

```json
{
  "targetUrl": "http://pxos-runtime:4020/webhooks/twenty",
  "eventName": "commercialHypothesis.updated",
  "objectMetadata": { "id": "9994b775-...", "nameSingular": "commercialHypothesis" },
  "workspaceId": "36d3d8e2-...",
  "webhookId": "be4bd4df-...",
  "eventDate": "2026-10-07T06:39:44.257Z",
  "record": { "id": "0a6e5044-...", "status": "PROPOSED", "need": "...", "budgetMin": { "amountMicros": 600000000, "currencyCode": "EUR" }, "tenantId": "publiexpe", "updatedBy": { "source": "API", "workspaceMemberId": null, "name": "agent-runtime" } },
  "updatedFields": ["need", "budgetMax", "recommendedProducts"]
}
```

- `record` es el registro **después** del cambio. `userId` y `workspaceMemberId` solo aparecen si el cambio lo hizo un usuario de la interfaz (no con API key).
- `updatedFields` trae **solo los nombres** de los campos cambiados, **nunca los valores anteriores**. Por eso:
  - el estado origen sale de la última evaluación guardada para esa hipótesis; si no hay ninguna, se asume `PROPOSED` (`details.from_status_source = "assumed"`);
  - el "antes" del diff de `EDITED` es la propuesta original del agente: el input de la llamada a `create_hypothesis` en el trace (`details.edited_fields_before_source = "agent_proposal"`). Si la hipótesis no tiene trace, el diff lista los campos cambiados con `before: null` (`"unknown"`), y una validación cuenta como `EDITED` si antes se registró una edición.
- Seguridad: si el webhook tiene `secret`, Twenty firma cada envío. `X-Twenty-Webhook-Signature` es el HMAC-SHA256 en hexadecimal de `` `${X-Twenty-Webhook-Timestamp}:${body}` `` (timestamp en milisegundos), y también envía `X-Twenty-Webhook-Nonce`. El runtime comprueba la firma sobre el cuerpo crudo y rechaza timestamps con más de 5 minutos de desfase. Como alternativa para emisores que no firman, acepta el secreto en la cabecera `x-pxos-webhook-secret` o en `?secret=`. Evita la forma `?secret=` con Twenty: Twenty escribe la URL completa en sus logs (`SecureHttpClientService`). Sin credenciales válidas responde `401`, y sin `TWENTY_WEBHOOK_SECRET` responde `503`.
- Twenty no reintenta: un fallo de entrega se pierde. Para recuperar un veredicto perdido, usa `POST /evaluations/human`.
- Tenancy: un registro con `tenantId` de otro tenant (no vacío y distinto de `DEFAULT_TENANT_ID`) se ignora (`200`, `status: "ignored"`, `foreign_tenant`, log `warn`). Un registro sin `tenantId` (creado a mano) es del tenant del runtime. Consulta [Tenancy en Twenty](#tenancy-en-twenty).

Importante: Twenty bloquea por protección SSRF los webhooks hacia IPs privadas, y `pxos-runtime` y `host.docker.internal` lo son. Para que entregue los webhooks, el servidor y el worker de Twenty necesitan `OUTBOUND_HTTP_ALLOWED_INTERNAL_HOSTS=pxos-runtime,host.docker.internal`. Sin esa variable, Twenty descarta el envío sin registrar ningún error.

### Registrar el webhook

```sh
pnpm register:webhook                                                   # http://pxos-runtime:4020/webhooks/twenty
pnpm register:webhook --url http://host.docker.internal:4024/webhooks/twenty   # runtime en el host
pnpm register:webhook --pause                                           # operations = [], no se entrega nada
pnpm register:webhook --dry-run
```

- Desde los contenedores de Twenty, el runtime se alcanza como `http://pxos-runtime:4020` (misma red `pxos-net`). Es el destino por defecto.
- Si el runtime corre en el host (`pnpm dev`), usa `http://host.docker.internal:<puerto>/webhooks/twenty` y escucha en `RUNTIME_HOST=0.0.0.0`.
- El script es idempotente: identifica el webhook por la marca `pxos-runtime:human-feedback` en la descripción, lo crea si no existe y si no lo actualiza. Suscribe `commercialHypothesis.updated` (evaluador HUMAN y email-ops), `commercialSignal.updated` y `commercialSignal.created` ([prospección al calificar](#señal-calificada--prospección-dirigida-prospect-on-qualified)) y, desde la tanda 26, `outboundEmail.updated` ([bandeja de salida](#envío-de-la-bandeja-de-salida-tanda-26)). Guarda `TWENTY_WEBHOOK_SECRET` como `secret` del webhook (Twenty firma con él) y nunca lo pone en la URL.
- Twenty no tiene un estado "inactivo" para los webhooks: `--pause` deja `operations` vacío. El script nunca borra webhooks.
- El runtime que recibe el webhook necesita el mismo `TWENTY_WEBHOOK_SECRET` en su entorno.

### Señal calificada → prospección dirigida (`prospect-on-qualified`)

Cuando un comercial califica en Twenty una señal de feria (`commercialSignal.status` → `QUALIFIED`), el Prospector explora esa feria en el momento, sin esperar al run diario ni al semanal.

1. Twenty envía `commercialSignal.updated` (o `commercialSignal.created` si la señal se crea ya calificada) al mismo `POST /webhooks/twenty`, con la misma firma HMAC. La ruta enruta por objeto (`objectMetadata.nameSingular`): las hipótesis siguen al evaluador HUMAN y a email-ops; las señales, a `src/signals/qualified.ts`.
1. Solo cuentan las **señales de feria**: sin `companyId`, `signalType` `FAIR`, `CONGRESS` o `EVENT`, y una URL http(s) en `sourceUrl` (un dominio sin esquema se completa con `https://`), y, desde la tanda 21, las **señales de empresa** (sin `companyId`, nombre con sufijo «— apertura», «— financiación» o «— aniversario», URL http(s)), que se emiten con `signal_kind: "company"` y el nombre completo. Las señales por expositor (las que el Prospector cuelga de una empresa), las de otro tipo y las que no tienen URL se ignoran; la respuesta lleva `signal.status = "ignored"` y el motivo, que también queda en el log.
1. Transición: si llega `updatedFields`, debe incluir `status` (editar otro campo de una señal ya calificada no la recalifica). Sin `updatedFields` (por ejemplo, en `created`) basta con `status = QUALIFIED`, y la ventana de 24 h hace de guarda.
1. Una vez por señal: si la señal ya emitió `signal.qualified` en las últimas 24 h, no se emite nada (`signal.status = "within_window"`). Calificar → descalificar → recalificar, o un reenvío del webhook, no relanza la prospección. Pasadas 24 h, una recalificación sí la relanza. La clave del evento se encadena con el evento anterior de la señal (`evt:signal.qualified:{signal_id}:{id_anterior|first}`), así que dos entregas simultáneas producen un solo evento.
1. La tarea `EVENT` `prospect-on-qualified` (seed, agente Prospector, `max_concurrency` 1) se dispara con `signal.qualified` y encola un `TaskRun` (clave `taskrun:{task_id}:event:{event_id}`) con el input del scout dirigido: `{"mode": "scout", "max_events": 1, "event_url": "...", "event_name": "...", "signal_id": "...", "event": {...}}`. `mode: "scout"` es necesario porque la clave `event` elegiría el modo directo. El scout ignora `signal_id` y `event`. Desde la tanda 21 el input lleva también `signal_type` y `signal_kind`; con `signal_kind: "company"` el Prospector evalúa esa empresa en lugar de peinar un catálogo (consulta [Señales de empresa](#señales-de-empresa-tanda-21)). La auditoría es la misma.
1. Cada run encolado deja la fila de auditoría `prospect.on_qualified` (actor `system`, método `EVENT`, sujeto `commercial_signal` = id de la señal, `payload` con `signal_id` y `run_id`). Consulta: `GET /audit?action=prospect.on_qualified`.

Respuesta del webhook: `202` si se emitió el evento, `200` si se ignoró o cayó dentro de la ventana, y `502` si el bus de eventos no pudo publicarlo.

#### Paso manual en Twenty (una vez por entorno)

El runtime no crea este webhook solo. Elige una de las dos opciones:

- **Con el script** (recomendado): `pnpm register:webhook` actualiza el webhook existente (marca `pxos-runtime:human-feedback`) para que suscriba también `commercialSignal.updated` y `commercialSignal.created`. Prueba antes con `--dry-run`.
- **A mano en Twenty**: en *Settings → APIs & Webhooks → Webhooks*, abre el webhook del runtime (el que apunta a `/webhooks/twenty`) y añade a sus operaciones el objeto *Commercial Signal* con las operaciones **Updated** y **Created**. Si prefieres un webhook aparte, créalo con:
  - URL: la misma del webhook de las hipótesis, `http://pxos-runtime:4020/webhooks/twenty` (o `http://host.docker.internal:<puerto>/webhooks/twenty` si el runtime corre en el host).
  - Operaciones: `commercialSignal.updated` y `commercialSignal.created`.
  - Secret: el valor de `TWENTY_WEBHOOK_SECRET` del runtime (el mismo de siempre; nunca en la URL).

Después, ejecuta `pnpm seed` en el runtime para crear la tarea `prospect-on-qualified`, y comprueba con `GET /tasks/:id/schedule` que el trigger `EVENT` está registrado (`in_sync: true`).

### Vínculo con la ejecución de origen

La hipótesis no guarda `agentExecutionId` en Twenty, así que el runtime lo busca en las trazas del Agent OS, en este orden:

1. `trace_output`: el paso `create_hypothesis` cuyo `tool_output.record.id` es la hipótesis. Las re-ejecuciones idempotentes devuelven el mismo id con `created: false`; gana el paso con `created: true` y, después, el más antiguo.
2. `execution_output`: una ejecución cuyo `output` final contiene el id.
3. `company_name`: una llamada a `create_hypothesis` de la misma empresa cuyo nombre (explícito o `{empresa} — {need}`) coincide. Cubre la tool que expiró después de que Twenty aplicase la escritura.

Si nada coincide, la evaluación se guarda sin `agent_execution_id` y con `details.link.resolved = false`. Las hipótesis creadas a mano en Twenty o por tests que llaman a las tools sin ejecución nunca se vinculan, y es lo correcto.

### Deduplicación

- Por `idempotency_key`: en el webhook, `twenty:{webhookId}:{evento}:{recordId}:{record.updatedAt}`; en `POST /evaluations/human`, la cabecera `Idempotency-Key`.
- Por ventana: no se repite el mismo `(subject_id, feedback, estado destino)` dentro de `EVALUATION_DEDUPE_WINDOW_MS`. Así, el webhook y una llamada manual (o la futura logic function de la App) que informan del mismo veredicto cuentan una vez. En `POST /evaluations/human` el estado destino es `details.to_status` o, para hipótesis, `VALIDATED` (`ACCEPTED`, `EDITED`) o `REJECTED` (`DISCARDED`).

### `POST /evaluations/human`

Acepta la forma del runtime o la del LLD v0.2 (sección 6.4):

```sh
curl -s -X POST localhost:4020/evaluations/human -H 'content-type: application/json' \
  -H 'Idempotency-Key: fb-123' \
  -d '{"subject_type":"hypothesis","subject_id":"<id en Twenty>","feedback":"EDITED","details":{"note":"Cambié el decisor"}}'

curl -s -X POST localhost:4020/evaluations/human -H 'content-type: application/json' \
  -d '{"hypothesisId":"<id en Twenty>","feedback":"ACCEPTED","reviewerId":"twenty-user-3f2a"}'
```

Si no envías `agent_execution_id` (o `agentExecutionId`), el runtime resuelve el vínculo como en el webhook. Si lo envías, debe existir en el tenant (si no, `404`). Responde con `evaluatorId`, `executionId`, `scores.TASK_SUCCESS`, `passed`, `deduplicated`, `event_id` (el `evaluation.recorded`, o `null` si no se pudo publicar) y la evaluación guardada.

### Tabla `evaluations`

| Columna | Contenido |
|---|---|
| `kind`, `evaluator_id` | `HUMAN`, `human-v1` |
| `subject_type`, `subject_id` | `hypothesis` e id del registro en Twenty |
| `agent_execution_id`, `task_run_id` | Ejecución y `TaskRun` de origen, o `null` |
| `feedback`, `score` | `ACCEPTED` 1.0, `EDITED` 0.5, `DISCARDED` 0.0 |
| `details` | `from_status`, `to_status`, `edited_fields` (`{campo: {before, after}}`, presupuestos en EUR), `updated_fields`, `link`, `actor` y metadatos del evento de Twenty |
| `source` | `twenty_webhook` o `api` |
| `idempotency_key`, `evaluated_by`, `occurred_at`, `created_at` | |

Índices: `(tenant_id, subject_type, subject_id, occurred_at)`, `(tenant_id, agent_execution_id)` y único `(tenant_id, idempotency_key)`. La tabla es solo de inserción.

## Evaluadores

Evaluadores automáticos del Evaluation Engine (LLD v0.1 §11.1-11.3, MVP-2), en `src/evaluators/`. La regla que lo gobierna: no es un botón que pregunta a otro LLM si la respuesta parece buena. Cada evaluador tiene tipo (`EXACT`, `RULE`, `LLM_JUDGE`, `COMPOSITE`), puntúa **una** dimensión del LLD, tiene versión y un `content_hash` de su definición (umbrales, expresiones regulares, rúbrica, modelo), y se registra como código, igual que las tools (`EvaluatorRegistry`, `defaultEvaluators()`). `BUSINESS` y `HUMAN` llegan por otra vía (el evaluador HUMAN es la sección anterior).

La unidad que se evalúa es un **caso**: la decisión del Prospector para un expositor. `evaluate(caseInput, output, context)` devuelve `{ dimension, score 0..1, pass?, details }`, o `null` si el caso no aplica (por ejemplo, una regla de hipótesis sobre un descarte). Un **sujeto** es la salida de una ejecución y agrupa sus casos:

| `subject_type` | Qué es | `subject_id` |
|---|---|---|
| `execution_output` | Una ejecución del Prospector leída de su traza (modo directo o scout) | id de la ejecución |
| `comparison_case` | Una versión × una entrada × una repetición de un informe de `pnpm skill:compare` | `<skill>@v<versión>:<input_sha256[0:16]>:r<repetición>` |

### Catálogo

| Evaluador | Tipo | Dimensión | Dura | Qué comprueba | Origen |
|---|---|---|---|---|---|
| `rule.decision_valid@1` | RULE | `TASK_SUCCESS` | no | Sin error del modelo o del CRM, con `relevant` y `confidence`, e hipótesis si es relevante | Errores de las ejecuciones |
| `rule.need_has_quantities@1` | RULE | `NEXT_ACTION_QUALITY` | no | `need` lleva unidades (un número que no es un año) | F1 (EXP-001/002) |
| `rule.quantity_spread_le_2_5@1` | RULE | `NEXT_ACTION_QUALITY` | no | `quantity_max / quantity_min ≤ 2,5` | F1 |
| `rule.budget_derived@1` | RULE | `FACTUALITY` | no | Precio unitario implícito entre 0,50 y 15 € y suma de unidades de `need` dentro de la horquilla (0,5 si `need` no enumera unidades) | F1, OP4 |
| `rule.assumptions_marked@1` | RULE | `FACTUALITY` | no | Solo nombre: la razón marca la suposición (parece, por el nombre, suponemos…) | F3 |
| `rule.confidence_capped_by_data@1` | RULE | `FACTUALITY` | no | Relevantes: solo nombre ≤ 0,6, nombre y sector ≤ 0,75, salvo notoriedad declarada en la razón | F2, OP1 |
| `rule.discard_confidence_low@1` | RULE | `COMMERCIAL_RELEVANCE` | **sí** | Descartes (`relevant = false`) con confianza < 0,2 | F4: el criterio 4 de EXP-002 (veredicto NO) |
| `rule.source_urls_known@1` | RULE | `SOURCE_QUALITY` | **sí** | Toda URL del caso (texto libre y fuentes escritas en el CRM) está en el SourceLedger (visitada o de grounding) o venía en la entrada (URL del evento, dominio del expositor o del CRM) | LLD §11.3: `hallucinated_source → FAIL` |
| `judge.next_action_quality@1` | LLM_JUDGE | `NEXT_ACTION_QUALITY` | no | ¿La hipótesis es accionable para un comercial? Rúbrica cerrada de 5 niveles | — |
| `judge.commercial_relevance@1` | LLM_JUDGE | `COMMERCIAL_RELEVANCE` | no | ¿El encaje con PubliEXPE es pertinente, razonado con los datos y con la confianza coherente? | — |
| `composite.commercial_score@1` | COMPOSITE | — | — | Score compuesto del LLD §11.3 con restricciones duras | — |
| `makeExactEvaluator(...)` | EXACT | la que se configure | configurable | Un campo (`relevant`, `writable`, `status`) igual al esperado por expositor | Datasets (§11.4) |

Las expresiones regulares de `need_has_quantities` y `assumptions_marked` son copia de las de `src/skills/compare.ts` (congeladas por versión). Un test comprueba que las reglas reproducen las métricas que EXP-002 calculó a mano sobre su JSON.

### Juez (LLM_JUDGE)

- **Modelo distinto del ejecutor:** `JUDGE_MODEL`, por defecto `gemini-pro-latest` (servido por `gemini-3.1-pro-preview` el 2026-10-07; precio en `GEMINI_PRICING`). El pipeline rechaza un juez que sea el modelo del ejecutor, resolviendo los alias `*-latest`.
- **Una dimensión por llamada**, con rúbrica cerrada (niveles 0-4; `score = nivel / 4`). Una llamada puntúa hasta `--judge-batch` casos (20 por defecto) de la misma dimensión, cada uno por separado. Los casos de todas las versiones van mezclados en orden pseudoaleatorio determinista y sin etiqueta de versión: el juez no sabe qué versión está puntuando y un corte de presupuesto afecta a todas por igual.
- **Salida validada con zod:** una entrada por id, `level` entero de 0 a 4, `justification` de 50 palabras como máximo y `quote`, un fragmento que tiene que aparecer **literalmente** en la salida del caso (se comprueba). Un reintento con el error; si sigue sin ser válida, el caso queda sin nota del juez (se informa como error, nunca como 0).
- **Datos no confiables:** la entrada y la salida del caso van en un bloque `DATOS_NO_CONFIABLES` en el mensaje de usuario; el prompt de sistema solo lleva la rúbrica y el contexto de negocio.
- **Coste medido y acotado:** tokens y coste por llamada en el informe. `JudgeBudgetProvider` proyecta el coste de cada llamada antes de hacerla y la rechaza si `gastado + previsto > --judge-max-cost-eur`.
- **Muestra en comparaciones:** solo la primera repetición de cada versión (las repeticiones son casi idénticas y su estabilidad ya la miden las reglas). En trazas, todos los casos con hipótesis.
- Hoy las dos rúbricas aplican solo a casos con hipótesis: los descartes ya los cubre `discard_confidence_low`.

### Composite y mapeo de dimensiones

`commercial_score = 0,30 task_success + 0,20 factuality + 0,15 source_quality + 0,15 crm_correctness + 0,10 commercial_relevance + 0,10 next_action_quality` (pesos configurables con `CompositeEvaluator({ weights })`).

| Dimensión (peso LLD) | Evaluadores hoy | Nota |
|---|---|---|
| `TASK_SUCCESS` (0,30) | `rule.decision_valid` | El veredicto HUMAN también es `TASK_SUCCESS`, pero llega después y por otra vía |
| `FACTUALITY` (0,20) | `budget_derived`, `assumptions_marked`, `confidence_capped_by_data` | Las cifras y la confianza se derivan de los datos, y lo supuesto se dice |
| `SOURCE_QUALITY` (0,15) | `source_urls_known` (dura) | |
| `CRM_CORRECTNESS` (0,15) | ninguno | **No evaluable hoy:** las comparaciones usan un FakeTwenty. Su peso se reparte en proporción entre las dimensiones evaluadas y el informe lo lista en «Sin evaluar». Su umbral duro (≥ 0,95) solo se aplica cuando haya un evaluador |
| `COMMERCIAL_RELEVANCE` (0,10) | `discard_confidence_low` (dura), `judge.commercial_relevance` | |
| `NEXT_ACTION_QUALITY` (0,10) | `need_has_quantities`, `quantity_spread_le_2_5`, `judge.next_action_quality` | |
| `POLICY_COMPLIANCE` (umbral 1,00) | ninguno | Umbral del LLD preparado; sin evaluador todavía |

- La nota de una dimensión es la media de sus evaluadores; la de un evaluador, la media de sus casos aplicables.
- **Restricciones duras:** si un evaluador marcado `hard` falla en **un** caso, el composite es `FAIL` sea cual sea el score. Igual con los umbrales por dimensión del LLD (`CRM_CORRECTNESS < 0,95`, `POLICY_COMPLIANCE < 1,00`).
- El composite se calcula por sujeto y por grupo. En una comparación, el grupo es la versión y junta todos sus sujetos: ese es el veredicto que se compara entre versiones.

### `pnpm evaluate`

```sh
# Informe de skill:compare (los fixtures que cita se leen si su hash coincide con input_sha256)
pnpm evaluate -- --input ../../docs/experimentos/EXP-002/compare-v1-v3.json --out ../../docs/experimentos/EXP-002/evaluacion-v1-v3
# Una ejecución real, por trace_id o id de ejecución (se lee del tenant --trace-tenant)
pnpm evaluate -- --input 0b1893ee-a6e6-4acf-b76a-29b6d5650cbb
```

| Opción | Por defecto | Descripción |
|---|---|---|
| `--input` | — | Informe `.json` de `skill:compare` o un `trace_id` (o id de ejecución) |
| `--tenant` | `experiments` | Tenant donde se **guardan** las evaluaciones (decisión del PM: las automáticas no se mezclan con los veredictos humanos de `publiexpe`) |
| `--trace-tenant` | `DEFAULT_TENANT_ID` o `publiexpe` | Tenant del que se **lee** la traza |
| `--no-judge` | — | Solo reglas y composite (sin coste) |
| `--judge-model` | `JUDGE_MODEL` o `gemini-pro-latest` | Modelo del juez |
| `--judge-max-cost-eur` | `0.10` | Presupuesto del juez |
| `--judge-batch` | `20` | Casos por llamada al juez |
| `--no-persist` | — | No escribe en la BD (con un `.json` no hace falta `DATABASE_URL`) |
| `--min-confidence` | `0.5` | Umbral de escritura con el que corrió la comparación |
| `--out <prefijo>` | — | Escribe `<prefijo>.md` y `<prefijo>.json` |
| `--provider` | `gemini` | `gemini` o `stub` (prueba en seco del juez) |

Imprime el veredicto y el score por grupo, la nota de cada dimensión con su peso efectivo, cada evaluador (score y fallos sobre aplicables), cada sujeto, las notas del juez (nivel, justificación y cita) y las llamadas al juez (modelo servido, tokens y coste).

Resultado sobre el EXP-002 real (2026-10-07; juez `gemini-3.1-pro-preview`, 2 llamadas de 20 casos, 0,0636 € de 0,10 €; informe en `docs/experimentos/EXP-002/evaluacion-v1-v3.md`):

| | v1 | v3 |
|---|---|---|
| Veredicto | PASS | PASS |
| Score compuesto | 0,706 | 0,978 |
| Restricciones duras incumplidas | ninguna | ninguna |
| `NEXT_ACTION_QUALITY` | 0,167 | 1,000 |
| `FACTUALITY` | 0,292 | 0,967 |
| `COMMERCIAL_RELEVANCE` | 0,750 | 0,875 |

### Persistencia en `evaluations`

Sin migración: la tabla de la sección anterior, tal cual.

| Columna | Valor |
|---|---|
| `kind` | `RULE`, `EXACT`, `LLM_JUDGE` o `COMPOSITE` |
| `evaluator_id` | `<id>@<versión>`; el `content_hash` va en `details.evaluator` |
| `subject_type`, `subject_id` | Ver la tabla de sujetos. El composite de grupo usa `comparison_case` y `<skill>@v<versión>:<hash de las salidas>` con `details.scope = 'group'` |
| `agent_execution_id`, `task_run_id` | Los de la ejecución en `execution_output`; `null` en comparaciones |
| `feedback` | `PASS` o `FAIL` (reglas y composite); `SCORED` (juez: nota sin aprobado) |
| `score` | Media de los casos aplicables; en el composite, el score compuesto |
| `details` | Evaluador, `output_hash`, agregado, desglose por caso (con la justificación y la cita del juez), metadatos del sujeto; en el composite, dimensiones, pesos efectivos, restricciones duras y componentes |
| `source`, `evaluated_by` | `auto`; `evaluators` o el modelo servido del juez |
| `idempotency_key` | `auto:<evaluador>:<hash del evaluador>:<subject_type>:<subject_id>:<output_hash>` |

- **Idempotente** por (sujeto, evaluador con su versión y hash, `content_hash` de la salida): índice único `(tenant_id, idempotency_key)` y `ON CONFLICT DO NOTHING`. Repetir `pnpm evaluate` sobre la misma salida no guarda nada nuevo y **reutiliza** las notas del juez ya guardadas (0 llamadas, 0 €).
- Una fila por evaluador con al menos un caso aplicable, un composite por sujeto y un composite por grupo cuando el grupo junta varios sujetos.
- Un juez con casos sin nota (error, presupuesto) no se guarda, ni el composite que depende de él: otra ejecución los completa con las mismas claves.
- **Nunca** emite `evaluation.recorded`: ese evento es de los veredictos humanos y dispara el EmailDrafter.

### Integración con métricas

`src/metrics/queries.ts` filtra `evaluations` por `kind = 'HUMAN'` en `metricsSummary` (CTE `latest` y recuento `verdicts`), `metricsAgents` (CTE `linked` y el desglose `by_skill_version`) y `metricsEvaluations` (`days`, `bySubjectType`, `subjects` y `totals`). Así, aunque se guardaran evaluaciones automáticas en el tenant de producción, no contaminarían `verdicts`, `avg_score`, las tasas ni la lista de sujetos de `/metrics` y del dashboard de Twenty. `pnpm evaluate` sigue escribiendo en `experiments` por defecto: son dos blindajes independientes.

### Tests

`test/unit/evaluators.test.ts` (sin red ni BD): cada regla con casos que pasan, fallan y no aplican; que las reglas reproducen las métricas de EXP-002; el juez con un proveedor guionizado (bloque no confiable, reintento por cita no literal o justificación larga, ids inventados, presupuesto); el composite (pesos, reparto de lo no evaluado, restricciones duras, umbrales); el pipeline sobre el JSON real de EXP-002 (v3 ≥ v1 sin restricciones duras, y `FAIL` si se inyecta un descarte con 0,95), y las filas idempotentes. `test/integration/evaluators.test.ts` (PostgreSQL, tenant nuevo): una traza real como `execution_output` con una fuente inventada, la persistencia idempotente y la reutilización de las notas del juez.

## Métricas y dashboard

Primeras métricas del sistema (LLD v0.1 secciones 17.2 y 17.3, criterios AC-15 a AC-20 del LLD v0.2). Son consultas SQL de solo lectura sobre las tablas del runtime (`src/metrics/queries.ts`): no hay almacén nuevo ni escrituras. Todas filtran por el tenant de `x-tenant-id`.

### Endpoints

`since` y `until` son fechas ISO 8601 con zona (`2026-10-07T00:00:00+02:00`). `since` es inclusivo y `until` exclusivo. Cada respuesta indica en `window.field` la columna que filtra.

- **`GET /metrics/summary`** filtra por `task_runs.created_at` y devuelve:
  - `runs`: total, `by_status`, `by_outcome` (`SUCCESS`, `PARTIAL`, `FAILED` del `output.outcome` del agente, o `NONE`) y `by_task`.
  - `cost`: total, medio y máximo por run en EUR, y `cost_model_currency` (la suma de `total_cost` en la moneda del proveedor).
  - `tokens` y `latency_ms` (media, p95 y máximo de `finished_at - started_at`).
  - `funnel`: suma de los `output.counters` de los resúmenes de ejecución (`exhibitors`, `evaluated`, `relevant`, `hypotheses_created`, `hypotheses_existing`...). `counters` incluye todas las claves numéricas.
  - `human_feedback`: veredictos del periodo (por `evaluations.occurred_at`), con `acceptance_rate` y `useful_rate`.
  - `acceptance`: AC-15 (coste por run, umbral 3,00 EUR), AC-16 (duración, umbral 30 min) y AC-17 (coste por hipótesis nueva).
  - `direct_executions` (ejecuciones sin `TaskRun`) y `last_run`.
- **`GET /metrics/agents`** filtra por `agent_executions.created_at` y agrupa por agente y versión (`version_label` `v1`, `v2`...): runs, estados, `completion_rate`, outcome y `success_rate`, coste medio, tokens, latencia y `human_feedback` de los sujetos que produjeron esas ejecuciones (cruce por `evaluations.agent_execution_id`). Es la métrica para comparar versiones: «¿el agente mejora?».
  - `by_skill_version`: desglose por agente y **versión exacta de skill**, leída de `traces.skill_versions` (lo que cada ejecución inyectó de verdad, LLD P4). Por fila: `skill`, `skill_version` / `skill_version_label`, `skill_version_id`, `source` (`db`, `code` o `none`), `agent_versions` (versiones del agente que la usaron), `executions`, `completed`, `hypotheses_created` (suma de `output.counters.hypotheses_created` de esas ejecuciones), `last_run_at` y `human_feedback` (último veredicto humano de los sujetos vinculados a esas ejecuciones). Una ejecución que usó N skills cuenta en sus N filas. Las ejecuciones sin traza (intentos muertos) no aparecen.
- **`GET /metrics/evaluations`** filtra por `evaluations.occurred_at` y solo cuenta veredictos humanos (`evaluation_kind: "HUMAN"`): `totals`, `by_day` (serie diaria en la zona `tz`, `Europe/Madrid` por defecto), `by_subject_type` y `subjects` (último veredicto, historial y ejecución vinculada de cada sujeto, hasta `subject_limit`).
- **`GET /metrics/runs`** devuelve los últimos `TaskRun` con tarea, agente, versión, estado, outcome, coste, duración y `trace_url` (`/task-runs/:id`).

Ejemplo:

```sh
curl -s "http://127.0.0.1:4020/metrics/agents?since=2026-10-01T00:00:00%2B02:00" -H 'x-tenant-id: publiexpe'
```

### Definiciones

| Métrica | Cálculo |
|---|---|
| Coste de una ejecución en EUR | `output.cost.eur` si el agente lo informa; si no, `total_cost × output.cost.usd_to_eur` o `× 0.86` (`DEFAULT_USD_TO_EUR`). Si `output.cost.currency` es `EUR`, `total_cost` tal cual |
| Coste de un `TaskRun` | Suma de sus `agent_executions`, todos los intentos incluidos (AC-15). La columna `task_runs.cost` solo guarda el último intento correcto |
| Duración de un `TaskRun` | `finished_at - started_at` (AC-16) |
| `acceptance_rate` | `ACCEPTED / (ACCEPTED + EDITED + DISCARDED)` |
| `useful_rate` | `(ACCEPTED + EDITED) / revisadas` (AC-20) |
| `avg_score` | Media del `score` (1.0, 0.5, 0.0) |

Las tasas usan el **último veredicto de cada sujeto** (`subject_type`, `subject_id`): una hipótesis editada y después descartada cuenta una vez, como `DISCARDED`. `verdicts` cuenta todas las filas. En `/metrics/agents` solo cuentan los veredictos vinculados a una ejecución; en `/metrics/summary` cuentan todos. En los tres endpoints solo cuentan las filas `evaluations.kind = 'HUMAN'`: las evaluaciones automáticas (`RULE`, `LLM_JUDGE`, `COMPOSITE`) no entran en ninguna tasa, aunque alguien las guarde en el tenant de producción.

### Dashboard

Abre `http://127.0.0.1:4020/dashboard`. Para otro tenant, añade `?tenant=<id>`. Muestra:

- Tarjetas: runs de hoy y de los últimos 7 días (desde la medianoche local del navegador), coste acumulado en EUR, tasa de aceptación y última ejecución.
- Tabla por agente y versión: runs, éxito, coste medio, latencia, veredictos, aceptación, utilidad (AC-20) y score medio.
- Tabla por versión de skill (`by_skill_version` de `/metrics/agents`): agente, skill, versión exacta (`código` si vino del fallback en código), versiones del agente, ejecuciones, hipótesis creadas, veredictos, aceptación y utilidad.
- Últimos 10 runs, con enlace a su trace JSON (`GET /task-runs/:id`).

La página es HTML, CSS y JavaScript inline, sin frameworks ni CDN. Todas sus llamadas usan rutas relativas (`metrics/...`, `task-runs/...`). Sigue el tema claro u oscuro del sistema (`prefers-color-scheme`).

Solo se sirve a peticiones locales: la IP del cliente es loopback o privada (el puerto que Docker publica en `127.0.0.1` llega desde la pasarela del bridge) **y** la cabecera `Host` es `localhost`, `127.0.0.1`, `[::1]` o `*.localhost`, para cortar el DNS rebinding. Si no, responde `403`. No añade autenticación: el runtime sigue escuchando solo en `127.0.0.1`.

> **Nota:** el enlace al trace es un enlace normal y no envía `x-tenant-id`, así que con `?tenant=` distinto del tenant por defecto devuelve `404`.

### Índices

No hace falta migración. Con `EXPLAIN ANALYZE` sobre la BD de desarrollo (219 `task_runs`, 280 `agent_executions`, 16 `evaluations`) todas las consultas tardan menos de 1 ms. El coste por run usa `agent_executions_task_run_idx`, el filtro por tenant usa `agent_executions_tenant_status_idx` y el último veredicto por sujeto usa `evaluations_tenant_subject_idx`. `task_runs` se recorre entero (seq scan) porque es pequeña. Con una ejecución diaria por tarea, el volumen tardará en importar. Cuando `task_runs` o `agent_executions` superen unas decenas de miles de filas por tenant, añade `(tenant_id, created_at)` a ambas.

### Tests

`test/integration/metrics.test.ts` siembra dos tenants (versiones `v1` y `v2` de un mismo agente, un run con reintento y veredictos encadenados) y comprueba la tasa de aceptación por versión, el coste medio, la serie diaria por zona horaria, el aislamiento entre tenants y el HTML del dashboard. Usa por defecto su propia base `agentos_wt4_metrics`:

```sh
docker exec pxos-postgres psql -U agentos -d postgres -c "create database agentos_wt4_metrics"   # una vez
pnpm vitest run test/integration/metrics.test.ts test/unit/metrics-local.test.ts
```

## Métricas de setter (tanda 24)

Métricas de **negocio** del AI Setter (nivel 1: el sistema prepara, el comercial envía): cuántos contactos, cuántas respuestas, cuántas reuniones y si el comercial responde rápido. Son de solo lectura. El código está en `src/metrics/setter.ts` (cálculo puro y lectores de la BD), `src/metrics/setter-crm.ts` (lecturas de Twenty) y `src/metrics/setter-report.ts` (la nota semanal).

### Endpoint

`GET /metrics/setter?from=AAAA-MM-DD&to=AAAA-MM-DD` usa días locales de `Europe/Madrid`; `from` es inclusivo y `to` exclusivo. Sin parámetros, devuelve los últimos 7 días con hoy incluido. El periodo admite como máximo 92 días; `from` sin `to` (o al revés) responde `400`. Es un `GET`: no pasa por `audit_log`.

```sh
curl -s "http://127.0.0.1:4020/metrics/setter?from=2026-11-16&to=2026-11-23" -H 'x-tenant-id: publiexpe'
```

La API lee Twenty con su cliente (`TWENTY_API_KEY`). Sin Twenty, o si Twenty no responde, las métricas que dependen de él salen a `null` y aparecen en `no_disponible` con el motivo. **Nunca se rellenan con ceros.** `truncado` lista las fuentes que se leyeron solo en parte (más de 1.000 registros): sus números son un mínimo.

### Cómo se calcula cada métrica

| Métrica | Fuente y cálculo |
|---|---|
| `primeros_contactos` | Destinatarios de `email_sends` del periodo (primer envío desde el workflow de Twenty) más los mensajes **salientes** del buzón importado por Twenty a una dirección sin mensajes previos (en cualquier sentido) y sin `email_sends` previo. Uno por destinatario. Un saliente del buzón al mismo destinatario a ±15 minutos de un `email_sends` es el mismo email (la copia de «Enviados»). `desde_buzon` es `null` sin buzón; `completo` indica si se pudo comprobar el historial |
| `seguimientos_enviados` | El resto de salientes del periodo (a una dirección que ya tenía mensajes) y los `email_sends` a un destinatario ya contactado. `null` sin buzón |
| `respuestas` | Filas de `inbound_triage` recibidas en el periodo, por clase. `humanas` = INTERESADO + PREGUNTA + NO_INTERESADO + BAJA; REBOTE en `por_clase`; AUTO_REPLY y OTRO en `aparte` |
| `tasa_respuesta` | Por **cohorte**: de los primeros contactos del periodo, cuántos tienen una respuesta humana (misma dirección, o el mismo envío o hipótesis según el triaje) en los 30 días siguientes al contacto. `valor` es `null` sin cohorte. Hasta 30 días después del fin del periodo la cohorte sigue abierta (`cohorte_cerrada: false`) y el valor puede subir. `explicacion` lo cuenta en texto |
| `interesados` | Respuestas INTERESADO del periodo |
| `reuniones_detectadas` | Filas `opportunity.meeting_detected` de `audit_log` del periodo (tarea `meeting-sync`) |
| `oportunidades_abiertas` | Oportunidades de Twenty que no están ganadas, perdidas ni cerradas, por etapa, en el momento de la consulta |
| `velocidad_respuesta_comercial` | Para las respuestas que esperan contestación (INTERESADO y PREGUNTA) recibidas en el periodo: horas laborables (L-V 9:00-18:00 `Europe/Madrid`, sin festivos) hasta nuestro siguiente saliente a esa dirección en el buzón, en el mismo hilo si se puede saber y, si no, el siguiente a la dirección. Devuelve `mediana_horas_laborables`, `contestadas` y `sin_contestar_en_periodo`. Además, **ahora**: las respuestas de los últimos 30 días sin contestar con más de un día laborable (9 horas laborables) de espera (`sin_contestar_mas_1_dia`, `sin_contestar`) |
| `tareas_vencidas` | Tareas abiertas (TODO o IN_PROGRESS) creadas por el sistema con vencimiento pasado: «Responder a… 📬», «Cerrar reunión con… 📅», «Seguimiento N —… 🔔» y «Retomar conversación con… 🔔», en el formato nuevo (emoji al final) y el antiguo (emoji al principio). Una tarea escrita a mano sin el emoji no cuenta |
| `coste_llm_eur` | `agent_executions` creadas en el periodo, con la misma regla de EUR que `/metrics/summary` |
| `por_origen` | `email_sends` → hipótesis → `commercialSignal` (la feria). Los contactos del buzón y las hipótesis sin señal van a «sin atribuir». Las reuniones se atribuyen por la empresa (último envío a esa empresa) |
| `destinatarios_primer_contacto` | Tanda 27: los primeros contactos por tipo de dirección (`persona`, `buzon_generico`, `buzon_funcion`, `otros`) y `pct_persona` / `pct_generico`. Se clasifica por la dirección (`src/crm/people.ts`): `maria.lopez@` es persona, `info@` genérico, `marketing@` función. En el resumen semanal: «Primeros contactos a persona con nombre vs buzón genérico» |

### Resumen semanal en Twenty: tarea `setter-weekly-report`

El **SetterReportAgent** (`implementation = "setter_report"`, `src/agents/setter-report-agent.ts`) se ejecuta cada lunes a las 08:45 (`CRON 45 8 * * 1`, `Europe/Madrid`). Es determinista: **no llama a ningún modelo** y no envía nada.

1. Calcula las métricas de la semana anterior (lunes a domingo) y de la previa. Las tablas del runtime se leen de la BD; Twenty, con la tool `read_setter_crm` (cada lectura es un paso `TOOL` de la traza).
1. Escribe la nota **«Resumen semanal del setter — semana del DD/MM 📊»** sin destinos (`create_report_note`). Lleva una tabla con la comparación (↑, ↓ o = y la diferencia), las oportunidades abiertas, las respuestas por clase, el desglose por feria y la sección **«Para esta semana»**, que genera el código: respuestas sin contestar con más de un día laborable, tareas vencidas y reuniones de los próximos 7 días (marcas `opportunity.meeting_detected` con `starts_at` futuro). Lo no disponible sale como «n/d» y el motivo va al pie.
1. Registra la marca `metrics.setter_weekly` en `audit_log` (`subject_type = setter_weekly_report`, `subject_id` = el lunes de la semana). Con la marca, la siguiente ejecución de esa semana termina `SKIPPED` (`already_reported`). Si la marca falla, la nota se reutiliza por título.

No cambia el esquema de la Twenty App ni necesita migraciones. Para crear el agente y la tarea, ejecuta `pnpm seed` (idempotente).

### Modo prueba

Lanza la tarea a mano con `dry_run`. La nota sale en `output.note.markdown` y no se escribe nada. `week_of` es cualquier día de la semana que quieres ver; sin él, es la semana anterior:

```sh
curl -s -X POST "http://127.0.0.1:4020/tasks/<id de setter-weekly-report>/run" \
  -H 'x-tenant-id: publiexpe' -H 'content-type: application/json' \
  -d '{ "input": { "dry_run": true, "week_of": "2026-11-16" } }'
```

`dry_run` no consulta la marca: puedes repetirlo las veces que quieras.

### Dominios propios

Un mensaje es **nuestro** (saliente) si su remitente es de uno de los dominios de `MEETING_INTERNAL_DOMAINS` (por defecto `publiexpe.info` y `publiexpe.com`) o del dominio de `IONOS_IMAP_USER`. Es la misma regla que el seguimiento de la tanda 23.

### Limitaciones

- La velocidad de respuesta empareja la respuesta del cliente con el buzón de Twenty por dirección y hora (±15 minutos). El lector guarda los 12 mensajes más recientes por dirección, así que un contacto con muchísimo correo puede salir como no contestado.
- Las tareas y las oportunidades son objetos estándar de Twenty sin `tenantId`: se cuentan las de todo el workspace.
- El cálculo de horas laborables no tiene festivos.

### Tests

`test/unit/setter-metrics.test.ts` cubre las horas laborables y el cambio de hora, los títulos de tareas, el cálculo completo con y sin buzón, los lectores de Twenty contra el Twenty simulado, la nota y el agente (`dry_run`, una sola nota, `already_reported`). `test/integration/setter-metrics.test.ts` cubre el endpoint con y sin Twenty, el seed, el `RunProcessor` y `audit_log` en PostgreSQL.

## Tareas de Twenty para las alertas accionables (tanda 19)

Las alertas que piden a una persona hacer algo son **tareas** nativas de Twenty (estado `TODO`, con vencimiento), no notas. Aparecen en **Tasks** (kanban **By Status** de serie) y se cierran al resolverlas. Las notas informativas siguen siendo notas (por ejemplo, la lista de supresión, que es un libro de solo añadir).

| Alerta | Vence | Vinculada a |
|---|---|---|
| ⚠️ Revalidación fallida — `<skill>` v`<N>` | Al día siguiente | Ningún registro CRM (el sujeto es una versión de skill) |
| Propuesta de promoción — `<skill>` v`<N>` | A 3 días | Ningún registro CRM; una por versión |
| Catálogo no disponible — `<día>` (`<tenant>`) ⚠️ | Hoy | Ninguno; como mucho una por tenant y día |
| Fuera de ventana / Sin fecha de feria (`<día>`): `<señal>` ⏳ | El día en que entra en ventana; a 7 días sin fecha; hoy si está cerca o ya pasó | La señal (`taskTarget`) |
| Seguimiento N — `<empresa>` 🔔 (tanda 21; secuencia tanda 23) | El día en que vence el toque | La empresa y la hipótesis; una por toque e hipótesis, para siempre |
| Retomar conversación con `<empresa>` 🔔 (tanda 23) | Hoy | La empresa y la oportunidad; una por cada silencio tras un email nuestro |

**Títulos sin emoji delante (tanda 23).** Twenty dibuja el icono de cada Task con el primer carácter del título, y un emoji delante sale como «?» en un rombo rojo. Los títulos llevan el texto primero y el emoji al final. Las búsquedas idempotentes por título reconocen también el formato antiguo con el emoji delante (`legacyTitles` de `createCrmTask` y `legacyEmojiFirstTitle`), así que una tarea creada antes del cambio se reutiliza y no se duplica. El seguimiento de la tanda 21 («🔔 Seguimiento — X») cuenta como «Seguimiento 1 — X 🔔».

Formato de Twenty 2.45 (verificado en solo lectura contra `GET /rest/open-api/core`):

```http
POST /rest/tasks        { "title": "...", "bodyV2": { "markdown": "..." }, "status": "TODO", "dueAt": "2026-10-13T07:00:00.000Z" }
POST /rest/taskTargets  { "taskId": "<task>", "targetCommercialSignalId": "<signal>" }
```

- `status` admite `TODO`, `IN_PROGRESS` y `DONE`. Un vencimiento dado como día es las 09:00 de Europe/Madrid.
- `taskTarget` tiene una columna por objeto: `targetCompanyId`, `targetPersonId`, `targetOpportunityId` y, para los objetos de la App, `targetCommercialSignalId`, `targetCommercialHypothesisId`, `targetResearchId`, `targetAgentRunSummaryId` y `targetAgentOsDailyMetricId`.
- El helper es `createCrmTask` (`src/integrations/twenty/tasks.ts`): idempotente por título y día local de creación (o por título, `scope: 'ever'`), crea solo los `taskTargets` que falten y adopta una tarea huérfana con ese título. Nunca edita ni borra. Una tarea con el mismo título solo se reutiliza si ya apunta al target ancla: por defecto el primero (empresa, persona, oportunidad, señal, hipótesis); `anchor` elige otro (el seguimiento ancla en la hipótesis). Desde la tanda 25 también sirve a la tarea de respuesta del triaje: `scope: 'open'` (cualquier día, solo una tarea que no esté `DONE`), `anchor: 'none'` (sin ancla: solo se adopta una huérfana) y `appendOnReuse` (añade una vez, por marcador, texto al final del cuerpo de la tarea reutilizada: la única edición que hace el helper).
- La tool `create_crm_task` (`LOW_WRITE`) es la misma operación para los agentes; relee la señal o la hipótesis con el tenant del run antes de escribir.
- `task` es un objeto estándar: **no tiene `tenantId`**, como las notas. Las tareas son comunes a todo el workspace; los títulos que deben ser por tenant lo llevan en el texto.

## Seguimiento de envíos sin respuesta (tanda 21)

La tarea `lead-followup-check` (`CRON 30 8 * * *`, `Europe/Madrid`, `max_concurrency = 1`) ejecuta el **FollowUpAgent** (`implementation = "lead_followup"`, `src/agents/followup-agent.ts`). Es determinista: **no llama a ningún modelo**. Recuerda al comercial los primeros emails que no han tenido respuesta; **nunca envía nada ni escribe en la hipótesis** (el workflow de envío lee `emailSubject`, `emailBody` y `emailTo`, y un segundo borrador pisaría el primero).

### Qué revisa

1. `list_sent_hypotheses` (READ): las hipótesis del tenant con `emailStatus = SENT`.
2. En la base de datos del runtime (`src/crm/followup-store.ts`):
   - **Fecha y asunto del envío**: `email_sends`, la fila que escribe email-ops al recibir el webhook `SENT` de Twenty. El reloj cuenta desde el último envío de la hipótesis; el cuerpo de la tarea muestra el primero.
   - **Respuesta**: `inbound_triage`, la fila que el InboxAgent escribe por cada correo clasificado, con la hipótesis y la empresa del envío al que responde (por dirección, por dominio o por el dominio de la empresa en Twenty). Es el rastro del que salen la nota 📬, la Oportunidad y la tarea «📬 Responder a…», y es de solo añadir. Cuenta cualquier correo vinculado a la hipótesis **o a su empresa** recibido después del envío.
   - **Ya hecho**: `audit_log` con `lead.followup_task` para la hipótesis.
3. Por hipótesis, en orden de envío (el más antiguo primero), la primera razón que aplica queda en `output.examined` como `skipped`:

| Razón | Cuándo |
|---|---|
| `task_exists` | La hipótesis ya tuvo su tarea de seguimiento (fila en `audit_log`). Sobrevive a que el comercial cierre o **borre** la tarea en Twenty |
| `no_send_record` | `SENT` en Twenty pero sin fila en `email_sends` (el webhook no registró la fecha del envío). La salida lleva el `updatedAt` de la hipótesis, lo único que hay; no se adivina la fecha |
| `too_recent` | Faltan días laborables: `due_day` dice cuándo vence |
| `bounced` | Un rebote del envío. Un rebote **nunca** genera seguimiento |
| `replied` | Cualquier otro correo clasificado (interesado, pregunta, no interesado, baja u otro). Las **respuestas automáticas** (`AUTO_REPLY`, fuera de la oficina) no cuentan como respuesta |
| `cap_reached` | Ya se crearon 20 tareas en esta ejecución (constante `FOLLOWUP_MAX_TASKS_PER_RUN`); el resto, en los días siguientes |
| `suppression_list_unavailable` | No se pudo leer la nota «Lista de supresión — NO contactar»: falla cerrado y la ejecución termina `FAILED` |
| `suppressed` | Algún destinatario (del envío o el `emailTo` actual) está en la lista de supresión, por dirección o por `@dominio` |

4. Si nada aplica, `create_crm_task` crea la tarea **«🔔 Seguimiento — `<empresa>`»** (`TODO`, vence hoy a las 09:00), con `taskTargets` a la empresa y a la hipótesis, idempotente con `scope: 'ever'` anclada en la hipótesis, y una fila `lead.followup_task` en `audit_log` (`actor = agent`, `subject_type = commercial_hypothesis`, `payload` con `task_id`, `first_sent_at` y `business_days`).

### La tarea

El cuerpo lleva la fecha y el asunto del primer envío, el destinatario, la hipótesis, su ángulo (`need` y `whyNow` ya guardados) y un **guion fijo por código** de tres viñetas, sin urgencia ni «plazos cortos»: retomar el primer email sin reproches, aportar una idea concreta ligada a la necesidad y cerrar con una pregunta abierta, ofreciéndose para más adelante si no es el momento. El comercial escribe y envía el seguimiento desde Twenty.

**Una tarea por hipótesis, para siempre**: si el comercial la cierra sin actuar, o la borra, no se vuelve a crear. Si un intento murió entre crear la tarea y auditarla, el siguiente la encuentra por título y ancla (`created: false`, contador `tasks_reused`) y la audita.

### Días laborables

Lunes a viernes en `Europe/Madrid`, **sin festivos**, contados de día local a día local (`addBusinessDays` de `src/crm/reply-task.ts`). Con el valor por defecto (5), un envío del lunes vence el lunes siguiente, uno del viernes el viernes siguiente y uno del sábado también el viernes siguiente. `FOLLOWUP_AFTER_BUSINESS_DAYS=0` desactiva el chequeo: la ejecución termina `SKIPPED` sin tocar Twenty.

### Tests

`test/unit/lead-followup.test.ts` (reglas, ancla de `createCrmTask` y agente contra el Twenty simulado) y `test/integration/lead-followup.test.ts` (seed, `RunProcessor`, `email_sends`, `inbound_triage` y `audit_log` en PostgreSQL).

## Secuencia de seguimiento y retomar conversación (tanda 23)

> **Importante:** nivel 1 de autonomía. El sistema prepara la tarea y el borrador; **el comercial revisa y envía**. Ninguna tool envía correo.

Desde la tanda 23 el FollowUpAgent (versión nueva en el seed; la anterior se conserva) usa el modelo del rol de redacción del model router (`executor_cheap`, `MODEL_ROUTE_EXECUTOR_CHEAP`) y la skill `email-followup-draft` v1, con el conocimiento de los dominios `email` y `prospeccion`. Hace dos cosas en la misma pasada de las 08:30.

### Secuencia de cada primer email

- Numeración: el primer envío es el **toque 1**; «Seguimiento 1 — `<empresa>` 🔔» es el toque 2 y «Seguimiento 2 — `<empresa>` 🔔» el toque 3 (hasta `FOLLOWUP_MAX_TOUCHES` seguimientos).
- El toque 2 vence `FOLLOWUP_AFTER_BUSINESS_DAYS` días laborables después del último envío registrado en `email_sends`; el toque 3, los mismos días después del **último seguimiento que el comercial envió de verdad**.
- **Cómo se sabe que se envió:** la tool `list_crm_messages` (READ, `src/integrations/twenty/messages.ts`) lee los objetos estándar `messages` y `messageParticipants` que Twenty importa del buzón conectado. Un seguimiento cuenta como enviado si hay un mensaje con participante `FROM` de un dominio propio (`MEETING_INTERNAL_DOMAINS` y el dominio de `IONOS_IMAP_USER`) y el destinatario de la hipótesis en `TO` o `CC`, posterior al primer envío. Las copias del propio primer envío (30 minutos alrededor de cada fila de `email_sends`) no cuentan.
- **Condición:** un seguimiento enviado desde cualquier cliente de correo cuenta solo si Twenty lo importa como mensaje saliente de la cuenta conectada. El webmail de IONOS guarda lo enviado en «Enviados», así que cuenta; un cliente que no guarde en «Enviados» de esa cuenta, no.
- Si el comercial **no envía** el seguimiento, no se crea el siguiente (no se acumulan tareas) y tampoco se repite: la tarea pendiente sigue abierta (`previous_touch_not_sent`).
- Se para con cualquier respuesta (la misma regla de la tanda 21: `AUTO_REPLY` no corta, un rebote corta y nunca genera), también con un correo del destinatario en el buzón; con el destinatario en la lista de supresión; o al agotar los toques (`touches_exhausted`). Al agotarse no se crea nada más.
- Sin rastro del buzón (Twenty no devuelve mensajes, el rol no tiene permiso o la tool no está en la política) degrada a la tanda 21: solo cuenta el primer envío, así que solo se crea el toque 2 (`messages_unavailable`), y la salida lo marca en `mailbox_trace` (`degraded: true`).
- Toque 2: recordatorio breve con un ángulo nuevo ligado a la feria o a la necesidad. Último toque: cierre amable y muy corto.
- Idempotencia por hipótesis y toque: `audit_log` `lead.followup_task` con `touch` (2 o 3) en el detalle; una fila antigua sin `touch` cuenta como toque 2. Además, `create_crm_task` con `scope: 'ever'` anclado en la hipótesis.

### Retomar conversación

Para cada Opportunity **abierta** en una etapa anterior a la de reunión (las etapas se leen del SELECT del workspace, como `src/crm/opportunities.ts`), con su punto de contacto o, si no hay, con las Personas de la empresa de dominio no genérico:

- si el **último mensaje** con ese contacto es nuestro, tiene `FOLLOWUP_AFTER_BUSINESS_DAYS` días laborables o más y no hay entrante posterior (en cualquier hilo), se crea «Retomar conversación con `<empresa>` 🔔» (vence hoy) con borrador;
- como mucho `FOLLOWUP_MAX_TOUCHES` emails nuestros seguidos sin respuesta, contando el último: al alcanzarlo, nada más hasta que el cliente vuelva a escribir;
- no se crea si la oportunidad tiene abierta una tarea «Retomar conversación» o «Cerrar reunión» (en los dos formatos de título);
- idempotencia por (oportunidad, id del último mensaje saliente): `lead.followup_task` con `subject_type = opportunity` y `kind: 'conversation'` en el detalle. Cada nuevo silencio tras un nuevo envío puede generar su tarea; el mismo, nunca dos veces.

El borrador usa el último mensaje del cliente, nuestro último mensaje y la nota «Cualificación — `<empresa>` 🧾» si existe, siempre como datos no confiables.

### El borrador

- El modelo escribe solo el cuerpo. Por código: asunto «Re: `<asunto del hilo>`», párrafo de reunión (`meetingAvailabilityFromEnv()`), despedida y firma; reglas comprobadas con los validadores de `src/agents/reply-draft.ts` (sin «plazo», «urgente» ni «prisa», sin importes ni porcentajes, sin enlaces), más sin reproches y una longitud por modo. Una respuesta inválida se reintenta una vez.
- Si el modelo falla, la tarea sale con el guion fijo y «Borrador no disponible: `<motivo>`».
- **Texto restringido por Twenty:** con el canal de correo en visibilidad `METADATA`, la API devuelve `subject` y `text` con el marcador literal `FIELD_RESTRICTED_…`. Se trata como valor ausente (`isRestrictedFieldValue`): nunca llega a un «Re:», a un prompt ni al cuerpo de una tarea. La detección de silencios sigue funcionando (participantes y fechas), el borrador se hace con el contexto disponible, el asunto sale del primer envío (`email_sends` o hipótesis) o, si no hay, «Seguimiento: `<empresa>`», y la tarea pide poner la visibilidad en **Share everything** y responder en el hilo existente. Contador `threads_text_restricted`.

### Modo prueba manual

Lanza la tarea con el input `{ "dry_run": true, "as_of": "AAAA-MM-DD" }`: no escribe nada en Twenty ni en `audit_log` y devuelve en `output.examined`, por hipótesis y oportunidad, lo que haría (`result: would_create`, con el título, el vencimiento y el cuerpo completo con el borrador). `as_of` evalúa como si fueran las 08:30 de ese día.

### Permisos del rol «Agent runtime»

Lectura de `messages`, `messageParticipants` y `messageThreads`, y la visibilidad del canal de correo en **Share everything** para que el borrador vea el texto. Sin lectura, el chequeo degrada como se explica arriba; no falla.

### Tests

`test/unit/followup-sequences.test.ts` (reglas, lector del buzón, secuencia, caso Adpan, `dry_run`, marcador `FIELD_RESTRICTED` y títulos en los dos formatos).

## Bandeja de salida (tanda 26)

El sistema prepara; el comercial aprueba y lanza el envío con un clic; nada sale sin esa acción humana. Cada borrador que hoy va en una tarea («Seguimiento N — X 🔔», «Retomar conversación con X 🔔», «Responder a X 📬», «Cerrar reunión con X 📅») se crea además como un registro `outboundEmail` de la Twenty App en estado `DRAFT`. El workflow de la App (no lo gestiona el runtime) lo envía como respuesta en el hilo cuando el comercial lo aprueba.

### Qué crea el runtime

- `name`: el título de la tarea sin el emoji (las respuestas llevan además la hora de recepción), `kind` (`FOLLOW_UP`, `RECONNECT`, `REPLY` o `MEETING`), `status = DRAFT`, `tenantId` y las relaciones disponibles (`companyId`, `personId`, `opportunityId`, `commercialHypothesisId`).
- `emailTo`, `emailSubject` y `emailBody` en el mismo formato que los campos de borrador de `commercialHypothesis`: destinatarios separados por comas y el texto final ya validado por código, el mismo de la tarea.
- `inReplyTo`: el Message-ID RFC 2822 del último correo del hilo. En Twenty es el campo `headerMessageId` del objeto estándar `message` (por ejemplo, `<1584479801.576052.1791302203282@email.ionos.es>`). En las respuestas del InboxAgent es el Message-ID del correo entrante que lee por IMAP.
- Un TaskTarget `targetOutboundEmailId` que une la tarea y el registro, y la línea «Apruébalo y envíalo desde la Bandeja de salida: <enlace>» al final del cuerpo de la tarea.

Hay un registro por tarea y toque: una segunda ejecución reutiliza el registro con el mismo `name`, `kind` e `inReplyTo` enlazado a esa tarea (o adopta uno huérfano). Una tarea de respuesta reutilizada por una respuesta nueva recibe un registro nuevo.

### Lista de supresión

Nunca se crea un registro para un destinatario de la nota «Lista de supresión — NO contactar» (dirección exacta o `@dominio`). Si la lista no se puede leer, tampoco se crea (cierre de seguridad) y la tarea lo dice. El borrador sigue en la tarea en los dos casos. Contador `outbox_suppressed` (y `outbox_suppression_unavailable`).

### Antes y después de sincronizar la App

- **Antes**: el objeto no existe (la API responde 400 o 404). La tarea se crea igual con el borrador y la línea «Bandeja de salida no disponible…»; la ejecución termina bien. Contador `outbox_unavailable`.
- **Después**: cada borrador nuevo crea su registro. Las tareas ya creadas no se rellenan hacia atrás.

### Al enviar (`SENT`)

El webhook `outboundEmail.updated` con `status = SENT` de un registro del tenant propio (un registro de otro tenant se ignora): pasa a `DONE` las tareas enlazadas que sigan abiertas, registra la auditoría `email.outbound_sent` (solo ids) y emite el evento `email.outbound_sent` (ids, `kind` y dominios de destino, nunca direcciones). Un `SENT` repetido no duplica nada. No se vuelve a comprobar la lista de supresión: el registro ya pasó ese filtro. No se escribe en `email_sends`: las métricas de setter cuentan el correo una vez, como la copia que Twenty importa de «Enviados».

### Envío fallido

El FollowUpAgent (08:30) busca los registros que llevan más de 30 minutos en `SENDING` y crea «Revisar envío fallido — <nombre del registro> ⚠️», una vez por registro (tarea anclada al registro, `scope: 'ever'`; auditoría `email.outbound_failed_task`).

### Tests

`test/unit/outbox.test.ts` y `test/integration/outbox-webhook.test.ts`. El Twenty simulado (`test/helpers/fake-twenty.ts`) tiene la tabla `outboundEmails`; `hiddenObjects.add('outboundEmails')` simula la App sin sincronizar.

## Reuniones: huecos y detección (tanda 22)

> **Importante:** nivel 1 de autonomía. El sistema **solo lee** el calendario: nunca crea eventos ni envía invitaciones. Propone huecos y registra en el CRM las reuniones que el comercial ya agendó; agendar y enviar lo hace siempre una persona.

El calendario que se lee es el de la cuenta del comercial conectada en Twenty (IMAP/SMTP/CalDAV) una vez que activas su sincronización de calendario. Twenty guarda los eventos en los objetos estándar `calendarEvent` y `calendarEventParticipant` (REST `/rest/calendarEvents`, `/rest/calendarEventParticipants`). Todo degrada sin ruido mientras el canal no esté activo.

### Huecos para proponer una reunión

`meetingAvailabilityFromEnv()` (`src/meetings/index.ts`) devuelve un `MeetingAvailability` (contrato en `src/meetings/types.ts`) cuyo `propose({ now, count, window? })` (la ventana opcional es de la tanda 23: consulta [Ventana del cliente y cualificación](#ventana-del-cliente-y-cualificación-skill-email-reply-draft-v2-tanda-23)) responde `{ slots, bookingUrl, videoUrl, durationMin, source }`:

| `source` | Cuándo | `slots` |
|---|---|---|
| `calendar` | Hay un canal de calendario sincronizado y se han leído sus eventos | Los huecos libres, en ISO con la zona de Madrid (`2026-11-27T10:00:00+01:00`) |
| `link` | No hay calendario legible (o no queda ningún hueco libre) y `MEETING_BOOKING_URL` está definida | Vacío: se ofrece la página de reservas |
| `none` | Ni calendario ni página de reservas | Vacío: el borrador pide al destinatario que proponga hora |

Reglas de los huecos (`src/meetings/slots.ts`):

- Lunes a viernes en `Europe/Madrid`, sin festivos, desde el **siguiente día laborable** hasta `MEETING_HORIZON_DAYS` días naturales después de hoy (7 por defecto).
- Franjas `MEETING_HOURS` (por defecto 10:00–13:30 y 16:00–18:00), inicios cada 30 minutos desde el inicio de la franja; la reunión de `MEETING_DURATION_MIN` minutos (30) tiene que terminar dentro de la franja.
- **15 minutos de margen** antes y después de cada evento. Un evento de día completo bloquea el día. No cuentan los eventos cancelados ni los que el propio equipo ha rechazado.
- Los `count` huecos caen en **días distintos** (los primeros días libres) y, dentro de cada día, se prefiere la mañana. Si hay menos días libres que `count`, se devuelven menos huecos: nunca se inventan.
- Sin canal sincronizado no hay huecos de calendario: no se proponen huecos «libres» de un calendario que el runtime no ve.

`MEETING_VIDEO_URL` (opcional) acompaña a cualquier propuesta. La lectura del calendario se guarda 5 minutos por instancia y un fallo de Twenty cae a `link` o `none` (nunca lanza).

### Detección de reuniones agendadas: tarea `meeting-sync`

La tarea `meeting-sync` (`CRON */30 * * * *`, `Europe/Madrid`, `max_concurrency = 1`) ejecuta el **MeetingSyncAgent** (`implementation = "meeting_sync"`, `src/agents/meeting-sync-agent.ts`). La detección es determinista; desde la tanda 24, la tarea 🧾 lleva además una **ficha previa** que prepara un modelo (consulta [Ficha previa de la reunión](#ficha-previa-de-la-reunión-tanda-24)).

1. `list_calendar_events` (READ): eventos que empiezan desde **ayer hasta 60 días vista**, con sus asistentes.
   - Sin canal sincronizado: termina `SKIPPED` con `reason: no_calendar_channel`, coste 0 y sin leer nada más.
   - Si el rol de la API key no puede leer los objetos de calendario: `SKIPPED` con `reason: calendar_unreadable` y el `code` de Twenty.
2. `list_open_opportunities` (READ): oportunidades abiertas (ni ganadas, ni perdidas, ni cerradas) con su empresa, dominio, Personas y punto de contacto.
3. Casado por asistente (`src/meetings/match.ts`), de más a menos fuerte:
   1. el email (o la Persona) del **punto de contacto** de la oportunidad;
   1. el email (o la Persona) de una **Persona de la empresa**;
   1. el **dominio de la empresa** (o un subdominio), nunca para dominios genéricos (gmail.com, hotmail.com, outlook.com...: `FREEMAIL_DOMAINS` de `src/inbound/reply-links.ts`).

   No casan los asistentes del propio equipo (miembros del workspace y `MEETING_INTERNAL_DOMAINS`), los que han rechazado la invitación ni los eventos cancelados. Si una empresa tiene varias oportunidades abiertas, gana la del punto de contacto; si no, la más antigua.
4. Por oportunidad, **una reunión por ejecución**: la próxima que viene (o, si todas han pasado, la última). `mark_opportunity_meeting` lee las etapas reales del select `stage` del workspace (como `src/crm/opportunities.ts`) y:
   - etapa **anterior** a `MEETING` (o vacía): deja la nota **«Reunión detectada — `<fecha>` 📅»** en la oportunidad y en su empresa («📅 Reunión detectada en tu calendario: `<fecha>`, `<título>`», con asistentes y videollamada) y la pasa a `MEETING`;
   - ya en `MEETING`, en una etapa **posterior**, de cierre o desconocida: no la toca (`skipped_by`: `at_meeting`, `past_meeting`, `closed`, `unknown_stage`). Nunca retrocede una etapa. Sin una etapa de reunión en el workspace (`MEETING`, o una opción con `MEET` o `REUNI`): `no_meeting_stage`.
5. Si la reunión aún no ha pasado, `create_crm_task` crea **«Preparar reunión con `<empresa>` 🧾»** (`TODO`), con vencimiento a las 09:00 del **día laborable anterior** a la reunión (hoy si ese día ya pasó). El cuerpo lleva fecha, asistentes y enlaces a la empresa, la oportunidad y las hipótesis del tenant y, desde la tanda 24, la sección «Ficha previa». Una reunión que ya pasó (ayer) mueve la etapa y deja la nota, pero no crea tarea.
6. Una fila `opportunity.meeting_detected` en `audit_log` (`actor = agent`, `subject_type = opportunity`, `subject_id` = la oportunidad, `payload.event_key` = el iCalUID del evento, o su id) y el evento de dominio `opportunity.meeting_detected`.

**Una vez por oportunidad y reunión, para siempre**: la marca de `audit_log` sobrevive a que borres la nota o la tarea, y una oportunidad que devuelves a mano a una etapa anterior no vuelve a avanzar por la misma reunión. Si una ejecución muere a mitad, la siguiente encuentra la nota por título y completa la tarea (`resumed`). Máximo 20 detecciones por ejecución (`MEETING_SYNC_MAX_PER_RUN`).

### Ficha previa de la reunión (tanda 24)

La versión nueva del MeetingSyncAgent (el seed la añade; la anterior se conserva) usa el modelo del rol de redacción del model router (`executor_cheap`, `MODEL_ROUTE_EXECUTOR_CHEAP`), la skill `meeting-brief` v1 (`src/agents/meeting-brief-prompt.ts`, sembrada ACTIVE) y el conocimiento de los dominios `email` y `prospeccion`. Se activa con `configuration.meeting_brief.enabled`; sin ese bloque, el agente se comporta como la versión de la tanda 22. Nivel 1: la ficha es texto para el comercial; **nada se envía y no se crea ningún evento**.

1. Cuando se detecta una reunión que aún no ha pasado, **antes** de crear la tarea:
   1. `get_meeting_brief_context` (READ, salida `untrusted`): etapa, importe y fecha de cierre de la Oportunidad; empresa y dominio; punto de contacto (nombre, cargo, emails) y Personas de la empresa; hipótesis del tenant con su necesidad, por qué ahora y su origen (la feria o señal); la nota «Cualificación — X 🧾».
   1. `list_crm_messages` (READ): el hilo con el punto de contacto (o, sin él, con las Personas de la empresa con dirección no genérica) de los últimos 180 días. Los campos que Twenty enmascara (`FIELD_RESTRICTED_…`) cuentan como ausentes.
   1. **Una llamada al modelo** con todo dentro de la envoltura `DATOS_NO_CONFIABLES`. Devuelve un JSON cerrado: `quien`, `origen`, `conversacion` (3 a 5 viñetas con fecha y, si afirman algo del cliente, una cita literal), `huecos`, `preguntas_sugeridas` (3), `agenda` (3 o 4 puntos para 30 min) y `llevar`.
2. El código (`src/meetings/meeting-brief.ts`) valida la respuesta y escribe la sección **«Ficha previa (reunión del AAAA-MM-DD HH:mm)»** al final del cuerpo de la tarea:
   - una viñeta del cliente se queda solo si su cita está **literalmente** en un correo del cliente de ese día; una viñeta de un día sin correos, también fuera. La ficha dice cuántas se descartaron. Para comparar, el código pliega igual los dos lados (tildes, mayúsculas, comillas y los signos de apertura «¿¡»), pero la ficha muestra la cita **original del correo**, no la copia del modelo;
   - ortografía: el prompt pide tildes, «ñ», «¿» y «¡»; una primera respuesta larga sin ninguna tilde se devuelve una vez al modelo con el error (la segunda se acepta tal cual) y el código pone el «¿» que falte en las preguntas;
   - fuera cualquier texto con importes, euros o porcentajes, con enlaces o dominios, o con «plazo», «urgente» o «prisa» (reglas de `src/agents/reply-draft.ts`); un `quien` u `origen` que las incumple invalida la respuesta (un reintento con el error);
   - los datos de la Oportunidad (etapa, importe, cierre) y los **datos de cualificación** salen del CRM por código, nunca del modelo; los huecos que no da el modelo se calculan de la nota (cantidad, presupuesto, fecha, decisor, productos).
3. Si la tarea ya existía (mismo título hoy, o el título antiguo con el emoji delante), la ficha se **añade al final** con `append_crm_task_section` (LOW_WRITE), una vez por cabecera; lo que hay escrito no se toca.
4. **Si el modelo falla, no hay datos o se alcanza el límite**, la tarea se crea igual con la **ficha mínima** por código (empresa, contacto, Oportunidad, origen, últimos correos con fecha y asunto, cualificación y huecos) y la línea «Ficha completa no disponible: `<motivo>`». La detección nunca se bloquea por la ficha.
5. Marca `opportunity.meeting_brief` en `audit_log` (`kind: initial`, reunión, tarea, día, `status` `full` o `minimal`, id y fecha del último correo considerado).

**Actualizaciones.** En cada pasada, para las reuniones con ficha que aún no han pasado (el evento sigue en el calendario y no está cancelado), una sola lectura del buzón para todas. Si hay correos nuevos con el contacto (entrantes o salientes) posteriores al último considerado, una llamada al modelo (modo `actualizacion`) y se **añade** al final de la tarea **«Actualización — AAAA-MM-DD»** con la conversación nueva, los datos de cualificación al día, huecos y preguntas. Como mucho una por tarea y día (tampoco el mismo día de la ficha inicial); nunca se reescribe lo anterior. Una tarea borrada, desvinculada o hecha (`DONE`) no recibe actualizaciones. Marca `opportunity.meeting_brief` con `kind: update`.

**Límites y costes.** Como mucho 10 fichas (iniciales y actualizaciones) por ejecución (`meeting_brief.max_per_run`); la tool policy lo acota también. El coste del modelo se contabiliza en la ejecución (`cost`), y la salida trae `briefs_created`, `briefs_failed` (fichas mínimas) y `brief_updates`.

**Modo prueba.** Lanza `meeting-sync` con el input `{"dry_run": true, "opportunity_id": "<id>"}`: genera la ficha de esa Oportunidad aunque no tenga reunión (no lee el calendario) y la devuelve en `output.brief` (`markdown`, `json` y `datos_cualificacion`) **sin escribir nada**. Con `{"dry_run": true}` sin oportunidad, devuelve la ficha de cada reunión que se detectaría, sin mover etapas ni crear notas, tareas o marcas.

### Qué tienes que activar en Twenty

1. En **Settings > Accounts**, en la cuenta del comercial (IMAP/SMTP/CalDAV), activa la sincronización del **calendario** (CalDAV). Hasta entonces, `meeting-sync` termina `SKIPPED` (`no_calendar_channel`) y la propuesta de huecos cae a `link` o `none`.
1. En la configuración del canal de calendario, elige la visibilidad **Share everything** (`SHARE_EVERYTHING`). Con **Metadata** (`METADATA`), Twenty oculta título y descripción a quien no es el dueño del canal: las horas siguen sirviendo para los huecos y los asistentes para el casado, pero la nota y la tarea dirán «sin título».
1. Comprueba que el rol **Agent runtime** de la API key puede **leer** los objetos `Calendar events`, `Calendar event participants` y `Calendar channel event associations` (son objetos de sistema: según la configuración del rol pueden quedar fuera de «todos los objetos»). Si no, `meeting-sync` termina `SKIPPED` con `calendar_unreadable`. El runtime no necesita escribir en ellos.

El canal en sí (`calendarChannel`) no es un objeto REST en Twenty 2.45: el runtime deduce que hay un canal sincronizado porque existe al menos una asociación canal-evento (`calendarChannelEventAssociations`). Si el rol no puede leer las asociaciones, basta con que se lea algún evento.

### Tests

`test/unit/meetings.test.ts` (configuración, huecos, disponibilidad contra el Twenty simulado con calendario, sin canal, oculto e ilegible, y casado), `test/unit/meeting-sync.test.ts` (agente: `SKIPPED` sin canal, avance a `MEETING`, idempotencia, etapas que no se tocan, reunión pasada, reanudación), `test/unit/meeting-brief.test.ts` (tanda 24: contrato y reglas de la ficha, citas verificadas, ficha mínima, tarea reutilizada, actualizaciones una por día, modo prueba, campos enmascarados, versión sin ficha y las dos tools nuevas) y `test/integration/meeting-sync.test.ts` (seed, `RunProcessor` y `audit_log` en PostgreSQL, con la marca de la ficha).

## Borradores de email

> **Importante:** el sistema **no envía emails**. No hay dependencia SMTP, ni API de correo, ni tool de envío en el registro. Solo genera **borradores** que el comercial revisa y envía a mano desde su buzón (modelo HITL del LLD v0.1, sección 10, y *human gates* de la sección 15: las notas internas son automáticas; enviar un email exige a una persona).

Cuando un comercial valida una hipótesis, el agente `EmailDrafter` prepara un borrador del primer email y lo deja en Twenty: en los campos de borrador de la hipótesis (`emailTo`, `emailSubject`, `emailBody`, `emailStatus`) si el envío desde Twenty está activo, o como nota sobre la empresa y sobre la hipótesis si no lo está o si esos campos no se pueden escribir.

```
veredicto ACCEPTED (webhook de Twenty o POST /evaluations/human)
  -> evaluation.recorded
  -> tarea draft-email-on-validated (trigger EVENT)
  -> EmailDrafter: get_hypothesis -> 1 llamada a Gemini {asunto, cuerpo}
  -> set_hypothesis_draft (campos de la hipótesis; send_from_twenty activo)
  -> create_note "Borrador email — {hipótesis}" SOLO si los campos no son el borrador de referencia
```

### Tarea y agente

- **Tarea `draft-email-on-validated`**: `{"type": "EVENT", "event_type": "evaluation.recorded", "filter": {"feedback": "ACCEPTED", "subjectType": "hypothesis"}}`, `timeout_ms = 120000`, 2 intentos y `max_concurrency = 2`. Un veredicto `EDITED` (validada con cambios) no dispara la tarea: el filtro no tiene operador OR.
- **Agente `EmailDrafter`** (`implementation = "email_drafter"`, `gemini-flash-latest`, `thinking_level = low`): tool policy `find_company`, `get_company`, `get_hypothesis`, `create_note` y `set_hypothesis_draft`, techo `LOW_WRITE`, máximo 6 llamadas y una sola `create_note` y una sola `set_hypothesis_draft` por ejecución.
- Entrada: el sobre del evento bajo `input.event`, o `{ "hypothesis_id": "<id en Twenty>" }` para lanzarlo a mano con `POST /tasks/:id/run`.
- `pnpm seed` crea o actualiza el agente y la tarea (idempotente, igual que el Prospector).

### Flujo

1. Lee la hipótesis con `get_hypothesis` (empresa, señal y decision maker en una sola petición). Si la hipótesis no existe o está `REJECTED` o `EXPIRED`, si el veredicto no es `ACCEPTED` ni `EDITED` o si el sujeto no es una hipótesis, termina con `outcome = SKIPPED` sin llamar al modelo.
1. Hace **una** llamada a Gemini con la necesidad, el porqué ahora, el evento, los productos recomendados y los diferenciales que anotó el Prospector. Los datos del CRM entran en un bloque `DATOS_NO_CONFIABLES`. La respuesta se valida con zod (`{asunto, cuerpo}`); si no es válida, el run termina con `outcome = FAILED` y sin nota (no hay ronda de reparación).
1. Post-procesa el texto por código (`finalizeDraft`).
1. Solo con `configuration.send_from_twenty.enabled = true` (en el seed, `false`): escribe el mismo borrador en los campos `emailTo`, `emailSubject`, `emailBody` de la hipótesis con `emailStatus = DRAFT` (`set_hypothesis_draft`). Un fallo aquí no falla el run.
1. Guarda la nota con `create_note` **solo** si los campos de la hipótesis no son el borrador de referencia: `send_from_twenty` apagado o `set_hypothesis_draft` con error (por ejemplo, la App sin sincronizar). Desde la tanda 19, con los campos disponibles no hay nota: el workflow de envío solo lee los campos y la nota era una copia. La salida lo indica con `note_skipped` (`draft_in_hypothesis_fields`, o `hypothesis_fields_draft_exists` / `hypothesis_fields_human_owned` si los campos ya tenían un borrador o lo está trabajando una persona). El texto generado queda siempre en la salida de la ejecución.

### Envío desde Twenty (opcional, lo hace una persona)

Con los campos de borrador en la hipótesis, una persona revisa y edita el texto en Twenty, pone `Email status = Reviewed` y lanza el workflow manual **Commercial OS · Enviar borrador de email**, que envía desde **su** buzón conectado en Twenty. El runtime no envía ni activa nada: `pnpm twenty:send-workflow` solo crea el workflow en borrador (`--apply`) o muestra su definición (por defecto). Definición en `src/integrations/twenty/send-draft-workflow.ts`; pasos, privacidad y la restricción obligatoria de la API key en [docs/twenty-envio-email.md](../../docs/twenty-envio-email.md).

El prompt pide español de España, tuteo, tono cercano y sin humo comercial, de 120 a 180 palabras, 1 o 2 diferenciales (taller propio, ofertas, trato cercano, precios) y nada inventado: sin nombres de contacto si la hipótesis no tiene decision maker, sin presupuestos ni cantidades estimadas y sin mencionar el CRM ni la IA.

### Envío de la bandeja de salida (tanda 26)

Los seguimientos, «retomar conversación», respuestas y «cerrar reunión» usan el mismo mecanismo que el primer correo, sobre el objeto `outboundEmail` de la Twenty App (**Bandeja de salida**): el runtime escribe el registro con `status = DRAFT`; una persona lo revisa, lo pasa a **Aprobado** (`READY`) y lanza desde el registro el workflow manual **Commercial OS · Enviar correo de la bandeja**. Nada sale sin ese clic.

El workflow (definición en `src/integrations/twenty/send-outbox-workflow.ts`) relee el registro, se detiene salvo que `status = READY` y `emailTo`, `emailSubject` y `emailBody` tengan valor, pone `SENDING`, envía desde el buzón conectado de quien hace clic (mismo cuerpo `<pre>` que el primer correo, sin reintentos) y pone `SENT` con `sentAt` en una sola actualización. Si `inReplyTo` lleva un Message-ID (`<id@host>`), el correo sale como respuesta en el mismo hilo (cabeceras `In-Reply-To` y `References`); vacío, sale como correo nuevo. `sentAt` es la hora a la que empezó el envío (Twenty no tiene variable «ahora»: se toma `updatedAt` del paso que marca `SENDING`). El runtime se entera del `SENT` por el webhook `outboundEmail.updated`.

`pnpm twenty:send-outbox-workflow` crea el workflow en Twenty **en borrador y sin activarlo**:

```sh
pnpm twenty:send-outbox-workflow           # simulación: comprueba el objeto y sus campos, muestra la definición; no escribe
pnpm twenty:send-outbox-workflow --apply   # crea el workflow (activate: false) y lo valida con validate_workflow
pnpm twenty:send-outbox-workflow --apply --sender <workspaceMemberId|connectedAccountId>   # remitente fijo
```

- Con `--apply` se bloquea (`action: "blocked"`) mientras falte el objeto `outboundEmail` o alguno de sus campos: sincroniza antes la Twenty App.
- Si ya existe un workflow con ese nombre, no hace nada (`action: "exists"`); edítalo en la UI.
- Necesita una API key con permiso para gestionar workflows: la key restringida `agent-runtime` no lo tiene. Usa una key temporal de rol Admin y revócala después.
- Activarlo es una decisión humana: *Workflows → Commercial OS · Enviar correo de la bandeja → Activate*. El script no tiene opción para activar.

### Cumplimiento (LSSI art. 21)

El modelo **no** escribe la firma ni la línea de baja: las añade el código siempre.

- Quita cualquier línea de baja o de privacidad que haya escrito el modelo y termina el cuerpo con exactamente `Si no quieres recibir más mensajes, respóndeme o escribe a baja@publiexpe.info`.
- Añade la firma (`Jesús Abril`, `PubliEXPE · Merchandising y regalo promocional personalizado`, `www.publiexpe.com`) si no está, y la despedida si falta.
- Sin decision maker, sustituye un nombre propio inventado en el saludo por `Hola:`.
- Cuenta las palabras y avisa (en la nota y en la salida) si el cuerpo sale de 120-180 palabras o el asunto pasa de 70 caracteres.

El remitente, los buzones (`jesus.abril@publiexpe.info` y `j.abril@publiexpe.info`) y el buzón de baja salen de `configuration.sender` y `configuration.unsubscribe_email` de la versión del agente.

### La nota en Twenty

Solo cuando los campos de la hipótesis no son el borrador de referencia (consulta el flujo). Título `Borrador email — {nombre de la hipótesis}`. El cuerpo empieza con la cabecera **BORRADOR — revísalo y envíalo desde tu correo; el sistema no envía nada.**, sigue con `De`, `Para` (el decision maker si existe; si no, un aviso para que el comercial ponga una dirección corporativa de rol) y `Asunto`, el cuerpo listo para copiar y un pie con la hipótesis, el veredicto y la ejecución.

Formato de Twenty 2.45 (verificado contra la API REST):

```http
POST /rest/notes        { "title": "...", "bodyV2": { "markdown": "..." } }
POST /rest/noteTargets  { "noteId": "<note>", "targetCompanyId": "<company>" }
POST /rest/noteTargets  { "noteId": "<note>", "targetCommercialHypothesisId": "<hypothesis>" }
```

- `bodyV2` es un campo `RICH_TEXT_V2` (`{ markdown, blocknote }`). Basta con enviar `markdown`: el servidor genera `blocknote`.
- Cada registro enlazado es una fila de `noteTarget` con su columna (`targetCompanyId`, `targetPersonId`, `targetOpportunityId` y, para los objetos de la App, `targetCommercialHypothesisId`, `targetCommercialSignalId`, `targetResearchId` y `targetAgentRunSummaryId`).
- `create_note` es idempotente por empresa + título: busca notas con ese título (`title[eq]`) y sus `noteTargets` (`noteId[eq]`). Si una ya apunta a la empresa, la devuelve con `created: false` y crea solo los targets que falten. Si encuentra una con ese título y sin ningún target (una llamada que murió entre los dos `POST`), la adopta. Las comillas y barras invertidas del título se eliminan porque los filtros de Twenty no las escapan.

### Coste

Una llamada a Gemini por borrador. En la prueba en vivo: 0,0021 USD (0,0018 €) y unos 5 s por run.

## Email-ops: guardarraíles del envío desde Twenty

Red de seguridad del flujo «Enviar borrador de email» ([docs/twenty-envio-email.md](../../docs/twenty-envio-email.md)). El runtime **sigue sin enviar nada** y no toca el workflow de Twenty: solo reacciona al webhook `commercialHypothesis.updated` cuando `updatedFields` incluye `emailStatus` (`src/email-ops/`).

### Al marcar Reviewed (`READY`)

1. Relee la hipótesis en Twenty (la copia del webhook puede estar desfasada). Si ya no está en `READY`, no hace nada: `DRAFT` significa que una persona la cambió; `SENDING` o `SENT`, que el workflow fue más rápido (lo detecta el paso `SENT`).
1. Comprueba `emailTo` (una o varias direcciones separadas por comas o `;`, también `Nombre <a@b.com>`):
   - vacío: `missing_recipient`;
   - algo que no es una dirección: `invalid_recipient`;
   - dirección exacta en la nota `Lista de supresión — NO contactar`, o `@dominio` que la cubre a ella o a un dominio padre (`@empresa.example` bloquea `ventas.empresa.example`; `@ventas.empresa.example` no bloquea `empresa.example`): `suppressed`. Reutiliza el parser del inbound de bajas (`parseSuppressionList`);
   - si la nota no se puede leer (no existe o cambió de título): `suppression_list_unavailable`. **Falla cerrado**.
1. Si hay bloqueo:
   - `emailStatus` vuelve a `DRAFT` con `revert_hypothesis_draft_status` (relee y solo escribe si sigue en `READY`; el `PATCH` lleva únicamente `emailStatus`);
   - deja una nota en la hipótesis (y en su empresa) titulada `⛔ Dirección en la lista de supresión — no enviar` (o `⛔ Falta destinatario — no enviar`, `⛔ Destinatario no válido — no enviar`, `⛔ No se pudo comprobar la lista de supresión — no enviar`). Una nota por hipótesis y motivo: si se repite, solo añade una línea al historial (append-only; una reentrega del webhook no añade nada);
   - emite `email.blocked_suppressed` con dominios, nunca direcciones.

La nota de supresión se localiza por su id (`SUPPRESSION_NOTE_ID`) y, además, por título exacto (si alguien hizo una copia, cuentan todas). En la instancia local su título está guardado con caracteres dañados (`Lista de supresi�n � NO contactar`): para la nota encontrada **por id**, cada `U+FFFD` vale por un carácter y se registra un aviso.

### Ventana de carrera

El chequeo de `READY` es una red de seguridad, no un bloqueo. Twenty entrega el webhook de forma asíncrona (su cola de jobs y, después, las llamadas del runtime a Twenty), así que, si una persona pone *Reviewed* y pulsa **Enviar borrador de email** en uno o dos segundos, el workflow puede leer `READY` antes de que el runtime escriba `DRAFT` y el correo sale. Twenty no tiene escritura condicional: entre la relectura y el `PATCH` queda además un viaje de ida y vuelta. Por eso:

- la comprobación manual de la lista de supresión sigue en el [uso diario](../../docs/twenty-envio-email.md#uso-diario);
- el paso `SENT` vuelve a comprobar la lista y, si lo enviado iba a una dirección suprimida, deja la nota `⛔ Enviado a una dirección de la lista de supresión — revisar` y emite `email.sent_suppressed`.

### Al marcar Sent (`SENT`)

1. Inserta una fila en `email_sends` con `sent_at` = `updatedAt` del registro del webhook. Una reentrega (misma hipótesis y mismo `sent_at`) no añade nada.
1. Emite `email.sent` (`hypothesisId`, `companyId`, `toDomain`; nunca la dirección).
1. Si los envíos del día local (Europe/Madrid) superan el objetivo del warm-up, emite `email.warmup_target_exceeded` **una vez por día** (clave de idempotencia por fecha).
1. Comprobación tardía de la lista de supresión (ver la ventana de carrera).

Cuenta tanto los `SENT` del workflow como los que una persona pone a mano (el correo salió). Una fila por envío, aunque `emailTo` tenga varias direcciones.

### Tabla `email_sends`

Migración `0007_email_sends`: `id`, `tenant_id`, `hypothesis_id`, `company_id`, `to_email` (destinatarios normalizados, separados por comas; dato del CRM), `to_domain` (dominio del primero), `subject`, `sent_at`, `workspace_member_id` (si el webhook lo trae), `created_at`. Índice único `(tenant_id, hypothesis_id, sent_at)` e índice `(tenant_id, sent_at)`. Sin `DELETE` (trigger).

### Warm-up y límites en métricas

`GET /metrics/summary` añade el bloque `email` (relativo al momento de la consulta, no a `since`/`until`, salvo `sends.in_window`):

- `sends`: `today`, `week` (lunes a domingo), `total`, `last_hour`, `last_sent_at`.
- `warmup`: fase del calendario de [docs/email-warmup.md](../../docs/email-warmup.md#calendario-de-4-semanas) por fecha local desde el 2026-10-06 (`src/email-ops/warmup.ts`), `target_today` (total de ambos buzones por día laborable; fines de semana 0), `target_per_mailbox`, `status` (`ok`, `exceeded`, `no_target`) y si ya se emitió el aviso del día. Las semanas 1 y 3 son rampas: los objetivos diarios las interpolan sin subir más de un 30 % de un día laborable al siguiente (salvo la cifra que fija el plan, «15 por buzón el martes» de la semana 3). Las semanas 2 y 4 usan el máximo del rango. Desde el 2026-11-03: `post_warmup`, sin tope blando.
- `ionos_limit` (informativo): 50 por hora los primeros 7 días del buzón, 50 por prudencia entre el día 8 y el 30 (IONOS no publica cifra) y 500 después, frente a `last_hour`.

`sends.in_window` es `null` cuando la consulta no lleva `since`/`until`. La sincronización con la página nativa de métricas pide cada día con su ventana local, así que la fila `emailSends` de cada día lleva los envíos de **ese** día (tanda 19, `emailSendsOfDay`): si alguna vez llegara sin ventana, solo la fila de hoy toma `sends.today`. La página se actualiza en el siguiente ciclo de la sincronización (`METRICS_TWENTY_SYNC_INTERVAL_MS`, 15 minutos por defecto): un envío recién hecho puede tardar ese tiempo en aparecer.

Solo cuenta los envíos desde Twenty: los del webmail van aparte. El dashboard muestra el bloque **Email** con la tarjeta de hoy en ámbar si se supera el objetivo y la del límite de IONOS en rojo si se alcanza.

### Tests

- `test/unit/email-ops.test.ts`: coincidencias de supresión (exacta, `@dominio` con subdominios, no el padre), destinatario vacío o no válido, fallo cerrado, calendario del warm-up con reloj falso (zona horaria, fines de semana, antes y después), límite de IONOS y la guarda de `READY` sobre `FakeTwenty`.
- `test/integration/email-ops.test.ts` (PostgreSQL + `FakeTwenty` + payload real de Twenty): bloqueo y vuelta a `DRAFT`, dedupe de `SENT`, una sola emisión diaria del exceso, bloque `email` del resumen y del dashboard, trigger anti-`DELETE`.
- `test/integration/email-ops-live.test.ts` (opcional, `EMAIL_OPS_LIVE=1`, Twenty real): añade a la nota real de supresión la línea de prueba `suprimido-test@ejemplo-supresion.example` (TLD `.example`, no recibe correo; no se borra), simula el webhook de `READY` sobre la hipótesis `[TEST] pxos-emailops READY a dirección suprimida` (estado `PROPOSED`, que el workflow nunca enviaría) y comprueba que vuelve a `DRAFT` con su nota ⛔; después simula un `SENT` sobre `[TEST] pxos-emailops SENT simulado` (la transición solo existe en el payload). Tenant `it-emailops`, colas en memoria. No envía nada.

## Auditoría y retención de trazas

Tanda 12, migración `0015_audit_retention` (LLD v0.1 §22 y §24).

### `audit_log`: acciones administrativas

Cada petición a una ruta administrativa de la API deja una fila en `audit_log`, también si se rechaza (un `409` del Release Gate, un `400` de validación). Escribe el hook `onSend` de `src/audit/hook.ts`, antes de que salga la respuesta. No es un logger global: los `GET` y las rutas operativas no se auditan.

| Columna | Contenido |
|---------|-----------|
| `tenant_id`, `occurred_at` | Tenant de la petición e instante |
| `actor`, `actor_ip`, `actor_label` | `api` (la API no tiene autenticación), IP del cliente y una etiqueta libre: cabecera `x-actor` o, si falta, el `by` / `created_by` del cuerpo. La etiqueta **no** está autenticada |
| `action` | `skill.activate`, `skill.force_activate`, `canary.start`, `canary.promote`, `canary.rollback`, `harness.activate`, `harness.force_activate`, `optimizer.run`, `optimizer.close`, `dataset.*`, `knowledge.*`, `agent.*`, `task.*`, `execution.cancel`, `event_subscription.*` |
| `subject_type`, `subject_id`, `subject_version` | Sujeto tal como lo pidió la ruta (nombre o id) y versión cuando aplica |
| `method`, `route`, `request_id` | Patrón de la ruta (`/skills/:id/versions/:v/activate`) |
| `payload` | Resumen del cuerpo: flags, números, textos cortos, listas cortas de ids y el `reason` completo de una decisión humana. Los textos largos y los objetos anidados van como `{ sha256, length, excerpt }`, nunca enteros |
| `result`, `status_code`, `error_code` | `ok` (2xx), `rejected` (4xx) o `error` (5xx), con el `error` de la respuesta (`release_gate_blocked`, `conflict`, `validation_error`...) |
| `details` | Hechos breves de la respuesta: `changed`, `gate_mode` (`override`, `experiment`, `rollback`), experimento del gate, mensaje del error |

- **Append-only**: los triggers rechazan `UPDATE`, `DELETE` y `TRUNCATE`.
- **`force` siempre auditado**: una activación con `force: true` se registra como `*.force_activate` con el motivo completo y el modo del gate, se acepte o no.
- **Catálogo** (`src/audit/catalog.ts`): cada ruta mutante está en `AUDITED_ROUTES` o en `NOT_AUDITED` con su motivo (`POST /executions`, `POST /tasks/:id/run`, `POST /evaluations/human`, webhooks y rutas `501`: tienen su propio registro). `test/unit/audit.test.ts` falla si una ruta nueva no está clasificada.
- Si el insert de auditoría falla, se registra en el log del proceso como error y la respuesta no cambia (la acción ya está decidida).
- Código fuera de la API puede auditar con `recordAudit(db, row)` (`src/audit/service.ts`).

`GET /audit` devuelve las filas del tenant, de la más reciente a la más antigua. Filtros: `action` (una o varias separadas por comas), `subject_type`, `subject_id`, `result`, `from` / `to` (ISO 8601) y `limit` (1-500, por defecto 100).

```sh
# Todos los force de skills y harness del tenant
curl -s 'http://127.0.0.1:4020/audit?action=skill.force_activate,harness.force_activate' -H 'x-tenant-id: publiexpe'
# Quién te identifica en la auditoría
curl -s -X POST http://127.0.0.1:4020/skills/<skill>/versions/3/activate -H 'content-type: application/json' \
  -H 'x-actor: jesus' -d '{"force": true, "reason": "motivo de al menos 10 caracteres", "by": "jesus"}'
```

### Retención de trazas sin pérdida: `pnpm traces:archive`

Las trazas crecen por los payloads `jsonb` de los pasos. La retención archiva antes de aligerar y nunca borra: ni filas ni ficheros. Se lanza a mano con `pnpm traces:archive` o, si lo activas, la ejecuta el rol `scheduler` de forma periódica (consulta [Archivado programado](#archivado-programado)).

```sh
# Simulación: qué se archivaría (por tenant y mes), sin escribir nada
pnpm traces:archive --older-than 90 --dry-run
# Archiva y aligera los pasos de trazas de más de 90 días (por defecto TRACE_RETENTION_DAYS)
pnpm traces:archive --older-than 90 [--tenant publiexpe] [--min-bytes 4096] [--batch 200] [--dir ./data/trace-archive]
```

1. **Selección**: pasos de trazas más antiguas que N días, de ejecuciones terminadas, con algún campo pesado: `input`, `output`, `tool_input` o `tool_output` con un JSON de `--min-bytes` (4096) o más. Los payloads pequeños se quedan en la BD (los usan `link-resolver` y la cosecha de datasets: ids de Twenty, `created`, `input.exhibitor`...).
2. **Exportación**: JSONL con gzip en `TRACE_ARCHIVE_DIR/<tenant>/<YYYY-MM>.jsonl.gz` (mes de la traza, UTC), una línea por paso. Los ficheros se crean con `O_EXCL`: nunca se sobrescribe ni se amplía uno existente; otra pasada del mismo mes escribe `<YYYY-MM>.2.jsonl.gz`. Antes de escribir, PostgreSQL comprueba que la copia que lleva JavaScript tiene el mismo texto `jsonb` canónico; un campo que no se puede representar exacto (p. ej. un entero de 25 cifras) no se archiva ni se aligera y se informa en `fields_unrepresentable`.
3. **Verificación**: relee el fichero, lo descomprime y compara el número de líneas, el sha256 del contenido y cada línea (paso y valor de cada campo). Si falla, el proceso para con error, el fichero se queda donde está (nada apunta a él) y la BD no cambia.
4. **Aligerado**: solo tras verificar, campo a campo y en una transacción por fichero, el campo pasa a `{ "archived": true, "file", "line", "field", "sha256", "bytes" }`. El `UPDATE` va guardado por el sha256 del contenido que sustituye. Tipo, timestamps, tokens, modelo, tool, latencia, `error`, `reward` y las versiones de la traza (P4) no cambian.

**Triggers (0015)**. `traces` y `trace_steps` no tenían ningún trigger. Ahora:

- Sin `DELETE` físico en `traces` ni en `trace_steps`.
- `trace_steps` es inmutable salvo una vía estrecha: un campo pesado solo puede pasar de su contenido a su puntero exacto, con las claves exactas y el sha256 del contenido sustituido calculado por el trigger sobre `OLD`. Un puntero no vuelve a cambiar. Cualquier otro `UPDATE` falla.

**Lectura**. `GET /traces/:id` sirve la traza con sus pasos; cada paso lista sus `archived_fields` y la traza su `archived_steps`. Con `?rehydrate=true`, cada puntero se lee del fichero y se sustituye por el contenido original; `rehydrated[campo]` indica `status` (`ok`, `missing_file`, `missing_line`, `mismatch`, `invalid`) y `verified` (el contenido tiene el sha256 del puntero). Un fichero ausente nunca falla la petición: el puntero se queda. `GET /executions/:id` y `GET /task-runs/:id` sirven el puntero tal cual.

> **Importante:** tras archivar, las consultas que leen payloads pesados de pasos antiguos (la cosecha de datasets de `render_url` y del `scout_extract`) ven el puntero, no el contenido. Archiva solo trazas que ya no vayas a cosechar, o rehidrata antes. En Docker, monta `TRACE_ARCHIVE_DIR` como volumen persistente: el directorio es la única copia de lo aligerado.

| Variable | Por defecto | Descripción |
|----------|-------------|-------------|
| `TRACE_RETENTION_DAYS` | `90` | Antigüedad (días) por defecto de `pnpm traces:archive` y del archivado programado |
| `TRACE_ARCHIVE_DIR` | `./data/trace-archive` | Directorio de los ficheros del archivo (relativo al proceso). `GET /traces/:id?rehydrate=true` lee de aquí |
| `TRACE_ARCHIVE_ENABLED` | `false` | `true` activa el archivado programado en el rol `scheduler` |
| `TRACE_ARCHIVE_INTERVAL_MS` | `86400000` (24 h) | Frecuencia del archivado programado; mínimo 60 000 |

#### Archivado programado

Con `TRACE_ARCHIVE_ENABLED=true`, el rol `scheduler` (también `RUNTIME_ROLE=all`) ejecuta la misma función que la CLI (`archiveTraces`: exporta, verifica y aligera; nunca borra) sobre todos los tenants, con `TRACE_RETENTION_DAYS` y `TRACE_ARCHIVE_DIR`. Sigue el patrón del sync de métricas a Twenty: un temporizador dentro del proceso (`src/maintenance/trace-archive-job.ts`), sin tarea de agente ni planificador en la BD. Está desactivado por defecto: actívalo en el compose cuando el volumen de `TRACE_ARCHIVE_DIR` esté montado y en tus copias de seguridad.

- **Cuándo**: la primera pasada, un minuto después de arrancar (un reinicio frecuente no la retrasa indefinidamente); después, una cada `TRACE_ARCHIVE_INTERVAL_MS`.
- **Solapamiento**: si una pasada sigue en curso cuando toca la siguiente, esa se salta con una línea `WARN` («the previous pass is still running, this tick is skipped»). No se encola.
- **Auditoría**: una pasada que aligera pasos (`steps_lightened > 0`) deja una fila en `audit_log` con `action: traces.archive`, `actor: system`, `method: JOB`, `route: job:trace-archive`, `request_id` = id de la pasada y en `payload` el corte, los recuentos (`steps_lightened`, `fields_lightened`, `bytes_lightened`, `steps_skipped`, `fields_unrepresentable`), los tenants y cada fichero (ruta, líneas, bytes, sha256). Una pasada sin nada que archivar solo escribe en el log. Si una pasada falla después de aligerar algo (p. ej. la verificación de un fichero posterior), se audita con `result: error` y lo que llegó a hacer; si falla sin haber aligerado nada, solo queda el log.
- **Errores**: nunca tumban el proceso; la siguiente pasada lo vuelve a intentar. Al apagar, el proceso espera a que termine la pasada en curso.

```sh
# Consulta las pasadas con trabajo
curl -s 'localhost:4020/audit?action=traces.archive' -H 'x-tenant-id: publiexpe'
```

### Stall-guard de BullMQ

Cuando BullMQ re-entrega un job tras un stall (el worker no renovó el lock) y el run sigue `RUNNING`, el processor ya no lo da por muerto: aplica la misma regla de vida que el reconciliador (`decideStalledDelivery` en `src/worker/processor.ts`).

- Latido (`task_runs.updated_at`) más antiguo que `RECONCILE_GRACE_MS`: el intento murió. `recoverOrphanRun` con la guarda `staleBefore` y el mismo número de intento (`RUNNING → QUEUED` y vuelve a ejecutarse, o `→ FAILED` sin intentos).
- Latido reciente: el primer worker sigue vivo y solo perdió el lock. El processor lanza `StalledRunAliveError` y el worker de BullMQ aparca el job en `delayed` hasta que el latido podría caducar (sin consumir intento). En la siguiente entrega, el run está terminado (se omite), en `QUEUED` por un reintento (se ejecuta) o es un huérfano real (se recupera).
- Si un latido gana la carrera entre la lectura y el `UPDATE` guardado, también se aplaza.

### Tests

- `test/unit/audit.test.ts`: resumen del payload, fila de auditoría (`force_activate`, `409`, tenant inválido) y clasificación de todas las rutas mutantes.
- `test/unit/trace-archive.test.ts` y `test/unit/stall-guard.test.ts`: punteros, rutas fuera del directorio, verificación de un fichero alterado y la decisión del stall-guard.
- `test/integration/audit.test.ts` (PostgreSQL): auditoría de create, activate bloqueado (`409`), force sin motivo (`400`) y con motivo, canario, cierre del optimizador, knowledge, `GET /audit` y los triggers append-only (en transacciones que siempre se deshacen).
- `test/integration/trace-archive.test.ts` (PostgreSQL): simulación, archivado → verificación → aligerado → lectura con puntero → rehidratación verificada, campo no representable que se queda en la BD, idempotencia, fichero ausente y la vía estrecha del trigger.
- `test/integration/recovery-race.test.ts`: re-entrega con latido fresco (el intento sobrevive) y con huérfano real (se recupera o falla sin intentos).

## ContactFinder (destinatario de los borradores)

Rellena **Email to** de las hipótesis validadas con la dirección que la propia empresa publica, citando la fuente. Nunca envía nada y nunca pisa un destinatario puesto por una persona.

- **Dónde engancha.** El EmailDrafter (`draft-email-on-validated`) ejecuta primero el paso de contacto y después el borrador, en el mismo run (`configuration.contact_finder.enabled`). Si el paso falla, el borrador se crea igual con **Email to** vacío.
- **Fase 1, web de la empresa** (`src/contact-finder/`): portada, enlaces del menú que casan con contacto/equipo/aviso legal/quiénes somos y las rutas típicas (`/contacto`, `/contact`, `/aviso-legal`, `/legal`, `/equipo`, `/quienes-somos`, `/about`, `/empresa`). Máximo 6 peticiones y 25 s por empresa, con el mismo guard de salida que `fetch_url`; `render_url` solo si el HTML es un esqueleto JavaScript. Extracción determinista: `mailto:`, texto, ofuscaciones simples, Cloudflare y JSON-LD.
- **Prioridad:** 1) persona con cargo de marketing, gerencia, comercial o compras; 2) buzón de función (`marketing@`, `comercial@`, `ventas@`, `export@`…); 3) genérico (`info@`, `contacto@`, `hola@`); 4) resto del dominio. Nunca `noreply@`, `dpo@`, `rgpd@`, `privacy@`, `baja@` ni direcciones de la lista de supresión (sin lista legible no se propone nada). Una dirección fuera del dominio (un gmail) queda como candidata de prioridad 5 y no se elige nunca. Verificación: sintaxis y registros MX del dominio, sin sondeo SMTP.
- **LLM (rol `triage`)** solo para desempatar candidatos equivalentes; el texto web va en `<<<DATOS_NO_CONFIABLES>>>` y solo se acepta una de las direcciones empatadas.
- **Fase 2, personas y no buzones** (apagada por defecto, `ENRICH_*`; tanda 27): solo hipótesis `VALIDATED` cuya web no publica ninguna dirección **o solo un buzón genérico** (`info@`, `contacto@`, `general@`…; motivo: en dos meses el 76 % de los primeros correos fue a buzones genéricos y hubo 2 interesados de 72 empresas). Un buzón de función (`marketing@`, `eventos@`, `comunicacion@`, `mkt@`, `comercial@`…) o una persona con cargo en la web bastan: no se gasta Hunter. La consulta pide personas: `GET /v2/domain-search?domain=…&type=personal&seniority=senior,executive&department=marketing,communication,executive,management,sales,procurement&limit=10`. Se elige una persona con confianza ≥ 0,7, con cargo o departamento, **con nivel de decisión** (nunca un cargo de apoyo: assistant, administrator/administrativo, intern/becario, receptionist, secretary, coordinador junior; en gerencia, ventas y compras el cargo debe llevar director/a, head, manager, jefe/a, responsable, gerente, CEO, COO, CMO, owner, fundador/a, socio/a, VP o chief; en marketing, comunicación y eventos basta nivel senior o un cargo de marketing; si no queda nadie válido se mantiene el genérico), del dominio de la empresa, con MX y fuera de la supresión, por prioridad de cargo: marketing/comunicación/eventos > gerencia/dirección > comercial/ventas > compras. Si la hay, **Email to** es esa persona (y su Persona nativa con nombre y cargo) y el genérico queda como «Alternativa» en el Research; si no, el genérico como antes. El borrador saluda por el nombre («Hola, {nombre}:») cuando el contacto elegido es una persona.
- **Escritura:** `set_hypothesis_recipient` escribe solo `emailTo` y solo si está vacío y el borrador no está `READY`, `SENDING` ni `SENT`. Cada búsqueda deja un Research `CONTACT_DISCOVERY` «Contacto — <empresa>» o «Sin contacto público — <empresa>» con los candidatos, la URL exacta de cada uno, los descartados y el porqué del elegido.
- **Backfill** de las hipótesis `VALIDATED` ya existentes sin **Email to** (filtradas por `tenantId`): `pnpm contacts:backfill [--limit=25] [--force] [--dry-run]` o `POST /contacts/backfill` (auditada como `contact.backfill`). Encola un run del agente ContactFinder (tarea MANUAL `find-contact`) por hipótesis. Es idempotente: omite las que ya tienen destinatario, un borrador de una persona o un Research de contacto.
- **Mejora de los borradores pendientes** (tanda 27): `pnpm contacts:upgrade-generic [--apply] [--limit 10]`. Sin `--apply` es una simulación: lista las hipótesis `VALIDATED` con borrador **`DRAFT`** (nunca `READY`, `SENDING` ni `SENT`) cuyo **Email to** es un buzón genérico que **puso el propio sistema** (su Research de contacto lo registra como elegido y escrito), las que tienen un genérico puesto por una persona (no se tocan, se listan) y el presupuesto (lee `/v2/account`, que no gasta búsquedas). No busca ni escribe nada. Con `--apply` repite la búsqueda con la fase 2 dentro del presupuesto; si encuentra una persona, y justo antes de escribir el borrador sigue `DRAFT` con el mismo destinatario, cambia **Email to**, cambia el saludo genérico «Hola:» / «Hola, equipo de X:» por «Hola, {nombre}:» (cualquier otro saludo se deja y se informa), crea o completa la Persona, deja un Research nuevo «Contacto (persona) — <empresa>» con el genérico como alternativa y una fila de `audit_log` `contact.upgrade_generic`. Al agotarse el presupuesto se para: el resto queda pendiente. No borra ni envía nada.
- **Personas nativas (tanda 19).** Antes del Research, el elegido y los candidatos de prioridad 1 con **nombre de persona** publicado se escriben como Persona de Twenty (`upsert_person`, máximo 3 por búsqueda): nombre y apellidos, `emails.primaryEmail`, `jobTitle` (el cargo publicado) y `companyId`. Solo buzones personales, del dominio, con MX y fuera de la supresión; en fase 2, solo con confianza ≥ 0,7 **y** cargo. `info@`/`comercial@` nunca crean Persona. El Research las referencia (`structuredResult.people[]`, `chosen.person_id` y la línea «Persona en Twenty: <id>»). **Email to** sigue igual. Consulta [Personas y Oportunidades nativas](#personas-y-oportunidades-nativas-de-twenty).

### Presupuesto de Hunter (tanda 27)

Plan Free: 50 búsquedas (`domain-search`) por ciclo. El ciclo **no** es el mes natural: se renueva en el `reset_date` de la cuenta (hoy, el 16 de cada mes). La fuente de verdad es Hunter:

1. Antes de buscar, el runtime lee `GET /v2/account` (gratis, no consume búsquedas): `reset_date` y `requests.searches.{used, available}`. Lo lee una vez por ejecución y después resta 1 por cada consulta. Si quedan `ENRICH_RESERVE_SEARCHES` (5) o menos, no busca: el resultado dice `enrich_budget_exhausted` y el borrador sigue con el genérico.
2. Topes propios, contados en `audit_log` (acción `contact.enrich_lookup`, una fila por consulta lanzada, escrita **antes** de llamar a Hunter con un bloqueo `pg_advisory_xact_lock` para que dos workers no gasten la misma búsqueda; solo dominio, ids de hipótesis y de ejecución): `ENRICH_MAX_LOOKUPS_PER_DAY` por día local de Madrid y `ENRICH_MAX_LOOKUPS_PER_CYCLE` (45) desde el inicio del ciclo de Hunter (el mismo día del mes anterior al `reset_date`). Sobreviven a reinicios.
3. Si `/v2/account` falla: modo prudente, solo el tope diario y como máximo 2 consultas por ejecución.
4. Sin base de datos registrada (`registerEnrichDb`, la hace `main.ts`) el proveedor real no se consulta (`ENRICH_BUDGET_UNAVAILABLE`). El stub cuenta en memoria y simula `/v2/account` (50 búsquedas, renovación el 16).

Hunter solo cuenta una búsqueda si devuelve algún resultado; el runtime cuenta todas las lanzadas (margen a favor).

## Personas y Oportunidades nativas de Twenty

Desde la tanda 19 el runtime usa los objetos **estándar** de Twenty (no necesitan la App): `person` (timeline y asociación automática de correos por dirección), `opportunity` (embudo kanban por `stage`) y `task`. Código en [src/crm/](src/crm/).

Formas verificadas en solo lectura contra el Twenty vivo (`GET /rest/people`, `/rest/opportunities`, `/rest/tasks`, `/rest/taskTargets` y `GET /rest/open-api/core`; la API de metadatos REST responde `403` con la key del runtime):

| Objeto | Campos que usa el runtime |
|---|---|
| `person` | `name { firstName, lastName }`, `emails { primaryEmail, additionalEmails }`, `jobTitle`, `companyId`. Un texto vacío se guarda como `''` |
| `opportunity` | `name`, `stage` (SELECT, opciones en orden: `NEW`, `SCREENING`, `MEETING`, `PROPOSAL`, `CUSTOMER`), `amount { amountMicros, currencyCode }` (se deja vacío), `closeDate`, `companyId`, `pointOfContactId`, `ownerId` |
| `task` | `title`, `bodyV2 { markdown }`, `dueAt`, `status` (`TODO`, `IN_PROGRESS`, `DONE`), `assigneeId` |
| `taskTarget` | `taskId` + una columna por objeto: `targetCompanyId`, `targetPersonId`, `targetOpportunityId`, `targetCommercialHypothesisId`... |

- **Personas:** desde el ContactFinder y desde el remitente de una respuesta `INTERESADO`/`PREGUNTA`. Dedupe por email antes de crear (y, si Twenty rechaza un duplicado por carrera, se adopta el ganador). Nunca se pisa un dato existente: solo se rellenan nombre, cargo o empresa vacíos. Un buzón genérico, de función o de rol no es una persona.
- **Oportunidades, solo por promoción, nunca por volcado:** una respuesta `INTERESADO` del triaje o una persona con `POST /opportunities/promote`. Las hipótesis sin tracción nunca generan Oportunidad y no cambian de forma. Una por empresa mientras esté abierta (una etapa de cierre, `CUSTOMER`, `WON`, `LOST`, `CLOSED*`..., la cierra). La etapa de entrada es la primera opción real del select `stage` (caché de 10 minutos; si no se puede leer, el orden por defecto y `stage_source: "default"`).
- **`POST /opportunities/promote`** `{ hypothesis_id, by? }` (cabecera `x-tenant-id`): lee la hipótesis con filtro de tenant (otro tenant o inexistente: `404`; `REJECTED` o sin empresa: `409`), toma como punto de contacto el decisor de la hipótesis o la Persona de su **Email to** si es un buzón personal (la crea o la completa; un genérico no da punto de contacto) y abre o reutiliza la Oportunidad de la empresa. `201` si la crea (con `event_id` de `opportunity.created`, `origin: "manual"`), `200` si reutiliza. `503` sin Twenty, `502` si Twenty falla. Auditada como `opportunity.promote` (también los rechazos).
- **Tareas «Responder a … 📬» y «Cerrar reunión con … 📅»:** las crea el triaje ([Triaje del buzón](#acciones)) con `upsertReplyTask` (`src/crm/reply-task.ts`), que desde la tanda 25 se apoya en el helper genérico `createCrmTask`: un único sitio decide si la Task ya existe.
- **Sin `tenantId`:** Person, Opportunity y Task son objetos estándar sin ese campo (límite de la tanda 16, [Limitaciones](#limitaciones)). No se añade desde el runtime.
- **Permisos de la key:** el rol «Agent runtime» lee estos objetos (verificado). La escritura sobre `people`, `opportunities`, `tasks` y `taskTargets` no se ha probado en vivo: si el rol se definió objeto a objeto, hay que darle escritura en ellos (sin borrado).

## Pendiente

- Seguimiento v2: hilo de email por hipótesis (borrador del segundo email sin pisar los campos del primero, que lee el workflow de envío), festivos en el cálculo de días laborables y cortar también por una Oportunidad creada a mano. Hoy el seguimiento es una tarea con guion (consulta [Seguimiento de envíos sin respuesta](#seguimiento-de-envíos-sin-respuesta-tanda-21)).
- Triggers `DEPENDENCY` y `CONDITION` (hoy no registran nada).
- Columna `trigger` (`SCHEDULE`, `MANUAL`...) en `task_runs` para distinguir el origen de cada run (LLD v0.2, AC-04).
- Exponer `EntityLocks` a las tools (el helper está listo en `RunProcessor.locks`).
- Política de catch-up si el scheduler estuvo parado: resuelta en la tanda 16 con `CATCHUP_MAX_SLOTS` y `CATCHUP_MAX_AGE_MS` (consulta [Catch-up tras una parada](#catch-up-tras-una-parada)). Los `ONCE` vencidos que nunca se dispararon siguen ejecutándose al registrarse, sin límite de antigüedad.
- Tools pendientes del registro del MVP-0: `search_web` (hoy la búsqueda es el grounding de Gemini, un paso `MODEL`; el LLD prevé fuentes ligadas a pasos `TOOL`), `create_activity` y las del Catalog Service.
- Modo scout: cada ficha renderizada tarda unos 10-12 s (2 a la vez). Con muchos relevantes, el presupuesto de tiempo deja sin dominio a los de menor confianza. La API JSON de la ficha (Feria Valencia: `/api/exhibitor/get?exhiid=`) podría dar la web sin renderizar la ficha. El agente no recibe el timeout de su tarea: `time_budget_ms` se configura aparte.
- Integrar `pxos-renderer` en `deployments/docker-compose.yml` (fragmento en `services/renderer/docker-compose.renderer.yml`) y, opcionalmente, el perfil seccomp de Playwright para el sandbox de Chromium.
- `GeminiProvider.stream()` no es incremental: devuelve la respuesta completa en un solo fragmento.
- Validación de URL en campos de texto libre contra las fuentes del trace (LLD v0.2 sección 10.4, punto 4) en el modo directo: el modo scout ya la aplica con su `SourceLedger`.
- Eventos aún no emitidos: `task.failed` cuando el reconciliador cierra un huérfano, cancelaciones y `signal.detected`.
- Borradores de email: disparar también con `EDITED` (necesita una segunda tarea o un operador OR en el filtro), plantillas por sector y registro de si el comercial envió el borrador. Entrada de eventos externos (Twenty, n8n) por HTTP y entrega a n8n por webhook.
- Harness, memoria y verificador reales; promote, rollback y evaluate. Skills: versionadas en BD (MVP-1) con experimentos y Release Gate (MVP-2); falta el optimizador automático, `workflow` y `optimization_budget` del LLD §6.3 y la comprobación del `content_hash` al cargar.
- Borradores de email: disparar también con `EDITED` (necesita una segunda tarea o un operador OR en el filtro), plantillas por sector y registro de si el comercial envió el borrador. (Hecho: la entrada de eventos externos por HTTP y la entrega a n8n por webhook, consulta [Eventos externos](#eventos-externos).)
- Harness, skills, memoria y verificador reales; promote, rollback y evaluate.
- Export de los contratos zod a JSON Schema versionado en `schemas/`.
- Experiments: criterio de latencia. Desde la tanda 13 el Release Gate tiene en cuenta la revalidación más reciente (`REFUTED` bloquea, `CONFIRMED` pasa con `revalidated: true`); la revalidación en sí sigue siendo manual (ver [Revalidación de los PASS_FORM](#revalidación-de-los-pass_form)). Los overrides quedan desde la tanda 12 en `audit_log` como `*.force_activate`, además del log del proceso y la respuesta. El runner para harness existe desde la tanda 11 ([Experimentos de harness](#experimentos-de-harness)).
- Métricas: AC-17 y AC-18 piden hipótesis `HOT`, pero el resumen de ejecución solo cuenta hipótesis creadas; falta el desglose por prioridad (en Twenty o en `output.counters`). El dashboard oculta por defecto los agentes `ARCHIVED` (los de prueba se archivan con `pnpm cleanup:archive-test-agents`); `include_archived=true` los muestra.
