/**
 * Starts the stub Onyx node and the Next.js production server together, for
 * the stub-mode Playwright run. The stub is a child process, so it is always
 * shut down with the server.
 */
import { spawn } from 'node:child_process';

const PORT = Number(process.env.PORT ?? 3210);
const STUB_PORT = Number(process.env.STUB_PORT ?? 4444);

const children = [];

function run(command, args, env) {
  const child = spawn(command, args, { stdio: 'inherit', env: { ...process.env, ...env } });
  children.push(child);
  return child;
}

function shutdown(code) {
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

run('node', ['scripts/stub-node.mjs'], { STUB_PORT: String(STUB_PORT) });

run('npx', ['next', 'start', '--port', String(PORT)], {
  GNO_RPC_URL: `http://127.0.0.1:${STUB_PORT}`,
});
