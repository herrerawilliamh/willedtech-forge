import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

const SCRIPT = join(import.meta.dirname, '../../deploy/postgres/init/01-roles.sh');

/**
 * El SQL real de deploy/postgres/init/01-roles.sh (el heredoc de psql), con contraseñas
 * aleatorias y el nombre de la base indicado. Las pruebas usan el mismo SQL que producción:
 * si 01-roles.sh cambia, las pruebas cambian con él (sin réplicas a mano).
 */
export function rolesSql(database: string): string {
  const src = readFileSync(SCRIPT, 'utf8');
  const m = /<<'SQL'\n([\s\S]*?)\nSQL\n/.exec(src);
  if (!m) throw new Error('01-roles.sh: heredoc SQL not found');
  const pw = () => `'${randomBytes(18).toString('hex')}'`;
  return m[1]!
    .replace(":'owner_pw'", pw())
    .replace(":'app_pw'", pw())
    .replace(/ALTER DATABASE forge OWNER/, `ALTER DATABASE ${database} OWNER`);
}
