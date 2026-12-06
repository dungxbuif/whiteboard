import {it,expect,vi} from 'vitest';
import {sceneSchemas,callSceneTool,readElementResource} from './scene-tools.js';
import type {GoClient} from './go-client.js';
const base=(readElementResource('whiteboard://elements/frame-child-example') as {elements:Record<string,unknown>[]}).elements[0];
const image={...base,id:'image-1',type:'image',frameId:null,fileId:'picture',status:'saved',scale:[1,1],crop:null};
const ref={id:'picture',assetId:'33333333-3333-4333-8333-333333333333',mimeType:'image/png',created:1};
const args={sceneRef:{workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222'},requestId:'add-image',expectedSequence:'4',elements:[image],files:{picture:ref}};
it('accepts up to ten native asset references with matching IDs',()=>{
 expect(sceneSchemas.add_elements.parse(args).files).toEqual(args.files);
 const files=Object.fromEntries(Array.from({length:10},(_,i)=>['file-'+i,{...ref,id:'file-'+i}]));
 expect(sceneSchemas.add_elements.parse({...args,files}).files).toEqual(files);
});
it.each([{picture:{...ref,id:'different'}},{picture:{...ref,dataURL:'data:image/png;base64,secret'}},{picture:{...ref,base64:'secret'}},{picture:{...ref,storageKey:'private'}},{picture:{...ref,created:-1}},{picture:{...ref,assetId:'data:image/png;base64,secret'}},Object.fromEntries(Array.from({length:11},(_,i)=>['f'+i,{...ref,id:'f'+i}]))])('rejects malformed, inline or excessive references %#',files=>{
 expect(()=>sceneSchemas.add_elements.parse({...args,files})).toThrow();
});
it('carries files only on the add command to the existing signed scene writer',async()=>{
 const request=vi.fn().mockResolvedValue({sequence:'5'}),api={request,sceneURL:()=>'/scene'} as unknown as GoClient;
 await callSceneTool('add_elements',args,api);
 const [path,method,body]=request.mock.calls[0];
 expect(path).toBe(`/api/v1/agent/workspaces/${args.sceneRef.workspaceId}/scenes/${args.sceneRef.sceneId}/commands`);expect(method).toBe('POST');expect(body.tool).toBe('add_elements');
 expect(JSON.parse(Buffer.from(body.mutationBase64,'base64').toString())).toEqual({...args.sceneRef,requestId:args.requestId,expectedSequence:args.expectedSequence,commands:[{op:'add',elements:[image],files:args.files}]});
 request.mockClear();const {files:_,...without}=args;await callSceneTool('add_elements',without,api);
 expect(JSON.parse(Buffer.from(request.mock.calls[0][2].mutationBase64,'base64').toString()).commands[0]).not.toHaveProperty('files');
});
