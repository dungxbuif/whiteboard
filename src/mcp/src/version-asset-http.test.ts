import {createHash} from "node:crypto";
import {createServer,type Server} from "node:http";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";
import {tmpdir} from "node:os";
import {afterEach,describe,it,expect,vi} from "vitest";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StreamableHTTPClientTransport} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {AuditJournal} from "./audit.js";
import {createMcpHTTP} from "./server.js";
const keyA="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",keyB="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const sceneRef={workspaceId:"11111111-1111-4111-8111-111111111111",sceneId:"22222222-2222-4222-8222-222222222222"};
const args={sceneRef,versionId:"33333333-3333-4333-8333-333333333333",fileId:"historical-image"};
const bytes=Buffer.from("89504e470d0a1a0a0000000d49484452","hex"),sha=createHash("sha256").update(bytes).digest("hex");
const path=`/api/v1/agent/workspaces/${sceneRef.workspaceId}/scenes/${sceneRef.sceneId}/versions/${args.versionId}/assets/${args.fileId}`;
const servers:Server[]=[],clients:Client[]=[],dirs:string[]=[];
afterEach(async()=>{vi.restoreAllMocks();await Promise.all(clients.splice(0).map(client=>client.close()));await Promise.all(servers.splice(0).map(server=>new Promise<void>(resolve=>{server.closeAllConnections();server.close(()=>resolve())})));for(const dir of dirs.splice(0))rmSync(dir,{recursive:true,force:true})});
async function listen(server:Server){servers.push(server);await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));return `http://127.0.0.1:${(server.address() as {port:number}).port}`}
async function fixture(){
 let revoked=false,allowed=true,hash="a".repeat(64);const seen:{path:string;call:string|undefined}[]=[];
 const api=await listen(createServer((req,res)=>{
  const key=req.headers.authorization==="Bearer key-a"?keyA:req.headers.authorization==="Bearer key-b"?keyB:null;
  if(!key||revoked){res.writeHead(401).end();return;}
  if(req.url==="/api/v1/agent/auth"){res.setHeader("Content-Type","application/json").end(JSON.stringify({principalId:`agent:${key}`,keyId:key}));return;}
  if(req.url===path){seen.push({path:req.url,call:req.headers["x-agent-call-id"] as string|undefined});if(!allowed){res.writeHead(403).end();return;}res.writeHead(200,{"Content-Type":"image/png","Content-Length":bytes.length,"X-Asset-SHA256":sha,"X-Version-Hash":hash,"Cache-Control":"no-store"}).end(bytes);return;}
  res.writeHead(404).end();
 }));
 const dir=mkdtempSync(join(tmpdir(),"mcp-version-assets-"));dirs.push(dir);const journal=new AuditJournal(join(dir,"audit.jsonl"));
 const base=await listen(createMcpHTTP({apiURL:api,allowedOrigins:[],audit:journal}));
 const client=new Client({name:"image-agent",version:"1"});clients.push(client);await client.connect(new StreamableHTTPClientTransport(new URL(base+"/mcp"),{requestInit:{headers:{Authorization:"Bearer key-a"}}}));
 return {client,api,base,seen,journal,revoke(){revoked=true},deny(){allowed=false},changeHash(){hash="b".repeat(64)}};
}
async function grant(f:Awaited<ReturnType<typeof fixture>>){const result=await f.client.callTool({name:"get_scene_version_asset",arguments:args});expect(result.isError).not.toBe(true);return JSON.parse((result.content as {text:string}[])[0].text) as {url:string;id:string}}
function download(url:string,key="key-a"){return fetch(url,{headers:{Authorization:`Bearer ${key}`}})}
describe("historical image MCP delivery",()=>{
 it("discovers the tool, isolates keys and correlates both successful reads without image data in audit",async()=>{
  const f=await fixture();expect((await f.client.listTools()).tools.map(tool=>tool.name)).toContain("get_scene_version_asset");
  const g=await grant(f);expect(f.seen).toHaveLength(1);
  expect((await download(g.url,"key-b")).status).toBe(404);expect(f.seen).toHaveLength(1);
  const response=await download(g.url);expect(response.status).toBe(200);expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
  expect(response.headers.get("cache-control")).toBe("no-store");expect(response.headers.get("x-content-type-options")).toBe("nosniff");expect(response.headers.get("x-asset-sha256")).toBe(sha);
  expect(f.seen).toHaveLength(2);
  const log=readFileSync(f.journal.path,"utf8"),events=log.trim().split("\n").map(line=>JSON.parse(line));
  for(const read of f.seen)expect(events).toContainEqual(expect.objectContaining({correlationId:read.call,tool:"get_scene_version_asset",scope:"version:read",sceneId:sceneRef.sceneId,outcome:"success"}));
  expect(log).not.toContain(bytes.toString("base64"));expect(log).not.toContain("Bearer");expect(log).not.toContain(g.url);
  f.deny();expect((await download(g.url)).status).toBe(403);
  f.revoke();expect((await download(g.url)).status).toBe(401);
  const denied=readFileSync(f.journal.path,"utf8").trim().split("\n").map(line=>JSON.parse(line));
  expect(denied).toContainEqual(expect.objectContaining({tool:"get_scene_version_asset",outcome:"denied",failureClass:"UNAUTHENTICATED"}));
 });
 it("rechecks version hash and expires grants over HTTP",async()=>{
  const f=await fixture(),g=await grant(f);f.changeHash();expect((await download(g.url)).status).toBe(404);
  const fresh=await grant(f);const now=Date.now();vi.spyOn(Date,"now").mockReturnValue(now+300001);
  expect((await download(fresh.url)).status).toBe(404);
 });
 it("delivers a real stdio agent grant through the HTTP cache",async()=>{
  const f=await fixture();const client=new Client({name:"stdio-image-agent",version:"1"});clients.push(client);
  await client.connect(new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL("../dist/stdio.js",import.meta.url))],env:{...process.env,WHITEBOARD_API_URL:f.api,WHITEBOARD_PUBLIC_URL:f.base,WHITEBOARD_AGENT_KEY:"key-a",MCP_AUDIT_PATH:join(dirs.at(-1)!,"stdio.jsonl")} as Record<string,string>,stderr:"pipe"}));
  const result=await client.callTool({name:"get_scene_version_asset",arguments:args});expect(result.isError).not.toBe(true);
  const g=JSON.parse((result.content as {text:string}[])[0].text) as {url:string};
  const response=await download(g.url);expect(response.status).toBe(200);expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);expect(f.seen).toHaveLength(2);
 });
 it("supports the remote grant endpoint used by stdio and fails closed if adapter audit cannot finish",async()=>{
  const f=await fixture();const response=await fetch(f.base+"/mcp/version-asset-exports",{method:"POST",headers:{Authorization:"Bearer key-a","Content-Type":"application/json"},body:JSON.stringify(args)});
  expect(response.status).toBe(200);const g=await response.json() as {url:string};
  const record=f.journal.record.bind(f.journal);vi.spyOn(f.journal,"record").mockImplementation(event=>{if(event.outcome==="success")throw new Error("disk failure");record(event)});
  const failed=await download(g.url);expect(failed.status).toBe(503);expect(await failed.text()).not.toContain(bytes.toString("base64"));
 });
});
