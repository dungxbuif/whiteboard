import * as Y from 'yjs';
import {assertSerializable,validateElementPatch,type SceneMutation,type SceneRef,type MutationReceipt} from '@collab/contracts';
import {CollabError,requestID,revision} from './auth.js';
import {materializeScene} from './document.js';
import type {Persistence} from './persistence.js';
export function parseMutation(bytes:Uint8Array):SceneMutation {
 try{
  const mutation=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));assertSerializable(mutation);
  if(!mutation||Object.keys(mutation).some(key=>!['workspaceId','sceneId','requestId','expectedSequence','commands'].includes(key))||!Array.isArray(mutation.commands)||mutation.commands.length<1||mutation.commands.length>1000||!revision(mutation.expectedSequence))throw new Error();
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
    if(Object.keys(command).some(k=>!['op','elements'].includes(k))||!Array.isArray(command.elements))throw new Error();
    for(const element of command.elements){if(elements.has(element.id))throw new Error('Element already exists');if(element.type==='frame')seedFrameOrder();const fields=new Y.Map<unknown>();for(const [key,value]of Object.entries(element))fields.set(key,value);elements.set(element.id,fields);doc.getArray('order').push([element.id]);if(element.type==='frame')doc.getArray('presentationOrder').push([element.id]);}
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
 });return Y.encodeStateAsUpdate(doc,vector);}catch(error){throw new CollabError('INVALID_UPDATE',error instanceof Error?error.message:'Invalid command',400);}finally{doc.destroy();}
}
/** Preserve original bytes; callers must not parse and reserialize signed commands. */
export function applyCommands(store:Persistence,grant:string,mutation:Uint8Array):Promise<MutationReceipt>{return store.applyCommands(grant,mutation);}
