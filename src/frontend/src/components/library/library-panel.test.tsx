import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {LibraryPanel} from './library-panel';

const item={id:'one',name:'Flow',currentRevision:'2',createdAt:'',updatedAt:''};
const catalog={catalogId:'network',author:'samu_x86',sourceRevision:'297a349eaff859e678f78d4dbc8e68df5fce42e5',sourcePath:'libraries/network.excalidrawlib',sourceSha256:'hash',adapterVersion:1,license:'MIT',noticeUrl:'https://example.com/notice',items:[
 {name:'Switch',nativeItemId:'switch',compatible:true,reason:null},
 {name:'Edge',nativeItemId:'edge',compatible:false,reason:'INVALID_BINDING'},
 {name:'Load Balancer',nativeItemId:'balancer',compatible:false,reason:'DANGLING_REFERENCE'},
 {name:'Firewall',nativeItemId:'firewall',compatible:true,reason:null},
 {name:'Router',nativeItemId:'router',compatible:true,reason:null},
]};
function client(){return {list:vi.fn().mockResolvedValue({items:[item]}),catalog:vi.fn().mockResolvedValue(catalog),installCatalog:vi.fn().mockResolvedValue({item}),sceneSequence:vi.fn().mockResolvedValue('9'),insert:vi.fn().mockResolvedValue({requestId:'r',sequence:'8',stateVector:'v',elementIds:['e']}),import:vi.fn(),publish:vi.fn(),revision:vi.fn(),export:vi.fn(),cancelPending:vi.fn()}}
function panel(api=client(),canImport=true){return render(<LibraryPanel api={api} canImport={canImport} currentSequence="7" onInserted={vi.fn()} sceneId="scene" workspaceId="workspace"/>)}
afterEach(cleanup);

it('searches workspace items and inserts a selected immutable revision',async()=>{
 const api=client();const inserted=vi.fn();render(<LibraryPanel api={api} canImport currentSequence="7" onInserted={inserted} sceneId="scene" workspaceId="workspace"/>);
 expect(await screen.findByText('Flow')).toBeInTheDocument();fireEvent.change(screen.getByLabelText('Search workspace libraries'),{target:{value:'flo'}});fireEvent.click(screen.getByRole('button',{name:'Insert Flow'}));
 await waitFor(()=>expect(api.insert).toHaveBeenCalledWith('workspace','scene','one',2,'7'));expect(inserted).toHaveBeenCalled();
});
it('reads the current durable sequence before dashboard insertion and reports a concurrent edit',async()=>{
 const api=client();api.insert.mockRejectedValueOnce({response:{status:409}});
 render(<LibraryPanel api={api} canImport onInserted={vi.fn()} sceneId="scene" workspaceId="workspace"/>);
 fireEvent.click(await screen.findByRole('button',{name:'Insert Flow'}));
 await waitFor(()=>expect(api.sceneSequence).toHaveBeenCalledWith('workspace','scene'));
 expect(api.insert).toHaveBeenCalledWith('workspace','scene','one',2,'9');
 expect(await screen.findByRole('alert')).toHaveTextContent(/Scene changed/);
});
it('shows source attribution and all five compatibility entries with reasons',async()=>{
 const api=client();panel(api);expect(await screen.findByText('samu_x86')).toBeInTheDocument();expect(screen.getByText(catalog.sourceRevision)).toBeInTheDocument();
 for(const entry of catalog.items)expect(screen.getByText(entry.name)).toBeInTheDocument();
 expect(screen.getByText(/INVALID_BINDING/)).toHaveTextContent(/binding/i);expect(screen.getByText(/DANGLING_REFERENCE/)).toHaveTextContent(/reference/i);
 expect(screen.getByRole('button',{name:'Install Edge'})).toBeDisabled();expect(screen.getByRole('button',{name:'Install Load Balancer'})).toBeDisabled();fireEvent.click(screen.getByRole('button',{name:'Install Edge'}));fireEvent.click(screen.getByRole('button',{name:'Install Load Balancer'}));expect(api.installCatalog).not.toHaveBeenCalled();
});
it('lets an owner install a compatible item and refreshes workspace libraries',async()=>{
 const api=client();let finish!:(value:unknown)=>void;api.installCatalog.mockImplementation(()=>new Promise(resolve=>{finish=resolve}));panel(api);
 expect(await screen.findByText('Flow')).toBeInTheDocument();fireEvent.click(await screen.findByRole('button',{name:'Install Router'}));
 expect(api.installCatalog).toHaveBeenCalledWith('workspace','network','router');expect(screen.getByRole('button',{name:'Install Switch'})).toBeDisabled();expect(screen.getByRole('status')).toHaveTextContent('Installing Router');
 api.list.mockResolvedValue({items:[{...item,name:'Router (installed)'}]});finish({item});
 expect(await screen.findByText('Router (installed)')).toBeInTheDocument();expect(api.list).toHaveBeenCalledTimes(2);expect(screen.getByRole('status')).toHaveTextContent('Installed Router');
});
it('shows catalog metadata to editors while preserving insertion and hiding installation',async()=>{
 const api=client();panel(api,false);expect(await screen.findByText('Router')).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:/Install /})).not.toBeInTheDocument();expect(screen.getByText(/Only workspace owners/)).toBeInTheDocument();
 fireEvent.click(await screen.findByRole('button',{name:'Insert Flow'}));await waitFor(()=>expect(api.insert).toHaveBeenCalled());expect(api.installCatalog).not.toHaveBeenCalled();
});
it('recovers catalog loading independently of workspace libraries',async()=>{
 const api=client();api.catalog.mockRejectedValueOnce(new Error('offline'));panel(api);
 expect(await screen.findByText('Official catalog could not be loaded.')).toBeInTheDocument();expect(await screen.findByText('Flow')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Retry catalog'}));expect(await screen.findByText('Router')).toBeInTheDocument();
});
it('reports install failures without claiming success and allows retry',async()=>{
 const api=client();api.installCatalog.mockRejectedValueOnce({response:{status:403}});panel(api);
 fireEvent.click(await screen.findByRole('button',{name:'Install Router'}));expect(await screen.findByText('Catalog item could not be installed. Only workspace owners can install; check your access and retry.')).toBeInTheDocument();
 expect(screen.queryByText('Installed Router.')).not.toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Install Router'}));await waitFor(()=>expect(api.installCatalog).toHaveBeenCalledTimes(2));
});
it('loads additional compatibility metadata without losing earlier entries',async()=>{
 const api=client();api.catalog.mockResolvedValueOnce({...catalog,items:catalog.items.slice(0,2),nextOffset:2}).mockResolvedValueOnce({...catalog,items:catalog.items.slice(2)});panel(api);
 fireEvent.click(await screen.findByRole('button',{name:'Load more catalog items'}));expect(await screen.findByText('Router')).toBeInTheDocument();expect(screen.getByText('Switch')).toBeInTheDocument();expect(api.catalog).toHaveBeenLastCalledWith('workspace',2);
});
it('ignores catalog responses from a previous workspace',async()=>{
 const api=client();let finish!:(value:unknown)=>void;api.catalog.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));const view=panel(api);
 view.rerender(<LibraryPanel api={api} canImport currentSequence="7" onInserted={vi.fn()} sceneId="scene" workspaceId="other"/>);
 expect(await screen.findByText('Router')).toBeInTheDocument();await act(async()=>{finish({...catalog,author:'old workspace'})});await waitFor(()=>expect(api.catalog).toHaveBeenCalledWith('other',0));expect(screen.queryByText('old workspace')).not.toBeInTheDocument();
});
