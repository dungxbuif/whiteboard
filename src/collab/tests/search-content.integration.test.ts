import {afterEach,expect,it} from 'vitest';
import {Persistence} from '../src/persistence.js';
import {fixture,grantSecret,rectangle,signed} from './fixture.js';
import {performance} from 'node:perf_hooks';

const cleanup:(()=>Promise<void>)[]=[];
afterEach(async()=>{for(const close of cleanup.splice(0))await close();});

it('searches a 600-element durable scene with a read decision and revisioned pages',async()=>{
 const f=await fixture();cleanup.push(f.close);
 const elements=Array.from({length:600},(_,index)=>rectangle('shape-'+index));
 await f.pool.query('UPDATE scenes SET content=$2 WHERE id=$1',[f.ref.sceneId,JSON.stringify({elements,appState:{},files:{}})]);
 const store=new Persistence(f.pool,f.authority,{promoteV2:true});
 await store.read(f.ref,f.principal);
 await expect(store.readProjection(await signed(await f.authority.decide('fixture',f.ref,'scene:read','projection',new Uint8Array()),grantSecret),f.ref)).rejects.toMatchObject({code:'PROJECTION_TOO_LARGE'});
 const grant=await signed(await f.authority.decide('fixture',f.ref,'scene:read','search',new Uint8Array()),grantSecret);
 const first=await (store as any).searchContent(grant,f.ref,{types:['rectangle'],limit:50});
 expect(first.items).toHaveLength(50);
 expect(first.items[0].element.id).toBe('shape-0');
 const second=await (store as any).searchContent(grant,f.ref,{types:['rectangle'],limit:50,cursor:first.nextCursor});
 expect(second.items[0].element.id).toBe('shape-50');
 expect(second.sequence).toBe(first.sequence);
});

it('keeps a 30k-element search and a competing scene writer within the lock deadline',async()=>{
 const f=await fixture();cleanup.push(f.close);
 const elements=Array.from({length:30000},(_,index)=>rectangle('shape-'+index));
 await f.pool.query('UPDATE scenes SET content=$2 WHERE id=$1',[f.ref.sceneId,JSON.stringify({elements,appState:{},files:{}})]);
 const store=new Persistence(f.pool,f.authority,{promoteV2:true});
 const seeded=await store.read(f.ref,f.principal);seeded.doc.destroy();
 const grant=await signed(await f.authority.decide('fixture',f.ref,'scene:read','search-large',new Uint8Array()),grantSecret);
 const started=performance.now();
 const search=store.searchContent(grant,f.ref,{types:['text'],limit:50});
 const writerStarted=performance.now();
 const writer=f.pool.query<{writer_db_ms:number}>(`WITH delay AS MATERIALIZED (SELECT pg_sleep(0.05)), before_lock AS MATERIALIZED (SELECT clock_timestamp() AS started FROM delay), updated AS (UPDATE scenes SET title=$2 FROM before_lock WHERE id=$1 RETURNING before_lock.started) SELECT EXTRACT(EPOCH FROM (clock_timestamp()-started))*1000 AS writer_db_ms FROM updated`,[f.ref.sceneId,'Writer completed']).then(result=>({wallMs:performance.now()-writerStarted,dbMs:Number(result.rows[0].writer_db_ms)}));
 const [page,writerTiming]=await Promise.all([search,writer]);
 const elapsed=performance.now()-started;
 expect(page.items).toEqual([]);
 expect((await f.pool.query('SELECT title FROM scenes WHERE id=$1',[f.ref.sceneId])).rows[0].title).toBe('Writer completed');
 expect(elapsed).toBeLessThan(3000);
 expect(writerTiming.dbMs).toBeGreaterThan(20);
 expect(writerTiming.wallMs).toBeLessThan(3000);
},10000);

it('moves one element in a 30k scene with a bounded command and durable order',async()=>{
 const f=await fixture();cleanup.push(f.close);
 const elements=Array.from({length:30000},(_,index)=>rectangle('shape-'+index));
 await f.pool.query('UPDATE scenes SET content=$2 WHERE id=$1',[f.ref.sceneId,JSON.stringify({elements,appState:{},files:{}})]);
 const store=new Persistence(f.pool,f.authority,{promoteV2:true});
 const seeded=await store.read(f.ref,f.principal);seeded.doc.destroy();
 await expect(store.readProjection(await signed(await f.authority.decide(f.principal.roomToken,f.ref,'scene:read','large-projection',new Uint8Array()),grantSecret),f.ref)).rejects.toMatchObject({code:'PROJECTION_TOO_LARGE'});
 const beforeSearch=await signed(await f.authority.decide(f.principal.roomToken,f.ref,'scene:read','large-search-before',new Uint8Array()),grantSecret);
 expect((await store.searchContent(beforeSearch,f.ref,{types:['rectangle'],limit:1})).items[0].element.id).toBe('shape-0');
 const requestId='large-relative-move';
 const bytes=Buffer.from(JSON.stringify({...f.ref,requestId,expectedSequence:'0',commands:[{op:'element-move',elementId:'shape-0',position:'front'}]}));
 expect(bytes.byteLength).toBeLessThan(1024);
 const decision=await f.authority.decide(f.principal.roomToken,f.ref,'scene:command',requestId,bytes,'0');
 const grant=await signed(decision,grantSecret);
 const started=performance.now();
 const receipt=await store.applyCommands(grant,bytes);
 expect(receipt.sequence).toBe('1');
 expect(performance.now()-started).toBeLessThan(10000);
 expect(await store.applyCommands(grant,bytes)).toEqual(receipt);
 const restored=await store.read(f.ref,f.principal);
 expect(restored.content.elements).toHaveLength(30000);
 expect(restored.content.elements.at(-1)?.id).toBe('shape-0');
 expect(restored.content.elements[0].id).toBe('shape-1');
 restored.doc.destroy();
 const afterSearch=await signed(await f.authority.decide(f.principal.roomToken,f.ref,'scene:read','large-search-after',new Uint8Array()),grantSecret);
 expect((await store.searchContent(afterSearch,f.ref,{types:['rectangle'],limit:1})).items[0].element.id).toBe('shape-1');
},30000);
