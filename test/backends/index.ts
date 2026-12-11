import type { Backend } from './types.ts';

export async function backend(): Promise<Backend> {
  const name = process.env.BACKEND;
  if (name === 'xano') return (await import('./xano.ts')).xano;
  if (name === 'supabase') return (await import('./supabase.ts')).supabase;
  throw new Error('Set BACKEND=xano or BACKEND=supabase');
}
