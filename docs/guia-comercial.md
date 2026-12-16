# Guía del equipo comercial

Esta guía explica cómo trabajar cada día con PubliEXPE Commercial OS desde Twenty, sin necesidad de conocimientos técnicos. En unos 10 minutos al día revisas las hipótesis que el sistema ha preparado para ti, decides cuáles merecen tu tiempo y despachas tu bandeja de **Tareas**.

El sistema propone; tú decides. El sistema nunca contacta con nadie por su cuenta: todo envío lo lanzas tú.

Desde la tanda 19, el trabajo se reparte entre las pestañas nativas de Twenty en lugar de acumularse en notas: lo que te toca hacer está en **Tareas**, las personas de contacto en **Personas** (con su historial de correos) y los tratos con interés real en **Oportunidades**. El mapa completo está en [Twenty nativo](twenty-nativo.md).

## Contenido

1. [Qué hace el sistema por ti](#qué-hace-el-sistema-por-ti)
1. [Señales de feria: tu cola de decisión](#señales-de-feria-tu-cola-de-decisión)
1. [Dónde mirar en Twenty](#dónde-mirar-en-twenty)
1. [Tu bandeja: las Tareas](#tu-bandeja-las-tareas)
1. [Cómo leer una hipótesis](#cómo-leer-una-hipótesis)
1. [Tu rutina diaria de 10 minutos](#tu-rutina-diaria-de-10-minutos)
1. [Cuando validas, el sistema busca el contacto](#cuando-validas-el-sistema-busca-el-contacto)
1. [Personas y oportunidades](#personas-y-oportunidades)
1. [Borradores de email](#borradores-de-email)
1. [Respuestas de los clientes](#respuestas-de-los-clientes)
1. [Seguimiento de lo que has enviado](#seguimiento-de-lo-que-has-enviado)
1. [Responder y cerrar reuniones](#responder-y-cerrar-reuniones)
1. [Estados: cuándo usar cada uno](#estados-cuándo-usar-cada-uno)
1. [Por qué tu feedback importa](#por-qué-tu-feedback-importa)
1. [Preguntas frecuentes](#preguntas-frecuentes)

## Qué hace el sistema por ti

El sistema es un equipo de agentes automáticos que prepara el trabajo de prospección y deja el resultado en Twenty. Tú no ejecutas nada: abres Twenty y el trabajo ya está hecho.

### Los lunes a las 07:30: busca ferias nuevas

> **Activo desde el 2026-10-07.** La primera ejecución automática es el lunes siguiente a las 07:30.

Cada lunes, el sistema busca ferias y eventos reales relevantes para PubliEXPE y deja en **Commercial OS → Signals** una **señal por cada feria descubierta**, en estado `NEW`, con su fecha y su fuente. No crea señales de ferias demasiado próximas ni demasiado lejanas ([por qué](#qué-ferias-calificar-las-del-próximo-trimestre)). Es tu cola de decisión: consulta [qué hacer con ella](#señales-de-feria-tu-cola-de-decisión). El lunes ya no es la única vía por la que llega material nuevo: lo que desencadena el trabajo sobre una feria es que tú la califiques, no el calendario.

La ejecución tiene un límite de 20 minutos: si algo es muy grande, el resumen de la ejecución (*Agent run*) sale como `Partial` e indica en qué fase se cortó. Lo ya hecho se guarda igualmente.

> **Novedad (tanda 21):** el lunes el sistema ya no mira solo alimentación y bebidas: recorre **seis sectores** (alimentación y bebidas, horeca y food service, farmacia y salud, cosmética y belleza, franquicias y retail, industria y packaging). Las **señales de empresa** se probaron dos semanas y se apagaron el 2026-11-03 (todas acabaron descartadas); tu cola de `New` trae ferias de los seis sectores.

### Cuando calificas una feria: al momento

Cuando pones una señal en `QUALIFIED` y la feria queda dentro del [plazo que necesita el merchandising](#qué-ferias-calificar-las-del-próximo-trimestre) (de 2 a 6 meses vista), el agente **Prospector** investiga esa feria de inmediato: analiza sus expositores y, para cada uno, decide si PubliEXPE puede venderle merchandising con motivo de ese evento. Para cada expositor con encaje:

- Localiza o crea la **empresa** en Twenty.
- Registra una **señal** (*Signal*) del expositor: el hecho que justifica el contacto, por ejemplo "expone en Expo Alimentaria el 24 de noviembre". Nace en estado `NEW`.
- Redacta una **hipótesis** (*Hypothesis*): qué podría necesitar la empresa, por qué ahora, cuántas unidades, qué presupuesto y qué productos encajan. Nace en estado `PROPOSED`, a la espera de tu revisión.

Al terminar, deja un **resumen de la ejecución** (*Agent run*) con lo que ha hecho y lo que ha costado.

El sistema solo registra hipótesis con una confianza igual o superior a 0,50. Los expositores dudosos o sin encaje no llegan a Twenty.

### Cada mañana a las 08:00: sigue con tus ferias calificadas

La tarea diaria reparte su presupuesto entre **todas las ferias que tienes en `QUALIFIED`, siguen vigentes y quedan dentro del plazo de trabajo** (de 2 a 6 meses vista), empezando cada día por la que menos se ha trabajado. Así, una feria calificada sigue dando hipótesis nuevas los días siguientes sin que tengas que hacer nada más.

- **Si no tienes ninguna feria calificada en plazo, no hace nada**: el resumen de la ejecución sale como `Skipped`, a coste 0. No es un fallo.
- **Las hipótesis `Proposed` de ferias que ya quedan a menos de 45 días las pasa a `Expired`.** No cuentan como feedback tuyo. Las `Validated` no se tocan nunca.
- Cuando la fecha de una feria pasa, su señal cambia sola a `EXPIRED` y sale del reparto. Es lo único que el sistema cambia por su cuenta en una señal.

> **Nota:** la tarea diaria ya no trabaja con una lista fija de expositores de demostración. Si todavía ves registros cuyo dominio termina en `.example`, son de demostración de cuando existía esa lista: ignóralos o recházalos.

### Más hipótesis nuevas cuando se desbloquean expositores sin web

Muchas ferias publican a sus expositores solo por nombre, sin web, y hasta ahora el sistema los descartaba porque sin web no podía evaluarlos. Ahora intenta **encontrar la web oficial de cada uno** antes de descartarlo, y la comprueba contra la propia portada de la empresa; si no está seguro, la deja sin resolver en lugar de adivinar.

Qué notarás: en **Commercial OS → Hypotheses** aparecerán más hipótesis `Proposed` de las ferias que ya tenías calificadas, sobre todo las de catálogos grandes (Anuga, Madrid Fusión, BWW), repartidas en varios días porque el sistema resuelve un número limitado de webs por ejecución. **Tu trabajo no cambia**: validas, editas o rechazas como siempre. Las empresas nacen con su web ya verificada y con la fuente de la comprobación registrada, y el sistema sigue sin enviar nada por su cuenta.

> **Nota:** si una empresa que esperabas no aparece, puede ser que su web no se haya podido confirmar (nombre muy genérico, varias empresas con el mismo nombre o sin web propia). Es intencionado: el sistema prefiere no proponerla a proponerte una empresa equivocada. Más detalle en [Resolver de Dominios](resolver-dominios.md).

### Lo que el sistema no hace

- **No envía emails ni mensajes por su cuenta.** Un correo solo sale cuando tú revisas el borrador y pulsas el envío. Tampoco envía un segundo correo de recordatorio a quien no contesta: te avisa con una [tarea de seguimiento](#seguimiento-de-lo-que-has-enviado) y decides tú.
- **No contacta con decisores.** Busca una dirección de contacto publicada por la empresa, la deja en **Email to** y, si la web publica una persona con nombre y cargo, la crea en **Personas**; pero elegir a quién escribir y cuándo es cosa tuya.
- **No mueve las oportunidades por el pipeline ni crea presupuestos.** Solo crea la oportunidad cuando [alguien responde con interés](#personas-y-oportunidades) o cuando tú lo pides; el avance de etapas es tuyo.
- **No califica ni descarta ferias por ti.** Solo las pasa a `EXPIRED` cuando su fecha ya ha pasado.
- **No borra nada.**

Cuando validas una hipótesis, el sistema [busca el contacto](#cuando-validas-el-sistema-busca-el-contacto) de la empresa y prepara un **borrador de email**, pero nunca lo envía: los revisas y los envías tú, con un clic desde Twenty o a mano desde tu correo. Consulta [Borradores de email](#borradores-de-email). También clasifica las respuestas que llegan al buzón y te deja una **tarea** con las que piden tu atención, sin responder nunca por ti. Consulta [Respuestas de los clientes](#respuestas-de-los-clientes).

## Señales de feria: tu cola de decisión

Una **señal** es un hecho que justifica un contacto. Las que más te importan son las **señales de feria**: cada lunes el sistema busca ferias y eventos del sector y deja una por feria en **Commercial OS → Signals**, en estado `NEW`. Con ellas decides **en qué ferias quieres que el sistema trabaje**: el sistema propone las ferias y tú eliges.

### Estados de una señal

| Estado | Qué significa | Quién lo pone |
|---|---|---|
| `NEW` | Feria descubierta, todavía sin decidir. | El sistema |
| `REVIEWING` | La estás mirando. Es opcional y no hace que ocurra nada. | Tú |
| `QUALIFIED` | **Trabájala.** Es una feria que merece la pena. | Tú |
| `DISCARDED` | **Ya no.** No te interesa. | Tú |
| `EXPIRED` | La fecha de la feria ya pasó. | Solo el sistema |

### El gesto clave

- **Calificar** (`QUALIFIED`): si la feria es del próximo trimestre, el agente la investiga **al momento** y, además, la mantiene en el reparto de cada mañana mientras siga vigente. Las hipótesis llegan a **Hypotheses** como siempre, en `Proposed`. Si la feria queda fuera de plazo, [verás una tarea ⏳](#qué-ferias-calificar-las-del-próximo-trimestre) y no se trabajará todavía.
- **Descartar** (`DISCARDED`): el sistema no vuelve a tocar esa feria.
- **Dejar en `NEW`**: no pasa nada. Una feria sin decidir no consume presupuesto.

Para calificar, abre la señal en **Commercial OS → Signals** y cambia el campo **Status** a `Qualified`. No hay ningún botón adicional.

> **Importante:** calificar tiene coste: el agente usa un modelo de pago por uso sobre los expositores de esa feria. Califica las ferias que de verdad te interesen. Si ya has sacado de una feria lo que querías, **descártala** para que deje de recibir presupuesto cada día.

### Qué ferias calificar: las del próximo trimestre

**Califica ferias que se celebren dentro de 2 a 6 meses** (en concreto, entre 45 y 210 días desde hoy). El motivo es comercial: el merchandising necesita plazo. Entre las muestras, las pruebas de marcaje y la producción, un pedido no se puede servir para una feria que está a las puertas. Una feria de la semana que viene no es una oportunidad: es una puerta cerrada, aunque el expositor encaje de maravilla.

Qué verás si calificas fuera de ese plazo:

| La feria queda... | Qué pasa | Qué haces |
|---|---|---|
| **Demasiado cerca** (menos de 45 días) | Verás una **tarea ⏳** en tu bandeja que explica los días que faltan. La señal sigue en `Qualified`, pero no se trabajará. Cuando pase la fecha, cambia sola a `Expired`. | Nada. Puedes descartar la señal si no quieres tenerla pendiente y cerrar la tarea. |
| **Demasiado lejana** (más de 210 días) | Verás la misma tarea ⏳. La señal sigue en `Qualified` y **se queda esperando su momento**: el día en que la feria entre en plazo, entra sola en el reparto de la mañana. | Nada. No hace falta volver a calificarla. |
| **Sin fecha** | También recibes la tarea ⏳: el sistema no puede saber si está en plazo. | Pon la fecha en la señal o descártala. |

La tarea ⏳ no es un fallo: es el sistema diciéndote «te he hecho caso, pero ahora no toca». Si no quieres que una feria lejana te quede pendiente, descártala.

El lunes, el sistema ya no te deja en la cola ferias demasiado próximas ni demasiado lejanas: la cola de `New` son, en su mayoría, ferias del próximo trimestre.

### Señales de empresa: apertura, financiación y aniversario (APAGADAS desde el 2026-11-03)

> **Señales de empresa: APAGADAS desde el 2026-11-03.** Tras dos lotes semanales con todos los tipos descartados por el comercial (aperturas el 2026-10-26; aniversarios y financiación el 2026-11-03), el scout vuelve a ser **solo de ferias** (`company_signals: false` en la tarea del seed). Las señales de empresa ya creadas siguen su ciclo normal hasta caducar, y todo el circuito (tipado, calificación, prospección directa) sigue en el código: reactivarlo es un cambio de seed, no de código.

Además de ferias, desde la tanda 21 el sistema deja en tu cola **señales de empresa**: noticias que dicen que una empresa concreta está en un buen momento para el merchandising.

> **Tipo retirado: apertura (desde el 2026-10-26).** El sistema ya no busca aperturas. Motivo: feedback comercial del 2026-10-26: las noticias de apertura llegan tarde (la tienda ya ha abierto) y no son nicho. Las aperturas que ya tienes en la cola siguen su ciclo normal: puedes calificarlas (se prospectan igual) o descartarlas, y si no haces nada caducan solas a los 120 días de la noticia. 

> **Tipo retirado: aniversario (desde el 2026-11-03).** El sistema ya no busca aniversarios. Motivo: feedback comercial del 2026-11-03: el scout traía aniversarios con fecha ya pasada, sin motivo de compra actual. Los aniversarios que ya tienes en la cola siguen su ciclo normal, igual que las aperturas. Hoy el lunes solo trae **rondas de financiación**, y solo de noticias del último mes.

| Tipo | Cómo lo reconoces | Qué significa |
|---|---|---|
| **Apertura** (retirado el 2026-10-26) | El nombre acaba en «— apertura» | La empresa abre (o va a abrir) un local, una fábrica o una sede. Ya no se crean nuevas: feedback comercial del 2026-10-26: las noticias de apertura llegan tarde (la tienda ya ha abierto) y no son nicho |
| **Financiación** | El nombre acaba en «— financiación» | La empresa ha cerrado una ronda de financiación |
| **Aniversario** (retirado el 2026-11-03) | El nombre acaba en «— aniversario» | La empresa cumple un aniversario redondo. Ya no se crean nuevas: el scout traía aniversarios con fecha ya pasada |

El nombre tiene el formato «Empresa: qué pasó — financiación» (las aperturas y aniversarios anteriores a su retirada acaban en «— apertura» o «— aniversario»).

**Las calificas igual que una feria.** Abre la señal en **Commercial OS → Signals**, comprueba la noticia con su enlace y cambia **Status** a `Qualified` o `Discarded`. Lo que cambia es lo que ocurre después:

- **No investiga una feria, sino a esa empresa.** El agente prospecta directamente a la empresa de la señal y te deja una hipótesis en `Proposed`, con el motivo y la fecha de la noticia como arranque, garantizado por código, de la razón del momento (**Why now**). Si la noticia no trae la web de la empresa, el sistema intenta [encontrarla y verificarla](resolver-dominios.md); si no está seguro, no propone nada en lugar de adivinar.
- **No hay «plazo de 2 a 6 meses».** Esa regla es de ferias. En una señal de empresa manda la frescura: solo se crean con noticias del último mes (30 días; antes del 2026-11-03 eran 60) y con la fuente comprobada por el sistema.
- **Caducan solas a los 120 días.** Si no la has calificado, la señal pasa sola a `Expired` cuando han pasado 120 días desde la noticia: una noticia vieja ya no es un buen motivo para escribir.
- **Sigue siendo tu decisión.** El sistema no califica por ti y no envía nada. Validar una hipótesis de empresa, buscar el contacto y revisar el borrador funciona como en cualquier otra.

> **Importante:** calificar una señal de empresa tiene coste, aunque menor que el de una feria con catálogo: el agente usa un modelo de pago por uso para evaluar a esa empresa. Califica las noticias que de verdad te cuadren. El coste es del orden de céntimos por señal (una sola empresa; el dato medido se anotará tras los primeros estrenos).

### Dónde las ves

En **Commercial OS → Signals**, con la vista **Señales · Cola**: un tablero con una columna por estado. La columna `New` es tu cola de decisión y `Qualified`, las ferias que el sistema está trabajando; arrastra la tarjeta de una columna a otra para calificar o descartar. Cada señal lleva la fecha de la feria y el enlace a su fuente, para que decidas con datos.

### Lo que no cambia

Las **hipótesis** siguen llegando como siempre: en **Commercial OS → Hypotheses**, estado `Proposed`, y las validas, editas o rechazas con tu rutina diaria. Validar una hipótesis sigue sin enviar nada. Tampoco cambian los borradores ni el envío de email.

> **Nota:** las señales antiguas por expositor (una por empresa, de antes de este ciclo) siguen ahí, pero cambiarles el estado no pone nada en marcha: lo que dispara el trabajo es calificar la **señal de la feria**.

El detalle técnico del ciclo está en [Prospección guiada por señales](prospeccion-por-senales.md).

## Dónde mirar en Twenty

Abre Twenty (`http://localhost:3020` en el entorno local). Tu trabajo está repartido entre dos zonas de la barra lateral: la carpeta **Commercial OS**, con lo que propone el sistema, y las pestañas nativas de Twenty, con lo que es tuyo.

### Carpeta Commercial OS: lo que propone el sistema

| Entrada | Qué es | Quién la escribe | Qué haces tú |
|---|---|---|---|
| **Commercial OS → Signals** | Hechos que justifican un contacto. Las ferias que se descubren cada lunes son tu cola de decisión. | El sistema las crea; tú las calificas | **Calificar o descartar las ferias nuevas.** Consulta [Señales de feria](#señales-de-feria-tu-cola-de-decisión). |
| **Commercial OS → Research** | Investigación de apoyo sobre una empresa o señal, incluidos los contactos encontrados con su fuente. | El sistema | Consultarla al preparar un contacto: el Prospector la rellena con hechos observados y sus fuentes. |
| **Commercial OS → Hypotheses** | Las propuestas comerciales: qué vender, a quién y por qué ahora. | El sistema | **Validarlas, editarlas o rechazarlas.** |
| **Commercial OS → Agent runs** | Un resumen por cada ejecución del sistema: qué hizo, si fue bien y cuánto costó. | El sistema | Solo lectura. Sirve para saber si hoy se ha ejecutado todo. |

### Pestañas nativas de Twenty: lo que es tuyo

| Pestaña | Qué hay | Qué haces tú |
|---|---|---|
| **Tareas** | Todo lo que te toca hacer, con fecha: responder a un interesado, revisar una alerta. Ver [Tu bandeja](#tu-bandeja-las-tareas). | **Despacharlas. Es tu tarea diaria.** |
| **Personas** | Las personas de contacto que el sistema encuentra en las webs de las empresas y los remitentes que te responden, con su cargo y el historial de correos. | Consultarlas antes de escribir; crear o corregir las que conozcas. |
| **Oportunidades** | Los tratos con interés real, en un tablero por etapa. Ver [Personas y oportunidades](#personas-y-oportunidades). | Mover cada una por el pipeline según avance. |
| **Empresas** | La ficha de cada cuenta, con todo lo relacionado. | Consultarla para tener el contexto en un solo sitio. |

### Vistas de fábrica

La App trae cinco vistas pensadas para el trabajo diario. Las cuatro primeras existen cuando se ha [sincronizado la App](runbook-local.md#sincronizar-las-vistas-de-fábrica) tras la tanda 19, y la quinta, tras la tanda 21 ([qué añade](runbook-local.md#qué-añade-la-sincronización-de-la-tanda-21)); si todavía no las ves, usa las listas normales de cada pestaña.

| Vista | Qué muestra |
|---|---|
| **Señales · Cola** | Tablero de señales por estado. Tu cola de decisión está en `New`. |
| **Hipótesis · Por estado** | Tablero de hipótesis con una columna por estado (`Proposed`, `Validated`, `Rejected`, `Expired`). Tu trabajo está en `Proposed`. Sustituye a la vista **By status**. |
| **Hipótesis · Envíos** | Tablero de hipótesis con una columna por **Email status** (`Draft`, `Reviewed`, `Sending`, `Sent`). Es tu tablero de envíos: qué está por revisar, qué se está enviando y qué ya salió. Ver [Seguimiento](#seguimiento-de-lo-que-has-enviado). |
| **Oportunidades · Pipeline** | Tablero de oportunidades por etapa. |
| **Tareas · Bandeja** | Tablero de tareas por estado (*To do*, *In progress*, *Done*). |

Cambia de vista desde el selector de la parte superior de la lista. En **Signals** sigue disponible la vista **Recent signals** para ver primero las detectadas más recientemente.

### Cómo se relacionan

Cada **hipótesis** está enlazada a una **empresa** y a la **señal** que la originó. Desde la ficha de una empresa de Twenty ves también sus personas, oportunidades, tareas, señales, hipótesis y ejecuciones. Úsala para tener todo el contexto de una cuenta en un solo sitio.

> **Nota:** en **Agent runs** no puedes crear ni editar registros. Es intencionado: son el registro de lo que hizo el sistema.

## Tu bandeja: las Tareas

Las alertas que piden una acción ya no se quedan enterradas en notas: el sistema las convierte en **tareas con fecha** en la pestaña **Tareas** de Twenty. Abre la vista **Tareas · Bandeja**, trabaja primero las que vencen antes y márcalas como hechas (*Done*) al terminar.

| Tarea | Cuándo aparece | Fecha | Qué haces |
|---|---|---|---|
| **📬 Responder a…** | Alguien ha contestado a tu correo con interés (o con una pregunta) | La que fija el sistema al crearla | Desde la tanda 22 trae un **borrador de respuesta** en el cuerpo: revísalo, responde desde tu correo y márcala como hecha. Es la más importante |
| **📅 Cerrar reunión con {empresa}** | El cliente ya propone o acepta una reunión (tanda 22) | La que fija el sistema | Confirma la fecha con el borrador del cuerpo y crea la reunión en tu calendario invitando al cliente. Ver [Responder y cerrar reuniones](#responder-y-cerrar-reuniones) |
| **🧾 Preparar reunión con {empresa}** | El sistema detecta tu reunión en el calendario (tanda 22) | El día anterior a la reunión | Repasa la hipótesis y la conversación antes de la reunión |
| **⚠️ Revalidación fallida** | Una versión de skill en uso ha dado peor resultado al medirla con tus veredictos | +1 día | Avisa al equipo técnico: decide si se revierte. Tú no tienes que hacer nada más |
| **Propuesta de promoción** | El optimizador propone una skill mejor y ha pasado el Release Gate | +3 días | Avisa al equipo técnico para que la revise. Si no se hace nada, no pasa nada |
| **Seguimiento 1 — {empresa} 🔔** y **Seguimiento 2 — {empresa} 🔔** (tanda 23) | Han pasado 5 días laborables desde el último correo que **enviaste** a esa empresa y no ha respondido (ni está en la lista de supresión) | El mismo día en que se crea | Trae un **borrador** en el mismo hilo: revísalo, envíalo desde tu correo (o llama, o déjalo) y márcala como hecha. **El sistema no envía nada**. Ver [Seguimiento](#seguimiento-de-lo-que-has-enviado). Antes de la tanda 23 se llamaba «🔔 Seguimiento — {empresa}» y traía un guion |
| **⏳ Fuera de ventana / sin fecha** | Has calificado una feria demasiado cercana, demasiado lejana o sin fecha | La que fija el sistema | Nada urgente: [qué ferias calificar](#qué-ferias-calificar-las-del-próximo-trimestre) |
| **⚠️ Catálogo no disponible** | El catálogo de productos no respondió | Como máximo una al día | Nada: las hipótesis de ese día llevan familias genéricas. Avisa al equipo técnico si se repite varios días |

> **Importante:** el sistema **nunca cierra ni borra tus tareas**. Una tarea sin cerrar es una tarea pendiente: lo que ves en la columna *To do* es lo que te queda por hacer.

Qué **no** son tareas:

- La **lista de supresión** sigue siendo una nota: es un libro donde solo se añaden líneas ([cómo se usa](#lista-de-supresión-qué-haces-antes-de-enviar)).
- Las notas **📬 Respuesta recibida** (con el extracto del mensaje) y **⚠️ Rebote** siguen siendo notas informativas en la empresa.
- La investigación de apoyo vive en **Research**.

## Cómo leer una hipótesis

Abre una hipótesis desde **Commercial OS → Hypotheses** para ver todos sus campos. Esto es lo que significa cada uno.

| Campo en Twenty | Qué significa para ti |
|---|---|
| **Hypothesis** | El titular: `{empresa} — {evento}`. Por ejemplo, "Conservas Marineras del Cantábrico — Expo Alimentaria Ibérica 2026". |
| **Company** | La empresa a la que se refiere. |
| **Signal** | La señal que originó la hipótesis. Ábrela para ver el evento y su fuente. |
| **Need** | La necesidad concreta de merchandising: qué necesita y para qué. Es la idea central de la hipótesis. |
| **Why now** | Por qué es buen momento: cita el evento, su fecha y el diferencial de PubliEXPE que más ayuda (por ejemplo, el taller propio si el plazo es corto). |
| **Quantity min** / **Quantity max** | Horquilla de unidades totales estimadas. Es una estimación del sistema, no un pedido. |
| **Budget min** / **Budget max** | Horquilla de presupuesto en euros, **sin IVA**. Es una estimación para orientarte, no un presupuesto. |
| **Recommended products** | Familias de producto que encajan (bolsas, bolígrafos, botellas, lanyards, textil...). Son genéricas: todavía no hay catálogo conectado, así que no verás referencias ni SKU. |
| **Timing** | Cuándo conviene actuar. Ver tabla siguiente. |
| **Confidence** | Cuánto se fía el sistema de la hipótesis, de 0 a 1. Ver [más abajo](#cómo-interpretar-la-confianza). |
| **Evidence** | Los datos en que se apoya la hipótesis: afirmaciones y, cuando existe, el enlace a la fuente. Compruébalas si vas a actuar. |
| **Decision maker** | La persona de contacto recomendada. El sistema **no la rellena**: la eliges tú. Si la web de la empresa publica personas, las encontrarás ya creadas en **Personas**. |
| **Status** | En qué punto del proceso está. Ver [Estados](#estados-cuándo-usar-cada-uno). |

> **Nota:** cuando el catálogo de PubliEXPE esté conectado ([Catalog Service](catalog-service.md)), las hipótesis nuevas llevarán en **Recommended products** productos reales con su **referencia (SKU)** y un **rango de precio orientativo** por unidad, sin IVA y sin personalización. Ese rango es solo un punto de partida: **el presupuesto se hace donde siempre**, en el CMS de PubliEXPE. Si un día el catálogo no está disponible, verás una tarea ⚠️ en tu bandeja y las hipótesis de ese día volverán a llevar familias genéricas; no tienes que hacer nada.

### Valores de Timing

| Valor | Significa |
|---|---|
| `IMMEDIATE` | El evento es dentro de menos de 30 días. Actúa primero aquí. |
| `THIS_QUARTER` | El evento cae en este trimestre natural. |
| `NEXT_QUARTER` | El evento cae el trimestre siguiente. |
| `LATER` | El evento es más lejano. |
| `UNKNOWN` | No hay fecha clara. |

### Cómo interpretar la confianza

La confianza mide cuánto encaja la empresa con PubliEXPE y cuántos datos concretos respaldan la hipótesis. No mide la probabilidad de cerrar una venta.

| Confianza | Lectura |
|---|---|
| **0,80 a 1** | Encaje claro y datos concretos: empresa grande, lanzamiento, presencia destacada en el evento. Revísala la primera. |
| **0,50 a 0,79** | Encaje razonable, pero falta algún dato. Lee `Need` y `Evidence` antes de decidir. |
| **Menos de 0,50** | Dudosa. El sistema normalmente no la registra. Si ves una, trátala con cautela. |

Dos ejemplos:

- **0,88:** una fabricante con stand propio, un lanzamiento reciente y varios comerciales en la feria. El sistema ve necesidad clara de regalo para visitantes y material de equipo. Merece una llamada.
- **0,45:** un distribuidor de envases que también imprime bolsas promocionales. Puede ser un cliente potencial, pero también un competidor parcial. Por esa duda, el sistema no la registra por defecto.

> **Importante:** una confianza alta no sustituye a tu criterio. Si conoces la cuenta y la hipótesis no te cuadra, recházala. Esa decisión es valiosa para el sistema.

## Tu rutina diaria de 10 minutos

1. Abre Twenty y ve a **Tareas → Tareas · Bandeja**. Despacha primero las **📬 Responder a…** (alguien ha contestado con interés: responde hoy desde tu correo y márcala como hecha) y después el resto, empezando por las que vencen antes ([qué es cada una](#tu-bandeja-las-tareas)). Si hay una tarea de seguimiento (🔔 al final del título), revisa el borrador y decide si lo envías o llamas ([cómo](#seguimiento-de-lo-que-has-enviado)). Si hay una tarea ⚠️ de skill o de catálogo, no tienes que resolverla tú: avisa al equipo técnico.
1. Ve a **Commercial OS → Agent runs** y comprueba que hay una ejecución de hoy. Si el resultado (*Outcome*) es `Failed` o `Partial`, avisa al equipo técnico (consulta [Preguntas frecuentes](#preguntas-frecuentes)). Un `Skipped` es normal si no tienes ninguna feria calificada.
1. Ve a **Commercial OS → Signals** con la vista **Señales · Cola**. Si el lunes llegaron ferias nuevas (columna `New`), califica las que merecen trabajo y descarta el resto ([cómo](#señales-de-feria-tu-cola-de-decisión)).
1. Ve a **Commercial OS → Hypotheses** con la vista **Hipótesis · Por estado**.
1. En la columna `Proposed`, empieza por las hipótesis con **Timing** `IMMEDIATE` y **Confidence** más alta.
1. Abre cada hipótesis y lee `Need`, `Why now`, `Evidence` y los importes. Decide una de estas tres acciones.

   | Acción | Cuándo | Cómo |
   |---|---|---|
   | **Validar** | La hipótesis es buena tal como está y vas a trabajarla. | Cambia **Status** a `Validated`. |
   | **Editar y validar** | Es buena, pero hay que corregir algo: cantidades, presupuesto, productos, el enfoque. | Corrige los campos y después cambia **Status** a `Validated`. |
   | **Rechazar** | No encaja: empresa equivocada, ya es cliente de otro comercial, no es el momento, es un competidor. | Cambia **Status** a `Rejected`. |

   Puedes cambiar el estado abriendo la hipótesis y editando el campo **Status**, o arrastrando la tarjeta a otra columna del tablero **Hipótesis · Por estado**.

1. Para cada hipótesis validada, espera a que el sistema deje el contacto y el borrador, y **revisa el destinatario y su fuente antes del clic**: abre **Email to**, el Research «Contacto — empresa» y, si hay, la persona en **Personas** ([cómo](#cuando-validas-el-sistema-busca-el-contacto)). Después decide tú el siguiente paso: por qué canal y con qué mensaje. Si quieres a una persona concreta, selecciónala en **Decision maker**.
1. Echa un vistazo a **Oportunidades → Oportunidades · Pipeline**: mueve de etapa las que hayan avanzado ([cómo](#personas-y-oportunidades)).
1. Si una feria calificada ya no te da más (has sacado de ella lo que querías), descártala para que el sistema deje de dedicarle presupuesto (consulta [Estados de señal](#señales)).

> **Importante:** validar una hipótesis **no envía ningún email** ni avisa a nadie. Solo significa "esta hipótesis es buena y la voy a trabajar yo". El contacto con el cliente lo decides y lo ejecutas tú. Esto es así por diseño: en el sistema, toda acción con efecto hacia fuera (enviar un email, contactar con un decisor) exige una persona.

### Qué pasa con cada acción

| Acción | Qué ocurre en Twenty | Qué ocurre además |
|---|---|---|
| **Validar** | La hipótesis pasa a `Validated`. | Cuenta como una hipótesis **aceptada** para el sistema (consulta [Por qué tu feedback importa](#por-qué-tu-feedback-importa)). El sistema [busca el contacto](#cuando-validas-el-sistema-busca-el-contacto) y prepara un [borrador de email](#borradores-de-email). No se envía nada. |
| **Editar y validar** | Se guardan tus cambios y la hipótesis pasa a `Validated`. | Cuenta como **editada**: el sistema aprende de lo que corriges. El sistema busca el contacto y prepara un [borrador de email](#borradores-de-email) con tus datos corregidos. No se envía nada. |
| **Rechazar** | La hipótesis pasa a `Rejected` y sale de tu cola. | Cuenta como **descartada**. No se borra ni se avisa a nadie. |
| **No hacer nada** | La hipótesis sigue en `Proposed`. | El sistema no aprende nada de ella. |

> **Precaución:** no borres registros de hipótesis, señales ni empresas, ni siquiera los que te parezcan erróneos. Rechaza la hipótesis o descarta la señal. Borrar un registro elimina la información que el sistema necesita para mejorar.

## Cuando validas, el sistema busca el contacto

Un borrador sin destinatario no se puede enviar. Por eso, al validar una hipótesis, el sistema busca primero **a quién escribir** y después redacta el borrador.

Qué hace, en este orden:

1. **Mira la web de la propia empresa** (portada, contacto, aviso legal, equipo) y recoge los emails que la empresa publica, solo del dominio de la empresa. Prefiere una persona con cargo relevante; si no hay, un buzón de función (`comercial@`, `ventas@`, `marketing@`, `export@`); y si tampoco, uno genérico (`info@`, `contacto@`). Nunca propone `noreply`, protección de datos, bajas ni nada de la lista de supresión.
1. **Escribe el mejor candidato en Email to**, pero **solo si estaba vacío**. Si ya habías puesto una dirección tú, no la toca.
1. **Crea la persona en Personas**, si la web publica una persona con nombre y cargo: queda enlazada a la empresa, con su cargo y su email. Los buzones como `info@` o `comercial@` **no** crean persona.
1. **Deja un Research «Contacto — empresa»** en **Commercial OS → Research** con todos los candidatos y la **URL exacta** de la página donde aparece cada uno (y el enlace a la persona, si se creó).
1. **Si la web no publica ningún email**, deja un Research **«Sin contacto público»**. Si el enriquecimiento externo está activado, lo intentará después; si no, queda para ti.

> **Nota:** el sistema nunca inventa una dirección (no adivina `nombre.apellido@`). Todo lo que ves en **Email to** viene de una página pública o, si está activado, de un proveedor externo, y consta con su fuente.

### Tu paso nuevo: revisar destinatario y fuente antes del clic

Antes de poner `Reviewed` en un borrador:

1. Abre la hipótesis y mira **Email to**.
1. Abre el Research **«Contacto — empresa»** de esa empresa y haz clic en la **URL de origen**: comprueba que la dirección está ahí y que tiene sentido para esta oferta. Si se creó una persona, ábrela desde el Research: verás su cargo y, si ya habéis intercambiado correos, el historial.
1. Si hay varios candidatos y prefieres otro (por ejemplo, la persona de marketing en lugar de `info@`), sustituye **Email to** por ese. Tu valor manda: el sistema no lo vuelve a cambiar.
1. Sigue con la revisión del borrador y la [lista de supresión](#lista-de-supresión-qué-haces-antes-de-enviar) como siempre.

### Si pone «Sin contacto público»

La empresa no publica un email en su web. Tienes dos opciones:

| Opción | Cuándo |
|---|---|
| **Buscar a mano** | La cuenta te importa o tienes otra vía (una llamada, LinkedIn, un contacto conocido). Escribe la dirección en **Email to**. |
| **Esperar al enriquecimiento** | Si el enriquecimiento externo está activado, el sistema consulta un proveedor para esas hipótesis (con un tope diario). Solo rellena **Email to** si la confianza es alta; si no, deja el candidato en el Research para que decidas tú. |

> **Importante:** que el sistema encuentre un contacto no significa que el correo salga. El envío sigue siendo tuyo: `Reviewed` y el botón. Los criterios legales y qué hace cada fase están en [Búsqueda de contactos](contactos.md).

### Qué cambia con la tanda 27: más personas, menos buzones

> **Estado: hecha (2026-12-16).** Solo se elige a una persona con **nivel de decisión** (marketing, dirección, comercial o compras con cargo de responsable, director, jefe, gerente…); los administrativos, asistentes y becarios se descartan y, si no queda nadie válido, se mantiene el buzón genérico.

El 76 % de los primeros correos iba a un buzón genérico (`info@`, `comercial@`), que casi nadie que decide lee: en dos meses, 72 empresas contactadas y 2 interesados. Por eso el sistema ahora **busca una persona** también cuando la web solo da un genérico. Para ti:

- **Verás más borradores dirigidos a una persona con nombre y cargo.** Revisa que el cargo tenga sentido para la oferta (marketing, comunicación, eventos, dirección). Es el mismo paso de siempre: abre el Research y comprueba la fuente.
- **El genérico no desaparece: queda como alternativa en el Research «Contacto — empresa».** Si la persona no te convence, sustituye **Email to** por el buzón; tu valor manda y el sistema no lo vuelve a cambiar.
- **El sistema no gasta crédito de Hunter si la web ya publica un buzón de función relevante** (`marketing@`, `eventos@`). Hay un tope mensual de consultas (45 en el plan gratuito), así que algunas empresas seguirán con genérico hasta el mes siguiente.
- **Borradores ya preparados que iban a un genérico**: el equipo técnico puede mejorarlos con un comando. Solo toca los que el sistema rellenó y siguen sin enviar; **lo que hayas editado, aprobado o enviado no se toca**.
- **Nueva métrica en el resumen semanal del lunes**: el **porcentaje de primeros contactos a persona con nombre** frente a buzón genérico. Debe subir semana a semana; el punto de partida es el 24 % a personas. Con pocos envíos, mira la tendencia, no una semana.

> **Nota:** para decidir quién es el decisor de una cuenta importante, una llamada sigue siendo la vía más fiable. Hay una idea valorada (una Task «Llamar a X 📞»), pero **todavía no existe**; está en [Canales y estrategia](ai-setter.md#canales-y-estrategia).

## Personas y oportunidades

Estas dos pestañas nativas de Twenty se llenan solas, pero con criterio: **no todo lo que el sistema propone es un trato**.

### Personas

Cada persona que el sistema encuentra publicada en la web de una empresa (con nombre y cargo), o que te responde a un correo, aparece en **Personas**, enlazada a su empresa. Para ti tiene dos ventajas:

- **Sabes a quién escribes**: nombre, cargo y empresa, en lugar de una dirección suelta.
- **Ves el historial de correos**: Twenty asocia los correos por dirección, así que en la ficha de la persona se acumula la conversación (lo que enviaste y lo que respondió). Esto depende de que el buzón conectado a Twenty sincronice mensajes; si no ves correos en una ficha donde sí ha habido intercambio, avisa al equipo técnico.

No se crea persona para direcciones de departamento (`info@`, `comercial@`, `ventas@`): esas siguen yendo a **Email to**. Si conoces a la persona real de una empresa, créala tú en **Personas** con su email y el sistema la reutilizará (no duplica por email).

### Oportunidades: solo cuando hay tracción

Las hipótesis **no** se vuelcan a **Oportunidades**: la mayoría no pasa de propuesta y llenarías el pipeline de ruido. Una oportunidad aparece solo en dos casos:

| Caso | Qué ocurre |
|---|---|
| **Alguien responde con interés** (`Interesado`) | El sistema crea la **oportunidad** de la empresa, con la persona que te escribió como punto de contacto, y una tarea **📬 Responder a…** con fecha en tu bandeja. |
| **Tú decides promocionar una hipótesis** | Pídelo al equipo técnico (es una operación auditada). Crea la oportunidad sin esperar respuesta, para hipótesis que ya sabes que son buenas. |

Qué debes saber:

- **Una sola oportunidad abierta por empresa.** Si la empresa ya tiene una abierta, no se crea otra.
- **El sistema no la mueve de etapa.** El pipeline es tuyo: arrastra la tarjeta en **Oportunidades · Pipeline** según avance el trato (reunión, propuesta, cliente...).
- **Excepción desde la tanda 22:** cuando detecta una reunión tuya con esa empresa en tu calendario, el sistema pasa la oportunidad a **Meeting** (nunca retrocede una etapa). Consulta [Responder y cerrar reuniones](#responder-y-cerrar-reuniones).
- **La hipótesis no cambia sola.** Un interesado no pasa la hipótesis a `Validated`; si procede, valídala tú.
- **El funnel de venta vive aquí**, no en la hipótesis. La hipótesis es la idea del sistema; la oportunidad es el trato real.

## Borradores de email

Cuando validas una hipótesis, el sistema prepara un borrador del primer email para esa empresa. Esto ocurre tanto si la validas tal cual como si la editas antes de validarla: en ese segundo caso, el borrador usa los datos que has corregido (cantidades, presupuesto, productos o enfoque).

**El ángulo del borrador.** Como solo se trabajan ferias del próximo trimestre, el correo habla de **tiempo para hacerlo bien**: a unas semanas de la feria es el momento ideal para resolver el merchandising con calma, con muestras, pruebas de marcaje y producción sin prisas. El borrador no debe presumir de plazos cortos ni de «adaptarse a las prisas»: si ves ese discurso, corrígelo o recházalo. El tono y el formato no cambian. (Esta redacción nueva depende de que se active la versión correspondiente de la skill del EmailDrafter; mientras tanto, revisa el ángulo tú.)

El borrador es solo una propuesta de texto: **el sistema no envía nada por su cuenta, nunca**. El correo sale cuando tú lo revisas y lo lanzas, y puedes hacerlo de dos formas:

| Forma | Cuándo la usas |
|---|---|
| [Enviar desde Twenty con un clic](#enviar-desde-twenty-con-un-clic) | Es la forma habitual. El correo sale desde tu buzón `jesus.abril@publiexpe.info`, conectado a Twenty. |
| [Enviar a mano desde tu correo](#alternativa-enviar-a-mano-desde-tu-correo) | Si el envío desde Twenty no está disponible, o si prefieres escribir desde el webmail (por ejemplo, para usar el otro buzón). |

En las dos formas se aplican las mismas reglas: [lista de supresión](#lista-de-supresión-qué-haces-antes-de-enviar) y [Qué no haces](#qué-no-haces).

### Dónde aparece el borrador

El borrador está **en la hipótesis**, en los campos **Email to** (destinatario), **Email subject** (asunto) y **Email body** (cuerpo), con **Email status** = `Draft`. Es donde lo revisas y lo envías.

> **Nota:** antes de la tanda 19 el sistema dejaba además una copia como nota en la empresa («Borrador email — ...»). Esa nota deja de crearse si el envío desde Twenty no la necesita (el equipo técnico lo confirma; las notas antiguas se conservan). Edita siempre el borrador **en la hipótesis**: lo que envía Twenty son sus campos.

### Enviar desde Twenty con un clic

> **Activo desde el 2026-10-07.** Tu buzón está conectado a Twenty y el flujo de envío está activado. Los detalles técnicos están en [Enviar los borradores desde Twenty](twenty-envio-email.md).

En cada hipótesis validada:

1. Abre la hipótesis y lee **Email subject** y **Email body**. Corrige lo que haga falta **en la hipótesis**, no en la nota. No quites la línea de baja ni la firma.
1. Comprueba **Email to** y su fuente: el sistema lo rellena al validar y deja el Research «Contacto — empresa» con la URL de origen ([cómo](#tu-paso-nuevo-revisar-destinatario-y-fuente-antes-del-clic)). Si está vacío ("Sin contacto público"), escribe tú la dirección del destinatario (una dirección de rol, como `compras@`, si no hay un decisor identificado).
1. Comprueba que ni la dirección ni el dominio del destinatario están en la nota `Lista de supresión — NO contactar` (consulta [Lista de supresión](#lista-de-supresión-qué-haces-antes-de-enviar)). El sistema además lo comprueba y devuelve el borrador a `Draft` si la dirección está en la lista.
1. Comprueba que no superas el ritmo del día del [plan de warm-up](email-warmup.md). Los envíos desde Twenty cuentan igual que los del webmail.
1. Cambia **Email status** a `Reviewed`. Significa «lo he leído y se puede enviar».
1. Abre el menú de acciones de la hipótesis (Cmd/Ctrl+K o el botón de acciones) y pulsa **Enviar borrador de email**. Twenty lo lanza sin otra confirmación: tu confirmación es el `Reviewed`. El correo sale desde **tu** buzón conectado, con tu nombre como remitente.
1. Comprueba que **Email status** pasa a `Sent` (recarga la ficha si no cambia).

Cómo cambia **Email status**:

| Estado | Significa | Quién lo cambia |
|---|---|---|
| `Draft` | Borrador escrito por el sistema, sin revisar. | El sistema |
| `Reviewed` | Lo has leído y se puede enviar. | Tú |
| `Sending` | El envío está en curso. | Twenty, al pulsar el botón |
| `Sent` | El correo ha salido. | Twenty, al terminar el envío |

Qué debes saber:

- **Un clic envía un solo correo.** El botón no admite selección múltiple, a propósito: no sirve para envíos masivos.
- **Sin `Reviewed`, no sale nada.** Si pulsas el botón con otro estado, Twenty se detiene sin enviar. Tampoco envía si la hipótesis no está en `Validated` o si faltan destinatario, asunto o cuerpo.
- **No vuelvas a pulsar si se queda en `Sending`.** El envío ha fallado o sigue en curso. Avisa al equipo técnico, que lo revisa en **Workflows → Runs**. Pulsar otra vez podría duplicar el correo.
- **El correo enviado no aparece en la carpeta *Enviados* de IONOS**, porque Twenty solo se conecta a tu buzón para enviar. Las respuestas de los clientes llegan a tu correo como siempre.
- **El historial de correos cuelga de la persona, no de la empresa.** Si el destinatario es una persona de **Personas**, Twenty asocia los correos por su dirección y los ves en su ficha. Si escribes a un buzón genérico (`info@`), no hay persona y no hay historial; queda `Sent` en la hipótesis y el registro del envío en **Workflows → Runs**.
- **Cuenta tus envíos del día.** En **Hypotheses**, filtra por **Email status** = `Sent` y por fecha de actualización.

### Alternativa: enviar a mano desde tu correo

Usa esta forma si el envío desde Twenty no está disponible. El borrador es el mismo, el de los campos de la hipótesis.

1. Abre la hipótesis que acabas de validar y copia **Email subject** y **Email body**.
1. **Lee el borrador completo.** Revísalo siempre, aunque la hipótesis te parezca buena.
1. Personaliza lo que haga falta: saludo, nombre de la persona, referencia al evento, cantidades o tono. Comprueba que los datos son correctos.
1. Antes de enviar, comprueba que el destinatario no está en la lista de supresión (consulta el apartado siguiente).
1. Copia el texto a un correo nuevo. Envíalo desde `jesus.abril@publiexpe.info` o `j.abril@publiexpe.info`.
1. Comprueba que el correo lleva tu identificación y la línea de baja con `baja@publiexpe.info`.

### Lista de supresión: qué haces antes de enviar

1. **Antes de enviar cualquier correo en frío**, abre en Twenty la nota `Lista de supresión — NO contactar` (búscala por "supresión") y comprueba que ni la dirección ni el dominio del destinatario aparecen. Si aparecen, no envíes ni vuelvas a contactar nunca.
1. **Toda petición de baja** (una respuesta a tu correo o un mensaje a `baja@publiexpe.info`) acaba como una línea nueva al final de la nota, con el formato `email — fecha — motivo`. El sistema revisa el buzón cada 2 horas y añade las bajas que detecta, y también las respuestas que dicen claramente "no nos interesa" (motivo `no interesado (respuesta)`). Si recibes una petición de baja y todavía no está en la nota, añádela tú **el mismo día**.
1. **No borres ni edites** las líneas existentes de la nota.

Para el detalle del procedimiento, consulta [Gestión de bajas y lista de supresión](email-warmup.md#gestión-de-bajas-y-lista-de-supresión).

> **Importante:** la comprobación antes de enviar sigue siendo tuya. El sistema la repite como red de seguridad, pero no la sustituye.

### Qué no haces

- **No quites la línea de baja.** Es obligatoria en cada correo de prospección.
- **No envíes sin leer.** El borrador lo ha escrito un modelo de IA y puede contener errores o cifras que no encajan.
- **No envíes prospección en frío desde una dirección `@publiexpe.com`.** El frío sale solo desde `@publiexpe.info`, para proteger la reputación del dominio principal.
- **No superes el ritmo de envío del [plan de warm-up](email-warmup.md)** mientras los buzones se están calentando.
- **No pongas `Reviewed` sin haber comprobado la lista de supresión.**

> **Importante:** el borrador no es un correo enviado. Si no pones `Reviewed` y pulsas tú el envío (o lo envías a mano), el correo no sale.

### Respuestas de los clientes

Cada 2 horas el sistema lee el buzón (sin marcar ni mover nada) y clasifica cada correo nuevo una sola vez. **Nunca responde ni envía nada**: te prepara la información y la respuesta es tuya.

| Lo que llega | Lo que hace el sistema | Lo que haces tú |
|---|---|---|
| **Interesado** (pide precios, catálogo, una llamada...) | Crea la **persona** que te escribe en **Personas**, la **oportunidad** de la empresa en el pipeline (con esa persona como contacto) y una **tarea 📬 «Responder a…»** con fecha en tu bandeja. Deja además en la empresa una nota `📬 Respuesta recibida — Interesado (fecha hora)` con un extracto del texto. | Abre la tarea, lee el correo en tu bandeja y respóndelo hoy. Márcala como hecha. |
| **Pregunta** concreta | Tarea **📬 «Responder a…»** y nota `📬 Respuesta recibida — Pregunta (...)`. No crea oportunidad. | Contesta la pregunta desde tu correo. |
| **No interesado** explícito | Nota `📬 Respuesta recibida — No interesado (...)` y alta en la lista de supresión. | No vuelvas a escribirle. Si la clasificación es un error, avisa al operador. |
| **Baja** | Alta en la lista de supresión (como hasta ahora). | Nada. |
| **Rebote**: la dirección no existe | Nota `⚠️ Rebote: el email no existe (...)` en la empresa. No la añade a la supresión. | Busca otro contacto y corrige **Email to** antes de volver a enviar. |
| Respuesta automática, fuera de la oficina, boletines u otros | Solo lo registra. | Nada: lo verás en tu bandeja como siempre. |

Qué debes saber:

- **La clasificación es una ayuda, no un filtro.** Sigue leyendo tu bandeja: todo el correo sigue ahí.
- **En caso de duda, el sistema no decide.** Una respuesta ambigua ("ahora no", "escribidme en enero", "habla con mi compañera") queda como *Otro* y no crea nota ni da de baja a nadie.
- **Tu punto de entrada es la tarea**, no la nota. La nota 📬 queda en la empresa como contexto (el extracto del mensaje); la acción pendiente está en **Tareas**.
- Si el remitente no corresponde a ningún envío ni a ninguna empresa de Twenty (por ejemplo, una dirección de Gmail), no hay nota, ni tarea, ni oportunidad: el correo queda en tu bandeja.
- **Un interesado no cambia sola la hipótesis.** Si procede, valídala tú.

Cómo funciona por dentro, las garantías y el evento para n8n están en [Triaje del inbound](inbound-triaje.md).

### Seguimiento de lo que has enviado

Hasta ahora, un correo sin respuesta se perdía en silencio. Desde la tanda 21, **el sistema te avisa cuando un envío lleva 5 días laborables sin respuesta**: te deja una tarea en tu bandeja y tú decides qué hacer. Activo en producción desde el 2026-10-22.

> **Novedad (tanda 23, 2026-11-26).** El aviso ya no es una sola tarea con un guion: es una **secuencia de hasta 2 seguimientos** y cada uno trae **un borrador redactado en el mismo hilo**. Sigue valiendo la regla de siempre: **el sistema no envía nada; lo envías tú.** Más abajo, «Cómo funciona la secuencia».

**Cuándo aparece la tarea.** Cada día a las 08:30 el sistema revisa las hipótesis con **Email status** = `Sent` y crea la tarea **Seguimiento 1 — {empresa} 🔔** si se cumplen las tres condiciones (desde la tanda 23 el plazo se cuenta desde el último correo que enviaste; antes, desde el primer envío):

1. Han pasado **5 días laborables** (de lunes a viernes) desde el primer envío.
1. **No hay ninguna respuesta registrada** de esa empresa.
1. El destinatario **no está en la lista de supresión**.

**Qué lleva la tarea.** Vence el mismo día en que aparece y su cuerpo incluye:

- La **fecha y el asunto** del primer correo que enviaste.
- El **destinatario**.
- El **ángulo de la hipótesis**: qué le propusiste y por qué.
- Un **borrador del seguimiento** (tanda 23), sin urgencia, con asunto «Re: …» para que lo envíes en el mismo hilo, y una propuesta de reunión con huecos de tu calendario. Es una idea de texto, no un correo enviado. Antes de la tanda 23 era un guion fijo en la línea de «retomo mi mensaje de hace unos días por si se te pasó; si el momento no es bueno, dímelo y no te molesto más».

**Qué haces tú.**

1. Abre **Tareas → Tareas · Bandeja** y localiza las que empiezan por «Seguimiento» (llevan el 🔔 al final; las antiguas lo llevan delante).
1. Lee el cuerpo y decide: enviar el borrador (adáptalo), llamar, o dejarlo correr.
1. Desde la tanda 26, el seguimiento llega también como registro de la [Bandeja de salida](#aprobar-y-enviar-desde-la-bandeja-de-salida-tanda-26): lo apruebas y lo envías desde Twenty, en el hilo. Si aún envías a mano:
1. Si vas a escribir, **responde en el hilo desde tu correo conectado en Twenty**, **tras comprobar la [lista de supresión](#lista-de-supresión-qué-haces-antes-de-enviar)** como siempre. Importante: envíalo desde la cuenta conectada, porque así el sistema ve que lo enviaste.
1. Marca la tarea como hecha (*Done*).

**Qué debes saber.**

- **El sistema no envía nada.** Ni un seguimiento automático ni un recordatorio. La tarea te trae el borrador; lo envías tú.
- **Una tarea por toque, para siempre.** Si cierras o borras el Seguimiento 1, no vuelve a aparecer. Pasados los 2 seguimientos, no hay más: si quieres insistir otra vez, lo decides tú.
- **Si el cliente responde, la secuencia se corta.** Si llega una respuesta (interesado, pregunta, no interesado o baja; las respuestas automáticas, como un «fuera de la oficina», no cuentan) o un rebote, no hay más seguimientos y sigues el camino habitual de [respuestas de los clientes](#respuestas-de-los-clientes).
- **Si la tarea es un falso aviso**, por ejemplo porque contestó otra persona desde otra dirección y el sistema no lo asoció, ciérrala sin más: no pasa nada.
- **Las hipótesis enviadas antes de la tanda 21 pueden generar tareas la primera vez** que se activa el seguimiento, con un tope de 20 por día (las más antiguas primero). Si te molesta el lote, ciérralas: no vuelven a crearse.

**Cómo funciona la secuencia (tanda 23).**

| Tarea | Qué lleva el borrador |
|---|---|
| **Seguimiento 1 — {empresa} 🔔** | Un recordatorio breve con un **ángulo nuevo de valor**. |
| **Seguimiento 2 — {empresa} 🔔** | Un **cierre amable**. |

1. **El Seguimiento 2 solo aparece si enviaste el Seguimiento 1** y han pasado otros 5 días laborables sin respuesta. Si no lo enviaste, el sistema no genera el siguiente: es normal.
1. El sistema sabe que lo enviaste porque ve el correo saliente en la carpeta «Enviados» de tu buzón conectado en Twenty (el webmail de IONOS sirve). Envía siempre desde esa cuenta.
1. Si el modelo no pudo redactar el borrador, la tarea sale con un guion fijo y la indicación «borrador no disponible».
1. Si el cliente responde, o el correo rebota, o se da de baja, la secuencia termina.

> **Nota:** el borrador propone una reunión con huecos libres de tu calendario. Si el cliente dijo cuándo le viene bien («la semana que viene», «por las tardes», «a partir del 10»), los huecos lo respetan; si no hay ninguno en ese plazo, el borrador usa el horizonte normal y lo dice («En las fechas que comentáis no me queda ningún hueco libre…»).

**Tu tablero de envíos.** La vista **Hipótesis · Envíos** (en **Commercial OS → Hypotheses**) muestra tus hipótesis en columnas por **Email status**: `Draft` (por revisar), `Reviewed` (listas para enviar), `Sending` (en curso) y `Sent` (ya enviadas). Úsala para ver de un vistazo qué te queda por revisar y qué has enviado ya; las enviadas con tarea 🔔 son las que no han contestado.

> **Nota:** la tarea de seguimiento cuenta como cualquier otra de tu bandeja: aparece en la vista **Tareas · Bandeja**, y el sistema nunca la cierra ni la borra.

El detalle técnico está en [Seguimiento de leads enviados](seguimiento-leads.md).

## Responder y cerrar reuniones

> **Novedad (tanda 22, 2026-11-26).** El sistema ya no solo te avisa de que alguien ha respondido: te deja **la contestación redactada** y te propone huecos de tu calendario. Sigue valiendo la regla de siempre: **el sistema no envía ni agenda nada; lo haces tú.** El modelo completo está en [AI Setter](ai-setter.md).

Cuando un cliente contesta con interés o con una pregunta, el sistema (que revisa el buzón cada 2 horas) crea una Task en tu bandeja con el borrador de la respuesta en el cuerpo. Dos casos:

| Tarea | Cuándo aparece | El borrador... |
|---|---|---|
| **📬 Responder a…** | El cliente muestra interés o hace una pregunta | Contesta a lo que dijo y termina proponiendo una reunión. |
| **📅 Cerrar reunión con {empresa}** | El cliente ya propone o acepta una reunión | Se centra en confirmar la fecha. |

### Tu día a día

1. Abre **Tareas → Tareas · Bandeja** y localiza las que empiezan por 📬 o 📅.
1. Abre la tarea y lee primero el correo del cliente en tu bandeja (el borrador responde a él), y después el **borrador** en el cuerpo de la tarea.
1. Revisa el borrador. Comprueba que:
   - Responde a lo que el cliente preguntó.
   - **No promete precios, plazos ni stock** que no hayas confirmado. El sistema no los inventa, pero compruébalo.
   - Los **huecos propuestos** te vienen bien. Son huecos libres de tu calendario en ese momento; si ya no lo son, cámbialos.
   - Lleva la firma de PubliEXPE («expertos en merchandising») y no mete prisas.
1. Copia el texto y **responde en el hilo** desde tu correo, con los cambios que quieras. El sistema no envía nada.
   > **Desde la tanda 26** ya no copias y pegas: apruebas y envías desde la [Bandeja de salida](#aprobar-y-enviar-desde-la-bandeja-de-salida-tanda-26). Este paso vale mientras la App no esté sincronizada.
1. Si el cliente acepta un hueco o propone otro, **crea la reunión en tu calendario de IONOS e invita al cliente por email**, con su dirección como participante.
1. Marca la tarea como hecha (*Done*).

> **Importante:** invita al cliente **como participante del evento**. Es lo que permite al sistema reconocer la reunión y asociarla a la oportunidad. Una reunión creada sin invitados no se detecta.

> **Nota:** si el sistema no pudo redactar el borrador, la tarea se crea igualmente, sin borrador. Responde a mano como hasta ahora; no se pierde el aviso.

### Aprobar y enviar desde la Bandeja de salida (tanda 26)

> **Novedad (tanda 26, 2026-12-04).** Los seguimientos, «Retomar conversación», las respuestas 📬 y «Cerrar reunión» 📅 **ya no se copian y pegan en el webmail**. El sistema crea, además de la Task, un registro en la **Bandeja de salida** de Twenty. Tú lo revisas, lo apruebas y lo envías desde Twenty, **como respuesta en el mismo hilo**. Sigue valiendo la regla de siempre: **nada sale sin tu aprobación y tu clic.** Los estados se llaman Borrador, Aprobado, Enviando, Enviado y Descartado, y la vista es «Correos · Bandeja de salida». La guía técnica está en [Enviar seguimientos y respuestas desde la Bandeja de salida](twenty-envio-email.md#enviar-seguimientos-y-respuestas-desde-la-bandeja-de-salida).

**Qué cambia en tu día a día.**

| Antes | Ahora |
|---|---|
| Abres la Task, copias el borrador, lo pegas en tu correo y respondes en el hilo. | Abres el registro de la Bandeja de salida (desde la Task o desde la vista **Correos · Bandeja de salida**), editas, **apruebas** y pulsas el workflow. |
| Marcas la Task como hecha. | **No hace falta:** al pasar a **Enviado**, el sistema cierra la Task y deja constancia. |

**Cómo se hace.**

1. Abre **Tareas → Tareas · Bandeja** y localiza la Task (📬, 📅, «Seguimiento N» o «Retomar conversación» 🔔). Su cuerpo enlaza al **Correo saliente**.
1. Abre el registro. Lee el correo del cliente al que respondes y revisa **Asunto** y **Cuerpo**. Edítalos ahí mismo.
1. Haz las comprobaciones de siempre: el borrador responde a lo que preguntó el cliente, no promete precios, plazos ni stock sin confirmar, los huecos propuestos te siguen viniendo bien, y el destinatario **no está en la [lista de supresión](#lista-de-supresión-qué-haces-antes-de-enviar)**.
1. Cambia el **Estado** de **Borrador** a **Aprobado**. Es tu confirmación.
1. Pulsa el workflow **Commercial OS · Enviar correo de la bandeja** (menú de comandos, Cmd/Ctrl+K). Twenty envía desde tu cuenta, dentro del hilo.
1. Comprueba que el **Estado** pasa a **Enviado** (recarga la ficha si no cambia). La Task se cierra sola.

**Estados.** **Borrador** (lo prepara el sistema) → **Aprobado** (tú) → **Enviando** (el workflow, no lo toques) → **Enviado**. Si no vas a enviarlo, pon **Descartado**: no se borra.

**Tu tablero.** La vista kanban **Correos · Bandeja de salida** (en **Commercial OS → Correos**) muestra una columna por estado: en **Borrador** tienes lo que te queda por revisar, y en **Enviado** lo que ya salió.

**Si un envío se atasca.** Si un correo lleva más de 30 minutos en **Enviando**, el sistema crea la Task **«Revisar envío fallido — {empresa} ⚠️»**. No vuelvas a pulsar: abre **Workflows → Runs** y comprueba si el correo salió. Si salió, pon **Enviado** a mano; si no, corrige la causa y vuelve a poner **Aprobado**. Si necesitas ayuda, avisa al equipo técnico.

> **Importante:** antes de que el equipo técnico sincronice la App con el objeto nuevo, **todo sigue como antes**: el borrador va en el cuerpo de la Task y lo envías a mano desde tu correo. Sabrás que ya está activo cuando la Task enlace a un registro de la Bandeja de salida.

> **Nota:** el primer correo de cada hipótesis sigue su camino de siempre (campos de la hipótesis, **Reviewed** y **Enviar borrador de email**); la Bandeja de salida cubre todo lo que viene después.

### Retomar una conversación que se enfrió (tanda 23)

Si tienes una **Oportunidad abierta** (antes de la etapa Meeting) y el **último mensaje con el contacto es tuyo** y lleva **5 días laborables o más sin respuesta**, el sistema crea la tarea **«Retomar conversación con {empresa} 🔔»**, con vencimiento hoy. Trae un **borrador que retoma el hilo**: lee el último mensaje del cliente y el tuyo.

1. Abre la tarea y lee el borrador. Comprueba que cita lo que de verdad hablasteis.
1. Ajústalo y **envíalo tú** desde tu correo conectado en Twenty.
1. Marca la tarea como hecha.

> **Nota:** como mucho se generan `FOLLOWUP_MAX_TOUCHES` mensajes tuyos seguidos sin respuesta (2 por defecto) y no se repite la tarea para el mismo silencio. Si la tarea avisa de que no pudo leer el hilo, el correo de Twenty está compartido solo como metadatos: avisa al equipo técnico para ponerlo en **Share everything**.

### La cualificación de la oportunidad (tanda 23)

> **Importante:** la cualificación y los huecos que respetan el plazo del cliente dependen de la skill `email-reply-draft` **v2**, que está en **DRAFT** hasta que se active de forma explícita. Mientras esté activa la v1, no verás la nota de Cualificación.

Cuando el cliente responde con interés y menciona datos de su pedido, el sistema los deja anotados en la **Oportunidad** para que no tengas que releer el correo:

- Una nota **«Cualificación — {empresa} 🧾»** con lo que haya dicho sobre **cantidad aproximada, presupuesto, fecha necesaria, decisor y productos de interés**. Cada dato lleva la **cita literal** del correo; si el cliente no lo dijo, el dato no aparece. **El sistema no inventa nada.** Las cifras tienen que estar escritas en la cita (un «dos mil» en letras se descarta). Si el cliente da un rango, el Importe toma el extremo inferior y la nota recoge el rango completo. La nota queda enlazada a la Oportunidad, la empresa y la Persona, con una sección por cada respuesta.
- Si el **Importe** y la **Fecha de cierre** de la Oportunidad están vacíos, el sistema los rellena con lo que dijo el cliente.
- **Nunca pisa lo que hayas puesto tú.** Si ya tenías un Importe o una Fecha de cierre, se quedan como están.

**Qué haces tú:** abre la Oportunidad antes de responder, lee la nota de Cualificación, corrige el Importe o la Fecha si no te cuadran (es una cifra orientativa, la del cliente) y úsala para preparar la reunión.

### Títulos con el emoji al final (tanda 23)

Las tareas y las notas nuevas llevan el texto primero y el emoji al final: «Responder a X 📬», «Cerrar reunión con X 📅», «Preparar reunión con X 🧾», «Seguimiento N — X 🔔», «Retomar conversación con X 🔔», «Revalidación fallida — X vN ⚠️», «Catálogo no disponible — día ⚠️», «Fuera de ventana (día): X ⏳» y «Sin fecha de feria (día): X ⏳»; en las notas, «Respuesta recibida — … 📬», «Rebote … ⚠️», «Reunión detectada — … 📅» y «Cualificación — X 🧾». Es un cambio de formato (Twenty mostraba un «?» en un rombo rojo cuando el título empezaba por emoji). Los registros antiguos, con el emoji delante, conservan su título y funcionan igual.

### Qué verás después

Cuando el sistema detecta tu reunión en el calendario (revisa cada 30 minutos):

- La **oportunidad** de esa empresa pasa a la etapa **Meeting** y verás una **nota** que lo explica. Nunca la mueve hacia atrás: si ya estaba más avanzada, no la toca.
- Aparece una tarea **🧾 Preparar reunión con {empresa}** con vencimiento **el día anterior** a la reunión. Úsala para repasar la hipótesis, la conversación y lo que quieres conseguir. Desde la tanda 24 trae una [ficha previa](#la-ficha-previa-a-la-reunión-tanda-24) con todo eso ya reunido.

Si no ves esos cambios tras una hora, avisa al equipo técnico: el calendario puede no estar sincronizado en Twenty ([cómo activarlo](runbook-local.md#activar-el-calendario-en-twenty)).

### Qué no hace el sistema

- **No responde al cliente** ni envía invitaciones.
- **No crea eventos en tu calendario.** La reunión la creas tú.
- **No mueve la oportunidad hacia atrás** ni a etapas posteriores a Meeting.
- **No inventa precios ni stock** en el borrador.


### La ficha previa a la reunión (tanda 24)

> **Novedad (2026-11-26).** La tarea **«Preparar reunión con {empresa} 🧾»** ya no es solo un recordatorio: trae una **ficha** con lo que el sistema sabe del cliente.

La ficha aparece en el cuerpo de la tarea en cuanto el sistema detecta en tu calendario una reunión con el contacto de una Oportunidad abierta. Vence el día anterior a la reunión.

**Cómo usarla, paso a paso:**

1. El día anterior, abre **Tareas → Tareas · Bandeja** y entra en **«Preparar reunión con {empresa} 🧾»**.
1. Mira arriba los datos de **Empresa**, **Contacto** y **Oportunidad (CRM)** (etapa, importe y cierre). Los rellena el código a partir de Twenty.
1. Lee **Quién** y **Cómo llegamos**: de qué feria o señal viene el contacto y por qué ahora.
1. Lee la **Conversación**: de 3 a 5 viñetas. Las del cliente llevan una **cita literal verificada** contra su correo. Si la ficha avisa de que descartó alguna viñeta por no poder verificarla, mira el hilo.
1. Revisa los **Datos de cualificación** (copiados de la nota «Cualificación 🧾») y los **Huecos**: lo que falta saber.
1. Elige de las **3 preguntas sugeridas** las que encajen, usa la **Agenda de 30 minutos** como guion y prepara lo de **Qué llevar**.
1. Si al final hay una sección **«Actualización — AAAA-MM-DD»**, léela: son correos que entraron después de crearse la ficha.
1. Tras la reunión, marca la tarea como hecha y actualiza la Oportunidad (etapa, importe, fecha de cierre).

> **Importante:** la ficha **no incluye precios ni enlaces** y no inventa datos. Si algo no aparece, es que el sistema no lo sabe. No prometas un precio apoyándote en la ficha.

> **Nota:** una Actualización se añade como mucho una vez al día, nunca el mismo día de la ficha inicial, y solo mientras la reunión siga en el calendario, sin cancelar y en el futuro. Si ya marcaste la tarea como hecha, no se añade nada.

> **Nota:** si ves una ficha **muy corta**, con la frase «ficha completa no disponible: …», es la **ficha mínima**: quién es, de dónde viene, los últimos correos (fecha y asunto) y la cualificación. Pasa si no hay correos, hipótesis o nota de cualificación, o si el modelo falló. Sigue siendo útil; el motivo viene en la propia ficha. Si ocurre a menudo, avisa al equipo técnico ([problema en el runbook](runbook-local.md#problemas-frecuentes)).

### El resumen semanal del setter (tanda 24)

Cada **lunes a las 08:45** el sistema deja en Twenty una **nota** titulada **«Resumen semanal del setter — semana del DD/MM 📊»**. Es tu cuadro de mandos del embudo: cuánto se ha contactado, quién ha respondido y dónde se atasca todo. Informa de la semana **anterior** y la compara con la previa. No está enlazada a ninguna empresa ni oportunidad concreta.

> **Importante:** el historial se perdió el 2026-11-26, así que la semana anterior a la primera nota sale a cero. **Las comparaciones son fiables a partir de la semana del 30/11.** Hasta entonces, no leas una subida como un éxito.

**Cómo leerlo los lunes (5 minutos):**

1. Abre la nota de la semana. Empieza por la **comparación con la semana anterior**.
1. Mira la **tasa de respuesta**. Se calcula por **cohorte**: de los primeros contactos de la semana, cuántos tienen respuesta humana en los 30 días siguientes. La cohorte puede seguir abierta, así que la cifra puede subir en las semanas siguientes.
1. Revisa **interesados** y **reuniones detectadas**: son el resultado que importa.
1. Mira **oportunidades por etapa** para ver dónde se acumulan.
1. Lee la **velocidad de respuesta del comercial**: la **mediana de horas laborables** (lunes a viernes, 9:00-18:00) entre que el cliente se interesa o pregunta y tú contestas. Es tu cifra, no la del sistema.
1. Comprueba **sin contestar** (respuestas con más de 9 horas laborables de espera) y **tareas vencidas**: es lo más urgente.
1. Consulta el **desglose por feria** (lo que no se puede atribuir sale como «sin atribuir») y el **coste de IA**.
1. Termina por **«Para esta semana»**.

> **Nota:** una cifra que aparece como **n/d** («no disponible», con el motivo) significa que el sistema no pudo calcularla, **no que valga 0**.

**Qué hacer con «Para esta semana»:** es una lista corta de acciones sugeridas a partir de las cifras. Trátala como una propuesta, no como una orden:

1. Haz primero lo que tenga que ver con **sin contestar** y **tareas vencidas**.
1. Decide qué otras acciones valen tu tiempo esta semana.
1. Lo que no vayas a hacer, ignóralo: la nota es informativa y no crea tareas.

> **Nota:** con pocos envíos, los porcentajes bailan mucho: una respuesta más o menos cambia la tasa varios puntos. Mira la tendencia de varias semanas. Si la nota del lunes no aparece, avisa al equipo técnico ([problema en el runbook](runbook-local.md#problemas-frecuentes)).

### Trato de «vosotros» (regla nueva, 2026-11-26)

A una empresa, el sistema le escribe **siempre de «vosotros», de principio a fin**: no mezcla «te» con «os» en el mismo correo. La regla (`email/trato-vosotros-coherente`) nació de una corrección tuya a un borrador real que empezaba en plural y acababa tuteando. La aplican los borradores de primer contacto, de respuesta y de seguimiento, y la ficha previa.

Al revisar un borrador, comprueba que:

- el saludo, el cuerpo y la despedida hablan al mismo interlocutor en plural («vosotros», «os», «vuestro»);
- no hay un «te» o un «tu» suelto.

Si te encuentras uno, corrígelo en el borrador y, si se repite, dilo ([por qué tu feedback importa](#por-qué-tu-feedback-importa)).

## Estados: cuándo usar cada uno

### Hipótesis

| Estado | Significa | Cuándo lo usas |
|---|---|---|
| `PROPOSED` | Propuesta por el sistema, pendiente de tu revisión. | Lo pone el sistema. No lo pongas tú. |
| `VALIDATED` | La has revisado y la vas a trabajar. | Cuando la hipótesis es buena, tal cual o tras editarla. |
| `REJECTED` | La has revisado y no la vas a trabajar. | Cuando no encaja o no es el momento. |
| `EXPIRED` | Ya no es vigente. | Normalmente lo pone el sistema (ver la nota). A mano, solo si la oportunidad se ha enfriado. |

> **Nota:** desde la tanda 18, el sistema pasa solo a `Expired` las hipótesis `Proposed` cuya feria ha pasado o queda a menos de 45 días. Esa expiración no cuenta como feedback tuyo ni entra en las métricas. Las hipótesis `Validated` nunca se auto-expiran. Si quieres que tu decisión enseñe algo al sistema, usa `Validated` o `Rejected`: un `Expired` puesto a mano no cuenta como veredicto.

### Señales

Las señales de feria nacen en `NEW` y las gestionas tú: el estado que les pones decide si el sistema trabaja esa feria. Consulta [Señales de feria: tu cola de decisión](#señales-de-feria-tu-cola-de-decisión).

| Estado | Significa | Quién lo pone |
|---|---|---|
| `NEW` | Feria descubierta, sin decidir. | El sistema |
| `REVIEWING` | La estás mirando. Opcional: no dispara nada. | Tú |
| `QUALIFIED` | Trabájala: si es del próximo trimestre (de 2 a 6 meses vista), el agente la investiga al momento y la mantiene en el reparto diario. Fuera de plazo se queda esperando, con una tarea ⏳. | Tú |
| `DISCARDED` | Ya no: el sistema no la toca. | Tú |
| `EXPIRED` | La fecha de la feria ya pasó. | Solo el sistema |

> **Nota:** cambiar el estado de una hipótesis no cambia el de su señal.

## Por qué tu feedback importa

> **Activo desde el 2026-10-07.** Tu feedback se captura automáticamente al cambiar el estado de una hipótesis.

El sistema no sabe de verdad si una hipótesis es buena: lo sabes tú. Cada decisión que tomas es una lección para él:

- Cuando **validas** una hipótesis sin tocarla, el sistema entiende que acertó.
- Cuando **editas** campos antes de validar, entiende que acertó en parte y aprende qué corregiste.
- Cuando **rechazas**, entiende que se equivocó.

Con esas decisiones, el equipo técnico ajusta qué expositores prioriza el Prospector, cómo calcula las cantidades y los presupuestos y qué productos recomienda. Cuantas más hipótesis revises, más rápido mejora y menos ruido ves.

Para que el feedback sea útil:

- **Decide siempre**, aunque sea rechazar. Una hipótesis olvidada en `Proposed` no enseña nada.
- **Edita en lugar de rechazar** cuando la idea es buena pero los números no. Así el sistema aprende la corrección exacta.
- **Cambia el estado desde Twenty**, no por otros canales. Es lo que el sistema lee.
- Si quieres dejar el motivo para tus compañeros, añade una nota en la ficha de la hipótesis.

## Preguntas frecuentes

### ¿Validar una hipótesis envía un email al cliente?

No. Validar solo cambia el estado de la hipótesis. El sistema no envía emails por su cuenta: un correo solo sale cuando tú pones `Reviewed` en **Email status** y pulsas **Enviar borrador de email**, o cuando lo envías a mano desde tu correo. Tú decides si contactas, a quién y cómo.

### El sistema se equivocó de contacto

El sistema elige la **dirección de email** (**Email to**) a partir de lo que la empresa publica y crea en **Personas** a quien la web publica con nombre y cargo, pero no decide quién es el decisor: el campo **Decision maker** viene vacío. Si **Email to** no es la dirección adecuada, cámbiala (el sistema no la volverá a tocar) y, si quieres, busca a la persona en **Personas** (o créala) y selecciónala en **Decision maker**. Si el campo ya tiene a alguien que no es, sustitúyelo. Ese cambio cuenta como una edición.

### ¿Por qué mis hipótesis no aparecen en Oportunidades?

Porque una hipótesis es una propuesta del sistema, no un trato. A **Oportunidades** solo llegan los tratos con tracción: cuando [alguien responde con interés](#personas-y-oportunidades) o cuando decides promocionar una hipótesis concreta. Así el pipeline refleja negocio real.

### La empresa ya es cliente

En esta versión, el sistema no comprueba si una empresa ya es cliente de PubliEXPE. Decide según el caso:

- **Es una cuenta tuya y el evento es una buena ocasión de venderle más:** valida la hipótesis y trabájala.
- **Es una cuenta de otro comercial:** avísale y, si la lleva él, rechaza la hipótesis.
- **El cliente no necesita nada:** rechaza.

En cualquier caso, tu decisión enseña al sistema qué empresas no debe proponer.

### Veo duplicados

Distingue dos casos:

- **La misma empresa con varias hipótesis de eventos distintos.** Es normal: hay una hipótesis por empresa y evento.
- **La misma empresa y el mismo evento dos veces.** No debería ocurrir: el sistema evita repetirlos. Si lo ves, no borres nada. Anota el nombre de la hipótesis y avisa al equipo técnico.

### Hoy no hay hipótesis nuevas

Abre **Commercial OS → Agent runs** y mira la ejecución de hoy:

- **Skipped:** no tienes ninguna feria en `QUALIFIED` vigente y dentro de plazo (de 2 a 6 meses vista), así que no había nada que trabajar. Es lo esperado hasta que califiques alguna. Si calificaste una y no pasó nada, mira si tienes la [tarea ⏳](#qué-ferias-calificar-las-del-próximo-trimestre) en tu bandeja: está fuera de plazo.
- **Success** y 0 hipótesis nuevas: las ferias calificadas no tenían expositores nuevos con encaje, o ya estaban registrados. El campo **Result** detalla cuántos se descartaron y por qué.
- **Partial** o **Failed**: algo falló. Avisa al equipo técnico e indica la fecha.
- **No hay ejecución de hoy:** avisa al equipo técnico.

### ¿Son fiables las cantidades y los presupuestos?

Son estimaciones del sistema basadas en el tamaño de la empresa y del evento. Úsalos como punto de partida y corrígelos con lo que sepas. El presupuesto no incluye IVA y no es un presupuesto formal.

### ¿Cuánto cuesta esto?

El sistema usa un modelo de inteligencia artificial de pago por uso. Una ejecución del Prospector cuesta unos **0,006 €** por cada tres expositores analizados (cifra medida con un evento de ejemplo). El coste crece con el número de expositores y de ferias calificadas; si no hay ninguna, la tarea diaria no gasta nada. El descubrimiento semanal de ferias cuesta unos **0,07 € por sector y semana**: con los seis sectores, unos 0,42 € a la semana. Puedes ver el coste real de cada ejecución en el campo **Cost** de **Commercial OS → Agent runs**.

### ¿Qué es la "traza" (*Trace*) de una ejecución?

Es el registro detallado de cada paso que dio el sistema. Es una herramienta para el equipo técnico: no la necesitas en tu rutina.

## Siguientes pasos

- Si eres del equipo técnico, consulta el [runbook de operación local](runbook-local.md).
- Para entender el diseño completo del sistema, consulta el [LLD v0.1](LLD-0.1-publiexpe-commercial-os.md) y la [especificación del MVP-0](LLD-0.2-especificacion.md).
