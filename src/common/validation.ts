import { registerDecorator } from 'class-validator';

/** Normalises a US mobile to E.164, or returns null when it is not a valid US number. */
export function normalizePhone(input: unknown): string | null {
  const digits = String(input ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(digits) ? `+1${digits}` : null;
}

export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

/** ABA routing numbers: valid Federal Reserve prefix plus the 3-7-1 checksum. */
export function isRoutingNumber(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{9}$/.test(value)) return false;
  const prefix = Number(value.slice(0, 2));
  if (!((prefix >= 1 && prefix <= 12) || (prefix >= 21 && prefix <= 32) || (prefix >= 61 && prefix <= 72))) return false;
  const d = [...value].map(Number);
  return (3 * (d[0] + d[3] + d[6]) + 7 * (d[1] + d[4] + d[7]) + d[2] + d[5] + d[8]) % 10 === 0;
}

function rule(name: string, test: (v: unknown) => boolean, message: string) {
  return () => (target: object, propertyName: string) =>
    registerDecorator({ name, target: target.constructor, propertyName, options: { message }, validator: { validate: test } });
}

export const IsUsPhone = rule('isUsPhone', (v) => typeof v === 'string' && normalizePhone(v) !== null, 'Enter a valid US mobile number');
export const IsRoutingNumber = rule('isRoutingNumber', isRoutingNumber, 'Enter a valid 9-digit routing number');
