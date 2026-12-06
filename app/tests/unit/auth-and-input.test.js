// Sign-up / sign-in / reset rules and messages (Epic 1), plus search and
// catalogue (Epic 3). Pure logic: no Firebase, no emulator.
import { describe, it, expect } from 'vitest';
import { checkPassword, isStrongEnough, isEmail } from '../../src/lib/passwordRules';
import { friendlyError } from '../../src/auth/errors';
import { searchCatalog, closest, nameKey, CATALOG, CATEGORIES } from '../../src/lib/catalog';
import { PRICES } from '../../src/lib/prices';

const unmet = (pw) => checkPassword(pw).filter((r) => !r.ok).map((r) => r.id);

describe('FR1.1 Password rules (live checks)', () => {
  it('TC-001 "Fridge123" meets all three checks', () => { expect(unmet('Fridge123')).toEqual([]); expect(isStrongEnough('Fridge123')).toBe(true); });
  it('TC-002 exactly 8 characters with a letter and a number is accepted (boundary)', () => { expect(unmet('Fridge12')).toEqual([]); expect(isStrongEnough('Fridge12')).toBe(true); });
  it('TC-003 the checks update while typing: abc -> abcdefgh -> abcdefg1', () => {
    const a = checkPassword('abc');
    expect(a[0]).toMatchObject({ id: 'length', ok: false, progress: ' (3 so far)' });
    expect(a[0].label + a[0].progress).toBe('8+ characters (3 so far)');
    expect(unmet('abcdefgh')).toEqual(['number']);
    expect(unmet('abcdefg1')).toEqual([]);
  });
  it('TC-004 7 characters: length check unmet and shows "(7 so far)"', () => {
    expect(unmet('Fridge1')).toEqual(['length']);
    expect(checkPassword('Fridge1')[0].progress).toBe(' (7 so far)');
    expect(isStrongEnough('Fridge1')).toBe(false);
  });
  it('TC-005 no number is refused', () => { expect(unmet('FridgeWise')).toEqual(['number']); expect(isStrongEnough('FridgeWise')).toBe(false); });
  it('TC-006 no letter is refused', () => { expect(unmet('12345678')).toEqual(['letter']); expect(isStrongEnough('12345678')).toBe(false); });
  it('TC-046 / TC-056 weak passwords are refused', () => {
    for (const w of ['abc123', 'MangoMango', '', 'a1']) expect(isStrongEnough(w), w).toBe(false);
  });
  it('TC-004 (extra) no progress text for an empty field', () => expect(checkPassword('')[0].progress).toBe(''));
  it('TC-001 (extra) spaces and symbols are allowed as long as the three rules are met', () => expect(isStrongEnough('my pass word 1!')).toBe(true));
});

describe('FR1.1 Email format', () => {
  it('TC-007 / TC-039 "ayesha@" and other malformed emails are refused', () => {
    for (const bad of ['ayesha@', 'ayesha', '@example.com', 'a b@example.com', 'a@b', '', '   ']) expect(isEmail(bad), bad).toBe(false);
  });
  it('TC-001 normal emails are accepted, with surrounding spaces ignored', () => {
    for (const ok of ['ayesha.khan@example.com', ' a@b.co ', 'x+y@sub.example.org']) expect(isEmail(ok), ok).toBe(true);
  });
});

describe('Friendly error messages (exact wording from the test cases)', () => {
  const msg = (code, ctx) => friendlyError({ code }, ctx);
  it('TC-008 email already registered', () => expect(msg('auth/email-already-in-use')).toBe('There is already an account with that email. Try signing in instead.'));
  it('TC-011 / TC-033 / TC-093 offline', () => expect(msg('auth/network-request-failed')).toBe("You're offline. Connect to the internet and try again."));
  it('TC-028 / TC-029 wrong password and unknown email give the SAME message (no account leak)', () => {
    const m = "Hmm, that email and password don't match.";
    for (const c of ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-login-credentials']) expect(msg(c), c).toBe(m);
  });
  it('TC-031 too many failed attempts', () => expect(msg('auth/too-many-requests')).toBe('Too many tries. Wait a few minutes and try again, or reset your password.'));
  it('TC-032 Google pop-up blocked', () => expect(msg('auth/popup-blocked')).toBe('Your browser blocked the Google window. Allow pop-ups for this site and try again.'));
  it('TC-024 closing the Google window on purpose shows no error', () => { expect(msg('auth/popup-closed-by-user')).toBeNull(); expect(msg('auth/cancelled-popup-request')).toBeNull(); });
  it('TC-007 / TC-039 / TC-120 invalid email', () => { for (const c of ['auth/invalid-email', 'otp/invalid-email', 'kitchen/invalid-email']) expect(msg(c)).toBe("That doesn't look like an email address."); });
  it('TC-015 / TC-040 wrong or expired code', () => expect(msg('otp/invalid-code')).toBe("That code isn't right, or it has expired. Check your email and try again."));
  it('TC-016 / TC-041 five wrong codes', () => expect(msg('otp/too-many-attempts')).toBe('Too many wrong codes. Ask for a new code and try again.'));
  it('TC-019 / TC-044 asked again too soon', () => expect(msg('otp/too-soon')).toBe('We just sent a code. Wait a moment before asking for another.'));
  it('TC-045 more than 5 requests an hour', () => expect(msg('otp/too-many-requests')).toBe('Too many tries. Wait a few minutes and try again.'));
  it('TC-046 / TC-056 weak password', () => { for (const c of ['otp/weak-password', 'auth/weak-password']) expect(msg(c)).toBe('Pick a stronger password: 8+ characters with a letter and a number.'); });
  it('TC-047 reset took too long', () => expect(msg('otp/session-expired')).toBe('This reset took too long. Start again to get a new code.'));
  it('TC-053 wrong current password (change-password screen) says "That\'s not your current password."', () => expect(msg('auth/invalid-credential', 'reauth')).toBe("That's not your current password."));
  it('TC-058 old session asks to sign in again', () => expect(msg('auth/requires-recent-login')).toBe('For your safety, please sign in again and retry.'));
  it('TC-088 kitchen name', () => expect(msg('kitchen/invalid-name')).toBe('Give the kitchen a name (up to 40 characters).'));
  it('TC-090 / TC-091 storage spots', () => expect(msg('kitchen/invalid-locations')).toBe('Each storage spot needs a name (up to 24 characters), and you can have up to 8.'));
  it('TC-092 eleventh kitchen', () => expect(msg('kitchen/too-many-kitchens')).toBe("You're in the most kitchens you can be in. Leave one to add another."));
  it('TC-069 / TC-112 bad invite code', () => expect(msg('kitchen/bad-code')).toMatch(/^That code isn't working\. It may have expired or been typed wrong/));
  it('TC-115 five wrong invite codes', () => expect(msg('kitchen/too-many-tries')).toBe('Too many wrong codes. Wait 10 minutes and try again.'));
  it('TC-116 too many new codes', () => expect(msg('kitchen/too-many-codes')).toBe("You've made a lot of new codes. Wait a bit before making another."));
  it('TC-117 owner-only invites', () => expect(msg('kitchen/invites-owner-only')).toBe('Only the owner can invite people to this kitchen.'));
  it('TC-118 private kitchen has no invite', () => expect(msg('kitchen/private')).toBe('Private kitchens are just for you, so they have no invite code.'));
  it('TC-119 full kitchen', () => expect(msg('kitchen/full')).toBe('This kitchen is full.'));
  it('TC-127 owner must hand over', () => expect(msg('kitchen/transfer-first')).toBe("You're the owner, so pick someone to take over before you leave."));
  it('TC-128 / TC-129 owner-only actions', () => expect(msg('kitchen/owner-only')).toBe('Only the kitchen owner can do that.'));
  it('TC-130 transfer to a non-member', () => expect(msg('kitchen/not-a-member')).toBe("That person isn't in this kitchen any more."));
  it('TC-131 removed member opens the old kitchen', () => expect(msg('kitchen/not-found')).toBe("That kitchen isn't available. You may have left it or been removed."));
  it('anything unknown gets a safe generic message, never a raw code', () => { expect(msg('weird/thing')).toBe('Something went wrong. Please try again.'); expect(friendlyError(null)).toBe('Something went wrong. Please try again.'); });
});

describe('FR3.1 / FR3.2 Searching the catalogue', () => {
  const names = (q, extra) => searchCatalog(q, extra).map((c) => c.name);
  it('TC-161 the Urdu word "doodh" finds Milk', () => expect(names('doodh')).toContain('Milk'));
  it('TC-162 a partial word "yog" finds Yoghurt', () => expect(names('yog')).toContain('Yoghurt'));
  it('TC-163 search ignores upper/lower case', () => { expect(names('MILK')[0]).toBe('Milk'); expect(names('MiLk')[0]).toBe('Milk'); });
  it('TC-194 atta, dahi and namak find Atta, Yoghurt and Salt', () => {
    expect(names('atta')[0]).toMatch(/^Atta/);
    expect(names('dahi')).toContain('Yoghurt');
    expect(names('namak')).toContain('Salt');
  });
  it('TC-302 "tom" finds Tomatoes', () => expect(names('tom')).toContain('Tomatoes'));
  it('TC-166 a word that is not in the list gives no matches', () => expect(searchCatalog('zzzxqq')).toEqual([]));
  it('TC-167 / TC-168 empty or spaces-only search gives nothing', () => { expect(searchCatalog('')).toEqual([]); expect(searchCatalog('   ')).toEqual([]); expect(searchCatalog(undefined)).toEqual([]); });
  it('TC-169 symbols do not crash and match nothing', () => { expect(() => searchCatalog('%%%<>')).not.toThrow(); expect(searchCatalog('%%%<>')).toEqual([]); expect(searchCatalog('.*')).toEqual([]); expect(searchCatalog('(')).toEqual([]); });
  it('TC-173 a person\'s own custom items are searched too, and come first', () => {
    const r = searchCatalog('chutney', [{ name: 'Homemade chutney', category: 'Other' }]);
    expect(r[0].name).toBe('Homemade chutney');
  });
  it('TC-179 a custom item named like a catalogue item does not list it twice', () => {
    const r = searchCatalog('milk', [{ name: 'Milk', custom: true }]);
    expect(r.filter((c) => c.name === 'Milk')).toHaveLength(1);
  });
  it('TC-166 (extra) "Did you mean" finds a close spelling, and nothing for rubbish', () => {
    expect(closest('kulchaa').name).toBe('Kulcha');
    expect(closest('zzzxqq')).toBeNull();
    expect(closest('ab')).toBeNull();
  });
  it('TC-171 names are matched ignoring brackets: "Atta (wheat flour)" and "atta" are the same key', () => {
    expect(nameKey('Atta (wheat flour)')).toBe('atta');
    expect(nameKey('  Green   Chillies (mirchi) ')).toBe('green chillies');
  });
});

describe('Catalogue data (FR3.20, FR6.6)', () => {
  it('TC-182 every catalogue item has a unique id and a known category', () => {
    const ids = CATALOG.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of CATALOG) expect(CATEGORIES, c.id).toContain(c.category);
  });
  it('TC-438 every catalogue item has a price range (low <= high) so estimates work', () => {
    for (const c of CATALOG) {
      expect(PRICES[c.id], c.id).toBeDefined();
      expect(PRICES[c.id][0], c.id).toBeLessThanOrEqual(PRICES[c.id][1]);
    }
  });
  it('TC-311 / TC-312 / TC-313 default shelf life: Milk 7, Eggs 21, Chicken 2 days; Atta unknown', () => {
    const d = (id) => CATALOG.find((c) => c.id === id).shelfDays;
    expect([d('milk'), d('eggs'), d('chicken'), d('atta')]).toEqual([7, 21, 2, null]);
  });
  it('TC-311 / TC-312 use-by for fresh dairy and meat, best-before for eggs', () => {
    const t = (id) => CATALOG.find((c) => c.id === id).dateType;
    expect([t('milk'), t('chicken'), t('eggs')]).toEqual(['use-by', 'use-by', 'best-before']);
  });
});
