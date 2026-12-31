const { execFileSync } = require('child_process');
const { randomBytes } = require('crypto');
require('dotenv').config({ quiet: true });

module.exports = async () => {
  const database = process.env.DB_NAME_TEST || 'rent_loan_test';
  if (!database.includes('test')) throw new Error(`Refusing to reset "${database}": the test database name must contain "test".`);
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URL: '', DB_NAME: database, SITE_URL: 'https://loans.test', TRUST_PROXY_HOPS: '1',
    ENCRYPTION_KEY: randomBytes(32).toString('hex'), HASH_KEY: randomBytes(32).toString('hex'), JWT_SECRET: randomBytes(32).toString('hex'),
    SEED_ADMIN_EMAIL: 'admin@loans.test', SEED_ADMIN_PASSWORD: 'correct-horse-battery',
    OTP_REQUIRED: 'true', SMS_DRIVER: 'log', EMAIL_DRIVER: 'log', ALERT_PHONES: '+12125550100', TURNSTILE_SECRET: '',
    CRM_WEBHOOK_URL: 'https://crm.test/hook', CRM_WEBHOOK_SECRET: 'crm', BANK_VERIFY_URL: '', CALL_WEBHOOK_SECRET: 'calls',
    META_PIXEL_ID: '123', META_ACCESS_TOKEN: 'token', META_TEST_EVENT_CODE: '',
    TWILIO_AUTH_TOKEN: 'twilio', TWILIO_INBOUND_URL: 'https://loans.test/api/webhooks/sms',
  });
  const cli = (...args) => execFileSync(process.execPath, [require.resolve('sequelize-cli/lib/sequelize'), ...args], { stdio: 'pipe', timeout: 30000 });
  cli('db:migrate');
  cli('db:migrate:undo:all');
  cli('db:migrate');
  cli('db:seed:all');
  cli('db:seed:all', '--seeders-path', 'database/seeders-demo');
};
