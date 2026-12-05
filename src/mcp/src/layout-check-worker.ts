import {assertSerializable, validateSceneContent, type SceneContent} from '@collab/contracts';

export const LAYOUT_LIMITS=Object.freeze({sceneBytes:256*1024,elements:500,outputBytes:256*1024,defaultIssues:50,maxIssues:100});
export type LayoutCheckOptions={frameId?:string;maxIssues?:number};
export type LayoutIssue={type:string;severity:'warning'|'error';message:string;elementIds:string[]};
export type LayoutCheckResult={issues:LayoutIssue[];total:number;truncated:boolean};
export type LayoutCheckErrorCode='LAYOUT_INVALID_INPUT'|'LAYOUT_LIMIT'|'LAYOUT_FRAME_NOT_FOUND'|'LAYOUT_SCOPE_UNSUPPORTED'|'LAYOUT_ASSETS_UNSUPPORTED'|'LAYOUT_UNSUPPORTED'|'LAYOUT_FAILED';
export class LayoutCheckError extends Error {
 constructor(readonly code:LayoutCheckErrorCode,message:string){super(message);this.name='LayoutCheckError';}
}

// Fixed messages prevent CLI diagnostics from disclosing labels, unrelated IDs,
// local paths or terminal/markup payloads. Types are from CLI 1.3.0 layout.js.
const ISSUE_MESSAGES:Readonly<Record<string,string>>=Object.freeze({
 arrow_crossing:'Arrows cross.',arrow_detour:'An arrow takes a detour.',
 arrow_inside_bound_shape:'An arrow is inside a bound shape.',arrow_overlap:'Arrows overlap.',
 arrow_through_shape:'An arrow passes through a shape.',diagram_aspect:'Review diagram proportions.',
 label_overlap:'Labels overlap.',line_through_text:'A line passes through text.',
 missing_glyphs:'A font is missing required characters.',not_in_frame:'An element extends outside its frame.',
 preexisting_issues:'The scene contains preexisting layout issues.',shape_overlap:'Shapes partially overlap.',
 text_overflow:'Text extends beyond its container.',text_overlap:'Text overlaps another element.',
 tight_text:'Text has insufficient space.',unbound_arrow_end:'An arrow endpoint is unbound.',word_break:'Review text wrapping.',
});
function fail(code:LayoutCheckErrorCode,message:string):never{throw new LayoutCheckError(code,message);}
function record(value:unknown):value is Record<string,unknown>{return value!==null&&typeof value==='object'&&!Array.isArray(value);}

function prepare(content:SceneContent,options:LayoutCheckOptions){
 try{
  if(!record(options)||![Object.prototype,null].includes(Object.getPrototypeOf(options)))throw new Error();
  for(const descriptor of Object.values(Object.getOwnPropertyDescriptors(options))){
   if(descriptor.get||descriptor.set)throw new Error();
   if(descriptor.value!==undefined)assertSerializable(descriptor.value);
  }
 }catch{fail('LAYOUT_INVALID_INPUT','Invalid layout options.');}
 if(!record(options)||Object.keys(options).some(key=>!['frameId','maxIssues'].includes(key))||
  (options.maxIssues!==undefined&&(!Number.isInteger(options.maxIssues)||options.maxIssues<1||options.maxIssues>LAYOUT_LIMITS.maxIssues))||
  (options.frameId!==undefined&&(typeof options.frameId!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(options.frameId))))fail('LAYOUT_INVALID_INPUT','Invalid layout options.');
 try{assertSerializable(content);}catch{fail('LAYOUT_INVALID_INPUT','Invalid native scene content.');}
 if(Buffer.byteLength(JSON.stringify(content),'utf8')>LAYOUT_LIMITS.sceneBytes||
  (Array.isArray(content?.elements)&&content.elements.length>LAYOUT_LIMITS.elements))fail('LAYOUT_LIMIT','Layout checking accepts at most 500 elements and 256 KiB of scene content.');
 let validated:SceneContent;
 try{validated=validateSceneContent(content);}catch{fail('LAYOUT_INVALID_INPUT','Invalid native scene content.');}
 const live=validated.elements.filter(element=>!element.isDeleted);
 const {frameId}=options;
 if(frameId!==undefined){
  const frame=live.find(element=>element.id===frameId);
  if(frame?.type!=='frame')fail('LAYOUT_FRAME_NOT_FOUND','The requested live native frame was not found.');
  if(frame.frameId||live.some(element=>element.frameId===frameId&&['frame','magicframe'].includes(element.type)))fail('LAYOUT_SCOPE_UNSUPPORTED','Nested frame diagnostics are not yet supported.');
 }
 // Metadata is not image bytes. Reject the whole scene, including image elements
 // outside the selected frame, rather than silently reporting partial coverage.
 if(live.some(element=>element.type==='image'))fail('LAYOUT_ASSETS_UNSUPPORTED','Image layout checking requires resolved assets and is not supported.');
 const ids=new Set(live.filter(element=>frameId===undefined||element.id===frameId||element.frameId===frameId).map(element=>element.id));
 if(frameId!==undefined)for(const element of live)if(element.type==='text'&&element.containerId&&ids.has(element.containerId))ids.add(element.id);
 return {ids,maxIssues:options.maxIssues??LAYOUT_LIMITS.defaultIssues};
}

/**
 * Fail-closed boundary for the planned account-free CLI 1.3.0 worker.
 * No subprocess, temporary file, network access or durable scene write occurs.
 *
 * BLOCKED: CLI owns browser startup and its Node font loader can fetch remotely.
 * No reviewed OS/container network + resource sandbox or complete offline font
 * policy is provisioned here. `--fonts-url none` changes text metrics and is not
 * approved production font coverage. Do not replace this error with npx or the
 * existing renderer: neither establishes the required CLI isolation contract.
 * Parent owns runtime provisioning, authority/revision checks and documentation.
 */
export async function checkLayout(content:SceneContent,options?:{frameId?:string;maxIssues?:number}):Promise<LayoutCheckResult>{
 prepare(content,options??{});
 return fail('LAYOUT_UNSUPPORTED','CLI 1.3.0 layout execution requires a reviewed offline network/resource sandbox and font policy; no CLI was run.');
}

/** Decode captured CLI 1.3.0 output only; this never executes the CLI. */
export function decodeLayoutCheckResult(stdout:string,exitCode:number|null,content:SceneContent,options:LayoutCheckOptions={}):LayoutCheckResult{
 const {ids,maxIssues}=prepare(content,options);
 if(typeof stdout!=='string')fail('LAYOUT_FAILED','Invalid layout checker output.');
 if(Buffer.byteLength(stdout,'utf8')>LAYOUT_LIMITS.outputBytes)fail('LAYOUT_LIMIT','Layout checker output exceeds 256 KiB.');
 if(exitCode!==0&&exitCode!==1)fail('LAYOUT_FAILED','Layout checker process failed.');
 let parsed:unknown;
 try{parsed=JSON.parse(stdout);}catch{fail('LAYOUT_FAILED','Invalid layout checker JSON.');}
 if(!record(parsed)||!Array.isArray(parsed.issues)||!Number.isSafeInteger(parsed.total)||
  (parsed.total as number)<parsed.issues.length)fail('LAYOUT_FAILED','Invalid layout checker result.');
 const issues:LayoutIssue[]=parsed.issues.map((value:unknown)=>{
  if(!record(value)||typeof value.type!=='string'||!Object.hasOwn(ISSUE_MESSAGES,value.type)||
   !['warning','error'].includes(value.severity as string)||typeof value.message!=='string'||
   !Array.isArray(value.elementIds)||value.elementIds.length===0||value.elementIds.length>LAYOUT_LIMITS.elements||
   value.elementIds.some(id=>typeof id!=='string'||!ids.has(id))||new Set(value.elementIds).size!==value.elementIds.length)fail('LAYOUT_FAILED','Invalid or out-of-scope layout issue.');
  return {type:value.type,severity:value.severity as LayoutIssue['severity'],message:ISSUE_MESSAGES[value.type],elementIds:[...value.elementIds] as string[]};
 });
 if((exitCode===1&&issues.length===0)||(exitCode===0&&(issues.length>0||parsed.total!==0)))fail('LAYOUT_FAILED','Layout checker exit status contradicts its findings.');
 const result={issues:issues.slice(0,maxIssues),total:parsed.total as number,truncated:(parsed.total as number)>Math.min(issues.length,maxIssues)};
 if(Buffer.byteLength(JSON.stringify(result),'utf8')>LAYOUT_LIMITS.outputBytes)fail('LAYOUT_LIMIT','Normalized layout result exceeds 256 KiB.');
 return result;
}
