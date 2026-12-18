/**
 * Sonda de la vista previa: se inyecta solo en `/vista/<token>/` (nunca en el paquete exportado).
 * Informa al padre errores, violaciones de CSP y controles dentro de la zona reservada de Author.
 * Es una ayuda, no una garantía: el código del docente corre en el mismo documento y podría imitarla;
 * lo que decide si el paquete sale es `validatePackage` en el servidor.
 */

/**
 * ¿El rectángulo se cruza con la zona reservada (240×64 abajo a la derecha de 1280×720, escalada al viewport)?
 * Autocontenida (solo literales): se incrusta en la sonda con `.toString()`.
 */
export function ocupaZonaReservada(r: { x: number; y: number; w: number; h: number }, vw: number, vh: number): boolean {
  const zw = 240 * (vw / 1280);
  const zh = 64 * (vh / 720);
  return r.w > 0 && r.h > 0 && r.x < vw && r.x + r.w > vw - zw && r.y < vh && r.y + r.h > vh - zh;
}

const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

/** JS de la sonda; `appOrigin` es el único destino de sus mensajes. */
export function probeJs(appOrigin: string): string {
  return `(function () {
  "use strict";
  var destino = ${json(appOrigin)};
  var padre = window.parent;
  var ocupa = ${ocupaZonaReservada.toString()};
  function enviar(m) { m.fuente = "forge-sonda"; try { padre.postMessage(m, destino); } catch (e) { /* sin padre */ } }
  function texto(v) { return String(v == null ? "" : v).slice(0, 300); }
  addEventListener("error", function (e) {
    var t = e.target;
    if (t && t !== window && t.tagName) enviar({ tipo: "error", mensaje: "No se pudo cargar <" + t.tagName.toLowerCase() + ">" });
    else enviar({ tipo: "error", mensaje: texto(e.message || "Error de JavaScript") + (e.lineno ? " (línea " + e.lineno + ")" : "") });
  }, true);
  addEventListener("unhandledrejection", function (e) {
    var r = e.reason;
    enviar({ tipo: "error", mensaje: "Promesa rechazada: " + texto(r && r.message ? r.message : r) });
  });
  document.addEventListener("securitypolicyviolation", function (e) {
    enviar({ tipo: "csp", bloqueado: texto(e.blockedURI), directiva: texto(e.violatedDirective) });
  });
  addEventListener("load", function () {
    setTimeout(function () {
      var vw = document.documentElement.clientWidth || innerWidth, vh = document.documentElement.clientHeight || innerHeight;
      var zona = [];
      var els = document.querySelectorAll("button, a[href], input, select, textarea, [tabindex], [onclick]");
      for (var i = 0; i < els.length && zona.length < 20; i++) {
        var el = els[i], cs = getComputedStyle(el), b = el.getBoundingClientRect();
        if (cs.display === "none" || cs.visibility === "hidden" || el.closest("[hidden]")) continue;
        if (ocupa({ x: b.left, y: b.top, w: b.width, h: b.height }, vw, vh)) {
          var t = (el.innerText || el.value || el.getAttribute("aria-label") || "").trim().slice(0, 60);
          zona.push(t || "<" + el.tagName.toLowerCase() + ">");
        }
      }
      enviar({ tipo: "listo", zonaOcupada: zona });
    }, 2000);
  });
})();`;
}

const HEAD = /<head(?:\s[^>]*)?>/i;
const DOCTYPE = /^\s*<!doctype[^>]*>/i;

/** La sonda va como primer `<script>` dentro de `<head>` (o al inicio si no hay `<head>`), antes del código del docente. */
export function injectProbe(html: string, appOrigin: string): string {
  const tag = `<script>${probeJs(appOrigin)}</script>`;
  const head = HEAD.exec(html);
  if (head) {
    const at = head.index + head[0].length;
    return `${html.slice(0, at)}${tag}${html.slice(at)}`;
  }
  const doctype = DOCTYPE.exec(html);
  const at = doctype ? doctype[0].length : 0;
  return `${html.slice(0, at)}${tag}${html.slice(at)}`;
}
