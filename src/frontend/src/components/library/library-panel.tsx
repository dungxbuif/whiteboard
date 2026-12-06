import {useCallback,useEffect,useRef,useState} from 'react';
import {Download,LibraryBig,Plus,Upload} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {libraryClient,type CatalogItem,type LibraryCatalog,type LibraryClient,type LibraryInsertResult,type LibraryItem} from '@/lib/library-api';

const compatibilityReason=(reason:string|null)=>{
 if(reason==='INVALID_BINDING')return 'Invalid binding geometry (INVALID_BINDING).';
 if(reason==='DANGLING_REFERENCE')return 'Missing bound-element references (DANGLING_REFERENCE).';
 return reason||'This item is not supported by the native library adapter.';
};

export function LibraryPanel({workspaceId,sceneId,currentSequence,canImport,api=libraryClient,onInserted}:{workspaceId:string;sceneId:string;currentSequence?:string;canImport:boolean;api?:LibraryClient;onInserted:(result:LibraryInsertResult)=>void}){
 const [items,setItems]=useState<LibraryItem[]>([]),[filter,setFilter]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState('');
 const [catalog,setCatalog]=useState<LibraryCatalog|null>(null),[catalogError,setCatalogError]=useState(''),[catalogLoading,setCatalogLoading]=useState(true),[installStatus,setInstallStatus]=useState('');
 const generation=useRef(0);
 const catalogRequest=useRef(0);
 const loadCatalog=useCallback(async(offset=0)=>{
  const active=generation.current,request=++catalogRequest.current;
  setCatalogLoading(true);setCatalogError('');
  try{
   const page=await api.catalog(workspaceId,offset);
   if(active===generation.current&&request===catalogRequest.current)setCatalog(previous=>offset&&previous?{...page,items:[...previous.items,...page.items]}:page);
  }catch{if(active===generation.current&&request===catalogRequest.current)setCatalogError('Official catalog could not be loaded.')}
  finally{if(active===generation.current&&request===catalogRequest.current)setCatalogLoading(false)}
 },[api,workspaceId]);
 useEffect(()=>{
  generation.current++;setCatalog(null);setBusy('');setInstallStatus('');void loadCatalog();
  return()=>{generation.current++};
 },[loadCatalog]);
 const load=useCallback(async()=>{const active=generation.current;try{setError('');const page=await api.list(workspaceId,filter.trim());if(active===generation.current)setItems(page.items)}catch{if(active===generation.current)setError('Workspace libraries could not be loaded.')}},[api,filter,workspaceId]);
 useEffect(()=>{const timer=setTimeout(()=>void load(),filter?150:0);return()=>clearTimeout(timer)},[filter,load]);
 const install=async(item:CatalogItem)=>{
  if(!canImport||!catalog||!item.compatible||busy)return;
  const active=generation.current;
  setBusy(`catalog:${item.nativeItemId}`);setCatalogError('');setInstallStatus(`Installing ${item.name}…`);
  try{
   await api.installCatalog(workspaceId,catalog.catalogId,item.nativeItemId);
   if(active!==generation.current)return;
   setInstallStatus(`Installed ${item.name}.`);await load();
  }catch{if(active===generation.current){setInstallStatus('');setCatalogError('Catalog item could not be installed. Only workspace owners can install; check your access and retry.')}}
  finally{if(active===generation.current)setBusy('')}
 };
 const insert=async(item:LibraryItem)=>{setBusy(item.id);setError('');try{const sequence=currentSequence??await api.sceneSequence(workspaceId,sceneId);onInserted(await api.insert(workspaceId,sceneId,item.id,Number(item.currentRevision),sequence))}catch(error){setError((error as {response?:{status?:number}})?.response?.status===409?'Scene changed while inserting. Try again with the latest scene.':'Library item could not be inserted.')}finally{setBusy('')}};
 const importFile=async(file:File)=>{if(file.size>25*1024*1024){setError('Library files must be 25 MiB or smaller.');return}setBusy('import');try{const content=JSON.parse(await file.text());await api.import(workspaceId,file.name.replace(/\.excalidrawlib$/i,'')||'Imported library',content);await load()}catch{setError('Choose a valid native .excalidrawlib file.')}finally{setBusy('')}};
 return <div className="grid gap-3">
  <section aria-label="Official library catalog" aria-busy={catalogLoading} className="grid gap-3 rounded-lg border p-3">
   <h3 className="font-medium">Official library catalog</h3>
   <p className="text-xs text-muted-foreground">Reviewed native items from a pinned Excalidraw source. Installation creates a workspace copy.</p>
   {catalog?<div className="min-w-0 text-xs text-muted-foreground">
    <p>Source author: <span>{catalog.author}</span></p>
    <p>Source revision: <code className="break-all">{catalog.sourceRevision}</code></p>
    <p className="break-all">{catalog.sourcePath} · {catalog.license}</p>
   </div>:null}
   {!canImport?<p className="text-xs text-muted-foreground">Only workspace owners can install catalog items. You can insert installed workspace items below.</p>:null}
   {catalogError?<div><p className="text-sm text-destructive" role="alert">{catalogError}</p>{!catalog||catalog.nextOffset!==undefined?<Button disabled={catalogLoading} onClick={()=>void loadCatalog(catalog?.nextOffset??0)} size="sm" variant="outline">Retry catalog</Button>:null}</div>:null}
   {catalogLoading?<p className="text-sm text-muted-foreground">Loading official catalog…</p>:null}
   {catalog?.items.map(item=><article className="flex flex-wrap items-center gap-3 rounded-md border p-3" key={item.nativeItemId}>
    <div className="min-w-0 flex-1"><p className="font-medium">{item.name}</p><p className="break-words text-xs text-muted-foreground">{item.compatible?'Supported':`Unsupported: ${compatibilityReason(item.reason)}`}</p></div>
    {canImport?<Button aria-label={`Install ${item.name}`} disabled={!item.compatible||!!busy} onClick={()=>void install(item)} size="sm" variant="outline">Install</Button>:null}
   </article>)}
   {catalog&&!catalog.items.length&&!catalogLoading?<p className="text-sm text-muted-foreground">No official catalog items found.</p>:null}
   {catalog?.nextOffset!==undefined?<Button disabled={catalogLoading||!!busy} onClick={()=>void loadCatalog(catalog.nextOffset)} size="sm" variant="outline">Load more catalog items</Button>:null}
   {installStatus?<p className="text-sm text-muted-foreground" role="status">{installStatus}</p>:null}
  </section>
  <div className="flex items-center gap-2"><Input aria-label="Search workspace libraries" onChange={event=>setFilter(event.target.value)} placeholder="Search workspace libraries" value={filter}/>{canImport?<Button asChild size="icon" title="Import native library" variant="outline"><label><Upload/><input accept=".excalidrawlib,application/json" className="sr-only" disabled={!!busy} onChange={event=>{const file=event.target.files?.[0];if(file)void importFile(file)}} type="file"/></label></Button>:null}</div>
  {error?<p className="text-sm text-destructive" role="alert">{error}</p>:null}
  <div className="grid gap-2">{items.map(item=><article className="flex items-center gap-3 rounded-lg border bg-background p-3" key={item.id}><LibraryBig className="h-5 w-5 text-primary"/><div className="min-w-0 flex-1"><p className="truncate font-medium">{item.name}</p><p className="text-xs text-muted-foreground">Revision {item.currentRevision}</p></div><Button aria-label={`Insert ${item.name}`} disabled={!!busy} onClick={()=>void insert(item)} size="sm"><Plus/> Insert</Button><Button aria-label={`Export ${item.name}`} onClick={async()=>{const content=await api.export(workspaceId,item.id,Number(item.currentRevision));const blob=new Blob([JSON.stringify(content)],{type:'application/json'}),url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=`${item.name}.excalidrawlib`;anchor.click();URL.revokeObjectURL(url)}} size="icon" variant="ghost"><Download/></Button></article>)}</div>
  {!items.length&&!error?<p className="py-6 text-center text-sm text-muted-foreground">No workspace libraries found.</p>:null}
 </div>;
}
