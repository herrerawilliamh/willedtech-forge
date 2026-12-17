import { resolve } from 'node:path';
import pg from 'pg';
import { buildApp, buildRunApp } from './app.js';
import { loadEnv } from './config.js';
import { createPgDatabase } from './db/client.js';
import { createBetterAuth } from './modules/auth/better-auth.js';
import { createFsBlobStore } from './modules/blob/store.js';

const env = loadEnv();
const dist = resolve(import.meta.dirname, '../..');
const db = await createPgDatabase(env.DATABASE_URL);
const authPool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 5, options: '-c search_path=auth' });
const secure = env.NODE_ENV === 'production';
const auth = createBetterAuth({ pool: authPool, secret: env.BETTER_AUTH_SECRET, appOrigin: env.APP_ORIGIN, secure });
const blobs = createFsBlobStore(env.BLOB_DIR);
const config = {
  appOrigin: new URL(env.APP_ORIGIN).origin, runOrigin: new URL(env.RUN_ORIGIN).origin,
  maxResourcesPerTenant: env.MAX_RESOURCES_PER_TENANT, secureCookies: secure, trustProxy: env.trustProxyList,
  webDir: resolve(dist, 'web'), runtimeDir: resolve(dist, 'runtime'),
};
const app = await buildApp({ db, blobs, config, resolveUser: auth.resolve, authHandler: auth.handler, logger: true });
const run = await buildRunApp({ db, blobs, config, logger: true });
await app.listen({ host: env.HOST, port: env.PORT });
await run.listen({ host: env.HOST, port: env.RUN_PORT });

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, async () => {
    await Promise.allSettled([app.close(), run.close()]);
    await Promise.allSettled([db.close(), authPool.end()]);
    process.exit(0);
  });
}
