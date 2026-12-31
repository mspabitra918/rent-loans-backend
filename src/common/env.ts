/** Fails at startup rather than at the first request when configuration is unsafe. */
export function validateEnv(env: Record<string, string>): Record<string, string> {
  const errors: string[] = [];
  for (const key of ['DB_NAME', 'DB_USER', 'SITE_URL']) if (!env[key]) errors.push(`${key} is required`);
  for (const key of ['ENCRYPTION_KEY', 'HASH_KEY', 'JWT_SECRET']) {
    if (!/^[0-9a-f]{64}$/i.test(env[key] ?? '')) errors.push(`${key} must be 64 hex characters (openssl rand -hex 32)`);
  }
  if (env.OTP_REQUIRED && !['true', 'false'].includes(env.OTP_REQUIRED)) errors.push('OTP_REQUIRED must be true or false');
  if (env.SMS_DRIVER === 'twilio') {
    for (const key of ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'TWILIO_INBOUND_URL']) if (!env[key]) errors.push(`${key} is required for Twilio`);
  }
  if (env.EMAIL_DRIVER === 'smtp') for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'FROM_NAME', 'FROM_EMAIL']) if (!env[key]) errors.push(`${key} is required for SMTP`);
  if (env.NODE_ENV === 'production') {
    if (env.SMS_DRIVER !== 'twilio') errors.push('SMS_DRIVER=log is for development only: one-time codes would not be delivered');
    if (env.EMAIL_DRIVER !== 'smtp') errors.push('EMAIL_DRIVER=log is for development only');
    if (!env.TURNSTILE_SECRET) errors.push('TURNSTILE_SECRET is required in production');
    if (!env.SITE_URL?.startsWith('https://')) errors.push('SITE_URL must use https in production');
    if (!env.ADMIN_URL?.startsWith('https://')) errors.push('ADMIN_URL must be set and use https in production');
  }
  if (errors.length) throw new Error(`Invalid configuration:\n- ${errors.join('\n- ')}`);
  return env;
}
