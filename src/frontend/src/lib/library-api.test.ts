import {describe,expect,it,vi} from 'vitest';
import {createLibraryClient,libraryPath} from './library-api';

describe('workspace library API',()=>{
 it('reads the current durable sequence for a selected scene before dashboard insertion',async()=>{
  const get=vi.fn().mockResolvedValue({data:{sequence:'42'}});
  const client=createLibraryClient({get,post:vi.fn(),put:vi.fn()});
  expect(await client.sceneSequence('work/space','scene/one')).toBe('42');
  expect(get).toHaveBeenCalledWith('/workspaces/work%2Fspace/scenes/scene%2Fone/library-sequence',{headers:{'X-Workspace-ID':'work/space'}});
 });
 it('keeps one request id while an insertion outcome is uncertain',async()=>{
  const post=vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({data:{requestId:'ignored',sequence:'8',stateVector:'v',elementIds:['e']}});const client=createLibraryClient({get:vi.fn(),post,put:vi.fn()});
  await expect(client.insert('workspace','scene','item',1,'7')).rejects.toThrow('offline');
  await client.insert('workspace','scene','item',1,'8');
  expect(post.mock.calls[0][1].requestId).toBe(post.mock.calls[1][1].requestId);
  expect(post.mock.calls[1][1].expectedSequence).toBe('7');
  await client.insert('workspace','scene','item',1,'8');
  expect(post.mock.calls[2][1].requestId).not.toBe(post.mock.calls[0][1].requestId);
  expect(post.mock.calls[2][1].expectedSequence).toBe('8');
 });
 it('starts a new insertion after a definitive sequence conflict',async()=>{
  const post=vi.fn().mockRejectedValueOnce({response:{status:409}}).mockResolvedValueOnce({data:{requestId:'new',sequence:'9',stateVector:'v',elementIds:['e']}});
  const client=createLibraryClient({get:vi.fn(),post,put:vi.fn()});
  await expect(client.insert('workspace','scene','item',1,'7')).rejects.toEqual({response:{status:409}});
  await client.insert('workspace','scene','item',1,'8');
  expect(post.mock.calls[1][1].requestId).not.toBe(post.mock.calls[0][1].requestId);
  expect(post.mock.calls[1][1].expectedSequence).toBe('8');
 });
 it('uses the canonical workspace route',()=>{expect(libraryPath('team')).toBe('/w/team/libraries')});
});


describe('official catalog API',()=>{
 it('reads paged catalog metadata with workspace authority',async()=>{
  const data={catalogId:'network',items:[],nextOffset:2};const get=vi.fn().mockResolvedValue({data});
  const client=createLibraryClient({get,post:vi.fn(),put:vi.fn()});
  expect(await client.catalog('work/space',2,3)).toEqual(data);
  expect(get).toHaveBeenCalledWith('/workspaces/work%2Fspace/library-catalog',{headers:{'X-Workspace-ID':'work/space'},params:{offset:2,limit:3}});
 });
 it('installs a selected item and reuses only uncertain request identities',async()=>{
  const post=vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({data:{requestId:'receipt'}});
  const client=createLibraryClient({get:vi.fn(),post,put:vi.fn()});
  await expect(client.installCatalog('w','network','router')).rejects.toThrow('offline');
  await client.installCatalog('w','network','router');
  expect(post.mock.calls[0][0]).toBe('/workspaces/w/library-catalog/install');
  expect(post.mock.calls[0][1]).toEqual({catalogId:'network',nativeItemId:'router',requestId:expect.any(String)});
  expect(post.mock.calls[0][2]).toEqual({headers:{'X-Workspace-ID':'w'}});
  expect(post.mock.calls[1][1].requestId).toBe(post.mock.calls[0][1].requestId);
  await client.installCatalog('w','network','router');
  expect(post.mock.calls[2][1].requestId).not.toBe(post.mock.calls[0][1].requestId);
 });
 it('separates selected items and discards definitive failures',async()=>{
  const post=vi.fn().mockRejectedValueOnce({response:{status:403}}).mockResolvedValue({data:{}});
  const client=createLibraryClient({get:vi.fn(),post,put:vi.fn()});
  await expect(client.installCatalog('w','network','router')).rejects.toEqual({response:{status:403}});
  await client.installCatalog('w','network','router');
  await client.installCatalog('w','network','switch');
  expect(new Set(post.mock.calls.map(call=>call[1].requestId)).size).toBe(3);
 });
});
