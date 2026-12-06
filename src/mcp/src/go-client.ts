import { createHash, timingSafeEqual } from 'node:crypto';
import { AccessError, apiBase } from './auth.js';
import {MAX_VERSION_ASSET_BYTES,type VersionAssetRef,type VersionAssetSnapshot} from './version-asset-artifacts.js';

export type AgentIdentity = { principalId: string; keyId: string };

export class GoClient {
  private readonly base: URL;
  private readonly publicBase?: URL;
  private verifiedIdentity?: AgentIdentity;

  constructor(url: string, private readonly key: string, private readonly correlationId?: string, publicURL?: string) {
    this.base = apiBase(url);
    this.publicBase = publicURL === undefined ? undefined : apiBase(publicURL);
  }

  get identity(): AgentIdentity | undefined {
    return this.verifiedIdentity;
  }

  matchesCredential(key: string): boolean {
    const candidate = Buffer.from(key);
    const original = Buffer.from(this.key);
    return candidate.length === original.length && timingSafeEqual(candidate, original);
  }

  forCall(correlationId: string): GoClient {
    const client = new GoClient(this.base.origin, this.key, correlationId, this.publicBase?.origin);
    client.verifiedIdentity = this.verifiedIdentity;
    return client;
  }

  private frontendBase():URL {
    if(!this.publicBase)throw new Error('WHITEBOARD_PUBLIC_URL required for public links and remote exports');
    return this.publicBase;
  }

  sceneURL(ref:{workspaceId:string;sceneId:string}):string {return new URL(`/w/${ref.workspaceId}/scenes/${ref.sceneId}`,this.frontendBase()).href;}

  artifactURL(id:string):string {return new URL(`/mcp/artifacts/${id}`,this.frontendBase()).href;}
  versionArtifactURL(id:string):string {return new URL(`/mcp/version-artifacts/${id}`,this.frontendBase()).href;}
  versionAssetArtifactURL(id:string):string {return new URL(`/mcp/version-asset-artifacts/${id}`,this.frontendBase()).href;}
  async remoteVersionAsset(input:unknown):Promise<Record<string,unknown>> {return this.requestJSON('/mcp/version-asset-exports','POST',input,256*1024,true);}
  async remoteExport(input:unknown):Promise<Record<string,unknown>> {return this.requestJSON('/mcp/exports','POST',input,256*1024,true);}
  async remoteVersion(input:unknown):Promise<Record<string,unknown>> {return this.requestJSON('/mcp/version-exports','POST',input,256*1024,true);}
  async exportRequest(path:string):Promise<Record<string,unknown>> {
    if(!/\/export-(projection$|assets\/)/.test(path))throw new Error('Invalid export path');
    return this.requestJSON(path,'GET',undefined,26*1024*1024);
  }
  async layoutProjection(path:string):Promise<Record<string,unknown>> {
    if(!/\/layout-projection$/.test(path))throw new Error('Invalid layout projection path');
    return this.requestJSON(path,'GET',undefined,26*1024*1024);
  }
  async versionRequest(path:string):Promise<Record<string,unknown>> {
    if(!/\/versions\/[0-9a-f-]{36}$/.test(path))throw new Error('Invalid historical version path');
    return this.requestJSON(path,'GET',undefined,26*1024*1024);
  }
  async versionAuthority(path:string):Promise<Record<string,unknown>> {
    if(!/\/versions\/[0-9a-f-]{36}\/authority$/.test(path))throw new Error('Invalid historical version authority path');
    return this.requestJSON(path,'GET',undefined,4096);
  }
  async versionAssetRequest(ref:VersionAssetRef):Promise<VersionAssetSnapshot> {
    const path=`/api/v1/agent/workspaces/${encodeURIComponent(ref.workspaceId)}/scenes/${encodeURIComponent(ref.sceneId)}/versions/${encodeURIComponent(ref.versionId)}/assets/${encodeURIComponent(ref.fileId)}`;
    const response=await fetch(new URL(path,this.base),{headers:{Authorization:`Bearer ${this.key}`,...(this.correlationId?{'X-Agent-Call-ID':this.correlationId}:{})},redirect:'error',signal:AbortSignal.timeout(10000)});
    try {
      if(!response.ok){
        const codes:Record<number,string>={400:'INVALID_INPUT',401:'UNAUTHENTICATED',403:'ACCESS_DENIED',404:'NOT_FOUND',409:'CONFLICT',413:'VERSION_ASSET_TOO_LARGE',429:'RATE_LIMITED',503:'UPSTREAM_UNAVAILABLE'};
        throw new AccessError(response.status,codes[response.status]??'AGENT_API_ERROR');
      }
      const mimeType=response.headers.get('content-type')??'',sha256=response.headers.get('x-asset-sha256')??'',versionHash=response.headers.get('x-version-hash')??'',length=response.headers.get('content-length')??'';
      if(!/^[1-9][0-9]*$/.test(length)||!Number.isSafeInteger(Number(length))||!['image/png','image/jpeg','image/gif','image/webp'].includes(mimeType)||!/^[0-9a-f]{64}$/.test(sha256)||!/^[0-9a-f]{64}$/.test(versionHash)||response.headers.get('cache-control')!=='no-store'||!response.body)throw new AccessError(502,'INVALID_VERSION_ASSET');
      if(Number(length)>MAX_VERSION_ASSET_BYTES)throw new AccessError(413,'VERSION_ASSET_TOO_LARGE');
      const reader=response.body.getReader(),bytes=Buffer.allocUnsafe(Number(length));let size=0;
      try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>MAX_VERSION_ASSET_BYTES)throw new AccessError(413,'VERSION_ASSET_TOO_LARGE');if(size>bytes.length)throw new AccessError(502,'INVALID_VERSION_ASSET');bytes.set(part.value,size-part.value.byteLength);}}finally{await reader.cancel();}
      const signature=mimeType==='image/png'?bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')):mimeType==='image/jpeg'?bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex')):mimeType==='image/gif'?['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString('ascii')):bytes.length>=12&&bytes.subarray(0,4).toString('ascii')==='RIFF'&&bytes.subarray(8,12).toString('ascii')==='WEBP';
      if(size!==Number(length)||!signature||createHash('sha256').update(bytes).digest('hex')!==sha256)throw new AccessError(502,'INVALID_VERSION_ASSET');
      return {bytes,mimeType,sha256,versionHash};
    } finally {if(response.body&&!response.body.locked)await response.body.cancel();}
  }
  async request(path: string, method = 'GET', body?: unknown): Promise<Record<string, unknown>> {return this.requestJSON(path,method,body,256*1024);}
  private async requestJSON(path:string,method:string,body:unknown,maxBytes:number,remoteExport=false):Promise<Record<string,unknown>> {
    if (!(path.startsWith('/api/v1/agent/') || remoteExport&&(path==='/mcp/exports'||path==='/mcp/version-exports'||path==='/mcp/version-asset-exports'))) throw new Error('Invalid agent API path');
    const response = await fetch(new URL(path, remoteExport ? this.frontendBase() : this.base), {
      method,
      headers: {
        Authorization: `Bearer ${this.key}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(this.correlationId ? { 'X-Agent-Call-ID': this.correlationId } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(remoteExport?30000:path.endsWith('/commands')?20000:10000),
    });
    if (!response.ok) {
      let upstreamCode:string|undefined;
      if(response.body){
        const reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
        try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>4096)break;chunks.push(part.value);}if(size<=4096){try{upstreamCode=JSON.parse(Buffer.concat(chunks).toString('utf8')).code;}catch{}}}finally{await reader.cancel();}
      }
      const safeCodes=new Set(['CONFLICT','GENERATED_CONTENT_MODIFIED','REQUEST_ID_REUSED','REVISION_CONFLICT','COLLECTION_NAME_CONFLICT','FEATURE_DISABLED','STALE_AUTHORITY','RATE_LIMITED','AUDIT_COMPLETION_UNCERTAIN','INVALID_UPDATE','COLLAB_DISABLED','PROMOTION_REQUIRED','SNAPSHOT_HISTORY_LIMIT','SEARCH_OVERLOADED',...(remoteExport&&path==='/mcp/version-exports'?['INVALID_VERSION','VERSION_TOO_LARGE','VERSION_CAPACITY','VERSION_ARTIFACT_NOT_FOUND']:[]),...(remoteExport&&path==='/mcp/version-asset-exports'?['INVALID_VERSION_ASSET','VERSION_ASSET_TOO_LARGE','VERSION_ASSET_CAPACITY','VERSION_ASSET_ARTIFACT_NOT_FOUND']:[])]);
      const codes: Record<number, string> = {
        401: 'UNAUTHENTICATED', 403: 'ACCESS_DENIED', 404: 'NOT_FOUND',
        400: 'INVALID_INPUT', 409: 'CONFLICT', 413: 'PROJECTION_TOO_LARGE', 429: 'RATE_LIMITED', 503: 'UPSTREAM_UNAVAILABLE',
      };
      throw new AccessError(response.status, upstreamCode&&safeCodes.has(upstreamCode)?upstreamCode:codes[response.status] || 'AGENT_API_ERROR');
    }
    if (!response.body) throw new AccessError(502, 'INVALID_API_RESPONSE');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > maxBytes) throw new AccessError(413, 'PROJECTION_TOO_LARGE');
        chunks.push(part.value);
      }
    } finally {
      await reader.cancel();
    }
    let result: unknown;
    try {
      result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new AccessError(502, 'INVALID_API_RESPONSE');
    }
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      throw new AccessError(502, 'INVALID_API_RESPONSE');
    }
    return result as Record<string, unknown>;
  }

  async authenticate(): Promise<AgentIdentity> {
    const result = await this.request('/api/v1/agent/auth');
    if (typeof result.principalId !== 'string' || typeof result.keyId !== 'string') {
      throw new AccessError(502, 'INVALID_API_RESPONSE');
    }
    this.verifiedIdentity = { principalId: result.principalId, keyId: result.keyId };
    return this.verifiedIdentity;
  }

  async roomCredential(workspaceId: string, sceneId: string): Promise<Record<string, unknown>> {
    return this.request(
      `/api/v1/agent/workspaces/${encodeURIComponent(workspaceId)}/scenes/${encodeURIComponent(sceneId)}/room-token`,
      'POST',
    );
  }
}
