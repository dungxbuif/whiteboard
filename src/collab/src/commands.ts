import * as Y from 'yjs';
import {assertSerializable,assetReferenceSchema,sceneAppStateSchema,validateElementPatch,type NativeElement,type SceneMutation,type SceneRef,type MutationReceipt} from '@collab/contracts';
import {CollabError,requestID,revision} from './auth.js';
import {materializeScene} from './document.js';
import {generatedFingerprint} from './generated-fingerprint.js';
import {compileChart,compileTable} from '@collab/diagram-kit';
import {isDeepStrictEqual} from 'node:util';
import type {Persistence} from './persistence.js';
export function parseMutation(bytes:Uint8Array):SceneMutation {
 try{
  const mutation=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));assertSerializable(mutation);
  if(!mutation||Object.keys(mutation).some(key=>!['workspaceId','sceneId','requestId','expectedSequence','commands'].includes(key))||!Array.isArray(mutation.commands)||mutation.commands.length<1||mutation.commands.length>1000||!revision(mutation.expectedSequence)||mutation.commands.some((command:{op?:string})=>command.op==='generated'||command.op==='presentation-order'||command.op==='element-order'||command.op==='element-move'||command.op==='canvas-settings')&&mutation.commands.length!==1)throw new Error();
  requestID(mutation.requestId);return mutation;
 }catch{throw new CollabError('INVALID_UPDATE','Invalid command envelope',400);}
}
export function commandUpdate(current:Y.Doc,mutation:SceneMutation):Uint8Array {
 const doc=new Y.Doc({gc:false});Y.applyUpdate(doc,Y.encodeStateAsUpdate(current));const vector=Y.encodeStateVector(doc);
 const original=materializeScene(current);
 const originalById=new Map(original.elements.map(element=>[element.id,element]));
 let seededFrameOrder=false;
 const seedFrameOrder=()=>{
  if(seededFrameOrder)return;
  const content=materializeScene(current),saved=new Set(content.presentationOrder??[]);
  const missing=content.elements.filter(element=>element.type==='frame'&&!saved.has(element.id)).map(element=>element.id);
  if(missing.length)doc.getArray<string>('presentationOrder').push(missing);
  seededFrameOrder=true;
 };
 try{doc.transact(()=>{
  const elements=doc.getMap<Y.Map<unknown>>('elements');
  for(const command of mutation.commands){
   if(command.op==='add'){
    if(Object.keys(command).some(k=>!['op','elements','files'].includes(k))||!Array.isArray(command.elements))throw new Error();
    if(command.files!==undefined){
     if(!command.files||typeof command.files!=='object'||Array.isArray(command.files))throw new Error('Invalid image files');
     const entries=Object.entries(command.files);
     if(entries.length===0||entries.length>10)throw new Error('Invalid image file count');
     const imageFileIDs=new Set(command.elements.filter(element=>element.type==='image'&&!element.isDeleted).map(element=>element.fileId));
     const files=doc.getMap<Y.Map<unknown>>('files');
     for(const [id,file] of entries){
      if(!assetReferenceSchema.safeParse(file).success||file.id!==id||!imageFileIDs.has(id)||files.has(id))throw new Error('Invalid or duplicate image file reference');
     }
     for(const [id,file] of entries){const fields=new Y.Map<unknown>();for(const [key,value]of Object.entries(file))fields.set(key,value);files.set(id,fields);}
    }
    for(const element of command.elements){if(elements.has(element.id))throw new Error('Element already exists');if(element.type==='frame')seedFrameOrder();const fields=new Y.Map<unknown>();for(const [key,value]of Object.entries(element))fields.set(key,value);elements.set(element.id,fields);doc.getArray('order').push([element.id]);if(element.type==='frame')doc.getArray('presentationOrder').push([element.id]);}
   }else if(command.op==='canvas-settings'){
    if(Object.keys(command).some(key=>!['op','settings'].includes(key))||!command.settings||typeof command.settings!=='object'||Array.isArray(command.settings)||Object.keys(command.settings).length===0)throw new Error('Invalid canvas settings');
    const parsed=sceneAppStateSchema.safeParse(command.settings);if(!parsed.success)throw new Error('Invalid canvas settings');
    const appState=doc.getMap('appState');
    for(const [key,value] of Object.entries(parsed.data))appState.set(key,value);
   }else if(command.op==='element-order'){
    if(Object.keys(command).some(key=>!['op','elementIds'].includes(key))||!Array.isArray(command.elementIds)||command.elementIds.length===0||command.elementIds.some(id=>typeof id!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(id)))throw new Error('Invalid element order');
    const expected=new Set(original.elements.map(element=>element.id));
    if(command.elementIds.length!==expected.size||new Set(command.elementIds).size!==expected.size||command.elementIds.some(id=>!expected.has(id)))throw new Error('Element order must contain every existing ID exactly once');
    const positions=new Map(command.elementIds.map((id,index)=>[id,index]));
    for(const element of original.elements)if(element.type==='text'&&element.containerId&&positions.has(element.containerId)){
     const containerPosition=positions.get(element.containerId)!,textPosition=positions.get(element.id)!;
     if(containerPosition>textPosition)throw new Error('Bound text must follow its container');
     if(textPosition>containerPosition+1){
      const preceding=originalById.get(command.elementIds[textPosition-1]);
      if(preceding?.type!=='text'||preceding.containerId!==element.containerId)throw new Error('Bound text must remain adjacent to its container');
     }
    }
    const order=doc.getArray<string>('order');if(order.length)order.delete(0,order.length);if(command.elementIds.length)order.push(command.elementIds);
   }else if(command.op==='element-move'){
    if(Object.keys(command).some(key=>!['op','elementId','position','anchorId'].includes(key))||typeof command.elementId!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(command.elementId)||!['front','back','before','after'].includes(command.position)||(['before','after'].includes(command.position)?typeof command.anchorId!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(command.anchorId):command.anchorId!==undefined))throw new Error('Invalid element move');
    const target=originalById.get(command.elementId);
    if(!target||target.isDeleted)throw new Error('Move target is missing or deleted');
    if(target.type==='text'&&target.containerId)throw new Error('Move its container instead of bound text');
    const dependents=new Map<string,string[]>();
    const attach=(parent:string,child:string)=>{const children=dependents.get(parent)??[];children.push(child);dependents.set(parent,children);};
    for(const element of original.elements){
     if(element.frameId)attach(element.frameId,element.id);
     if(element.type==='text'&&element.containerId)attach(element.containerId,element.id);
    }
    const block=(rootId:string)=>{
     const ids=new Set<string>(),pending=[rootId];
     while(pending.length){const id=pending.pop()!;if(ids.has(id))continue;ids.add(id);for(const child of dependents.get(id)??[])pending.push(child);}
     return ids;
    };
    const selected=block(target.id),canonical=original.elements.map(element=>element.id);
    const moved=canonical.filter(id=>selected.has(id)),remaining=canonical.filter(id=>!selected.has(id));
    let insertion:number;
    if(command.position==='before'||command.position==='after'){
     const named=originalById.get(command.anchorId!);
     if(named?.isDeleted)throw new Error('Move anchor must be live');
     const anchor=named?.type==='text'&&named.containerId?originalById.get(named.containerId):named;
     if(!anchor||anchor.isDeleted||anchor.id===target.id||anchor.frameId!==target.frameId||selected.has(anchor.id))throw new Error('Move anchor must be a live sibling');
     const anchored=block(anchor.id),indices=remaining.flatMap((id,index)=>anchored.has(id)?[index]:[]);
     if(!indices.length)throw new Error('Move anchor is missing');
     insertion=command.position==='before'?indices[0]:indices[indices.length-1]+1;
    }else{
     const parent=target.frameId;
     const scopeRoots=new Map<string,string|null>();
     const rootInScope=(id:string):string|null=>{
      const path:string[]=[],seen=new Set<string>();let current:string|null=id,root:string|null=null;
      while(current){
       if(scopeRoots.has(current)){root=scopeRoots.get(current)!;break;}
       if(seen.has(current))throw new Error('Cyclic element parent');
       seen.add(current);path.push(current);
       const element=originalById.get(current);
       if(!element)break;
       if(element.type==='text'&&element.containerId){current=element.containerId;continue;}
       if(element.frameId===parent){root=element.id;break;}
       current=element.frameId;
      }
      for(const member of path)scopeRoots.set(member,root);
      return root;
     };
     const positions=remaining.flatMap((id,index)=>{
      const root=rootInScope(id);
      return root&&root!==target.id&&!originalById.get(root)?.isDeleted?[index]:[];
     });
     insertion=positions.length?(command.position==='back'?positions[0]:positions[positions.length-1]+1):-1;
    }
    if(insertion>=0){
     const next=[...remaining.slice(0,insertion),...moved,...remaining.slice(insertion)];
     const positions=new Map(next.map((id,index)=>[id,index]));
     for(const element of original.elements)if(element.type==='text'&&element.containerId){
      const containerPosition=positions.get(element.containerId),textPosition=positions.get(element.id)!;
      if(containerPosition===undefined||textPosition<=containerPosition)throw new Error('Bound text must follow its container');
      if(textPosition>containerPosition+1){const preceding=originalById.get(next[textPosition-1]);if(preceding?.type!=='text'||preceding.containerId!==element.containerId)throw new Error('Bound text must remain adjacent to its container');}
     }
     if(next.some((id,index)=>id!==canonical[index])){
      const order=doc.getArray<string>('order'),raw=order.toArray();
      if(raw.length!==canonical.length||raw.some((id,index)=>id!==canonical[index])){
       if(order.length)order.delete(0,order.length);order.insert(0,next);
      }else{
       for(let index=raw.length-1;index>=0;index--)if(selected.has(raw[index]))order.delete(index,1);
       order.insert(insertion,moved);
      }
     }
    }
   }else if(command.op==='presentation-order'){
    if(Object.keys(command).some(k=>!['op','frameIds'].includes(k))||!Array.isArray(command.frameIds)||command.frameIds.length>1000||command.frameIds.some(id=>typeof id!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(id)))throw new Error('Invalid presentation order');
    const live=original.elements.filter(element=>element.type==='frame'&&!element.isDeleted).map(element=>element.id),requested=new Set(command.frameIds);
    if(requested.size!==command.frameIds.length||requested.size!==live.length||live.some(id=>!requested.has(id)))throw new Error('Presentation order must contain every live frame exactly once');
    const saved=doc.getArray<string>('presentationOrder');if(saved.length)saved.delete(0,saved.length);if(command.frameIds.length)saved.push(command.frameIds);
   }else if(command.op==='generated'){
    if(Object.keys(command).some(k=>!['op','objectId','kind','source','frameId','elements','replaceModified'].includes(k))||typeof command.objectId!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(command.objectId)||!['chart','table'].includes(command.kind)||!Array.isArray(command.elements)||command.elements.length<1||command.elements.length>1000||typeof command.replaceModified!=='boolean'||command.frameId!==null&&(typeof command.frameId!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(command.frameId)))throw new Error('Invalid generated command');
    if(!command.source||typeof command.source!=='object'||Array.isArray(command.source)||command.source.objectId!==command.objectId||command.source.frameId!==command.frameId)throw new Error('Generated source does not match command');
    const compiled=command.kind==='chart'?compileChart(command.source):compileTable(command.source);
    if(!isDeepStrictEqual(JSON.parse(JSON.stringify(compiled.elements)),JSON.parse(JSON.stringify(command.elements))))throw new Error('Generated elements do not match compiled source');
    const existing=original.generatedObjects?.[command.objectId];
    if(existing&&existing.kind!==command.kind)throw new Error('Generated kind mismatch');
    if(command.frameId){
     const frame=originalById.get(command.frameId);
     if(frame?.type!=='frame'||frame.isDeleted)throw new Error('Generated frame does not exist');
     const inset=16,lowX=frame.x+inset,lowY=frame.y+inset,highX=frame.x+frame.width-inset,highY=frame.y+frame.height-inset;
     for(const element of command.elements){
      const points:Array<[number,number]>=element.type==='line'||element.type==='arrow'?element.points.map((point:[number,number])=>[element.x+point[0],element.y+point[1]]):[[element.x,element.y],[element.x+element.width,element.y+element.height]];
      if(points.some((point:[number,number])=>!Number.isFinite(point[0])||!Number.isFinite(point[1])||point[0]<lowX||point[0]>highX||point[1]<lowY||point[1]>highY))throw new Error('Generated content exceeds frame safe area');
     }
    }
    const priorIds=new Set(existing?.elementIds??[]),nextIds=new Set<string>();
    const modified=existing?.elementIds.filter(id=>{
     const live=originalById.get(id);
     return !live||generatedFingerprint(live)!==existing.fingerprints[id];
    })??[];
    if(modified.length&&!command.replaceModified)throw new CollabError('GENERATED_CONTENT_MODIFIED',`Generated marks modified: ${modified.join(',')}`,409);
    for(const element of command.elements){
     if(!element||typeof element!=='object'||typeof element.id!=='string'||nextIds.has(element.id)||element.frameId!==command.frameId||element.customData?.generatedObjectId!==command.objectId||element.customData?.generatedKind!==command.kind)throw new Error('Invalid generated element');
     nextIds.add(element.id);
     if(elements.has(element.id)&&!priorIds.has(element.id)){
      const prior=originalById.get(element.id);
      if(!prior?.isDeleted||prior.customData?.generatedObjectId!==command.objectId||prior.customData?.generatedKind!==command.kind)throw new Error('Generated element ID already belongs to scene');
     }
     const fields=new Y.Map<unknown>();for(const [key,value] of Object.entries(element))fields.set(key,value);
     if(elements.has(element.id)){
      const current=elements.get(element.id)!;
      for(const key of [...current.keys()])if(!Object.hasOwn(element,key))current.delete(key);
      for(const [key,value]of Object.entries(element))current.set(key,value);
     }else{elements.set(element.id,fields);doc.getArray('order').push([element.id]);}
    }
    for(const id of priorIds)if(!nextIds.has(id))elements.get(id)?.set('isDeleted',true);
    const record={kind:command.kind,schemaVersion:1,source:command.source,frameId:command.frameId,elementIds:command.elements.map(e=>e.id),fingerprints:Object.fromEntries(command.elements.map(e=>[e.id,generatedFingerprint(e)]))};
    const generated=doc.getMap<Y.Map<unknown>>('generatedObjects'),fields=new Y.Map<unknown>();
    for(const [key,value]of Object.entries(record))fields.set(key,value);
    generated.set(command.objectId,fields);
   }else if(command.op==='patch'){
    if(Object.keys(command).some(k=>!['op','patches'].includes(k))||!Array.isArray(command.patches))throw new Error();
    for(const patch of command.patches){if(Object.keys(patch).some(k=>!['id','fields'].includes(k)))throw new Error();validateElementPatch(patch.fields);const element=elements.get(patch.id);if(!element)throw new Error('Unknown element');for(const [key,value]of Object.entries(patch.fields))element.set(key,value);}
   }else if(command.op==='delete'){
    if(Object.keys(command).some(k=>!['op','ids'].includes(k))||!Array.isArray(command.ids))throw new Error();
    for(const id of command.ids){const element=elements.get(id);if(!element)throw new Error('Unknown element');element.set('isDeleted',true);}
   }else throw new Error('Unknown command');
  }
  // Excalidraw requires bound text to follow its container in scene order.
  // Normalize only new text; changing existing z-order on patch is rejected.
  const order=doc.getArray<string>('order');
  const ids=order.toArray();
  const normalized:string[]=[];
  const deferred=new Map<string,string[]>();
  const allIds=new Set(ids);
  const originalPositions=new Map(original.elements.map((element,index)=>[element.id,index]));
  for(const id of ids){
   const element=elements.get(id);
   if(!element)continue;
   const containerId=element.get('containerId');
   if(element.get('type')==='text'&&typeof containerId==='string'&&allIds.has(containerId)&&ids.indexOf(containerId)>ids.indexOf(id)){
    const prior=originalById.get(id);
    if(prior){
     const priorContainer=prior.containerId;
     const priorInvalid=priorContainer===containerId&&typeof priorContainer==='string'&&(originalPositions.get(priorContainer)??-1)>(originalPositions.get(id)??-1);
     if(!priorInvalid)throw new Error('Bound text must follow its container');
    }else{
     const waiting=deferred.get(containerId)??[];waiting.push(id);deferred.set(containerId,waiting);continue;
    }
   }
   normalized.push(id,...(deferred.get(id)??[]));deferred.delete(id);
  }
  if(deferred.size)throw new Error('Unresolved bound text container');
  if(normalized.some((id,index)=>id!==ids[index])){order.delete(0,order.length);order.push(normalized);}
 });return Y.encodeStateAsUpdate(doc,vector);}catch(error){if(error instanceof CollabError)throw error;throw new CollabError('INVALID_UPDATE',error instanceof Error?error.message:'Invalid command',400);}finally{doc.destroy();}
}
/** Preserve original bytes; callers must not parse and reserialize signed commands. */
export function applyCommands(store:Persistence,grant:string,mutation:Uint8Array):Promise<MutationReceipt>{return store.applyCommands(grant,mutation);}
