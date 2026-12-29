import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createHmac, randomUUID } from 'crypto';
import request from 'supertest';
import { RetentionService } from '../src/admin/retention.service';
import { AppModule } from '../src/app.module';
import { totp } from '../src/auth/totp';
import { SettingsService } from '../src/common/settings.service';
import { localParts } from '../src/common/time';
import { JobsService } from '../src/integrations/jobs.service';
import { MessagingService } from '../src/integrations/messaging.service';
import { BlockedBank, CallLog, Job, Lead, LeadConsent, OtpCode, Suppression } from '../src/models';

let app: NestExpressApplication;
let sent: { url: string; body: any }[] = [];
let crmDown = false;
let config: any;
let n = 0;

/** A zone where it is about midday now, and one where it is about midnight, whenever the tests run. */
const zoneAt = (hour: number) => {
  for (let o = -12; o <= 12; o++) {
    const tz = `Etc/GMT${o >= 0 ? '+' : ''}${o}`;
    if (Math.floor(localParts(new Date(), tz).minutes / 60) === hour) return tz;
  }
  throw new Error('no zone');
};
const api = () => request(app.getHttpServer());
const nextPhone = () => `212555${String(1000 + ++n)}`;
const ip = () => `10.0.${Math.floor(n / 250)}.${n % 250}`;
const drain = async () => { for (let i = 0; i < 20; i++) { await app.get(JobsService).run(); await new Promise((r) => setTimeout(r, 25)); if (!(await Job.count({ where: { status: 'pending', attempts: 0 } }))) return; } };

async function otpToken(phone: string) {
  const s = await api().post('/api/public/otp/send').set('x-forwarded-for', ip()).send({ phone }).expect(200);
  const v = await api().post('/api/public/otp/verify').set('x-forwarded-for', ip()).send({ phone, code: s.body.devCode }).expect(200);
  return v.body.otpToken as string;
}
/** For when codes are off: no code is requested, so none is sent. */
const payloadWithoutCode = () => ({ ...lastPayload, submissionId: randomUUID(), phone: nextPhone(), email: `ana${n}@mail.test` });
let lastPayload: Record<string, unknown> = {};
async function payload(over: object = {}) {
  const phone = nextPhone();
  const body = {
    submissionId: randomUUID(), loanAmount: 2500, state: 'TX', monthlyIncome: 3210, employment: 'full_time', payFrequency: 'biweekly', accountType: 'checking', routingNumber: '021000021',
    firstName: 'Ana', lastName: "O'Neil", email: `ana${n}@mail.test`, phone, otpToken: await otpToken(phone), verificationChoice: 'call_now', timezone: zoneAt(12),
    consentApplication: true, consentApplicationVersion: config.consents.application.version, consentMarketing: false, consentMarketingVersion: config.consents.marketing.version,
    angle: 'payday', utm: { source: 'meta' }, fbclid: 'abc', trackingOptOut: false, pageVersion: 'v1', website: '', elapsedMs: 60_000, ...over,
  };
  lastPayload = body;
  return body;
}
const apply = (body: object) => api().post('/api/public/applications').set('x-forwarded-for', ip()).send(body);

class Staff {
  cookie = '';
  secret = '';
  constructor(readonly email: string, readonly password: string) {}
  async login() {
    const a = await api().post('/api/auth/login').set('x-forwarded-for', ip()).send({ email: this.email, password: this.password }).expect(200);
    this.secret = a.body.setup.secret;
    const b = await api().post('/api/auth/mfa').set('x-forwarded-for', ip()).send({ mfaToken: a.body.mfaToken, code: totp(this.secret, Math.floor(Date.now() / 30_000)) }).expect(200);
    this.cookie = (b.headers['set-cookie'] as unknown as string[])[0];
    return this;
  }
  get = (p: string) => api().get(`/api/admin/${p}`).set('cookie', this.cookie);
  post = (p: string, body = {}) => api().post(`/api/admin/${p}`).set('cookie', this.cookie).set('x-requested-with', 'rent-loan-admin').send(body);
  put = (p: string, body = {}) => api().put(`/api/admin/${p}`).set('cookie', this.cookie).set('x-requested-with', 'rent-loan-admin').send(body);
}
let admin: Staff, caller: Staff, underwriter: Staff;

beforeAll(async () => {
  global.fetch = (async (url: any, init: any) => {
    if (String(url).startsWith('https://crm.test') && crmDown) return new Response('no', { status: 503 });
    sent.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response('{}', { status: 200 });
  }) as any;
  app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true, logger: false });
  const { setup } = await import('../src/setup');
  setup(app);
  await app.init();
  await app.get(SettingsService).update({ callingHours: { timezone: 'UTC', days: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '23:59' } });
  config = (await api().get('/api/public/config').expect(200)).body;
  admin = await new Staff('admin@loans.test', 'correct-horse-battery').login();
  for (const role of ['caller', 'underwriter']) await admin.post('users', { email: `${role}@loans.test`, name: role, role, password: 'long-enough-password' }).expect(201);
  caller = await new Staff('caller@loans.test', 'long-enough-password').login();
  underwriter = await new Staff('underwriter@loans.test', 'long-enough-password').login();
});
afterAll(() => app.close());
beforeEach(() => { sent = []; crmDown = false; });

describe('application', () => {
  test('eligible: saved encrypted, consent proof kept, one Lead event without financial data', async () => {
    const body = await payload();
    const res = await apply(body).expect(200);
    expect(res.body).toMatchObject({ outcome: 'eligible', verificationChoice: 'call_now' });
    await drain();

    const lead = (await Lead.findOne({ where: { reference: res.body.reference } }))!;
    const raw = JSON.stringify(lead.toJSON());
    for (const secret of [body.phone, body.email, '021000021', '3210']) expect(raw).not.toContain(secret);
    const proof = await LeadConsent.findAll({ where: { leadId: lead.id }, order: [['type', 'ASC']] });
    expect(proof.map((p) => [p.type, p.granted, p.wording === config.consents[p.type].text, p.pageVersion])).toEqual([['application', true, true, 'v1'], ['marketing', false, true, 'v1']]);
    expect(proof[0].ip).toMatch(/^10\./);

    const meta = sent.filter((s) => s.url.includes('facebook'));
    expect(meta).toHaveLength(1);
    const event = meta[0].body.data[0];
    expect(event).toMatchObject({ event_name: 'Lead', event_id: res.body.eventId, event_source_url: 'https://loans.test/' });
    expect(Object.keys(event).sort()).toEqual(['action_source', 'event_id', 'event_name', 'event_source_url', 'event_time', 'user_data']);
    expect(Object.keys(event.user_data).sort()).toEqual(['client_ip_address', 'country', 'em', 'fbc', 'fn', 'ln', 'ph']);

    const crm = sent.find((s) => s.url.includes('crm'))!.body;
    expect(crm).toMatchObject({ status: 'New', angle: 'payday', utm: { source: 'meta' }, monthlyIncome: 3210, routingNumber: '021000021' });

    const again = await apply(body).expect(200);
    expect(again.body).toEqual(res.body);
    expect(await Lead.count({ where: { submissionId: body.submissionId } })).toBe(1);
  });

  test.each([
    ['state', { state: 'NY' }], ['prepaid', { accountType: 'prepaid' }], ['bank', { routingNumber: '123456780' }], ['bank', { accountType: 'online_bank' }],
  ])('screening rejects %s, saves it and tells Meta nothing', async (reason, over) => {
    const res = await apply(await payload(over)).expect(200);
    expect(res.body.outcome).toBe('rejected');
    expect(res.body.eventId).toBeUndefined();
    await drain();
    expect(await Lead.findOne({ where: { reference: res.body.reference } })).toMatchObject({ status: 'Rejected', rejectReason: reason });
    expect(sent.filter((s) => s.url.includes('facebook'))).toHaveLength(0);
  });

  test('duplicates are blocked by phone or email inside the window only', async () => {
    const first = await payload();
    await apply(first).expect(200);
    const sameEmail = await payload({ email: first.email.toUpperCase() });
    const blocked = (await apply(sameEmail)).body;
    expect(blocked.outcome).toBe('duplicate');
    expect(blocked.message).toContain('in the last 60 days');
    const samePhone = { ...(await payload()), phone: first.phone, otpToken: first.otpToken };
    expect((await apply(samePhone)).body.outcome).toBe('duplicate');
    await Lead.sequelize!.query(`UPDATE leads SET created_at = now() - interval '59 days' WHERE submission_id = '${first.submissionId}'`);
    expect((await apply(sameEmail)).body.outcome).toBe('duplicate');
    await Lead.sequelize!.query(`UPDATE leads SET created_at = now() - interval '61 days' WHERE submission_id = '${first.submissionId}'`);
    expect((await apply(sameEmail)).body.outcome).toBe('eligible');
  });

  test('simultaneous submissions create one lead', async () => {
    const a = await payload();
    const b = await payload({ email: a.email });
    const outcomes = (await Promise.all([apply(a), apply(b)])).map((r) => r.body.outcome).sort();
    expect(outcomes).toEqual(['duplicate', 'eligible']);
  });

  test('bad input is refused', async () => {
    const ok = await payload();
    for (const [over, status] of [
      [{ routingNumber: '021000022' }, 400], [{ consentApplication: false }, 400], [{ otpToken: 'x' }, 400], [{ phone: nextPhone() }, 400],
      [{ website: 'spam' }, 400], [{ elapsedMs: 500 }, 400], [{ loanAmount: 999_999 }, 400], [{ consentApplicationVersion: 'old' }, 409],
      [{ verificationChoice: 'scheduled' }, 400], [{ verificationChoice: 'scheduled', callbackAt: '2020-01-01T00:00:00Z' }, 400],
    ] as const) await apply({ ...ok, ...over }).expect(status);
    expect(await Lead.count({ where: { submissionId: ok.submissionId } })).toBe(0);
  });

  test('with codes switched off, an application needs no token', async () => {
    const { otpToken: _, ...body } = await payload();
    await apply(body).expect(400);
    const get = jest.spyOn(app.get(ConfigService), 'get').mockImplementation(((key: string) => (key === 'OTP_REQUIRED' ? 'false' : process.env[key])) as any);
    try {
      expect((await api().get('/api/public/config').expect(200)).body.otpRequired).toBe(false);
      expect((await apply(body).expect(200)).body.outcome).toBe('eligible');
      process.env.TURNSTILE_SECRET = 'secret';
      expect((await apply(await payloadWithoutCode()).expect(400)).body.code).toBe('CAPTCHA_FAILED');
    } finally {
      process.env.TURNSTILE_SECRET = '';
      get.mockRestore();
    }
  });

  test('scheduled callback accepts an offered slot', async () => {
    const timezone = zoneAt(12);
    const { body } = await api().get('/api/public/callback-slots').query({ timezone }).expect(200);
    const res = await apply(await payload({ verificationChoice: 'scheduled', callbackAt: body.slots[3], timezone })).expect(200);
    expect(res.body).toMatchObject({ outcome: 'eligible', callbackAt: body.slots[3] });
    const q = (await caller.get('queue').expect(200)).body;
    expect(q.callbacks.some((i: any) => i.reference === res.body.reference)).toBe(true);
  });

  test('ad tracking opt-out is honoured on the server', async () => {
    await apply(await payload({ trackingOptOut: true })).expect(200);
    await drain();
    expect(sent.filter((s) => s.url.includes('facebook'))).toHaveLength(0);
  });
});

describe('one-time codes', () => {
  test('five wrong guesses kill the code; resend has a cooldown', async () => {
    const phone = nextPhone();
    const { body } = await api().post('/api/public/otp/send').set('x-forwarded-for', ip()).send({ phone }).expect(200);
    await api().post('/api/public/otp/send').set('x-forwarded-for', ip()).send({ phone }).expect(429);
    const wrong = body.devCode === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await api().post('/api/public/otp/verify').set('x-forwarded-for', ip()).send({ phone, code: wrong }).expect(400);
    await api().post('/api/public/otp/verify').set('x-forwarded-for', ip()).send({ phone, code: body.devCode }).expect(400);
    expect((await OtpCode.findOne({ order: [['createdAt', 'DESC']] }))!.attempts).toBe(5);
  });

  test('sending is rate limited per address', async () => {
    const codes = [];
    for (let i = 0; i < 9; i++) codes.push((await api().post('/api/public/otp/send').set('x-forwarded-for', '10.9.9.9').send({ phone: nextPhone() })).status);
    expect(codes).toEqual([...Array(8).fill(200), 429]);
  });

  test('STOP by text blocks further texts; forged webhooks are refused', async () => {
    const phone = nextPhone();
    const form = { Body: 'Stop.', From: `+1${phone}` };
    const sig = createHmac('sha1', 'twilio').update(`https://loans.test/api/webhooks/smsBody${form.Body}From${form.From}`).digest('base64');
    await api().post('/api/webhooks/sms').type('form').set('x-twilio-signature', 'nope').send(form).expect(403);
    await api().post('/api/webhooks/sms').type('form').set('x-twilio-signature', sig).send(form).expect(200);
    const res = await api().post('/api/public/otp/send').set('x-forwarded-for', ip()).send({ phone }).expect(400);
    expect(res.body.code).toBe('SMS_OPTED_OUT');
  });
});

describe('admin', () => {
  const newLead = async (over = {}) => {
    const body = await payload(over);
    const res = await apply(body).expect(200);
    const lead = (await Lead.findOne({ where: { reference: res.body.reference } }))!;
    return { id: lead.id, phone: body.phone, email: body.email, reference: lead.reference };
  };

  test('sign-in needs a session, the header and an unused code', async () => {
    await api().get('/api/admin/leads').expect(401);
    await api().post(`/api/admin/leads/${randomUUID()}/notes`).set('cookie', admin.cookie).send({ body: 'x' }).expect(403);
    const a = await api().post('/api/auth/login').set('x-forwarded-for', ip()).send({ email: admin.email, password: admin.password }).expect(200);
    expect(a.body.setup).toBeUndefined();
    const used = totp(admin.secret, Math.floor(Date.now() / 30_000) - 1);
    await api().post('/api/auth/mfa').set('x-forwarded-for', ip()).send({ mfaToken: a.body.mfaToken, code: used }).expect(401);
    await api().get('/api/auth/me').set('cookie', `rl_session=${a.body.mfaToken}`).expect(401);
  });

  test('roles are enforced', async () => {
    const { id } = await newLead();
    await caller.post(`leads/${id}/reveal-routing`).expect(403);
    await caller.get('leads/export').expect(403);
    await underwriter.get('leads/export').expect(403);
    for (const p of ['settings', 'users', 'audit', 'jobs', 'states', 'blocked-banks', 'consent-texts']) await caller.get(p).expect(403);
    expect((await underwriter.post(`leads/${id}/reveal-routing`).expect(200)).body).toEqual({ routingNumber: '021000021' });
    const audit = (await admin.get('audit').expect(200)).body.items;
    expect(audit.some((a: any) => a.action === 'lead.reveal_routing' && a.user === 'underwriter')).toBe(true);
    await underwriter.get('queue').expect(200);
    await underwriter.get('queue').expect(200);
    const views = (await admin.get('audit').expect(200)).body.items.filter((a: any) => a.action === 'queue.view' && a.user === 'underwriter');
    expect(views).toHaveLength(1);
  });

  test('full life of a loan, with the angle report', async () => {
    const before = (await admin.get('reports/angles').expect(200)).body.totals;
    const { id } = await newLead({ angle: 'steps' });
    await underwriter.post(`leads/${id}/status`, { status: 'Approved' }).expect(409);
    await caller.post(`leads/${id}/calls`, { outcome: 'answered', durationSeconds: 60 }).expect(200);
    await caller.post(`leads/${id}/status`, { status: 'Verifying' }).expect(200);
    await underwriter.post(`leads/${id}/status`, { status: 'Approved' }).expect(409);
    await caller.post(`leads/${id}/verified`).expect(200);
    await caller.post(`leads/${id}/status`, { status: 'Approved' }).expect(409);
    for (const status of ['Approved', 'Funded', 'Repaid']) await underwriter.post(`leads/${id}/status`, { status }).expect(200);
    const detail = (await admin.get(`leads/${id}`).expect(200)).body;
    expect(detail.history.map((h: any) => h.to)).toEqual(['Repaid', 'Funded', 'Approved', 'Verifying', 'Contacted', 'New']);
    expect(detail.routingMasked).toBe('•••••0021');
    const after = (await admin.get('reports/angles').expect(200)).body;
    for (const k of ['submitted', 'reached', 'verified', 'approved', 'funded', 'repaid']) expect(after.totals[k]).toBe(before[k] + 1);
    expect(after.rows.find((r: any) => r.angle === 'steps').repaid).toBe(1);
    await drain();
    expect(sent.filter((s) => s.body.data?.[0].event_name === 'LeadCalled')).toHaveLength(0);
  });

  test('the applicant is emailed on submission and on every status change', async () => {
    const email = jest.spyOn(app.get(MessagingService), 'email').mockResolvedValue();
    try {
      const lead = await newLead();
      const other = await newLead();
      const rejected = await newLead({ accountType: 'prepaid' });
      await drain();
      const subjects = (to: string) => email.mock.calls.filter((c) => c[0] === to).map((c) => c[1].split(' (RL-')[0]);
      expect(subjects(rejected.email)).toEqual(['About your loan application']);
      expect(email.mock.calls.find((c) => c[0] === rejected.email)![2]).toContain('prepaid cards');
      const move = async (id: string, status: string) => { await admin.post(`leads/${id}/status`, { status }).expect(200); await drain(); };
      await move(lead.id, 'Contacted');
      await move(lead.id, 'Verifying');
      await admin.post(`leads/${lead.id}/verified`).expect(200);
      for (const s of ['Approved', 'Funded', 'Defaulted', 'Repaid']) await move(lead.id, s);
      expect(subjects(lead.email)).toEqual([
        'We have your loan application', 'Thank you for speaking with us', 'We are checking your details', 'Your loan application is approved',
        'Your loan has been funded', 'Important information about your loan', 'Your loan is repaid',
      ]);
      await move(other.id, 'Declined');
      expect(subjects(other.email)).toEqual(['We have your loan application', 'About your loan application']);
      await move(rejected.id, 'New');
      expect(subjects(rejected.email)).toEqual(['About your loan application', 'Your application is open again']);
      for (const c of email.mock.calls) expect(c[1] + c[2]).not.toMatch(/[{]|undefined/);
    } finally {
      email.mockRestore();
    }
  });

  test('call webhook: signed, idempotent, LeadCalled once and only over 60 seconds', async () => {
    const { id, phone } = await newLead();
    const send = (body: object, secret = 'calls') => {
      const raw = JSON.stringify(body);
      return api().post('/api/webhooks/calls').set('content-type', 'application/json').set('x-webhook-signature', createHmac('sha256', secret).update(raw).digest('hex')).send(raw);
    };
    const call = { externalId: 'c1', phone, direction: 'outbound', outcome: 'answered', durationSeconds: 61, startedAt: new Date(Date.now() - 90_000).toISOString() };
    await send(call, 'wrong').expect(403);
    await send(call).expect(200);
    await send(call).expect(200);
    await send({ ...call, externalId: 'c2', durationSeconds: 300 }).expect(200);
    await drain();
    expect(await CallLog.count({ where: { leadId: id } })).toBe(2);
    const events = sent.filter((s) => s.body.data?.[0].event_name === 'LeadCalled');
    expect(events).toHaveLength(1);
    expect(events[0].body.data[0].custom_data).toBeUndefined();
    expect((await Lead.findByPk(id))!.status).toBe('Contacted');
  });

  test('calls are checked against do-not-call and local time', async () => {
    const a = await newLead();
    expect((await caller.post(`leads/${a.id}/call-check`).expect(200)).body).toMatchObject({ allowed: true, telHref: `tel:+1${a.phone}` });
    await caller.post('suppressions', { phone: a.phone, doNotCall: true, smsOptOut: false }).expect(200);
    const blocked = (await caller.post(`leads/${a.id}/call-check`).expect(200)).body;
    expect(blocked.allowed).toBe(false);
    expect(blocked.phone).toBeUndefined();
    expect((await caller.get('queue')).body.callNow.some((i: any) => i.id === a.id)).toBe(false);
    const night = await newLead({ timezone: zoneAt(1) });
    expect((await caller.post(`leads/${night.id}/call-check`)).body.reason).toMatch(/8am to 9pm/);
    const row = (await Suppression.findOne({ order: [['createdAt', 'DESC']] }))!;
    await api().delete(`/api/admin/suppressions/${row.id}`).set('cookie', caller.cookie).set('x-requested-with', 'rent-loan-admin').expect(403);
  });

  test('search, filters and export', async () => {
    const lead = await newLead({ firstName: '=Zed', lastName: 'Q' }).catch(() => null);
    expect(lead).toBeNull(); // names with symbols are refused at the door
    const z = await newLead({ firstName: 'Zed', lastName: 'Quill' });
    for (const search of [z.phone, z.email, z.reference.toLowerCase(), 'zed qui']) {
      expect((await caller.get(`leads?search=${encodeURIComponent(search)}`).expect(200)).body.items.map((i: any) => i.id)).toEqual([z.id]);
    }
    expect((await caller.get('leads?search=%25')).body.total).toBe(0);
    const { timezone } = (await app.get(SettingsService).all()).callingHours;
    const today = new Date().toLocaleDateString('en-CA', { timeZone: timezone });
    expect((await caller.get(`leads?from=${today}&to=${today}&status=New&state=TX`).expect(200)).body.total).toBeGreaterThan(0);
    expect((await caller.get('leads?to=2020-01-01').expect(200)).body.total).toBe(0);
    await caller.get("leads?from=2026-01-01'--").expect(400);
    const csv = await admin.get('leads/export').expect(200);
    expect(csv.text).toContain(z.reference);
    expect(csv.text).not.toContain('021000021');
  });

  test('rules can be edited and are validated', async () => {
    await admin.put('settings', { duplicateWindowDays: 61 }).expect(400);
    await admin.put('settings', { loanMin: 60_000 }).expect(400);
    await admin.put('settings', { declineNotice: { enabled: true, subject: '[x]', body: 'b' } }).expect(400);
    expect((await admin.put('settings', { duplicateWindowDays: 45 }).expect(200)).body).toMatchObject({ duplicateWindowDays: 45, loanMin: 2000 });
    await admin.post('blocked-banks', { name: 'Bad', routingNumbers: ['1'] }).expect(400);
    await admin.post('blocked-banks', { name: 'Chime-like', routingNumbers: ['031101279'] }).expect(201);
    expect((await apply(await payload({ routingNumber: '031101279' }))).body.outcome).toBe('rejected');
    await BlockedBank.update({ active: false }, { where: { name: 'Chime-like' } });
    expect((await apply(await payload({ routingNumber: '031101279' }))).body.outcome).toBe('eligible');
    const body = await payload();
    await admin.put('consent-texts/application', { body: 'New approved wording for calls and texts.' }).expect(200);
    expect((await apply(body).expect(409)).body.code).toBe('CONSENT_OUTDATED');
    config = (await api().get('/api/public/config')).body;
    expect(config.consents.application.text).toBe('New approved wording for calls and texts.');
  });

  test('a failed send is retried, logged and can be resent', async () => {
    crmDown = true;
    const { id } = await newLead();
    await drain();
    const job = (await Job.findOne({ where: { leadId: id, type: 'crm_sync' } }))!;
    expect(job).toMatchObject({ status: 'pending', attempts: 1, lastError: 'HTTP 503 from crm.test' });
    await job.update({ attempts: 7, nextAttemptAt: new Date() });
    await app.get(JobsService).run();
    await job.reload();
    expect(job.status).toBe('failed');
    crmDown = false;
    await admin.post(`jobs/${job.id}/retry`).expect(200);
    await drain();
    await job.reload();
    expect(job.status).toBe('sent');
  });

  test('retention deletes old closed leads and keeps open loans', async () => {
    const [a, b] = [await newLead(), await newLead()];
    await Lead.sequelize!.query(`UPDATE leads SET updated_at = now() - interval '900 days', status = CASE WHEN id = '${b.id}' THEN 'Funded'::enum_leads_status ELSE 'Declined'::enum_leads_status END WHERE id IN ('${a.id}','${b.id}')`);
    expect(await app.get(RetentionService).purge()).toBe(0);
    await admin.put('settings', { retentionDays: 800 }).expect(200);
    expect(await app.get(RetentionService).purge()).toBe(1);
    expect(await Lead.findByPk(b.id)).not.toBeNull();
  });

  test('locks after repeated failures; logout and deactivation end sessions', async () => {
    for (let i = 0; i < 5; i++) await api().post('/api/auth/login').set('x-forwarded-for', ip()).send({ email: caller.email, password: 'wrong' }).expect(401);
    await api().post('/api/auth/login').set('x-forwarded-for', ip()).send({ email: caller.email, password: caller.password }).expect(401);
    const users = (await admin.get('users')).body;
    await admin.put(`users/${users.find((u: any) => u.role === 'caller').id}`, { active: false }).expect(200);
    await caller.get('queue').expect(401);
    await api().post('/api/auth/logout').set('cookie', underwriter.cookie).set('x-requested-with', 'rent-loan-admin').expect(200);
    await underwriter.get('queue').expect(401);
  });
});
