// The Xano adapter: the REST endpoints in spec/XANO.md, on the Xano Engine that `npm run xano:start`
// started for xano-app/. The host comes from XANO_URL, or from `xanosdk local list`.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { Backend, Result, Session } from './types.ts';
import { xanoOwnerIndexes } from './xano-schema.ts';

export const xanoDir = process.env.XANO_APP_DIR ?? 'xano-app';

function host() {
  if (process.env.XANO_URL) return process.env.XANO_URL;
  const out = execFileSync('npx', ['xanosdk', 'local', 'list', '--json'], {
    cwd: xanoDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const engines: { url: string; project: string }[] = JSON.parse(out).engines;
  const mine = engines.find((e) => resolve(e.project) === resolve(xanoDir));
  if (!mine) throw new Error(`No Xano Engine for ${xanoDir}: run \`npm run xano:start\` first.`);
  return mine.url;
}

const base = `${host()}/api:expenses`;

async function call<T>(
  verb: string,
  path: string,
  token: string | null,
  body?: unknown,
): Promise<Result<T>> {
  const res = await fetch(`${base}/${path}`, {
    method: verb,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data: res.ok ? (data as T) : null };
}

async function session(path: string, email: string, password: string): Promise<Result<Session>> {
  const r = await call<{ authToken: string }>('POST', path, null, { email, password });
  if (!r.ok || !r.data?.authToken) return { ...r, ok: false, data: null };
  const me = await call<{ id: number }>('GET', 'auth/me', r.data.authToken);
  if (!me.ok || !me.data) return { ...me, ok: false, data: null };
  return {
    ok: true,
    status: r.status,
    data: { token: r.data.authToken, userId: me.data.id, email },
  };
}

const query = (o: Record<string, unknown>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined) q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
};

export const xano: Backend = {
  name: 'xano',
  signUp: (email, password) => session('auth/signup', email, password),
  signIn: (email, password) => session('auth/login', email, password),
  create: (token, input) => call('POST', 'expenses', token, input),
  async createMany(token, inputs) {
    for (const input of inputs) {
      const r = await call('POST', 'expenses', token, input);
      if (!r.ok) throw new Error(`create failed: ${r.status}`);
    }
  },
  list: (token, opts = {}) => call('GET', `expenses${query(opts)}`, token),
  get: (token, id) => call('GET', `expenses/${id}`, token),
  update: (token, id, patch) => call('PATCH', `expenses/${id}`, token, patch),
  remove: (token, id) => call('DELETE', `expenses/${id}`, token),
  summary: (token, month) => call('GET', `summary${query({ month })}`, token),
  ownerIndexes: () => xanoOwnerIndexes(xanoDir),
};
