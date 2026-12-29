import { createHmac } from 'crypto';

/** Thrown when an integration is not set up. The job is parked, not retried, and can be resent later. */
export class SkipJob extends Error {}

export async function postJson(url: string, body: unknown, secret?: string): Promise<any> {
  const payload = JSON.stringify(body);
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (secret) headers['x-signature'] = createHmac('sha256', secret).update(payload).digest('hex');
  const res = await fetch(url, { method: 'POST', headers, body: payload, signal: AbortSignal.timeout(10_000) });
  // Response bodies may echo applicant data, so only the status code reaches the error log.
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return res.json().catch(() => null);
}
