import {expect, test} from 'vitest';
import type {NativeElement, SceneContent} from '@collab/contracts';
import {checkLayout, decodeLayoutCheckResult, LAYOUT_LIMITS} from '../src/layout-check-worker.js';

function element(id:string, extra:Record<string,unknown>={}):NativeElement {
 return {id,type:'rectangle',x:0,y:0,width:100,height:100,angle:0,strokeColor:'#000',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:1,strokeStyle:'solid',roughness:0,opacity:100,roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,groupIds:[],frameId:null,boundElements:null,updated:1,link:null,locked:false,...extra} as NativeElement;
}
const scene=(elements:NativeElement[]=[]):SceneContent=>({elements,appState:{},files:{}});
const content=scene([element('a'),element('b')]);
const issue=(extra:Record<string,unknown>={})=>({type:'shape_overlap',severity:'warning',message:'untrusted CLI text',elementIds:['a','b'],...extra});
const output=(issues:unknown[],total=issues.length)=>JSON.stringify({issues,total});

test('executes pinned local CLI and returns a clean empty-scene diagnostic',async()=>{
 await expect(checkLayout(scene())).resolves.toEqual({issues:[],total:0,truncated:false});
});
test('reports a real overlap from the pinned CLI with native element IDs',async()=>{
 const text=element('label',{type:'text',x:25,y:25,width:80,height:30,fontSize:20,fontFamily:1,text:'Overlap',textAlign:'left',verticalAlign:'top',containerId:null,originalText:'Overlap',autoResize:false,lineHeight:1.25});
 const result=await checkLayout(scene([element('a'),element('b',{x:65,y:40}),text]));
 expect(result.total).toBeGreaterThan(0);
 expect(result.issues.every(issue=>issue.elementIds.every(id=>['a','b','label'].includes(id)))).toBe(true);
});
test.each([0,101,1.5,NaN])('rejects invalid maxIssues %s',async maxIssues=>{
 await expect(checkLayout(content,{maxIssues})).rejects.toMatchObject({code:'LAYOUT_INVALID_INPUT'});
});
test('rejects unknown and deleted frames',async()=>{
 await expect(checkLayout(content,{frameId:'absent'})).rejects.toMatchObject({code:'LAYOUT_FRAME_NOT_FOUND'});
 await expect(checkLayout(scene([element('f',{type:'frame',name:null,isDeleted:true})]),{frameId:'f'})).rejects.toMatchObject({code:'LAYOUT_FRAME_NOT_FOUND'});
});
test('rejects image metadata instead of claiming image-layout coverage',async()=>{
 const image=element('image',{type:'image',fileId:null,status:'pending',scale:[1,1],crop:null});
 await expect(checkLayout(scene([image]))).rejects.toMatchObject({code:'LAYOUT_ASSETS_UNSUPPORTED'});
});
test('enforces input element and byte ceilings before execution',async()=>{
 await expect(checkLayout(scene(Array.from({length:5001},(_,i)=>element(`e${i}`))))).rejects.toMatchObject({code:'LAYOUT_LIMIT'});
 await expect(checkLayout(scene([element('a',{customData:{note:'x'.repeat(LAYOUT_LIMITS.sceneBytes)}})]))).rejects.toMatchObject({code:'LAYOUT_LIMIT'});
});
test('does not invoke accessors or accept invalid native content',async()=>{
 let touched=false;
 await expect(checkLayout(Object.defineProperty({},'elements',{get(){touched=true;return [];}}) as SceneContent)).rejects.toMatchObject({code:'LAYOUT_INVALID_INPUT'});
 expect(touched).toBe(false);
 await expect(checkLayout(scene([element('a'),element('a')]))).rejects.toMatchObject({code:'LAYOUT_INVALID_INPUT'});
});
test('accepts strict exit 1 with validated findings and returns camelCase IDs only',()=>{
 const result=decodeLayoutCheckResult(output([issue({debug:'secret'})]),1,content);
 expect(result).toEqual({issues:[{type:'shape_overlap',severity:'warning',message:'Shapes partially overlap.',elementIds:['a','b']}],total:1,truncated:false});
 expect(JSON.stringify(result)).not.toMatch(/secret|untrusted/);
});
test('accepts exit 0 with no findings',()=>{
 expect(decodeLayoutCheckResult(output([]),0,content)).toEqual({issues:[],total:0,truncated:false});
});
test('preserves total and marks bounded findings as truncated',()=>{
 expect(decodeLayoutCheckResult(output([issue(),issue()],3),1,content,{maxIssues:1})).toMatchObject({total:3,truncated:true,issues:[issue({message:'Shapes partially overlap.'})]});
});
test.each([
 ['bad JSON','{',0],['unexpected exit',output([issue()]),2],['signal exit',output([]),null],
 ['empty strict exit',output([],1),1],['inconsistent strict exit',output([issue()]),0],
 ['invalid total',output([issue()],0),1],['fractional total',output([],0.5),0],
 ['unknown ID',output([issue({elementIds:['a','absent']})]),1],
 ['snake case IDs',output([{type:'shape_overlap',severity:'warning',message:'x',element_ids:['a']}]),1],
 ['invalid severity',output([issue({severity:'info'})]),1],['unknown type',output([issue({type:'unknown'})]),1],
 ['incomplete check',output([issue({type:'check_incomplete'})]),1],
 ['missing message',output([issue({message:null})]),1],['duplicate IDs',output([issue({elementIds:['a','a']})]),1],
 ['missing IDs',output([issue({elementIds:[]})]),1],
] as const)('rejects %s',(_name,raw,exit)=>{
 expect(()=>decodeLayoutCheckResult(raw,exit,content)).toThrow(expect.objectContaining({code:'LAYOUT_FAILED'}));
});
test('rejects deleted and out-of-frame IDs including records beyond maxIssues',()=>{
 const framed=scene([element('f',{type:'frame',name:null}),element('a',{frameId:'f'}),element('b'),element('dead',{isDeleted:true})]);
 for(const elementIds of [['a','b'],['a','dead']]){
  expect(()=>decodeLayoutCheckResult(output([issue({elementIds:['a']}),issue({elementIds})]),1,framed,{frameId:'f',maxIssues:1})).toThrow(expect.objectContaining({code:'LAYOUT_FAILED'}));
 }
});
test('rejects ambiguous nested frame selection',async()=>{
 const nested=scene([element('f',{type:'frame',name:null}),element('g',{type:'frame',name:null,frameId:'f'})]);
 await expect(checkLayout(nested,{frameId:'f'})).rejects.toMatchObject({code:'LAYOUT_SCOPE_UNSUPPORTED'});
});
test('rejects oversized output before JSON parsing',()=>{
 expect(()=>decodeLayoutCheckResult(' '.repeat(LAYOUT_LIMITS.outputBytes+1),0,content)).toThrow(expect.objectContaining({code:'LAYOUT_LIMIT'}));
});
