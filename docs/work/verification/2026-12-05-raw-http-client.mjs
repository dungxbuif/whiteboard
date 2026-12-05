import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createMcpHTTP } from '/app/mcp/dist/server.js';
import { AuditJournal } from '/app/mcp/dist/audit.js';

const ids = new Map([
  ['test-key-a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
  ['test-key-b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'],
]);
const api = createServer((req, res) => {
  const key = (req.headers.authorization || '').replace(/^Bearer /, '');
  const id = ids.get(key);
  res.setHeader('content-type', 'application/json');
  if (!id) { res.writeHead(401).end('{}'); return; }
  if (req.url === '/api/v1/agent/auth') {
    res.end(JSON.stringify({ principalId: `agent:${id}`, keyId: id }));
    return;
  }
  res.writeHead(404).end('{}');
});
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const close = server => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); });
await listen(api);
const apiPort = api.address().port;
const mcp = createMcpHTTP({
  apiURL: `http://127.0.0.1:${apiPort}`,
  publicURL: `http://127.0.0.1:${apiPort}`,
  allowedOrigins: [],
  audit: new AuditJournal('/tmp/audit.jsonl'),
});
await listen(mcp);
const endpoint = `http://127.0.0.1:${mcp.address().port}/mcp`;
async function rpc(key, body, session) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(session ? { 'mcp-session-id': session, 'mcp-protocol-version': '2025-11-25' } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(3000),
  });
  return { status: response.status, session: response.headers.get('mcp-session-id'), body: await response.text() };
}
try {
  const sessions = [];
  for (const [index, key] of [...ids.keys()].entries()) {
    const init = await rpc(key, {
      jsonrpc: '2.0', id: index * 10 + 1, method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: `raw-${index}`, version: '1' } },
    });
    assert.equal(init.status, 200);
    assert.ok(init.session);
    assert.equal(JSON.parse(init.body).result.serverInfo.name, 'whiteboard');
    const ready = await rpc(key, { jsonrpc: '2.0', method: 'notifications/initialized' }, init.session);
    assert.equal(ready.status, 202);
    const tools = await rpc(key, { jsonrpc: '2.0', id: index * 10 + 2, method: 'tools/list' }, init.session);
    assert.equal(tools.status, 200);
    const names = JSON.parse(tools.body).result.tools.map(tool => tool.name);
    assert.equal(names.length, 14);
    assert.ok(names.includes('add_elements'));
    const resources = await rpc(key, { jsonrpc: '2.0', id: index * 10 + 3, method: 'resources/list' }, init.session);
    assert.equal(resources.status, 200);
    assert.ok(JSON.parse(resources.body).result.resources.some(resource => resource.uri === 'whiteboard://elements/frame'));
    sessions.push(init.session);
  }
  assert.notEqual(sessions[0], sessions[1]);
  const wrongKey = await rpc('test-key-b', { jsonrpc: '2.0', id: 99, method: 'tools/list' }, sessions[0]);
  assert.equal(wrongKey.status, 403);
  console.log('raw sessions=2 tools=14 frame-schema=present cross-key-session=403');
} finally {
  await close(mcp);
  await close(api);
}
