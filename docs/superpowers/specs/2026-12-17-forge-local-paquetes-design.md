# Forge local + paquetes para Author · diseño

- **Fecha:** 2026-12-17
- **Estado:** borrador para aprobación de William
- **Reemplaza la dirección de:** Forge L1 como servicio multi-tenant (`docs/adr/0001`), que queda congelado en el commit `f4870c1`.

## 1. Intención y por qué

Author arma las diapositivas que el docente proyecta y usa con Interact. Construir algo complejo **dentro** de una diapositiva
(un juego, una simulación, un diagrama elaborado) es muy difícil en Author. Forge nace para eso: es el **taller** donde el
docente crea el recurso, y Author es el **escenario** que lo muestra, lo sirve y lo comparte. Interact es el **público** (participación en vivo).

Decisiones de William en la conversación del 2026-12-17:
- Forge es **un instalador en el PC**, para **un docente solo**.
- Forge **no** comparte: lo que hace Forge pasa a Author, y **Author comparte**.
- Camino elegido: **Forge como app local separada**, conectada a Author por un **paquete** (camino 3), no fusionado en Author ni abandonado.

Esto coincide con la concepción original de marca (`willedtech-brand/BRAND.md §14`): Forge fabrica recursos (diagramas,
simulaciones, interactivos, animaciones, código, paquetes) y otras plataformas los insertan (Author, Campus, Learning, LMS).

## 2. Evidencia de la prueba desechable (2026-12-17)

Un curso nuevo generado con Author 1.7.2 recibió una carpeta `public/actividades/forge-pendulo/` (`index.html` + `forge.json`)
y **una línea** en la semana:

```markdown
<!-- .slide: class="oc-demo oc-l-web" data-background-iframe="{{BASE_URL}}actividades/forge-pendulo/index.html" data-background-interactive -->
```

En Chrome a 1280×720 la simulación corrió dentro del iframe aislado de Author (`template/src/plugins/web.mjs`,
`sandbox="allow-scripts allow-forms"`, nunca `allow-same-origin`) **sin cambiar Author**. Aprendizajes:
1. El mecanismo de inserción ya existe y está auditado en Author (`oc-l-web`).
2. Los controles de navegación de Author (abajo a la derecha) tapan el contenido del paquete → hace falta una **zona reservada**.
3. Dentro del iframe opaco no hay `localStorage`, cookies, `parent`/`top` útiles → el paquete no puede depender de ellos.
4. Hoy insertar es manual (copiar carpeta + escribir la línea).
5. El lienzo de la diapositiva es 1280×720; el paquete debe adaptarse.

## 3. Objetivos, no objetivos, antiobjetivos

**Objetivos (v1)**
- El docente instala Forge con doble clic, sin Docker, con el mismo Node que ya pide Author.
- Crea un recurso, lo ve en vista previa aislada y lo **envía a un curso de Author** como paquete.
- Author lo inserta en una diapositiva con un botón y lo puede **actualizar** cuando el docente cambia el original en Forge.
- El paquete funciona en el curso publicado **sin Forge instalado** (estudiantes, GitHub Pages, PDF con tarjeta estática).

**No objetivos (v1)**
- Compartir desde Forge, enlaces públicos, cuentas, varias personas u organizaciones.
- Forge en la nube o en la VPS.
- Integración directa con Interact (se hace después, a través de Author; ver §9).
- Motores pesados que exigen otras instalaciones (Manim/Python, vídeo).

**Antiobjetivos** (sería un fracaso aunque funcione)
- Que el docente no sepa qué versión del recurso está proyectando.
- Que un paquete pueda leer o alterar Author, OpenClass o Interact.
- Que el código pegado o generado por IA pueda sacar datos del equipo o de los estudiantes.
- Que instalar o actualizar Forge borre recursos del docente.
- Que Author dependa de Forge para mostrar un curso.

## 4. Restricciones

- **Node:** Author pide `>=20.19.0`; Forge L1 pide `>=24 <25`. El docente solo tendrá el Node de Author: **Forge local debe correr en Node ≥20.19** (o traer su propio runtime; ver §8).
- **Puertos ocupados por Author:** `8600` (curso; Interact solo autoriza ese origen) y `8610` (editor de Author). Forge no puede usarlos.
- **Aislamiento del motor:** el código que el docente escribe en Forge se ejecuta solo en un origen distinto del de la app de Forge,
  en iframe `sandbox` sin `allow-same-origin` (ya implementado en L1: `src/web/Runtime.tsx`, `src/runtime/`).
  El "gate" de ADR 0001 (dominio registrable propio antes de código activo no confiable) se pensó para un servicio público con muchos autores.
  En local el autor del código es el mismo docente; hay que **reemplazarlo con un ADR 0003** que acepte el modelo local y sus límites.
- **Marca:** `BRAND.md §14` (sin cabecera de Forge dentro del recurso; con `prefers-reduced-motion` el recurso no arranca solo; controles de 44 px con foco visible).
- **Cambios en otro repositorio:** el botón de Author vive en `willedtech-author` y es una tarea aparte con su propia auditoría.

## 5. Caminos considerados

| Camino | Qué es | Por qué no / por qué sí |
|---|---|---|
| 1. Solo Author | Todo se crea dentro de Author | Reproduce el problema que originó Forge; Author se vuelve pesado hasta para una presentación simple. Descartado. |
| 2. Forge dentro de Author | Misma app e instalador | Acopla motores (p. ej. Manim/Python) al editor de diapositivas; reusar en Campus exige separar medio producto. Descartado. |
| **3. Forge separado + paquete** | Forge exporta una carpeta autocontenida; Author la inserta con `oc-l-web` | **Elegido por William.** Reusa lo que Author ya tiene; riesgo de fricción y de versiones mitigado con botones y validación (§6, §7). |

Revisión independiente (GPT vía Crew44, 2026-12-17) llegó a la misma recomendación y propuso tomar de 2 la **experiencia**
(botones en Author) sin el acoplamiento técnico.

## 6. El contrato: paquete Forge v1

Un paquete es una carpeta. En el curso vive en `public/actividades/forge-<id>/`.

```
forge-<id>/
  forge.json        manifiesto (obligatorio)
  index.html        entrada (obligatoria)
  miniatura.png     1280×720, para miniaturas/PDF de Author (opcional; si falta, Author usa la de marca por tipo)
  ...               recursos propios con rutas relativas
```

`forge.json` (borrador; el builder fija el esquema exacto con Zod y una prueba):

```json
{
  "contrato": "forge-paquete-v1",
  "id": "pendulo-simple",
  "titulo": "Péndulo simple",
  "tipo": "simulacion",
  "version": 3,
  "entrada": "index.html",
  "descripcion": "Texto alternativo para lectores de pantalla y para la tarjeta estática.",
  "requisitos": { "red": false, "almacenamiento": false, "sandbox": "allow-scripts allow-forms" },
  "origen": { "aplicacion": "WillEdTech Forge", "proyecto": "<id del proyecto en la biblioteca de Forge>", "exportado": "2026-12-17T15:00:00Z" }
}
```

Reglas que **Forge valida antes de exportar** (el paquete no sale si falla una):
1. `id` estable por proyecto (`[a-z0-9-]`, ≤ 60): actualizar = misma carpeta, `version` mayor.
2. Solo rutas relativas dentro de la carpeta; sin URLs externas en v1 (`requisitos.red=false`). `index.html` lleva una CSP en `<meta>` que lo impone (`default-src 'self' 'unsafe-inline' data: blob:; connect-src 'none'`).
3. No usa `localStorage`, `sessionStorage`, `indexedDB`, cookies, `window.parent`/`top`, `window.open` (comprobación estática + carga de prueba en el mismo sandbox de Author).
4. Se adapta a 1280×720 y deja libre la **zona reservada** de Author: 240×64 px en la esquina inferior derecha.
5. Con `prefers-reduced-motion: reduce` no arranca solo; controles de 44 px con foco visible.
6. Tamaño total ≤ 20 MB (decisión del builder si una prueba real pide otro valor).

Tipos v1 (taxonomía de `products/forge/miniaturas/miniaturas.json`): `diagrama` (Mermaid, ya existe en L1), `interactivo` y `simulacion`. Los demás tipos quedan reservados en el esquema.

## 6.1 Tres formas de crear (decisión de William: las tres en v1)

Las tres terminan en **el mismo proyecto** (HTML/JS/CSS editable, o Mermaid) y pasan por **la misma vista previa aislada y la misma
validación de §6**. Ninguna exporta sin pasarla. El docente puede pasar de una a otra en el mismo proyecto.

| Forma | Para quién | Cómo funciona |
|---|---|---|
| **Plantilla** | Docente que no programa | Elige una plantilla (v1: péndulo, preguntas con retroalimentación, diagrama Mermaid) y llena un **formulario** (textos, números, respuestas). El proyecto guarda la plantilla, su versión y los valores; el código se genera de ahí. |
| **Código** | Docente que encontró o escribió código | Pega o edita HTML/JS/CSS en el editor (CodeMirror, ya existe). Al pasar una plantilla a código, el proyecto deja de regenerarse desde el formulario (Forge lo avisa antes). |
| **IA** | Cualquiera | Describe lo que quiere ("un juego de arrastrar conceptos al ciclo del agua"); Forge pide el código a un modelo con las reglas de §6 en las instrucciones, lo muestra en vista previa y el docente lo acepta, pide cambios o lo edita como código. |

Consecuencias:
- **El código pegado o generado se trata como no confiable**, aunque lo use el propio docente: solo se ejecuta en el motor aislado
  (origen `127.0.0.1`, `sandbox` sin `allow-same-origin`) y el paquete exportado solo en el iframe aislado de Author. El CSP del paquete
  (`connect-src 'none'`) impide que envíe datos de estudiantes. Esto lo formaliza el ADR 0003.
- **IA, decisiones mías:** el docente pone **su propia clave** del proveedor (Claude por defecto; el proveedor es intercambiable). La clave se
  guarda en el almacén de credenciales de Windows, nunca en archivos del proyecto ni en el paquete. Forge avisa que la descripción se envía
  al proveedor y nunca envía datos de estudiantes. Sin clave, el modo IA aparece desactivado con instrucciones; las otras dos formas funcionan igual.
- **Biblioteca:** cada versión guarda cómo se creó (plantilla+valores, código, o IA con la descripción usada) para poder volver atrás.

**Hitos de v1** (*decisión mía*): 1) quitar el servidor L1 y montar biblioteca + exportación con validación; 2) plantillas y modo código;
3) modo IA; 4) botón de Author (otro repositorio). v1 se entrega con 1–3; 4 no la bloquea (§10).

## 7. Cómo viaja un recurso de Forge a Author

1. **Biblioteca de Forge:** cada proyecto es una carpeta en `Documentos\WillEdTech Forge\<id>\` con su fuente editable y su historial de versiones
   (archivos, sin base de datos). *Decisión mía:* archivos visibles en Documentos para que el docente los respalde como cualquier documento.
2. **"Enviar a un curso"** en Forge: el docente elige la carpeta del curso (Forge recuerda los cursos usados; por defecto busca en `D:\OpenClass\Cursos`
   o donde Author los tenga). Forge valida (§6) y escribe `public/actividades/forge-<id>/`. Si ya existía, guarda la versión anterior en
   `respaldos/forge-<id>-v<n>/` del curso antes de reemplazar.
3. **Author:** su editor lista los paquetes que encuentra en `public/actividades/*/forge.json` y ofrece **"Insertar recurso de Forge"**,
   que escribe la diapositiva `oc-l-web` (la línea de §2, con el título del manifiesto y `Notes:` con id y versión).
   Muestra la versión insertada y avisa si en la carpeta hay una más nueva.
4. **"Editar original"** (v1.1): desde Author abre `http://localhost:<puerto de Forge>/proyecto/<id>` si Forge está corriendo; si no, explica cómo iniciarlo.

## 8. Qué queda y qué sale del Forge actual

| Se conserva | Sale del modo local (queda en `f4870c1` para un futuro Forge en la nube) |
|---|---|
| Editor CodeMirror y vista previa (`src/web/Editor.tsx`, `Runtime.tsx`, `src/runtime/`) | PostgreSQL, migraciones, RLS, roles (`migrations/`, `src/server/db/`) |
| Protocolo app↔motor (`src/runtime/protocol.ts`) y CSP del motor | Organizaciones, membresías, cuotas (`modules/tenants`, `modules/resources` tal como están) |
| Validador PNG (miniaturas) | Better Auth y cuentas (`modules/auth`) |
| Tema claro/oscuro, marca | Publicación con token, revocación, origen RUN público `/p/*`, GC de blobs |
| Pruebas del motor y del protocolo | Docker Compose, `deploy/`, script de aceptación PG17 |

La app local sigue con dos orígenes en loopback (app en `localhost:<p>`, motor en `127.0.0.1:<p+1>`), como hoy.
*Decisión mía:* puertos `8620`/`8621`, lejos de los de Author.

**Instalación y actualización** (*decisión mía*, siguiendo el estilo de Author): carpeta del programa en `%LOCALAPPDATA%\WillEdTech\Forge\app`,
datos en `Documentos\WillEdTech Forge\`. Tres comandos de doble clic: `Instalar Forge.cmd` (comprueba Node, pregunta antes de instalar
dependencias), `Iniciar Forge.cmd` (reutiliza el servidor si ya corre, abre el navegador) y `Actualizar Forge.cmd` (consulta la versión,
pregunta, nunca toca `Documentos`). La forma de distribución (paquete npm como Author, o zip con Node incluido para no depender del Node de Author)
la elige el builder con una prueba en un Windows limpio.

## 9. Interact (después de v1)

Una simulación individual es de Forge. Una actividad sincronizada entre estudiantes necesita Interact. El camino previsto: el paquete emite
eventos por `postMessage` hacia la diapositiva de Author, y Author, que ya habla con Interact (`AUTHOR-CONTRATO-v1`), decide qué enviar.
Forge nunca habla con Interact directamente. Se diseña cuando haya un caso real.

## 10. Decisiones tomadas tras la revisión del builder (marcadas como mías; William puede cambiarlas)

- **Código del servidor L1:** se **elimina** del árbol en la rama de Forge local (primer hito: quitar y simplificar), con la etiqueta
  `l1-servidor` sobre `f4870c1` como único registro. No se mantienen dos modos compilando: eso arrastraría `pg`, `better-auth` y
  Fastify al árbol y choca con Node ≥20.19.
- **Definición de v1 sin el botón de Author:** Forge v1 se entrega cuando exporta al curso y, tras exportar, **muestra la línea `oc-l-web`
  lista para copiar**. El botón "Insertar recurso de Forge" de Author es el segundo hito (otro repositorio) y no bloquea v1.
- **Plataforma:** Windows primero (los `.cmd`, como Author). Rutas siempre con las API de Node (`os.homedir()`, `path`), nunca
  `%VAR%` en el código, para que macOS/Linux sea solo otro lanzador.
- **Tarjeta estática de Author:** hoy `web.mjs` arma la tarjeta (miniaturas/PDF) solo con el `h1`/`h2` y la URL; usar `miniatura.png` y
  `descripcion` de `forge.json` es parte de la tarea de Author.

## 11. Lo que queda para el builder

- Esquema exacto de `forge.json` y su validador; comprobaciones estáticas y de carga en sandbox.
- Formato del historial de versiones en la biblioteca.
- Formato de plantilla (esquema del formulario + generador) y las tres iniciales de §6.1.
- Instrucciones del modelo para el modo IA y cómo se reintenta cuando el código generado no pasa la validación.
- Cómo bajar la exigencia de Node a ≥20.19 (dependencias que lo impidan) o empaquetar Node.
- ADR 0003 (modelo de seguridad local que reemplaza el gate de ADR 0001 §2) y ADR 0004 (L1 servidor congelado).
- El cambio en Author va como tarea separada en `willedtech-author`, con su propia auditoría.
