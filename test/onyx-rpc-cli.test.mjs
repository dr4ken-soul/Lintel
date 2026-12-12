import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('onyx-rpc CLI', () => {
  it('accepts the documented --address and --rpc-url arguments', async () => {
    const child = spawn(
      process.execPath,
      [
        resolve(root, 'scripts/lib/onyx-rpc.mjs'),
        '--balance',
        '--address',
        'g1u2g5rx0ufz3r9v4zsu98ughggsqrs4h0vm7jk9',
        '--rpc-url',
        'http://127.0.0.1:1',
        '--rpc-urls',
        'http://127.0.0.1:1',
      ],
      { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    const code = await new Promise((resolveCode) => child.on('close', resolveCode));

    assert.doesNotMatch(stderr, /unknown argument/);
    assert.notEqual(code, 2);
  });
});
