// npm test: start each backend locally and run the shared suite against it.
// The Xano Engine asks you to accept its license before it first starts
// (https://docs.xano.com/legal/studio-and-engine-license). In a terminal it asks; elsewhere it needs
// XANO_ENGINE_ACCEPT_LICENSE=yes, which means you agree to its terms. Without either, the Xano half is
// skipped and says so: this script never accepts it for you.
import { spawnSync } from 'node:child_process';

function npm(script: string) {
  const r = spawnSync('npm', ['run', '--silent', script], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const halves = process.argv.slice(2);
const want = (name: string) => halves.length === 0 || halves.includes(name);

if (want('xano')) {
  if (process.env.XANO_ENGINE_ACCEPT_LICENSE === 'yes' || process.stdin.isTTY) {
    npm('xano:start');
    npm('xano:test');
  } else {
    console.log(
      'Skipping Xano: the Xano Engine needs its license accepted first. Run this in a terminal to be asked, or set XANO_ENGINE_ACCEPT_LICENSE=yes to accept it.',
    );
  }
}
if (want('supabase')) {
  npm('supabase:start');
  npm('supabase:test');
}
