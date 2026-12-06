import {describe,test,expect} from 'vitest';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {createRenderContext,RENDER_ORIGIN} from '../src/render-sandbox.js';
import {fileURLToPath} from 'node:url';
import {RenderWorker} from '../src/render-worker.js';
import {compileMermaid,getDiagramTemplate,compileChart,compileTable} from '@collab/diagram-kit';
import {callDiagramTool} from '../src/diagram-tools.js';
import type {GoClient} from '../src/go-client.js';
describe('bounded native renderer',()=>{
 test('exports one native frame at its exact bounds',async()=>{
  const base={x:0,y:0,width:360,height:240,angle:0,strokeColor:'#111111',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:1,strokeStyle:'solid',roughness:1,opacity:100,groupIds:[],frameId:null,roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,boundElements:null,updated:1,link:null,locked:false};
  const scene={elements:[
   {...base,id:'frame-a',type:'frame',name:'FIRST FRAME'},
   {...base,id:'red-child',type:'rectangle',x:320,y:180,width:100,height:100,frameId:'frame-a',backgroundColor:'#ff0000'},
   {...base,id:'frame-b',type:'frame',name:'SECOND FRAME',x:500},
   {...base,id:'blue-child',type:'rectangle',x:520,y:20,width:100,height:100,frameId:'frame-b',backgroundColor:'#0000ff'},
  ],appState:{},files:{}} as any;
  const worker=new RenderWorker();
  const svg=await worker.render(scene,'svg',{},'frame-a');
  const source=svg.bytes.toString();
  expect(source).toMatch(/width="360(?:\.0)?"/);
  expect(source).toMatch(/height="240(?:\.0)?"/);
  expect(source).not.toContain('FIRST FRAME');
  expect(source).not.toContain('SECOND FRAME');
  expect(source).not.toContain('#0000ff');
  const png=await worker.render(scene,'png',{},'frame-a');
  expect(png.bytes.readUInt32BE(16)).toBe(360);
  expect(png.bytes.readUInt32BE(20)).toBe(240);
  const browser=await chromium.launch();
  try{
   const page=await browser.newPage();
   const pixels=await page.evaluate(async data=>{const image=new Image();image.src=`data:image/png;base64,${data}`;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const context=canvas.getContext('2d')!;context.drawImage(image,0,0);return {red:[...context.getImageData(340,200,1,1).data],white:[...context.getImageData(10,10,1,1).data]};},png.bytes.toString('base64'));
   expect(pixels.red[0]).toBeGreaterThan(200);expect(pixels.red[1]).toBeLessThan(80);expect(pixels.red[2]).toBeLessThan(80);
   expect(pixels.white.slice(0,3)).toEqual([255,255,255]);
  }finally{await browser.close();}
 },30000);
 test('exports a nested or empty frame and rejects deleted or oversized targets',async()=>{
  const base={x:0,y:0,width:500,height:400,angle:0,strokeColor:'#111111',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:1,strokeStyle:'solid',roughness:1,opacity:100,groupIds:[],frameId:null,roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,boundElements:null,updated:1,link:null,locked:false};
  const elements=[
   {...base,id:'outer',type:'frame',name:'OUTER'},
   {...base,id:'inner',type:'frame',name:'INNER',x:50,y:40,width:120,height:90,frameId:'outer'},
   {...base,id:'inside',type:'rectangle',x:60,y:50,width:40,height:30,frameId:'inner',backgroundColor:'#ff0000'},
   {...base,id:'empty',type:'frame',name:'EMPTY',x:600,width:80,height:60},
  ];
  const worker=new RenderWorker();
  const nested=await worker.render({elements,appState:{},files:{}} as any,'svg',{},'inner');
  expect(nested.bytes.toString()).toMatch(/width="120(?:\.0)?"/);
  expect(nested.bytes.toString()).toContain('#ff0000');
  expect(nested.bytes.toString()).not.toContain('OUTER');
  const empty=await worker.render({elements,appState:{},files:{}} as any,'png',{},'empty');
  expect(empty.bytes.readUInt32BE(16)).toBe(80);expect(empty.bytes.readUInt32BE(20)).toBe(60);
  await expect(worker.render({elements:elements.map(e=>e.id==='inner'?{...e,isDeleted:true}:e),appState:{},files:{}} as any,'png',{},'inner')).rejects.toMatchObject({code:'FRAME_NOT_FOUND'});
  await expect(worker.render({elements:elements.map(e=>e.id==='inner'?{...e,width:4097}:e),appState:{},files:{}} as any,'png',{},'inner')).rejects.toMatchObject({code:'RENDER_LIMIT'});
 },30000);
 test('compiles supported Mermaid into editable elements',async()=>{const worker=new RenderWorker();const result=await worker.compileMermaid('flowchart LR\nA[Hello] --> B[World]');expect(result.elements.some(e=>e.type==='text')).toBe(true);expect(result.elements.every(e=>e.type!=='image')).toBe(true);});
 test('rejects unsupported native syntax with DSL alternative',async()=>{await expect(new RenderWorker().compileMermaid('erDiagram\n CUSTOMER ||--o{ ORDER : places')).rejects.toMatchObject({code:'UNSUPPORTED_NATIVE_DIAGRAM'});});
 test('exports native SVG with labels and PNG with correct signature',async()=>{const diagram=await compileMermaid('flowchart LR\nA[Hello] --> B[Unicode 日本語]');const scene={elements:diagram.elements,appState:{},files:{}};const worker=new RenderWorker();const svg=await worker.render(scene,'svg',{});expect(svg.mimeType).toBe('image/svg+xml');expect(svg.bytes.toString()).toContain('Hello');const png=await worker.render(scene,'png',{});expect(png.mimeType).toBe('image/png');expect(png.bytes.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');},30000);
 test('rejects oversized source and caller URL data',async()=>{const worker=new RenderWorker();await expect(worker.compileMermaid('x'.repeat(50001))).rejects.toMatchObject({code:'RENDER_LIMIT'});await expect(worker.render({url:'http://127.0.0.1/'} as any,'svg',{})).rejects.toThrow();});
});

test('kills a non-cooperative worker and rejects concurrent jobs',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'renderer-test-'));const path=join(dir,'spin.cjs');await writeFile(path,'process.on("message",()=>{while(true){}})');let pid=0;
 try{const worker=new RenderWorker({deadlineMs:2000,childPath:path,onProcess:p=>pid=p});const running=worker.compileMermaid('flowchart LR\nA');await expect(worker.compileMermaid('flowchart LR\nB')).rejects.toMatchObject({code:'RENDER_BUSY'});await expect(running).rejects.toMatchObject({code:'RENDER_TIMEOUT'});await new Promise(resolve=>setTimeout(resolve,30));expect(()=>process.kill(pid,0)).toThrow();}finally{await rm(dir,{recursive:true,force:true});}
});
test('embeds bundled sketch fonts and Unicode multiline labels',async()=>{
 const diagram=await compileMermaid('flowchart TB\nA[Tiếng Việt 日本語 🚀] --> B[Second line]',{theme:'sketch'});const result=await new RenderWorker().render({elements:diagram.elements,appState:{},files:{}},'svg',{});const svg=result.bytes.toString();expect(svg).toContain('Tiếng Việt');expect(svg).toContain('日本語');expect(svg).toContain('@font-face');expect(svg).toMatch(/data:(application|font)\//);expect(svg).not.toContain('https://esm.sh');
},15000);
test('enforces dimensions, node and edge limits before browser allocation',async()=>{
 const worker=new RenderWorker();const d=await compileMermaid('flowchart LR\nA');const scene={elements:d.elements.map(e=>({...e,width:5000})),appState:{},files:{}};await expect(worker.render(scene,'png',{})).rejects.toMatchObject({code:'RENDER_LIMIT'});
 await expect(worker.compileMermaid('flowchart LR\n'+Array.from({length:501},(_,i)=>'N'+i).join('\n'))).rejects.toThrow();
 await expect(worker.compileMermaid('flowchart LR\n'+Array.from({length:1001},()=> 'A --> B').join('\n'))).rejects.toThrow();
});

test('private browser cannot fetch external, loopback, file or websocket resources',async()=>{
 let hits=0;const server=createServer((_req,res)=>{hits++;res.end('secret');});await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const port=(server.address() as any).port;const browser=await chromium.launch();
 try{const context=await createRenderContext(browser,fileURLToPath(new URL('../render-dist',import.meta.url)));const page=await context.newPage();await page.goto(RENDER_ORIGIN);const results=await page.evaluate(async port=>Promise.all([`http://127.0.0.1:${port}/secret`,'http://169.254.169.254/latest/meta-data','https://example.com/','file:///etc/passwd'].map(async url=>{try{await fetch(url);return true;}catch{return false;}})),port);expect(results).toEqual([false,false,false,false]);const connected=await page.evaluate(port=>new Promise<boolean>(resolve=>{const ws=new WebSocket(`ws://127.0.0.1:${port}/socket`);ws.onopen=()=>{ws.close();resolve(true);};ws.onerror=()=>resolve(false);ws.onclose=()=>resolve(false);setTimeout(()=>{ws.close();resolve(false);},1000);}),port);expect(connected).toBe(false);expect(hits).toBe(0);await context.close();}finally{await browser.close();await new Promise<void>(resolve=>server.close(()=>resolve()));}
},15000);

test('typed DSL compilation uses the same disposable worker boundary',async()=>{const worker=new RenderWorker();expect(typeof (worker as any).compileDiagram).toBe('function');const result=await (worker as any).compileDiagram({preset:'flowchart',instanceId:'dsl',schemaVersion:1,theme:'clean',direction:'LR',data:{nodes:[{id:'a',label:'Native'}],edges:[]}});expect(result.elements.some((e:any)=>e.type==='text')).toBe(true);});

test('explanatory figures normalize to editable native elements through MCP dry run',async()=>{
 const worker=new RenderWorker();
 for(const preset of ['matrix-2x2','threshold','funnel','causal-loop']){
  const input={preset,instanceId:`figure-${preset}`,schemaVersion:1,theme:'sketch',direction:'LR',data:getDiagramTemplate(preset).example};
  const result=await worker.compileDiagram(input);
  expect(result.elements.length).toBeGreaterThan(2);
  expect(result.elements.length).toBeLessThanOrEqual(100);
  expect(result.elements.every(e=>e.type!=='image')).toBe(true);
  for(const [index,element]of result.elements.entries())if(element.type==='text'&&element.containerId){
   expect(result.elements.findIndex(e=>e.id===element.containerId)).toBeLessThan(index);
  }
 }
 const preview=await callDiagramTool('generate_diagram',{preset:'matrix-2x2',instanceId:'preview-matrix',schemaVersion:1,theme:'sketch',direction:'LR',data:getDiagramTemplate('matrix-2x2').example,sceneRef:{workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222'},requestId:'figure-preview',expectedSequence:'0',dryRun:true},{} as GoClient);
 expect(preview).toMatchObject({dryRun:true,createdIds:expect.any(Array),elements:expect.any(Array)});
},30000);

test('renders every native chart form and an RTL table through the actual Excalidraw exporter',async()=>{
 const worker=new RenderWorker();
 const scene=(kind:'chart'|'table',source:Record<string,unknown>,elements:ReturnType<typeof compileChart>['elements'])=>({elements,appState:{},files:{},generatedObjects:{[source.objectId as string]:{kind,schemaVersion:1,source,frameId:null,elementIds:elements.map(element=>element.id),fingerprints:Object.fromEntries(elements.map(element=>[element.id,'0'.repeat(64)]))}}});
 const forms=['column','bar','line','area','pie','donut','scatter','waterfall','funnel'] as const;
 for(const type of forms){
  const common={objectId:`render-${type}`,frameId:null,type,x:0,y:0,width:800,height:500,title:`Visual ${type}`};
  const input=type==='scatter'?{...common,series:[{id:'s',label:'Series',points:[{id:'p1',x:1,y:2},{id:'p2',x:2,y:4}]}]}:
   ['column','bar','line','area'].includes(type)?{...common,categories:[{id:'a',label:'A'},{id:'b',label:'B'}],series:[{id:'s',label:'Series',values:[2,4]}]}:
   {...common,values:[{id:'a',label:'A',value:2},{id:'b',label:'B',value:4}]};
  const compiled=compileChart(input),svg=await worker.render(scene('chart',input,compiled.elements),'svg',{});
  expect(svg.bytes.toString()).toContain(`Visual ${type}`);
  expect(compiled.elements.every(element=>element.type!=='image')).toBe(true);
 }
 const tableInput={objectId:'rtl-export',direction:'rtl',columns:[{id:'name',label:'الاسم'},{id:'value',label:'القيمة',type:'number'}],rows:[['مبيعات',12],['نمو',0]]};
 const table=compileTable(tableInput);
 const png=await worker.render(scene('table',tableInput,table.elements),'png',{});
 expect(png.bytes.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
 expect(table.elements.some(element=>element.type==='text')).toBe(true);
},60000);

test('exports authorized image bytes and rejects oversized encoded image dimensions',async()=>{
 const diagram=await compileMermaid('flowchart LR\nA');const rectangle=diagram.elements[0];const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
 const image={...rectangle,type:'image',id:'image1',fileId:'file1',status:'saved',scale:[1,1],crop:null,boundElements:null,width:40,height:40};const scene={elements:[image],appState:{},files:{file1:{id:'file1',assetId:'asset1',mimeType:'image/png',created:0}}} as any;
 const worker=new RenderWorker();const svg=await worker.render(scene,'svg',{file1:{mimeType:'image/png',data:png}});expect(svg.bytes.toString()).toContain('data:image/png;base64,');
 const oversized=Buffer.from(png,'base64');oversized.writeUInt32BE(20000,16);
 await expect(worker.render(scene,'svg',{file1:{mimeType:'image/png',data:oversized.toString('base64')}})).rejects.toMatchObject({code:'RENDER_LIMIT'});
 await expect(worker.render(scene,'svg',{file1:{mimeType:'image/png',data:Buffer.from('<svg onload="alert(1)"/>').toString('base64')}})).rejects.toMatchObject({code:'INVALID_ASSET'});
},15000);

test('official conversion keeps multiline text inside its native container and retries deterministic',async()=>{
 const worker=new RenderWorker();const input={preset:'flowchart',schemaVersion:1,instanceId:'bounds',theme:'sketch',direction:'LR',data:{nodes:[{id:'a',label:'Tiếng Việt\nNative labels'},{id:'b',label:'日本語日本語日本語日本語日本語日本語日本語日本語'}],edges:[]}};const a=await worker.compileDiagram(input),b=await worker.compileDiagram(input);expect(a).toEqual(b);
 for(const text of a.elements.filter(e=>e.type==='text')){const box=a.elements.find(e=>e.id===text.containerId)!;expect(text.x).toBeGreaterThanOrEqual(box.x);expect(text.y).toBeGreaterThanOrEqual(box.y);expect(text.x+text.width).toBeLessThanOrEqual(box.x+box.width);expect(text.y+text.height).toBeLessThanOrEqual(box.y+box.height);}
},15000);

test('deadline kills Chromium even when its renderer JavaScript never yields',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'browser-timeout-')),path=join(dir,'spin.mjs'),marker=join(dir,'loop-started');let browserPid=0;
 await writeFile(path,`import {chromium} from ${JSON.stringify(import.meta.resolve('playwright'))};import{writeFileSync}from'node:fs';process.once('message',async({browserEndpoint})=>{const browser=await chromium.connectOverCDP(browserEndpoint);const page=await browser.newPage();writeFileSync(${JSON.stringify(marker)},'started');await page.evaluate(()=>{while(true){}});});`);
 try{const worker=new RenderWorker({deadlineMs:3000,childPath:path,onBrowserProcess:pid=>browserPid=pid});await expect(worker.compileMermaid('flowchart LR\nA')).rejects.toMatchObject({code:'RENDER_TIMEOUT'});expect(await readFile(marker,'utf8')).toBe('started');expect(()=>process.kill(browserPid,0)).toThrow();}finally{await rm(dir,{recursive:true,force:true});}
},10000);
