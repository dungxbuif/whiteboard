import {expect,it} from 'vitest';
import {validateSceneContent,type NativeElement} from './index.js';

const chartId='chart-1',elementId='chart-mark-1';
const shape={id:elementId,type:'rectangle',x:10,y:20,width:80,height:40,angle:0,strokeColor:'#111111',backgroundColor:'#aabbcc',fillStyle:'solid',strokeWidth:1,strokeStyle:'solid',roughness:1,opacity:100,groupIds:[],frameId:null,roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,boundElements:null,updated:1,link:null,locked:false,customData:{generatedObjectId:chartId,generatedKind:'chart'}} as NativeElement;
const record={kind:'chart',schemaVersion:1,source:{type:'column',categories:['A'],series:[{id:'s1',values:[1]}]},frameId:null,elementIds:[elementId],fingerprints:{[elementId]:'a'.repeat(64)}};
const content=()=>({elements:[structuredClone(shape)],appState:{},files:{},generatedObjects:{[chartId]:structuredClone(record)}});

it('retains a versioned native generated-object record with matching element identity',()=>{
 const validated=validateSceneContent(content());
 expect(validated.generatedObjects?.[chartId]).toEqual(record);
});

it('rejects missing, mismatched or unsafe generated-object references',()=>{
 const missing=content();missing.generatedObjects[chartId].elementIds=['absent'];
 expect(()=>validateSceneContent(missing)).toThrow();
 const foreign=content();foreign.elements[0].customData={generatedObjectId:'other',generatedKind:'chart'};
 expect(()=>validateSceneContent(foreign)).toThrow();
 const badHash=content();badHash.generatedObjects[chartId].fingerprints[elementId]='not-a-sha256';
 expect(()=>validateSceneContent(badHash)).toThrow();
 const unsafe=content();(unsafe.generatedObjects[chartId].source as Record<string,unknown>).password='secret';
 expect(()=>validateSceneContent(unsafe)).toThrow();
  expect(()=>validateSceneContent({elements:[shape],appState:{},files:{}})).toThrow(/Untracked generated element/);
});
