import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { test as base, expect, type Page } from '@playwright/test';
import * as Y from 'yjs';
import { RealStack } from './harness';
import { elements, openScene, pending } from './browser';

const MODEL = 'embedded-acceptance-stub';
const cases = [
  {
    preset: 'matrix-2x2',
    data: { xAxis: 'Effort →', yAxis: 'Impact ↑', cells: [
      { id: 'a', label: 'Quick wins' }, { id: 'b', label: 'Major projects' },
      { id: 'c', label: 'Fill ins' }, { id: 'd', label: 'Avoid' },
    ] },
    labels: ['Quick wins', 'Major projects', 'Fill ins', 'Avoid'],
  },
  {
    preset: 'threshold',
    data: { title: 'Capacity check', max: 100, limit: 80, bars: [
      { id: 'a', label: 'Normal load', value: 50 }, { id: 'b', label: 'Peak load', value: 90 },
    ] },
    labels: ['Capacity check', 'Normal load', 'Peak load'],
  },
  {
    preset: 'funnel',
    data: { stages: [
      { id: 'a', label: 'Visitors', value: 100 }, { id: 'b', label: 'Trials', value: 40 },
      { id: 'c', label: 'Subscribers', value: 10 },
    ] },
    labels: ['Visitors', 'Trials', 'Subscribers'],
  },
  {
    preset: 'causal-loop',
    data: { variables: [
      { id: 'a', label: 'Demand' }, { id: 'b', label: 'Production' }, { id: 'c', label: 'Inventory' },
    ], links: [
      { id: 'ab', from: 'a', to: 'b', polarity: '+' },
      { id: 'bc', from: 'b', to: 'c', polarity: '+' },
      { id: 'ca', from: 'c', to: 'a', polarity: '-' },
    ] },
    labels: ['Demand', 'Production', 'Inventory'],
  },
];

type ProviderRequest = { path?: string; method?: string; authorization?: string; body: any };
type EmbeddedFixture = {
  stack: RealStack;
  requests: ProviderRequest[];
  prompts: Map<string, (typeof cases)[number]>;
  key: string;
};

const test = base.extend<{}, { embedded: EmbeddedFixture }>({
  embedded: [async ({}, use) => {
    const stack = new RealStack();
    const key = randomUUID();
    const requests: ProviderRequest[] = [];
    const prompts = new Map<string, (typeof cases)[number]>();
    const provider = createServer(async (request, response) => {
      try {
        let raw = '';
        for await (const chunk of request) raw += chunk;
        const body = JSON.parse(raw);
        requests.push({ path: request.url, method: request.method, authorization: request.headers.authorization, body });
        const text = body.messages?.[0]?.content?.[0]?.text;
        const chosen = [...prompts].find(([prompt]) => typeof text === 'string' && text.endsWith('User request: ' + prompt))?.[1];
        if (request.method !== 'POST' || request.url !== '/v1/chat/completions' ||
            request.headers.authorization !== 'Bearer ' + key || body.model !== MODEL || !chosen) {
          response.writeHead(400).end('Unexpected provider request');
          return;
        }
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ preset: chosen.preset, data: chosen.data }) } }],
        }));
      } catch {
        response.writeHead(400).end('Invalid provider request');
      }
    });
    try {
      await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve));
      const port = (provider.address() as { port: number }).port;
      Object.assign(stack.env, { AI_API_KEY: key, AI_BASE_URL: `http://127.0.0.1:${port}/v1`, AI_MODEL_FAST: MODEL });
      await stack.start();
      await use({ stack, requests, prompts, key });
    } catch (error) {
      console.error(stack.safeLogs());
      throw error;
    } finally {
      try { await stack.close(); }
      finally { await new Promise<void>((resolve, reject) => provider.close(error => error ? reject(error) : resolve())); }
    }
  }, { scope: 'worker', timeout: 180_000 }],
});

// Exclude volatile Excalidraw version/selection fields while retaining native
// geometry and references that could break during restore or collaboration.
function inspect(items: any[]) {
  return items.filter(item => !item.isDeleted).map(item => ({
    id: item.id, type: item.type, x: item.x, y: item.y, width: item.width, height: item.height,
    originalText: item.originalText ?? null, containerId: item.containerId ?? null,
    start: item.startBinding?.elementId ?? null, end: item.endBinding?.elementId ?? null,
    points: item.points ?? null,
    bound: (item.boundElements ?? []).map((value: any) => ({ id: value.id, type: value.type })).sort((a: any, b: any) => a.id.localeCompare(b.id)),
  })).sort((a, b) => a.id.localeCompare(b.id));
}

function assertNative(items: any[], labels: string[]) {
  const native = inspect(items);
  expect(native.length).toBeGreaterThan(2);
  expect(new Set(native.map(item => item.id)).size).toBe(native.length);
  const ids = new Set(native.map(item => item.id));
  for (const item of native) {
    expect(['rectangle', 'diamond', 'ellipse', 'text', 'line', 'arrow']).toContain(item.type);
    for (const value of [item.x, item.y, item.width, item.height]) expect(Number.isFinite(value)).toBe(true);
    for (const ref of [item.containerId, item.start, item.end, ...item.bound.map((bound: any) => bound.id)]) {
      if (ref) expect(ids.has(ref)).toBe(true);
    }
  }
  const text = native.filter(item => item.type === 'text').map(item => item.originalText ?? '').join('\n');
  for (const label of labels) expect(text).toContain(label);
  expect(native.some(item => item.type !== 'text')).toBe(true);
  return native;
}

async function copyNative(page: Page) {
  await page.bringToFront();
  await page.keyboard.press('Escape');
  await page.locator('canvas.interactive').click({ position: { x: 1100, y: 800 } });
  await page.keyboard.press('ControlOrMeta+a');
  await page.evaluate(() => navigator.clipboard.writeText('awaiting native copy'));
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('excalidraw/clipboard');
  const copied = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  expect(copied.type).toBe('excalidraw/clipboard');
  return copied.elements as any[];
}

async function durableElements(stack: RealStack, sceneId: string) {
  const { rows: [snapshot] } = await stack.pool.query(
    'SELECT snapshot,snapshot_sequence::text FROM collab_documents WHERE scene_id=$1', [sceneId]);
  const document = new Y.Doc({ gc: false });
  try {
    Y.applyUpdate(document, snapshot.snapshot);
    const updates = await stack.pool.query(
      'SELECT update_bytes FROM collab_updates WHERE scene_id=$1 AND sequence>$2 ORDER BY sequence', [sceneId, snapshot.snapshot_sequence]);
    for (const update of updates.rows) Y.applyUpdate(document, update.update_bytes);
    return [...document.getMap<Y.Map<unknown>>('elements').values()].map(value => value.toJSON());
  } finally { document.destroy(); }
}

for (const figure of cases) {
  test(`embedded ${figure.preset}: Plan → Apply → native canvas → second editor → reload`, async ({ browser, embedded }, info) => {
    const { stack, requests, prompts, key } = embedded;
    const scene = await stack.scene('Embedded acceptance ' + figure.preset);
    const prompt = `Draw ${figure.preset} using exactly this data: ${JSON.stringify(figure.data)}. Acceptance ${randomUUID()}`;
    prompts.set(prompt, figure);
    const beforeRequests = requests.length;
    const contexts = await Promise.all([browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1440, height: 1000 } }),
      browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1440, height: 1000 } })]);
    try {
      const [owner, editor] = await Promise.all(contexts.map(context => context.newPage()));
      await openScene(owner, stack, scene);
      await openScene(editor, stack, scene, stack.editor);
      const sequence = async () => (await stack.pool.query('SELECT sequence::text FROM collab_documents WHERE scene_id=$1', [scene.id])).rows[0].sequence;
      const beforeSequence = await sequence();
      await owner.getByRole('button', { name: 'Open AI assistant', exact: true }).click();
      await owner.getByRole('textbox', { name: 'AI prompt', exact: true }).fill(prompt);
      const planResponse = owner.waitForResponse(response => response.url().endsWith('/api/v1/ai/plan-figure') && response.request().method() === 'POST');
      await owner.getByRole('button', { name: 'Plan figure', exact: true }).click();
      const response = await planResponse;
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({ kind: 'figure-plan', model: MODEL, content: { preset: figure.preset, data: figure.data } });
      await expect(owner.getByTestId('figure-preview')).toContainText('Native ' + figure.preset);
      expect(requests).toHaveLength(beforeRequests + 1);
      const providerRequest = requests.at(-1)!;
      expect(providerRequest).toMatchObject({ path: '/v1/chat/completions', method: 'POST', authorization: 'Bearer ' + key, body: { model: MODEL } });
      expect(providerRequest.body.messages[0].content[0].text).toContain(prompt);
      expect(await elements(owner)).toEqual([]);
      expect(await elements(editor)).toEqual([]);
      expect(await sequence()).toBe(beforeSequence);
      await owner.screenshot({ path: info.outputPath('plan-preview.png') });

      await owner.getByRole('button', { name: 'Apply to board', exact: true }).click();
      await expect(owner.getByTestId('figure-preview')).toHaveCount(0);
      await expect.poll(async () => (await elements(owner)).length).toBeGreaterThan(2);
      await expect(owner.getByRole('status')).toHaveText('Saved', { timeout: 30_000 });
      await expect.poll(async () => (await pending(owner)).length).toBe(0);
      const expected = assertNative(await elements(owner), figure.labels);
      await expect.poll(async () => inspect(await elements(editor))).toEqual(expected);
      expect(BigInt(await sequence())).toBeGreaterThan(BigInt(beforeSequence));
      expect(inspect(await durableElements(stack, scene.id))).toEqual(expected);
      await owner.getByRole('button', { name: 'Close AI assistant', exact: true }).click();
      for (const [name, page] of [['owner', owner], ['editor', editor]] as const) {
        expect(inspect(await copyNative(page))).toEqual(expected);
        await page.keyboard.press('Escape');
        await page.screenshot({ path: info.outputPath(name + '-native.png') });
        await page.reload();
        await expect(page.getByRole('status')).toHaveText('Saved', { timeout: 30_000 });
        await expect.poll(async () => inspect(await elements(page))).toEqual(expected);
        expect(inspect(await copyNative(page))).toEqual(expected);
      }

      const clean = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1440, height: 1000 } });
      contexts.push(clean);
      const freshEditor = await clean.newPage();
      await openScene(freshEditor, stack, scene, stack.editor);
      await expect.poll(async () => inspect(await elements(freshEditor))).toEqual(expected);
      expect(inspect(await copyNative(freshEditor))).toEqual(expected);
      await freshEditor.keyboard.press('Escape');
      await freshEditor.screenshot({ path: info.outputPath('fresh-editor-native.png') });
      await info.attach('native-elements.json', { body: JSON.stringify(expected, null, 2), contentType: 'application/json' });
      expect(requests).toHaveLength(beforeRequests + 1);
    } finally {
      prompts.delete(prompt);
      await Promise.allSettled(contexts.map(context => context.close()));
    }
  });
}
