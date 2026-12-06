import {z} from 'zod';
import type {Tool} from '@modelcontextprotocol/sdk/types.js';
import {AccessError} from './auth.js';
import type {GoClient} from './go-client.js';

const MAX_ACTIVITY_ITEMS=50;
const DEFAULT_ACTIVITY_ITEMS=25;
const MAX_CURSOR_LENGTH=1024;
const MAX_METADATA_FIELDS=32;
const MAX_METADATA_KEY_LENGTH=64;
const MAX_ACTIVITY_TEXT_LENGTH=1024;
const MAX_EVENT_KIND_LENGTH=128;
const MAX_SUBJECT_ID_LENGTH=256;
const cursor=z.string().min(1).max(MAX_CURSOR_LENGTH).regex(/^[^\u0000-\u0020\u007f]+$/);
const page={cursor:cursor.optional(),limit:z.number().int().min(1).max(MAX_ACTIVITY_ITEMS).default(DEFAULT_ACTIVITY_ITEMS)};
const sceneRef=z.object({workspaceId:z.uuid(),sceneId:z.uuid()}).strict();
const schemas={
 list_workspace_activity:z.object({workspaceId:z.uuid(),...page}).strict(),
 list_scene_feature_activity:z.object({sceneRef,...page}).strict(),
};
const metadata=z.record(z.string().min(1).max(MAX_METADATA_KEY_LENGTH),z.union([z.string().max(MAX_ACTIVITY_TEXT_LENGTH),z.number().finite(),z.boolean()])).refine(value=>Object.keys(value).length<=MAX_METADATA_FIELDS);
const item=z.object({
 id:z.string().regex(/^[1-9][0-9]{0,18}$/),workspaceId:z.uuid(),sceneId:z.uuid().optional(),
 actorKind:z.enum(['user','public','agent','system']),actorName:z.string().max(MAX_ACTIVITY_TEXT_LENGTH),
 kind:z.string().min(1).max(MAX_EVENT_KIND_LENGTH),subjectId:z.string().max(MAX_SUBJECT_ID_LENGTH).optional(),
 occurredAt:z.iso.datetime({offset:true}),safeMetadata:metadata,
});
const response=z.object({items:z.array(item).max(MAX_ACTIVITY_ITEMS),nextCursor:cursor.optional(),retainedSince:z.iso.datetime({offset:true}).optional()});
export const activityTools:Tool[]=Object.entries(schemas).map(([name,schema])=>({
 name,inputSchema:z.toJSONSchema(schema) as Tool['inputSchema'],
 description:name==='list_workspace_activity'
  ?'Read retained workspace feature activity with opaque cursor paging (default 25, maximum 50). Requires independent activity:read, a workspace-wide key, current owner authority and enabled activity.'
  :'Read retained scene feature activity, distinct from get_scene_activity collaboration sequence log. Requires independent activity:read, allowed scene target, live scene access, current owner authority and enabled activity. Opaque cursor paging defaults to 25, maximum 50.',
 annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
}));
export async function callActivityTool(name:string,args:unknown,api:GoClient):Promise<Record<string,unknown>|undefined>{
 if(!Object.hasOwn(schemas,name))return undefined;
 const input=schemas[name as keyof typeof schemas].parse(args);
 const ref='sceneRef' in input?input.sceneRef:input;
 const query=new URLSearchParams({limit:String(input.limit),...(input.cursor?{cursor:input.cursor}:{})});
 const suffix='sceneId' in ref?`/scenes/${ref.sceneId}/feature-activity`:'/activity';
 const raw=await api.request(`/api/v1/agent/workspaces/${ref.workspaceId}${suffix}?${query}`);
 const parsed=response.safeParse(raw);
 if(!parsed.success||parsed.data.items.length>input.limit||parsed.data.items.some(row=>row.workspaceId!==ref.workspaceId||'sceneId' in ref&&row.sceneId!==ref.sceneId))throw new AccessError(502,'INVALID_API_RESPONSE');
 return parsed.data;
}
