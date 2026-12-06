import {createHash} from "node:crypto";
import {describe,it,expect} from "vitest";
import {VersionAssetArtifactService,type VersionAssetAuthority,type VersionAssetRef} from "./version-asset-artifacts.js";
const ref:VersionAssetRef={workspaceId:"11111111-1111-4111-8111-111111111111",sceneId:"22222222-2222-4222-8222-222222222222",versionId:"33333333-3333-4333-8333-333333333333",fileId:"historical-file"};
const bytes=Buffer.from("89504e470d0a1a0a0000000d49484452","hex");
function snapshot(data=bytes){return {bytes:Buffer.from(data),mimeType:"image/png",sha256:createHash("sha256").update(data).digest("hex"),versionHash:"a".repeat(64)}}
function authority(principalId="agent:key-a"):VersionAssetAuthority&{reads:number;revoked:boolean;value:ReturnType<typeof snapshot>}{
 return {principalId,reads:0,revoked:false,value:snapshot(),async get(target){expect(target).toEqual(ref);this.reads++;if(this.revoked)throw new Error("revoked");return this.value}};
}
describe("historical image artifact",()=>{
 it("rechecks pinned bytes and returns original bytes only to the creating principal",async()=>{
  const service=new VersionAssetArtifactService(),a=authority(),grant=await service.create(a,ref);
  expect(grant).toMatchObject({mimeType:"image/png",fileId:ref.fileId,versionId:ref.versionId,artifactSha256:snapshot().sha256,hash:"a".repeat(64)});
  expect(JSON.stringify(grant)).not.toContain(bytes.toString("base64"));
  const other=authority("agent:key-b");
  await expect(service.download(other,grant.id)).rejects.toMatchObject({code:"VERSION_ASSET_ARTIFACT_NOT_FOUND"});expect(other.reads).toBe(0);
  const downloaded=await service.download(a,grant.id);expect(downloaded.bytes).toEqual(bytes);expect(a.reads).toBe(2);
  downloaded.bytes.fill(0);expect((await service.download(a,grant.id)).bytes).toEqual(bytes);
  a.revoked=true;await expect(service.download(a,grant.id)).rejects.toThrow("revoked");
 });
 it.each(["versionHash","sha256","mimeType"])("rejects changed %s after grant",async field=>{
  const service=new VersionAssetArtifactService(),a=authority(),grant=await service.create(a,ref);
  a.value=field==="sha256"?snapshot(Buffer.concat([bytes,Buffer.from("changed")])):{...a.value,[field]:field==="versionHash"?"b".repeat(64):"image/gif"};
  await expect(service.download(a,grant.id)).rejects.toMatchObject({code:"VERSION_ASSET_ARTIFACT_NOT_FOUND"});
 });
 it("expires before and during a download authority recheck",async()=>{
  let now=0;const service=new VersionAssetArtifactService(()=>now),a=authority();
  const grant=await service.create(a,ref);now=300000;
  await expect(service.download(a,grant.id)).rejects.toMatchObject({code:"VERSION_ASSET_ARTIFACT_NOT_FOUND"});expect(a.reads).toBe(1);
  now=0;const fresh=await service.create(a,ref),get=a.get.bind(a);a.get=async target=>{const result=await get(target);now=300000;return result};
  await expect(service.download(a,fresh.id)).rejects.toMatchObject({code:"VERSION_ASSET_ARTIFACT_NOT_FOUND"});
 });
 it("bounds aggregate/count cache and frees expired grants",async()=>{
  let now=0;const service=new VersionAssetArtifactService(()=>now),a=authority();
  a.value=snapshot(Buffer.concat([bytes,Buffer.alloc(10*1024*1024-bytes.length)]));
  for(let i=0;i<6;i++)await service.create(a,ref);
  await expect(service.create(a,ref)).rejects.toMatchObject({code:"VERSION_ASSET_CAPACITY"});
  now=300000;a.value=snapshot();for(let i=0;i<16;i++)await service.create(a,ref);
  await expect(service.create(a,ref)).rejects.toMatchObject({code:"VERSION_ASSET_CAPACITY"});
 });
 it("admits one upstream read across creates and downloads",async()=>{
  const service=new VersionAssetArtifactService(),a=authority(),grant=await service.create(a,ref);
  let release!:()=>void;const waiting=new Promise<void>(resolve=>release=resolve),get=a.get.bind(a);
  a.get=async target=>{await waiting;return get(target)};
  const first=service.download(a,grant.id);
  await expect(service.create(a,ref)).rejects.toMatchObject({code:"VERSION_ASSET_CAPACITY"});
  await expect(service.download(a,grant.id)).rejects.toMatchObject({code:"VERSION_ASSET_CAPACITY"});
  release();await first;
 });
});
