import { createServer, type Server as HTTPServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema, ListResourcesRequestSchema, ReadResourceRequestSchema, isInitializeRequest, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { GoClient } from './go-client.js';
import { AccessError, bearer, checkOrigin } from './auth.js';
import { AuditJournal, runAuditedTool } from './audit.js';
import {sceneTools,callSceneTool,elementResources,readElementResource,elementResourcePrefix} from './scene-tools.js';
import {diagramTools,callDiagramTool,diagramResources,readDiagramResource} from './diagram-tools.js';
import {generatedTools,callGeneratedTool,generatedResources,readGeneratedResource} from './generated-tools.js';
import {ExportService} from './export-tools.js';
import {exportTools,callExportTool,exportAuthority,renderAccessError} from './export-api.js';
import {versionTools,callVersionTool,versionAuthority,handleVersionError} from './version-api.js';
import {VersionArtifactService} from './version-artifacts.js';
import {versionAssetTools,callVersionAssetTool,versionAssetAuthority,handleVersionAssetError} from './version-asset-api.js';
import {VersionAssetArtifactService} from './version-asset-artifacts.js';
import {layoutTools,callLayoutTool} from './layout-api.js';
import {commentTools,callCommentTool} from './comment-tools.js';
import {collectionTools,callCollectionTool} from './collection-tools.js';
import {formatTools,callFormatTool,formatResources,readFormatResource,formatResourcePrefix} from './format-guides.js';
import {shareTools,callShareTool} from './share-tools.js';
import {libraryTools,callLibraryTool} from './library-tools.js';
import {activityTools,callActivityTool} from './activity-tools.js';
import {imageUploadTools,callImageUploadTool} from './image-upload-api.js';
import { auditToolEnvelopes } from './transport-audit.js';

const page = { cursor: z.uuid().optional(), limit: z.number().int().min(1).max(50).default(50) };
const workspace = z.object({ workspaceId: z.uuid(), ...page }).strict();
const scene = z.object({ workspaceId: z.uuid(), sceneId: z.uuid() }).strict();
const schemas = {
  list_workspaces: z.object(page).strict(),
  get_workspace: z.object({workspaceId:z.uuid()}).strict(),
  get_workspace_policy: z.object({workspaceId:z.uuid()}).strict(),
  rename_workspace: z.object({workspaceId:z.uuid(),name:z.string().trim().min(3).refine(value=>[...value].length<=100)}).strict(),
  update_workspace_policy: z.object({workspaceId:z.uuid(),requestId:z.uuid(),expectedRevision:z.string().regex(/^[1-9][0-9]*$/),patch:z.object({memberComments:z.boolean().optional(),memberHistory:z.boolean().optional(),commentsEnabled:z.boolean().optional(),activityEnabled:z.boolean().optional(),versionsEnabled:z.boolean().optional(),librariesEnabled:z.boolean().optional(),collectionsEnabled:z.boolean().optional(),presentationEnabled:z.boolean().optional(),screenShareEnabled:z.boolean().optional(),enterpriseIdentityEnabled:z.boolean().optional(),retentionEnabled:z.boolean().optional()}).strict().refine(value=>Object.keys(value).length>0)}).strict(),
  list_workspace_members: workspace,
  set_member_role: z.object({workspaceId:z.uuid(),userId:z.uuid(),role:z.enum(['editor','viewer'])}).strict(),
  remove_member: z.object({workspaceId:z.uuid(),userId:z.uuid()}).strict(),
  list_invites: workspace,
  create_email_invite: z.object({workspaceId:z.uuid(),email:z.string().trim().email().max(254),role:z.enum(['editor','viewer'])}).strict(),
  revoke_invite: z.object({workspaceId:z.uuid(),inviteId:z.uuid()}).strict(),
  list_scene_overrides: z.object({...scene.shape,...page}).strict(),
  set_scene_override: z.object({...scene.shape,userId:z.uuid(),role:z.enum(['editor','viewer']).nullable()}).strict(),
  list_collections: workspace,
  get_collection: z.object({workspaceId:z.uuid(),collectionId:z.uuid()}).strict(),
  list_folders: workspace,
  create_folder: z.object({workspaceId:z.uuid(),requestId:z.uuid(),name:z.string().trim().min(1).refine(value=>[...value].length<=100),parentId:z.uuid().nullable()}).strict(),
  rename_folder: z.object({workspaceId:z.uuid(),folderId:z.uuid(),name:z.string().trim().min(1).refine(value=>[...value].length<=100)}).strict(),
  move_folder: z.object({workspaceId:z.uuid(),folderId:z.uuid(),parentId:z.uuid().nullable()}).strict(),
  set_folder_star: z.object({workspaceId:z.uuid(),folderId:z.uuid(),isStarred:z.boolean()}).strict(),
  list_trashed_folders: workspace,
  trash_folder: z.object({workspaceId:z.uuid(),folderId:z.uuid()}).strict(),
  restore_folder: z.object({workspaceId:z.uuid(),folderId:z.uuid()}).strict(),
  list_scenes: workspace,
  search_scenes: z.object({workspaceId: z.uuid(), query: z.string().trim().min(1).refine(value=>[...value].length<=100), ...page}).strict(),
  list_trashed_scenes: workspace,
  get_scene: scene,
  list_scene_versions: z.object({...scene.shape,cursor:z.uuid().optional(),limit:z.number().int().min(1).max(50).default(20)}).strict(),
  diff_scene_version: z.object({...scene.shape,versionId:z.uuid(),againstSequence:z.string().regex(/^(0|[1-9][0-9]*)$/),cursor:z.string().regex(/^(0|[1-9][0-9]*)$/).optional(),limit:z.number().int().min(1).max(100).default(20)}).strict(),
  create_scene: z.object({ workspaceId: z.uuid(), title: z.string().trim().min(1).max(255) }).strict(),
  duplicate_scene: z.object({workspaceId:z.uuid(),sceneId:z.uuid(),requestId:z.uuid(),title:z.string().trim().min(1).refine(value=>[...value].length<=200),folderId:z.uuid().nullable()}).strict(),
  move_scene: z.object({ workspaceId: z.uuid(), sceneId: z.uuid(), folderId: z.uuid().nullable() }).strict(),
  rename_scene: z.object({ workspaceId: z.uuid(), sceneId: z.uuid(), title: z.string().trim().min(1).refine(value=>[...value].length<=200) }).strict(),
  set_scene_star: z.object({ workspaceId: z.uuid(), sceneId: z.uuid(), isStarred: z.boolean() }).strict(),
  trash_scene: scene,
  restore_scene: scene,
};
const descriptions = {
  list_workspaces: 'List workspaces allowed by this key. Requires workspace:read.',
  get_workspace: 'Read workspace ID and name. Requires workspace:read, a workspace-wide key and current owner authority.',
  get_workspace_policy: 'Read current feature policy booleans and revision. Requires workspace:read, a workspace-wide key and current owner authority.',
  rename_workspace: 'Set workspace name (3–100 characters). Requires independent workspace:settings:manage, a workspace-wide key and current owner authority.',
  update_workspace_policy: 'Patch workspace feature booleans. Requires workspace:settings:manage and current owner authority; use a UUID request ID and get_workspace_policy revision. Exact retry returns the original result; a stale revision conflicts. This affects all members.',
  list_workspace_members: 'Page up to 50 member IDs, roles and join times. Requires workspace:read, a workspace-wide key and current owner authority; no email or identity details.',
  set_member_role: 'Set an existing editor/viewer member role. Requires workspace:members:manage on a workspace-wide key whose creator remains owner. Owner role is protected.',
  remove_member: 'Remove an existing non-owner member. Requires workspace:members:manage on a workspace-wide key whose creator remains owner; repeat after removal reports missing.',
  list_invites: 'Page up to 50 pending invitation metadata records. Requires workspace:invites:manage and current owner authority. Links and token hashes are never listed.',
  create_email_invite: 'Create an email-bound editor/viewer invitation. Requires workspace:invites:manage and current owner authority. The link appears once; creation is not retry-safe and sends no email.',
  revoke_invite: 'Revoke one pending invitation by ID. Requires workspace:invites:manage and current owner authority; a second revoke reports missing.',
  list_scene_overrides: 'Page explicit scene permission overrides by member ID. Requires scene:permissions:manage, target access and current owner authority.',
  set_scene_override: 'Set a member scene override to editor or viewer; null removes it. Requires scene:permissions:manage, target access and current owner authority.',
  list_collections: 'List workspace-visible collections only. Requires collection:read, a workspace-wide key, enabled collections and current owner authority.',
  get_collection: 'Read a workspace-visible collection and up to 100 scenes. Private collections are unavailable. Requires collection:read and current owner authority.',
  list_folders: 'List folders in a workspace. Requires workspace:read and a workspace-wide key.',
  create_folder: 'Create a root or child folder with a durable request ID. Requires folder:manage, a workspace-wide key and current workspace owner authority.',
  rename_folder: 'Set a folder name. Requires folder:manage, workspace-wide key and current workspace owner authority.',
  move_folder: 'Set a folder parent, or null for workspace root. Requires folder:manage and current workspace owner authority.',
  set_folder_star: 'Set a folder starred state. Requires folder:manage and current workspace owner authority.',
  list_trashed_folders: 'List trashed folder metadata and whether agent restore is supported. Requires folder:manage and current workspace owner authority.',
  trash_folder: 'Trash a folder subtree and its active scenes. Requires folder:manage and current workspace owner authority.',
  restore_folder: 'Restore only rows trashed by the selected folder cascade. Requires folder:manage; legacy trash needs human review.',
  list_scenes: 'List scene metadata in an allowed workspace. Requires scene:read.',
  search_scenes: 'Search scene titles as literal case-insensitive text. Returns paged metadata only; requires scene:read.',
  list_trashed_scenes: 'List soft-deleted scenes visible to a scene:trash key whose owner is still workspace owner.',
  get_scene: 'Read a scene projection up to 500 elements and 256 KiB. Requires scene:read.',
  list_scene_versions: 'Page scene version metadata only, newest first. Requires independent version:read scope, target access and enabled version history. No scene content or asset URLs are returned.',
  diff_scene_version: 'Compare an immutable checkpoint with the current durable scene at againstSequence. Requires both version:read and scene:read. Returns up to 100 IDs per page within 32 KiB; follow nextCursor with the same version and sequence. A changed scene returns REVISION_CONFLICT.',
  create_scene: 'Create an empty editable scene. Requires scene:create and a workspace-wide key.',
  duplicate_scene: 'Copy current durable scene and images with exact request ID retry. Requires scene:duplicate and scene:export, source target access and current workspace owner authority.',
  move_scene: 'Set a scene folder, or null for workspace root. Requires scene:move and current edit access.',
  rename_scene: 'Set a scene title. Requires scene:manage and current edit access; repeating a title converges.',
  set_scene_star: 'Set a scene starred state. Requires scene:manage and current edit access.',
  trash_scene: 'Move a scene to trash. Requires scene:trash, target membership and current workspace owner authority.',
  restore_scene: 'Restore a scene from trash. Requires scene:trash, target membership and current workspace owner authority.',
};
const tools: Tool[] = Object.entries(schemas).map(([name, schema]) => ({
  name,
  description: descriptions[name as keyof typeof descriptions],
  inputSchema: z.toJSONSchema(schema) as Tool['inputSchema'],
  annotations: {
    readOnlyHint: !['rename_workspace','update_workspace_policy','set_scene_override','create_email_invite','revoke_invite','set_member_role','remove_member','create_scene','duplicate_scene','create_folder','rename_folder','move_folder','set_folder_star','trash_folder','restore_folder','move_scene','rename_scene','set_scene_star','trash_scene','restore_scene'].includes(name), destructiveHint: name==='revoke_invite'||name==='remove_member'||name==='trash_scene'||name==='trash_folder',
    idempotentHint: !['create_email_invite','revoke_invite','create_scene'].includes(name), openWorldHint: name==='create_email_invite',
  },
}));

export function createMcpServer(client: GoClient, audit: AuditJournal, exports?:ExportService, publicURL?:string, versions?:VersionArtifactService, versionAssets?:VersionAssetArtifactService): Server {
  const server = new Server({ name: 'whiteboard', version: '0.1.0' }, { capabilities: { tools: {}, resources: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    await client.authenticate();
    return { tools: [...tools,...sceneTools,...diagramTools,...generatedTools,...exportTools,...versionTools,...versionAssetTools,...layoutTools,...commentTools,...collectionTools,...formatTools,...shareTools,...libraryTools,...imageUploadTools,...activityTools] };
  });
  server.setRequestHandler(ListResourcesRequestSchema, async()=>{await client.authenticate();return {resources:[...diagramResources(),...generatedResources,...elementResources(),...formatResources()]};});
  server.setRequestHandler(ReadResourceRequestSchema, async request=>{await client.authenticate();return {contents:[{uri:request.params.uri,mimeType:'application/json',text:JSON.stringify(request.params.uri.startsWith('whiteboard://generated/')?readGeneratedResource(request.params.uri):request.params.uri.startsWith(elementResourcePrefix)?readElementResource(request.params.uri):request.params.uri.startsWith(formatResourcePrefix)?readFormatResource(request.params.uri):readDiagramResource(request.params.uri))}]};});
  server.setRequestHandler(CallToolRequestSchema, async request => {
    const name = request.params.name;
    const args = request.params.arguments || {};
    try {
      return await runAuditedTool(client, audit, name, args, async api => {
        await api.authenticate();
        let result: Record<string, unknown>;
        switch (name) {
          case 'list_workspaces': {
            const a = schemas.list_workspaces.parse(args);
            const query = new URLSearchParams({ limit: String(a.limit), ...(a.cursor ? { cursor: a.cursor } : {}) });
            result = await api.request(`/api/v1/agent/workspaces?${query}`);
            break;
          }
          case 'get_workspace': {
            const a=schemas.get_workspace.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}`);
            break;
          }
          case 'get_workspace_policy': {
            const a=schemas.get_workspace_policy.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/policy`);
            break;
          }
          case 'rename_workspace': {
            const a=schemas.rename_workspace.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/name`,'PUT',{name:a.name});
            break;
          }
          case 'update_workspace_policy': {
            const a=schemas.update_workspace_policy.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/policy`,'PUT',{requestId:a.requestId,expectedRevision:a.expectedRevision,patch:a.patch});
            break;
          }
          case 'list_workspace_members': {
            const a=schemas.list_workspace_members.parse(args);
            const query=new URLSearchParams({limit:String(a.limit),...(a.cursor?{cursor:a.cursor}:{})});
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/members?${query}`);
            break;
          }
          case 'set_member_role': {
            const a=schemas.set_member_role.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/members/${a.userId}/role`,'PUT',{role:a.role});
            break;
          }
          case 'remove_member': {
            const a=schemas.remove_member.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/members/${a.userId}/remove`,'POST');
            break;
          }
          case 'list_invites': {
            const a=schemas.list_invites.parse(args);
            const query=new URLSearchParams({limit:String(a.limit),...(a.cursor?{cursor:a.cursor}:{})});
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/invitations?${query}`);
            break;
          }
          case 'create_email_invite': {
            const a=schemas.create_email_invite.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/invitations`,'POST',{email:a.email,role:a.role});
            break;
          }
          case 'revoke_invite': {
            const a=schemas.revoke_invite.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/invitations/${a.inviteId}/revoke`,'POST');
            break;
          }
          case 'list_scene_overrides': {
            const a=schemas.list_scene_overrides.parse(args);
            const query=new URLSearchParams({limit:String(a.limit),...(a.cursor?{cursor:a.cursor}:{})});
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scenes/${a.sceneId}/overrides?${query}`);
            break;
          }
          case 'set_scene_override': {
            const a=schemas.set_scene_override.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scenes/${a.sceneId}/overrides/${a.userId}`,'PUT',{role:a.role});
            break;
          }
          case 'list_collections': {
            const a=schemas.list_collections.parse(args);
            const query=new URLSearchParams({limit:String(a.limit),...(a.cursor?{cursor:a.cursor}:{})});
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/collections?${query}`);
            break;
          }
          case 'get_collection': {
            const a=schemas.get_collection.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/collections/${a.collectionId}`);
            break;
          }
          case 'list_folders': {
            const a = schemas.list_folders.parse(args);
            const query = new URLSearchParams({ limit: String(a.limit), ...(a.cursor ? { cursor: a.cursor } : {}) });
            result = await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/folders?${query}`);
            break;
          }
          case 'create_folder': {
            const a=schemas.create_folder.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/folders`,'POST',{requestId:a.requestId,name:a.name,parentId:a.parentId});
            break;
          }
          case 'duplicate_scene': {
            const a=schemas.duplicate_scene.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scenes/${a.sceneId}/duplicate`,'POST',{requestId:a.requestId,title:a.title,folderId:a.folderId});
            break;
          }
          case 'rename_folder': {
            const a=schemas.rename_folder.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/folders/${a.folderId}/name`,'PUT',{name:a.name});
            break;
          }
          case 'move_folder': {
            const a=schemas.move_folder.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/folders/${a.folderId}/parent`,'PUT',{parentId:a.parentId});
            break;
          }
          case 'set_folder_star': {
            const a=schemas.set_folder_star.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/folders/${a.folderId}/star`,'PUT',{isStarred:a.isStarred});
            break;
          }
          case 'list_trashed_folders': {
            const a=schemas.list_trashed_folders.parse(args);
            const query=new URLSearchParams({limit:String(a.limit),...(a.cursor?{cursor:a.cursor}:{})});
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/trashed-folders?${query}`);
            break;
          }
          case 'trash_folder': {
            const a=schemas.trash_folder.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/folders/${a.folderId}/trash`,'POST');
            break;
          }
          case 'restore_folder': {
            const a=schemas.restore_folder.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/folders/${a.folderId}/restore`,'POST');
            break;
          }
          case 'list_scenes': {
            const a = schemas.list_scenes.parse(args);
            const query = new URLSearchParams({ limit: String(a.limit), ...(a.cursor ? { cursor: a.cursor } : {}) });
            result = await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scenes?${query}`);
            break;
          }
          case 'search_scenes': {
            const a = schemas.search_scenes.parse(args);
            const query = new URLSearchParams({query:a.query,limit:String(a.limit),...(a.cursor?{cursor:a.cursor}:{})});
            result = await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scene-search?${query}`);
            break;
          }
          case 'list_trashed_scenes': {
            const a=schemas.list_trashed_scenes.parse(args);
            const query=new URLSearchParams({limit:String(a.limit),...(a.cursor?{cursor:a.cursor}:{})});
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/trashed-scenes?${query}`);
            break;
          }
          case 'get_scene': {
            const a = schemas.get_scene.parse(args);
            result = await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scenes/${a.sceneId}`);
            break;
          }
          case 'list_scene_versions': {
            const a=schemas.list_scene_versions.parse(args);
            const query=new URLSearchParams({limit:String(a.limit),...(a.cursor?{cursor:a.cursor}:{})});
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scenes/${a.sceneId}/versions?${query}`);
            break;
          }
          case 'diff_scene_version': {
            const a=schemas.diff_scene_version.parse(args);
            const query=new URLSearchParams({againstSequence:a.againstSequence,limit:String(a.limit),...(a.cursor?{cursor:a.cursor}:{})});
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scenes/${a.sceneId}/versions/${a.versionId}/diff?${query}`);
            break;
          }
          case 'create_scene': {
            const a = schemas.create_scene.parse(args);
            result = await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scenes`, 'POST', { title: a.title });
            break;
          }
          case 'move_scene': {
            const a = schemas.move_scene.parse(args);
            result = await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scenes/${a.sceneId}/folder`, 'PUT', { folderId: a.folderId });
            break;
          }
          case 'rename_scene': {
            const a = schemas.rename_scene.parse(args);
            result = await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scenes/${a.sceneId}/title`, 'PUT', {title:a.title});
            break;
          }
          case 'set_scene_star': {
            const a = schemas.set_scene_star.parse(args);
            result = await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scenes/${a.sceneId}/star`, 'PUT', {isStarred:a.isStarred});
            break;
          }
          case 'trash_scene': {
            const a=schemas.trash_scene.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scenes/${a.sceneId}/trash`,'PUT');
            break;
          }
          case 'restore_scene': {
            const a=schemas.restore_scene.parse(args);
            result=await api.request(`/api/v1/agent/workspaces/${a.workspaceId}/scenes/${a.sceneId}/restore`,'PUT');
            break;
          }
          default: {
            const extra=await callSceneTool(name,args,api)??await callDiagramTool(name,args,api)??await callGeneratedTool(name,args,api)??await callExportTool(name,args,api,exports,publicURL)??await callVersionTool(name,args,api,versions,publicURL)??await callVersionAssetTool(name,args,api,versionAssets,publicURL)??await callLayoutTool(name,args,api)??await callCommentTool(name,args,api)??await callCollectionTool(name,args,api)??await callShareTool(name,args,api)??await callLibraryTool(name,args,api)??await callImageUploadTool(name,args,api)??await callActivityTool(name,args,api)??callFormatTool(name,args);
            if(!extra)throw new AccessError(400,'UNKNOWN_TOOL');
            result=extra;
          }
        }
        if (name === 'get_scene') {
          const projection = result.content as { elements?: unknown[] } | undefined;
          if (projection?.elements && projection.elements.length > 500) {
            throw new AccessError(413, 'PROJECTION_TOO_LARGE');
          }
        }
        // A second structured copy would double the projection response size.
        const response = { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
        if (Buffer.byteLength(JSON.stringify(response)) > 256 * 1024 - 128) {
          throw new AccessError(413, 'PROJECTION_TOO_LARGE');
        }
        return response;
      });
    } catch (error) {
      const code = error instanceof AccessError ? error.code : 'UPSTREAM_UNAVAILABLE';
      const message = code === 'AUDIT_COMPLETION_UNCERTAIN'
        ? `${code}: retain the exact mutation request ID and arguments; inspect authoritative state before retrying creation.`
        : code === 'UNSUPPORTED_NATIVE_DIAGRAM' ? 'UNSUPPORTED_NATIVE_DIAGRAM: use get_diagram_template for flowchart, sequence, erd or class and generate_diagram with its typed native data.' : code === 'CONFLICT' ? 'CONFLICT: read the current scene and deliberately submit a new requestId with its sequence; do not blindly retry stale patches.' : code;
      return {
        isError: true,
        content: [{ type: 'text', text: message }],
        ...(error instanceof AccessError && error.correlationId ? { _meta: { agentCallId: error.correlationId } } : {}),
      };
    }
  });
  return server;
}

type Session = {
  principal: string; client: GoClient; server: Server;
  transport: StreamableHTTPServerTransport; expires: number;
};
async function body(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 1024 * 1024) throw new AccessError(413, 'BODY_TOO_LARGE');
    parts.push(Buffer.from(chunk));
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); }
  catch { throw new AccessError(400, 'INVALID_JSON'); }
}
function fail(res: ServerResponse, status: number, code: string, correlationId?: string): void {
  if (res.headersSent) { res.end(); return; }
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ error: code, ...(correlationId ? { agentCallId: correlationId } : {}) }));
}
function toolCall(parsed: unknown): { name: string; args: Record<string, unknown> } | undefined {
  if (!parsed || typeof parsed !== 'object') return;
  const message = parsed as { method?: string; params?: { name?: unknown; arguments?: unknown } };
  if (message.method !== 'tools/call' || typeof message.params?.name !== 'string') return;
  const args = message.params.arguments;
  return { name: message.params.name, args: args && typeof args === 'object' && !Array.isArray(args) ? args as Record<string, unknown> : {} };
}

export function createMcpHTTP(options: { apiURL: string; allowedOrigins: string[]; audit: AuditJournal; publicURL?:string }): HTTPServer {
  const sessions = new Map<string, Session>();
  const exports = new ExportService();
  const versions = new VersionArtifactService();
  const versionAssets = new VersionAssetArtifactService();
  const publicURL=()=>options.publicURL??`http://127.0.0.1:${(http.address() as {port:number}).port}`;
  const http = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    let parsed: unknown;
    let api: GoClient | undefined;
    let routed = false;
    try {
      const artifact=/^\/mcp\/artifacts\/([0-9a-f-]{36})$/.exec(req.url??'');
      const versionArtifact=/^\/mcp\/version-artifacts\/([0-9a-f-]{36})$/.exec(req.url??'');
      const versionAssetArtifact=/^\/mcp\/version-asset-artifacts\/([0-9a-f-]{36})$/.exec(req.url??'');
      if(req.url==='/mcp/version-asset-exports'||versionAssetArtifact){
        checkOrigin(req,options.allowedOrigins);
        // Keep authentication failures inside the adapter audit boundary too.
        api=new GoClient(options.apiURL,'');
        let key:string;
        try{key=bearer(req);}catch(error){await runAuditedTool(api,options.audit,'get_scene_version_asset',{},async()=>{throw error;});throw error;}
        api=new GoClient(options.apiURL,key,undefined,publicURL());
        try{await api.authenticate();}catch(error){await runAuditedTool(api,options.audit,'get_scene_version_asset',{},async()=>{throw error;});throw error;}
        if(req.url==='/mcp/version-asset-exports'&&req.method==='POST'){
          const value=await body(req);
          if(!value||typeof value!=='object'||Array.isArray(value))throw new AccessError(400,'INVALID_INPUT');
          const input=value as Record<string,unknown>;
          const result=await runAuditedTool(api,options.audit,'get_scene_version_asset',input,async client=>(await callVersionAssetTool('get_scene_version_asset',input,client,versionAssets,publicURL()))!);
          res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(result));return;
        }
        if(versionAssetArtifact&&req.method==='GET'){
          const ref=versionAssets.reference(versionAssetArtifact[1],api.identity!.principalId);
          const auditArgs=ref?{sceneRef:{workspaceId:ref.workspaceId,sceneId:ref.sceneId},versionId:ref.versionId,fileId:ref.fileId}:{};
          const result=await runAuditedTool(api,options.audit,'get_scene_version_asset',auditArgs,async client=>{
            try{return await versionAssets.download(versionAssetAuthority(client),versionAssetArtifact[1]);}catch(error){handleVersionAssetError(error);}
          });
          res.writeHead(200,{'Content-Type':result.mimeType,'Content-Length':result.bytes.length,'X-Asset-SHA256':result.sha256,'X-Version-Hash':result.versionHash,'Content-Disposition':'attachment; filename="scene-version-image"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}).end(result.bytes);return;
        }
        fail(res,405,'METHOD_NOT_ALLOWED');return;
      }
      if (req.url !== '/mcp' && req.url!=='/mcp/exports' && req.url!=='/mcp/version-exports' && !artifact && !versionArtifact) { fail(res, 404, 'NOT_FOUND'); return; }
      checkOrigin(req, options.allowedOrigins);
      const key = bearer(req);
      if(req.url==='/mcp/exports'||req.url==='/mcp/version-exports'||artifact||versionArtifact){
        api=new GoClient(options.apiURL,key,undefined,publicURL());await api.authenticate();
        if(req.url==='/mcp/version-exports'&&req.method==='POST'){
          const input=await body(req) as Record<string,unknown>;
          const result=await runAuditedTool(api,options.audit,'get_scene_version',input,async client=>(await callVersionTool('get_scene_version',input,client,versions,publicURL()))!);
          res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(result));return;
        }
        if(req.url==='/mcp/exports'&&req.method==='POST'){
          const input=await body(req) as Record<string,unknown>;
          const tool=Object.hasOwn(input,'frameId')?'screenshot_frame':'export_scene';
          const result=await runAuditedTool(api,options.audit,tool,input,async client=> (await callExportTool(tool,input,client,exports,publicURL()))!);
          res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(result));return;
        }
        if(artifact&&req.method==='GET'){
          const result=await runAuditedTool(api,options.audit,'export_scene',{},async client=>{
            try{return await exports.download(exportAuthority(client),artifact[1]);}catch(e){renderAccessError(e);}
          });
          res.writeHead(200,{'Content-Type':result.mimeType,'Content-Length':result.bytes.length,'Content-Disposition':`attachment; filename="scene.${result.mimeType==='image/png'?'png':result.mimeType==='image/svg+xml'?'svg':'excalidraw'}"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}).end(result.bytes);return;
        }
        if(versionArtifact&&req.method==='GET'){
          const ref=versions.reference(versionArtifact[1]);
          const auditArgs=ref?{sceneRef:{workspaceId:ref.workspaceId,sceneId:ref.sceneId},versionId:ref.versionId}:{};
          const result=await runAuditedTool(api,options.audit,'get_scene_version',auditArgs,async client=>{
            try{return {bytes:await versions.download(versionAuthority(client),versionArtifact[1])};}catch(error){handleVersionError(error);}
          });
          const bytes=result.bytes as Buffer;
          res.writeHead(200,{'Content-Type':'application/json','Content-Length':bytes.length,'Content-Disposition':'attachment; filename="scene-version.excalidraw"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}).end(bytes);return;
        }
        fail(res,405,'METHOD_NOT_ALLOWED');return;
      }
      if (req.method === 'POST') parsed = await body(req);
      const id = req.headers['mcp-session-id'];
      if (Array.isArray(id)) throw new AccessError(400, 'INVALID_SESSION');
      const existing = id ? sessions.get(id) : undefined;
      // Reuse prior verified identity only when this request proves possession
      // of the same credential. A session ID alone cannot attribute a denial.
      api = existing?.client.matchesCredential(key) ? existing.client : new GoClient(options.apiURL, key,undefined,publicURL());
      const identity = await api.authenticate();
      for (const [sessionId, session] of sessions) {
        if (session.expires <= Date.now()) {
          sessions.delete(sessionId);
          await session.server.close();
        }
      }
      if (id) {
        const session = sessions.get(id);
        if (!session) throw new AccessError(404, 'SESSION_NOT_FOUND');
        if (session.principal !== identity.principalId) throw new AccessError(403, 'SESSION_PRINCIPAL_MISMATCH');
        routed = true;
        await session.transport.handleRequest(req, res, parsed);
        return;
      }
      if (req.method !== 'POST' || !isInitializeRequest(parsed)) throw new AccessError(400, 'INITIALIZE_REQUIRED');
      if (sessions.size >= 1000) throw new AccessError(503, 'SESSION_LIMIT');
      const client = api;
      const server = createMcpServer(client, options.audit,exports,publicURL(),versions,versionAssets);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: randomUUID,
        enableJsonResponse: true,
        onsessioninitialized: sessionId => {
          sessions.set(sessionId, { principal: identity.principalId, client, server, transport, expires: Date.now() + 10 * 60 * 1000 });
        },
      });
      transport.onclose = () => { if (transport.sessionId) sessions.delete(transport.sessionId); };
      await server.connect(auditToolEnvelopes(transport, client, options.audit));
      await transport.handleRequest(req, res, parsed);
      if (!transport.sessionId) await server.close();
    } catch (error) {
      let failure = error;
      const call = !routed && toolCall(parsed);
      if (call && api) {
        try {
          await runAuditedTool(api, options.audit, call.name, call.args, async () => { throw error; });
        } catch (auditedFailure) { failure = auditedFailure; }
      }
      fail(res, failure instanceof AccessError ? failure.status : 503,
        failure instanceof AccessError ? failure.code : 'UPSTREAM_UNAVAILABLE',
        failure instanceof AccessError ? failure.correlationId : undefined);
    }
  });
  http.requestTimeout = 15000;
  http.headersTimeout = 10000;
  http.on('close', () => {
    for (const session of sessions.values()) void session.server.close();
    sessions.clear();
  });
  return http;
}
