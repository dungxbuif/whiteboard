import {randomUUID} from "node:crypto";

const TTL_MS=5*60*1000;
const MAX_CACHE_BYTES=64*1024*1024;
const MAX_ARTIFACTS=16;
export const MAX_VERSION_ASSET_BYTES=10*1024*1024;
export type VersionAssetRef={workspaceId:string;sceneId:string;versionId:string;fileId:string};
export type VersionAssetSnapshot={bytes:Buffer;mimeType:string;sha256:string;versionHash:string};
export type VersionAssetAuthority={principalId:string;get(ref:VersionAssetRef):Promise<VersionAssetSnapshot>};
export class VersionAssetArtifactError extends Error{
 constructor(readonly code:"INVALID_VERSION_ASSET"|"VERSION_ASSET_TOO_LARGE"|"VERSION_ASSET_CAPACITY"|"VERSION_ASSET_ARTIFACT_NOT_FOUND"){super(code);}
}
type Stored=VersionAssetSnapshot&{ref:VersionAssetRef;principalId:string;expires:number};
export class VersionAssetArtifactService{
 private readonly artifacts=new Map<string,Stored>();
 private usedBytes=0;
 private reading=false;
 constructor(private readonly now=()=>Date.now()){}
 private async read(authority:VersionAssetAuthority,ref:VersionAssetRef){
  if(this.reading)throw new VersionAssetArtifactError("VERSION_ASSET_CAPACITY");
  this.reading=true;
  try{return await authority.get(ref);}finally{this.reading=false;}
 }
 async create(authority:VersionAssetAuthority,ref:VersionAssetRef){
  this.sweep();
  if(this.artifacts.size>=MAX_ARTIFACTS)throw new VersionAssetArtifactError("VERSION_ASSET_CAPACITY");
  const snapshot=await this.read(authority,ref);
  if(snapshot.bytes.length>MAX_VERSION_ASSET_BYTES)throw new VersionAssetArtifactError("VERSION_ASSET_TOO_LARGE");
  this.sweep();
  if(this.artifacts.size>=MAX_ARTIFACTS||this.usedBytes+snapshot.bytes.length>MAX_CACHE_BYTES)throw new VersionAssetArtifactError("VERSION_ASSET_CAPACITY");
  const id=randomUUID(),expires=this.now()+TTL_MS;
  this.artifacts.set(id,{...snapshot,bytes:Buffer.from(snapshot.bytes),ref:{...ref},principalId:authority.principalId,expires});
  this.usedBytes+=snapshot.bytes.length;
  return {id,url:`/mcp/version-asset-artifacts/${id}`,mimeType:snapshot.mimeType,byteLength:snapshot.bytes.length,expiresAt:new Date(expires).toISOString(),versionId:ref.versionId,fileId:ref.fileId,hash:snapshot.versionHash,artifactSha256:snapshot.sha256};
 }
 async download(authority:VersionAssetAuthority,id:string):Promise<VersionAssetSnapshot>{
  this.sweep();const entry=this.artifacts.get(id);
  if(!entry||entry.principalId!==authority.principalId)throw new VersionAssetArtifactError("VERSION_ASSET_ARTIFACT_NOT_FOUND");
  const current=await this.read(authority,entry.ref);
  if(entry.expires<=this.now()||current.sha256!==entry.sha256||current.versionHash!==entry.versionHash||current.mimeType!==entry.mimeType||current.bytes.length!==entry.bytes.length)throw new VersionAssetArtifactError("VERSION_ASSET_ARTIFACT_NOT_FOUND");
  return {bytes:Buffer.from(entry.bytes),mimeType:entry.mimeType,sha256:entry.sha256,versionHash:entry.versionHash};
 }
 reference(id:string,principalId:string):VersionAssetRef|undefined{
  this.sweep();const entry=this.artifacts.get(id);
  return entry?.principalId===principalId?{...entry.ref}:undefined;
 }
 private sweep(){for(const [id,entry]of this.artifacts)if(entry.expires<=this.now()){this.artifacts.delete(id);this.usedBytes-=entry.bytes.length;}}
}
