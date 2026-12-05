import {z} from 'zod';
import type {Tool} from '@modelcontextprotocol/sdk/types.js';
import {chartSchema,compileChart,ChartCompilerError,tableSchema,compileTable,TableError} from '@collab/diagram-kit';
import {mutationFields} from './scene-tools.js';
import {mutationResult,submitMutation} from './mutation-client.js';
import {AccessError} from './auth.js';
import type {GoClient} from './go-client.js';

export const generatedSchemas={
 create_chart:z.strictObject({...mutationFields,chart:chartSchema,replaceModified:z.boolean().default(false),dryRun:z.boolean().default(false)}),
 create_table:z.strictObject({...mutationFields,table:tableSchema,replaceModified:z.boolean().default(false),dryRun:z.boolean().default(false)}),
};
export const generatedTools:Tool[]=Object.entries(generatedSchemas).map(([name,schema])=>({
 name,description:`Create or replace an editable native ${name==='create_chart'?'chart':'table'} in one durable command. Requires scene:write. Read current sequence before replacement; use replaceModified only after inspecting manual edits.`,
 inputSchema:z.toJSONSchema(schema) as Tool['inputSchema'],
 annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
}));
export async function callGeneratedTool(name:string,args:Record<string,unknown>,api:GoClient):Promise<Record<string,unknown>|undefined>{
 try{
  if(name==='create_chart'){
   const a=generatedSchemas.create_chart.parse(args),compiled=compileChart(a.chart),createdIds=compiled.elements.map(element=>element.id);
   if(a.dryRun)return {dryRun:true,objectId:a.chart.objectId,bounds:compiled.bounds,createdIds,warnings:compiled.warnings};
   const receipt=await submitMutation(api,{...a.sceneRef,requestId:a.requestId,expectedSequence:a.expectedSequence,commands:[{op:'generated',objectId:a.chart.objectId,kind:'chart',source:a.chart,frameId:a.chart.frameId,elements:compiled.elements,replaceModified:a.replaceModified}]},name);
   return {...mutationResult(api,a.sceneRef,receipt,createdIds,compiled.warnings),objectId:a.chart.objectId,bounds:compiled.bounds};
  }
  if(name==='create_table'){
   const a=generatedSchemas.create_table.parse(args),compiled=compileTable(a.table),createdIds=compiled.elements.map(element=>element.id);
   if(a.dryRun)return {dryRun:true,objectId:a.table.objectId,bounds:compiled.bounds,createdIds,cells:compiled.cells,warnings:compiled.warnings};
   const receipt=await submitMutation(api,{...a.sceneRef,requestId:a.requestId,expectedSequence:a.expectedSequence,commands:[{op:'generated',objectId:a.table.objectId,kind:'table',source:a.table,frameId:a.table.frameId??null,elements:compiled.elements,replaceModified:a.replaceModified}]},name);
   return {...mutationResult(api,a.sceneRef,receipt,createdIds,compiled.warnings),objectId:a.table.objectId,bounds:compiled.bounds,cells:compiled.cells};
  }
 }catch(error){
  if(error instanceof ChartCompilerError)throw new AccessError(error.code==='CHART_LIMIT'?413:400,error.code);
  if(error instanceof TableError)throw new AccessError(error.code==='TABLE_LIMIT_EXCEEDED'?413:400,error.code);
  throw error;
 }
}
export const generatedResources=[{uri:'whiteboard://generated/chart/schema',name:'Native chart input schema',mimeType:'application/json'},{uri:'whiteboard://generated/table/schema',name:'Native table input schema',mimeType:'application/json'}];
export function readGeneratedResource(uri:string):unknown{
 if(uri==='whiteboard://generated/chart/schema')return z.toJSONSchema(chartSchema);
 if(uri==='whiteboard://generated/table/schema')return z.toJSONSchema(tableSchema);
 throw new AccessError(404,'NOT_FOUND');
}
