import {describe,expect,it} from 'vitest';
import type {NativeElement,SceneContent} from '@collab/contracts';
import {rectangle} from '../tests/fixture.js';
import {searchContentPage} from './search-content.js';
import {createSceneDoc} from './document.js';
import * as documentModule from './document.js';

const ref={workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222'};
const secret='s'.repeat(32);
const content=(elements:NativeElement[]):SceneContent=>({elements,appState:{},files:{}});
const text=(id:string,value:string,frameId:string|null=null):NativeElement=>({...rectangle(id),type:'text',text:value,originalText:value,frameId,fontSize:20,fontFamily:1,textAlign:'left',verticalAlign:'top',containerId:null,autoResize:true,lineHeight:1.25} as NativeElement);

describe('bounded native scene search',()=>{
 it('reads only selected durable elements from an ordered Yjs source',()=>{
  const doc=createSceneDoc(content(Array.from({length:600},(_,index)=>rectangle('shape-'+index) as NativeElement)));
  try{
   const source=(documentModule as any).searchableSceneDoc(doc);
   expect(source.length).toBe(600);
   expect(source.at(520).id).toBe('shape-520');
   doc.getMap<any>('elements').get('shape-599').set('x',599);
   expect(source.at(599).x).toBe(599);
   const page=searchContentPage(source,ref,'1',{types:['rectangle'],limit:1,cursor:undefined},secret,1000);
   expect(page.items[0].element.id).toBe('shape-0');
  }finally{doc.destroy();}
 });
 it('finds text across a scene larger than the whole-scene projection and pages in durable order',()=>{
  const elements=Array.from({length:600},(_,index)=>rectangle('shape-'+index) as NativeElement);
  elements.splice(520,0,text('matching-one','Auth_Flow'));
  elements.push(text('matching-two','auth-flow'));
  const first=searchContentPage(content(elements),ref,'7',{query:'auth flow',limit:1},secret,1000);
  expect(first.items.map(item=>item.element.id)).toEqual(['matching-one']);
  expect(first.sequence).toBe('7');
  expect(first.nextCursor).toBeTruthy();
  const second=searchContentPage(content(elements),ref,'7',{query:'auth flow',limit:1,cursor:first.nextCursor},secret,1100);
  expect(second.items.map(item=>item.element.id)).toEqual(['matching-two']);
  expect(second.nextCursor).toBeUndefined();
 });
 it('combines type, direct frame and Unicode text filters',()=>{
  const elements=[text('inside','Đăng_nhập','frame-1'),text('outside','Đăng nhập'),rectangle('frame-1') as NativeElement];
  const result=searchContentPage(content(elements),ref,'0',{query:'đăng nhập',types:['text'],frameId:'frame-1'},secret,1000);
  expect(result.items.map(item=>item.element.id)).toEqual(['inside']);
 });
 it('rejects unfiltered reads, cursor tampering, changed filters, expiry and changed sequence',()=>{
  const scene=content([text('one','hello'),text('two','hello')]);
  expect(()=>searchContentPage(scene,ref,'1',{},secret,1000)).toThrowError(/locator/i);
  expect(()=>searchContentPage(scene,ref,'1',{query:'-_ '},secret,1000)).toThrowError(expect.objectContaining({code:'INVALID_INPUT'}));
  const first=searchContentPage(scene,ref,'1',{query:'hello',limit:1},secret,1000);
  const args={query:'hello',limit:1,cursor:first.nextCursor};
  expect(()=>searchContentPage(scene,ref,'1',{...args,cursor:first.nextCursor+'x'},secret,1100)).toThrowError(expect.objectContaining({code:'INVALID_INPUT'}));
  expect(()=>searchContentPage(scene,ref,'1',{...args,query:'other'},secret,1100)).toThrowError(expect.objectContaining({code:'INVALID_INPUT'}));
  expect(()=>searchContentPage(scene,{...ref,sceneId:'33333333-3333-4333-8333-333333333333'},'1',args,secret,1100)).toThrowError(expect.objectContaining({code:'INVALID_INPUT'}));
  expect(()=>searchContentPage(scene,ref,'1',args,'rotated-secret',1100)).toThrowError(expect.objectContaining({code:'INVALID_INPUT'}));
  expect(()=>searchContentPage(scene,ref,'1',args,secret,301001)).toThrowError(expect.objectContaining({code:'INVALID_INPUT'}));
  expect(()=>searchContentPage(scene,ref,'2',args,secret,1100)).toThrowError(expect.objectContaining({code:'CONFLICT'}));
 });
 it('rejects one element larger than a safe response instead of returning a partial page',()=>{
  expect(()=>searchContentPage(content([text('huge','x'.repeat(250000))]),ref,'1',{types:['text']},secret,1000)).toThrowError(expect.objectContaining({code:'PROJECTION_TOO_LARGE'}));
 });
 it('fails explicitly when a large scan exceeds its CPU budget',()=>{
  const source={length:1024,at:(index:number)=>rectangle('shape-'+index) as NativeElement};
  let ticks=0;
  expect(()=>(searchContentPage as any)(source,ref,'1',{types:['text']},secret,1000,()=>ticks++<2?0:1100)).toThrowError(expect.objectContaining({code:'SEARCH_OVERLOADED'}));
 });
});
