import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { test, expect } from './fixtures';
import { draw, elements, openScene } from './browser';
import { root } from './harness';

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw Object.assign(new Error(JSON.stringify(result.content)), {
    callId: String(result._meta?.agentCallId ?? ''),
  });
  return {
    ...JSON.parse((result.content as { text: string }[])[0].text),
    callId: String(result._meta?.agentCallId ?? ''),
  };
}

test('two stdio agent processes and two browsers converge across conflict, human edit and revocation', async ({ browser, stack }) => {
  const scene = await stack.scene('Separate stdio agents');
  const sceneRef = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const keys = await Promise.all([0, 1].map(() => stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`,
    stack.owner.token, stack.owner.workspaceId, 'POST', { scopes: ['scene:read', 'scene:write'] })));
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const clients = [new Client({ name: 'stdio-agent-a', version: '1' }), new Client({ name: 'stdio-agent-b', version: '1' })];
  const journalPaths = [join(stack.dir, 'stdio-a.jsonl'), join(stack.dir, 'stdio-b.jsonl')];
  const transport = (index: number) => new StdioClientTransport({
    command: 'rtk', args: ['proxy', process.execPath, join(root, 'mcp/dist/stdio.js')],
    env: {
      PATH: stack.env.PATH!, HOME: stack.env.HOME!, WHITEBOARD_API_URL: stack.api,
      WHITEBOARD_PUBLIC_URL: stack.baseURL, WHITEBOARD_AGENT_KEY: keys[index].key,
      MCP_AUDIT_PATH: journalPaths[index],
    },
  });
  let reconnected: Client | undefined;
  try {
    const [owner, editor] = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([openScene(owner, stack, scene), openScene(editor, stack, scene, stack.editor)]);
    await Promise.all(clients.map((client, index) => client.connect(transport(index))));
    for (const client of clients) {
      expect((await client.listTools()).tools.map(tool => tool.name)).toEqual(expect.arrayContaining(['get_scene', 'generate_diagram', 'add_elements', 'patch_elements', 'delete_elements']));
      expect((await call(client, 'get_scene', sceneRef)).sequence).toBe('0');
    }

    const seed = await call(clients[0], 'generate_diagram', {
      sceneRef, preset: 'flowchart', instanceId: 'stdio-agent-seed', requestId: 'stdio-agent-seed', expectedSequence: '0',
      data: { nodes: [{ id: 'node', label: 'Shared stdio shape' }], edges: [] },
    });
    const reads = await Promise.all(clients.map(client => call(client, 'get_scene', sceneRef)));
    expect(reads.map(read => read.sequence)).toEqual([seed.receipt.sequence, seed.receipt.sequence]);
    const target = reads[0].content.elements.find((item: any) => item.type === 'rectangle' && !item.isDeleted);
    expect(target).toBeTruthy();
    const fields = [{ strokeColor: '#ff0000' }, { backgroundColor: '#0000ff' }];
    const patch = (index: number, sequence: string, requestId: string) => ({
      sceneRef, requestId, expectedSequence: sequence, patches: [{ id: target.id, fields: fields[index] }],
    });
    const attempts = await Promise.allSettled(clients.map((client, index) =>
      call(client, 'patch_elements', patch(index, reads[index].sequence, `stdio-${index}-first`))));
    const winner = attempts.findIndex(result => result.status === 'fulfilled');
    const loser = attempts.findIndex(result => result.status === 'rejected');
    expect([winner, loser].sort()).toEqual([0, 1]);
    const conflict = (attempts[loser] as PromiseRejectedResult).reason as Error & { callId?: string };
    expect(String(conflict)).toContain('CONFLICT');
    expect((await stack.pool.query('SELECT key_id::text,tool,outcome,failure_class FROM agent_operation_audit WHERE correlation_id=$1 AND scene_id=$2',
      [conflict.callId, scene.id])).rows).toEqual([{ key_id: keys[loser].id, tool: 'patch_elements', outcome: 'invalid', failure_class: 'CONFLICT' }]);
    expect((await stack.pool.query('SELECT count(*) FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2',
      [scene.id, `stdio-${loser}-first`])).rows[0].count).toBe('0');

    const fresh = await call(clients[loser], 'get_scene', sceneRef);
    const retry = await call(clients[loser], 'patch_elements', patch(loser, fresh.sequence, `stdio-${loser}-retry`));
    const finalReads = await Promise.all(clients.map(client => call(client, 'get_scene', sceneRef)));
    for (const read of finalReads) {
      expect(read.sequence).toBe(retry.receipt.sequence);
      expect(read.content.elements.find((item: any) => item.id === target.id)).toMatchObject({
        strokeColor: '#ff0000', backgroundColor: '#0000ff',
      });
    }
    for (const page of [owner, editor]) await expect.poll(async () => {
      const shape = (await elements(page)).find((item: any) => item.id === target.id && !item.isDeleted);
      return shape && { strokeColor: shape.strokeColor, backgroundColor: shape.backgroundColor };
    }).toEqual({ strokeColor: '#ff0000', backgroundColor: '#0000ff' });

    await draw(owner, 600);
    await expect(owner.getByRole('status')).toHaveText('Saved');
    const humanIds = (await elements(owner)).filter((item: any) => !seed.createdIds.includes(item.id) && !item.isDeleted).map((item: any) => item.id);
    expect(humanIds).toHaveLength(1);
    await expect.poll(async () => (await call(clients[1], 'get_scene', sceneRef)).content.elements.some((item: any) => item.id === humanIds[0])).toBe(true);
    await editor.reload();
    await expect(editor.getByRole('status')).toHaveText('Saved', { timeout: 30000 });
    await expect.poll(async () => (await elements(editor)).some((item: any) => item.id === humanIds[0])).toBe(true);

    const frame = (id: string, x: number) => ({
      id, type: 'frame', name: id, x, y: 0, width: 400, height: 300, angle: 0,
      strokeColor: '#111111', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1,
      strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null,
      roundness: null, seed: 1, version: 1, versionNonce: 1, index: null,
      isDeleted: false, boundElements: null, updated: 1, link: null, locked: false,
    });
    const frameSequence = (await call(clients[0], 'get_scene', sceneRef)).sequence;
    const firstFrameArgs = { sceneRef, requestId: 'stdio-a-frame', expectedSequence: frameSequence, elements: [frame('stdio-a-slide', 900)] };
    const firstFrame = await call(clients[0], 'add_elements', firstFrameArgs);
    expect((await call(clients[0], 'add_elements', firstFrameArgs)).receipt).toEqual(firstFrame.receipt);
    await expect(call(clients[1], 'add_elements', {
      sceneRef, requestId: 'stdio-b-stale-frame', expectedSequence: frameSequence, elements: [frame('stale-slide', 1400)],
    })).rejects.toThrow('CONFLICT');
    const nextFrameSequence = (await call(clients[1], 'get_scene', sceneRef)).sequence;
    const secondFrame = await call(clients[1], 'add_elements', {
      sceneRef, requestId: 'stdio-b-frame', expectedSequence: nextFrameSequence, elements: [frame('stdio-b-slide', 1400)],
    });
    expect(secondFrame.receipt.sequence).not.toBe(firstFrame.receipt.sequence);
    for (const client of clients) expect((await call(client, 'get_scene', sceneRef)).content.presentationOrder).toEqual(['stdio-a-slide', 'stdio-b-slide']);
    for (const page of [owner, editor]) await expect.poll(async () =>
      (await elements(page)).filter((item: any) => ['stdio-a-slide', 'stdio-b-slide'].includes(item.id)).length,
    ).toBe(2);
    for (const [index, result] of [[0, firstFrame], [1, secondFrame]] as const) {
      expect((await stack.pool.query('SELECT key_id::text,tool,outcome FROM agent_operation_audit WHERE correlation_id=$1 AND scene_id=$2',
        [result.callId, scene.id])).rows).toEqual([{ key_id: keys[index].id, tool: 'add_elements', outcome: 'success' }]);
    }

    await stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys/${keys[0].id}`,
      stack.owner.token, stack.owner.workspaceId, 'DELETE');
    await expect(call(clients[0], 'get_scene', sceneRef)).rejects.toThrow();
    await expect(call(clients[0], 'add_elements', {
      sceneRef, requestId: 'stdio-a-revoked-frame', expectedSequence: secondFrame.receipt.sequence, elements: [frame('revoked-slide', 1800)],
    })).rejects.toThrow();
    expect((await call(clients[1], 'get_scene', sceneRef)).content.elements.some((item: any) => item.id === humanIds[0])).toBe(true);
    await clients[1].close();
    reconnected = new Client({ name: 'stdio-agent-b-reconnect', version: '1' });
    await reconnected.connect(transport(1));
    expect((await call(reconnected, 'get_scene', sceneRef)).content.elements.some((item: any) => item.id === humanIds[0])).toBe(true);
    expect((await call(reconnected, 'get_scene', sceneRef)).content.presentationOrder).toEqual(['stdio-a-slide', 'stdio-b-slide']);

    for (const [index, result, requestId] of [
      [winner, (attempts[winner] as PromiseFulfilledResult<any>).value, `stdio-${winner}-first`],
      [loser, retry, `stdio-${loser}-retry`],
    ] as const) {
      expect((await stack.pool.query('SELECT key_id::text,tool,outcome FROM agent_operation_audit WHERE correlation_id=$1 AND scene_id=$2',
        [result.callId, scene.id])).rows).toEqual([{ key_id: keys[index].id, tool: 'patch_elements', outcome: 'success' }]);
      expect((await stack.pool.query('SELECT principal_id FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2',
        [scene.id, requestId])).rows).toEqual([{ principal_id: `agent:${keys[index].id}` }]);
    }
    for (const journalPath of journalPaths) {
      const journal = readFileSync(journalPath, 'utf8');
      expect(journal).toContain('adapter_observed');
      expect(journal).not.toContain(keys[0].key);
      expect(journal).not.toContain(keys[1].key);
      expect(journal).not.toContain('Shared stdio shape');
    }
  } finally {
    await Promise.allSettled([...clients.map(client => client.close()), reconnected?.close(), ...contexts.map(context => context.close())]);
  }
});
