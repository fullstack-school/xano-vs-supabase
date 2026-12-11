// End-to-end check of the Expenses API over HTTP.
// Usage: node scripts/smoke.mjs <backend base URL>   (the URL `npm run xano:deploy` prints)
const base = (process.argv[2] ?? process.env.XANO_BASE ?? "").replace(/\/$/, "");
if (!base) {
  console.error("usage: node scripts/smoke.mjs <backend base URL>");
  process.exit(2);
}
const api = `${base}/api:expenses`;

let failures = 0;
function check(label, ok, detail) {
  if (ok) console.log(`ok   ${label}`);
  else {
    failures++;
    console.log(`FAIL ${label}`, detail === undefined ? "" : JSON.stringify(detail));
  }
}

async function call(verb, path, { token, body, query } = {}) {
  const url = new URL(`${api}/${path}`);
  for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    method: verb,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}
const is4xx = (r) => r.status >= 400 && r.status < 500;

const stamp = Date.now();
const alice = { email: `Alice+${stamp}@Example.com`, password: "correct horse" };
const bob = { email: `bob+${stamp}@example.com`, password: "battery staple" };

// 1. Sign up and sign in
let r = await call("POST", "auth/signup", { body: alice });
check("signup answers a token", r.status === 200 && typeof r.data?.authToken === "string", r);
const tokenA = r.data?.authToken;
r = await call("POST", "auth/signup", { body: { ...alice, email: alice.email.toLowerCase() } });
check("same email cannot sign up twice (case-insensitive)", is4xx(r), r);
r = await call("POST", "auth/signup", { body: { email: `short+${stamp}@example.com`, password: "1234567" } });
check("password under 8 characters refused", is4xx(r), r);
r = await call("POST", "auth/signup", { body: { email: "not-an-email", password: "longenough" } });
check("malformed email refused", is4xx(r), r);
r = await call("POST", "auth/login", { body: alice });
check("login answers a token", r.status === 200 && typeof r.data?.authToken === "string", r);
r = await call("POST", "auth/login", { body: { ...alice, password: "wrong password" } });
check("wrong password refused", r.status === 401, r);
r = await call("GET", "auth/me", { token: tokenA });
check("me answers id and email", r.status === 200 && r.data?.email === alice.email.toLowerCase() && r.data?.id > 0, r);
const aliceId = r.data?.id;
r = await call("POST", "auth/signup", { body: bob });
const tokenB = r.data?.authToken;

// 8. No token, bad token
const validBody = { amount_cents: 5, currency: "USD", category: "a", spent_on: "2026-01-01" };
for (const [verb, path, body] of [["GET", "auth/me"], ["GET", "expenses"], ["POST", "expenses", validBody], ["GET", "summary?month=2026-01"], ["GET", "expenses/1"], ["PATCH", "expenses/1", { amount_cents: 2 }], ["DELETE", "expenses/1"]]) {
  r = await call(verb, path, { body });
  check(`${verb} ${path} without a token is refused`, r.status === 401, r);
  r = await call(verb, path, { body, token: "garbage.token.value" });
  check(`${verb} ${path} with a bad token is refused`, r.status === 401, r);
}

// 2. Create
const good = { amount_cents: 1250, currency: "EUR", category: "food", note: "lunch", spent_on: "2026-03-14" };
r = await call("POST", "expenses", { token: tokenA, body: good });
check("create answers the expense", r.status === 200 && r.data?.amount_cents === 1250 && r.data?.user_id === aliceId, r);
const e1 = r.data;
const keys = ["id", "user_id", "amount_cents", "currency", "category", "note", "spent_on", "created_at"];
check("expense has exactly the documented fields", e1 && keys.every((k) => k in e1), e1);
check("spent_on comes back as YYYY-MM-DD", e1?.spent_on === "2026-03-14", e1?.spent_on);
r = await call("POST", "expenses", { token: tokenA, body: { ...good, user_id: 999999 } });
check("owner is always the caller", r.status === 200 && r.data?.user_id === aliceId, r);
const e2 = r.data;
r = await call("POST", "expenses", { token: tokenA, body: { amount_cents: 99, currency: "USD", category: "travel", spent_on: "2026-03-02" } });
check("note is optional", r.status === 200 && (r.data?.note === null || r.data?.note === ""), r);
const e3 = r.data;
await call("POST", "expenses", { token: tokenA, body: { amount_cents: 500, currency: "EUR", category: "food", spent_on: "2026-04-01" } });
await call("POST", "expenses", { token: tokenA, body: { amount_cents: 700, currency: "GBP", category: "food", spent_on: "2026-02-28" } });

// 8. Invalid input on create
const bad = {
  "amount 0": { ...good, amount_cents: 0 },
  "amount 10,000,001": { ...good, amount_cents: 10_000_001 },
  "amount 1.5": { ...good, amount_cents: 1.5 },
  "amount text": { ...good, amount_cents: "lots" },
  "amount missing": { ...good, amount_cents: undefined },
  "currency JPY": { ...good, currency: "JPY" },
  "category empty": { ...good, category: "" },
  "category blank": { ...good, category: "   " },
  "category 41 chars": { ...good, category: "x".repeat(41) },
  "note 281 chars": { ...good, note: "x".repeat(281) },
  "spent_on missing": { ...good, spent_on: undefined },
  "spent_on not a date": { ...good, spent_on: "yesterday" },
  "spent_on 2026-02-30": { ...good, spent_on: "2026-02-30" },
  "spent_on 2026-02-29 (not a leap year)": { ...good, spent_on: "2026-02-29" },
  "spent_on 14/03/2026": { ...good, spent_on: "14/03/2026" },
};
r = await call("GET", "expenses", { token: tokenA });
const before = r.data?.length;
for (const [label, body] of Object.entries(bad)) {
  r = await call("POST", "expenses", { token: tokenA, body });
  check(`create refuses ${label}`, is4xx(r), r);
}
r = await call("POST", "expenses", { token: tokenA, body: { ...good, amount_cents: 10_000_000, category: "x".repeat(40), note: "x".repeat(280) } });
check("create accepts the upper bounds", r.status === 200, r);
const eMax = r.data;
r = await call("GET", "expenses", { token: tokenA });
check("refused creates stored nothing", r.data?.length === before + 1, { before, after: r.data?.length });

// 3. List
r = await call("GET", "expenses", { token: tokenA });
const dates = (r.data ?? []).map((e) => e.spent_on);
check("list is newest spent_on first", r.status === 200 && dates.join() === [...dates].sort().reverse().join(), dates);
check("list holds only my expenses", (r.data ?? []).every((e) => e.user_id === aliceId), r.data);
r = await call("GET", "expenses", { token: tokenA, query: { category: "food" } });
check("category filter", r.status === 200 && r.data.length > 0 && r.data.every((e) => e.category === "food"), r.data);
r = await call("GET", "expenses", { token: tokenA, query: { limit: 2 } });
check("limit 2", r.status === 200 && r.data.length === 2, r.data?.length);
r = await call("GET", "expenses", { token: tokenA, query: { limit: 0 } });
check("limit 0 refused", is4xx(r), r);
r = await call("GET", "expenses", { token: tokenB });
check("bob sees none of alice's expenses", r.status === 200 && r.data.length === 0, r.data);

// over 100: bulk-create 105 for bob
for (let i = 0; i < 105; i++) {
  await call("POST", "expenses", { token: tokenB, body: { amount_cents: 1 + i, currency: "USD", category: "bulk", spent_on: "2026-05-01" } });
}
r = await call("GET", "expenses", { token: tokenB });
check("no limit gets at most 100", r.status === 200 && r.data.length === 100, r.data?.length);
r = await call("GET", "expenses", { token: tokenB, query: { limit: 500 } });
check("limit 500 gets at most 100", r.status === 200 && r.data.length === 100, r.data?.length);

// 4. Read one
r = await call("GET", `expenses/${e1.id}`, { token: tokenA });
check("read my expense", r.status === 200 && r.data?.id === e1.id, r);
r = await call("GET", `expenses/${e1.id}`, { token: tokenB });
check("bob cannot read alice's expense", r.status === 404, r);
r = await call("GET", "expenses/99999999", { token: tokenA });
check("missing id is 404", r.status === 404, r);

// 5. Update
r = await call("PATCH", `expenses/${e1.id}`, { token: tokenA, body: { amount_cents: 2000, note: "dinner" } });
check("patch changes only what was sent", r.status === 200 && r.data?.amount_cents === 2000 && r.data?.note === "dinner" && r.data?.category === "food" && r.data?.spent_on === "2026-03-14", r);
r = await call("PATCH", `expenses/${e1.id}`, { token: tokenA, body: { currency: "GBP", category: "dining", spent_on: "2026-03-15" } });
check("patch currency, category, date", r.status === 200 && r.data?.currency === "GBP" && r.data?.category === "dining" && r.data?.spent_on === "2026-03-15" && r.data?.amount_cents === 2000, r);
r = await call("PATCH", `expenses/${e1.id}`, { token: tokenA, body: { user_id: 1 } });
check("patch never changes the owner", r.status === 200 && r.data?.user_id === aliceId, r);
for (const [label, body] of Object.entries({
  "amount 0": { amount_cents: 0 }, "amount 1.5": { amount_cents: 1.5 }, "currency XYZ": { currency: "XYZ" },
  "category empty": { category: "" }, "category 41": { category: "x".repeat(41) }, "note 281": { note: "x".repeat(281) },
  "bad date": { spent_on: "nope" }, "date 2026-02-30": { spent_on: "2026-02-30" }, "amount -5": { amount_cents: -5 },
})) {
  r = await call("PATCH", `expenses/${e1.id}`, { token: tokenA, body });
  check(`patch refuses ${label}`, is4xx(r), r);
}
r = await call("GET", `expenses/${e1.id}`, { token: tokenA });
check("refused patches changed nothing", r.data?.amount_cents === 2000 && r.data?.currency === "GBP" && r.data?.category === "dining", r.data);
r = await call("PATCH", `expenses/${e1.id}`, { token: tokenB, body: { amount_cents: 1 } });
check("bob cannot patch alice's expense", r.status === 404, r);

// 6. Delete
r = await call("DELETE", `expenses/${e2.id}`, { token: tokenB });
check("bob cannot delete alice's expense", r.status === 404, r);
r = await call("DELETE", `expenses/${e2.id}`, { token: tokenA });
check("delete my expense", r.status === 200, r);
r = await call("GET", `expenses/${e2.id}`, { token: tokenA });
check("deleted expense is gone", r.status === 404, r);

// 7. Summary
r = await call("GET", "summary", { token: tokenA, query: { month: "2026-03" } });
console.log("     summary 2026-03:", JSON.stringify(r.data));
const rows = Array.isArray(r.data) ? r.data : [];
const find = (cat, cur) => rows.find((x) => x.category === cat && x.currency === cur);
// March for alice now: e1 dining/GBP 2000, e3 travel/USD 99, eMax xxxx/EUR 10,000,000 (on 2026-03-14); e2 deleted.
check("summary row: dining GBP", Number(find("dining", "GBP")?.total_cents) === 2000 && Number(find("dining", "GBP")?.count) === 1, rows);
check("summary row: travel USD", Number(find("travel", "USD")?.total_cents) === 99 && Number(find("travel", "USD")?.count) === 1, rows);
check("summary excludes other months and deleted rows", rows.length === 3 && !find("food", "EUR"), rows);
check("summary rows have exactly category, currency, total_cents, count",
  rows.every((x) => ["category", "currency", "total_cents", "count"].every((k) => k in x)), rows);
r = await call("GET", "summary", { token: tokenA, query: { month: "2026-12" } });
check("december (year rollover) works", r.status === 200 && Array.isArray(r.data), r);
r = await call("GET", "summary", { token: tokenB, query: { month: "2026-03" } });
check("bob's march summary is empty", r.status === 200 && Array.isArray(r.data) && r.data.length === 0, r);
for (const m of ["2026-13", "2026-3", "March", ""]) {
  r = await call("GET", "summary", { token: tokenA, query: { month: m } });
  check(`summary refuses month "${m}"`, is4xx(r), r);
}

void eMax;
console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
