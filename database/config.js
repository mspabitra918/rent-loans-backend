require('dotenv').config({ quiet: true });

const base = {
  username: process.env.DB_USER,
  password: process.env.DB_PASSWORD || undefined,
  database: process.env.DB_NAME,
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  dialect: 'postgres',
  logging: false,
  seederStorage: 'sequelize',
  dialectOptions:
    process.env.DB_SSL === 'true'
      ? { ssl: { require: true, rejectUnauthorized: true, ca: process.env.DB_SSL_CA || undefined } }
      : {},
};

module.exports = {
  development: base,
  test: { ...base, database: process.env.DB_NAME_TEST || 'rent_loan_test' },
  production: base,
};
