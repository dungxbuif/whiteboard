import {z} from 'zod';
import type {Tool} from '@modelcontextprotocol/sdk/types.js';
import type {GoClient} from './go-client.js';
import {AccessError} from './auth.js';
import {sceneRefSchema} from './scene-tools.js';
import {agentScenePath} from './mutation-client.js';
import {VersionArtifactService,VersionArtifactError,type VersionAuthority,type VersionRef} from './version-artifacts.js';

export const getVersionSchema=z.object({sceneRef:sceneRefSchema,versionId:z.uuid()}).strict();
export const versionTools:Tool[]=[{name:'get_scene_version',description:'Get an immutable historical scene as a five-minute, same-key JSON artifact grant. Requires independent version:read and current owner authority. The tool response contains no checkpoint body or signed storage URL; image bytes need a separate historical asset operation.',inputSchema:z.toJSONSchema(getVersionSchema) as Tool['inputSchema'],annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:false,openWorldHint:false}}];

function versionPath(ref:VersionRef){return agentScenePath(ref)+`/versions/${ref.versionId}`;}
export function versionAuthority(api:GoClient):VersionAuthority{
 if(!api.identity)throw new AccessError(401,'UNAUTHENTICATED');
 return {principalId:api.identity.principalId,
  get:async ref=>{const response=await api.versionRequest(versionPath(ref));return {workspaceId:ref.workspaceId,sceneId:response.sceneId as string,versionId:response.id as string,hash:response.hash as string,sequence:response.sequence as string,content:response.content};},
  check:async ref=>{const response=await api.versionAuthority(versionPath(ref)+'/authority');if(typeof response.hash!=='string')throw new AccessError(502,'INVALID_API_RESPONSE');return {hash:response.hash};},
 };
}
export function handleVersionError(error:unknown):never{
 if(error instanceof VersionArtifactError)throw new AccessError(error.code==='VERSION_ARTIFACT_NOT_FOUND'?404:error.code==='VERSION_CAPACITY'?429:error.code==='VERSION_TOO_LARGE'?413:502,error.code);
 throw error;
}
export async function callVersionTool(name:string,args:Record<string,unknown>,api:GoClient,service?:VersionArtifactService,publicURL?:string):Promise<Record<string,unknown>|undefined>{
 if(name!=='get_scene_version')return;
 const parsed=getVersionSchema.parse(args);
 if(!service)return api.remoteVersion(parsed);
 const ref={...parsed.sceneRef,versionId:parsed.versionId};
 try{
  const grant=await service.create(versionAuthority(api),ref);
  return {...grant,url:publicURL?new URL(grant.url,publicURL).href:api.versionArtifactURL(grant.id)};
 }catch(error){handleVersionError(error);}
}
