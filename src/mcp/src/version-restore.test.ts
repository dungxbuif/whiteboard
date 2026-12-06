import {expect,it,vi} from 'vitest';
import type {GoClient} from './go-client.js';
import {AccessError} from './auth.js';
import {callVersionTool,versionTools} from './version-api.js';

const args={sceneRef:{workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222'},versionId:'33333333-3333-4333-8333-333333333333',requestId:'44444444-4444-4444-8444-444444444444',expectedSequence:'9007199254740993'};
const receipt={requestId:args.requestId,sequence:'9007199254740994',stateVector:'AA==',preRestoreVersionId:'55555555-5555-4555-8555-555555555555'};

it('discovers a strict destructive, idempotent restore tool with explicit authority and retry guidance',()=>{
 const tool=versionTools.find(tool=>tool.name==='restore_scene_version');
 expect(tool).toMatchObject({annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:true,openWorldHint:false},inputSchema:{additionalProperties:false,required:['sceneRef','versionId','requestId','expectedSequence']}});
 expect(tool?.description).toContain('version:restore');
 expect(tool?.description).toContain('recovery checkpoint');
 expect(tool?.description).toContain('same arguments');
 expect(tool?.description).toContain('fresh requestId');
 expect((tool?.inputSchema.properties?.sceneRef as {additionalProperties:boolean}).additionalProperties).toBe(false);
});

it('posts exact retry arguments only to the agent restore route and allowlists receipt metadata',async()=>{
 const request=vi.fn().mockResolvedValue({...receipt,content:{elements:[{text:'private-checkpoint'}]},files:{secret:'asset-bytes'},url:'https://storage.invalid/signed'});
 const api={request} as unknown as GoClient;
 for(let attempt=0;attempt<2;attempt++)expect(await callVersionTool('restore_scene_version',args,api)).toEqual(receipt);
 expect(request).toHaveBeenCalledTimes(2);
 for(const call of request.mock.calls)expect(call).toEqual([`/api/v1/agent/workspaces/${args.sceneRef.workspaceId}/scenes/${args.sceneRef.sceneId}/versions/${args.versionId}/restore`,'POST',{requestId:args.requestId,expectedSequence:args.expectedSequence}]);
});

it.each([
 {},{...args,sceneRef:undefined},{...args,versionId:undefined},{...args,requestId:undefined},{...args,expectedSequence:undefined},
 {...args,versionId:'33333333-3333-1333-8333-333333333333'},
 {...args,requestId:'44444444-4444-1444-8444-444444444444'},
 {...args,versionId:'not-a-uuid'},{...args,requestId:'not-a-uuid'},
 ...['', '01','-1','+1','1.0','1e2',' 1','1 ','9223372036854775808'].map(expectedSequence=>({...args,expectedSequence})),
 {...args,expectedSequence:7},{...args,content:'private-checkpoint'},
 {...args,sceneRef:{...args.sceneRef,scope:'version:restore'}},
 {...args,sceneRef:{...args.sceneRef,sceneId:'not-a-uuid'}},
])('rejects malformed restore arguments before calling Go: %j',async invalid=>{
 const request=vi.fn();
 await expect(callVersionTool('restore_scene_version',invalid,{request} as unknown as GoClient)).rejects.toThrow();
 expect(request).not.toHaveBeenCalled();
});

it.each(['0','9223372036854775807'])('preserves valid canonical sequence %s',async expectedSequence=>{
 const request=vi.fn().mockResolvedValue(receipt);
 expect(await callVersionTool('restore_scene_version',{...args,expectedSequence},{request} as unknown as GoClient)).toEqual(receipt);
 expect(request.mock.calls[0][2].expectedSequence).toBe(expectedSequence);
});

it.each([{...receipt,requestId:'wrong'}, {...receipt,requestId:'66666666-6666-4666-8666-666666666666'}, {...receipt,sequence:'01'}, {...receipt,preRestoreVersionId:undefined}, {...receipt,stateVector:undefined}])('fails closed for a malformed receipt: %j',async response=>{
 const api={request:vi.fn().mockResolvedValue(response)} as unknown as GoClient;
 await expect(callVersionTool('restore_scene_version',args,api)).rejects.toMatchObject({code:'INVALID_API_RESPONSE'});
});

it.each([[403,'ACCESS_DENIED'],[409,'REVISION_CONFLICT'],[401,'UNAUTHENTICATED'],[403,'FEATURE_DISABLED']] as const)('preserves Go denial %s %s without retrying',async(status,code)=>{
 const error=new AccessError(status,code),request=vi.fn().mockRejectedValue(error);
 await expect(callVersionTool('restore_scene_version',args,{request} as unknown as GoClient)).rejects.toBe(error);
 expect(request).toHaveBeenCalledTimes(1);
});

it('accepts the canonical receipt UUID when Go normalizes request ID casing',async()=>{
 const requestId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const response={...receipt,requestId};
 const api={request:vi.fn().mockResolvedValue(response)} as unknown as GoClient;
 expect(await callVersionTool('restore_scene_version',{...args,requestId:requestId.toUpperCase()},api)).toEqual(response);
});
