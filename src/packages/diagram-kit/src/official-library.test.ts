import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {validateLibrary} from './library.js';
import {normalizeOfficialLibraryItem,OfficialLibraryError,OFFICIAL_NETWORK_ITEMS,OFFICIAL_NETWORK_SOURCE_SHA256} from './official-library.js';

const sourceBytes=readFileSync(new URL('../fixtures/official-catalog/network-elements.excalidrawlib',import.meta.url));
const source=JSON.parse(sourceBytes.toString('utf8'));
const byName=(name:string)=>OFFICIAL_NETWORK_ITEMS.find(item=>item.name===name)!;

describe('pinned official library adapter',()=>{
 it('pins the upstream bytes and enumerates unsupported siblings',()=>{
  expect(createHash('sha256').update(sourceBytes).digest('hex')).toBe(OFFICIAL_NETWORK_SOURCE_SHA256);
  expect(OFFICIAL_NETWORK_ITEMS.map(item=>item.name)).toEqual(['Switch','Edge','Load Balancer','Firewall','Router']);
  expect(OFFICIAL_NETWORK_ITEMS.filter(item=>item.compatible).map(item=>item.name)).toEqual(['Switch','Firewall','Router']);
 });
 it.each(['Switch','Firewall','Router'])('normalizes %s with original IDs and geometry',name=>{
  const result=normalizeOfficialLibraryItem(source,byName(name).nativeItemId);
  expect(validateLibrary(result)).toEqual(result);
  const original=source.libraryItems.find((item:any)=>item.name===name);
  expect(result.libraryItems[0].elements.map(element=>element.id)).toEqual(original.elements.map((element:any)=>element.id));
  for(let i=0;i<original.elements.length;i++){
   const before=original.elements[i],after=result.libraryItems[0].elements[i] as any;
   expect([after.x,after.y,after.width,after.height,after.angle,after.groupIds]).toEqual([before.x,before.y,before.width,before.height,before.angle,before.groupIds]);
   expect(after.roundness).toEqual(before.strokeSharpness==='round'?(before.type==='line'||before.type==='arrow'?{type:2}:{type:1}):null);
  }
 });
 it('keeps Router binding reciprocal',()=>{
  const elements=normalizeOfficialLibraryItem(source,byName('Router').nativeItemId).libraryItems[0].elements as any[];
  const ellipse=elements.find(element=>element.id==='UW2qKgb7WOiQOUX5bYnKP');
  const arrow=elements.find(element=>element.id==='yTs6ddIVGKJjZyTeXa8bA');
  expect(ellipse.boundElements).toEqual([{id:arrow.id,type:'arrow'}]);
  expect(arrow.startBinding.elementId).toBe(ellipse.id);
 });
 it('rejects an arrow binding whose target omits the reverse reference',()=>{
  const changed=structuredClone(source);
  const ellipse=changed.libraryItems[4].elements.find((element:any)=>element.id==='UW2qKgb7WOiQOUX5bYnKP');
  ellipse.boundElementIds=null;
  try{normalizeOfficialLibraryItem(changed,byName('Router').nativeItemId);throw new Error('expected rejection');}
  catch(error){expect((error as OfficialLibraryError).code).toBe('INVALID_BINDING');}
 });
 it.each([['Edge','INVALID_BINDING'],['Load Balancer','DANGLING_REFERENCE']])('rejects %s with stable reason', (name,code)=>{
  expect(()=>normalizeOfficialLibraryItem(source,byName(name).nativeItemId)).toThrowError(OfficialLibraryError);
  try{normalizeOfficialLibraryItem(source,byName(name).nativeItemId);}catch(error){expect((error as OfficialLibraryError).code).toBe(code);}
 });
 it('rejects an image-backed wrapper and a malformed selected item without changing valid siblings',()=>{
  const id=byName('Router').nativeItemId;
  const image=structuredClone(source);
  image.libraryItems[4].elements[0].type='image';
  image.libraryItems[4].elements[0].fileId='fixture-preview';
  image.libraryItems[4].files={'fixture-preview':{mimeType:'image/png',dataURL:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4////fwAJ+wP9wTQ0WQAAAABJRU5ErkJggg=='}};
  expect(()=>normalizeOfficialLibraryItem(image,id)).toThrowError(expect.objectContaining({code:'UNSUPPORTED_ASSET',itemId:id}));
  expect(validateLibrary(normalizeOfficialLibraryItem(image,byName('Switch').nativeItemId))).toBeDefined();
  const malformed=structuredClone(source);
  malformed.libraryItems[4].elements[0].surprise=true;
  expect(()=>normalizeOfficialLibraryItem(malformed,id)).toThrowError(expect.objectContaining({code:'INVALID_ITEM',itemId:id}));
  expect(validateLibrary(normalizeOfficialLibraryItem(malformed,byName('Switch').nativeItemId))).toBeDefined();
 });
 it('rejects version-one and oversized source',()=>{
  const id=byName('Router').nativeItemId;
  expect(()=>normalizeOfficialLibraryItem({...source,version:1},id)).toThrowError(OfficialLibraryError);
  expect(()=>normalizeOfficialLibraryItem({...source,libraryItems:Array(501).fill(source.libraryItems[0])},id)).toThrowError(OfficialLibraryError);
 });
});
