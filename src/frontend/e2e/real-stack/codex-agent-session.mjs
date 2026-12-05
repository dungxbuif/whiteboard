import { mkdtempSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import * as Y from 'yjs';

import { RealStack } from './harness.ts';

// Vite/PostCSS resolves the frontend Tailwind config relative to the process cwd.
process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
const stack = new RealStack();
const dir = mkdtempSync(join(tmpdir(), 'wb-codex-agents-'));
let stopped = false;
process.on('SIGINT', () => { stopped = true; });
process.on('SIGTERM', () => { stopped = true; });

function frame(id, x) {
  return {
    id, type: 'frame', name: id, x, y: 0, width: 400, height: 300, angle: 0,
    strokeColor: '#111111', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1,
    strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null,
    roundness: null, seed: 1, version: 1, versionNonce: 1, index: null,
    isDeleted: false, boundElements: null, updated: 1, link: null, locked: false,
  };
}

async function browserProof(scene, keys) {
  const row = (await stack.pool.query('SELECT snapshot,snapshot_sequence FROM collab_documents WHERE scene_id=$1', [scene.id])).rows[0];
  const document = new Y.Doc({ gc: false });
  Y.applyUpdate(document, row.snapshot);
  for (const item of (await stack.pool.query('SELECT update_bytes FROM collab_updates WHERE scene_id=$1 AND sequence>$2 ORDER BY sequence',
    [scene.id, row.snapshot_sequence])).rows) Y.applyUpdate(document, item.update_bytes);
  const savedOrder = document.getArray('presentationOrder').toArray();
  document.destroy();
  if (savedOrder.length !== 2 || new Set(savedOrder).size !== 2 ||
      !['codex-a-frame', 'codex-b-frame'].every(id => savedOrder.includes(id)))
    throw new Error('Durable slide order mismatch: ' + JSON.stringify(savedOrder));
  const browser = await chromium.launch({ headless: true });
  try {
    const results = [];
    for (const account of [stack.owner, stack.editor]) {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await page.goto(stack.baseURL + '/');
        await page.getByLabel('Email', { exact: true }).fill(account.email);
        await page.getByLabel('Password', { exact: true }).fill(account.password);
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
        await page.waitForFunction(() => !!localStorage.getItem('auth_token'));
        await page.goto(stack.baseURL + '/w/' + stack.owner.workspaceId + '/scenes/' + scene.id);
        await page.locator('canvas').first().waitFor({ state: 'visible' });
        await page.getByRole('button', { name: 'Present', exact: true }).first().click();
        const buttons = page.getByRole('complementary', { name: 'Slide navigator' }).getByRole('button', { name: /^Slide \d:/ });
        await buttons.nth(1).waitFor({ state: 'visible' });
        const names = await buttons.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')));
        const elements = await page.evaluate(async () => {
          const store = await import('/src/store/scene-store.ts');
          return store.default.getState().activeScene.content.elements.map(item => ({ id: item.id, type: item.type, deleted: item.isDeleted }));
        });
        results.push({ role: account === stack.owner ? 'owner' : 'editor', names, elements: elements.filter(item => item.id.startsWith('codex-')) });
      } finally { await context.close(); }
    }
    const expected = savedOrder.map((id, i) => `Slide ${i + 1}: ${id}`);
    if (results.some(result => result.names.length !== 2 || result.names.some((name, i) => name !== expected[i]) || result.elements.length !== 2))
      throw new Error('Browser convergence mismatch: ' + JSON.stringify(results));
    const audit = (await stack.pool.query(
      "SELECT key_id::text,tool,outcome FROM agent_operation_audit WHERE scene_id=$1 AND tool='add_elements'",
      [scene.id],
    )).rows;
    const receipts = (await stack.pool.query(
      "SELECT principal_id,request_id,sequence::text FROM collab_mutation_audit WHERE scene_id=$1 AND principal_type='agent' ORDER BY sequence",
      [scene.id],
    )).rows;
    if (keys.some(key => !audit.some(row => row.key_id === key.id && row.outcome === 'success')) ||
        keys.some(key => !receipts.some(row => row.principal_id === `agent:${key.id}`)))
      throw new Error('Missing key-attributed audit or durable receipt');
    console.log(JSON.stringify({ result: 'pass', browsers: results, acceptedAudits: audit.filter(row => row.outcome === 'success').length, receipts: receipts.length }));
  } finally { await browser.close(); }
}

try {
  await stack.start();
  const scene = await stack.scene('Two independent Codex agents');
  const sceneRef = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const keys = await Promise.all([0, 1].map(() => stack.json(
    `/workspaces/${stack.owner.workspaceId}/agent-keys`, stack.owner.token, stack.owner.workspaceId,
    'POST', { scopes: ['scene:read', 'scene:write'] },
  )));
  for (const [index, key] of keys.entries()) {
    const name = index ? 'b' : 'a';
    writeFileSync(join(dir, `agent-${name}.json`), JSON.stringify({
      api: stack.api, baseURL: stack.baseURL, sceneRef, key: key.key,
      frame: frame(`codex-${name}-frame`, index ? 500 : 0), requestPrefix: `codex-${name}`,
    }), { mode: 0o600 });
  }
  console.log(JSON.stringify({ result: 'ready', dir, sceneRef, api: stack.api, baseURL: stack.baseURL }));
  const deadline = Date.now() + 600_000;
  while (!stopped && !existsSync(join(dir, 'verify')) && Date.now() < deadline) await delay(250);
  if (!stopped && existsSync(join(dir, 'verify'))) await browserProof(scene, keys);
  else console.log(JSON.stringify({ result: stopped ? 'stopped' : 'timeout' }));
} catch (error) {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
} finally {
  await stack.close().catch(error => console.error('stack cleanup:', error));
  rmSync(dir, { recursive: true, force: true });
}
