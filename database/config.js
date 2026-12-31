require('dotenv').config({ quiet: true });

const env = process.env;
const ssl = (on) =>
  on ? { ssl: { require: true, rejectUnauthorized: true, ca: env.DB_SSL_CA || undefined } } : {};
const common = { dialect: 'postgres', logging: false, seederStorage: 'sequelize' };

const fromParts = {
  ...common,
  username: env.DB_USER,
  password: env.DB_PASSWORD || undefined,
  database: env.DB_NAME,
  host: env.DB_HOST || 'localhost',
  port: Number(env.DB_PORT || 5432),
  dialectOptions: ssl(env.DB_SSL === 'true'),
};

function fromUrl(value) {
  const url = new URL(value);
  const mode = url.searchParams.get('sslmode');
  return {
    ...common,
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password) || undefined,
    database: decodeURIComponent(url.pathname.slice(1)),
    host: url.hostname,
    port: Number(url.port || 5432),
    dialectOptions: ssl(mode ? mode !== 'disable' : env.DB_SSL === 'true'),
  };
}

// DATABASE_URL wins when set. Keep in step with src/common/database.ts.
const base = env.DATABASE_URL ? fromUrl(env.DATABASE_URL) : fromParts;

module.exports = {
  development: base,
  // Tests drop every table, so they never use DATABASE_URL.
  test: { ...fromParts, database: env.DB_NAME_TEST || 'rent_loan_test' },
  production: base,
};
