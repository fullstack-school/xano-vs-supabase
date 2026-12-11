import {
  workspace,
  table,
  apiGroup,
  query,
  defineFunction,
  f,
  input,
  s,
  ref,
  inp,
  auth,
  c,
  col,
  expr,
  cmp,
  withFilters,
  fl,
  qf,
  guard,
  expect,
  resp,
} from "@xano/sdk";

/**
 * Expenses API: a personal expense tracker.
 *
 * Every endpoint lives in one API group, canonical `expenses`, so the paths are
 * `<host>/api:expenses/<path>`. Users sign up with an email and a password and
 * get a bearer token; every expense endpoint is `auth: users` and only ever
 * reads or writes rows whose `user_id` is the caller.
 */

// ── Tables ───────────────────────────────────────────────────────────────────

const users = table({
  name: "users",
  auth: true,
  schema: {
    // Lowercased on write so the unique index below is effectively case-insensitive.
    email: f.email({ required: true, methods: ["trim", "lower"] }),
    password: f.password({ required: true }),
  },
  index: [{ type: "unique", fields: [{ name: "email" }] }],
});

const CURRENCIES = ["USD", "EUR", "GBP"] as const;

// #region table
const expenses = table({
  name: "expenses",
  schema: {
    user_id: f.tableRef(users, { required: true }),
    amount_cents: f.int({ required: true }),
    currency: f.enum(CURRENCIES, { required: true }),
    category: f.text({ required: true }),
    note: f.text({ nullable: true }),
    spent_on: f.date({ required: true }),
  },
  index: [
    // "My expenses, newest spent_on first": an equality on user_id then an
    // ordered range over spent_on, served straight from the index whatever the
    // table's total size.
    { type: "btree", fields: [{ name: "user_id" }, { name: "spent_on", op: "desc" }] },
    // The same list narrowed to one category, and the monthly summary.
    {
      type: "btree",
      fields: [{ name: "user_id" }, { name: "category" }, { name: "spent_on", op: "desc" }],
    },
  ],
});
// #endregion

// ── API group ────────────────────────────────────────────────────────────────

const api = apiGroup({ name: "expenses", canonical: "expenses" });

const MAX_AMOUNT = 10_000_000;
const MAX_LIST = 100;
const INVALID_LOGIN = "Invalid email or password.";

// ── Auth ─────────────────────────────────────────────────────────────────────

const signup = query({
  name: "auth/signup",
  verb: "POST",
  apiGroup: api,
  input: {
    email: input.email({ required: true, methods: ["trim", "lower"] }),
    // input.text, not input.password: the f.password column hashes on write.
    password: input.text({ required: true, sensitive: true }),
  },
  stack: [
    s.precondition({
      expr: expr(withFilters(inp("password"), fl.strlen()), ">=", c.int(8)),
      error: c.text("Password must be at least 8 characters."),
      error_type: "badrequest",
    }),
    s.db.has({ table: users, fieldName: "email", fieldValue: inp("email"), as: "taken" }),
    s.precondition({
      expr: expr(ref("taken"), "=", c.bool(false)),
      error: c.text("An account with this email already exists."),
      error_type: "badrequest",
    }),
    s.db.add({
      table: users,
      row: { email: inp("email"), password: inp("password") },
      output: ["id"],
      as: "user",
    }),
    s.security.create_auth_token({ table: users, id: ref("user.id"), as: "token" }),
  ],
  response: { authToken: ref("token") },
  tests: [
    {
      name: "refuses a short password",
      input: { email: c.text("short@example.com"), password: c.text("1234567") },
      expect: [expect.to_throw(c.text("at least 8 characters"))],
    },
    {
      name: "signs up and returns a token",
      input: { email: c.text("new@example.com"), password: c.text("correct horse") },
      expect: [expect.to_be_defined(resp("authToken"))],
    },
  ],
});

const login = query({
  name: "auth/login",
  verb: "POST",
  apiGroup: api,
  input: {
    email: input.email({ required: true, methods: ["trim", "lower"] }),
    password: input.text({ required: true, sensitive: true }),
  },
  stack: [
    s.db.get({
      table: users,
      fieldName: "email",
      fieldValue: inp("email"),
      output: ["id", "password"],
      as: "user",
    }),
    s.precondition({
      expr: expr(ref("user", { safe: true }), "!=", c.null()),
      error: c.text(INVALID_LOGIN),
      error_type: "unauthorized",
    }),
    s.security.check_password({
      text_password: inp("password"),
      hash_password: ref("user.password"),
      as: "ok",
    }),
    s.precondition({
      expr: expr(ref("ok"), "=", c.bool(true)),
      error: c.text(INVALID_LOGIN),
      error_type: "unauthorized",
    }),
    s.security.create_auth_token({ table: users, id: ref("user.id"), as: "token" }),
  ],
  response: { authToken: ref("token") },
  tests: [
    {
      name: "refuses an unknown email",
      input: { email: c.text("nobody@example.com"), password: c.text("whatever123") },
      expect: [expect.to_throw(c.text(INVALID_LOGIN))],
    },
  ],
});

const me = query({
  name: "auth/me",
  verb: "GET",
  apiGroup: api,
  auth: users,
  stack: [
    s.db.get({ table: users, fieldValue: auth("id"), output: ["id", "email"], as: "user" }),
    guard.found("user", { errorType: "unauthorized", message: "Not signed in." }),
  ],
  response: { id: ref("user.id"), email: ref("user.email") },
});

// ── Shared validation ────────────────────────────────────────────────────────

/**
 * A real calendar date in `YYYY-MM-DD`. `input.date` coerces instead of refusing
 * ("yesterday" binds today, 2026-02-30 rolls over to 2026-03-02), so dates come
 * in as text and must survive a round trip through a timestamp unchanged.
 */
const checkDate = defineFunction({
  name: "check_date",
  input: { value: input.text({ required: true, methods: ["trim"] }) },
  stack: [
    s.precondition({
      expr: expr(
        withFilters(c.regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/), fl.regex_test(inp("value"))),
        "=",
        c.bool(true),
      ),
      error: c.text("spent_on must be a date, YYYY-MM-DD."),
      error_type: "badrequest",
    }),
    s.set_var(
      "normalized",
      withFilters(inp("value"), fl.to_epochms("UTC"), fl.epochms_date("Y-m-d", "UTC")),
    ),
    s.precondition({
      expr: expr(ref("normalized"), "===", inp("value")),
      error: c.text("spent_on must be a date, YYYY-MM-DD."),
      error_type: "badrequest",
    }),
  ],
  response: inp("value"),
  tests: [
    { name: "accepts a real date", input: { value: c.text("2024-02-29") }, expect: [expect.to_equal(resp(), c.text("2024-02-29"))] },
    { name: "refuses February 30", input: { value: c.text("2026-02-30") }, expect: [expect.to_throw(c.text("YYYY-MM-DD"))] },
    { name: "refuses a word", input: { value: c.text("yesterday") }, expect: [expect.to_throw(c.text("YYYY-MM-DD"))] },
  ],
});

/** `YYYY-MM` → the first day of that month and of the next, as `YYYY-MM-DD`. */
const monthRange = defineFunction({
  name: "month_range",
  input: { month: input.text({ required: true, methods: ["trim"] }) },
  stack: [
    s.precondition({
      expr: expr(
        withFilters(c.regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/), fl.regex_test(inp("month"))),
        "=",
        c.bool(true),
      ),
      error: c.text("month must be YYYY-MM."),
      error_type: "badrequest",
    }),
    s.set_var("start", withFilters(inp("month"), fl.concat("-01"))),
    s.set_var(
      "end",
      withFilters(
        ref("start"),
        fl.to_epochms("UTC"),
        fl.epochms_transform("+1 month", "UTC"),
        fl.epochms_date("Y-m-d", "UTC"),
      ),
    ),
  ],
  response: { start: ref("start"), end: ref("end") },
  tests: [
    {
      name: "december rolls into the next year",
      input: { month: c.text("2026-12") },
      expect: [expect.to_equal(resp("start"), c.text("2026-12-01")), expect.to_equal(resp("end"), c.text("2027-01-01"))],
    },
    { name: "refuses month 13", input: { month: c.text("2026-13") }, expect: [expect.to_throw(c.text("YYYY-MM"))] },
    { name: "refuses a one-digit month", input: { month: c.text("2026-3") }, expect: [expect.to_throw(c.text("YYYY-MM"))] },
  ],
});

// ── Expenses ─────────────────────────────────────────────────────────────────

/** A whole number from 1 to MAX_AMOUNT; `amount_cents` arrives as a decimal so 1.5 is refused, not floored. */
const amountChecks = (name: string) =>
  [
    s.precondition({
      expr: expr(withFilters(inp(name), fl.floor()), "=", inp(name)),
      error: c.text("amount_cents must be a whole number."),
      error_type: "badrequest",
    }),
    s.precondition({
      expr: expr(inp(name), ">=", c.int(1)),
      error: c.text(`amount_cents must be between 1 and ${MAX_AMOUNT}.`),
      error_type: "badrequest",
    }),
    s.precondition({
      expr: expr(inp(name), "<=", c.int(MAX_AMOUNT)),
      error: c.text(`amount_cents must be between 1 and ${MAX_AMOUNT}.`),
      error_type: "badrequest",
    }),
  ] as const;

/** 1 to 40 characters after trimming. */
const categoryChecks = (name: string) =>
  [
    s.precondition({
      expr: expr(withFilters(inp(name), fl.strlen()), ">=", c.int(1)),
      error: c.text("category must be 1 to 40 characters."),
      error_type: "badrequest",
    }),
    s.precondition({
      expr: expr(withFilters(inp(name), fl.strlen()), "<=", c.int(40)),
      error: c.text("category must be 1 to 40 characters."),
      error_type: "badrequest",
    }),
  ] as const;

const noteCheck = (name: string) =>
  s.precondition({
    expr: expr(withFilters(inp(name), fl.first_notnull(c.text("")), fl.strlen()), "<=", c.int(280)),
    error: c.text("note must be at most 280 characters."),
    error_type: "badrequest",
  });

// #region createExpense
const createExpense = query({
  name: "expenses",
  verb: "POST",
  apiGroup: api,
  auth: users,
  input: {
    amount_cents: input.decimal({ required: true }),
    currency: input.enum(CURRENCIES, { required: true }),
    category: input.text({ required: true, methods: ["trim"] }),
    note: input.text({ nullable: true }),
    spent_on: input.text({ required: true }),
  },
  stack: [
    ...amountChecks("amount_cents"),
    ...categoryChecks("category"),
    noteCheck("note"),
    s.function.run({ fn: checkDate, input: { value: inp("spent_on") }, as: "spent_on" }),
    s.db.add({
      table: expenses,
      row: {
        user_id: auth("id"),
        amount_cents: withFilters(inp("amount_cents"), fl.to_int()),
        currency: inp("currency"),
        category: inp("category"),
        note: inp("note"),
        spent_on: ref("spent_on"),
      },
      as: "expense",
    }),
  ],
  response: ref("expense"),
});
// #endregion

const listExpenses = query({
  name: "expenses",
  verb: "GET",
  apiGroup: api,
  auth: users,
  input: {
    category: input.text({ nullable: true, methods: ["trim"] }),
    limit: input.int({ nullable: true }),
  },
  stack: [
    s.set_var("limit", withFilters(inp("limit"), fl.first_notnull(c.int(MAX_LIST)))),
    s.precondition({
      expr: expr(ref("limit"), ">=", c.int(1)),
      error: c.text(`limit must be between 1 and ${MAX_LIST}.`),
      error_type: "badrequest",
    }),
    // Never more than MAX_LIST, asked for or not.
    s.conditional({
      when: expr(ref("limit"), ">", c.int(MAX_LIST)),
      then: [s.update_var("limit", c.int(MAX_LIST))],
    }),
    s.db.query({
      table: expenses,
      where: [
        expr(col("user_id"), "=", auth("id")),
        cmp(col("category"), "=", inp("category"), { ignoreEmpty: true }),
      ],
      sort: [
        { sortBy: "spent_on", dir: "desc" },
        { sortBy: "id", dir: "desc" },
      ],
      paging: { page: 1, per_page: ref("limit"), metadata: false },
      as: "rows",
    }),
  ],
  response: ref("rows"),
});

const getExpense = query({
  name: "expenses/{expense_id}",
  verb: "GET",
  apiGroup: api,
  auth: users,
  input: { expense_id: input.int({ required: true }) },
  stack: [
    s.db.get({ table: expenses, fieldValue: inp("expense_id"), as: "expense" }),
    // 404 both when it does not exist and when it is someone else's.
    ...guard.owner("expense", "user_id"),
  ],
  response: ref("expense"),
});

const updateExpense = query({
  name: "expenses/{expense_id}",
  verb: "PATCH",
  apiGroup: api,
  auth: users,
  input: {
    expense_id: input.int({ required: true }),
    amount_cents: input.decimal({ nullable: true }),
    currency: input.enum(CURRENCIES, { nullable: true }),
    category: input.text({ nullable: true, methods: ["trim"] }),
    note: input.text({ nullable: true }),
    spent_on: input.text({ nullable: true }),
  },
  stack: [
    s.db.get({ table: expenses, fieldValue: inp("expense_id"), as: "expense" }),
    ...guard.owner("expense", "user_id"),
    // #region updateChecks
    // Strict !==: the loose != treats 0 and "" as null and would skip the checks.
    s.conditional({
      when: expr(inp("amount_cents"), "!==", c.null()),
      then: [...amountChecks("amount_cents")],
    }),
    s.conditional({
      when: expr(inp("category"), "!==", c.null()),
      then: [...categoryChecks("category")],
    }),
    noteCheck("note"),
    s.set_var("spent_on", ref("expense.spent_on")),
    s.conditional({
      when: expr(inp("spent_on"), "!==", c.null()),
      then: [s.function.run({ fn: checkDate, input: { value: inp("spent_on") }, as: "spent_on" })],
    }),
    // #endregion
    // An omitted field keeps its stored value; user_id is never written.
    s.db.edit({
      table: expenses,
      fieldValue: inp("expense_id"),
      row: {
        amount_cents: withFilters(
          inp("amount_cents"),
          fl.first_notnull(ref("expense.amount_cents")),
          fl.to_int(),
        ),
        currency: withFilters(inp("currency"), fl.first_notnull(ref("expense.currency"))),
        category: withFilters(inp("category"), fl.first_notnull(ref("expense.category"))),
        note: withFilters(inp("note"), fl.first_notnull(ref("expense.note"))),
        spent_on: ref("spent_on"),
      },
      as: "updated",
    }),
  ],
  response: ref("updated"),
});

const deleteExpense = query({
  name: "expenses/{expense_id}",
  verb: "DELETE",
  apiGroup: api,
  auth: users,
  input: { expense_id: input.int({ required: true }) },
  stack: [
    s.db.get({ table: expenses, fieldValue: inp("expense_id"), output: ["id", "user_id"], as: "expense" }),
    ...guard.owner("expense", "user_id"),
    s.db.del({ table: expenses, fieldValue: inp("expense_id") }),
  ],
  response: { deleted: c.bool(true), id: inp("expense_id") },
});

const summary = query({
  name: "summary",
  verb: "GET",
  apiGroup: api,
  auth: users,
  input: { month: input.text({ required: true }) },
  stack: [
    s.function.run({ fn: monthRange, input: { month: inp("month") }, as: "range" }),
    s.db.query({
      table: expenses,
      where: [
        expr(col("user_id"), "=", auth("id")),
        expr(col("spent_on"), ">=", ref("range.start")),
        expr(col("spent_on"), "<", ref("range.end")),
      ],
      returnType: "aggregate",
      aggregate: {
        group: [
          { name: "category", as: "category" },
          { name: "currency", as: "currency" },
        ],
        eval: [
          { name: "amount_cents", as: "total_cents", filters: [qf.sum()] },
          { name: "id", as: "count", filters: [qf.count()] },
        ],
      },
      as: "rows",
    }),
  ],
  response: ref("rows"),
});

export default workspace("xano-app")
  .registerTables([users, expenses])
  .registerApiGroups([api])
  .registerFunctions([checkDate, monthRange])
  .registerQueries([
    signup,
    login,
    me,
    createExpense,
    listExpenses,
    getExpense,
    updateExpense,
    deleteExpense,
    summary,
  ]);
