import {z} from 'zod';
import type {Tool} from '@modelcontextprotocol/sdk/types.js';
import type {GoClient} from './go-client.js';
import {sceneRefSchema} from './scene-tools.js';

const page={sceneRef:sceneRefSchema,cursor:z.uuid().optional(),limit:z.number().int().min(1).max(50).default(50)};
const schemas={
 list_share_links:z.object(page).strict(),
 create_share_link:z.object({sceneRef:sceneRefSchema,requestId:z.uuid(),access:z.enum(['view','edit']),allowComments:z.boolean(),password:z.string().refine(value=>Buffer.byteLength(value,'utf8')>=6&&Buffer.byteLength(value,'utf8')<=72).optional(),expiresAt:z.iso.datetime({offset:true}).optional()}).strict(),
 revoke_share_link:z.object({sceneRef:sceneRefSchema,linkId:z.uuid()}).strict(),
};
const descriptions={
 list_share_links:'List at most 50 scene share-link metadata rows, without tokens or passwords. Requires scene:share and current owner authority.',
 create_share_link:'Create a view/edit public scene link. Requires scene:share. Keep requestId and input unchanged on uncertain retry; token is returned only by create.',
 revoke_share_link:'Revoke a scene share link and its guest access; repeating the call converges. Requires scene:share.',
};
export const shareTools:Tool[]=Object.entries(schemas).map(([name,schema])=>({name,description:descriptions[name as keyof typeof descriptions],inputSchema:z.toJSONSchema(schema) as Tool['inputSchema'],annotations:{readOnlyHint:name==='list_share_links',destructiveHint:name==='revoke_share_link',idempotentHint:true,openWorldHint:false}}));
export async function callShareTool(name:string,args:unknown,api:GoClient):Promise<Record<string,unknown>|undefined>{
 if(name==='list_share_links'){
  const a=schemas.list_share_links.parse(args);
  const query=new URLSearchParams({limit:String(a.limit),...(a.cursor?{cursor:a.cursor}:{})});
  return api.request(`/api/v1/agent/workspaces/${a.sceneRef.workspaceId}/scenes/${a.sceneRef.sceneId}/share-links?${query}`);
 }
 if(name==='create_share_link'){
  const a=schemas.create_share_link.parse(args);
  return api.request(`/api/v1/agent/workspaces/${a.sceneRef.workspaceId}/scenes/${a.sceneRef.sceneId}/share-links`,'POST',{requestId:a.requestId,access:a.access,allowComments:a.allowComments,...(a.password!==undefined?{password:a.password}:{}),...(a.expiresAt!==undefined?{expiresAt:a.expiresAt}:{})});
 }
 if(name==='revoke_share_link'){
  const a=schemas.revoke_share_link.parse(args);
  return api.request(`/api/v1/agent/workspaces/${a.sceneRef.workspaceId}/scenes/${a.sceneRef.sceneId}/share-links/${a.linkId}/revoke`,'POST');
 }
}
