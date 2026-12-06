import {z} from 'zod';
import type {Tool} from '@modelcontextprotocol/sdk/types.js';
import type {GoClient} from './go-client.js';
import {AccessError} from './auth.js';
import {sceneRefSchema,sequenceSchema} from './scene-tools.js';
import {agentScenePath} from './mutation-client.js';
import {VersionArtifactService,VersionArtifactError,type VersionAuthority,type VersionRef} from './version-artifacts.js';

export const getVersionSchema=z.object({sceneRef:sceneRefSchema,versionId:z.uuid()}).strict();
export const createVersionSchema=z.object({sceneRef:sceneRefSchema,requestId:z.uuid(),expectedSequence:sequenceSchema,label:z.string().refine(value=>value.length>0&&value.trim()===value&&Array.from(value).length<=255,'Label must be trimmed and 1–255 characters').optional(),pinned:z.boolean().default(false)}).strict();
export const updateVersionSchema=z.object({sceneRef:sceneRefSchema,versionId:z.uuid(),requestId:z.uuid(),expectedRevision:z.string().regex(/^[1-9][0-9]*$/),label:z.string().refine(value=>value.length>0&&value.trim()===value&&Array.from(value).length<=255,'Label must be trimmed and 1–255 characters').optional(),pinned:z.boolean().optional()}).strict().refine(value=>value.label!==undefined||value.pinned!==undefined,'Provide label or pinned');
export const restoreVersionSchema=z.object({sceneRef:sceneRefSchema,versionId:z.uuidv4(),requestId:z.uuidv4(),expectedSequence:z.string().max(19).regex(/^(0|[1-9][0-9]*)$/).pipe(sequenceSchema)}).strict();
const restoreReceiptSchema=z.object({requestId:z.uuidv4(),sequence:z.string().max(19).regex(/^(0|[1-9][0-9]*)$/).pipe(sequenceSchema),stateVector:z.string(),preRestoreVersionId:z.uuidv4()});
export const versionTools:Tool[]=[{name:'restore_scene_version',description:'Restore an immutable checkpoint over the entire scene at expectedSequence. Requires independent scene-targeted version:restore, current owner edit access and enabled history. Creates a pinned recovery checkpoint and returns only receipt metadata. Retry an uncertain response with the same arguments; after a 409 conflict, read the current sequence and use a fresh requestId. version:manage and scene:write do not grant restore.',inputSchema:z.toJSONSchema(restoreVersionSchema) as Tool['inputSchema'],annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:true,openWorldHint:false}},{name:'get_scene_version',description:'Get an immutable historical scene as a five-minute, same-key JSON artifact grant. Requires independent version:read and current owner authority. The tool response contains no checkpoint body or signed storage URL; image bytes need a separate historical asset operation.',inputSchema:z.toJSONSchema(getVersionSchema) as Tool['inputSchema'],annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:false,openWorldHint:false}},{name:'create_scene_version',description:'Capture one immutable manual scene checkpoint at the exact current sequence. Requires independent version:manage scope and current owner edit access. Use a UUID requestId; exact retry returns the same checkpoint. This does not advance scene content sequence.',inputSchema:z.toJSONSchema(createVersionSchema) as Tool['inputSchema'],annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}},{name:'update_scene_version',description:'Change a saved checkpoint label or pin at an exact metadata revision. Requires scene-targeted version:manage and current owner edit access. Exact same-request retry returns the original result; a stale revision conflicts. Scene content sequence is unchanged.',inputSchema:z.toJSONSchema(updateVersionSchema) as Tool['inputSchema'],annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}}];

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
 if(name==='restore_scene_version'){
  const parsed=restoreVersionSchema.parse(args);
  const response=await api.request(agentScenePath(parsed.sceneRef)+`/versions/${parsed.versionId}/restore`,'POST',{requestId:parsed.requestId,expectedSequence:parsed.expectedSequence});
  const receipt=restoreReceiptSchema.safeParse(response);
  if(!receipt.success||receipt.data.requestId.toLowerCase()!==parsed.requestId.toLowerCase())throw new AccessError(502,'INVALID_API_RESPONSE');
  return receipt.data;
 }
 if(name==='create_scene_version'){const parsed=createVersionSchema.parse(args);return api.request(agentScenePath(parsed.sceneRef)+'/versions','POST',{requestId:parsed.requestId,expectedSequence:parsed.expectedSequence,...(parsed.label===undefined?{}:{label:parsed.label}),pinned:parsed.pinned});}
 if(name==='update_scene_version'){const parsed=updateVersionSchema.parse(args);return api.request(agentScenePath(parsed.sceneRef)+`/versions/${parsed.versionId}`,'PATCH',{requestId:parsed.requestId,expectedRevision:parsed.expectedRevision,...(parsed.label===undefined?{}:{label:parsed.label}),...(parsed.pinned===undefined?{}:{pinned:parsed.pinned})});}
 if(name!=='get_scene_version')return;
 const parsed=getVersionSchema.parse(args);
 if(!service)return api.remoteVersion(parsed);
 const ref={...parsed.sceneRef,versionId:parsed.versionId};
 try{
  const grant=await service.create(versionAuthority(api),ref);
  return {...grant,url:publicURL?new URL(grant.url,publicURL).href:api.versionArtifactURL(grant.id)};
 }catch(error){handleVersionError(error);}
}
