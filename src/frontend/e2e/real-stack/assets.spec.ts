import { test, expect } from './fixtures';
import { openScene, elements } from './browser';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { randomUUID } from 'node:crypto';
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAAEElEQVR4nGL6z8AACAAA//8DCQECWLbVUAAAAABJRU5ErkJggg==';
test('native image clipboard uploads actual Blob bytes; second browser reload fetches scoped S3 object',async({browser,stack},info)=>{
  const scene=await stack.scene();const a=await browser.newContext(),b=await browser.newContext();
  try {
    const p=await a.newPage();let putObserved=false;p.on('request',r=>{if(r.method()==='PUT'&&r.url().startsWith(stack.s3))putObserved=true;});await openScene(p,stack,scene);const box=await p.locator('canvas').first().boundingBox();await p.mouse.click(box!.x+300,box!.y+200);
    await p.evaluate(async()=>{const canvas=document.createElement('canvas');canvas.width=64;canvas.height=40;const ctx=canvas.getContext('2d')!;ctx.fillStyle='#ff0000';ctx.fillRect(0,0,32,40);ctx.fillStyle='#0000ff';ctx.fillRect(32,0,32,40);const blob=await new Promise<Blob>(resolve=>canvas.toBlob(b=>resolve(b!),'image/png'));const data=new DataTransfer();data.items.add(new File([blob],'e1.png',{type:'image/png'}));document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true}));});
    await expect.poll(async()=>(await elements(p)).filter((e:any)=>e.type==='image').length,{timeout:15000}).toBe(1);
    await expect(p.getByRole('status')).toHaveText('Saved',{timeout:20000});
    const stored=(await stack.pool.query('SELECT file_id,byte_size,mime_type FROM scene_assets WHERE scene_id=$1',[scene.id])).rows;expect(stored).toHaveLength(1);expect(putObserved).toBe(true);expect(stored[0].mime_type).toBe('image/png');
    const fileId=stored[0].file_id;
    const view=await stack.json('/assets/presign-view',stack.viewer.token,stack.owner.workspaceId,'POST',{sceneId:scene.id,fileIds:[fileId]});const response=await fetch(view.urls[fileId].viewUrl);expect(response.status).toBe(200);const uploaded=Buffer.from(await response.arrayBuffer());expect(uploaded.length).toBe(Number(stored[0].byte_size));expect(uploaded.subarray(0,8)).toEqual(Buffer.from([137,80,78,71,13,10,26,10]));expect(uploaded.readUInt32BE(16)).toBe(64);expect(uploaded.readUInt32BE(20)).toBe(40);
    const q=await b.newPage();const cdp=await b.newCDPSession(q);await cdp.send('Network.enable');await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});const reads:string[]=[];const network:any[]=[];q.on('request',r=>{if(r.url().startsWith(stack.s3)||r.url().includes('/assets/'))network.push({method:r.method(),url:new URL(r.url()).origin+new URL(r.url()).pathname});});q.on('response',r=>{if(r.url().startsWith(stack.s3)||r.url().includes('/assets/'))network.push({status:r.status(),url:new URL(r.url()).origin+new URL(r.url()).pathname});});q.on('pageerror',e=>network.push({error:e.message}));q.on('response',r=>{if(r.url().startsWith(stack.s3)&&r.status()===200)reads.push(r.url());});await openScene(q,stack,scene,stack.viewer);try{await expect.poll(()=>reads.length).toBeGreaterThan(0);}catch(error){await info.attach('asset-network.json',{body:JSON.stringify({network,elements:await elements(q),files:await q.evaluate(async()=>{const s=await import('/src/store/scene-store.ts' as string);return s.default.getState().activeScene.content.files;})},null,2),contentType:'application/json'});await q.screenshot({path:info.outputPath('image-load-failure.png')});throw error;}expect(await elements(q)).toEqual(await elements(p));await assertNativeImage(q);const readsBefore=reads.length;await q.reload();await expect(q.getByRole('status')).toHaveText('Read-only');try{await expect.poll(()=>reads.length).toBeGreaterThan(readsBefore);}catch(error){await info.attach('reload-network.json',{body:JSON.stringify(network,null,2),contentType:'application/json'});throw error;}await assertNativeImage(q);await q.screenshot({path:info.outputPath('scoped-image-reload.png')});
    const key=await stack.json('/workspaces/'+stack.owner.workspaceId+'/agent-keys',stack.owner.token,stack.owner.workspaceId,'POST',{scopes:['scene:export']});
    const exported=await fetch(stack.baseURL+'/mcp/exports',{method:'POST',headers:{authorization:'Bearer '+key.key,'content-type':'application/json'},body:JSON.stringify({sceneRef:{workspaceId:stack.owner.workspaceId,sceneId:scene.id},format:'json'})});expect(exported.status).toBe(200);const grant=await exported.json();const artifact=await(await fetch(grant.url,{headers:{authorization:'Bearer '+key.key}})).json();expect(artifact.files[fileId].dataURL).toBe('data:image/png;base64,'+uploaded!.toString('base64'));
    await stack.json('/workspaces/'+stack.owner.workspaceId+'/agent-keys/'+key.id,stack.owner.token,stack.owner.workspaceId,'DELETE');expect((await fetch(grant.url,{headers:{authorization:'Bearer '+key.key}})).status).toBe(401);
    for(const actor of [stack.viewer,stack.outsider])expect([403,404]).toContain((await stack.request('/assets/presign-upload',actor.token,stack.owner.workspaceId,'POST',{sceneId:scene.id,assets:[{fileId:'forbidden',mimeType:'image/png',byteSize:68}]})).status);
    const wrong=await stack.request('/assets/presign-view',stack.outsider.token,stack.outsider.workspaceId,'POST',{sceneId:scene.id,fileIds:[fileId]});expect(wrong.status).toBe(404);
  }finally{await Promise.all([a.close(),b.close()]);}
});
test('real failed signed PUT retains local Blob; fresh compatible capability keeps file identity and actual MIME/size',async({page,stack})=>{
  const scene=await stack.scene();await openScene(page,stack,scene);
  const result=await page.evaluate(async({base64,sceneId,workspaceId,principalId})=>{
    const {uploadBlob}=await import('/src/collab/assets.ts' as string);const {offlineStore}=await import('/src/collab/offline-store.ts' as string);const api=(await import('/src/lib/api.ts' as string)).default;
    const scopes=await offlineStore.scopes(principalId,workspaceId,sceneId);const scope=scopes[0];const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));const item={scope,id:'e1-failed-put',blob:new Blob([bytes],{type:'image/png'}),mimeType:'image/png',created:Date.now()};
    await offlineStore.putBlob(item);
    let oldID='';let failed='';
    const capability=async(assets:any[])=>{const {data}=await api.post('/assets/presign-upload',{sceneId,assets},{headers:{'X-Workspace-ID':workspaceId}});return data;};
    const finalize=async(request:any)=>{try{const {data}=await api.post('/assets/finalize-upload',{sceneId,...request},{headers:{'X-Workspace-ID':workspaceId}});return data;}catch(error:any){throw new Error('Finalize '+error.response?.status+' '+JSON.stringify(error.response?.data));}};
    try{await uploadBlob(item,async(assets:any[])=>{const grant=await capability(assets);oldID=grant.urls[item.id].assetId;const url=new URL(grant.urls[item.id].uploadUrl);url.searchParams.set('X-Amz-Date','20000101T000000Z');grant.urls[item.id].uploadUrl=url.href;return grant;},finalize);}catch(e){failed=String(e);}
    const retained=(await offlineStore.blobs(scope)).find((b:any)=>b.id===item.id);const ref=await uploadBlob(retained,capability,finalize);return {failed,retainedBytes:retained.blob.size,oldID,ref};
  },{base64:png,sceneId:scene.id,workspaceId:stack.owner.workspaceId,principalId:stack.owner.id});
  expect(result.failed).toContain('Asset upload failed');expect(result.retainedBytes).toBe(Buffer.from(png,'base64').length);expect(result.ref.assetId).toBe(result.oldID);
  const view=await stack.json('/assets/presign-view',stack.owner.token,stack.owner.workspaceId,'POST',{sceneId:scene.id,fileIds:[result.ref.id]});expect(Buffer.from(await(await fetch(view.urls[result.ref.id].viewUrl)).arrayBuffer())).toEqual(Buffer.from(png,'base64'));
});

test('public editor finalizes an immutable image and owner reloads it',async({browser,stack})=>{
  const scene=await stack.scene('Guest immutable image');
  const link=await stack.json('/scenes/'+scene.id+'/share-links',stack.owner.token,stack.owner.workspaceId,'POST',{access:'edit'});
  const guestContext=await browser.newContext(),ownerContext=await browser.newContext();
  try{
    const guest=await guestContext.newPage();await guest.goto(stack.baseURL+'/p/'+link.token);
    await guest.getByLabel('Display name').fill('Image guest');await guest.getByRole('button',{name:'Open shared scene'}).click();
    await expect(guest.getByRole('status')).toHaveText('Saved');
    const box=await guest.locator('canvas').first().boundingBox();await guest.mouse.click(box!.x+300,box!.y+200);
    await guest.evaluate(async()=>{const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32;const blob=await new Promise<Blob>(resolve=>canvas.toBlob(value=>resolve(value!),'image/png'));const transfer=new DataTransfer();transfer.items.add(new File([blob],'guest.png',{type:'image/png'}));document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true}));});
    await expect.poll(async()=>Number((await stack.pool.query("SELECT count(*) AS count FROM scene_assets WHERE scene_id=$1 AND asset_kind='excalidraw_file' AND object_state='ready'",[scene.id])).rows[0].count)).toBe(1);
    await expect(guest.getByRole('status')).toHaveText('Saved',{timeout:20000});
    const rows=(await stack.pool.query("SELECT file_id,object_state,object_sha256,uploaded_principal_type FROM scene_assets WHERE scene_id=$1 AND asset_kind='excalidraw_file'",[scene.id])).rows;
    expect(rows).toHaveLength(1);expect(rows[0].object_state).toBe('ready');expect(rows[0].object_sha256).toMatch(/^[0-9a-f]{64}$/);expect(rows[0].uploaded_principal_type).toBe('public');
    const owner=await ownerContext.newPage();await openScene(owner,stack,scene);await expect.poll(async()=>(await elements(owner)).filter((item:any)=>item.type==='image'&&!item.isDeleted).length).toBe(1);
    await owner.reload();await expect(owner.getByRole('status')).toHaveText('Saved');await expect.poll(async()=>(await elements(owner)).filter((item:any)=>item.type==='image'&&!item.isDeleted).length).toBe(1);
  }finally{await Promise.all([guestContext.close(),ownerContext.close()]);}
});

async function assertNativeImage(page:import('@playwright/test').Page){
 await expect.poll(async()=>{const screenshot=await page.screenshot();return page.evaluate(async base64=>{const image=new Image();image.src='data:image/png;base64,'+base64;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const context=canvas.getContext('2d')!;context.drawImage(image,0,0);const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;let red=0,blue=0;for(let i=0;i<pixels.length;i+=4){if(pixels[i]>240&&pixels[i+1]<10&&pixels[i+2]<10)red++;if(pixels[i]<10&&pixels[i+1]<10&&pixels[i+2]>240)blue++;}return red>500&&blue>500;},screenshot.toString('base64'));}).toBe(true);
}

test('two MCP agents reuse a granted image asset across two browser reloads', async ({ browser, stack }) => {
  const scene = await stack.scene('Agent image asset');
  const ref = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const freshContexts: Awaited<ReturnType<typeof browser.newContext>>[] = [];
  const keys = await Promise.all([0, 1].map(() => stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`,
    stack.owner.token, stack.owner.workspaceId, 'POST', { scopes: ['scene:read', 'scene:write', 'scene:duplicate', 'scene:export'] })));
  const clients = [new Client({ name: 'image-agent-one', version: '1' }), new Client({ name: 'image-agent-two', version: '1' })];
  const call = async (client: Client, name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    if (result.isError) throw new Error((result.content as { text: string }[])[0].text);
    return { ...JSON.parse((result.content as { text: string }[])[0].text), callId: result._meta?.agentCallId };
  };
  try {
    const [owner, editor] = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([openScene(owner, stack, scene), openScene(editor, stack, scene, stack.editor)]);
    const canvasBox = await owner.locator('canvas').first().boundingBox();
    await owner.mouse.click(canvasBox!.x + 300, canvasBox!.y + 200);
    await owner.evaluate(async () => {
      const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 40;
      const context = canvas.getContext('2d')!; context.fillStyle = '#ff0000'; context.fillRect(0, 0, 32, 40);
      context.fillStyle = '#0000ff'; context.fillRect(32, 0, 32, 40);
      const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!), 'image/png'));
      const transfer = new DataTransfer(); transfer.items.add(new File([blob], 'agent-asset.png', { type: 'image/png' }));
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }));
    });
    await expect.poll(async () => (await elements(owner)).filter((item: any) => item.type === 'image' && !item.isDeleted).length,
      { timeout: 15_000 }).toBe(1);
    await expect(owner.getByRole('status')).toHaveText('Saved', { timeout: 20_000 });
    await expect.poll(async () => (await elements(editor)).filter((item: any) => item.type === 'image' && !item.isDeleted).length).toBe(1);
    await Promise.all(clients.map((client, index) => client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${keys[index].key}` } },
    }))));
    const before = await call(clients[0], 'get_scene', ref);
    const original = before.content.elements.find((item: any) => item.type === 'image' && !item.isDeleted);
    expect(original.fileId).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(before.content.files[original.fileId]).toBeTruthy();
    const duplicate = { ...original, id: 'agent-granted-image', x: original.x + 150, index: null,
      version: 1, versionNonce: 1, updated: 1 };
    const added = await call(clients[0], 'add_elements', {
      sceneRef: ref, requestId: 'agent-image-add', expectedSequence: before.sequence, elements: [duplicate],
    });
    expect(added.createdIds).toEqual(['agent-granted-image']);
    expect(added.receipt.sequence).toBe((BigInt(before.sequence) + 1n).toString());
    const after = await call(clients[1], 'get_scene', ref);
    expect(after.content.elements.find((item: any) => item.id === duplicate.id)?.fileId).toBe(original.fileId);
    await expect(call(clients[1], 'add_elements', {
      sceneRef: ref, requestId: 'agent-image-missing-file', expectedSequence: after.sequence,
      elements: [{ ...duplicate, id: 'agent-image-invalid', fileId: 'missing-asset' }],
    })).rejects.toThrow('INVALID_UPDATE');
    expect((await call(clients[1], 'get_scene', ref)).sequence).toBe(after.sequence);
    const patched = await call(clients[1], 'patch_elements', {
      sceneRef: ref, requestId: 'agent-image-patch', expectedSequence: after.sequence,
      patches: [{ id: duplicate.id, fields: { x: duplicate.x + 20 } }],
    });
    const selected = (items: any[]) => items.filter(item => item.type === 'image' && !item.isDeleted)
      .map(item => ({ id: item.id, fileId: item.fileId, x: item.x })).sort((a, b) => a.id.localeCompare(b.id));
    const authoritative = selected((await call(clients[0], 'get_scene', ref)).content.elements);
    expect(authoritative).toHaveLength(2);
    expect(authoritative.find((item: any) => item.id === duplicate.id)?.x).toBe(duplicate.x + 20);
    for (const page of [owner, editor]) {
      await expect.poll(async () => selected(await elements(page))).toEqual(authoritative);
      await page.reload();
      await expect(page.getByRole('status')).toHaveText('Saved', { timeout: 30_000 });
      await expect.poll(async () => selected(await elements(page))).toEqual(authoritative);
    }
    const assetRows = (await stack.pool.query('SELECT file_id,byte_size,mime_type FROM scene_assets WHERE scene_id=$1', [scene.id])).rows;
    expect(assetRows).toHaveLength(1);
    expect(assetRows[0].file_id).toBe(original.fileId);
    const view = await stack.json('/assets/presign-view', stack.editor.token, stack.owner.workspaceId, 'POST',
      { sceneId: scene.id, fileIds: [original.fileId] });
    const response = await fetch(view.urls[original.fileId].viewUrl);
    expect(response.status).toBe(200);
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.length).toBe(Number(assetRows[0].byte_size));
    expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(bytes.readUInt32BE(16)).toBe(64);
    expect(bytes.readUInt32BE(20)).toBe(40);
    const copyRequestId = randomUUID();
    const copies = [];
    for (const [index, client] of clients.entries()) {
      const args = { workspaceId: stack.owner.workspaceId, sceneId: scene.id, requestId: copyRequestId,
        title: `Agent image copy ${index + 1}`, folderId: null };
      copies.push(await call(client, 'duplicate_scene', args));
    }
    expect(copies[0].id).not.toBe(copies[1].id);
    expect((await call(clients[0], 'duplicate_scene', {
      workspaceId: stack.owner.workspaceId, sceneId: scene.id, requestId: copyRequestId,
      title: 'Agent image copy 1', folderId: null,
    })).id).toBe(copies[0].id);
    for (const [index, copy] of copies.entries()) {
      expect(copy).toMatchObject({ workspaceId: stack.owner.workspaceId, folderId: null, contentVersion: 2 });
      expect((await stack.pool.query('SELECT state,target_scene_id FROM agent_scene_duplicate_requests WHERE workspace_id=$1 AND key_id=$2 AND request_id=$3',
        [stack.owner.workspaceId, keys[index].id, copyRequestId])).rows).toEqual([{ state: 'published', target_scene_id: copy.id }]);
      expect((await stack.pool.query("SELECT key_id::text,principal_id,tool,scope,outcome FROM agent_operation_audit WHERE correlation_id=$1 AND scene_id=$2",
        [copy.callId, scene.id])).rows).toEqual([{ key_id: keys[index].id, principal_id: `agent:${keys[index].id}`, tool: 'duplicate_scene', scope: 'scene:duplicate', outcome: 'success' }]);
      const sceneRow = (await stack.pool.query('SELECT content,pending_duplicate,deleted_at FROM scenes WHERE id=$1', [copy.id])).rows[0];
      expect(sceneRow.pending_duplicate).toBe(false);
      expect(sceneRow.deleted_at).toBeNull();
      const copiedElement = sceneRow.content.elements.find((item: any) => item.type === 'image' && !item.isDeleted);
      expect(copiedElement.fileId).not.toBe(original.fileId);
      const copiedFile = sceneRow.content.files[copiedElement.fileId];
      const copiedAsset = (await stack.pool.query('SELECT id,file_id,storage_bucket,storage_key,uploaded_principal_type,uploaded_principal_id FROM scene_assets WHERE scene_id=$1', [copy.id])).rows;
      expect(copiedAsset).toHaveLength(1);
      expect(copiedAsset[0]).toMatchObject({ id: copiedFile.assetId, file_id: copiedElement.fileId, uploaded_principal_type: 'agent', uploaded_principal_id: `agent:${keys[index].id}` });
      const viewCopy = await stack.json('/assets/presign-view', stack.viewer.token, stack.owner.workspaceId, 'POST',
        { sceneId: copy.id, fileIds: [copiedElement.fileId] });
      const copiedBytes = Buffer.from(await (await fetch(viewCopy.urls[copiedElement.fileId].viewUrl)).arrayBuffer());
      expect(copiedBytes).toEqual(bytes);
      const freshContext = await browser.newContext();
      freshContexts.push(freshContext);
      const fresh = await freshContext.newPage();
      await openScene(fresh, stack, copy, index === 0 ? stack.owner : stack.editor);
      await expect.poll(async () => (await elements(fresh)).filter((item: any) => item.type === 'image' && !item.isDeleted).length).toBe(2);
      await assertNativeImage(fresh);
    }
    for (const [write, key, tool, requestId] of [[added, keys[0], 'add_elements', 'agent-image-add'],
      [patched, keys[1], 'patch_elements', 'agent-image-patch']] as const) {
      expect((await stack.pool.query('SELECT key_id::text,tool,outcome FROM agent_operation_audit WHERE correlation_id=$1 AND scene_id=$2',
        [write.callId, scene.id])).rows).toEqual([{ key_id: key.id, tool, outcome: 'success' }]);
      expect((await stack.pool.query('SELECT principal_type,principal_id,sequence::text FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2',
        [scene.id, requestId])).rows).toEqual([{ principal_type: 'agent', principal_id: `agent:${key.id}`, sequence: write.receipt.sequence }]);
    }
    expect((await stack.pool.query('SELECT count(*)::int AS count FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2',
      [scene.id, 'agent-image-missing-file'])).rows[0].count).toBe(0);
  } finally { await Promise.allSettled([...clients.map(client => client.close()), ...contexts.map(context => context.close()), ...freshContexts.map(context => context.close())]); }
});

test('two MCP agents retrieve exact checkpoint image bytes through principal-bound artifacts', async ({ browser, stack }) => {
  const scene = await stack.scene('Historical image MCP');
  await stack.pool.query('UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=$1', [stack.owner.workspaceId]);
  const context = await browser.newContext();
  const clients = [new Client({ name: 'historical-image-one', version: '1' }), new Client({ name: 'historical-image-two', version: '1' })];
  const keys = await Promise.all([0, 1].map(() => stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`, stack.owner.token, stack.owner.workspaceId, 'POST', {
    scopes: ['version:read'], sceneIds: [scene.id],
  })));
  try {
    const page = await context.newPage(); await openScene(page, stack, scene);
    const box = await page.locator('canvas').first().boundingBox(); await page.mouse.click(box!.x + 300, box!.y + 200);
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas'); canvas.width = 34; canvas.height = 21;
      canvas.getContext('2d')!.fillRect(0, 0, 34, 21);
      const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!), 'image/png'));
      const transfer = new DataTransfer(); transfer.items.add(new File([blob], 'historical.png', { type: 'image/png' }));
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }));
    });
    await expect.poll(async () => (await elements(page)).filter((item: any) => item.type === 'image' && !item.isDeleted).length).toBe(1);
    await expect(page.getByRole('status')).toHaveText('Saved', { timeout: 20_000 });
    const row = (await stack.pool.query("SELECT file_id,object_state FROM scene_assets WHERE scene_id=$1 AND asset_kind='excalidraw_file'", [scene.id])).rows[0];
    expect(row.object_state).toBe('ready');
    const sequence = (await stack.pool.query('SELECT sequence::text FROM collab_documents WHERE scene_id=$1', [scene.id])).rows[0].sequence;
    const version = await stack.json(`/scenes/${scene.id}/versions`, stack.owner.token, stack.owner.workspaceId, 'POST', {
      requestId: randomUUID(), expectedSequence: sequence, label: 'Image checkpoint', pinned: true,
    });
    await Promise.all(clients.map((client, index) => client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${keys[index].key}` } },
    }))));
    const call = async (index: number) => {
      const result = await clients[index].callTool({ name: 'get_scene_version_asset', arguments: {
        sceneRef: { workspaceId: stack.owner.workspaceId, sceneId: scene.id }, versionId: version.id, fileId: row.file_id,
      } });
      if (result.isError) throw new Error((result.content as { text: string }[])[0].text);
      return { ...JSON.parse((result.content as { text: string }[])[0].text), callId: result._meta?.agentCallId };
    };
    const first = await call(0), second = await call(1);
    expect(first.id).not.toBe(second.id);
    for (const [index, grant] of [first, second].entries()) {
      const response = await fetch(grant.url, { headers: { authorization: `Bearer ${keys[index].key}` } });
      expect(response.status).toBe(200);
      const bytes = Buffer.from(await response.arrayBuffer());
      expect(bytes.length).toBe(grant.byteLength);
      expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      expect(bytes.readUInt32BE(16)).toBe(34); expect(bytes.readUInt32BE(20)).toBe(21);
    }
    expect((await fetch(first.url, { headers: { authorization: `Bearer ${keys[1].key}` } })).status).toBe(404);
    const audit = (await stack.pool.query("SELECT key_id::text,scope,outcome FROM agent_operation_audit WHERE tool='get_scene_version_asset' AND scene_id=$1", [scene.id])).rows;
    expect(audit.filter((item: any) => item.outcome === 'success').length).toBeGreaterThanOrEqual(4);
    await stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys/${keys[0].id}`, stack.owner.token, stack.owner.workspaceId, 'DELETE');
    expect((await fetch(first.url, { headers: { authorization: `Bearer ${keys[0].key}` } })).status).toBe(401);
  } finally { await Promise.allSettled([...clients.map(client => client.close()), context.close()]); }
});
