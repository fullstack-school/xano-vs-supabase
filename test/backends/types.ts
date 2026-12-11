// The one interface the shared tests drive. Each backend answers it in its own way: Xano over its REST
// endpoints, Supabase through supabase-js. A result says whether the backend accepted the request, its
// HTTP status, and the data it returned.
export type Expense = {
  id: number | string;
  user_id: number | string;
  amount_cents: number;
  currency: string;
  category: string;
  note: string | null;
  spent_on: string;
};

export type Input = {
  amount_cents?: unknown;
  currency?: unknown;
  category?: unknown;
  note?: unknown;
  spent_on?: unknown;
  user_id?: unknown;
};

export type Result<T> = { ok: boolean; status: number; data: T | null };

export type Session = { token: string; userId: number | string; email: string };

export type SummaryRow = { category: string; currency: string; total_cents: number; count: number };

export interface Backend {
  name: 'xano' | 'supabase';
  signUp(email: string, password: string): Promise<Result<Session>>;
  signIn(email: string, password: string): Promise<Result<Session>>;
  create(token: string | null, input: Input): Promise<Result<Expense>>;
  /** Several rows for one user, for the list tests; each through the same path as create(). */
  createMany(token: string, inputs: Input[]): Promise<void>;
  list(
    token: string | null,
    opts?: { category?: string; limit?: number },
  ): Promise<Result<Expense[]>>;
  get(token: string | null, id: Expense['id']): Promise<Result<Expense>>;
  update(token: string | null, id: Expense['id'], patch: Input): Promise<Result<unknown>>;
  remove(token: string | null, id: Expense['id']): Promise<Result<unknown>>;
  summary(token: string | null, month: string): Promise<Result<SummaryRow[]>>;
  /** The index names on the expenses table whose first column is the owner. */
  ownerIndexes(): Promise<string[]>;
}
