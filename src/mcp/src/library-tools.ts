import {z} from 'zod';
import type {Tool} from '@modelcontextprotocol/sdk/types.js';
import type {GoClient} from './go-client.js';
import {sequenceSchema} from './scene-tools.js';

const MAX_PAGE_SIZE=50;
const MAX_CATALOG_OFFSET=10000;
const MAX_IDENTIFIER_LENGTH=128;
const MAX_QUERY_LENGTH=100;
const MAX_SEQUENCE_LENGTH=19;
const workspaceId=z.uuid();
const limit=z.number().int().min(1).max(MAX_PAGE_SIZE).default(MAX_PAGE_SIZE);
const identifier=z.string().min(1).max(MAX_IDENTIFIER_LENGTH).regex(/^[^\u0000-\u001f\u007f]+$/);
const schemas={
 list_catalog_library_items:z.object({workspaceId,offset:z.number().int().min(0).max(MAX_CATALOG_OFFSET).default(0),limit}).strict(),
 install_catalog_library_item:z.object({workspaceId,catalogId:identifier,nativeItemId:identifier,requestId:z.uuid()}).strict(),
 list_workspace_libraries:z.object({workspaceId,q:z.string().max(MAX_QUERY_LENGTH).optional(),limit}).strict(),
 insert_workspace_library_item:z.object({workspaceId,sceneId:z.uuid(),requestId:z.uuid(),libraryItemId:z.uuid(),nativeItemId:identifier,revision:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),expectedSequence:sequenceSchema.max(MAX_SEQUENCE_LENGTH)}).strict(),
};
const descriptions={
 list_catalog_library_items:'List up to 50 pinned catalog item metadata rows, compatibility reasons and provenance, without content or asset bytes. Requires library:read, a workspace-wide key, current owner and enabled libraries.',
 install_catalog_library_item:'Install one reviewed pinned catalog item into a workspace. Requires independent library:manage, a workspace-wide key, current owner and enabled libraries. Preserve requestId and catalog/item IDs on uncertain retry; changed input conflicts. No arbitrary URL or native content.',
 list_workspace_libraries:'List up to 50 workspace library metadata rows with optional literal search q, without revision content or asset bytes. Requires library:read, a workspace-wide key, current owner and enabled libraries.',
 insert_workspace_library_item:'Insert one existing workspace library revision/item into a scene at its source coordinates. Requires independent library:insert, current scene edit/target authority and enabled libraries. Supply the exact current decimal expectedSequence and a UUID requestId; preserve both and all arguments on uncertain retry. A stale sequence conflicts; no automatic rebase. No arbitrary content, URL or placement override.',
};
export const libraryTools:Tool[]=Object.entries(schemas).map(([name,schema])=>({
 name,description:descriptions[name as keyof typeof descriptions],
 inputSchema:z.toJSONSchema(schema) as Tool['inputSchema'],
 annotations:{readOnlyHint:name.startsWith('list_'),destructiveHint:false,idempotentHint:true,openWorldHint:false},
}));
export async function callLibraryTool(name:string,args:unknown,api:GoClient):Promise<Record<string,unknown>|undefined>{
 if(name==='insert_workspace_library_item'){
  const {workspaceId,sceneId,...body}=schemas.insert_workspace_library_item.parse(args);
  return api.request(`/api/v1/agent/workspaces/${workspaceId}/scenes/${sceneId}/library-insertions`,'POST',body);
 }
 if(name==='list_catalog_library_items'){
  const a=schemas.list_catalog_library_items.parse(args);
  const query=new URLSearchParams({offset:String(a.offset),limit:String(a.limit)});
  return api.request(`/api/v1/agent/workspaces/${a.workspaceId}/library-catalog?${query}`);
 }
 if(name==='install_catalog_library_item'){
  const a=schemas.install_catalog_library_item.parse(args);
  return api.request(`/api/v1/agent/workspaces/${a.workspaceId}/library-catalog/install`,'POST',{catalogId:a.catalogId,nativeItemId:a.nativeItemId,requestId:a.requestId});
 }
 if(name==='list_workspace_libraries'){
  const a=schemas.list_workspace_libraries.parse(args);
  const query=new URLSearchParams({limit:String(a.limit),...(a.q!==undefined?{q:a.q}:{})});
  return api.request(`/api/v1/agent/workspaces/${a.workspaceId}/libraries?${query}`);
 }
}
