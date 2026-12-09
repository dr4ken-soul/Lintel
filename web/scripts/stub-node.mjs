/**
 * Local stub of the Onyx JSON-RPC node.
 *
 * It reproduces the response shapes the app reads (status, abci_query with a
 * base64 payload) so the live rendering path can be exercised without a
 * network. It is a test fixture: it never touches the chain.
 *
 *   node scripts/stub-node.mjs            # listens on 4444
 *   LINTEL_STUB_RPC=1 GNO_RPC_URL=http://127.0.0.1:4444 npm run test:e2e
 */
import http from 'node:http';

const PORT = Number(process.env.STUB_PORT ?? 4444);

const STATUTE = {
  clauses: [
    { id: 'single-outflow-cap', kind: 'MaxSingleOutflow', param: '1000000ugnot', enabled: true },
    { id: 'recipient-allowlist', kind: 'RecipientAllowlist', param: 'gno.land/r/deployer/treasury', enabled: true },
    { id: 'window-rate-cap', kind: 'WindowCap', param: '3 crossings / 60s', enabled: false },
  ],
};

const RECEIPTS = {
  receipts: [
    {
      id: '1',
      action: 'AgentPayout',
      amount: '100000ugnot',
      recipient: 'gno.land/r/deployer/treasury',
      verdict: 'ALLOWED',
      clause: 'single-outflow-cap',
      reason: '',
      height: 1714300,
    },
    {
      id: '2',
      action: 'AgentPayout',
      amount: '9000000ugnot',
      recipient: 'g1unlisted',
      verdict: 'HALTED',
      clause: 'recipient-allowlist',
      reason: 'recipient is not on the allowlist',
      height: 1714301,
    },
  ],
};

const STATS = { checks: 2, allowed: 1, halted: 1, breakerTripped: false, windowSeconds: 60 };

function payloadFor(value) {
  const data = Buffer.from(JSON.stringify(value), 'utf8').toString('base64');
  return { jsonrpc: '2.0', id: '', result: { response: { ResponseBase: { Data: data, Error: null, Log: '' } } } };
}

http
  .createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      let json = {};
      try {
        json = JSON.parse(body || '{}');
      } catch {
        json = {};
      }

      if (json.method === 'status') {
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: { node_info: { network: 'onyx-1' }, sync_info: { latest_block_height: '1714395' } },
          }),
        );
        return;
      }

      if (json.method === 'abci_query') {
        const data = Buffer.from(json.params?.data ?? '', 'base64').toString('utf8');
        let value = STATUTE;
        if (data.includes('GetReceiptsJSON')) value = RECEIPTS;
        else if (data.includes('GetStatsJSON')) value = STATS;
        res.end(JSON.stringify(payloadFor(value)));
        return;
      }

      res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'method not found' } }));
    });
  })
  .listen(PORT, () => {
    console.log(`stub Onyx node listening on http://127.0.0.1:${PORT}`);
  });
