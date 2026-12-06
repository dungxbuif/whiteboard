import api from '@/lib/api';

export type LibraryItem={id:string;name:string;currentRevision:string;createdAt:string;updatedAt:string};
export type LibraryRevision={libraryItemId:string;revision:string;content:unknown;contentHash:string;byteSize:number;createdAt:string};
export type LibraryInsertResult={requestId:string;sequence:string;stateVector:string;elementIds:string[]};
export type LibraryPage={items:LibraryItem[]};
export type CatalogItem={name:string;nativeItemId:string;compatible:boolean;reason:string|null};
export type LibraryCatalog={catalogId:string;sourcePath:string;sourceRevision:string;sourceSha256:string;adapterVersion:number;license:string;author:string;noticeUrl:string;items:CatalogItem[];nextOffset?:number};
export type CatalogInstallResult={item:LibraryItem;requestId:string;provenance:{catalogId:string;nativeItemId:string;sourceRevision:string;author:string}};
export interface LibraryClient{
 sceneSequence(workspaceId:string,sceneId:string):Promise<string>;
 catalog(workspaceId:string,offset?:number,limit?:number):Promise<LibraryCatalog>;
 installCatalog(workspaceId:string,catalogId:string,nativeItemId:string):Promise<CatalogInstallResult>;
 list(workspaceId:string,query?:string):Promise<LibraryPage>;
 import(workspaceId:string,name:string,content:unknown):Promise<{item:LibraryItem;revision:LibraryRevision}>;
 publish(workspaceId:string,itemId:string,expectedRevision:string,name:string,content:unknown):Promise<{item:LibraryItem;revision:LibraryRevision}>;
 revision(workspaceId:string,itemId:string,revision:number):Promise<LibraryRevision>;
 export(workspaceId:string,itemId:string,revision:number):Promise<unknown>;
 insert(workspaceId:string,sceneId:string,itemId:string,revision:number,expectedSequence:string,nativeItemId?:string):Promise<LibraryInsertResult>;
 cancelPending():void;
}
type Http={get<T>(url:string,config?:unknown):Promise<{data:T}>;post<T>(url:string,body?:unknown,config?:unknown):Promise<{data:T}>;put<T>(url:string,body?:unknown,config?:unknown):Promise<{data:T}>};
const root=(workspaceId:string)=>`/workspaces/${encodeURIComponent(workspaceId)}/libraries`;
const catalogRoot=(workspaceId:string)=>`/workspaces/${encodeURIComponent(workspaceId)}/library-catalog`;
const headers=(workspaceId:string)=>({'X-Workspace-ID':workspaceId});
const definitive=(error:unknown)=>typeof error==='object'&&error!==null&&'response'in error&&Boolean((error as {response?:unknown}).response);
export const libraryPath=(workspaceSlug:string)=>`/w/${encodeURIComponent(workspaceSlug)}/libraries`;
export function createLibraryClient(http:Http=api):LibraryClient{
 const pending=new Map<string,string>();
 const pendingInserts=new Map<string,{requestId:string;expectedSequence:string}>();
 const mutation=async<T>(key:string,send:(requestId:string)=>Promise<{data:T}>)=>{const requestId=pending.get(key)??crypto.randomUUID();pending.set(key,requestId);try{const response=await send(requestId);pending.delete(key);return response.data}catch(error){if(definitive(error))pending.delete(key);throw error}};
 return {
  async sceneSequence(workspaceId,sceneId){return (await http.get<{sequence:string}>(`/workspaces/${encodeURIComponent(workspaceId)}/scenes/${encodeURIComponent(sceneId)}/library-sequence`,{headers:headers(workspaceId)})).data.sequence},
  async catalog(workspaceId,offset=0,limit=50){return (await http.get<LibraryCatalog>(catalogRoot(workspaceId),{headers:headers(workspaceId),params:{offset,limit}})).data},
  async installCatalog(workspaceId,catalogId,nativeItemId){return mutation<CatalogInstallResult>(JSON.stringify(['catalog-install',workspaceId,catalogId,nativeItemId]),requestId=>http.post(`${catalogRoot(workspaceId)}/install`,{catalogId,nativeItemId,requestId},{headers:headers(workspaceId)}))},
  async list(workspaceId,query=''){return (await http.get<LibraryPage>(root(workspaceId),{headers:headers(workspaceId),params:{limit:50,...(query?{q:query}:{})}})).data},
  async import(workspaceId,name,content){return mutation(JSON.stringify(['import',workspaceId,name,content]),requestId=>http.post(`${root(workspaceId)}/import`,{requestId,name,content},{headers:headers(workspaceId)}))},
  async publish(workspaceId,itemId,expectedRevision,name,content){return mutation(JSON.stringify(['publish',workspaceId,itemId,expectedRevision,name,content]),requestId=>http.put(`${root(workspaceId)}/${encodeURIComponent(itemId)}`,{requestId,expectedRevision,name,content},{headers:headers(workspaceId)}))},
  async revision(workspaceId,itemId,revision){return (await http.get<LibraryRevision>(`${root(workspaceId)}/${encodeURIComponent(itemId)}/revisions/${revision}`,{headers:headers(workspaceId)})).data},
  async export(workspaceId,itemId,revision){return (await http.get<unknown>(`${root(workspaceId)}/${encodeURIComponent(itemId)}/revisions/${revision}/export`,{headers:headers(workspaceId)})).data},
  async insert(workspaceId,sceneId,itemId,revision,expectedSequence,nativeItemId){
   const key=JSON.stringify([workspaceId,sceneId,itemId,revision,nativeItemId]);
   const attempt=pendingInserts.get(key)??{requestId:crypto.randomUUID(),expectedSequence};
   pendingInserts.set(key,attempt);
   try{
    const response=await http.post<LibraryInsertResult>(`/workspaces/${encodeURIComponent(workspaceId)}/scenes/${encodeURIComponent(sceneId)}/library-insertions`,{requestId:attempt.requestId,libraryItemId:itemId,revision,expectedSequence:attempt.expectedSequence,...(nativeItemId?{nativeItemId}:{})},{headers:headers(workspaceId)});
    pendingInserts.delete(key);return response.data;
   }catch(error){if(definitive(error))pendingInserts.delete(key);throw error;}
  },
  cancelPending(){pending.clear();pendingInserts.clear()},
 };
}
export const libraryClient=createLibraryClient();

