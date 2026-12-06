import {expect,it,vi} from 'vitest';
import type {GoClient} from './go-client.js';
import {callVersionTool,versionTools} from './version-api.js';

const ref={workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222'};
const args={sceneRef:ref,requestId:'33333333-3333-4333-8333-333333333333',expectedSequence:'7',label:'Before launch',pinned:true};

it('discovers scoped checkpoint capture and sends bounded metadata to the agent API',async()=>{
 const api={request:vi.fn().mockResolvedValue({id:'44444444-4444-4444-8444-444444444444',sequence:'7',pinned:true})} as unknown as GoClient;
 expect(versionTools.find(tool=>tool.name==='create_scene_version')).toMatchObject({annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}});
 expect(await callVersionTool('create_scene_version',args,api)).toMatchObject({id:'44444444-4444-4444-8444-444444444444'});
 expect(api.request).toHaveBeenCalledWith(`/api/v1/agent/workspaces/${ref.workspaceId}/scenes/${ref.sceneId}/versions`,'POST',{requestId:args.requestId,expectedSequence:'7',label:'Before launch',pinned:true});
 await expect(callVersionTool('create_scene_version',{...args,label:' padded '},api)).rejects.toThrow();
 await expect(callVersionTool('create_scene_version',{...args,expectedSequence:'07'},api)).rejects.toThrow();
});

it('edits one checkpoint with an exact revision and rejects empty or invalid patches',async()=>{
 const api={request:vi.fn().mockResolvedValue({id:'44444444-4444-4444-8444-444444444444',metadataRevision:'2',label:'Ready',pinned:true})} as unknown as GoClient;
 expect(versionTools.find(tool=>tool.name==='update_scene_version')).toMatchObject({annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}});
 const edit={sceneRef:ref,versionId:'44444444-4444-4444-8444-444444444444',requestId:args.requestId,expectedRevision:'1',label:'Ready',pinned:true};
 expect(await callVersionTool('update_scene_version',edit,api)).toMatchObject({metadataRevision:'2',label:'Ready',pinned:true});
 expect(api.request).toHaveBeenCalledWith(`/api/v1/agent/workspaces/${ref.workspaceId}/scenes/${ref.sceneId}/versions/${edit.versionId}`,'PATCH',{requestId:args.requestId,expectedRevision:'1',label:'Ready',pinned:true});
 await expect(callVersionTool('update_scene_version',{...edit,label:undefined,pinned:undefined},api)).rejects.toThrow();
 await expect(callVersionTool('update_scene_version',{...edit,expectedRevision:'01'},api)).rejects.toThrow();
 await expect(callVersionTool('update_scene_version',{...edit,label:' padded '},api)).rejects.toThrow();
});
