import * as pg from 'pg';

type Env = Record<string, string | undefined>;

/** DATABASE_URL wins when set; otherwise the separate DB_* values are used. Keep in step with database/config.js. */
export function databaseOptions(env: Env) {
  const ca = env.DB_SSL_CA || undefined;
  const ssl = (on: boolean) => (on ? { ssl: { require: true, rejectUnauthorized: true, ca } } : {});
  // Sequelize loads pg by a computed name, which serverless bundlers (Vercel) cannot see. Importing it here ships it.
  const base = { dialect: 'postgres' as const, dialectModule: pg };

  if (env.DATABASE_URL) {
    const url = new URL(env.DATABASE_URL);
    const mode = url.searchParams.get('sslmode');
    return {
      ...base,
      host: url.hostname, port: Number(url.port || 5432),
      database: decodeURIComponent(url.pathname.slice(1)),
      username: decodeURIComponent(url.username), password: decodeURIComponent(url.password) || undefined,
      dialectOptions: ssl(mode ? mode !== 'disable' : env.DB_SSL === 'true'),
    };
  }
  return {
    ...base,
    host: env.DB_HOST || 'localhost', port: Number(env.DB_PORT || 5432),
    database: env.DB_NAME, username: env.DB_USER, password: env.DB_PASSWORD || undefined,
    dialectOptions: ssl(env.DB_SSL === 'true'),
  };
}
