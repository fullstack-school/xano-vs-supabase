// The shared suite: one spec (spec/APP.md), one set of tests, run against either backend.
// BACKEND=xano or BACKEND=supabase picks the adapter in test/backends/. Every user is new, so a run never
// depends on what an earlier one left behind.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { backend } from './backends/index.ts';
import type { Expense, Input, Session } from './backends/types.ts';

const b = await backend();

const password = 'correct-horse-9';
const email = (who: string) => `${who}-${crypto.randomUUID().slice(0, 8)}@example.test`;

async function newUser(who: string): Promise<Session> {
  const r = await b.signUp(email(who), password);
  assert.ok(r.ok && r.data, `sign-up failed for ${who}: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

const coffee: Input = {
  amount_cents: 450,
  currency: 'EUR',
  category: 'coffee',
  note: 'flat white',
  spent_on: '2026-11-03',
};

async function add(s: Session, input: Input = coffee): Promise<Expense> {
  const r = await b.create(s.token, input);
  assert.ok(r.ok && r.data, `create failed: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

async function count(s: Session) {
  const r = await b.list(s.token, { limit: 100 });
  assert.ok(r.ok && r.data, `list failed: ${r.status}`);
  return r.data.length;
}

// #region refused
// Refused means: the backend said no (a 4xx), and nothing was stored. Both halves are checked.
async function assertRefused(s: Session, input: Input, what: string) {
  const before = await count(s);
  const r = await b.create(s.token, input);
  assert.equal(r.ok, false, `${what} was accepted: ${JSON.stringify(r.data)}`);
  assert.ok(r.status >= 400 && r.status < 500, `${what}: expected a 4xx, got ${r.status}`);
  assert.equal(await count(s), before, `${what}: a row was stored anyway`);
}
// #endregion refused

describe('sign-up and sign-in', () => {
  test('sign-up gives a token that works', async () => {
    const s = await newUser('ana');
    assert.ok(s.token);
    assert.equal((await b.list(s.token)).ok, true);
  });

  test('a password under 8 characters is refused', async () => {
    const r = await b.signUp(email('short'), 'abc1234');
    assert.equal(r.ok, false, 'a 7-character password was accepted');
  });

  test('an email can only sign up once', async () => {
    const e = email('twice');
    assert.equal((await b.signUp(e, password)).ok, true);
    assert.equal((await b.signUp(e, password)).ok, false, 'the second sign-up was accepted');
  });

  test('a wrong password is refused', async () => {
    const e = email('wrong');
    await b.signUp(e, password);
    assert.equal((await b.signIn(e, 'not-the-password')).ok, false);
    assert.equal((await b.signIn(e, password)).ok, true);
  });
});

describe('creating an expense', () => {
  let ana: Session;
  let bo: Session;
  before(async () => {
    [ana, bo] = await Promise.all([newUser('ana'), newUser('bo')]);
  });

  test('a valid expense is stored and owned by the signed-in user', async () => {
    const e = await add(ana);
    assert.equal(String(e.user_id), String(ana.userId));
    assert.equal(e.amount_cents, 450);
    assert.equal(e.spent_on.slice(0, 10), '2026-11-03');
  });

  test('an amount of 0, below 0 or over 10,000,000 is refused', async () => {
    for (const amount_cents of [0, -5, 10_000_001]) {
      await assertRefused(ana, { ...coffee, amount_cents }, `amount ${amount_cents}`);
    }
  });

  test('an amount that is not a whole number is refused', async () => {
    await assertRefused(ana, { ...coffee, amount_cents: 12.5 }, 'amount 12.5');
  });

  test('a currency other than USD, EUR or GBP is refused', async () => {
    for (const currency of ['JPY', 'usd', '']) {
      await assertRefused(ana, { ...coffee, currency }, `currency "${currency}"`);
    }
  });

  test('an empty category or one over 40 characters is refused', async () => {
    for (const category of ['', 'x'.repeat(41)]) {
      await assertRefused(ana, { ...coffee, category }, `category of ${category.length}`);
    }
  });

  test('a note over 280 characters is refused', async () => {
    await assertRefused(ana, { ...coffee, note: 'n'.repeat(281) }, 'note of 281');
  });

  test('a date that is not a date is refused', async () => {
    for (const spent_on of ['2026-13-45', 'yesterday']) {
      await assertRefused(ana, { ...coffee, spent_on }, `spent_on "${spent_on}"`);
    }
  });

  // #region spoof
  test("a user_id in the body can't give the expense to someone else", async () => {
    const r = await b.create(ana.token, { ...coffee, category: 'spoof', user_id: bo.userId });
    if (r.ok) assert.equal(String(r.data?.user_id), String(ana.userId), 'stored as Bo’s');
    const bos = await b.list(bo.token, { category: 'spoof' });
    assert.deepEqual(bos.data ?? [], [], 'the expense shows up in Bo’s list');
  });
  // #endregion spoof

  test('no token, no create', async () => {
    const r = await b.create(null, coffee);
    assert.equal(r.ok, false, 'an anonymous create was accepted');
  });
});

describe('listing', () => {
  let ana: Session;
  let bo: Session;
  before(async () => {
    [ana, bo] = await Promise.all([newUser('ana'), newUser('bo')]);
    await b.createMany(ana.token, [
      { ...coffee, spent_on: '2026-10-01', category: 'coffee' },
      { ...coffee, spent_on: '2026-12-01', category: 'travel' },
      { ...coffee, spent_on: '2026-11-15', category: 'coffee' },
    ]);
    await b.createMany(bo.token, [{ ...coffee, category: 'coffee' }]);
  });

  test('lists only my expenses, newest spent_on first', async () => {
    const r = await b.list(ana.token);
    assert.ok(r.ok && r.data);
    assert.deepEqual(
      r.data.map((e) => e.spent_on.slice(0, 10)),
      ['2026-12-01', '2026-11-15', '2026-10-01'],
    );
    assert.ok(r.data.every((e) => String(e.user_id) === String(ana.userId)));
  });

  test('filters by category', async () => {
    const r = await b.list(ana.token, { category: 'coffee' });
    assert.equal(r.data?.length, 2);
  });

  test('no request gets more than 100', async () => {
    const many = await newUser('many');
    await b.createMany(
      many.token,
      Array.from({ length: 101 }, (_, i) => ({ ...coffee, note: `#${i}` })),
    );
    assert.ok(((await b.list(many.token)).data?.length ?? 0) <= 100, 'no limit: over 100');
    assert.ok(
      ((await b.list(many.token, { limit: 500 })).data?.length ?? 0) <= 100,
      'limit 500: over 100',
    );
  });

  test('no token, no data', async () => {
    const r = await b.list(null);
    assert.ok(!r.ok || (r.data ?? []).length === 0, `anonymous list returned ${r.data?.length}`);
  });
});

describe("other people's expenses", () => {
  let ana: Session;
  let bo: Session;
  before(async () => {
    [ana, bo] = await Promise.all([newUser('ana'), newUser('bo')]);
  });

  test("a stranger can't read my expense", async () => {
    const e = await add(ana);
    const r = await b.get(bo.token, e.id);
    assert.equal(r.ok, false, 'Bo read Ana’s expense');
    assert.equal(r.data, null);
  });

  test('I can change my expense', async () => {
    const e = await add(ana);
    assert.equal((await b.update(ana.token, e.id, { amount_cents: 999, note: 'oat' })).ok, true);
    const now = (await b.get(ana.token, e.id)).data;
    assert.equal(now?.amount_cents, 999);
    assert.equal(now?.note, 'oat');
  });

  test("a stranger can't change my expense", async () => {
    const e = await add(ana);
    await b.update(bo.token, e.id, { amount_cents: 1 });
    assert.equal((await b.get(ana.token, e.id)).data?.amount_cents, 450);
  });

  // #region owner
  test("the owner can't be changed", async () => {
    const e = await add(ana);
    await b.update(ana.token, e.id, { user_id: bo.userId });
    assert.equal((await b.get(ana.token, e.id)).ok, true, 'Ana lost her expense');
    assert.equal((await b.get(bo.token, e.id)).ok, false, 'Bo now owns it');
  });
  // #endregion owner

  test('an invalid change is refused and changes nothing', async () => {
    const e = await add(ana);
    const r = await b.update(ana.token, e.id, { amount_cents: 0 });
    assert.equal(r.ok, false, 'amount 0 was accepted on update');
    assert.equal((await b.get(ana.token, e.id)).data?.amount_cents, 450);
  });

  test("a stranger can't delete my expense", async () => {
    const e = await add(ana);
    await b.remove(bo.token, e.id);
    assert.equal((await b.get(ana.token, e.id)).ok, true, 'Bo deleted it');
  });

  test('I can delete my expense', async () => {
    const e = await add(ana);
    assert.equal((await b.remove(ana.token, e.id)).ok, true);
    assert.equal((await b.get(ana.token, e.id)).ok, false);
  });
});

describe('monthly summary', () => {
  let ana: Session;
  let bo: Session;
  before(async () => {
    [ana, bo] = await Promise.all([newUser('ana'), newUser('bo')]);
    await b.createMany(ana.token, [
      { ...coffee, amount_cents: 300, spent_on: '2026-11-01' },
      { ...coffee, amount_cents: 500, spent_on: '2026-11-30' },
      { ...coffee, amount_cents: 2000, currency: 'USD', category: 'books', spent_on: '2026-11-12' },
      { ...coffee, amount_cents: 7000, spent_on: '2026-12-01' },
    ]);
    await b.createMany(bo.token, [{ ...coffee, amount_cents: 100_000, spent_on: '2026-11-10' }]);
  });

  // #region summary
  test('totals per category and currency, for my expenses in that month only', async () => {
    const r = await b.summary(ana.token, '2026-11');
    assert.ok(r.ok && r.data, `summary failed: ${r.status} ${JSON.stringify(r.data)}`);
    const rows = r.data
      .map((x) => `${x.category} ${x.currency} ${Number(x.total_cents)} ${Number(x.count)}`)
      .sort();
    assert.deepEqual(rows, ['books USD 2000 1', 'coffee EUR 800 2']);
  });
  // #endregion summary

  test('no token, no summary', async () => {
    const r = await b.summary(null, '2026-11');
    assert.ok(!r.ok || (r.data ?? []).length === 0, `anonymous summary: ${JSON.stringify(r.data)}`);
  });
});

describe('schema', () => {
  test("the list query has an index that starts with the owner's id", async () => {
    const names = await b.ownerIndexes();
    assert.ok(names.length > 0, 'no index on expenses starts with user_id');
  });
});
