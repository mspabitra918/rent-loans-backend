import { createHmac, randomBytes } from 'crypto';
import { safeEqual } from '../common/crypto.service';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function newTotpSecret(): string {
  return [...randomBytes(32)].map((b) => ALPHABET[b & 31]).join('');
}

function decode(secret: string): Buffer {
  const bits = [...secret].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

/** RFC 6238: SHA-1, 30 seconds, 6 digits. */
export function totp(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', decode(secret)).update(counter).digest();
  const offset = mac[19] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Returns the matched time step, so it can be stored and refused a second time. */
export function matchTotp(secret: string, code: string, lastStep: number, now = Date.now()): number | null {
  const current = Math.floor(now / 30_000);
  for (const step of [current - 1, current, current + 1]) {
    if (step > lastStep && safeEqual(totp(secret, step), code)) return step;
  }
  return null;
}
