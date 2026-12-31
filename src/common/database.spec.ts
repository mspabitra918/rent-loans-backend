import { databaseOptions } from './database';

const parts = { DB_HOST: 'local', DB_PORT: '5433', DB_NAME: 'app', DB_USER: 'me', DB_PASSWORD: 'p@ss', DB_SSL: 'false' };

test('DATABASE_URL wins over the DB_* values', () => {
  const o = databaseOptions({ ...parts, DATABASE_URL: 'postgresql://u:p%40ss@db.test/main?channel_binding=require&sslmode=require' });
  expect(o).toMatchObject({ host: 'db.test', port: 5432, database: 'main', username: 'u', password: 'p@ss', dialectOptions: { ssl: { rejectUnauthorized: true } } });
});

test('DB_* values are used when DATABASE_URL is missing or empty', () => {
  for (const env of [parts, { ...parts, DATABASE_URL: '' }])
    expect(databaseOptions(env)).toMatchObject({ host: 'local', port: 5433, database: 'app', username: 'me', password: 'p@ss', dialectOptions: {} });
});
