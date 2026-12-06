import {createHash} from 'node:crypto';
import {describe,it,expect} from 'vitest';
import {VersionArtifactService,type VersionAuthority,type VersionRef} from './version-artifacts.js';

const ref:VersionRef={workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222',versionId:'33333333-3333-4333-8333-333333333333'};
const hash='a'.repeat(64);
function authority(principalId='agent:key-a'):VersionAuthority&{revoke():void;changeHash():void}{
 let active=true,current=hash;
 return {principalId,get:async target=>{if(!active)throw new Error('revoked');return {...target,hash:current,sequence:'12',content:{elements:[{id:'shape-1'}],files:{}}}},check:async()=>{if(!active)throw new Error('revoked');return {hash:current}},revoke(){active=false},changeHash(){current='b'.repeat(64)}};
}

describe('historical version artifact grant',()=>{
 it('returns JSON only to the same principal while authorization is current',async()=>{
  const service=new VersionArtifactService(),a=authority();
  const grant=await service.create(a,ref);
  expect(grant).toMatchObject({versionId:ref.versionId,hash,sequence:'12',mimeType:'application/json'});
  const downloaded=await service.download(a,grant.id);
  expect(JSON.parse(downloaded.toString())).toEqual({elements:[{id:'shape-1'}],files:{}});
  expect(grant.artifactSha256).toBe(createHash('sha256').update(downloaded).digest('hex'));
  await expect(service.download(authority('agent:key-b'),grant.id)).rejects.toMatchObject({code:'VERSION_ARTIFACT_NOT_FOUND'});
  a.revoke();
  await expect(service.download(a,grant.id)).rejects.toThrow('revoked');
 });
 it('expires and rejects a changed immutable version hash',async()=>{
  let now=0;const service=new VersionArtifactService(()=>now),a=authority();
  const grant=await service.create(a,ref);
  a.changeHash();
  await expect(service.download(a,grant.id)).rejects.toMatchObject({code:'VERSION_ARTIFACT_NOT_FOUND'});
  now=300001;
  await expect(service.download(a,grant.id)).rejects.toMatchObject({code:'VERSION_ARTIFACT_NOT_FOUND'});
 });
 it('rejects mismatched source identity and oversized content',async()=>{
  const service=new VersionArtifactService();
  const bad={...authority(),get:async()=>({...ref,sceneId:'other',hash,sequence:'1',content:{}})};
  await expect(service.create(bad,ref)).rejects.toMatchObject({code:'INVALID_VERSION'});
  const large={...authority(),get:async()=>({...ref,hash,sequence:'1',content:{body:'x'.repeat(25*1024*1024)}})};
  await expect(service.create(large,ref)).rejects.toMatchObject({code:'VERSION_TOO_LARGE'});
 });
 it('rejects capacity after sixteen live grants and recovers after expiry',async()=>{
  let now=0;const service=new VersionArtifactService(()=>now),a=authority();
  for(let i=0;i<16;i++)await service.create(a,ref);
  await expect(service.create(a,ref)).rejects.toMatchObject({code:'VERSION_CAPACITY'});
  now=300001;
  await expect(service.create(a,ref)).resolves.toMatchObject({versionId:ref.versionId});
 });
 it('rejects a burst before starting more upstream checkpoint reads',async()=>{
  const service=new VersionArtifactService();let release!:()=>void,reads=0;
  const waiting=new Promise<void>(resolve=>{release=resolve});
  const a={...authority(),get:async(target:VersionRef)=>{reads++;await waiting;return {...target,hash,sequence:'1',content:{body:'x'.repeat(4*1024*1024)}}}};
  const first=service.create(a,ref);
  const excess=await Promise.all(Array.from({length:23},()=>service.create(a,ref).then(()=>null,error=>error.code)));
  expect(excess).toEqual(Array(23).fill('VERSION_CAPACITY'));
  expect(reads).toBe(1);
  release();
  await expect(first).resolves.toMatchObject({versionId:ref.versionId});
  await expect(service.create(authority(),ref)).resolves.toMatchObject({versionId:ref.versionId});
 });
});
