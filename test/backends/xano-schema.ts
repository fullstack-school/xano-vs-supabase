// The schema check for Xano: compile the project's bundle with `xanosdk export` and read the indexes on
// the table that holds the expenses (the one with an amount_cents column).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type Table = {
  name: string;
  schema: { name: string }[];
  index: { type: string; fields: { name: string }[] }[];
};

export async function xanoOwnerIndexes(dir: string): Promise<string[]> {
  const out = join(mkdtempSync(join(tmpdir(), 'xano-export-')), 'workspace.json');
  execFileSync('npx', ['xanosdk', 'export', './xano/index.ts', '--out', out], {
    cwd: dir,
    stdio: 'ignore',
  });
  const bundle = JSON.parse(readFileSync(out, 'utf8'));
  const tables: Table[] = bundle.payload.dbo;
  const expenses = tables.find((t) => t.schema.some((f) => f.name === 'amount_cents'));
  if (!expenses) throw new Error('no table with an amount_cents column');
  return expenses.index
    .filter((i) => i.type !== 'primary' && ['user_id', 'user'].includes(i.fields[0]?.name))
    .map((i) => `${expenses.name}(${i.fields.map((f) => f.name).join(', ')})`);
}
