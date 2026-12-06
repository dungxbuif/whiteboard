import {createHash} from "node:crypto";
import {createServer,type Server} from "node:http";
import {afterEach,describe,it,expect,vi} from "vitest";
import {GoClient} from "./go-client.js";
import {callVersionAssetTool,getVersionAssetSchema,versionAssetTools} from "./version-asset-api.js";
const sceneRef={workspaceId:"11111111-1111-4111-8111-111111111111",sceneId:"22222222-2222-4222-8222-222222222222"};
const args={sceneRef,versionId:"33333333-3333-4333-8333-333333333333",fileId:"file /?#"};
const bytes=Buffer.from("89504e470d0a1a0a0000000d49484452","hex"),sha=createHash("sha256").update(bytes).digest("hex"),hash="a".repeat(64);
const path=`/api/v1/agent/workspaces/${sceneRef.workspaceId}/scenes/${sceneRef.sceneId}/versions/${args.versionId}/assets/${encodeURIComponent(args.fileId)}`;
const servers:Server[]=[];
afterEach(async()=>{vi.unstubAllGlobals();await Promise.all(servers.splice(0).map(server=>new Promise<void>(resolve=>{server.closeAllConnections();server.close(()=>resolve())})))});
async function listen(handler:Parameters<typeof createServer>[0]){const server=createServer(handler);servers.push(server);await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));return `http://127.0.0.1:${(server.address() as {port:number}).port}`}
function headers(){return {"content-type":"image/png","content-length":String(bytes.length),"x-asset-sha256":sha,"x-version-hash":hash,"cache-control":"no-store"}}
describe("historical image Go contract",()=>{
 it("reads exact encoded route with credential/correlation and validates bytes",async()=>{
  const seen:unknown[]=[];const base=await listen((req,res)=>{seen.push({url:req.url,key:req.headers.authorization,call:req.headers["x-agent-call-id"]});res.writeHead(200,headers()).end(bytes)});
  const client=new GoClient(base,"private-key","call-id");
  expect(await client.versionAssetRequest({...sceneRef,versionId:args.versionId,fileId:args.fileId})).toEqual({bytes,mimeType:"image/png",sha256:sha,versionHash:hash});
  expect(seen).toEqual([{url:path,key:"Bearer private-key",call:"call-id"}]);
 });
 it.each(["hash","length","mime","cache","digest","signature","missing"])("rejects invalid %s",async kind=>{
  const h:Record<string,string>=headers();let body=bytes;
  if(kind==="hash")h["x-version-hash"]="invalid";
  if(kind==="length")h["content-length"]="0";
  if(kind==="mime")h["content-type"]="image/svg+xml";
  if(kind==="cache")h["cache-control"]="public";
  if(kind==="digest")h["x-asset-sha256"]="b".repeat(64);
  if(kind==="signature"){body=Buffer.alloc(bytes.length);h["x-asset-sha256"]=createHash("sha256").update(body).digest("hex")}
  if(kind==="missing")delete h["content-length"];
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(body,{headers:h})));
  await expect(new GoClient("http://127.0.0.1","key").versionAssetRequest({...sceneRef,versionId:args.versionId,fileId:args.fileId})).rejects.toMatchObject({code:"INVALID_VERSION_ASSET"});
 });
 it("bounds claimed and streamed bytes and cancels rejected streams",async()=>{
  let cancelled=false;
  const stream=()=>new ReadableStream({start(controller){controller.enqueue(Buffer.alloc(10*1024*1024+1))},cancel(){cancelled=true}});
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(stream(),{headers:headers()})));
  const client=new GoClient("http://127.0.0.1","key");
  await expect(client.versionAssetRequest({...sceneRef,versionId:args.versionId,fileId:args.fileId})).rejects.toMatchObject({code:"VERSION_ASSET_TOO_LARGE"});expect(cancelled).toBe(true);
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(bytes,{headers:{...headers(),"content-length":String(10*1024*1024+1)}})));
  await expect(client.versionAssetRequest({...sceneRef,versionId:args.versionId,fileId:args.fileId})).rejects.toMatchObject({code:"VERSION_ASSET_TOO_LARGE"});
 });
 it.each([401,403,404,503])("preserves safe upstream denial %s",async status=>{
  vi.stubGlobal("fetch",vi.fn(async()=>new Response("do not expose upstream secrets",{status})));
  await expect(new GoClient("http://127.0.0.1","key").versionAssetRequest({...sceneRef,versionId:args.versionId,fileId:args.fileId})).rejects.toMatchObject({status});
 });
 it("strictly validates input and dispatches stdio through the remote grant endpoint",async()=>{
  expect(versionAssetTools[0].name).toBe("get_scene_version_asset");
  for(const fileId of ["",".","..","bad\nID"])expect(getVersionAssetSchema.safeParse({...args,fileId}).success).toBe(false);
  expect(getVersionAssetSchema.safeParse({...args,url:"https://storage.example"}).success).toBe(false);
  const seen:unknown[]=[];const base=await listen(async(req,res)=>{let body="";for await(const chunk of req)body+=chunk;seen.push({url:req.url,body:JSON.parse(body)});res.setHeader("Content-Type","application/json").end(JSON.stringify({id:"grant",url:"https://whiteboard.example/mcp/version-asset-artifacts/grant"}))});
  const client=new GoClient("http://127.0.0.1","key",undefined,base);
  expect(await callVersionAssetTool("get_scene_version_asset",args,client)).toMatchObject({id:"grant"});
  expect(seen).toEqual([{url:"/mcp/version-asset-exports",body:args}]);
 });
});
