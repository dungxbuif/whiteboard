import {z} from 'zod';
import type {Tool} from '@modelcontextprotocol/sdk/types.js';
import type {GoClient} from './go-client.js';
import {AccessError} from './auth.js';
import {sceneRefSchema} from './scene-tools.js';
import {VersionAssetArtifactError,type VersionAssetArtifactService,type VersionAssetAuthority} from './version-asset-artifacts.js';

export const getVersionAssetSchema=z.object({sceneRef:sceneRefSchema,versionId:z.uuid(),fileId:z.string().min(1).max(128).refine(value=>value!=='.'&&value!=='..'&&!/[\u0000-\u001f\u007f]/.test(value))}).strict();
export const versionAssetTools:Tool[]=[{name:'get_scene_version_asset',description:'Get verified historical raster image bytes as a five-minute artifact grant bound to this agent key. Requires independent version:read, target access and current version authority. Use a fileId from get_scene_version; no signed storage URL is exposed. Downloads recheck the exact historical pin and authority.',inputSchema:z.toJSONSchema(getVersionAssetSchema) as Tool['inputSchema'],annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:false,openWorldHint:false}}];
export function versionAssetAuthority(api:GoClient):VersionAssetAuthority{
 if(!api.identity)throw new AccessError(401,'UNAUTHENTICATED');
 return {principalId:api.identity.principalId,get:ref=>api.versionAssetRequest(ref)};
}
export function handleVersionAssetError(error:unknown):never{
 if(error instanceof VersionAssetArtifactError)throw new AccessError(error.code==='VERSION_ASSET_ARTIFACT_NOT_FOUND'?404:error.code==='VERSION_ASSET_CAPACITY'?429:error.code==='VERSION_ASSET_TOO_LARGE'?413:502,error.code);
 throw error;
}
export async function callVersionAssetTool(name:string,args:Record<string,unknown>,api:GoClient,service?:VersionAssetArtifactService,publicURL?:string):Promise<Record<string,unknown>|undefined>{
 if(name!=='get_scene_version_asset')return;
 const parsed=getVersionAssetSchema.parse(args);
 if(!service)return api.remoteVersionAsset(parsed);
 try{const grant=await service.create(versionAssetAuthority(api),{...parsed.sceneRef,versionId:parsed.versionId,fileId:parsed.fileId});return {...grant,url:publicURL?new URL(grant.url,publicURL).href:api.versionAssetArtifactURL(grant.id)};}catch(error){handleVersionAssetError(error);}
}
