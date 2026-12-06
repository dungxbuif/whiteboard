import {assertSerializable} from '@collab/contracts';
import {validateLibrary,type NativeLibrary} from './library.js';

export const OFFICIAL_NETWORK_REVISION='297a349eaff859e678f78d4dbc8e68df5fce42e5';
export const OFFICIAL_NETWORK_SOURCE_SHA256='281841505e2701957644385e04b481668b2c82a87e882dfb6645ce359a09d22f';
export const OFFICIAL_ADAPTER_VERSION=1;
export const OFFICIAL_NETWORK_ITEMS=[
 {name:'Switch',nativeItemId:'21i78QthxO5cd9Y-hppnm',compatible:true,reason:null},
 {name:'Edge',nativeItemId:'ambnHQicQ1lKRNx2kvUZc',compatible:false,reason:'INVALID_BINDING'},
 {name:'Load Balancer',nativeItemId:'fKWJDt6rwBoRszSNRf4L4',compatible:false,reason:'DANGLING_REFERENCE'},
 {name:'Firewall',nativeItemId:'v5Unlq-Ibl1X1PCacJ2sk',compatible:true,reason:null},
 {name:'Router',nativeItemId:'73ztXLjcjqqvuzBxSEijT',compatible:true,reason:null},
] as const;

export type OfficialLibraryErrorCode='INVALID_SOURCE'|'TOO_LARGE'|'UNSUPPORTED_VERSION'|'ITEM_NOT_FOUND'|'INVALID_ITEM'|'UNSUPPORTED_ASSET'|'INVALID_BINDING'|'DANGLING_REFERENCE';
export class OfficialLibraryError extends Error{
 constructor(readonly code:OfficialLibraryErrorCode,readonly itemId?:string,readonly elementId?:string){super(`${code}${itemId?` item=${itemId}`:''}${elementId?` element=${elementId}`:''}`);this.name='OfficialLibraryError';}
}
const record=(value:unknown):value is Record<string,any>=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const fail=(code:OfficialLibraryErrorCode,itemId?:string,elementId?:string):never=>{throw new OfficialLibraryError(code,itemId,elementId);};

/** Converts one reviewed v2 item. Other source items are deliberately not validated or installed. */
export function normalizeOfficialLibraryItem(source:unknown,nativeItemId:string):NativeLibrary{
 try{assertSerializable(source);}catch{return fail('INVALID_SOURCE',nativeItemId);}
 let bytes:number;try{bytes=new TextEncoder().encode(JSON.stringify(source)).length;}catch{return fail('INVALID_SOURCE',nativeItemId);}
 if(bytes>25*1024*1024)return fail('TOO_LARGE',nativeItemId);
 if(!record(source)||source.type!=='excalidrawlib'||Object.keys(source).some(key=>!['type','version','source','libraryItems'].includes(key))||!Array.isArray(source.libraryItems)||source.libraryItems.length>500)return fail('INVALID_SOURCE',nativeItemId);
 if(source.version!==2)return fail('UNSUPPORTED_VERSION',nativeItemId);
 if(typeof nativeItemId!=='string'||nativeItemId.length>256)return fail('INVALID_ITEM',nativeItemId);
 const matches=source.libraryItems.filter((item:unknown)=>record(item)&&item.id===nativeItemId);
 if(matches.length!==1)return fail(matches.length?'INVALID_ITEM':'ITEM_NOT_FOUND',nativeItemId);
 const selected=matches[0];
 if(!record(selected)||!Array.isArray(selected.elements)||selected.elements.length>5000)return fail('INVALID_ITEM',nativeItemId);
 if(selected.files!==undefined&&(!record(selected.files)||Object.keys(selected.files).length))return fail('UNSUPPORTED_ASSET',nativeItemId);
 const elements=selected.elements;
 const lookup=new Map<string,Record<string,any>>();
 for(const element of elements){
  if(!record(element)||typeof element.id!=='string'||lookup.has(element.id))return fail('INVALID_ITEM',nativeItemId,element?.id);
  if(element.type==='image'||element.fileId!==undefined)return fail('UNSUPPORTED_ASSET',nativeItemId,element.id);
  lookup.set(element.id,element);
 }
 for(const element of elements)for(const side of ['startBinding','endBinding']){
  const binding=element[side];
  if(binding!==undefined&&binding!==null&&record(binding)&&typeof binding.focus==='number'&&Math.abs(binding.focus)>1)return fail('INVALID_BINDING',nativeItemId,element.id);
 }
 const converted=elements.map((element:Record<string,any>)=>{
  const {strokeSharpness,boundElementIds,...native}=element;
  if(strokeSharpness!==undefined&&strokeSharpness!=='sharp'&&strokeSharpness!=='round')return fail('INVALID_ITEM',nativeItemId,element.id);
  if(native.roundness===undefined)native.roundness=strokeSharpness==='round'?(element.type==='line'||element.type==='arrow'?{type:2}:{type:1}):null;
  for(const field of ['index','frameId','link'])if(native[field]===undefined)native[field]=null;
  if(native.locked===undefined)native.locked=false;
  if(boundElementIds!==undefined&&native.boundElements!==undefined)return fail('INVALID_ITEM',nativeItemId,element.id);
  if(boundElementIds!==undefined&&boundElementIds!==null){
   if(!Array.isArray(boundElementIds))return fail('INVALID_ITEM',nativeItemId,element.id);
   native.boundElements=boundElementIds.map((id:unknown)=>{
    if(typeof id!=='string')return fail('INVALID_ITEM',nativeItemId,element.id);
    const target=lookup.get(id);if(!target)return fail('DANGLING_REFERENCE',nativeItemId,element.id);
    if(target.type!=='arrow'&&target.type!=='text')return fail('INVALID_BINDING',nativeItemId,element.id);
    if(target.type==='arrow'&&target.startBinding?.elementId!==element.id&&target.endBinding?.elementId!==element.id)return fail('INVALID_BINDING',nativeItemId,element.id);
    if(target.type==='text'&&target.containerId!==element.id)return fail('INVALID_BINDING',nativeItemId,element.id);
    return {id,type:target.type};
   });
  }else if(native.boundElements===undefined)native.boundElements=null;
  for(const side of ['startBinding','endBinding']){
   const binding=native[side];if(binding===undefined||binding===null)continue;
   if(!record(binding)||typeof binding.elementId!=='string'||!lookup.has(binding.elementId))return fail('DANGLING_REFERENCE',nativeItemId,element.id);
   if(typeof binding.focus!=='number'||!Number.isFinite(binding.focus)||Math.abs(binding.focus)>1)return fail('INVALID_BINDING',nativeItemId,element.id);
  }
  return native;
 });
 const convertedById=new Map(converted.map(element=>[element.id,element]));
 for(const element of converted){
  for(const side of ['startBinding','endBinding']){
   const targetId=element[side]?.elementId;if(!targetId)continue;
   const target=convertedById.get(targetId);
   if(!target?.boundElements?.some((bound:any)=>bound.id===element.id&&bound.type===element.type))return fail('INVALID_BINDING',nativeItemId,element.id);
  }
  if(element.type==='text'&&element.containerId){
   const target=convertedById.get(element.containerId);
   if(!target?.boundElements?.some((bound:any)=>bound.id===element.id&&bound.type==='text'))return fail('INVALID_BINDING',nativeItemId,element.id);
  }
 }
 const candidate={type:'excalidrawlib',version:2,...(source.source===undefined?{}:{source:source.source}),libraryItems:[{...selected,elements:converted,files:{}}]};
 try{return validateLibrary(candidate);}catch{return fail('INVALID_ITEM',nativeItemId);}
}
