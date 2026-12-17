// Genera THIRD_PARTY_NOTICES.md con las dependencias de producción y sus licencias.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const tree = JSON.parse(execFileSync('npm', ['ls', '--omit=dev', '--all', '--json', '--long'], { encoding: 'utf8', maxBuffer: 64 << 20 }));
const seen = new Map();
(function walk(deps = {}) {
  for (const [name, d] of Object.entries(deps)) {
    const key = `${name}@${d.version}`;
    if (!d.version || seen.has(key)) continue;
    let text = '';
    if (d.path && existsSync(d.path)) {
      const f = readdirSync(d.path).find((x) => /^(licen[cs]e|copying|notice)/i.test(x));
      if (f) text = readFileSync(join(d.path, f), 'utf8').trim();
    }
    seen.set(key, { name, version: d.version, license: d.license ?? 'UNKNOWN', text });
    walk(d.dependencies);
  }
})(tree.dependencies);

const rows = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
const out = ['# Third-party notices', '', 'Forge by WillEdTech incluye los siguientes componentes de código abierto.', ''];
for (const r of rows) out.push(`## ${r.name} ${r.version} — ${r.license}`, '', r.text ? '```\n' + r.text + '\n```' : '_Sin archivo de licencia en el paquete._', '');
writeFileSync('THIRD_PARTY_NOTICES.md', out.join('\n'));
const bad = rows.filter((r) => !/MIT|Apache-2\.0|ISC|BSD|0BSD|BlueOak|Unlicense|CC0|Python-2\.0|MPL-2\.0/i.test(String(r.license)));
console.log(`${rows.length} paquetes; licencias a revisar: ${bad.map((r) => `${r.name}@${r.version}(${r.license})`).join(', ') || 'ninguna'}`);
