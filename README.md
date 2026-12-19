# Forge by WillEdTech

Taller local de recursos para el docente. Forge corre en su PC, guarda los proyectos en una biblioteca de archivos
y los envía a un curso de Author como paquete `forge-paquete-v1`. Author es quien los muestra y comparte.
Diseño: `docs/superpowers/specs/2026-12-17-forge-local-paquetes-design.md`.

## Arquitectura (modo local)
- Un proceso Node (≥ 20.19, el mismo que pide Author) escucha solo en `127.0.0.1`.
- **App** en `http://localhost:8620`: interfaz React y API local (`/api`), que lee y escribe archivos.
  Solo atiende `Host` `localhost:8620`/`127.0.0.1:8620` (DNS rebinding) y solo acepta escrituras con `Origin: http://localhost:8620` (CSRF).
- **Motor** en `http://127.0.0.1:8621/runtime/`: render de Mermaid en un iframe `sandbox` sin `allow-same-origin`.
- **Biblioteca**: `<Documentos>/WillEdTech Forge/<id>/` con `proyecto.json` y `versiones/<n>.json` (sin base de datos).
- El servidor multi-tenant de L1 (PostgreSQL, cuentas, publicación) quedó en la etiqueta `l1-servidor` (`docs/adr/0004-l1-servidor-congelado.md`).

## Uso en Windows
Doble clic en el acceso directo **Forge** (en esta carpeta y en el Escritorio): abre Forge sin ninguna ventana. La primera vez, si aún no existe, haga doble clic en `Iniciar Forge.cmd`, que lo crea (o ejecute `scripts\bandeja\crear-acceso-directo.ps1`). Forge comprueba Node ≥ 20.19, arranca Forge sin ventana (o reutiliza el que ya corre) y abre `http://localhost:8620`. Forge queda como icono en la bandeja, junto al reloj: clic derecho → «Abrir Forge» o «Salir de Forge». Si algo falla, el registro está en `%TEMP%\willedtech-forge-error.log`.
Tras «Enviar a un curso», Forge escribe `<curso>\public\actividades\forge-<id>\` (la versión anterior va a `<curso>\respaldos\`)
y muestra la línea `oc-l-web` para pegar en la semana de Author. Aceptación de punta a punta: `docs/acceptance.md`.

## Crear un recurso
«Nuevo recurso» ofrece cinco formas (la quinta, la IA, más abajo); todas pasan por la misma validación antes de salir hacia Author:

- **Diagrama (Mermaid):** se escribe el código y se exporta con dos imágenes (claro y oscuro).
- **Péndulo** y **Preguntas con retroalimentación:** se llena un formulario; Forge genera el HTML al guardar.
  «Pasar a código» convierte el recurso en HTML editable (después no se vuelve al formulario).
- **Código HTML:** se pega o se escribe un `index.html` autocontenido (máximo 1 MB, sin red: la CSP del paquete bloquea
  `fetch` y los recursos externos, y el validador rechaza `src`/`href` hacia internet nombrando la URL).

Los recursos HTML se ven en una **vista previa igual a la de Author** (iframe `sandbox="allow-scripts allow-forms"` del origen
`127.0.0.1:8621`, 1280×720) con una sonda que informa errores, bloqueos de CSP y controles dentro de la zona reservada de Author
(240×64 abajo a la derecha). «Enviar a un curso» solo se activa cuando la vista está «Lista para Author». La sonda nunca va en el paquete.

## Usar la IA
«Nuevo recurso» → «Pedírselo a la IA»: el docente describe lo que quiere y Claude (`claude-opus-5-5`) escribe un HTML de un solo
archivo con las reglas del paquete. En un recurso de código, «Pedir cambios a la IA» modifica la versión guardada.

- **Clave del docente:** botón «IA» del encabezado. Se crea en `https://platform.claude.com/` y el uso se cobra a esa cuenta.
  Forge la guarda en el almacén de credenciales de Windows (recurso `WillEdTech Forge`, usuario `anthropic`). Nunca vuelve a la
  interfaz ni va a la biblioteca, a los paquetes o a los registros. Sin clave, el modo IA aparece desactivado.
- **Qué se envía a Anthropic:** solo la descripción, el HTML vigente (si se piden cambios) y las instrucciones de Forge.
  No escribas datos de estudiantes.
- **Validación:** lo generado pasa por la misma validación que el código pegado. Si falla, Forge reintenta una vez con los errores;
  si vuelve a fallar, no guarda nada y muestra los errores. Después, la vista previa decide si se puede enviar.
- Generar tarda de 1 a 3 minutos; «Cancelar» (o cerrar la pestaña) detiene la llamada y no guarda nada.
- Decisión y riesgos: `docs/adr/0005-proveedor-de-ia-y-clave.md`.

## Desarrollo
```bash
npm ci
npm run typecheck && npm run lint && npm run build && npm test
npm start          # http://localhost:8620
```
Variables opcionales: `.env.example` (`FORGE_APP_PORT`, `FORGE_RUN_PORT`, `FORGE_BIBLIOTECA`, `FORGE_IA_MODELO`, `FORGE_IA_ALMACEN`).

## Licencia
Propietaria (`LICENSE`). Avisos de terceros: `npm run licenses` → `THIRD_PARTY_NOTICES.md`.
