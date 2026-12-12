import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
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

  it('reads the compact string balance returned by the Onyx bank query', async () => {
    const payload = Buffer.from('"50000000ugnot"', 'utf8').toString('base64');
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => { body += chunk.toString(); });
      request.on('end', () => {
        const requestJson = JSON.parse(body || '{}');
        const method = requestJson.method || '';
        const result = method === 'status'
          ? { node_info: { network: 'onyx-1' }, sync_info: { latest_block_height: '1' } }
          : { response: { ResponseBase: { Error: null, Data: payload } } };
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const url = `http://127.0.0.1:${address.port}`;
    try {
      const child = spawn(
        process.execPath,
        [
          resolve(root, 'scripts/lib/onyx-rpc.mjs'),
          '--balance',
          '--address',
          'g1u2g5rx0ufz3r9v4zsu98ughggsqrs4h0vm7jk9',
          '--rpc-url',
          url,
          '--rpc-urls',
          url,
        ],
        { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
      child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
      const code = await new Promise((resolveCode) => child.on('close', resolveCode));
      assert.equal(code, 0, stderr);
      assert.equal(stdout.trim(), '50000000');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
