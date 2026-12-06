import {
  closeSync, constants, existsSync, fchmodSync, fstatSync, fsyncSync,
  mkdirSync, openSync, renameSync, unlinkSync, writeSync,
} from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { AccessError } from './auth.js';
import type { GoClient } from './go-client.js';

const scopes: Record<string, string> = {
  list_workspace_activity:'activity:read',list_scene_feature_activity:'activity:read',
  request_image_upload:'scene:write',finalize_image_upload:'scene:write',
  insert_workspace_library_item:'library:insert',
  list_catalog_library_items:'library:read',install_catalog_library_item:'library:manage',list_workspace_libraries:'library:read',
  rename_workspace:'workspace:settings:manage',update_workspace_policy:'workspace:settings:manage',
  list_scene_overrides:'scene:permissions:manage',set_scene_override:'scene:permissions:manage',
  list_invites:'workspace:invites:manage',create_email_invite:'workspace:invites:manage',revoke_invite:'workspace:invites:manage',list_workspace_members:'workspace:read',set_member_role:'workspace:members:manage',remove_member:'workspace:members:manage',list_share_links:'scene:share',create_share_link:'scene:share',revoke_share_link:'scene:share',
  list_workspaces: 'workspace:read', get_workspace: 'workspace:read', get_workspace_policy: 'workspace:read', list_collections: 'collection:read', get_collection: 'collection:read', list_folders: 'workspace:read', list_scenes: 'scene:read', search_scenes: 'scene:read', search_scene_content: 'scene:read', get_scene: 'scene:read',
  create_collection:'collection:manage',update_collection:'collection:manage',delete_collection:'collection:manage',add_scene_to_collection:'collection:manage',remove_scene_from_collection:'collection:manage',reorder_collection_scenes:'collection:manage',
  create_folder: 'folder:manage', rename_folder: 'folder:manage', move_folder: 'folder:manage', set_folder_star: 'folder:manage', list_trashed_folders: 'folder:manage', trash_folder: 'folder:manage', restore_folder: 'folder:manage', duplicate_scene: 'scene:duplicate',
  list_comment_threads:'comment:read',get_comment_thread:'comment:read',
  create_comment_thread:'comment:write',reply_comment_thread:'comment:write',edit_comment_message:'comment:write',delete_comment_message:'comment:write',set_comment_thread_resolved:'comment:write',
  move_scene: 'scene:move',
  rename_scene: 'scene:manage', set_scene_star: 'scene:manage',
  list_trashed_scenes: 'scene:trash', trash_scene: 'scene:trash', restore_scene: 'scene:trash',
 create_scene: 'scene:create', generate_diagram: 'scene:write', create_chart:'scene:write', create_table:'scene:write', reorder_presentation:'scene:write', reorder_elements:'scene:write', move_element:'scene:write', set_canvas_settings:'scene:write', add_elements: 'scene:write', patch_elements: 'scene:write',
  delete_elements: 'scene:write', get_scene_activity: 'scene:read', export_scene: 'scene:export', screenshot_frame: 'scene:export', check_layout: 'scene:export',
  list_scene_versions: 'version:read',
  diff_scene_version: 'version:read',
  get_scene_version: 'version:read',
  create_scene_version: 'version:manage',
  update_scene_version: 'version:manage',
  restore_scene_version: 'version:restore',
  get_scene_version_asset: 'version:read',
  list_diagram_types: '', get_diagram_template: '', validate_diagram: '', compile_mermaid: '',
  read_diagram_format: '', read_presentation_format: '', read_freeform_format: '',
};
const failureClasses = new Set([
  'RENDER_LIMIT','RENDER_TIMEOUT','RENDER_BUSY','RENDER_FAILED','INVALID_ASSET','MISSING_ASSET','EXPORT_CAPACITY','ARTIFACT_NOT_FOUND','FRAME_NOT_FOUND','INVALID_FORMAT','INVALID_PROJECTION','UNSUPPORTED_NATIVE_DIAGRAM',
  'INVALID_INPUT', 'PROJECTION_TOO_LARGE', 'UNAUTHENTICATED', 'ACCESS_DENIED', 'NOT_FOUND', 'FEATURE_DISABLED', 'REVISION_CONFLICT', 'COLLECTION_NAME_CONFLICT',
  'UNKNOWN_TOOL', 'AGENT_API_ERROR', 'INVALID_API_RESPONSE', 'UPSTREAM_UNAVAILABLE',
  'CONFLICT', 'GENERATED_CONTENT_MODIFIED', 'CHART_LIMIT', 'CHART_LAYOUT_LIMIT', 'INVALID_CHART', 'TABLE_LIMIT_EXCEEDED', 'TABLE_DOES_NOT_FIT', 'INVALID_TABLE', 'REQUEST_ID_REUSED', 'STALE_AUTHORITY', 'RATE_LIMITED', 'UNSUPPORTED_NATIVE_DIAGRAM', 'AUDIT_COMPLETION_UNCERTAIN', 'INVALID_UPDATE', 'COLLAB_DISABLED', 'PROMOTION_REQUIRED', 'SNAPSHOT_HISTORY_LIMIT', 'SEARCH_OVERLOADED',
  'SESSION_NOT_FOUND', 'SESSION_PRINCIPAL_MISMATCH', 'INITIALIZE_REQUIRED', 'SESSION_LIMIT', 'INVALID_SESSION',
  'INVALID_VERSION', 'VERSION_TOO_LARGE', 'VERSION_CAPACITY', 'VERSION_ARTIFACT_NOT_FOUND',
  'INVALID_VERSION_ASSET', 'VERSION_ASSET_TOO_LARGE', 'VERSION_ASSET_CAPACITY', 'VERSION_ASSET_ARTIFACT_NOT_FOUND',
]);
function uuid(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
    ? value : null;
}
export type AdapterAuditEvent = {
  correlationId: string; principalId: string | null; keyId: string | null;
  workspaceId: string | null; sceneId: string | null; tool: string; scope: string;
  frameId?: string;
  versionId?: string;
  fileId?: string;
  outcome: string; latencyMs: number; failureClass: string;
  provenance: 'adapter_observed'; identitySource: 'prior_verified' | 'unknown'; timestamp: string;
};

// One process owns each configured path. Rotation retains at most 3 MiB by
// default (active + two archives). Collect these files before retention expires.
export class AuditJournal {
  private readonly maxBytes: number;
  private readonly archives: number;

  constructor(readonly path: string, options: { maxBytes?: number; archives?: number } = {}) {
    if (!isAbsolute(path)) throw new Error('Audit path must be absolute');
    this.maxBytes = options.maxBytes ?? 1024 * 1024;
    this.archives = options.archives ?? 2;
    if (!Number.isInteger(this.maxBytes) || this.maxBytes < 1024 || this.maxBytes > 16 * 1024 * 1024 ||
        !Number.isInteger(this.archives) || this.archives < 1 || this.archives > 10) {
      throw new Error('Invalid audit retention bounds');
    }
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const fd = this.open();
    try { fsyncSync(fd); } finally { closeSync(fd); }
    this.syncDirectory();
  }

  private open(): number {
    const fd = openSync(this.path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
    if (!fstatSync(fd).isFile()) { closeSync(fd); throw new Error('Audit path must be a regular file'); }
    fchmodSync(fd, 0o600);
    return fd;
  }

  private syncDirectory(): void {
    const fd = openSync(dirname(this.path), constants.O_RDONLY);
    try { fsyncSync(fd); } finally { closeSync(fd); }
  }

  private rotate(): void {
    const oldest = `${this.path}.${this.archives}`;
    if (existsSync(oldest)) unlinkSync(oldest);
    for (let i = this.archives - 1; i >= 1; i--) {
      if (existsSync(`${this.path}.${i}`)) renameSync(`${this.path}.${i}`, `${this.path}.${i + 1}`);
    }
    renameSync(this.path, `${this.path}.1`);
    this.syncDirectory();
  }

  record(event: AdapterAuditEvent): void {
    const bytes = Buffer.from(JSON.stringify(event) + '\n');
    if (bytes.byteLength > this.maxBytes) throw new Error('Audit event exceeds record bound');
    let fd = this.open();
    try {
      if (fstatSync(fd).size + bytes.byteLength > this.maxBytes) {
        closeSync(fd);
        fd = -1;
        this.rotate();
        fd = this.open();
        this.syncDirectory();
      }
      let written = 0;
      while (written < bytes.byteLength) written += writeSync(fd, bytes, written);
      fsyncSync(fd);
    } finally {
      if (fd !== -1) closeSync(fd);
    }
  }
}

function classified(error: unknown): { code: string; status: number; outcome: string } {
  const code = error instanceof ZodError ? 'INVALID_INPUT'
    : error instanceof AccessError && failureClasses.has(error.code) ? error.code : 'UPSTREAM_UNAVAILABLE';
  const outcome = ['UNAUTHENTICATED', 'ACCESS_DENIED', 'NOT_FOUND'].includes(code) ? 'denied'
    : ['INVALID_INPUT', 'UNKNOWN_TOOL', 'FRAME_NOT_FOUND', 'PROJECTION_TOO_LARGE', 'REQUEST_ID_REUSED', 'REVISION_CONFLICT', 'INVALID_VERSION', 'VERSION_TOO_LARGE', 'VERSION_CAPACITY', 'VERSION_ARTIFACT_NOT_FOUND', 'INVALID_VERSION_ASSET', 'VERSION_ASSET_TOO_LARGE', 'VERSION_ASSET_CAPACITY', 'VERSION_ASSET_ARTIFACT_NOT_FOUND'].includes(code) ? 'invalid' : 'failure';
  return { code, status: error instanceof AccessError ? error.status : 503, outcome };
}

// Shared D1/D3 boundary. Correlation and observations confer no authority.
// A failure to persist the start event prevents the callback from running.
export async function runAuditedTool<T extends Record<string, unknown>>(
  client: GoClient, journal: AuditJournal, name: string, args: Record<string, unknown>,
  operation: (client: GoClient) => Promise<T>,
): Promise<T> {
  const correlationId = randomUUID();
  const started = performance.now();
  const key = uuid(client.identity?.keyId);
  const keyId = key && client.identity?.principalId === `agent:${key}` ? key : null;
  const tool = Object.hasOwn(scopes, name) ? name : 'unknown_tool';
  const event: AdapterAuditEvent = {
    correlationId, principalId: keyId ? `agent:${keyId}` : null, keyId,
    workspaceId: uuid(args.workspaceId ?? (args.sceneRef as Record<string,unknown>|undefined)?.workspaceId), sceneId: uuid(args.sceneId ?? (args.sceneRef as Record<string,unknown>|undefined)?.sceneId), tool,
    ...(tool==='screenshot_frame'&&typeof args.frameId==='string'&&args.frameId.length<=128?{frameId:args.frameId}:{}),
    ...(tool==='get_scene_version_asset'&&uuid(args.versionId)?{versionId:uuid(args.versionId)!}:{}),
    ...(tool==='get_scene_version_asset'&&typeof args.fileId==='string'&&args.fileId.length>0&&args.fileId.length<=128&&!/[\u0000-\u001f\u007f]/.test(args.fileId)?{fileId:args.fileId}:{}),
    scope: scopes[tool] || '', outcome: 'started', latencyMs: 0, failureClass: '',
    provenance: 'adapter_observed', identitySource: keyId ? 'prior_verified' : 'unknown',
    timestamp: new Date().toISOString(),
  };
  try { journal.record(event); } catch { throw new AccessError(503, 'AUDIT_UNAVAILABLE', correlationId); }

  let result: T | undefined;
  let failure: ReturnType<typeof classified> | undefined;
  try { result = await operation(client.forCall(correlationId)); } catch (error) { failure = classified(error); }
  event.latencyMs = Math.min(Math.max(Math.round(performance.now() - started), 0), 86400000);
  event.timestamp = new Date().toISOString();
  event.outcome = failure?.outcome || 'success';
  event.failureClass = failure?.code || '';
  if (tool === 'create_scene' && result) {
    // Read only a UUID from the known result envelope; never retain its title/content.
    const content = result.content as { text?: string }[] | undefined;
    if (content?.[0]?.text) {
      try { event.sceneId = uuid(JSON.parse(content[0].text).id); } catch { /* no scene ID to record */ }
    }
  }
  try { journal.record(event); } catch {
    // A start record and possibly committed Go operation exist. Never retry a
    // non-idempotent create just because its completion observation is missing.
    throw new AccessError(503, 'AUDIT_COMPLETION_UNCERTAIN', correlationId);
  }
  if (failure) throw new AccessError(failure.status, failure.code, correlationId);
  return { ...result!, _meta: { ...(result!._meta as object || {}), agentCallId: correlationId } };
}
