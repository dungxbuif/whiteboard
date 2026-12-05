import { z } from 'zod';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { validateSceneContent, type SceneContent } from '@collab/contracts';
import type { GoClient } from './go-client.js';
import { AccessError } from './auth.js';
import { sceneRefSchema } from './scene-tools.js';
import { agentScenePath } from './mutation-client.js';
import { checkLayout, LayoutCheckError } from './layout-check-worker.js';

const schema = z.object({
  sceneRef: sceneRefSchema,
  frameId: z.string().min(1).max(255).optional(),
  maxIssues: z.number().int().min(1).max(100).default(50),
}).strict();

export const layoutTools: Tool[] = [{
  name: 'check_layout',
  description: 'Diagnose overlaps in the current authorized scene or native frame without changing it. Requires scene:export. Results are revision-bound and may miss text overflow.',
  inputSchema: z.toJSONSchema(schema) as Tool['inputSchema'],
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
}];

export async function callLayoutTool(name: string, args: Record<string, unknown>, api: GoClient): Promise<Record<string, unknown> | undefined> {
  if (name !== 'check_layout') return;
  const input = schema.parse(args);
  const raw = await api.layoutProjection(agentScenePath(input.sceneRef) + '/layout-projection');
  if (raw.workspaceId !== input.sceneRef.workspaceId || raw.sceneId !== input.sceneRef.sceneId ||
      typeof raw.sequence !== 'string' || !/^\d+$/.test(raw.sequence)) {
    throw new AccessError(502, 'INVALID_API_RESPONSE');
  }
  const content = raw.content as SceneContent;
  try { validateSceneContent(content); } catch { throw new AccessError(502, 'INVALID_API_RESPONSE'); }
  const live = content.elements.filter(element => !element.isDeleted);
  if (input.frameId && !live.some(element => element.type === 'frame' && element.id === input.frameId)) {
    throw new AccessError(404, 'NOT_FOUND');
  }
  let result;
  try {
    result = await checkLayout(content, { frameId: input.frameId, maxIssues: input.maxIssues });
  } catch (error) {
    if (error instanceof LayoutCheckError) {
      const status = error.code === 'LAYOUT_FRAME_NOT_FOUND' ? 404 : error.code === 'LAYOUT_LIMIT' ? 413 : error.code === 'LAYOUT_FAILED' ? 503 : 400;
      throw new AccessError(status, error.code);
    }
    throw error;
  }
  const byId = new Map(live.map(element => [element.id, element]));
  const inFrame = (id: string): boolean => {
    if (!input.frameId) return byId.has(id);
    if (id === input.frameId) return true;
    let parent = byId.get(id)?.frameId;
    const visited = new Set<string>();
    while (parent && !visited.has(parent)) {
      if (parent === input.frameId) return true;
      visited.add(parent);
      parent = byId.get(parent)?.frameId;
    }
    return false;
  };
  for (const issue of result.issues) {
    if (issue.elementIds.some(id => !inFrame(id))) throw new AccessError(502, 'INVALID_API_RESPONSE');
  }
  return { revision: raw.sequence, ...result };
}
