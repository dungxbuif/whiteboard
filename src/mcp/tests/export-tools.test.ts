import {test,expect} from 'vitest';
import {ExportService} from '../src/export-tools.js';
const ref={workspaceId:'w',sceneId:'s'};
test('JSON grant is scoped and revoked principal cannot download or create',async()=>{
 let revoked=false;const authority={principalId:'agent:k',async projection(){if(revoked)throw new Error('ACCESS_DENIED');return {...ref,sequence:'9007199254740993',content:{elements:[],appState:{},files:{}}};},async asset(){throw new Error('unexpected asset');}};
 const service=new ExportService();const grant=await service.exportScene(authority,ref,'json');expect(grant.mimeType).toBe('application/json');expect(grant.revision).toBe('9007199254740993');expect(new Date(grant.expiresAt).getTime()-Date.now()).toBeLessThanOrEqual(300000);
 expect(JSON.parse((await service.download(authority,grant.id)).bytes.toString()).type).toBe('excalidraw');
 await expect(service.download({...authority,principalId:'agent:other'},grant.id)).rejects.toMatchObject({code:'ARTIFACT_NOT_FOUND'});
 revoked=true;await expect(service.download(authority,grant.id)).rejects.toThrow('ACCESS_DENIED');await expect(service.exportScene(authority,ref,'json')).rejects.toThrow('ACCESS_DENIED');
});

test('artifact cache expires and does not issue a grant after rendering-time revocation',async()=>{
 let time=1000,calls=0;const authority={principalId:'agent:k',async projection(){calls++;if(calls===2)throw new Error('ACCESS_DENIED');return {...ref,sequence:'0',content:{elements:[],appState:{},files:{}}};},async asset(){throw new Error('unexpected');}};
 const service=new ExportService(undefined,()=>time);await expect(service.exportScene(authority,ref,'json')).rejects.toThrow('ACCESS_DENIED');calls=10;const grant=await service.exportScene(authority,ref,'json');time+=300001;await expect(service.download(authority,grant.id)).rejects.toMatchObject({code:'ARTIFACT_NOT_FOUND'});
});


test('rejects artifacts above 20 MiB without issuing a grant',async()=>{
 const authority={principalId:'agent:k',async projection(){return {...ref,sequence:'0',content:{elements:[],appState:{},files:{}}};},async asset(){throw new Error('unexpected');}};
 const renderer={async render(){return {mimeType:'image/png',bytes:Buffer.alloc(20*1024*1024+1)};}};
 await expect(new ExportService(renderer as any).exportScene(authority,ref,'png')).rejects.toMatchObject({code:'RENDER_LIMIT'});
});

test('frame screenshot resolves only descendant assets and rechecks access',async()=>{
 const base={x:0,y:0,width:360,height:240,angle:0,strokeColor:'#111',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:1,strokeStyle:'solid',roughness:1,opacity:100,groupIds:[],frameId:null,roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,boundElements:null,updated:1,link:null,locked:false};
 const content={elements:[{...base,id:'f',type:'frame',name:'Slide'},{...base,id:'inside',type:'image',frameId:'f',fileId:'in',status:'saved',scale:[1,1],crop:null},{...base,id:'outside',type:'image',fileId:'out',status:'saved',scale:[1,1],crop:null}],appState:{},files:{in:{id:'in',assetId:'asset-in',mimeType:'image/png',created:0},out:{id:'out',assetId:'asset-out',mimeType:'image/png',created:0}}} as any;
 const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
 const fetched:string[]=[];let calls=0;let rendered:any;
 const authority={principalId:'agent:one',async projection(){calls++;return {...ref,sequence:'9',content};},async asset(_ref:any,id:string){fetched.push(id);return {mimeType:'image/png',data:png};}};
 const service=new ExportService({async render(scene:any,format:string,assets:any,frameId:string){rendered={scene,format,assets,frameId};return {mimeType:'image/png',bytes:Buffer.from(png,'base64')};}} as any);
 const grant=await service.screenshotFrame(authority,ref,'f','png');
 expect(grant).toMatchObject({frameId:'f',width:360,height:240,revision:'9'});
 expect(fetched).toEqual(['in']);expect(Object.keys(rendered.assets)).toEqual(['in']);expect(rendered.scene.elements.map((e:any)=>e.id)).toEqual(['f','inside']);expect(rendered.frameId).toBe('f');expect(calls).toBe(2);
 await expect(service.screenshotFrame(authority,ref,'missing','png')).rejects.toMatchObject({code:'FRAME_NOT_FOUND'});
 await expect(service.download({...authority,principalId:'agent:two'},grant.id)).rejects.toMatchObject({code:'ARTIFACT_NOT_FOUND'});
});
