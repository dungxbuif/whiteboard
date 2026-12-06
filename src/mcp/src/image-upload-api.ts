import {z} from 'zod';
import type {Tool} from '@modelcontextprotocol/sdk/types.js';
import type {GoClient} from './go-client.js';
import {AccessError} from './auth.js';
import {sceneRefSchema} from './scene-tools.js';
import {agentScenePath} from './mutation-client.js';

const maxImageBytes=10*1024*1024;
const maxDimension=32768;
const maxUploadURLLength=8192;
const maxHeaders=16;
const maxHeaderNameLength=128;
const maxHeaderValueLength=2048;
const fileId=z.string().min(1).max(128).refine(value=>Buffer.byteLength(value,'utf8')<=128,'File ID exceeds 128 bytes');
const sha256=z.string().regex(/^[0-9a-f]{64}$/);
const dimension=z.number().int().min(1).max(maxDimension);
export const requestImageUploadSchema=z.object({sceneRef:sceneRefSchema,fileId,mimeType:z.enum(['image/png','image/jpeg','image/gif','image/webp']),byteSize:z.number().int().min(1).max(maxImageBytes),sha256,width:dimension.optional(),height:dimension.optional()}).strict();
export const finalizeImageUploadSchema=z.object({sceneRef:sceneRefSchema,fileId,assetId:z.uuid(),attemptId:z.uuid()}).strict();
const uploadURL=z.string().max(maxUploadURLLength).refine(value=>{
 try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&!url.hash;}catch{return false;}
},'Invalid upload URL');
const headers=z.record(z.string().min(1).max(maxHeaderNameLength).regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/),z.string().max(maxHeaderValueLength).refine(value=>!/[\r\n\u0000]/.test(value))).refine(value=>Object.keys(value).length<=maxHeaders,'Too many upload headers');
const grantSchema=z.object({assetId:z.uuid(),attemptId:z.uuid().optional(),uploadUrl:uploadURL.optional(),headers:headers.optional(),expiresAt:z.iso.datetime({offset:true}),ready:z.boolean()}).refine(value=>value.ready||Boolean(value.attemptId&&value.uploadUrl&&value.headers),'Incomplete upload grant');
const finalizeReceiptSchema=z.object({assetId:z.uuid(),sha256});

export const imageUploadTools:Tool[]=[
 {name:'request_image_upload',description:'Request a short-lived raster upload grant using scene:write and current scene edit access. Supply the exact PNG/JPEG/GIF/WebP MIME, byteSize (1–10485760), lowercase SHA-256 and optional dimensions (1–32768). If ready is true, identical verified bytes exist and no PUT or finalize is needed. Otherwise PUT the original bytes to uploadUrl with the returned headers before expiresAt, then finalize_image_upload with the same key. This creates no canvas element; use add_elements with a verified asset reference afterward. Never send inline bytes or data URLs.',inputSchema:z.toJSONSchema(requestImageUploadSchema) as Tool['inputSchema'],annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}},
 {name:'finalize_image_upload',description:'Verify and publish a staged image with the same agent key that requested the upload. Requires current scene:write and scene edit access, including after PUT. Returns only assetId and verified lowercase sha256; exact retry converges under current authority. This creates no canvas element; use add_elements with a file reference afterward.',inputSchema:z.toJSONSchema(finalizeImageUploadSchema) as Tool['inputSchema'],annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}},
];
export async function callImageUploadTool(name:string,args:Record<string,unknown>,api:GoClient):Promise<Record<string,unknown>|undefined>{
 if(name==='request_image_upload'){
  const {sceneRef,...body}=requestImageUploadSchema.parse(args);
  const result=grantSchema.safeParse(await api.request(agentScenePath(sceneRef)+'/image-uploads','POST',body));
  if(!result.success)throw new AccessError(502,'INVALID_API_RESPONSE');
  return result.data;
 }
 if(name==='finalize_image_upload'){
  const {sceneRef,...body}=finalizeImageUploadSchema.parse(args);
  const result=finalizeReceiptSchema.safeParse(await api.request(agentScenePath(sceneRef)+'/image-uploads/finalize','POST',body));
  if(!result.success||result.data.assetId.toLowerCase()!==body.assetId.toLowerCase())throw new AccessError(502,'INVALID_API_RESPONSE');
  return result.data;
 }
}
