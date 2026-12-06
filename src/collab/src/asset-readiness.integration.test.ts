import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {afterEach,expect,it} from 'vitest';
import * as Y from 'yjs';
import type {SceneContent} from '@collab/contracts';
import {hash} from './auth.js';
import {createSceneDoc} from './document.js';
import {Persistence} from './persistence.js';
import {canonicalSceneBytes,canonicalVersionPayload} from './versions.js';
import {canonicalRestorePayload} from './version-restore.js';
import {fixture,grantSecret,rectangle,signed} from '../tests/fixture.js';

const cleanup:Array<()=>Promise<void>>=[];
afterEach(async()=>{for(const close of cleanup.splice(0).reverse())await close();});
async function setup(){
 const f=await fixture();cleanup.push(()=>f.close());
 for(const migration of ['000014_enterprise_feature_policy','000015_workspace_events','000018_scene_versions','000023_version_restore_receipts','000056_immutable_scene_assets']){
  await f.pool.query(await readFile(new URL('../../backend/migrations/'+migration+'.up.sql',import.meta.url),'utf8'));
 }
 await f.pool.query('UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=$1',[f.ref.workspaceId]);
 const store=new Persistence(f.pool,f.authority,{promoteV2:true});
 const state=await store.read(f.ref,f.principal);state.doc.destroy();
 return {...f,store};
}
type Fixture=Awaited<ReturnType<typeof setup>>;
async function asset(f:Fixture,state='legacy',fileId='file',sceneId=f.ref.sceneId){
 const id=randomUUID();
 await f.pool.query(`INSERT INTO scene_assets(id,workspace_id,scene_id,asset_kind,file_id,storage_bucket,storage_key,mime_type,byte_size,object_state,object_sha256,verified_at)
  VALUES($1,$2,$3,'excalidraw_file',$4,'bucket',$7,'image/png',10,$5,$6,clock_timestamp())`,[id,f.ref.workspaceId,sceneId,fileId,state,state==='ready'?'a'.repeat(64):null,id]);
 return id;
}
function content(assetId:string):SceneContent{
 return {elements:[{...rectangle('image'),type:'image',fileId:'file',status:'saved',scale:[1,1],crop:null}],appState:{},files:{file:{id:'file',mimeType:'image/png',created:1,assetId}}};
}
async function seed(f:Fixture,value:SceneContent){
 const doc=createSceneDoc(value);
 await f.pool.query('UPDATE collab_documents SET snapshot=$2 WHERE scene_id=$1',[f.ref.sceneId,Buffer.from(Y.encodeStateAsUpdate(doc))]);doc.destroy();
}
async function edit(f:Fixture,change:(doc:Y.Doc)=>void){
 const state=await f.store.read(f.ref,f.principal),vector=Y.encodeStateVector(state.doc);
 try{change(state.doc);return await f.store.appendUpdate(f.ref,f.principal,randomUUID(),Y.encodeStateAsUpdate(state.doc,vector));}finally{state.doc.destroy();}
}
async function token(f:Fixture,action:string,input:{requestId:string;expectedSequence:string},payload:Uint8Array){
 const now=Math.floor(Date.now()/1000),aclVersion=(await f.pool.query('SELECT acl_version::text value FROM workspaces WHERE id=$1',[f.ref.workspaceId])).rows[0].value;
 return signed({iss:'whiteboard-api',aud:'whiteboard-mutation',purpose:'mutation-decision',iat:now,exp:now+5,jti:randomUUID(),sub:f.principal.principalId,...f.ref,principalId:f.principal.principalId,principalType:'user',grantId:`membership:${f.ref.workspaceId}:${f.principal.principalId}`,access:'edit',aclVersion,action,...input,payloadHash:hash(payload)},grantSecret);
}
async function counts(f:Fixture){
 const result:Record<string,string>={};
 for(const table of ['scene_versions','version_assets','workspace_events','workspace_event_outbox','collab_updates','collab_receipts','collab_mutation_audit'])result[table]=(await f.pool.query('SELECT count(*) FROM '+table)).rows[0].count;
 result.sequence=(await f.pool.query('SELECT sequence::text FROM collab_documents WHERE scene_id=$1',[f.ref.sceneId])).rows[0].sequence;
 return result;
}
it.each(['file id','mime'])('checkpoint rejects ready asset with mismatched %s before pinning',async(kind)=>{
 const f=await setup(),id=await asset(f,'ready',kind==='file id'?'different':'file'),value=content(id);
 if(kind==='mime')value.files.file.mimeType='image/jpeg';
 await seed(f,value);const before=await counts(f);
 const create={requestId:randomUUID(),expectedSequence:'0',pinned:false};
 await expect(f.store.captureVersion(f.ref,await token(f,'version:create',create,canonicalVersionPayload(create)),create)).rejects.toMatchObject({code:'VERSION_ASSET_UNAVAILABLE'});
 expect(await counts(f)).toEqual(before);
});
it.each(['legacy','staging','repair','missing','deleted','foreign','wrong-file','wrong-mime','invalid-id'])('rejects a new %s asset reference without durable mutation or publication',async(kind)=>{
 const f=await setup();let sceneId=f.ref.sceneId;
 if(kind==='foreign'){sceneId=randomUUID();await f.pool.query("INSERT INTO scenes(id,workspace_id,title) VALUES($1,$2,'Other')",[sceneId,f.ref.workspaceId]);}
 const id=kind==='invalid-id'?'not-a-uuid':kind==='missing'?randomUUID():await asset(f,['legacy','staging','repair'].includes(kind)?kind:'ready',kind==='wrong-file'?'other':'file',sceneId);
 if(kind==='deleted')await f.pool.query('UPDATE scene_assets SET deleted_at=clock_timestamp() WHERE id=$1',[id]);
 const before=await counts(f);let published=0;f.store.on('committed',()=>published++);
 const file={...content(id).files.file,...(kind==='wrong-mime'?{mimeType:'image/jpeg'}:{})};
 await expect(edit(f,doc=>doc.getMap('files').set('file',new Y.Map(Object.entries(file))))).rejects.toMatchObject({code:'INVALID_UPDATE',status:400});
 expect(await counts(f)).toEqual(before);expect(published).toBe(0);
});
it.each(['ready','staging','wrong-file','wrong-mime'])('atomic add command handles %s image asset without partial scene writes',async(kind)=>{
 const f=await setup(),id=await asset(f,kind==='staging'?'staging':'ready',kind==='wrong-file'?'other':'file');
 const value=content(id);
 if(kind==='wrong-mime')value.files.file.mimeType='image/jpeg';
 const input={requestId:randomUUID(),expectedSequence:'0'};
 const bytes=new TextEncoder().encode(JSON.stringify({...f.ref,...input,commands:[{op:'add',elements:value.elements,files:value.files}]}));
 const before=await counts(f),grant=await token(f,'scene:command',input,bytes);
 if(kind!=='ready'){
  await expect(f.store.applyCommands(grant,bytes)).rejects.toMatchObject({code:'INVALID_UPDATE'});
  expect(await counts(f)).toEqual(before);
  return;
 }
 const receipt=await f.store.applyCommands(grant,bytes);
 expect(receipt.sequence).toBe('1');
 const scene=await f.store.read(f.ref,f.principal);
 expect(scene.content.files.file.assetId).toBe(id);
 expect(scene.content.elements.find(element=>element.id==='image')?.type).toBe('image');
 scene.doc.destroy();
 expect((await counts(f)).collab_receipts).toBe('1');
});
it('allows ready references, pins them in manual and automatic checkpoints, and restores atomically',async()=>{
 const f=await setup(),id=await asset(f,'ready');
 await edit(f,doc=>{
  doc.getMap('files').set('file',new Y.Map(Object.entries(content(id).files.file)));
  doc.getMap('elements').set('image',new Y.Map(Object.entries(content(id).elements[0])));doc.getArray('order').push(['image']);
 });
 const create={requestId:randomUUID(),expectedSequence:'1',pinned:false};
 const version=await f.store.captureVersion(f.ref,await token(f,'version:create',create,canonicalVersionPayload(create)),create);
 expect(await f.store.captureAutomaticVersion(f.ref)).toBeDefined();
 const restore={requestId:randomUUID(),expectedSequence:'1',versionId:version.id};
 await f.store.restoreVersion(f.ref,await token(f,'version:restore',restore,canonicalRestorePayload(f.ref,restore)),restore);
 expect((await counts(f)).version_assets).toBe('3');
});
it('keeps existing legacy images readable and editable but rejects new attachments and identity changes',async()=>{
 const f=await setup(),id=await asset(f);await seed(f,content(id));
 await edit(f,doc=>doc.getMap<Y.Map<unknown>>('elements').get('image')!.set('x',42));
 await edit(f,doc=>doc.getMap<Y.Map<unknown>>('files').get('file')!.set('lastRetrieved',123));
 const read=await f.store.read(f.ref,f.principal);expect(read.content.elements[0].x).toBe(42);read.doc.destroy();
 const before=await counts(f);
 await expect(edit(f,doc=>{doc.getMap('elements').set('copy',new Y.Map(Object.entries({...content(id).elements[0],id:'copy'})));doc.getArray('order').push(['copy']);})).rejects.toMatchObject({code:'INVALID_UPDATE'});
 const other=await asset(f,'legacy','other');
 await expect(edit(f,doc=>doc.getMap<Y.Map<unknown>>('files').get('file')!.set('assetId',other))).rejects.toMatchObject({code:'INVALID_UPDATE'});
 expect(await counts(f)).toEqual(before);
});
it.each(['legacy','ready'])('commands check newly attached %s images even when the file map is unchanged',async(kind)=>{
 const f=await setup(),id=await asset(f,kind),value=content(id);await seed(f,{...value,elements:[]});
 const input={requestId:randomUUID(),expectedSequence:'0'},bytes=new TextEncoder().encode(JSON.stringify({...f.ref,...input,commands:[{op:'add',elements:value.elements}]}));
 const before=await counts(f),grant=await token(f,'scene:command',input,bytes);
 if(kind==='legacy'){
  await expect(f.store.applyCommands(grant,bytes)).rejects.toMatchObject({code:'INVALID_UPDATE'});expect(await counts(f)).toEqual(before);
 }else expect((await f.store.applyCommands(grant,bytes)).sequence).toBe('1');
});
it('rejects a pinned legacy restore target before creating a recovery checkpoint or event',async()=>{
 const f=await setup(),id=await asset(f),value=content(id),bytes=canonicalSceneBytes(value),versionId=randomUUID();
 const state=await f.store.read(f.ref,f.principal);state.doc.destroy();
 await f.pool.query(`INSERT INTO scene_versions(id,workspace_id,scene_id,document_id,source_sequence,content,content_bytes,content_hash,byte_size,pinned,kind,creator_kind,creator_id,request_id,payload_hash)
  VALUES($1,$2,$3,$4,0,$5,$6,$7,$8,false,'manual','user',$9,$10,$7)`,[versionId,f.ref.workspaceId,f.ref.sceneId,state.documentId,JSON.stringify(value),Buffer.from(bytes),hash(bytes),bytes.length,f.principal.principalId,randomUUID()]);
 await f.pool.query('INSERT INTO version_assets(version_id,workspace_id,scene_id,asset_id) VALUES($1,$2,$3,$4)',[versionId,f.ref.workspaceId,f.ref.sceneId,id]);
 const before=await counts(f),restore={requestId:randomUUID(),expectedSequence:'0',versionId};
 await expect(f.store.restoreVersion(f.ref,await token(f,'version:restore',restore,canonicalRestorePayload(f.ref,restore)),restore)).rejects.toMatchObject({code:'VERSION_ASSET_UNAVAILABLE'});
 expect(await counts(f)).toEqual(before);
});
it.each(['legacy','staging','repair','deleted','missing'])('rejects manual, automatic and pre-restore captures of %s images without partial effects',async(kind)=>{
 const f=await setup(),create={requestId:randomUUID(),expectedSequence:'0',pinned:false};
 const target=await f.store.captureVersion(f.ref,await token(f,'version:create',create,canonicalVersionPayload(create)),create);
 const id=kind==='missing'?randomUUID():await asset(f,kind==='deleted'?'ready':kind);
 if(kind==='deleted')await f.pool.query('UPDATE scene_assets SET deleted_at=clock_timestamp() WHERE id=$1',[id]);
 await seed(f,content(id));const before=await counts(f);
 const manual={...create,requestId:randomUUID()};
 await expect(f.store.captureVersion(f.ref,await token(f,'version:create',manual,canonicalVersionPayload(manual)),manual)).rejects.toMatchObject({code:'VERSION_ASSET_UNAVAILABLE'});
 await expect(f.store.captureAutomaticVersion(f.ref)).rejects.toMatchObject({code:'VERSION_ASSET_UNAVAILABLE'});
 const restore={requestId:randomUUID(),expectedSequence:'0',versionId:target.id};
 await expect(f.store.restoreVersion(f.ref,await token(f,'version:restore',restore,canonicalRestorePayload(f.ref,restore)),restore)).rejects.toMatchObject({code:'VERSION_ASSET_UNAVAILABLE'});
 expect(await counts(f)).toEqual(before);
});
