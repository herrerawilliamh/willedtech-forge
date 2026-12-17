import { betterAuth } from 'better-auth';
import type { Pool } from 'pg';
import type { AuthHandler, SessionResolver } from './session.js';

/**
 * Better Auth con email+contraseña, tablas en el esquema auth (snake_case) y cookie __Host-.
 * NO_VERIFICADO contra Postgres real en este entorno (sin Docker); cubrir en L1-CI.
 */
export function createBetterAuth(opts: { pool: Pool; secret: string; appOrigin: string; secure: boolean }) {
  const ts = { createdAt: 'created_at', updatedAt: 'updated_at' };
  const auth = betterAuth({
    database: opts.pool,
    secret: opts.secret,
    baseURL: opts.appOrigin,
    basePath: '/api/auth',
    trustedOrigins: [opts.appOrigin],
    emailAndPassword: { enabled: true, minPasswordLength: 12, maxPasswordLength: 128 },
    rateLimit: { enabled: true, window: 60, max: 20 },
    user: { modelName: 'user', fields: { emailVerified: 'email_verified', ...ts } },
    session: {
      modelName: 'session',
      fields: { expiresAt: 'expires_at', ipAddress: 'ip_address', userAgent: 'user_agent', userId: 'user_id', ...ts },
    },
    account: {
      modelName: 'account',
      fields: {
        accountId: 'account_id', providerId: 'provider_id', userId: 'user_id', accessToken: 'access_token',
        refreshToken: 'refresh_token', idToken: 'id_token', accessTokenExpiresAt: 'access_token_expires_at',
        refreshTokenExpiresAt: 'refresh_token_expires_at', ...ts,
      },
    },
    verification: { modelName: 'verification', fields: { expiresAt: 'expires_at', ...ts } },
    advanced: {
      useSecureCookies: opts.secure,
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', path: '/', secure: opts.secure },
      cookies: opts.secure
        ? { session_token: { name: '__Host-forge.session_token' }, session_data: { name: '__Host-forge.session_data' } }
        : undefined,
    },
  });
  const handler: AuthHandler = (req) => auth.handler(req);
  const resolve: SessionResolver = async (req) => {
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
    const s = await auth.api.getSession({ headers });
    return s?.user.id ?? null;
  };
  return { handler, resolve };
}
