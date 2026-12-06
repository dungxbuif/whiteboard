import {z} from 'zod';
import type {Tool} from '@modelcontextprotocol/sdk/types.js';
import type {GoClient} from './go-client.js';
import {nativeElementSchema,sceneAppStateSchema,assetReferenceSchema} from '@collab/contracts';
import {AccessError} from './auth.js';
import {agentScenePath,mutationResult,submitMutation} from './mutation-client.js';
export const elementResourcePrefix='whiteboard://elements/';
const frameChildExampleResource=elementResourcePrefix+'frame-child-example';
const maxNativeElementsPerBatch=100;
const maxAssetReferencesPerBatch=10;
export const sceneRefSchema=z.object({workspaceId:z.uuid(),sceneId:z.uuid()}).strict();
export const sequenceSchema=z.string().regex(/^(0|[1-9][0-9]*)$/).refine(v=>BigInt(v)<=9223372036854775807n);
export const mutationFields={sceneRef:sceneRefSchema,requestId:z.string().regex(/^[\x20-\x7e]{1,128}$/),expectedSequence:sequenceSchema};
const elementId=z.string().regex(/^[A-Za-z0-9_-]{1,256}$/);
export const sceneSchemas={
 add_elements:z.object({...mutationFields,elements:z.array(nativeElementSchema).min(1).max(maxNativeElementsPerBatch),files:z.record(elementId,assetReferenceSchema).refine(files=>Object.keys(files).length<=maxAssetReferencesPerBatch,'At most 10 file references').refine(files=>Object.entries(files).every(([id,file])=>id===file.id),'File key must match reference id').optional()}).strict(),
 patch_elements:z.object({...mutationFields,patches:z.array(z.object({id:elementId,fields:z.record(z.string(),z.unknown())}).strict()).min(1).max(500)}).strict(),
 delete_elements:z.object({...mutationFields,ids:z.array(elementId).min(1).max(500)}).strict(),
 reorder_presentation:z.object({...mutationFields,frameIds:z.array(elementId).max(1000).refine(ids=>new Set(ids).size===ids.length,'Duplicate frame ID')}).strict(),
 reorder_elements:z.object({...mutationFields,elementIds:z.array(elementId).min(1).refine(ids=>new Set(ids).size===ids.length,'Duplicate element ID')}).strict(),
 move_element:z.object({...mutationFields,elementId,position:z.enum(['front','back','before','after']),anchorId:elementId.optional()}).strict().superRefine((value,ctx)=>{if((value.position==='before'||value.position==='after')!==Boolean(value.anchorId))ctx.addIssue({code:'custom',message:'anchorId is required only for before/after'});}),
 set_canvas_settings:z.object({...mutationFields,settings:sceneAppStateSchema.refine(settings=>Object.keys(settings).length>0,'At least one setting is required')}).strict(),
 get_scene_activity:z.object({sceneRef:sceneRefSchema,cursor:sequenceSchema.default('0'),limit:z.number().int().min(1).max(50).default(50)}).strict(),
 search_scene_content:z.object({sceneRef:sceneRefSchema,query:z.string().trim().min(1).max(200).optional(),types:z.array(z.enum(['rectangle','diamond','ellipse','text','line','arrow','freedraw','image','frame','magicframe'])).min(1).max(10).optional(),frameId:elementId.optional(),cursor:z.string().max(2048).optional(),limit:z.number().int().min(1).max(50).default(25)}).strict().refine(value=>value.query!==undefined||value.types!==undefined||value.frameId!==undefined,{message:'Provide text, type or frame locator'}),
};
export const sceneTools:Tool[]=Object.entries(sceneSchemas).map(([name,schema])=>({name,description:name==='add_elements'?'Add complete native elements at an exact durable sequence using scene:write. Optional files registers up to 10 verified asset references atomically; each map key must match reference.id and an image fileId. Finalize uploads first; supply assetId and metadata only, never base64 or data URLs. Retain requestId and arguments on uncertain retries.':name==='get_scene_activity'?'Read bounded redacted committed activity. Requires scene:read.':name==='search_scene_content'?'Find text, type or direct frame members in a scene beyond get_scene size limits. Requires scene:read. Cursor is revision bound; retry from the first page after CONFLICT.':name==='reorder_presentation'?'Set the complete saved slide order using all live frame IDs, exactly once each. Requires scene:write and an exact durable sequence. This does not control a live presentation.':name==='reorder_elements'?'Set the complete back-to-front native draw order using every canonical element ID exactly once, including deleted IDs. Requires scene:write and an exact durable sequence. Bound text must remain immediately after its container, with no unrelated element between.':name==='move_element'?'Move one live element or container block to front, back, before or after another sibling in native draw order. Requires scene:write and an exact durable sequence. Use IDs from search_scene_content for large scenes. Bound text and frame descendants move with their container.':name==='set_canvas_settings'?'Patch durable canvas background, grid or shared theme. Requires scene:write and an exact durable sequence; omitted settings stay unchanged.':'Apply targeted changes with an exact durable sequence. Requires scene:write; read is independent. Retain requestId and arguments on uncertain retries.',inputSchema:z.toJSONSchema(schema) as Tool['inputSchema'],annotations:{readOnlyHint:name==='get_scene_activity'||name==='search_scene_content',destructiveHint:name==='patch_elements'||name==='delete_elements'||name==='reorder_elements'||name==='move_element'||name==='set_canvas_settings',idempotentHint:true,openWorldHint:false}}));
export async function callSceneTool(name:string,args:Record<string,unknown>,api:GoClient):Promise<Record<string,unknown>|undefined>{
 if(name==='search_scene_content'){
  const a=sceneSchemas.search_scene_content.parse(args);
  const params=new URLSearchParams();
  if(a.query!==undefined)params.set('query',a.query);
  for(const type of a.types??[])params.append('type',type);
  if(a.frameId!==undefined)params.set('frameId',a.frameId);
  if(a.cursor!==undefined)params.set('cursor',a.cursor);
  params.set('limit',String(a.limit));
  return api.request(agentScenePath(a.sceneRef)+'/content-search?'+params.toString());
 }
 if(name==='get_scene_activity'){const a=sceneSchemas.get_scene_activity.parse(args);return api.request(agentScenePath(a.sceneRef)+`/activity?cursor=${a.cursor}&limit=${a.limit}`);}
 if(name==='add_elements'){const a=sceneSchemas.add_elements.parse(args);const receipt=await submitMutation(api,{...a.sceneRef,requestId:a.requestId,expectedSequence:a.expectedSequence,commands:[{op:'add',elements:a.elements,...(a.files===undefined?{}:{files:a.files})}]},name);return mutationResult(api,a.sceneRef,receipt,a.elements.map(element=>element.id));}
 if(name==='patch_elements'){const a=sceneSchemas.patch_elements.parse(args);const receipt=await submitMutation(api,{...a.sceneRef,requestId:a.requestId,expectedSequence:a.expectedSequence,commands:[{op:'patch',patches:a.patches}]},name);return mutationResult(api,a.sceneRef,receipt);}
 if(name==='delete_elements'){const a=sceneSchemas.delete_elements.parse(args);const receipt=await submitMutation(api,{...a.sceneRef,requestId:a.requestId,expectedSequence:a.expectedSequence,commands:[{op:'delete',ids:a.ids}]},name);return mutationResult(api,a.sceneRef,receipt);}
 if(name==='reorder_presentation'){const a=sceneSchemas.reorder_presentation.parse(args);const receipt=await submitMutation(api,{...a.sceneRef,requestId:a.requestId,expectedSequence:a.expectedSequence,commands:[{op:'presentation-order',frameIds:a.frameIds}]},name);return mutationResult(api,a.sceneRef,receipt);}
 if(name==='reorder_elements'){const a=sceneSchemas.reorder_elements.parse(args);const receipt=await submitMutation(api,{...a.sceneRef,requestId:a.requestId,expectedSequence:a.expectedSequence,commands:[{op:'element-order',elementIds:a.elementIds}]},name);return mutationResult(api,a.sceneRef,receipt);}
 if(name==='move_element'){const a=sceneSchemas.move_element.parse(args);const receipt=await submitMutation(api,{...a.sceneRef,requestId:a.requestId,expectedSequence:a.expectedSequence,commands:[{op:'element-move',elementId:a.elementId,position:a.position,...(a.anchorId?{anchorId:a.anchorId}:{})}]},name);return mutationResult(api,a.sceneRef,receipt);}
 if(name==='set_canvas_settings'){const a=sceneSchemas.set_canvas_settings.parse(args);const receipt=await submitMutation(api,{...a.sceneRef,requestId:a.requestId,expectedSequence:a.expectedSequence,commands:[{op:'canvas-settings',settings:a.settings}]},name);return mutationResult(api,a.sceneRef,receipt);}
}
const elementSchemas=nativeElementSchema.options.map(schema=>({type:schema.shape.type.value,schema}));
export function elementResources(){return [...elementSchemas.map(({type})=>({uri:elementResourcePrefix+type,name:`Native ${type} element schema`,mimeType:'application/json'})),{uri:frameChildExampleResource,name:'Frame with child example',mimeType:'application/json'}];}
export function readElementResource(uri:string):unknown{
 if(uri===frameChildExampleResource){
  const base={x:0,y:0,width:400,height:300,angle:0,strokeColor:'#111111',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:1,strokeStyle:'solid',roughness:1,opacity:100,groupIds:[],roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,boundElements:null,updated:1,link:null,locked:false};
  return {description:'Complete native elements for one atomic add_elements call. Supply your own unique IDs, sceneRef, requestId and expectedSequence.',elements:[{...base,type:'rectangle',id:'shape-1',frameId:'slide-1',x:40,y:40,width:100,height:80},{...base,type:'frame',id:'slide-1',name:'Slide 1',frameId:null}],schemaUris:[elementResourcePrefix+'frame',elementResourcePrefix+'rectangle']};
 }
 const type=uri.startsWith(elementResourcePrefix)?uri.slice(elementResourcePrefix.length):'';
 const match=elementSchemas.find(item=>item.type===type);if(!match)throw new AccessError(404,'NOT_FOUND');
 return z.toJSONSchema(match.schema);
}
