import {describe,expect,it} from 'vitest';
import * as Y from 'yjs';
import type {NativeElement,SceneMutation} from '@collab/contracts';
import {commandUpdate} from './commands.js';
import {createSceneDoc,materializeScene,validateCandidate} from './document.js';

const base={x:0,y:0,width:640,height:360,angle:0,strokeColor:'#111111',backgroundColor:'transparent',fillStyle:'solid' as const,strokeWidth:1,strokeStyle:'solid' as const,roughness:1,opacity:100,groupIds:[] as string[],frameId:null,roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,boundElements:null,updated:1,link:null,locked:false};
const frame=(id:string,deleted=false)=>({...base,id,type:'frame' as const,name:id,isDeleted:deleted}) as NativeElement;
const command=(frameIds:string[]):SceneMutation=>({workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222',requestId:'order-1',expectedSequence:'0',commands:[{op:'presentation-order',frameIds}]});

describe('saved presentation order command',()=>{
 it('sets the exact live frame order without modifying the source document or other roots',async()=>{
  const source=createSceneDoc({elements:[frame('a'),frame('b'),frame('old',true)],appState:{},files:{},presentationOrder:['a','b']});
  try{
   const before=materializeScene(source),accepted=await validateCandidate(source,commandUpdate(source,command(['b','a'])));
   expect(materializeScene(source)).toEqual(before);
   expect(accepted.content.presentationOrder).toEqual(['b','a']);
   expect(accepted.content.elements).toEqual(before.elements);
   Y.applyUpdate(source,accepted.update);
   expect(materializeScene(source).presentationOrder).toEqual(['b','a']);
  }finally{source.destroy();}
 });
 it.each([['a','a'],['a'],['a','b','unknown'],['old','a','b']])('rejects an incomplete or invalid frame permutation %j',(ids)=>{
  const source=createSceneDoc({elements:[frame('a'),frame('b'),frame('old',true)],appState:{},files:{},presentationOrder:['a','b']});
  try{expect(()=>commandUpdate(source,command(ids))).toThrow();expect(materializeScene(source).presentationOrder).toEqual(['a','b']);}finally{source.destroy();}
 });
 it('allows an empty deck and rejects a non-frame',async()=>{
  const empty=createSceneDoc({elements:[],appState:{},files:{}});
  const shape=createSceneDoc({elements:[{...base,id:'a',type:'rectangle'} as NativeElement],appState:{},files:{}});
  try{
   const accepted=await validateCandidate(empty,commandUpdate(empty,command([])));
   expect(accepted.content.presentationOrder).toBeUndefined();
   expect(()=>commandUpdate(shape,command(['a']))).toThrow();
  }finally{empty.destroy();shape.destroy();}
 });
});
