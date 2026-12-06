import {createHash,randomUUID} from 'node:crypto';

const TTL_MS=5*60*1000;
const MAX_VERSION_BYTES=25*1024*1024;
const MAX_CACHE_BYTES=64*1024*1024;
const MAX_ARTIFACTS=16;

export class VersionArtifactError extends Error {
 constructor(readonly code:'INVALID_VERSION'|'VERSION_TOO_LARGE'|'VERSION_CAPACITY'|'VERSION_ARTIFACT_NOT_FOUND',message:string){super(message);}
}

export type VersionRef={workspaceId:string;sceneId:string;versionId:string};
export type VersionSnapshot=VersionRef&{hash:string;content:unknown;sequence:string};
export type VersionAuthority={principalId:string;get(ref:VersionRef):Promise<VersionSnapshot>;check(ref:VersionRef):Promise<{hash:string}>};
export type VersionGrant={id:string;url:string;mimeType:'application/json';expiresAt:string;versionId:string;hash:string;artifactSha256:string;sequence:string};
type Stored={ref:VersionRef;principalId:string;hash:string;bytes:Buffer;expires:number};

export class VersionArtifactService {
 private readonly artifacts=new Map<string,Stored>();
 private usedBytes=0;
 private creating=false;
 constructor(private readonly now=Date.now){}

 async create(authority:VersionAuthority,ref:VersionRef):Promise<VersionGrant>{
  // Admit before the upstream read: each materialization can hold a 25 MiB
  // response, parsed object and serialized buffer outside the retained cache.
  if(this.creating)throw new VersionArtifactError('VERSION_CAPACITY','Historical artifact capacity reached.');
  this.creating=true;
  try{
  const snapshot=await authority.get(ref);
  if(snapshot.workspaceId!==ref.workspaceId||snapshot.sceneId!==ref.sceneId||snapshot.versionId!==ref.versionId||!/^[0-9a-f]{64}$/.test(snapshot.hash)||!/^\d+$/.test(snapshot.sequence)||typeof snapshot.content!=='object'||snapshot.content===null||Array.isArray(snapshot.content))throw new VersionArtifactError('INVALID_VERSION','Invalid historical scene response.');
  let bytes:Buffer;
  try{bytes=Buffer.from(JSON.stringify(snapshot.content));}catch{throw new VersionArtifactError('INVALID_VERSION','Invalid historical scene JSON.');}
  if(bytes.length>MAX_VERSION_BYTES)throw new VersionArtifactError('VERSION_TOO_LARGE','Historical scene exceeds artifact limit.');
  // A slow upstream read must not mint a grant after authority is removed.
  const current=await authority.check(ref);
  if(current.hash!==snapshot.hash)throw new VersionArtifactError('INVALID_VERSION','Historical scene changed during authorization.');
  this.sweep();
  if(this.artifacts.size>=MAX_ARTIFACTS||this.usedBytes+bytes.length>MAX_CACHE_BYTES)throw new VersionArtifactError('VERSION_CAPACITY','Historical artifact capacity reached.');
  const id=randomUUID(),expires=this.now()+TTL_MS;
  this.artifacts.set(id,{ref:{...ref},principalId:authority.principalId,hash:snapshot.hash,bytes,expires});
  this.usedBytes+=bytes.length;
  return {id,url:`/mcp/version-artifacts/${id}`,mimeType:'application/json',expiresAt:new Date(expires).toISOString(),versionId:ref.versionId,hash:snapshot.hash,artifactSha256:createHash('sha256').update(bytes).digest('hex'),sequence:snapshot.sequence};
  }finally{this.creating=false;}
 }

 async download(authority:VersionAuthority,id:string):Promise<Buffer>{
  this.sweep();
  const entry=this.artifacts.get(id);
  if(!entry||entry.principalId!==authority.principalId)throw new VersionArtifactError('VERSION_ARTIFACT_NOT_FOUND','Historical artifact expired or unavailable.');
  const current=await authority.check(entry.ref);
  if(current.hash!==entry.hash||entry.expires<=this.now())throw new VersionArtifactError('VERSION_ARTIFACT_NOT_FOUND','Historical artifact expired or unavailable.');
  return Buffer.from(entry.bytes);
 }

 reference(id:string):VersionRef|undefined{
  this.sweep();
  const ref=this.artifacts.get(id)?.ref;
  return ref?{...ref}:undefined;
 }

 private sweep(){for(const [id,entry] of this.artifacts)if(entry.expires<=this.now()){this.artifacts.delete(id);this.usedBytes-=entry.bytes.length;}}
}
