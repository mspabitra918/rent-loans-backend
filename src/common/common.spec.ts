import { csvCell } from '../admin/leads.controller';
import { matchTotp, totp } from '../auth/totp';
import { allowedStatuses } from './constants';
import { CryptoService } from './crypto.service';
import { validateEnv } from './env';
import { callbackSlots, hoursText, isLegalCallTime, isOpen, isValidSlot } from './time';
import { isRoutingNumber, normalizePhone } from './validation';

const hours = { timezone: 'America/Chicago', days: [1, 2, 3, 4, 5], start: '09:00', end: '21:00' };

test('routing numbers need a valid prefix and checksum', () => {
  expect(isRoutingNumber('021000021')).toBe(true);
  expect(isRoutingNumber('021000022')).toBe(false);
  expect(isRoutingNumber('000000000')).toBe(false);
  expect(isRoutingNumber('02100002')).toBe(false);
});

test('phones normalise to one form', () => {
  for (const p of ['(212) 555-0123', '1-212-555-0123', '+12125550123']) expect(normalizePhone(p)).toBe('+12125550123');
  for (const p of ['112-555-0123', '2121550123', '+442071234567', '', undefined]) expect(normalizePhone(p)).toBeNull();
});

test('TOTP matches RFC 6238 and refuses a reused step', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  expect(totp(secret, Math.floor(59 / 30))).toBe('287082');
  expect(totp(secret, Math.floor(1111111109 / 30))).toBe('081804');
  const now = 1111111109_000;
  const step = matchTotp(secret, '081804', 0, now)!;
  expect(step).toBe(37037036);
  expect(matchTotp(secret, '081804', step, now)).toBeNull();
});

test('encryption round-trips, varies and detects tampering', () => {
  const c = new CryptoService({ getOrThrow: () => 'ab'.repeat(32) } as any);
  const a = c.encrypt('021000021');
  expect(c.decrypt(a)).toBe('021000021');
  expect(c.encrypt('021000021')).not.toBe(a);
  const raw = Buffer.from(a.slice(3), 'base64');
  raw[raw.length - 1] ^= 1;
  expect(() => c.decrypt(`v1.${raw.toString('base64')}`)).toThrow();
});

test('calling hours follow the business zone, across daylight saving', () => {
  expect(isOpen(hours, new Date('2026-12-28T15:00:00Z'))).toBe(true); // Mon 9:00 CST
  expect(isOpen(hours, new Date('2026-12-28T14:59:00Z'))).toBe(false);
  expect(isOpen(hours, new Date('2026-07-06T14:00:00Z'))).toBe(true); // Mon 9:00 CDT
  expect(isOpen(hours, new Date('2026-12-27T18:00:00Z'))).toBe(false); // Sunday
  expect(isOpen(hours, new Date('2026-12-29T02:59:00Z'))).toBe(true); // Mon 8:59pm CST
  expect(isOpen(hours, new Date('2026-12-29T03:00:00Z'))).toBe(false); // Mon 9:00pm CST
  expect(hoursText(hours)).toBe('Monday to Friday, 9am to 9pm Central Time');
});

test('callback slots respect 8am to 9pm where the applicant is', () => {
  const now = new Date('2026-12-28T06:00:00Z');
  const slots = callbackSlots(hours, 'Pacific/Honolulu', now);
  expect(slots[0]).toBe('2026-12-28T18:00:00.000Z'); // 8am in Honolulu, noon in Chicago
  expect(slots.every((s) => isLegalCallTime(new Date(s), 'Pacific/Honolulu') && isOpen(hours, new Date(s)))).toBe(true);
  expect(isValidSlot(hours, 'America/Chicago', new Date('2026-12-28T15:07:00Z'), now)).toBe(false);
  expect(isValidSlot(hours, 'America/Chicago', new Date('2027-01-11T15:00:00Z'), now)).toBe(false);
});

test('callback days are always offered in full', () => {
  const now = new Date('2026-12-25T15:00:00Z'); // Fri 9:00 CST
  const slots = callbackSlots(hours, 'America/Chicago', now);
  expect(slots[slots.length - 1]).toBe('2027-01-01T02:30:00.000Z'); // Thu 8:30pm CST, not the next Friday
  expect(slots.filter((s) => s >= '2026-12-28T06' && s < '2026-12-29T06')).toHaveLength(24);
});

test('status moves depend on role and verification', () => {
  expect(allowedStatuses('Verifying', 'caller', true)).toEqual([]);
  expect(allowedStatuses('Verifying', 'underwriter', false)).toEqual(['Declined']);
  expect(allowedStatuses('Verifying', 'underwriter', true)).toEqual(['Approved', 'Declined']);
  expect(allowedStatuses('New', 'admin', true)).not.toContain('Approved');
});

test('CSV cells cannot run as formulas', () => {
  expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
  expect(csvCell('+12125550123')).toBe(`"'+12125550123"`);
});

test('unsafe production configuration stops startup', () => {
  const key = 'a'.repeat(64);
  const env = { DB_NAME: 'x', DB_USER: 'x', SITE_URL: 'http://x.test', ENCRYPTION_KEY: key, HASH_KEY: key, JWT_SECRET: key };
  expect(() => validateEnv(env)).not.toThrow();
  expect(() => validateEnv({ ...env, NODE_ENV: 'production' })).toThrow(/SMS_DRIVER[\s\S]*TURNSTILE[\s\S]*SITE_URL[\s\S]*ADMIN_URL/);
});
