// Email codes: sign-up verification (FR1.8) and forgot password (FR1.3).
// Runs the real code in api/_lib/otp.js with an in-memory code store and a
// fake Firebase Auth, so no emulator or email account is needed.
// Test names start with the test case number from the Excel sheet.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

process.env.OTP_STORE = 'memory';
process.env.OTP_SECRET = 'test-secret';

const h = vi.hoisted(() => ({}));
vi.mock('../../api/_lib/admin.js', async () => {
  const m = await import('../helpers/fakeAdmin.js');
  h.db = m.makeFirestore();
  h.auth = m.makeAuth();
  return { adminDb: () => h.db, adminAuth: () => h.auth };
});
vi.mock('../../api/_lib/mailer.js', () => ({ sendOtpEmail: vi.fn(async () => {}), sendInviteEmail: vi.fn(async () => {}) }));

const otp = await import('../../api/_lib/otp.js');
const mailer = await import('../../api/_lib/mailer.js');
const requestHandler = (await import('../../api/otp/request.js')).default;

const EMAIL = 'ayesha.khan@example.com';
const lastCode = () => mailer.sendOtpEmail.mock.calls.at(-1)[1];
const lastTo = () => mailer.sendOtpEmail.mock.calls.at(-1)[0];
const wrongCode = (real) => (real === '000000' ? '111111' : '000000');
const minutes = (n) => n * 60e3;
const ok = (r) => r.status === 200;
const errOf = (r) => r.body.error;

beforeEach(() => {
  globalThis.__fwOtpMemory = new Map();
  h.auth._users.clear();
  h.auth._calls.updateUser.length = 0;
  h.auth._calls.revoke.length = 0;
  h.auth.addUser({ uid: 'ayesha', email: EMAIL, password: 'Fridge123', emailVerified: true });
  mailer.sendOtpEmail.mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-06T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

// ======================= FR1.3 Forgot password =======================
describe('FR1.3 Forgot password', () => {
  it('TC-035 a registered email gets a 6-digit code by email', async () => {
    const r = await otp.requestCode({ email: EMAIL });
    expect(ok(r)).toBe(true);
    expect(r.body).toMatchObject({ ok: true, resendAfter: 60, expiresInMinutes: 10 });
    expect(mailer.sendOtpEmail).toHaveBeenCalledTimes(1);
    expect(lastTo()).toBe(EMAIL);
    expect(lastCode()).toMatch(/^\d{6}$/);
  });

  it('TC-035 (extra) the email is matched ignoring case and spaces', async () => {
    await otp.requestCode({ email: '  Ayesha.Khan@Example.com ' });
    expect(lastTo()).toBe(EMAIL);
  });

  it('TC-036 full reset: code -> reset token -> new password saved and other sessions signed out (TC-037)', async () => {
    await otp.requestCode({ email: EMAIL });
    const v = await otp.verifyCode({ email: EMAIL, code: lastCode() });
    expect(ok(v)).toBe(true);
    expect(v.body.resetToken).toMatch(/^[0-9a-f]{64}$/);
    const r = await otp.resetPassword({ email: EMAIL, resetToken: v.body.resetToken, password: 'Mango2026' });
    expect(ok(r)).toBe(true);
    expect(h.auth._calls.updateUser).toEqual([{ uid: 'ayesha', password: 'Mango2026' }]);
    expect(h.auth._calls.revoke).toEqual(['ayesha']);   // TC-037
  });

  it('TC-038 an unregistered email gets the same reply and no email is sent', async () => {
    const known = await otp.requestCode({ email: EMAIL });
    globalThis.__fwOtpMemory = new Map();
    mailer.sendOtpEmail.mockClear();
    const unknown = await otp.requestCode({ email: 'nobody@example.com' });
    expect(unknown).toEqual(known);
    expect(mailer.sendOtpEmail).not.toHaveBeenCalled();
  });

  it('TC-038 (extra) an unregistered email cannot be used to get a reset token', async () => {
    await otp.requestCode({ email: 'nobody@example.com' });
    for (const c of ['000000', '123456']) expect(errOf(await otp.verifyCode({ email: 'nobody@example.com', code: c }))).toBe('otp/invalid-code');
  });

  it('TC-039 a malformed email is refused', async () => {
    for (const bad of ['ayesha@', 'ayesha', '', '@x.com', 'a b@c.com']) {
      const r = await otp.requestCode({ email: bad });
      expect(r.status, bad).toBe(400);
      expect(errOf(r), bad).toBe('otp/invalid-email');
    }
    expect(mailer.sendOtpEmail).not.toHaveBeenCalled();
  });

  it('TC-040 a wrong code is refused', async () => {
    await otp.requestCode({ email: EMAIL });
    const r = await otp.verifyCode({ email: EMAIL, code: wrongCode(lastCode()) });
    expect(r.status).toBe(400);
    expect(errOf(r)).toBe('otp/invalid-code');
  });

  it('TC-040 (extra) codes that are not 6 digits are refused', async () => {
    await otp.requestCode({ email: EMAIL });
    for (const c of ['12345', '1234567', 'abcdef', '']) expect(errOf(await otp.verifyCode({ email: EMAIL, code: c })), c).toBe('otp/invalid-code');
  });

  it('TC-041 five wrong codes block the code; even the right one no longer works', async () => {
    await otp.requestCode({ email: EMAIL });
    const good = lastCode();
    const bad = wrongCode(good);
    for (let i = 1; i <= 4; i++) expect(errOf(await otp.verifyCode({ email: EMAIL, code: bad }))).toBe('otp/invalid-code');
    expect(errOf(await otp.verifyCode({ email: EMAIL, code: bad }))).toBe('otp/too-many-attempts');   // the 5th
    expect(errOf(await otp.verifyCode({ email: EMAIL, code: good }))).toBe('otp/too-many-attempts');
  });

  it('TC-042 a code older than 10 minutes is refused', async () => {
    await otp.requestCode({ email: EMAIL });
    const code = lastCode();
    vi.setSystemTime(Date.now() + minutes(10) + 1000);
    expect(errOf(await otp.verifyCode({ email: EMAIL, code }))).toBe('otp/invalid-code');
  });

  it('TC-042 (extra) a code still works just inside 10 minutes', async () => {
    await otp.requestCode({ email: EMAIL });
    const code = lastCode();
    vi.setSystemTime(Date.now() + minutes(9) + 50e3);
    expect(ok(await otp.verifyCode({ email: EMAIL, code }))).toBe(true);
  });

  it('TC-043 a code works only once', async () => {
    await otp.requestCode({ email: EMAIL });
    const code = lastCode();
    expect(ok(await otp.verifyCode({ email: EMAIL, code }))).toBe(true);
    expect(errOf(await otp.verifyCode({ email: EMAIL, code }))).toBe('otp/invalid-code');
  });

  it('TC-043 (extra) a reset token works only once', async () => {
    await otp.requestCode({ email: EMAIL });
    const { body: { resetToken } } = await otp.verifyCode({ email: EMAIL, code: lastCode() });
    expect(ok(await otp.resetPassword({ email: EMAIL, resetToken, password: 'Mango2026' }))).toBe(true);
    expect(errOf(await otp.resetPassword({ email: EMAIL, resetToken, password: 'Another2026' }))).toBe('otp/session-expired');
  });

  it('TC-044 a second request within one minute is refused (too soon)', async () => {
    await otp.requestCode({ email: EMAIL });
    const r = await otp.requestCode({ email: EMAIL });
    expect(r.status).toBe(429);
    expect(errOf(r)).toBe('otp/too-soon');
    expect(r.body.retryAfter).toBeGreaterThan(0);
    expect(mailer.sendOtpEmail).toHaveBeenCalledTimes(1);
  });

  it('TC-044 (extra) after a minute a new code can be requested, and the old code stops working', async () => {
    await otp.requestCode({ email: EMAIL });
    const first = lastCode();
    vi.setSystemTime(Date.now() + 61e3);
    expect(ok(await otp.requestCode({ email: EMAIL }))).toBe(true);
    expect(mailer.sendOtpEmail).toHaveBeenCalledTimes(2);
    const second = lastCode();
    if (first !== second) expect(errOf(await otp.verifyCode({ email: EMAIL, code: first }))).toBe('otp/invalid-code');
    expect(ok(await otp.verifyCode({ email: EMAIL, code: second }))).toBe(true);
  });

  it('TC-045 [FAILS TODAY: server says too-soon] the sixth request within an hour says "Too many tries. Wait a few minutes" (otp/too-many-requests)', async () => {
    for (let i = 0; i < 5; i++) {
      expect(ok(await otp.requestCode({ email: EMAIL })), `request ${i + 1}`).toBe(true);
      vi.setSystemTime(Date.now() + 61e3);
    }
    const sixth = await otp.requestCode({ email: EMAIL });
    expect(sixth.status).toBe(429);
    // The Excel sheet expects the "Too many tries" message here. If this fails the
    // server is answering "too-soon" ("We just sent a code") for the hourly limit too.
    expect(errOf(sixth)).toBe('otp/too-many-requests');
  });

  it('TC-046 a weak new password is refused and nothing is changed', async () => {
    await otp.requestCode({ email: EMAIL });
    const { body: { resetToken } } = await otp.verifyCode({ email: EMAIL, code: lastCode() });
    for (const weak of ['abc123', 'MangoMango', '12345678', '']) {
      const r = await otp.resetPassword({ email: EMAIL, resetToken, password: weak });
      expect(errOf(r), weak).toBe('otp/weak-password');
    }
    expect(h.auth._calls.updateUser).toHaveLength(0);
    // The token is still usable afterwards with a good password.
    expect(ok(await otp.resetPassword({ email: EMAIL, resetToken, password: 'Mango2026' }))).toBe(true);
  });

  it('TC-047 submitting the new password more than 10 minutes after verifying is refused', async () => {
    await otp.requestCode({ email: EMAIL });
    const { body: { resetToken } } = await otp.verifyCode({ email: EMAIL, code: lastCode() });
    vi.setSystemTime(Date.now() + minutes(10) + 1000);
    const r = await otp.resetPassword({ email: EMAIL, resetToken, password: 'Mango2026' });
    expect(errOf(r)).toBe('otp/session-expired');
    expect(h.auth._calls.updateUser).toHaveLength(0);
  });

  it('TC-047 (extra) a made-up or tampered reset token is refused', async () => {
    await otp.requestCode({ email: EMAIL });
    await otp.verifyCode({ email: EMAIL, code: lastCode() });
    for (const t of ['x'.repeat(64), 'f'.repeat(64), 'short', '', null]) {
      expect(errOf(await otp.resetPassword({ email: EMAIL, resetToken: t, password: 'Mango2026' })), String(t)).toBe('otp/session-expired');
    }
  });

  it('TC-036 (extra) a reset token for one email cannot reset another account', async () => {
    h.auth.addUser({ uid: 'sara', email: 'sara@example.com', password: 'x', emailVerified: true });
    await otp.requestCode({ email: EMAIL });
    const { body: { resetToken } } = await otp.verifyCode({ email: EMAIL, code: lastCode() });
    expect(errOf(await otp.resetPassword({ email: 'sara@example.com', resetToken, password: 'Mango2026' }))).toBe('otp/session-expired');
  });

  it('TC-035 (extra) if the email cannot be sent the person can try again straight away', async () => {
    mailer.sendOtpEmail.mockRejectedValueOnce(new Error('smtp down'));
    const r = await otp.requestCode({ email: EMAIL });
    expect(r.status).toBe(502);
    expect(errOf(r)).toBe('otp/send-failed');
    expect(ok(await otp.requestCode({ email: EMAIL }))).toBe(true);   // no 60-second wait
  });

  it('TC-045 (extra) a single IP address cannot ask more than 30 times an hour', async () => {
    let blocked = null;
    for (let i = 0; i < 40; i++) {
      const r = await otp.requestCode({ email: `person${i}@example.com` }, { ip: '9.9.9.9' });
      if (r.status === 429) { blocked = i; break; }
    }
    expect(blocked).toBe(30);
  });

  it('TC-035 (HTTP) only POST is allowed on /api/otp/request', async () => {
    const res = { status(c) { this.code = c; return this; }, json(b) { this.out = b; return this; }, setHeader() {} };
    await requestHandler({ method: 'GET', headers: {} }, res);
    expect(res.code).toBe(405);
  });
});

// ======================= FR1.8 Email verification code (sign-up) =======================
describe('FR1.8 Email verification code', () => {
  let bearer;
  const headers = () => ({ authorization: `Bearer ${bearer}` });
  beforeEach(() => {
    h.auth.addUser({ uid: 'newbie', email: 'new.user@example.com', password: 'Fridge123', emailVerified: false });
    bearer = h.auth.tokenFor('newbie');
  });
  const send = () => otp.sendSignupCode({}, { headers: headers() });
  const check = (code) => otp.checkSignupCode({ code }, { headers: headers() });

  it('TC-012 the correct code marks the account as verified', async () => {
    expect(ok(await send())).toBe(true);
    expect(lastTo()).toBe('new.user@example.com');
    expect(mailer.sendOtpEmail.mock.calls.at(-1)[3]).toBe('verify');
    const r = await check(lastCode());
    expect(ok(r)).toBe(true);
    expect(h.auth._calls.updateUser).toEqual([{ uid: 'newbie', emailVerified: true }]);
  });

  it('TC-012 (extra) the email comes from the sign-in token, not from the request', async () => {
    await otp.sendSignupCode({ email: 'victim@example.com' }, { headers: headers() });
    expect(lastTo()).toBe('new.user@example.com');
  });

  it('TC-012 (extra) with no sign-in token nothing is sent', async () => {
    await expect(otp.sendSignupCode({}, { headers: {} })).rejects.toMatchObject({ httpStatus: 401 });
    await expect(otp.checkSignupCode({ code: '123456' }, { headers: {} })).rejects.toMatchObject({ httpStatus: 401 });
    expect(mailer.sendOtpEmail).not.toHaveBeenCalled();
  });

  it('TC-013 only 6 digits count: 5 digits are refused, 6 digits are checked', async () => {
    await send();
    expect(errOf(await check('12345'))).toBe('otp/invalid-code');
    const r6 = await check(wrongCode(lastCode()));
    expect(errOf(r6)).toBe('otp/invalid-code');  // checked (and wrong), not rejected for length
  });

  it('TC-014 after 60 seconds a new code can be sent and the old one stops working', async () => {
    await send();
    const first = lastCode();
    vi.setSystemTime(Date.now() + 61e3);
    expect(ok(await send())).toBe(true);
    const second = lastCode();
    expect(mailer.sendOtpEmail).toHaveBeenCalledTimes(2);
    if (first !== second) expect(errOf(await check(first))).toBe('otp/invalid-code');
    expect(ok(await check(second))).toBe(true);
  });

  it('TC-015 a wrong code is refused', async () => {
    await send();
    const r = await check(wrongCode(lastCode()));
    expect(r.status).toBe(400);
    expect(errOf(r)).toBe('otp/invalid-code');
    expect(h.auth._calls.updateUser).toHaveLength(0);
  });

  it('TC-016 the fifth wrong code in a row says "Too many wrong codes"', async () => {
    await send();
    const bad = wrongCode(lastCode());
    for (let i = 1; i <= 4; i++) expect(errOf(await check(bad))).toBe('otp/invalid-code');
    expect(errOf(await check(bad))).toBe('otp/too-many-attempts');
    expect(errOf(await check(lastCode()))).toBe('otp/too-many-attempts');
  });

  it('TC-017 a code older than 10 minutes is refused', async () => {
    await send();
    const code = lastCode();
    vi.setSystemTime(Date.now() + minutes(10) + 1000);
    expect(errOf(await check(code))).toBe('otp/invalid-code');
    expect(h.auth._calls.updateUser).toHaveLength(0);
  });

  it('TC-018 a code that already worked cannot be used again', async () => {
    await send();
    const code = lastCode();
    expect(ok(await check(code))).toBe(true);
    expect(errOf(await check(code))).toBe('otp/invalid-code');
  });

  it('TC-019 asking for a second code within a minute is refused ("We just sent a code")', async () => {
    await send();
    const r = await send();
    expect(r.status).toBe(429);
    expect(errOf(r)).toBe('otp/too-soon');
    expect(mailer.sendOtpEmail).toHaveBeenCalledTimes(1);
  });

  it('TC-019 (extra) the sixth code within an hour is refused', async () => {
    for (let i = 0; i < 5; i++) { expect(ok(await send())).toBe(true); vi.setSystemTime(Date.now() + 61e3); }
    expect(await send()).toMatchObject({ status: 429 });
  });

  it('TC-020 (server side) letters and symbols are stripped; "ab#c12" can never be a valid 6-digit code', async () => {
    await send();
    expect(errOf(await check('ab#c12'))).toBe('otp/invalid-code');
  });

  it('TC-012 (extra) a code typed with spaces or dashes ("123 456") is still read as digits', async () => {
    await send();
    const code = lastCode();
    expect(ok(await check(`${code.slice(0, 3)} ${code.slice(3)}`))).toBe(true);
  });

  it('TC-022 an account that is already verified (e.g. Google) is not asked for a code', async () => {
    h.auth.addUser({ uid: 'g', email: 'g@example.com', emailVerified: true });
    const t = h.auth.tokenFor('g');
    const r = await otp.sendSignupCode({}, { headers: { authorization: `Bearer ${t}` } });
    expect(r.body).toEqual({ ok: true, alreadyVerified: true });
    expect(mailer.sendOtpEmail).not.toHaveBeenCalled();
  });

  it('TC-012 (HTTP) the endpoint accepts only "send" and "check"', async () => {
    const r = await otp.signupCodeStep({ action: 'explode' }, { headers: headers() });
    expect(r.status).toBe(400);
    expect(errOf(r)).toBe('otp/bad-request');
  });
});
