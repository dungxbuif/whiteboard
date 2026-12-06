import {afterEach,describe,expect,it,vi} from 'vitest';
import {createServer,type Server} from 'node:http';
import {GoClient} from './go-client.js';
import {activityTools,callActivityTool} from './activity-tools.js';
const workspaceId='11111111-1111-4111-8111-111111111111',sceneId='22222222-2222-4222-8222-222222222222';
const sceneRef={workspaceId,sceneId};
const row={id:'9007199254740993',workspaceId,sceneId,actorKind:'agent',actorName:'Agent',kind:'comment.created',subjectId:'thread',occurredAt:'2026-12-06T00:00:00Z',safeMetadata:{count:1,resolved:false,label:'safe'}};
const page={items:[row],nextCursor:'opaque-_123',retainedSince:row.occurredAt};
function mock(result:unknown=page){const request=vi.fn().mockResolvedValue(result);return {api:{request} as unknown as GoClient,request};}
const servers:Server[]=[];
afterEach(async()=>{await Promise.all(servers.splice(0).map(s=>new Promise<void>(resolve=>{s.closeAllConnections();s.close(()=>resolve());})));});
describe('feature activity adapter',()=>{
 it('discovers strict independent read tools',()=>{
  expect(activityTools.map(t=>t.name)).toEqual(['list_workspace_activity','list_scene_feature_activity']);
  for(const tool of activityTools)expect(tool).toMatchObject({inputSchema:{additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false}});
 });
 it('GETs exact agent routes and preserves opaque cursors',async()=>{
  const seen:{path:string;method:string;auth:string|undefined}[]=[];
  const server=createServer((req,res)=>{seen.push({path:req.url!,method:req.method!,auth:req.headers.authorization});res.setHeader('Content-Type','application/json');res.end(JSON.stringify(page));});servers.push(server);
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();if(!address||typeof address==='string')throw Error('address');
  const api=new GoClient(`http://127.0.0.1:${address.port}`,'test-activity');
  expect(await callActivityTool('list_workspace_activity',{workspaceId},api)).toEqual(page);
  expect(await callActivityTool('list_scene_feature_activity',{sceneRef,cursor:'opaque+/=&',limit:50},api)).toEqual(page);
  expect(seen).toEqual([{path:`/api/v1/agent/workspaces/${workspaceId}/activity?limit=25`,method:'GET',auth:'Bearer test-activity'},{path:`/api/v1/agent/workspaces/${workspaceId}/scenes/${sceneId}/feature-activity?limit=50&cursor=opaque%2B%2F%3D%26`,method:'GET',auth:'Bearer test-activity'}]);
 });
 it.each([{limit:0},{limit:51},{limit:1.5},{limit:'25'},{cursor:''},{cursor:'x'.repeat(1025)},{cursor:'bad\n'},{workspaceId:'../escape'},{sceneId},{extra:true}])('rejects strict workspace input %j before Go',async extra=>{
  const {api,request}=mock();await expect(callActivityTool('list_workspace_activity',{workspaceId,...extra},api)).rejects.toThrow();expect(request).not.toHaveBeenCalled();
 });
 it.each([{sceneRef:{workspaceId,sceneId:'bad'}},{sceneRef:{...sceneRef,extra:true}},{workspaceId,sceneId},{sceneRef,limit:51},{sceneRef,cursor:'x'.repeat(1025)}])('rejects strict scene input %j before Go',async args=>{
  const {api,request}=mock();await expect(callActivityTool('list_scene_feature_activity',args,api)).rejects.toThrow();expect(request).not.toHaveBeenCalled();
 });
 it('strips fields outside the safe projection',async()=>{
  const {api}=mock({...page,token:'private',items:[{...row,actorId:'private',metadata:{body:'secret'}}]});
  expect(await callActivityTool('list_scene_feature_activity',{sceneRef},api)).toEqual(page);
 });
 it.each([{}, {items:null},{items:Array(51).fill(row)},{items:[{...row,actorKind:'unknown'}]},{items:[{...row,safeMetadata:{nested:{secret:true}}}]},{items:[{...row,safeMetadata:{value:'x'.repeat(1025)}}]},{items:[{...row,safeMetadata:Object.fromEntries(Array.from({length:33},(_,i)=>[String(i),true]))}]},{items:[{...row,actorName:'x'.repeat(1025)}]},{items:[{...row,id:1}]},{items:[row],nextCursor:'x'.repeat(1025)},{items:[row],retainedSince:'invalid'},{items:[{...row,workspaceId:sceneId}]},{items:[{...row,sceneId:workspaceId}]},{items:[{...row,sceneId:undefined}]}])('rejects unbounded, malformed or off-target response %#',async value=>{
  const {api}=mock(value);await expect(callActivityTool('list_scene_feature_activity',{sceneRef},api)).rejects.toMatchObject({code:'INVALID_API_RESPONSE'});
 });
 it('rejects more rows than requested and permits empty pages',async()=>{
  const {api}=mock({items:[row,row]});await expect(callActivityTool('list_workspace_activity',{workspaceId,limit:1},api)).rejects.toMatchObject({code:'INVALID_API_RESPONSE'});
  expect(await callActivityTool('list_workspace_activity',{workspaceId},mock({items:[]}).api)).toEqual({items:[]});
 });
 it('propagates denial once and ignores unrelated tools',async()=>{
  const {api,request}=mock();const error=Error('denied');request.mockRejectedValue(error);
  await expect(callActivityTool('list_workspace_activity',{workspaceId},api)).rejects.toBe(error);expect(request).toHaveBeenCalledTimes(1);
  expect(await callActivityTool('other',{},api)).toBeUndefined();
 });
});
