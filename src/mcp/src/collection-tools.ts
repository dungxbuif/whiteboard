import {z} from 'zod';
import type {Tool} from '@modelcontextprotocol/sdk/types.js';
import type {GoClient} from './go-client.js';

const id=z.uuid();
const workspace={workspaceId:id};
const collection={...workspace,collectionId:id};
const revision=z.string().regex(/^[1-9][0-9]*$/);
const requestId=id;
const name=z.string().trim().min(1).refine(value=>[...value].length<=100);
const write={requestId,expectedRevision:revision};

const schemas={
  create_collection:z.object({...workspace,requestId,name}).strict(),
  update_collection:z.object({...collection,...write,name}).strict(),
  delete_collection:z.object({...collection,...write}).strict(),
  add_scene_to_collection:z.object({...collection,...write,sceneId:id}).strict(),
  remove_scene_from_collection:z.object({...collection,...write,sceneId:id}).strict(),
  reorder_collection_scenes:z.object({...collection,...write,sceneIds:z.array(id).max(500)}).strict(),
};
const descriptions:Record<keyof typeof schemas,string>={
  create_collection:'Create a shared workspace collection with an exact request ID. Requires collection:manage and current workspace owner authority.',
  update_collection:'Rename a shared collection at its expected revision. Visibility stays workspace; requires collection:manage.',
  delete_collection:'Delete a shared collection at its expected revision without deleting scenes. Requires collection:manage.',
  add_scene_to_collection:'Add an active authorized scene to a shared collection. Requires collection:manage and scene:read.',
  remove_scene_from_collection:'Remove an authorized scene from a shared collection. Requires collection:manage and scene:read.',
  reorder_collection_scenes:'Reorder the exact active scene set of a shared collection at its expected revision. Requires collection:manage and scene:read for each scene.',
};
export const collectionTools:Tool[]=Object.entries(schemas).map(([tool,schema])=>({
  name:tool,description:descriptions[tool as keyof typeof schemas],inputSchema:z.toJSONSchema(schema) as Tool['inputSchema'],
  annotations:{readOnlyHint:false,destructiveHint:tool==='delete_collection',idempotentHint:true,openWorldHint:false},
}));

export async function callCollectionTool(tool:string,args:unknown,api:GoClient):Promise<Record<string,unknown>|undefined>{
  if(!(tool in schemas))return undefined;
  const a=schemas[tool as keyof typeof schemas].parse(args) as Record<string,unknown>;
  const base=`/api/v1/agent/workspaces/${a.workspaceId}/collections`;
  const path=`${base}/${a.collectionId}`;
  switch(tool){
    case 'create_collection':return api.request(base,'POST',{requestId:a.requestId,name:a.name});
    case 'update_collection':return api.request(path,'PUT',{requestId:a.requestId,expectedRevision:a.expectedRevision,name:a.name});
    case 'delete_collection':return api.request(path,'DELETE',{requestId:a.requestId,expectedRevision:a.expectedRevision});
    case 'add_scene_to_collection':return api.request(`${path}/scenes`,'POST',{requestId:a.requestId,expectedRevision:a.expectedRevision,sceneId:a.sceneId});
    case 'remove_scene_from_collection':return api.request(`${path}/scenes/${a.sceneId}`,'DELETE',{requestId:a.requestId,expectedRevision:a.expectedRevision});
    case 'reorder_collection_scenes':return api.request(`${path}/order`,'PUT',{requestId:a.requestId,expectedRevision:a.expectedRevision,sceneIds:a.sceneIds});
  }
  return undefined;
}
