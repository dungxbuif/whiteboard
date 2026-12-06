import {describe,it,expect,vi} from 'vitest';
import type {GoClient} from './go-client.js';
import {callImageUploadTool,imageUploadTools} from './image-upload-api.js';
const sceneRef={workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222'};
const assetId='33333333-3333-4333-8333-333333333333',attemptId='44444444-4444-4444-8444-444444444444';
const args={sceneRef,fileId:'picture',mimeType:'image/png',byteSize:100,sha256:'a'.repeat(64),width:10,height:10};
const grant={assetId,attemptId,uploadUrl:'https://storage.example/staging?signature=secret',headers:{'Content-Type':'image/png'},expiresAt:'2026-12-06T12:00:00Z',ready:false};
const finalArgs={sceneRef,fileId:args.fileId,assetId,attemptId};
function api(response:unknown){const request=vi.fn().mockResolvedValue(response);return {request,client:{request} as unknown as GoClient};}
describe('agent image upload contract',()=>{
 it('discovers exactly two strict metadata-only tools with write scope and client PUT guidance',()=>{
  expect(imageUploadTools.map(t=>t.name)).toEqual(['request_image_upload','finalize_image_upload']);
  for(const tool of imageUploadTools){expect(tool.inputSchema.additionalProperties).toBe(false);expect(tool.description).toContain('scene:write');expect(tool.annotations?.readOnlyHint).toBe(false);expect(tool.inputSchema.properties).not.toHaveProperty('dataURL');}
  expect(imageUploadTools[0].description).toContain('PUT');
 });
 it('POSTs exact grant metadata to the agent-only path and strips response extras',async()=>{
  const {client,request}=api({...grant,storageKey:'private',secret:'extra'});
  expect(await callImageUploadTool('request_image_upload',args,client)).toEqual(grant);
  const {sceneRef:_,...body}=args;expect(request).toHaveBeenCalledExactlyOnceWith(`/api/v1/agent/workspaces/${sceneRef.workspaceId}/scenes/${sceneRef.sceneId}/image-uploads`,'POST',body);
 });
 it('accepts a ready grant without staging fields and optional dimensions',async()=>{
  const ready={assetId,expiresAt:grant.expiresAt,ready:true};const {client}=api(ready);
  expect(await callImageUploadTool('request_image_upload',{...args,width:undefined,height:undefined},client)).toEqual(ready);
 });
 it('POSTs finalize metadata and returns only matching asset ID and lowercase hash',async()=>{
  const {client,request}=api({assetId,sha256:args.sha256,storageKey:'private',uploadUrl:'secret'});
  expect(await callImageUploadTool('finalize_image_upload',finalArgs,client)).toEqual({assetId,sha256:args.sha256});
  expect(request).toHaveBeenCalledExactlyOnceWith(`/api/v1/agent/workspaces/${sceneRef.workspaceId}/scenes/${sceneRef.sceneId}/image-uploads/finalize`,'POST',{fileId:args.fileId,assetId,attemptId});
 });
 it.each([{}, {...args,mimeType:'image/svg+xml'},{...args,mimeType:'image/avif'},{...args,sha256:'A'.repeat(64)},{...args,sha256:'a'.repeat(63)},{...args,byteSize:0},{...args,byteSize:10485761},{...args,byteSize:1.5},{...args,fileId:''},{...args,fileId:'a'.repeat(129)},{...args,width:0},{...args,height:32769},{...args,width:1.5},{...args,dataURL:'data:image/png;base64,secret'},{...args,sceneRef:{...sceneRef,extra:true}}])('rejects invalid grant input before calling Go %#',async invalid=>{
  const {client,request}=api(grant);await expect(callImageUploadTool('request_image_upload',invalid,client)).rejects.toThrow();expect(request).not.toHaveBeenCalled();
 });
 it.each(['image/png','image/jpeg','image/gif','image/webp'])('accepts supported MIME %s and byte bounds',async mimeType=>{
  for(const byteSize of [1,10485760]){const {client}=api({...grant,headers:{'Content-Type':mimeType}});expect(await callImageUploadTool('request_image_upload',{...args,mimeType,byteSize},client)).toHaveProperty('assetId');}
 });
 it.each([{}, {...grant,assetId:'invalid'},{...grant,ready:'false'},{...grant,expiresAt:'tomorrow'},{...grant,attemptId:undefined},{...grant,uploadUrl:undefined},{...grant,uploadUrl:'file:///etc/passwd'},{...grant,uploadUrl:'https://s.example/'+ 'a'.repeat(8192)},{...grant,headers:{A:1}},{...grant,headers:{A:'a'.repeat(2049)}},{...grant,headers:Object.fromEntries(Array.from({length:17},(_,i)=>['x-'+i,'v']))}])('rejects malformed or unbounded grant response %#',async response=>{
  const {client}=api(response);await expect(callImageUploadTool('request_image_upload',args,client)).rejects.toMatchObject({code:'INVALID_API_RESPONSE'});
 });
 it.each([{...finalArgs,attemptId:'bad'},{...finalArgs,assetId:'bad'},{...finalArgs,fileId:'a'.repeat(129)},{...finalArgs,sha256:args.sha256}])('rejects invalid finalize input %#',async invalid=>{
  const {client,request}=api({assetId,sha256:args.sha256});await expect(callImageUploadTool('finalize_image_upload',invalid,client)).rejects.toThrow();expect(request).not.toHaveBeenCalled();
 });
 it.each([{}, {assetId,sha256:'A'.repeat(64)},{assetId,sha256:'a'.repeat(63)},{assetId:attemptId,sha256:args.sha256}])('rejects invalid or mismatched finalize response %#',async response=>{
  const {client}=api(response);await expect(callImageUploadTool('finalize_image_upload',finalArgs,client)).rejects.toMatchObject({code:'INVALID_API_RESPONSE'});
 });
 it('preserves errors without retry and ignores unrelated tools',async()=>{
  const {client,request}=api(null),error=new Error('denied');request.mockRejectedValue(error);
  await expect(callImageUploadTool('request_image_upload',args,client)).rejects.toBe(error);expect(request).toHaveBeenCalledTimes(1);
  expect(await callImageUploadTool('other',args,client)).toBeUndefined();
 });
});
