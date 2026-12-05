import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { AuditJournal } from '../src/audit.js';
import { createMcpHTTP } from '../src/server.js';

const LOOPBACK = '127.0.0.1';
const START_TIMEOUT = 30_000;
const STOP_TIMEOUT = 15_000;
const TEST_TIMEOUT = 60_000;
const POLL_INTERVAL = 20;
const LABELS = ['full', 'write', 'read'] as const;
type Fixture = {
  api: string;
  schema: string;
  ref: { workspaceId: string; sceneId: string };
  keys: Record<string, string>;
  keyIds: Record<string, string>;
};
type Collection = { id: string; revision: string; sceneCount: number; scenes: { id: string }[] };

async function until(check: () => boolean, timeout: number) {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for Go collection fixture');
    await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL));
  }
}

it('preserves three agents collection additions through conflicts and denies cached replay after winner revocation', async () => {
  const databaseURL = process.env.ACCESS_TEST_DATABASE_URL;
  if (!databaseURL) throw new Error('ACCESS_TEST_DATABASE_URL must point to disposable loopback PostgreSQL');
  const database = new URL(databaseURL);
  if (![LOOPBACK, 'localhost'].includes(database.hostname) || !database.pathname.endsWith('_test')) {
    throw new Error('Refusing non-local/non-test PostgreSQL');
  }
  const dir = mkdtempSync(join(tmpdir(), 'wb-catalog-collections-'));
  const ready = join(dir, 'ready.json');
  const child = spawn('go', ['test', './internal/repository/postgres', '-run', '^TestAgentLiveFixture$', '-count=1', '-timeout=100s'], {
    cwd: fileURLToPath(new URL('../../backend/', import.meta.url)),
    env: {
      ...process.env, PATH: `${process.env.PATH ?? ''}:/opt/homebrew/bin:/usr/local/go/bin`,
      ACCESS_TEST_DATABASE_URL: databaseURL, D3_FIXTURE_READY: ready,
      D3_COLLAB_URL: `http://${LOOPBACK}:1`,
    },
  });
  let logs = '';
  let spawnError: Error | undefined;
  child.stdout.on('data', chunk => { logs += chunk; });
  child.stderr.on('data', chunk => { logs += chunk; });
  child.on('error', error => { spawnError = error; });
  let pool: Pool | undefined;
  let mcp: ReturnType<typeof createMcpHTTP> | undefined;
  const clients: Client[] = [];
  try {
    await until(() => {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null) throw new Error(`Go fixture exited: ${logs}`);
      return existsSync(ready);
    }, START_TIMEOUT);
    const f = JSON.parse(readFileSync(ready, 'utf8')) as Fixture;
    expect(f.schema).toMatch(/^access_[a-f0-9]+$/);
    pool = new Pool({ connectionString: databaseURL, options: `-c search_path=${f.schema},public`, max: 3 });
    const db = pool;
    expect(new Set(LABELS.map(label => f.keys[label])).size).toBe(3);
    expect(new Set(LABELS.map(label => f.keyIds[label])).size).toBe(3);
    for (const label of LABELS) {
      await db.query('UPDATE agent_keys SET scopes=$1 WHERE id=$2', [
        JSON.stringify(['collection:read', 'collection:manage', 'scene:read']), f.keyIds[label],
      ]);
    }
    await db.query('UPDATE workspace_feature_policies SET collections_enabled=true WHERE workspace_id=$1', [f.ref.workspaceId]);
    const sceneIds = [f.ref.sceneId, randomUUID(), randomUUID()];
    for (const sceneId of sceneIds.slice(1)) {
      await db.query('INSERT INTO scenes(id,workspace_id,title) VALUES ($1,$2,$3)', [sceneId, f.ref.workspaceId, `Contribution ${sceneId}`]);
    }
    mcp = createMcpHTTP({ apiURL: f.api, allowedOrigins: [], audit: new AuditJournal(join(dir, 'audit.jsonl')) });
    await new Promise<void>(resolve => mcp!.listen(0, LOOPBACK, resolve));
    const endpoint = new URL(`http://${LOOPBACK}:${(mcp.address() as { port: number }).port}/mcp`);
    for (const label of LABELS) {
      const client = new Client({ name: `catalog-${label}`, version: '1' });
      clients.push(client);
      await client.connect(new StreamableHTTPClientTransport(endpoint, {
        requestInit: { headers: { Authorization: `Bearer ${f.keys[label]}` } },
      }));
      expect((await client.listTools()).tools.map(tool => tool.name)).toEqual(expect.arrayContaining([
        'create_collection', 'get_collection', 'add_scene_to_collection', 'remove_scene_from_collection', 'reorder_collection_scenes',
      ]));
    }
    const call = async (index: number, name: string, args: Record<string, unknown>): Promise<Collection> => {
      const result = await clients[index].callTool({ name, arguments: args });
      const text = (result.content as { text: string }[])[0].text;
      expect(result.isError === true, text).toBe(false);
      return JSON.parse(text) as Collection;
    };
    const created = await call(0, 'create_collection', {
      workspaceId: f.ref.workspaceId, requestId: randomUUID(), name: 'Three independent contributions',
    });
    const ref = { workspaceId: f.ref.workspaceId, collectionId: created.id };
    for (const current of await Promise.all(clients.map((_, i) => call(i, 'get_collection', ref)))) {
      expect(current).toMatchObject({ id: created.id, revision: '1', sceneCount: 0, scenes: [] });
    }
    const additions = sceneIds.map(sceneId => ({ ...ref, sceneId, requestId: randomUUID(), expectedRevision: '1' }));
    const attempts = await Promise.all(clients.map((client, index) => client.callTool({ name: 'add_scene_to_collection', arguments: additions[index] })));
    const winners = attempts.flatMap((result, index) => result.isError ? [] : [index]);
    const losers = attempts.flatMap((result, index) => result.isError ? [index] : []);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(2);
    for (const index of losers) {
      expect((attempts[index].content as { text: string }[])[0].text).toBe('REVISION_CONFLICT');
    }
    const winner = winners[0];
    const winningResponse = JSON.parse((attempts[winner].content as { text: string }[])[0].text);
    expect(winningResponse).toMatchObject({ revision: '2', sceneCount: 1 });
    const successfulAdds = [{ index: winner, requestId: additions[winner].requestId }];
    for (const [offset, index] of losers.entries()) {
      const current = await call(index, 'get_collection', ref);
      expect(current.revision).toBe(String(2 + offset));
      const retry = { ...additions[index], requestId: randomUUID(), expectedRevision: current.revision };
      expect(await call(index, 'add_scene_to_collection', retry)).toMatchObject({ revision: String(3 + offset), sceneCount: 2 + offset });
      successfulAdds.push({ index, requestId: retry.requestId });
    }
    for (const current of await Promise.all(clients.map((_, i) => call(i, 'get_collection', ref)))) {
      expect(current).toMatchObject({ revision: '4', sceneCount: 3 });
      expect(current.scenes.map(scene => scene.id).sort()).toEqual([...sceneIds].sort());
    }
    const snapshot = async () => ({
      collection: (await db.query('SELECT to_jsonb(c) AS value FROM collections c WHERE id=$1', [created.id])).rows,
      members: (await db.query('SELECT * FROM collection_scenes WHERE collection_id=$1 ORDER BY position', [created.id])).rows,
      receipts: (await db.query('SELECT * FROM feature_mutation_receipts WHERE workspace_id=$1 ORDER BY request_id', [ref.workspaceId])).rows,
      events: (await db.query("SELECT * FROM workspace_events WHERE workspace_id=$1 AND source='agent_collection' ORDER BY source_key", [ref.workspaceId])).rows,
    });
    const beforeRevocation = await snapshot();
    expect(beforeRevocation.members.map(row => row.scene_id).sort()).toEqual([...sceneIds].sort());
    expect(beforeRevocation.receipts).toHaveLength(4);
    expect(beforeRevocation.events).toHaveLength(4);
    for (const { index, requestId } of successfulAdds) {
      expect(beforeRevocation.events).toContainEqual(expect.objectContaining({
        actor_kind: 'agent', actor_id: `agent:${f.keyIds[LABELS[index]]}`,
        kind: 'collection.scene_added', source_key: `${f.keyIds[LABELS[index]]}:${requestId}`,
      }));
      expect(beforeRevocation.receipts).toContainEqual(expect.objectContaining({
        request_id: requestId, principal_kind: 'agent', principal_id: `agent:${f.keyIds[LABELS[index]]}`,
      }));
    }
    expect(await call(winner, 'add_scene_to_collection', additions[winner])).toEqual(winningResponse);
    expect(await snapshot()).toEqual(beforeRevocation);
    await db.query('UPDATE agent_keys SET revoked_at=clock_timestamp() WHERE id=$1', [f.keyIds[LABELS[winner]]]);
    // HTTP re-authentication must fence even a valid, previously successful receipt.
    await expect(clients[winner].callTool({ name: 'add_scene_to_collection', arguments: additions[winner] })).rejects.toThrow('UNAUTHENTICATED');
    await expect(clients[winner].callTool({ name: 'remove_scene_from_collection', arguments: {
      ...ref, sceneId: sceneIds[winner], requestId: randomUUID(), expectedRevision: '4',
    } })).rejects.toThrow('UNAUTHENTICATED');
    expect(await snapshot()).toEqual(beforeRevocation);
    const reversed = [...beforeRevocation.members].reverse().map(row => row.scene_id as string);
    expect(await call(losers[0], 'reorder_collection_scenes', {
      ...ref, requestId: randomUUID(), expectedRevision: '4', sceneIds: reversed,
    })).toMatchObject({ revision: '5', sceneCount: 3 });
    for (const index of losers) {
      const current = await call(index, 'get_collection', ref);
      expect(current).toMatchObject({ revision: '5', sceneCount: 3 });
      expect(current.scenes.map(scene => scene.id)).toEqual(reversed);
    }
    const final = await snapshot();
    expect(final.members.map(row => row.scene_id)).toEqual(reversed);
    expect(final.receipts).toHaveLength(5);
    expect(final.events).toHaveLength(5);
  } finally {
    try {
      await Promise.allSettled(clients.map(client => client.close()));
      if (mcp) await new Promise<void>(resolve => { mcp!.closeAllConnections(); mcp!.close(() => resolve()); });
      await pool?.end();
    } finally {
      writeFileSync(join(dir, 'stop'), 'stop');
      try {
        await until(() => child.exitCode !== null || child.signalCode !== null || Boolean(spawnError), STOP_TIMEOUT);
      } finally {
        if (child.exitCode === null && child.signalCode === null && !spawnError) child.kill('SIGKILL');
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }
  expect(child.exitCode, logs).toBe(0);
}, TEST_TIMEOUT);
