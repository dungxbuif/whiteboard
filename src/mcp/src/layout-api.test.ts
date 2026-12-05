import { expect, it, vi } from 'vitest';
import type { GoClient } from './go-client.js';
import { callLayoutTool } from './layout-api.js';
import { checkLayout } from './layout-check-worker.js';

vi.mock('./layout-check-worker.js', () => ({ checkLayout: vi.fn() }));
const ref = { workspaceId: '11111111-1111-4111-8111-111111111111', sceneId: '22222222-2222-4222-8222-222222222222' };
const projection = { ...ref, sequence: '17', content: { elements: [], appState: {}, files: {} } };
function api(value: unknown = projection): GoClient {
  return { layoutProjection: vi.fn(async () => value) } as unknown as GoClient;
}

it('binds layout diagnostics to the authorized revision and rejects unknown IDs', async () => {
  vi.mocked(checkLayout).mockResolvedValueOnce({ issues: [], total: 0, truncated: false });
  await expect(callLayoutTool('check_layout', { sceneRef: ref }, api())).resolves.toEqual({ revision: '17', issues: [], total: 0, truncated: false });
  vi.mocked(checkLayout).mockResolvedValueOnce({ issues: [{ type: 'shape_overlap', severity: 'warning', message: 'Overlap', elementIds: ['hidden'] }], total: 1, truncated: false });
  await expect(callLayoutTool('check_layout', { sceneRef: ref }, api())).rejects.toMatchObject({ code: 'INVALID_API_RESPONSE' });
});

it('rejects invalid frame, bounds and cross-scene projection', async () => {
  await expect(callLayoutTool('check_layout', { sceneRef: ref, frameId: 'missing' }, api())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(callLayoutTool('check_layout', { sceneRef: ref, maxIssues: 101 }, api())).rejects.toThrow();
  await expect(callLayoutTool('check_layout', { sceneRef: ref }, api({ ...projection, sceneId: '33333333-3333-4333-8333-333333333333' }))).rejects.toMatchObject({ code: 'INVALID_API_RESPONSE' });
});
