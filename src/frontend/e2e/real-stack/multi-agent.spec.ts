import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { randomUUID } from 'node:crypto';
import { test, expect } from './fixtures';
import { draw, elements, login, openScene } from './browser';

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  const callId = String(result._meta?.agentCallId ?? '');
  if (result.isError) throw Object.assign(new Error(JSON.stringify(result.content)), { callId });
  return { ...JSON.parse((result.content as { text: string }[])[0].text), callId };
}

test('two invitation agents and fresh owner/invitee browsers complete and revoke links',async({browser,stack})=>{
 const workspaceId=stack.owner.workspaceId;
 const invitee=await stack.account('agent-invitee');
 const keys=await Promise.all([0,1].map(()=>stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['workspace:invites:manage']})));
 const clients=keys.map((_,i)=>new Client({name:`invite-agent-${i}`,version:'1'}));
 const contexts=await Promise.all([browser.newContext(),browser.newContext()]);
 try{
  await Promise.all(clients.map((client,i)=>client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[i].key}`}}}))));
  const owner=await contexts[0].newPage(),person=await contexts[1].newPage();
  await login(owner,stack);
  await owner.goto(stack.baseURL+'/w/'+workspaceId+'/settings/members');
  await login(person,stack,invitee);
  const created=await call(clients[0],'create_email_invite',{workspaceId,email:invitee.email,role:'viewer'});
  expect(created.inviteUrl).toContain('/invite/');
  await owner.reload();await expect(owner.getByText(invitee.email,{exact:false})).toBeVisible();
  const listed=await call(clients[1],'list_invites',{workspaceId,limit:50});
  expect(listed.items).toEqual(expect.arrayContaining([expect.objectContaining({id:created.invitation.id,email:invitee.email})]));
  expect(JSON.stringify(listed)).not.toContain(created.inviteUrl);
  await person.goto(created.inviteUrl);
  await person.getByRole('button',{name:'Accept invitation'}).click();
  await expect.poll(async()=> (await stack.request('/workspaces/'+workspaceId+'/members',stack.owner.token,workspaceId)).json().then((rows:{userId:string}[])=>rows.some(row=>row.userId===invitee.id))).toBe(true);
  await owner.reload();await expect(owner.getByLabel(`Role for ${invitee.id}`)).toHaveValue('viewer');
  const again=await call(clients[1],'create_email_invite',{workspaceId,email:invitee.email,role:'editor'});
  expect(await call(clients[0],'revoke_invite',{workspaceId,inviteId:again.invitation.id})).toMatchObject({revoked:true});
  await person.goto(again.inviteUrl);
  await person.getByRole('button',{name:'Accept invitation'}).click();
  await expect(person.getByRole('alert')).toBeVisible();
  const audits=(await stack.pool.query("SELECT key_id,tool,scope,outcome FROM agent_operation_audit WHERE tool IN ('create_email_invite','list_invites','revoke_invite')")).rows;
  expect(audits).toEqual(expect.arrayContaining([{key_id:keys[0].id,tool:'create_email_invite',scope:'workspace:invites:manage',outcome:'success'},{key_id:keys[1].id,tool:'list_invites',scope:'workspace:invites:manage',outcome:'success'},{key_id:keys[0].id,tool:'revoke_invite',scope:'workspace:invites:manage',outcome:'success'}]));
 }finally{await Promise.allSettled([...clients.map(client=>client.close()),...contexts.map(context=>context.close())]);}
});

test('two member agents update the owner roster and an active editor browser',async({browser,stack})=>{
 const scene=await stack.scene('Member authority browser scene');
 const workspaceId=stack.owner.workspaceId,userId=stack.editor.id;
 const keys=await Promise.all([0,1].map(()=>stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['workspace:members:manage']})));
 const clients=keys.map((_,i)=>new Client({name:`member-agent-${i}`,version:'1'}));
 const contexts=await Promise.all([browser.newContext(),browser.newContext()]);
 try{
  await Promise.all(clients.map((client,i)=>client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[i].key}`}}}))));
  const owner=await contexts[0].newPage(),editor=await contexts[1].newPage();
  await login(owner,stack);
  await owner.goto(stack.baseURL+'/w/'+workspaceId+'/settings/members');
  await expect(owner.getByLabel(`Role for ${userId}`)).toHaveValue('editor');
  await openScene(editor,stack,scene,stack.editor);
  expect(await call(clients[0],'set_member_role',{workspaceId,userId,role:'viewer'})).toMatchObject({userId,role:'viewer'});
  await owner.reload();await expect(owner.getByLabel(`Role for ${userId}`)).toHaveValue('viewer');
  await editor.reload();await expect(editor.getByTitle('Rectangle — R or 2',{exact:true})).toHaveCount(0);
  expect(await call(clients[1],'set_member_role',{workspaceId,userId,role:'editor'})).toMatchObject({userId,role:'editor'});
  await owner.reload();await expect(owner.getByLabel(`Role for ${userId}`)).toHaveValue('editor');
  await editor.reload();await expect(editor.getByRole('status')).toHaveText('Saved');
  expect(await call(clients[0],'remove_member',{workspaceId,userId})).toMatchObject({userId,removed:true});
  await owner.reload();await expect(owner.getByLabel(`Role for ${userId}`)).toHaveCount(0);
  expect((await stack.request('/scenes/'+scene.id,stack.editor.token,workspaceId)).status).toBe(404);
  const audits=(await stack.pool.query("SELECT key_id,tool,scope,outcome FROM agent_operation_audit WHERE tool IN ('set_member_role','remove_member')")).rows;
  expect(audits).toEqual(expect.arrayContaining([{key_id:keys[0].id,tool:'set_member_role',scope:'workspace:members:manage',outcome:'success'},{key_id:keys[1].id,tool:'set_member_role',scope:'workspace:members:manage',outcome:'success'},{key_id:keys[0].id,tool:'remove_member',scope:'workspace:members:manage',outcome:'success'}]));
 }finally{await Promise.allSettled([...clients.map(client=>client.close()),...contexts.map(context=>context.close())]);}
});

test('two scene permission agents and fresh browsers see saved overrides and effective access',async({browser,stack})=>{
 const scene=await stack.scene('Scene override browser proof');
 const workspaceId=stack.owner.workspaceId,sceneId=scene.id,userId=stack.editor.id;
 const keys=await Promise.all([0,1].map(()=>stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['scene:permissions:manage'],sceneIds:[sceneId]})));
 const clients=keys.map((_,i)=>new Client({name:`override-agent-${i}`,version:'1'}));
 const contexts=await Promise.all([browser.newContext(),browser.newContext()]);
 try{
  await Promise.all(clients.map((client,i)=>client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[i].key}`}}}))));
  const owner=await contexts[0].newPage(),editor=await contexts[1].newPage();
  await login(owner,stack);
  await owner.goto(stack.baseURL+'/w/'+workspaceId+'/settings/members');
  await owner.getByLabel('Scene permission').selectOption(sceneId);
  const selector=owner.getByLabel(`Override for ${userId}`);
  await expect(selector).toHaveValue('inherit');
  await openScene(editor,stack,scene,stack.editor);
  expect(await call(clients[0],'set_scene_override',{workspaceId,sceneId,userId,role:'viewer'})).toMatchObject({userId,role:'viewer'});
  expect((await call(clients[1],'list_scene_overrides',{workspaceId,sceneId,limit:50})).items).toEqual([expect.objectContaining({userId,role:'viewer'})]);
  await owner.reload();await owner.getByLabel('Scene permission').selectOption(sceneId);
  await expect(owner.getByLabel(`Override for ${userId}`)).toHaveValue('viewer');
  await editor.reload();await expect(editor.getByTitle('Rectangle — R or 2',{exact:true})).toHaveCount(0);
  expect(await call(clients[1],'set_scene_override',{workspaceId,sceneId,userId,role:'editor'})).toMatchObject({userId,role:'editor'});
  await owner.reload();await owner.getByLabel('Scene permission').selectOption(sceneId);
  await expect(owner.getByLabel(`Override for ${userId}`)).toHaveValue('editor');
  await editor.reload();await expect(editor.getByRole('status')).toHaveText('Saved');
  await owner.getByLabel(`Override for ${userId}`).selectOption('inherit');
  await expect(owner.getByLabel(`Override for ${userId}`)).toHaveValue('inherit');
  expect((await call(clients[0],'list_scene_overrides',{workspaceId,sceneId,limit:50})).items).toEqual([]);
 }finally{await Promise.allSettled([...clients.map(client=>client.close()),...contexts.map(context=>context.close())]);}
});

test('two workspace settings agents update name and policy while fresh dashboards see the name',async({browser,stack})=>{
 const workspaceId=stack.owner.workspaceId;
 const keys=await Promise.all([0,1].map(()=>stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['workspace:settings:manage']})));
 const clients=keys.map((_,i)=>new Client({name:`settings-agent-${i}`,version:'1'}));
 const contexts=await Promise.all([browser.newContext(),browser.newContext()]);
 try{
  await Promise.all(clients.map((client,i)=>client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[i].key}`}}}))));
  const owner=await contexts[0].newPage(),editor=await contexts[1].newPage();
  await login(owner,stack);
  await owner.goto(stack.baseURL+'/w/'+workspaceId);
  await login(editor,stack,stack.editor);
  await editor.goto(stack.baseURL+'/w/'+workspaceId);
  const name='Agent settings workspace';
  expect(await call(clients[0],'rename_workspace',{workspaceId,name})).toMatchObject({id:workspaceId,name});
  await owner.reload();await editor.reload();
  await expect(owner.getByRole('heading',{name,exact:true})).toBeVisible();
  await expect(editor.getByRole('heading',{name,exact:true})).toBeVisible();
  const policy=await stack.json(`/workspaces/${workspaceId}/feature-policy`,stack.owner.token,workspaceId,'GET');
  const updated=await call(clients[1],'update_workspace_policy',{workspaceId,requestId:randomUUID(),expectedRevision:policy.revision,patch:{screenShareEnabled:!policy.screenShareEnabled}});
  expect(updated).toMatchObject({revision:String(Number(policy.revision)+1),screenShareEnabled:!policy.screenShareEnabled});
  const ownerRead=await stack.json(`/workspaces/${workspaceId}/feature-policy`,stack.owner.token,workspaceId,'GET');
  expect(ownerRead).toMatchObject({revision:updated.revision,screenShareEnabled:updated.screenShareEnabled});
  const audits=(await stack.pool.query("SELECT key_id,tool,scope,outcome FROM agent_operation_audit WHERE tool IN ('rename_workspace','update_workspace_policy')")).rows;
  expect(audits).toEqual(expect.arrayContaining([{key_id:keys[0].id,tool:'rename_workspace',scope:'workspace:settings:manage',outcome:'success'},{key_id:keys[1].id,tool:'update_workspace_policy',scope:'workspace:settings:manage',outcome:'success'}]));
 }finally{await Promise.allSettled([...clients.map(client=>client.close()),...contexts.map(context=>context.close())]);}
});

test('two share agents and fresh owner/guest browsers enforce link revocation', async ({browser,stack})=>{
  const scene=await stack.scene('Agent shared browser scene');
  const sceneRef={workspaceId:stack.owner.workspaceId,sceneId:scene.id};
  const keys=await Promise.all([0,1].map(()=>stack.json(`/workspaces/${sceneRef.workspaceId}/agent-keys`,stack.owner.token,sceneRef.workspaceId,'POST',{scopes:['scene:share'],sceneIds:[scene.id]})));
  const clients=keys.map((_,i)=>new Client({name:`share-agent-${i}`,version:'1'}));
  const contexts=await Promise.all([browser.newContext(),browser.newContext()]);
  try{
    await Promise.all(clients.map((client,i)=>client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[i].key}`}}}))));
    const owner=await contexts[0].newPage(),guest=await contexts[1].newPage();
    await openScene(owner,stack,scene);
    const created=await call(clients[0],'create_share_link',{sceneRef,requestId:randomUUID(),access:'edit',allowComments:false,password:'guest-pass'});
    expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await guest.goto(stack.baseURL+'/p/'+created.token);
    await guest.getByLabel('Share password').fill('guest-pass');
    await guest.getByRole('button',{name:'Open shared scene'}).click();
    await guest.getByLabel('Display name').fill('Agent guest');
    await guest.getByRole('button',{name:'Open shared scene'}).click();
    await expect(guest.getByRole('status')).toHaveText('Saved');
    await draw(guest);
    await expect(guest.getByRole('status')).toHaveText('Saved');
    await expect.poll(async()=>(await elements(owner)).length).toBe(1);
    const listed=await call(clients[1],'list_share_links',{sceneRef,limit:50});
    expect(listed.items.map((link:{id:string})=>link.id)).toContain(created.id);
    expect(JSON.stringify(listed)).not.toContain(created.token);
    expect(await call(clients[1],'revoke_share_link',{sceneRef,linkId:created.id})).toMatchObject({id:created.id,active:false});
    await expect(guest.getByRole('alert')).toContainText('Access revoked',{timeout:20000});
    await expect(guest.getByTitle('Rectangle — R or 2',{exact:true})).toHaveCount(0);
    const denied=await guest.context().request.post(stack.api+'/api/v1/public/scene-session',{data:{token:created.token,password:'guest-pass'}});
    expect(denied.ok()).toBe(false);
    const audits=(await stack.pool.query("SELECT key_id,tool,scope,outcome FROM agent_operation_audit WHERE tool IN ('create_share_link','list_share_links','revoke_share_link')")).rows;
    expect(audits).toEqual(expect.arrayContaining([{key_id:keys[0].id,tool:'create_share_link',scope:'scene:share',outcome:'success'},{key_id:keys[1].id,tool:'list_share_links',scope:'scene:share',outcome:'success'},{key_id:keys[1].id,tool:'revoke_share_link',scope:'scene:share',outcome:'success'}]));
  }finally{await Promise.allSettled([...clients.map(client=>client.close()),...contexts.map(context=>context.close())]);}
});

test('owner provisions current MCP capabilities from Agent keys page', async ({ browser, stack }) => {
  const scene = await stack.scene('Key provisioning source');
  const context = await browser.newContext();
  const page = await context.newPage();
  const client = new Client({ name: 'ui-provisioned-agent', version: '1' });
  try {
    await login(page, stack);
    await page.goto(stack.baseURL + '/w/' + stack.owner.workspaceId + '/settings/agents');
    await expect(page.getByRole('heading', { name: 'Agent keys', exact: true })).toBeVisible();
    for (const label of ['Manage workspace settings', 'Read shared collections', 'Manage shared collections', 'Manage folders', 'Copy scenes', 'Export scenes']) {
      await page.getByLabel(label).check();
    }
    await page.getByRole('button', { name: 'Create key' }).click();
    const secret = await page.getByLabel('Copy this key now. It will not be shown again.').inputValue();
    expect(secret).toMatch(/^wb_agent_/);
    await client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${secret}` } },
    }));
    const workspaceId = stack.owner.workspaceId;
    expect((await call(client, 'rename_workspace', {workspaceId,name:'UI provisioned workspace'})).name).toBe('UI provisioned workspace');
    expect((await call(client, 'list_collections', { workspaceId })).items).toBeDefined();
    const collection = await call(client, 'create_collection', { workspaceId, requestId: randomUUID(), name: 'Agent UI collection' });
    expect(collection.name).toBe('Agent UI collection');
    const folder = await call(client, 'create_folder', { workspaceId, requestId: randomUUID(), name: 'Agent UI folder', parentId: null });
    expect(folder.name).toBe('Agent UI folder');
    const copy = await call(client, 'duplicate_scene', { workspaceId, sceneId: scene.id, requestId: randomUUID(), title: 'Agent UI copy', folderId: null });
    expect(copy.title).toBe('Agent UI copy');
  } finally { await Promise.allSettled([client.close(), context.close()]); }
});

test('two independent agents and two browsers converge, conflict safely and isolate revocation', async ({ browser, stack }) => {
  const scene = await stack.scene('Four-principal collaboration');
  const sceneRef = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const [firstKey, secondKey] = await Promise.all([
    stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`, stack.owner.token, stack.owner.workspaceId, 'POST', { scopes: ['scene:read', 'scene:write'] }),
    stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`, stack.owner.token, stack.owner.workspaceId, 'POST', { scopes: ['scene:read', 'scene:write'] }),
  ]);
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const first = new Client({ name: 'agent-one', version: '1' });
  const second = new Client({ name: 'agent-two', version: '1' });
  try {
    const [owner, editor] = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([openScene(owner, stack, scene), openScene(editor, stack, scene, stack.editor)]);
    await Promise.all([
      first.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), { requestInit: { headers: { authorization: `Bearer ${firstKey.key}` } } })),
      second.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), { requestInit: { headers: { authorization: `Bearer ${secondKey.key}` } } })),
    ]);
    const [initialFirst, initialSecond] = await Promise.all([call(first, 'get_scene', sceneRef), call(second, 'get_scene', sceneRef)]);
    expect(initialFirst.sequence).toBe(initialSecond.sequence);
    const diagram = (label: string, instanceId: string, requestId: string, expectedSequence: string) => ({
      sceneRef, preset: 'flowchart', instanceId, requestId, expectedSequence,
      data: { nodes: [{ id: 'start', label }], edges: [] },
    });
    const firstWrite = await call(first, 'generate_diagram', diagram('Agent one', 'agent-one', 'agent-one-first', initialFirst.sequence));
    const identicalReplay = await call(first, 'generate_diagram', diagram('Agent one', 'agent-one', 'agent-one-first', initialFirst.sequence));
    expect(identicalReplay.receipt).toEqual(firstWrite.receipt);
    expect(identicalReplay.createdIds).toEqual(firstWrite.createdIds);
    expect((await call(second, 'get_scene', sceneRef)).sequence).toBe(firstWrite.receipt.sequence);
    await expect(call(first, 'generate_diagram', diagram('Changed payload', 'agent-one', 'agent-one-first', initialFirst.sequence)))
      .rejects.toThrow('REQUEST_ID_REUSED');
    expect((await stack.pool.query('SELECT count(*)::int AS count FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2',
      [scene.id, 'agent-one-first'])).rows).toEqual([{ count: 1 }]);
    expect((await call(second, 'get_scene', sceneRef)).sequence).toBe(firstWrite.receipt.sequence);
    let staleCallId = '';
    try {
      await call(second, 'generate_diagram', diagram('Agent two', 'agent-two', 'agent-two-stale', initialSecond.sequence));
      throw new Error('Expected stale agent mutation to conflict');
    } catch (error) {
      expect(String(error)).toContain('CONFLICT');
      staleCallId = (error as { callId?: string }).callId ?? '';
    }
    const refreshed = await call(second, 'get_scene', sceneRef);
    const secondWrite = await call(second, 'generate_diagram', diagram('Agent two', 'agent-two', 'agent-two-retry', refreshed.sequence));
    const agentIds = [...firstWrite.createdIds, ...secondWrite.createdIds];
    await expect.poll(async () => (await elements(owner)).filter((item: any) => agentIds.includes(item.id)).length).toBe(agentIds.length);
    await expect.poll(async () => (await elements(editor)).filter((item: any) => agentIds.includes(item.id)).length).toBe(agentIds.length);

    const nativeFrame = (id: string) => ({ id, type: 'frame', name: id, x: 800, y: 0, width: 400, height: 300, angle: 0, strokeColor: '#111111', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1, index: null, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false });
    const frameIds = ['slideone-agent', 'slidetwo-agent', 'slidethr-agent'] as const;
    const firstFrameArgs = { sceneRef, requestId: 'agent-one-frame', expectedSequence: secondWrite.receipt.sequence, elements: [nativeFrame(frameIds[0])] };
    const firstFrame = await call(first, 'add_elements', firstFrameArgs);
    expect((await call(first, 'add_elements', firstFrameArgs)).receipt).toEqual(firstFrame.receipt);
    await expect(call(second, 'add_elements', { sceneRef, requestId: 'agent-two-stale-frame', expectedSequence: secondWrite.receipt.sequence, elements: [nativeFrame('stale-frame')] })).rejects.toThrow('CONFLICT');
    const secondFrame = await call(second, 'add_elements', { sceneRef, requestId: 'agent-two-frame', expectedSequence: firstFrame.receipt.sequence, elements: [nativeFrame(frameIds[1])] });
    expect(secondFrame.receipt.sequence).not.toBe(firstFrame.receipt.sequence);
    const savedFrames = await call(second, 'get_scene', sceneRef);
    expect(savedFrames.content.presentationOrder).toEqual(frameIds.slice(0, 2));
    for (const page of [owner, editor]) await expect.poll(async () => (await elements(page)).filter((item: any) => frameIds.slice(0, 2).includes(item.id)).length).toBe(2);

    const beforeOwner = new Set((await elements(owner)).filter((item: any) => !item.isDeleted).map((item: any) => item.id));
    await draw(owner, 500);
    await expect(owner.getByRole('status')).toHaveText('Saved');
    const ownerIds = (await elements(owner)).filter((item: any) => !item.isDeleted && !beforeOwner.has(item.id)).map((item: any) => item.id);
    expect(ownerIds).toHaveLength(1);
    await expect.poll(async () => {
      const current = await elements(editor);
      return ownerIds.every(id => current.some((item: any) => item.id === id && !item.isDeleted));
    }).toBe(true);
    const beforeEditor = new Set((await elements(editor)).filter((item: any) => !item.isDeleted).map((item: any) => item.id));
    await draw(editor, 750);
    await expect(editor.getByRole('status')).toHaveText('Saved');
    const editorIds = (await elements(editor)).filter((item: any) => !item.isDeleted && !beforeEditor.has(item.id)).map((item: any) => item.id);
    expect(editorIds).toHaveLength(1);
    const expectedIds = [...agentIds, ...ownerIds, ...editorIds];
    const fields = (items: any[]) => expectedIds.map(id => {
      const item = items.find(value => value.id === id && !value.isDeleted);
      return item && { id, type: item.type, x: item.x, y: item.y, width: item.width, height: item.height, backgroundColor: item.backgroundColor, frameId: item.frameId };
    });
    await expect.poll(async () => fields((await call(second, 'get_scene', sceneRef)).content.elements).every(Boolean)).toBe(true);
    const authoritative = fields((await call(second, 'get_scene', sceneRef)).content.elements);
    await expect.poll(async () => fields(await elements(owner))).toEqual(authoritative);
    await expect.poll(async () => fields(await elements(editor))).toEqual(authoritative);

    for (const [write, key, requestId] of [[firstWrite, firstKey, 'agent-one-first'], [secondWrite, secondKey, 'agent-two-retry']] as const) {
      expect(write.callId).toMatch(/^[0-9a-f-]{36}$/);
      const audit = (await stack.pool.query('SELECT key_id::text,principal_id,tool,outcome FROM agent_operation_audit WHERE correlation_id=$1 AND scene_id=$2', [write.callId, scene.id])).rows;
      expect(audit).toEqual([{ key_id: key.id, principal_id: `agent:${key.id}`, tool: 'generate_diagram', outcome: 'success' }]);
      const receipt = (await stack.pool.query('SELECT principal_type,principal_id,sequence::text FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2', [scene.id, requestId])).rows;
      expect(receipt).toEqual([{ principal_type: 'agent', principal_id: `agent:${key.id}`, sequence: write.receipt.sequence }]);
    }
    expect(staleCallId).toMatch(/^[0-9a-f-]{36}$/);
    expect((await stack.pool.query('SELECT key_id::text,tool,outcome,failure_class FROM agent_operation_audit WHERE correlation_id=$1 AND scene_id=$2', [staleCallId, scene.id])).rows)
      .toEqual([{ key_id: secondKey.id, tool: 'generate_diagram', outcome: 'invalid', failure_class: 'CONFLICT' }]);
    expect((await stack.pool.query('SELECT count(*)::int AS count FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2', [scene.id, 'agent-two-stale'])).rows[0].count).toBe(0);
    const beforeDelete = await call(second, 'get_scene', sceneRef);
    const deletion = await call(second, 'delete_elements', {
      sceneRef, ids: firstWrite.createdIds, requestId: 'agent-two-delete-agent-one', expectedSequence: beforeDelete.sequence,
    });
    const deletedIds = new Set<string>(firstWrite.createdIds);
    for (const page of [owner, editor]) await expect.poll(async () => {
      const current = await elements(page);
      return [...deletedIds].every(id => current.some((item: any) => item.id === id && item.isDeleted));
    }).toBe(true);
    const afterDelete = await call(second, 'get_scene', sceneRef);
    expect(afterDelete.sequence).toBe(deletion.receipt.sequence);
    expect([...deletedIds].every(id => afterDelete.content.elements.some((item: any) => item.id === id && item.isDeleted))).toBe(true);
    expect((await stack.pool.query('SELECT key_id::text,principal_id,tool,outcome FROM agent_operation_audit WHERE correlation_id=$1 AND scene_id=$2',
      [deletion.callId, scene.id])).rows).toEqual([{ key_id: secondKey.id, principal_id: `agent:${secondKey.id}`, tool: 'delete_elements', outcome: 'success' }]);
    expect((await stack.pool.query('SELECT principal_type,principal_id,sequence::text FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2',
      [scene.id, 'agent-two-delete-agent-one'])).rows).toEqual([{ principal_type: 'agent', principal_id: `agent:${secondKey.id}`, sequence: deletion.receipt.sequence }]);
    await stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys/${firstKey.id}`, stack.owner.token, stack.owner.workspaceId, 'DELETE');
    const surviving = await call(second, 'get_scene', sceneRef);
    await expect(call(first, 'get_scene', sceneRef)).rejects.toThrow('UNAUTHENTICATED');
    await expect(call(first, 'generate_diagram', diagram('Revoked', 'agent-one-revoked', 'agent-one-after-revoke', surviving.sequence))).rejects.toThrow('UNAUTHENTICATED');
    await expect(call(first, 'generate_diagram', diagram('Agent one', 'agent-one', 'agent-one-first', initialFirst.sequence))).rejects.toThrow('UNAUTHENTICATED');
    expect((await call(second, 'get_scene', sceneRef)).sequence).toBe(surviving.sequence);
    const afterRevocation = await call(second, 'generate_diagram', diagram('Still connected', 'agent-two-next', 'agent-two-after-revoke', surviving.sequence));
    await expect.poll(async () => (await elements(owner)).some((item: any) => afterRevocation.createdIds.includes(item.id))).toBe(true);
    await second.close();
    const resumed = new Client({ name: 'agent-two-reconnected', version: '1' });
    try {
      await resumed.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), { requestInit: { headers: { authorization: `Bearer ${secondKey.key}` } } }));
      const resumedScene = await call(resumed, 'get_scene', sceneRef);
      expect(resumedScene.content.elements.some((item: any) => afterRevocation.createdIds.includes(item.id))).toBe(true);
      const resumedWrite = await call(resumed, 'generate_diagram', diagram('Reconnected', 'agent-two-resumed', 'agent-two-reconnected', resumedScene.sequence));
      for (const page of [owner, editor]) await expect.poll(async () => {
        const current = await elements(page);
        return resumedWrite.createdIds.every((id: string) => current.some((item: any) => item.id === id && !item.isDeleted));
      }).toBe(true);
      expect((await stack.pool.query('SELECT key_id::text,principal_id,tool,outcome FROM agent_operation_audit WHERE correlation_id=$1 AND scene_id=$2', [resumedWrite.callId, scene.id])).rows)
        .toEqual([{ key_id: secondKey.id, principal_id: `agent:${secondKey.id}`, tool: 'generate_diagram', outcome: 'success' }]);
      await Promise.all([owner.close(), editor.close()]);
      const noBrowserRevision = (await call(resumed, 'get_scene', sceneRef)).sequence;
      const noBrowserWrite = await call(resumed, 'add_elements', { sceneRef, requestId: 'agent-frame-no-browser', expectedSequence: noBrowserRevision, elements: [nativeFrame(frameIds[2])] });
      expect((await call(resumed, 'get_scene', sceneRef)).content.presentationOrder).toEqual(frameIds);
      const reloadContexts = await Promise.all([browser.newContext(), browser.newContext()]);
      contexts.push(...reloadContexts);
      const [ownerReload, editorReload] = await Promise.all(reloadContexts.map(context => context.newPage()));
      await Promise.all([openScene(ownerReload, stack, scene), openScene(editorReload, stack, scene, stack.editor)]);
      for (const page of [ownerReload, editorReload]) await expect.poll(async () => (await elements(page)).some((item: any) => item.id === noBrowserWrite.createdIds[0])).toBe(true);
      for (const page of [ownerReload, editorReload]) {
        await page.getByRole('button', { name: 'Present', exact: true }).first().click();
        const slides = page.getByRole('complementary', { name: 'Slide navigator' }).locator('div > button:first-child');
        await expect(slides).toHaveCount(3);
        for (const [index, id] of frameIds.entries()) {
          await expect(slides.nth(index)).toContainText(String(index + 1));
          await expect(slides.nth(index)).toContainText(id.slice(0, 8));
        }
      }
    } finally { await resumed.close(); }
  } finally {
    await Promise.allSettled([first.close(), second.close(), ...contexts.map(context => context.close())]);
  }
});

test('fresh browsers load text-first agent writes and reject invalid existing-text binding', async ({ browser, stack }) => {
  const scene = await stack.scene('Bound text order');
  const sceneRef = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const keys = await Promise.all([0, 1].map(() => stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`,
    stack.owner.token, stack.owner.workspaceId, 'POST', { scopes: ['scene:read', 'scene:write'] })));
  const clients = [new Client({ name: 'bound-agent-a', version: '1' }), new Client({ name: 'bound-agent-b', version: '1' })];
  const contexts = [] as Awaited<ReturnType<typeof browser.newContext>>[];
  const base = { x: 0, y: 0, width: 120, height: 60, angle: 0, strokeColor: '#111111',
    backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1, strokeStyle: 'solid',
    roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1,
    version: 1, versionNonce: 1, index: null, isDeleted: false, boundElements: null,
    updated: 1, link: null, locked: false };
  const text = (id: string, containerId: string | null) => ({ ...base, id, type: 'text',
    text: id, originalText: id, fontSize: 20, fontFamily: 1, textAlign: 'center',
    verticalAlign: 'middle', autoResize: true, lineHeight: 1.25, containerId });
  try {
    await Promise.all(clients.map((client, index) => client.connect(new StreamableHTTPClientTransport(
      new URL(stack.baseURL + '/mcp'), { requestInit: { headers: { authorization: `Bearer ${keys[index].key}` } } }))));
    const input = { sceneRef, requestId: 'text-first-add', expectedSequence: '0', elements: [
      text('bound-label', 'bound-box'),
      { ...base, id: 'bound-box', type: 'rectangle', boundElements: [{ id: 'bound-label', type: 'text' }] },
      text('early-label', null),
      { ...base, id: 'later-box', type: 'rectangle', x: 200 },
    ] };
    const added = await call(clients[0], 'add_elements', input);
    expect((await call(clients[0], 'add_elements', input)).receipt).toEqual(added.receipt);
    const before = await call(clients[1], 'get_scene', sceneRef);
    expect(before.content.elements.map((item: any) => item.id)).toEqual([
      'bound-box', 'bound-label', 'early-label', 'later-box']);
    await expect(call(clients[1], 'patch_elements', { sceneRef, requestId: 'invalid-late-bind',
      expectedSequence: before.sequence, patches: [
        { id: 'early-label', fields: { containerId: 'later-box' } },
        { id: 'later-box', fields: { boundElements: [{ id: 'early-label', type: 'text' }] } },
      ] })).rejects.toThrow('INVALID_UPDATE');
    expect((await call(clients[1], 'get_scene', sceneRef)).sequence).toBe(before.sequence);
    expect((await stack.pool.query('SELECT count(*)::int AS count FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2',
      [scene.id, 'invalid-late-bind'])).rows[0].count).toBe(0);
    contexts.push(await browser.newContext(), await browser.newContext());
    const pages = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([openScene(pages[0], stack, scene), openScene(pages[1], stack, scene, stack.editor)]);
    for (const page of pages) {
      await expect(page.getByRole('status')).toHaveText('Saved', { timeout: 30_000 });
      await expect.poll(async () => (await elements(page)).find((item: any) => item.id === 'bound-label')?.containerId)
        .toBe('bound-box');
    }
  } finally { await Promise.allSettled([...clients.map(client => client.close()), ...contexts.map(context => context.close())]); }
});

test('two agents rename and star a scene for two fresh browser sessions', async ({ browser, stack }) => {
  const scene=await stack.scene('Before agent metadata');
  const sceneRef={workspaceId:stack.owner.workspaceId,sceneId:scene.id};
  const keys=await Promise.all([0,1].map(()=>stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`,
    stack.owner.token,stack.owner.workspaceId,'POST',{scopes:['scene:manage'],sceneIds:[scene.id]})));
  const clients=[new Client({name:'metadata-agent-a',version:'1'}),new Client({name:'metadata-agent-b',version:'1'})];
  const contexts=[] as Awaited<ReturnType<typeof browser.newContext>>[];
  try {
    await Promise.all(clients.map((client,index)=>client.connect(new StreamableHTTPClientTransport(
      new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[index].key}`}}}))));
    const renamed=await call(clients[0],'rename_scene',{...sceneRef,title:'  Renamed by agents  '});
    expect(renamed).toMatchObject({id:scene.id,title:'Renamed by agents',isStarred:false});
    const starred=await call(clients[1],'set_scene_star',{...sceneRef,isStarred:true});
    expect(starred).toMatchObject({id:scene.id,title:'Renamed by agents',isStarred:true});
    expect(starred).not.toHaveProperty('content');
    contexts.push(await browser.newContext(),await browser.newContext());
    const pages=await Promise.all(contexts.map(context=>context.newPage()));
    await Promise.all([openScene(pages[0],stack,scene),openScene(pages[1],stack,scene,stack.editor)]);
    for(const page of pages){
      await expect(page.getByRole('status')).toHaveText('Saved',{timeout:30000});
      await expect.poll(()=>page.evaluate(async()=>{const s=await import('/src/store/scene-store.ts' as string);
        const current=s.default.getState().activeScene;return current&&{title:current.title,isStarred:current.isStarred};}))
        .toEqual({title:'Renamed by agents',isStarred:true});
    }
  } finally {await Promise.allSettled([...clients.map(client=>client.close()),...contexts.map(context=>context.close())]);}
});

test('two agents manage folders and two fresh dashboards load the same tree', async ({ browser, stack }) => {
  const workspaceId=stack.owner.workspaceId;
  const parentId=randomUUID(),childId=randomUUID();
  for(const [id,name] of [[parentId,'Parent before agents'],[childId,'Child before agents']]) {
    await stack.pool.query('INSERT INTO folders(id,workspace_id,name,path) VALUES ($1,$2,$3,$4)',
      [id,workspaceId,name,`/${id.replaceAll('-','')}/`]);
  }
  const keys=await Promise.all([0,1].map(()=>stack.json(`/workspaces/${workspaceId}/agent-keys`,
    stack.owner.token,workspaceId,'POST',{scopes:['folder:manage'],sceneIds:[]})));
  const clients=[new Client({name:'folder-agent-a',version:'1'}),new Client({name:'folder-agent-b',version:'1'})];
  const contexts=[] as Awaited<ReturnType<typeof browser.newContext>>[];
  try {
    await Promise.all(clients.map((client,index)=>client.connect(new StreamableHTTPClientTransport(
      new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[index].key}`}}}))));
    expect(await call(clients[0],'rename_folder',{workspaceId,folderId:parentId,name:' Shared parent '}))
      .toMatchObject({id:parentId,name:'Shared parent'});
    expect(await call(clients[1],'set_folder_star',{workspaceId,folderId:parentId,isStarred:true}))
      .toMatchObject({id:parentId,isStarred:true});
    expect(await call(clients[0],'move_folder',{workspaceId,folderId:childId,parentId}))
      .toMatchObject({id:childId,parentId});
    const createArgs={workspaceId,requestId:randomUUID(),name:'Created by second agent',parentId:childId};
    const created=await call(clients[1],'create_folder',createArgs);
    expect(created).toMatchObject({name:'Created by second agent',parentId:childId});
    expect((await call(clients[1],'create_folder',createArgs)).id).toBe(created.id);
    expect(await call(clients[0],'trash_folder',{workspaceId,folderId:created.id})).toMatchObject({id:created.id,trashed:true});
    expect((await call(clients[1],'list_trashed_folders',{workspaceId})).items).toEqual([
      expect.objectContaining({id:created.id,restoreSupported:true}),
    ]);
    expect(await call(clients[1],'restore_folder',{workspaceId,folderId:created.id})).toMatchObject({id:created.id,trashed:false});
    contexts.push(await browser.newContext(),await browser.newContext());
    const pages=await Promise.all(contexts.map(context=>context.newPage()));
    await Promise.all([login(pages[0],stack),login(pages[1],stack,stack.editor)]);
    await Promise.all(pages.map(page=>page.goto(`${stack.baseURL}/w/${workspaceId}`)));
    for(const page of pages){
      await expect(page.getByRole('button',{name:'Shared parent'}).first()).toBeVisible();
      await expect.poll(()=>page.evaluate(async()=>{
        const s=await import('/src/store/folder-store.ts' as string);
        return s.default.getState().folders.map((f:any)=>({id:f.id,name:f.name,parentId:f.parentId,isStarred:f.isStarred}));
      })).toEqual(expect.arrayContaining([
        {id:parentId,name:'Shared parent',parentId:null,isStarred:true},
        {id:childId,name:'Child before agents',parentId:parentId,isStarred:false},
        {id:created.id,name:'Created by second agent',parentId:childId,isStarred:false},
      ]));
    }
  } finally {await Promise.allSettled([...clients.map(client=>client.close()),...contexts.map(context=>context.close())]);}
});

test('two agents discuss one scene and two fresh browsers read the thread', async ({ browser, stack }) => {
  const scene=await stack.scene('Agent comment discussion');
  const sceneRef={workspaceId:stack.owner.workspaceId,sceneId:scene.id};
  await stack.pool.query('UPDATE workspace_feature_policies SET comments_enabled=TRUE WHERE workspace_id=$1',[sceneRef.workspaceId]);
  const keys=await Promise.all([0,1].map(()=>stack.json(`/workspaces/${sceneRef.workspaceId}/agent-keys`,
    stack.owner.token,sceneRef.workspaceId,'POST',{scopes:['comment:read','comment:write'],sceneIds:[scene.id]})));
  const clients=[new Client({name:'comment-agent-a',version:'1'}),new Client({name:'comment-agent-b',version:'1'})];
  const contexts=[] as Awaited<ReturnType<typeof browser.newContext>>[];
  try {
    await Promise.all(clients.map((client,index)=>client.connect(new StreamableHTTPClientTransport(
      new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[index].key}`}}}))));
    const before=(await stack.pool.query('SELECT content,content_version FROM scenes WHERE id=$1',[scene.id])).rows[0];
    const created=await call(clients[0],'create_comment_thread',{
      ...sceneRef,requestId:randomUUID(),anchor:{x:10,y:20},body:'Agent A reviewed this scene',
    });
    expect(created).toMatchObject({creatorKind:'agent',creatorName:'Agent',revision:'1'});
    const reply=await call(clients[1],'reply_comment_thread',{
      ...sceneRef,threadId:created.id,requestId:randomUUID(),body:'Agent B suggests a change',
    });
    expect(reply).toMatchObject({authorKind:'agent',authorName:'Agent'});
    const after=(await stack.pool.query('SELECT content,content_version FROM scenes WHERE id=$1',[scene.id])).rows[0];
    expect(after).toEqual(before);
    contexts.push(await browser.newContext(),await browser.newContext());
    const pages=await Promise.all(contexts.map(context=>context.newPage()));
    await Promise.all([openScene(pages[0],stack,scene),openScene(pages[1],stack,scene,stack.editor)]);
    for(const page of pages){
      await page.getByRole('button',{name:'Open comments'}).click();
      await expect(page.getByText('Agent A reviewed this scene')).toBeVisible();
      await expect(page.getByText('Agent B suggests a change')).toBeVisible();
      await expect(page.getByRole('status')).toHaveText('Saved',{timeout:30000});
    }
  } finally {await Promise.allSettled([...clients.map(client=>client.close()),...contexts.map(context=>context.close())]);}
});

test('two agents trash and restore a scene before two browsers reopen it', async ({ browser, stack }) => {
  const scene=await stack.scene('Agent restore scene');
  const sceneRef={workspaceId:stack.owner.workspaceId,sceneId:scene.id};
  const keys=await Promise.all([0,1].map(()=>stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`,
    stack.owner.token,stack.owner.workspaceId,'POST',{scopes:['scene:trash'],sceneIds:[scene.id]})));
  const clients=[new Client({name:'trash-agent-a',version:'1'}),new Client({name:'trash-agent-b',version:'1'})];
  const contexts=[] as Awaited<ReturnType<typeof browser.newContext>>[];
  try {
    await Promise.all(clients.map((client,index)=>client.connect(new StreamableHTTPClientTransport(
      new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[index].key}`}}}))));
    const state=async()=>(await stack.pool.query('SELECT content,content_version,deleted_at FROM scenes WHERE id=$1',[scene.id])).rows[0];
    const original=await state();
    expect((await call(clients[0],'trash_scene',sceneRef)).trashed).toBe(true);
    expect((await call(clients[1],'trash_scene',sceneRef)).trashed).toBe(true);
    const listed=await call(clients[0],'list_trashed_scenes',{workspaceId:sceneRef.workspaceId,limit:1});
    expect(listed.items.map((item:any)=>item.id)).toEqual([scene.id]);
    expect(listed.items[0]).not.toHaveProperty('content');
    expect((await state()).deleted_at).toBeTruthy();
    expect((await call(clients[1],'restore_scene',sceneRef)).trashed).toBe(false);
    expect((await call(clients[0],'restore_scene',sceneRef)).trashed).toBe(false);
    const restored=await state();
    expect(restored.deleted_at).toBeNull();
    expect(restored.content).toEqual(original.content);
    expect(restored.content_version).toBe(original.content_version);
    contexts.push(await browser.newContext(),await browser.newContext());
    const pages=await Promise.all(contexts.map(context=>context.newPage()));
    await Promise.all([openScene(pages[0],stack,scene),openScene(pages[1],stack,scene,stack.editor)]);
    for(const page of pages){
      await expect(page.getByRole('status')).toHaveText('Saved',{timeout:30000});
      await expect.poll(()=>page.evaluate(async()=>{const s=await import('/src/store/scene-store.ts' as string);
        return s.default.getState().activeScene?.id;})).toBe(scene.id);
    }
  } finally {await Promise.allSettled([...clients.map(client=>client.close()),...contexts.map(context=>context.close())]);}
});

test('agent frame append preserves legacy implicit slide order for two fresh browsers', async ({ browser, stack }) => {
  const base = { angle: 0, strokeColor: '#111111', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1,
    strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1,
    version: 1, versionNonce: 1, index: null, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false };
  const ids = ['oldone-frame', 'oldtwo-frame', 'newthree-frame'];
  const frame = (id: string, x: number) => ({ ...base, id, type: 'frame', name: id, x, y: 0, width: 400, height: 300 });
  const scene = await stack.json('/scenes', stack.owner.token, stack.owner.workspaceId, 'POST', {
    title: 'Legacy implicit slide order', content: { elements: [frame(ids[0], 0), frame(ids[1], 500)], appState: {}, files: {} },
  });
  const sceneRef = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const key = await stack.json(`/workspaces/${sceneRef.workspaceId}/agent-keys`, stack.owner.token, sceneRef.workspaceId,
    'POST', { scopes: ['scene:read', 'scene:write'] });
  const client = new Client({ name: 'legacy-frame-agent', version: '1' });
  const contexts = [await browser.newContext(), await browser.newContext()];
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${key.key}` } },
    }));
    const before = await call(client, 'get_scene', sceneRef);
    expect(before.content.presentationOrder ?? []).toEqual([]);
    const added = await call(client, 'add_elements', {
      sceneRef, requestId: 'append-after-implicit', expectedSequence: before.sequence, elements: [frame(ids[2], 1000)],
    });
    expect(added.createdIds).toEqual([ids[2]]);
    expect((await call(client, 'get_scene', sceneRef)).content.presentationOrder).toEqual(ids);
    const pages = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([openScene(pages[0], stack, scene), openScene(pages[1], stack, scene, stack.editor)]);
    for (const page of pages) {
      await expect.poll(async () => (await elements(page)).filter((element: any) => ids.includes(element.id)).length).toBe(3);
      await page.getByRole('button', { name: 'Present', exact: true }).first().click();
      const slides = page.getByRole('complementary', { name: 'Slide navigator' }).locator('div > button:first-child');
      await expect(slides).toHaveCount(3);
      for (const [index, id] of ids.entries()) await expect(slides.nth(index)).toContainText(id.slice(0, 8));
    }
  } finally { await Promise.allSettled([client.close(), ...contexts.map(context => context.close())]); }
});

test('two agents save slide order and two fresh browsers present the same deck', async ({ browser, stack }) => {
  const base = { angle: 0, strokeColor: '#111111', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1,
    strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1,
    version: 1, versionNonce: 1, index: null, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false };
  const ids = ['agent-slide-one', 'agent-slide-two', 'agent-slide-three'];
  const frame = (id: string, x: number) => ({ ...base, id, type: 'frame', name: id, x, y: 0, width: 400, height: 300 });
  const scene = await stack.json('/scenes', stack.owner.token, stack.owner.workspaceId, 'POST', {
    title: 'Agent ordered slides', content: { elements: [frame(ids[0], 0), frame(ids[1], 500)], appState: {}, files: {}, presentationOrder: ids.slice(0, 2) },
  });
  const sceneRef = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const keys = await Promise.all([0, 1].map(() => stack.json(`/workspaces/${sceneRef.workspaceId}/agent-keys`,
    stack.owner.token, sceneRef.workspaceId, 'POST', { scopes: ['scene:read', 'scene:write'] })));
  const clients = [new Client({ name: 'slide-creator', version: '1' }), new Client({ name: 'slide-orderer', version: '1' })];
  const contexts = [await browser.newContext(), await browser.newContext()];
  try {
    await Promise.all(clients.map((client, index) => client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${keys[index].key}` } },
    }))));
    const before = await call(clients[0], 'get_scene', sceneRef);
    const added = await call(clients[0], 'add_elements', {
      sceneRef, requestId: 'agent-add-third-slide', expectedSequence: before.sequence, elements: [frame(ids[2], 1000)],
    });
    const wanted = [ids[2], ids[0], ids[1]];
    const ordered = await call(clients[1], 'reorder_presentation', {
      sceneRef, requestId: 'agent-order-deck', expectedSequence: added.receipt.sequence, frameIds: wanted,
    });
    expect(ordered.receipt.sequence).toBe(String(BigInt(added.receipt.sequence) + 1n));
    expect((await call(clients[0], 'get_scene', sceneRef)).content.presentationOrder).toEqual(wanted);
    const pages = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([openScene(pages[0], stack, scene), openScene(pages[1], stack, scene, stack.editor)]);
    for (const page of pages) {
      await expect.poll(async () => (await elements(page)).filter((element: any) => wanted.includes(element.id)).length).toBe(3);
      await page.getByRole('button', { name: 'Present', exact: true }).first().click();
      const slides = page.getByRole('complementary', { name: 'Slide navigator' }).locator('div > button:first-child');
      await expect(slides).toHaveCount(3);
      for (const [index, id] of wanted.entries()) await expect(slides.nth(index)).toContainText(id.slice(0, 8));
    }
    expect((await stack.pool.query("SELECT count(DISTINCT principal_id) count FROM agent_operation_audit WHERE tool IN ('add_elements','reorder_presentation') AND outcome='success'")).rows[0].count).toBe('2');
  } finally { await Promise.allSettled([...clients.map(client => client.close()), ...contexts.map(context => context.close())]); }
});

test('two agents change durable canvas settings seen by live owner and editor browsers', async ({ browser, stack }) => {
  const scene = await stack.scene('Agent canvas settings');
  const sceneRef = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const keys = await Promise.all([0, 1].map(() => stack.json(`/workspaces/${sceneRef.workspaceId}/agent-keys`,
    stack.owner.token, sceneRef.workspaceId, 'POST', { scopes: ['scene:read', 'scene:write'] })));
  const clients = keys.map((_, index) => new Client({ name: `canvas-settings-${index}`, version: '1' }));
  const contexts = [await browser.newContext(), await browser.newContext()];
  const canvasColors = async (page: import('@playwright/test').Page) => page.locator('canvas.excalidraw__canvas.static').evaluate(canvas => {
    const rendered = canvas as HTMLCanvasElement;
    const context = rendered.getContext('2d');
    if (!context) throw new Error('Static canvas context unavailable');
    const { data } = context.getImageData(Math.floor(rendered.width / 2), Math.floor(rendered.height / 2), 96, 96);
    const colors = new Map<string, number>();
    for (let index = 0; index < data.length; index += 4) {
      const color = `#${Array.from(data.subarray(index, index + 3), byte => byte.toString(16).padStart(2, '0')).join('')}`;
      colors.set(color, (colors.get(color) ?? 0) + 1);
    }
    return [...colors].sort((left, right) => right[1] - left[1]);
  });
  try {
    await Promise.all(clients.map((client, index) => client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${keys[index].key}` } },
    }))));
    const pages = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([openScene(pages[0], stack, scene), openScene(pages[1], stack, scene, stack.editor)]);
    for (const page of pages) {
      await expect.poll(async () => (await canvasColors(page))[0]?.[0]).toBe('#ffffff');
      expect((await canvasColors(page)).length).toBe(1);
    }
    const before = await call(clients[0], 'get_scene', sceneRef);
    const first = await call(clients[0], 'set_canvas_settings', {
      sceneRef, requestId: 'canvas-background', expectedSequence: before.sequence,
      settings: { viewBackgroundColor: '#123456', theme: 'dark' },
    });
    await call(clients[1], 'set_canvas_settings', {
      sceneRef, requestId: 'canvas-grid', expectedSequence: first.receipt.sequence,
      settings: { gridSize: 24, gridModeEnabled: true },
    });
    for (const page of pages) {
      await expect(page.locator('.excalidraw.theme--dark')).toBeVisible();
      await expect.poll(async () => (await canvasColors(page))[0]?.[0]).toBe('#123456');
      await expect.poll(async () => (await canvasColors(page)).length).toBeGreaterThan(1);
      await page.reload();
      await expect(page.locator('.excalidraw.theme--dark')).toBeVisible();
      await expect.poll(async () => (await canvasColors(page))[0]?.[0]).toBe('#123456');
      await expect.poll(async () => (await canvasColors(page)).length).toBeGreaterThan(1);
    }
    const saved = await call(clients[0], 'get_scene', sceneRef);
    expect(saved.content.appState).toMatchObject({ viewBackgroundColor: '#123456', theme: 'dark', gridSize: 24, gridModeEnabled: true });
    expect((await stack.pool.query("SELECT count(DISTINCT principal_id) count FROM agent_operation_audit WHERE tool='set_canvas_settings' AND outcome='success'")).rows[0].count).toBe('2');
  } finally { await Promise.allSettled([...clients.map(client => client.close()), ...contexts.map(context => context.close())]); }
});

test('two agents reorder native draw layers across live owner and editor browsers', async ({ browser, stack }) => {
  const scene = await stack.scene('Agent element order');
  const sceneRef = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const keys = await Promise.all([0, 1].map(() => stack.json(`/workspaces/${sceneRef.workspaceId}/agent-keys`,
    stack.owner.token, sceneRef.workspaceId, 'POST', { scopes: ['scene:read', 'scene:write'] })));
  const clients = keys.map((_, index) => new Client({ name: `layer-agent-${index}`, version: '1' }));
  const contexts = [await browser.newContext(), await browser.newContext()];
  const pixel = (page: import('@playwright/test').Page) => page.locator('canvas.excalidraw__canvas.static').evaluate(canvas => {
    const image = canvas as HTMLCanvasElement;
    const bounds = image.getBoundingClientRect();
    const pixels = image.getContext('2d')?.getImageData(Math.round(350 * image.width / bounds.width), Math.round(195 * image.height / bounds.height), 1, 1).data;
    return pixels ? `#${Array.from(pixels.subarray(0, 3), byte => byte.toString(16).padStart(2, '0')).join('')}` : '';
  });
  try {
    const pages = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([openScene(pages[0], stack, scene), openScene(pages[1], stack, scene, stack.editor)]);
    await Promise.all(clients.map((client, index) => client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${keys[index].key}` } },
    }))));
    const base = { type: 'rectangle', x: 300, y: 150, width: 100, height: 90, angle: 0, fillStyle: 'solid', strokeWidth: 1,
      strokeStyle: 'solid', roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1,
      version: 1, versionNonce: 1, index: null, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false };
    const shapes = [{ ...base, id: 'layer-red', strokeColor: '#ff0000', backgroundColor: '#ff0000' },
      { ...base, id: 'layer-blue', strokeColor: '#0000ff', backgroundColor: '#0000ff' }];
    const before = await call(clients[0], 'get_scene', sceneRef);
    const added = await call(clients[0], 'add_elements', {
      sceneRef, requestId: 'layer-add', expectedSequence: before.sequence, elements: shapes,
    });
    for (const page of pages) {
      await expect.poll(async () => (await elements(page)).map((item: any) => item.id)).toEqual(['layer-red', 'layer-blue']);
      await expect.poll(() => pixel(page)).toBe('#0000ff');
    }
    const reordered = await call(clients[1], 'reorder_elements', {
      sceneRef, requestId: 'layer-reorder', expectedSequence: added.receipt.sequence, elementIds: ['layer-blue', 'layer-red'],
    });
    expect(reordered.receipt.sequence).toBe(String(BigInt(added.receipt.sequence) + 1n));
    for (const page of pages) {
      await expect.poll(async () => (await elements(page)).map((item: any) => item.id)).toEqual(['layer-blue', 'layer-red']);
      await expect.poll(() => pixel(page)).toBe('#ff0000');
      await page.reload();
      await expect.poll(() => pixel(page)).toBe('#ff0000');
    }
    const moved = await call(clients[0], 'move_element', {
      sceneRef, requestId: 'layer-relative-move', expectedSequence: reordered.receipt.sequence,
      elementId: 'layer-blue', position: 'after', anchorId: 'layer-red',
    });
    expect(moved.receipt.sequence).toBe(String(BigInt(reordered.receipt.sequence) + 1n));
    for (const page of pages) {
      await expect.poll(async () => (await elements(page)).map((item: any) => item.id)).toEqual(['layer-red', 'layer-blue']);
      await expect.poll(() => pixel(page)).toBe('#0000ff');
      await page.reload();
      await expect.poll(() => pixel(page)).toBe('#0000ff');
    }
    expect((await call(clients[1], 'get_scene', sceneRef)).content.elements.map((item: any) => item.id)).toEqual(['layer-red', 'layer-blue']);
    expect((await stack.pool.query("SELECT count(DISTINCT principal_id) count FROM agent_operation_audit WHERE tool IN ('add_elements','reorder_elements','move_element') AND outcome='success'")).rows[0].count).toBe('2');
  } finally { await Promise.allSettled([...clients.map(client => client.close()), ...contexts.map(context => context.close())]); }
});

test('two agents capture checkpoints visible to owner and editor history panels',async({browser,stack})=>{
 const scene=await stack.scene('Agent checkpoint capture');
 const sceneRef={workspaceId:stack.owner.workspaceId,sceneId:scene.id};
 await stack.pool.query('UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=$1',[sceneRef.workspaceId]);
 const keys=await Promise.all([0,1].map(()=>stack.json(`/workspaces/${sceneRef.workspaceId}/agent-keys`,stack.owner.token,sceneRef.workspaceId,'POST',{scopes:['version:manage'],sceneIds:[scene.id]})));
 const clients=keys.map((_,index)=>new Client({name:`checkpoint-agent-${index}`,version:'1'}));
 const contexts=await Promise.all([browser.newContext(),browser.newContext()]);
 try{
  const [owner,editor]=await Promise.all(contexts.map(context=>context.newPage()));
  await Promise.all([openScene(owner,stack,scene),openScene(editor,stack,scene,stack.editor)]);
  await draw(owner);
  await expect(owner.getByRole('status')).toHaveText('Saved');
  await expect.poll(async()=>(await elements(editor)).filter((element:any)=>!element.isDeleted).length).toBe(1);
  const sequence=(await stack.pool.query('SELECT sequence::text FROM collab_documents WHERE scene_id=$1',[scene.id])).rows[0].sequence;
  await Promise.all(clients.map((client,index)=>client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[index].key}`}}}))));
  const first=await call(clients[0],'create_scene_version',{sceneRef,requestId:randomUUID(),expectedSequence:sequence,label:'Agent A checkpoint',pinned:true});
  const second=await call(clients[1],'create_scene_version',{sceneRef,requestId:randomUUID(),expectedSequence:sequence,label:'Agent B checkpoint'});
  expect(first.creator).toMatchObject({kind:'agent',id:'agent:'+keys[0].id});
  expect(second.creator).toMatchObject({kind:'agent',id:'agent:'+keys[1].id});
  const edit=await call(clients[0],'update_scene_version',{sceneRef,versionId:first.id,requestId:randomUUID(),expectedRevision:first.metadataRevision,label:'Reviewed by agent A',pinned:false});
  expect(edit).toMatchObject({id:first.id,metadataRevision:'2',label:'Reviewed by agent A',pinned:false});
  for(const page of [owner,editor]){
   await page.getByRole('button',{name:'Open history'}).click();
   await expect(page.getByRole('dialog',{name:'Version history'}).locator('article').filter({hasText:'Reviewed by agent A'}).getByRole('button',{name:'Pin',exact:true})).toBeVisible();
  }
  const secondEdit=await call(clients[1],'update_scene_version',{sceneRef,versionId:first.id,requestId:randomUUID(),expectedRevision:'2',label:'Reviewed by agent B',pinned:true});
  expect(secondEdit).toMatchObject({metadataRevision:'3',label:'Reviewed by agent B',pinned:true});
  expect((await stack.pool.query('SELECT sequence::text FROM collab_documents WHERE scene_id=$1',[scene.id])).rows[0].sequence).toBe(sequence);
  for(const page of [owner,editor]){
   await page.reload();
   await page.getByRole('button',{name:'Open history'}).click();
   await expect(page.getByRole('dialog',{name:'Version history'}).getByText('Reviewed by agent B')).toBeVisible();
   await expect(page.getByRole('dialog',{name:'Version history'}).locator('article').filter({hasText:'Reviewed by agent B'}).getByRole('button',{name:'Unpin',exact:true})).toBeVisible();
   await expect(page.getByRole('dialog',{name:'Version history'}).getByText('Agent B checkpoint')).toBeVisible();
  }
  expect((await stack.pool.query("SELECT count(DISTINCT principal_id) count FROM agent_operation_audit WHERE tool='create_scene_version' AND scope='version:manage' AND outcome='success'")).rows[0].count).toBe('2');
  expect((await stack.pool.query("SELECT count(DISTINCT principal_id) count FROM agent_operation_audit WHERE tool='update_scene_version' AND scope='version:manage' AND outcome='success'")).rows[0].count).toBe('2');
 }finally{await Promise.allSettled([...clients.map(client=>client.close()),...contexts.map(context=>context.close())]);}
});

test('concurrent agent writes from one revision commit once each after refresh and retry', async ({ browser, stack }) => {
  const scene = await stack.scene('Concurrent agent submissions');
  const sceneRef = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const [firstKey, secondKey] = await Promise.all([0, 1].map(() =>
    stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`, stack.owner.token, stack.owner.workspaceId, 'POST', { scopes: ['scene:read', 'scene:write'] })));
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const clients = [new Client({ name: 'concurrent-one', version: '1' }), new Client({ name: 'concurrent-two', version: '1' })];
  try {
    const [owner, editor] = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([openScene(owner, stack, scene), openScene(editor, stack, scene, stack.editor)]);
    await Promise.all(clients.map((client, index) => client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${[firstKey, secondKey][index].key}` } },
    }))));
    const empty = await call(clients[0], 'get_scene', sceneRef);
    await call(clients[0], 'generate_diagram', {
      sceneRef, preset: 'flowchart', instanceId: 'concurrent-base', requestId: 'concurrent-base', expectedSequence: empty.sequence,
      data: { nodes: [{ id: 'node', label: 'Shared shape' }], edges: [] },
    });
    const [firstScene, secondScene] = await Promise.all(clients.map(client => call(client, 'get_scene', sceneRef)));
    expect(firstScene.sequence).toBe(secondScene.sequence);
    const targetId = firstScene.content.elements.find((item: any) => item.type === 'rectangle' && !item.isDeleted)?.id;
    expect(targetId).toBeTruthy();
    const requests = ['concurrent-one-first', 'concurrent-two-first'];
    const input = (index: number, expectedSequence: string, requestId: string) => ({
      sceneRef, requestId, expectedSequence,
      patches: [{ id: targetId, fields: index === 0 ? { strokeColor: '#ff0000' } : { backgroundColor: '#0000ff' } }],
    });
    const results = await Promise.all(clients.map((client, index) => call(client, 'patch_elements', input(index, firstScene.sequence, requests[index]))
      .then(value => ({ index, value, error: '' })).catch(error => ({ index, value: null, error: String(error) }))));
    const success = results.filter(result => result.value);
    const conflict = results.filter(result => result.error.includes('CONFLICT'));
    expect(success).toHaveLength(1);
    expect(conflict, JSON.stringify(results.map(result => ({ index: result.index, success: !!result.value, error: result.error })))).toHaveLength(1);
    const winner = success[0], loser = conflict[0];
    const committed = (await stack.pool.query('SELECT request_id FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=ANY($2::text[])', [scene.id, requests])).rows.map(row => row.request_id);
    expect(committed).toEqual([requests[winner.index]]);
    const refreshed = await call(clients[loser.index], 'get_scene', sceneRef);
    await call(clients[loser.index], 'patch_elements', input(loser.index, refreshed.sequence, `concurrent-${loser.index}-retry`));
    for (const page of [owner, editor]) await expect.poll(async () => {
      const current = await elements(page);
      const shape = current.find((item: any) => item.id === targetId && !item.isDeleted);
      return shape?.strokeColor === '#ff0000' && shape?.backgroundColor === '#0000ff';
    }).toBe(true);
    const projection = await call(clients[winner.index], 'get_scene', sceneRef);
    expect(projection.content.elements.find((item: any) => item.id === targetId && !item.isDeleted))
      .toMatchObject({ strokeColor: '#ff0000', backgroundColor: '#0000ff' });
    expect((await stack.pool.query('SELECT request_id FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=ANY($2::text[]) ORDER BY sequence',
      [scene.id, [...requests, `concurrent-${loser.index}-retry`]])).rows.map(row => row.request_id)).toEqual([requests[winner.index], `concurrent-${loser.index}-retry`]);
  } finally {
    await Promise.allSettled([...clients.map(client => client.close()), ...contexts.map(context => context.close())]);
  }
});

test('three keyed agents preserve independent patches across conflict retries and two browser reloads', async ({ browser, stack }) => {
  const scene = await stack.scene('Three-agent collaboration');
  const sceneRef = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const keys = await Promise.all([0, 1, 2].map(() => stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`,
    stack.owner.token, stack.owner.workspaceId, 'POST', { scopes: ['scene:read', 'scene:write'] })));
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const clients = keys.map((_, index) => new Client({ name: `three-agent-${index}`, version: '1' }));
  try {
    const [owner, editor] = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([openScene(owner, stack, scene), openScene(editor, stack, scene, stack.editor)]);
    await Promise.all(clients.map((client, index) => client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${keys[index].key}` } },
    }))));
    const initial = await call(clients[0], 'get_scene', sceneRef);
    const seed = await call(clients[0], 'generate_diagram', {
      sceneRef, preset: 'flowchart', instanceId: 'three-agent-seed', requestId: 'three-agent-seed', expectedSequence: initial.sequence,
      data: { nodes: [{ id: 'node', label: 'Shared shape' }], edges: [] },
    });
    const reads = await Promise.all(clients.map(client => call(client, 'get_scene', sceneRef)));
    expect(new Set(reads.map(read => read.sequence)).size).toBe(1);
    expect(reads[0].sequence).toBe(seed.receipt.sequence);
    const target = reads[0].content.elements.find((item: any) => item.type === 'rectangle' && !item.isDeleted);
    expect(target).toBeTruthy();
    const fields = [{ strokeColor: '#ff0000' }, { backgroundColor: '#0000ff' }, { opacity: 71 }];
    const input = (index: number, expectedSequence: string, requestId: string) => ({
      sceneRef, requestId, expectedSequence, patches: [{ id: target.id, fields: fields[index] }],
    });
    const attempts = await Promise.allSettled(clients.map((client, index) =>
      call(client, 'patch_elements', input(index, reads[index].sequence, `three-agent-first-${index}`))));
    const winners = attempts.flatMap((result, index) => result.status === 'fulfilled' ? [{ index, write: result.value }] : []);
    const losers = attempts.flatMap((result, index) => result.status === 'rejected' ? [{ index, error: result.reason }] : []);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(2);
    for (const loser of losers) expect(String(loser.error)).toContain('CONFLICT');
    expect(winners[0].write.receipt.sequence).toBe((BigInt(seed.receipt.sequence) + 1n).toString());
    const accepted = [{ ...winners[0], requestId: `three-agent-first-${winners[0].index}` }];
    for (const loser of losers) {
      const fresh = await call(clients[loser.index], 'get_scene', sceneRef);
      const requestId = `three-agent-retry-${loser.index}`;
      const write = await call(clients[loser.index], 'patch_elements', input(loser.index, fresh.sequence, requestId));
      accepted.push({ index: loser.index, write, requestId });
    }
    const final = await call(clients[0], 'get_scene', sceneRef);
    expect(final.sequence).toBe((BigInt(seed.receipt.sequence) + 3n).toString());
    const finalTarget = final.content.elements.find((item: any) => item.id === target.id);
    expect(finalTarget).toMatchObject({ strokeColor: '#ff0000', backgroundColor: '#0000ff', opacity: 71 });
    const select = (page: typeof owner) => elements(page).then(items => {
      const item = items.find((value: any) => value.id === target.id);
      return item && { strokeColor: item.strokeColor, backgroundColor: item.backgroundColor, opacity: item.opacity };
    });
    for (const page of [owner, editor]) {
      await expect.poll(() => select(page)).toEqual({ strokeColor: '#ff0000', backgroundColor: '#0000ff', opacity: 71 });
      await page.reload();
      await expect(page.getByRole('status')).toHaveText('Saved', { timeout: 30000 });
      await expect.poll(() => select(page)).toEqual({ strokeColor: '#ff0000', backgroundColor: '#0000ff', opacity: 71 });
    }
    for (const { index, write, requestId } of accepted) {
      expect((await stack.pool.query('SELECT key_id::text,tool,outcome FROM agent_operation_audit WHERE correlation_id=$1 AND scene_id=$2',
        [write.callId, scene.id])).rows).toEqual([{ key_id: keys[index].id, tool: 'patch_elements', outcome: 'success' }]);
      expect((await stack.pool.query('SELECT principal_id,sequence::text FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2',
        [scene.id, requestId])).rows).toEqual([{ principal_id: `agent:${keys[index].id}`, sequence: write.receipt.sequence }]);
    }
    for (const { index, error } of losers) {
      expect((await stack.pool.query('SELECT key_id::text,tool,outcome,failure_class FROM agent_operation_audit WHERE correlation_id=$1 AND scene_id=$2',
        [(error as { callId?: string }).callId, scene.id])).rows).toEqual([{ key_id: keys[index].id, tool: 'patch_elements', outcome: 'invalid', failure_class: 'CONFLICT' }]);
      expect((await stack.pool.query('SELECT count(*)::int AS count FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2',
        [scene.id, `three-agent-first-${index}`])).rows).toEqual([{ count: 0 }]);
    }
  } finally {
    await Promise.allSettled([...clients.map(client => client.close()), ...contexts.map(context => context.close())]);
  }
});

test('agent export stays principal-bound and revision-frozen while another agent edits', async ({ browser, stack }) => {
  const scene = await stack.scene('Agent export isolation');
  const sceneRef = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const keys = await Promise.all([0, 1].map(() => stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`,
    stack.owner.token, stack.owner.workspaceId, 'POST', { scopes: ['scene:read', 'scene:write', 'scene:export'] })));
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const clients = [new Client({ name: 'export-agent', version: '1' }), new Client({ name: 'writer-agent', version: '1' })];
  const download = (url: string, key: string) => fetch(url, { headers: { authorization: `Bearer ${key}` } });
  try {
    const [owner, editor] = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([openScene(owner, stack, scene), openScene(editor, stack, scene, stack.editor)]);
    await Promise.all(clients.map((client, index) => client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${keys[index].key}` } },
    }))));
    const initial = await call(clients[0], 'get_scene', sceneRef);
    const oldArtifact = await call(clients[0], 'export_scene', { sceneRef, format: 'json' });
    expect(oldArtifact.revision).toBe(initial.sequence);
    expect((await download(oldArtifact.url, keys[1].key)).status).toBe(404);
    const oldResponse = await download(oldArtifact.url, keys[0].key);
    expect(oldResponse.status).toBe(200);
    const oldContent = await oldResponse.json();
    const write = await call(clients[1], 'generate_diagram', {
      sceneRef, preset: 'flowchart', instanceId: 'agent-export-race', requestId: 'agent-export-writer',
      expectedSequence: initial.sequence, data: { nodes: [{ id: 'start', label: 'After snapshot' }], edges: [] },
    });
    for (const page of [owner, editor]) await expect.poll(async () => {
      const current = await elements(page);
      return write.createdIds.every((id: string) => current.some((item: any) => item.id === id && !item.isDeleted));
    }).toBe(true);
    const retained = await download(oldArtifact.url, keys[0].key);
    expect(retained.status).toBe(200);
    expect(await retained.json()).toEqual(oldContent);
    expect(oldContent.elements.some((item: any) => write.createdIds.includes(item.id))).toBe(false);
    const freshArtifact = await call(clients[0], 'export_scene', { sceneRef, format: 'json' });
    expect(freshArtifact.revision).toBe(write.receipt.sequence);
    const freshResponse = await download(freshArtifact.url, keys[0].key);
    expect(freshResponse.status).toBe(200);
    const freshContent = await freshResponse.json();
    expect(write.createdIds.every((id: string) => freshContent.elements.some((item: any) => item.id === id && !item.isDeleted))).toBe(true);
    expect((await download(freshArtifact.url, keys[1].key)).status).toBe(404);
    await stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys/${keys[0].id}`, stack.owner.token,
      stack.owner.workspaceId, 'DELETE');
    expect((await download(oldArtifact.url, keys[0].key)).status).toBe(401);
    expect((await download(freshArtifact.url, keys[0].key)).status).toBe(401);
    const surviving = await call(clients[1], 'export_scene', { sceneRef, format: 'json' });
    expect(surviving.revision).toBe(write.receipt.sequence);
    expect((await download(surviving.url, keys[1].key)).status).toBe(200);
  } finally { await Promise.allSettled([...clients.map(client => client.close()), ...contexts.map(context => context.close())]); }
});

test('two agents move a nested frame group atomically across two browsers', async ({ browser, stack }) => {
  const base = { angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1,
    strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], roundness: null, seed: 1, version: 1,
    versionNonce: 1, index: null, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false };
  const originals = [
    { ...base, id: 'outer-frame', type: 'frame', x: 0, y: 0, width: 360, height: 240, frameId: null, name: 'Outer' },
    { ...base, id: 'outer-child', type: 'rectangle', x: 220, y: 100, width: 60, height: 50, frameId: 'outer-frame' },
    { ...base, id: 'inner-frame', type: 'frame', x: 60, y: 60, width: 120, height: 100, frameId: 'outer-frame', name: 'Inner' },
    { ...base, id: 'inner-child', type: 'rectangle', x: 80, y: 80, width: 40, height: 30, frameId: 'inner-frame' },
  ];
  const scene = await stack.json('/scenes', stack.owner.token, stack.owner.workspaceId, 'POST', {
    title: 'Agent frame movement', content: { elements: originals, appState: {}, files: {}, presentationOrder: ['outer-frame'] },
  });
  const sceneRef = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const keys = await Promise.all([0, 1].map(() => stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`, stack.owner.token,
    stack.owner.workspaceId, 'POST', { scopes: ['scene:read', 'scene:write'] })));
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const clients = [new Client({ name: 'frame-agent-one', version: '1' }), new Client({ name: 'frame-agent-two', version: '1' })];
  const select = (items: any[]) => originals.map(original => {
    const item = items.find(value => value.id === original.id && !value.isDeleted);
    return item && { id: item.id, x: item.x, y: item.y, frameId: item.frameId };
  });
  const shifted = (dx: number, dy: number) => originals.map(item => ({ id: item.id, x: item.x + dx, y: item.y + dy, frameId: item.frameId }));
  try {
    const [owner, editor] = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([openScene(owner, stack, scene), openScene(editor, stack, scene, stack.editor)]);
    await Promise.all(clients.map((client, index) => client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${keys[index].key}` } },
    }))));
    const [firstRead, secondRead] = await Promise.all(clients.map(client => call(client, 'get_scene', sceneRef)));
    expect(firstRead.sequence).toBe(secondRead.sequence);
    const patch = (items: any[], dx: number, dy: number, requestId: string, expectedSequence: string) => ({
      sceneRef, requestId, expectedSequence,
      patches: items.filter(item => originals.some(original => original.id === item.id)).map(item => ({ id: item.id, fields: { x: item.x + dx, y: item.y + dy } })),
    });
    const firstWrite = await call(clients[0], 'patch_elements', patch(firstRead.content.elements, 100, 50, 'frame-agent-first', firstRead.sequence));
    expect(firstWrite.receipt.sequence).toBe((BigInt(firstRead.sequence) + 1n).toString());
    for (const page of [owner, editor]) await expect.poll(async () => select(await elements(page))).toEqual(shifted(100, 50));
    await expect(call(clients[1], 'patch_elements', patch(secondRead.content.elements, 20, 10, 'frame-agent-stale', secondRead.sequence)))
      .rejects.toThrow('CONFLICT');
    const afterConflict = await call(clients[1], 'get_scene', sceneRef);
    expect(afterConflict.sequence).toBe(firstWrite.receipt.sequence);
    expect(select(afterConflict.content.elements)).toEqual(shifted(100, 50));
    expect((await stack.pool.query('SELECT count(*)::int AS count FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2',
      [scene.id, 'frame-agent-stale'])).rows[0].count).toBe(0);
    const secondWrite = await call(clients[1], 'patch_elements', patch(afterConflict.content.elements, 20, 10, 'frame-agent-retry', afterConflict.sequence));
    const final = shifted(120, 60);
    for (const page of [owner, editor]) await expect.poll(async () => select(await elements(page))).toEqual(final);
    expect(select((await call(clients[0], 'get_scene', sceneRef)).content.elements)).toEqual(final);
    for (const [write, key, requestId] of [[firstWrite, keys[0], 'frame-agent-first'], [secondWrite, keys[1], 'frame-agent-retry']] as const) {
      expect((await stack.pool.query('SELECT key_id::text,tool,outcome FROM agent_operation_audit WHERE correlation_id=$1 AND scene_id=$2',
        [write.callId, scene.id])).rows).toEqual([{ key_id: key.id, tool: 'patch_elements', outcome: 'success' }]);
      expect((await stack.pool.query('SELECT principal_type,principal_id,sequence::text FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2',
        [scene.id, requestId])).rows).toEqual([{ principal_type: 'agent', principal_id: `agent:${key.id}`, sequence: write.receipt.sequence }]);
    }
  } finally {
    await Promise.allSettled([...clients.map(client => client.close()), ...contexts.map(context => context.close())]);
  }
});

test('two agents preserve native bindings and strokes across two browser reloads', async ({ browser, stack }) => {
  const scene = await stack.scene('Agent native element types');
  const sceneRef = { workspaceId: stack.owner.workspaceId, sceneId: scene.id };
  const keys = await Promise.all([0, 1].map(() => stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`,
    stack.owner.token, stack.owner.workspaceId, 'POST', { scopes: ['scene:read', 'scene:write'] })));
  const clients = [new Client({ name: 'native-agent-one', version: '1' }), new Client({ name: 'native-agent-two', version: '1' })];
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  const base = { angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid',
    strokeWidth: 1, strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], roundness: null,
    seed: 1, version: 1, versionNonce: 1, index: null, isDeleted: false, boundElements: null,
    updated: 1, link: null, locked: false };
  const shape = (id: string, type: string, x: number, y: number, width: number, height: number, extra = {}) =>
    ({ ...base, id, type, x, y, width, height, frameId: 'native-frame', ...extra });
  const native = [
    shape('native-label', 'text', 60, 70, 100, 40, { fontSize: 20, fontFamily: 1, text: 'Agent label',
      textAlign: 'left', verticalAlign: 'middle', containerId: 'native-rect', originalText: 'Agent label',
      autoResize: true, lineHeight: 1.25 }),
    shape('native-rect', 'rectangle', 50, 50, 120, 80, { boundElements: [{ id: 'native-label', type: 'text' }, { id: 'native-arrow', type: 'arrow' }] }),
    shape('native-ellipse', 'ellipse', 400, 50, 120, 80, { boundElements: [{ id: 'native-arrow', type: 'arrow' }] }),
    shape('native-arrow', 'arrow', 170, 90, 230, 0, { points: [[0, 0], [230, 0]], lastCommittedPoint: null,
      startBinding: { elementId: 'native-rect', focus: 0, gap: 2 }, endBinding: { elementId: 'native-ellipse', focus: 0, gap: 2 },
      startArrowhead: null, endArrowhead: 'arrow', elbowed: false }),
    shape('native-line', 'line', 50, 200, 100, 0, { points: [[0, 0], [100, 0]], lastCommittedPoint: null,
      startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: null }),
    shape('native-stroke', 'freedraw', 200, 220, 30, 10, { points: [[0, 0], [15, 10], [30, 0]],
      pressures: [0.5, 0.5, 0.5], simulatePressure: false, lastCommittedPoint: null }),
    shape('native-diamond', 'diamond', 400, 200, 100, 80),
    shape('native-frame', 'frame', 0, 0, 700, 500, { frameId: null, name: 'Native slide' }),
    shape('native-magic', 'magicframe', 760, 0, 200, 150, { frameId: null, name: 'Not a slide' }),
  ];
  const IDs = new Set(native.map(item => item.id));
  const inspect = (items: any[]) => items.filter(item => IDs.has(item.id) && !item.isDeleted).map(item => ({
    id: item.id, type: item.type, frameId: item.frameId,
    ...(item.type === 'text' ? { containerId: item.containerId, text: item.text } : {}),
    ...(item.type === 'arrow' ? { start: item.startBinding?.elementId, end: item.endBinding?.elementId } : {}),
    ...(item.type === 'freedraw' ? { points: item.points?.length } : {}),
  })).sort((a, b) => a.id.localeCompare(b.id));
  const expected = inspect(native);
  try {
    const [owner, editor] = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all([openScene(owner, stack, scene), openScene(editor, stack, scene, stack.editor)]);
    await Promise.all(clients.map((client, index) => client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL + '/mcp'), {
      requestInit: { headers: { authorization: `Bearer ${keys[index].key}` } },
    }))));
    const before = await call(clients[0], 'get_scene', sceneRef);
    const added = await call(clients[0], 'add_elements', {
      sceneRef, requestId: 'native-types-create', expectedSequence: before.sequence, elements: native,
    });
    expect(new Set(added.createdIds)).toEqual(IDs);
    expect(added.receipt.sequence).toBe((BigInt(before.sequence) + 1n).toString());
    const after = await call(clients[1], 'get_scene', sceneRef);
    expect(inspect(after.content.elements)).toEqual(expected);
    expect(after.content.elements.findIndex((item: any) => item.id === 'native-rect')).toBeLessThan(
      after.content.elements.findIndex((item: any) => item.id === 'native-label'));
    expect(after.content.presentationOrder).toEqual(['native-frame']);
    for (const page of [owner, editor]) await expect.poll(async () => inspect(await elements(page))).toEqual(expected);

    await expect(call(clients[1], 'add_elements', {
      sceneRef, requestId: 'native-types-bad-binding', expectedSequence: after.sequence,
      elements: [shape('bad-arrow', 'arrow', 0, 0, 10, 0, { points: [[0, 0], [10, 0]], lastCommittedPoint: null,
        startBinding: { elementId: 'missing-shape', focus: 0, gap: 2 }, endBinding: null,
        startArrowhead: null, endArrowhead: 'arrow' })],
    })).rejects.toThrow('INVALID_UPDATE');
    expect((await call(clients[1], 'get_scene', sceneRef)).sequence).toBe(after.sequence);
    expect((await stack.pool.query('SELECT count(*)::int AS count FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2',
      [scene.id, 'native-types-bad-binding'])).rows[0].count).toBe(0);

    const patched = await call(clients[1], 'patch_elements', {
      sceneRef, requestId: 'native-types-patch', expectedSequence: after.sequence,
      patches: [{ id: 'native-diamond', fields: { backgroundColor: '#ffcc00' } }],
    });
    expect(patched.receipt.sequence).toBe((BigInt(after.sequence) + 1n).toString());
    for (const page of [owner, editor]) {
      await expect.poll(async () => (await elements(page)).find((item: any) => item.id === 'native-diamond')?.backgroundColor).toBe('#ffcc00');
      await page.reload();
      await expect(page.getByRole('status')).toHaveText('Saved', { timeout: 30_000 });
      await expect.poll(() => page.evaluate(async () => {
        const sceneStore = await import('/src/store/scene-store.ts' as string);
        return !!sceneStore.default.getState().activeScene;
      })).toBe(true);
      await expect.poll(async () => inspect(await elements(page))).toEqual(expected);
      await expect.poll(async () => (await elements(page)).find((item: any) => item.id === 'native-diamond')?.backgroundColor).toBe('#ffcc00');
    }
    expect(inspect((await call(clients[0], 'get_scene', sceneRef)).content.elements)).toEqual(expected);
    for (const [write, key, tool, requestId] of [[added, keys[0], 'add_elements', 'native-types-create'],
      [patched, keys[1], 'patch_elements', 'native-types-patch']] as const) {
      expect((await stack.pool.query('SELECT key_id::text,tool,outcome FROM agent_operation_audit WHERE correlation_id=$1 AND scene_id=$2',
        [write.callId, scene.id])).rows).toEqual([{ key_id: key.id, tool, outcome: 'success' }]);
      expect((await stack.pool.query('SELECT principal_type,principal_id,sequence::text FROM collab_mutation_audit WHERE scene_id=$1 AND request_id=$2',
        [scene.id, requestId])).rows).toEqual([{ principal_type: 'agent', principal_id: `agent:${key.id}`, sequence: write.receipt.sequence }]);
    }
  } finally { await Promise.allSettled([...clients.map(client => client.close()), ...contexts.map(context => context.close())]); }
});
