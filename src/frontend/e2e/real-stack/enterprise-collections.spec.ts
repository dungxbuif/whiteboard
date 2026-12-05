import { randomUUID } from 'node:crypto';
import { expect, test } from './fixtures';
import { login } from './browser';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

test('collections keep ACL, deep-link, mobile and scene-location behavior', async ({ browser, stack }) => {
  await stack.pool.query('UPDATE workspace_feature_policies SET collections_enabled=true WHERE workspace_id=$1', [stack.owner.workspaceId]);
  const launch = await stack.scene('Launch board');
  const review = await stack.scene('Review board');
  const before = await stack.pool.query('SELECT folder_id FROM scenes WHERE workspace_id=$1 AND id=$2', [stack.owner.workspaceId, launch.id]);

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const editorContext = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const viewerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await login(page, stack);
    await page.goto(`${stack.baseURL}/w/${stack.owner.workspaceId}`);
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.getByRole('button', { name: 'New collection' }).click();
    await page.getByLabel('Collection name').fill('Launch plans');
    await page.getByLabel('Collection visibility').selectOption('workspace');
    await page.getByRole('form', { name: 'Create collection' }).press('Enter');
    const link = page.getByRole('link', { name: /Launch plans/ });
    await expect(link).toBeVisible();
    await page.getByLabel('Filter collections').fill('launch');
    await link.click();
    await expect(page).toHaveURL(/\/collections\/[0-9a-f-]+$/);
    await expect(page.getByRole('heading', { name: 'Launch plans' })).toBeVisible();
    const collectionId = page.url().split('/').pop()!;

    const created = await stack.json(`/workspaces/${stack.owner.workspaceId}/collections/${collectionId}`, stack.owner.token, stack.owner.workspaceId);
    expect(created.mine).toBe(true);
    expect(created.canSetPrivate).toBe(true);
    let value = await stack.json(`/workspaces/${stack.owner.workspaceId}/collections/${collectionId}/scenes`, stack.owner.token, stack.owner.workspaceId, 'POST', { requestId: randomUUID(), expectedRevision: created.revision, sceneId: launch.id });
    value = await stack.json(`/workspaces/${stack.owner.workspaceId}/collections/${collectionId}/scenes`, stack.owner.token, stack.owner.workspaceId, 'POST', { requestId: randomUUID(), expectedRevision: value.revision, sceneId: review.id });
    await page.reload();
    await expect(page.getByRole('link', { name: 'Open Launch board' })).toBeVisible();
    await page.getByRole('button', { name: 'Remove Launch board' }).click();
    await expect(page.getByRole('link', { name: 'Open Launch board' })).toHaveCount(0);
    const after = await stack.pool.query('SELECT folder_id FROM scenes WHERE workspace_id=$1 AND id=$2', [stack.owner.workspaceId, launch.id]);
    expect(after.rows[0].folder_id).toBe(before.rows[0].folder_id);

    const privateCollection = await stack.json(`/workspaces/${stack.owner.workspaceId}/collections`, stack.editor.token, stack.owner.workspaceId, 'POST', { requestId: randomUUID(), name: 'Editor private', visibility: 'private' });
    const denied = await stack.request(`/workspaces/${stack.owner.workspaceId}/collections/${privateCollection.id}`, stack.owner.token, stack.owner.workspaceId);
    expect(denied.status).toBe(404);
    const malformed = await stack.request(`/workspaces/${stack.owner.workspaceId}/collections?limit=abc`, stack.owner.token, stack.owner.workspaceId);
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ code: 'INVALID_INPUT' });

    const editor = await editorContext.newPage();
    await login(editor, stack, stack.editor);
    await editor.goto(`${stack.baseURL}/w/${stack.owner.workspaceId}/collections/${collectionId}`);
    await editor.getByRole('button', { name: 'Edit collection' }).click();
    await expect(editor.getByRole('option', { name: 'Private' })).toHaveCount(0);

    const viewer = await viewerContext.newPage();
    await login(viewer, stack, stack.viewer);
    await viewer.goto(`${stack.baseURL}/w/${stack.owner.workspaceId}/collections/${collectionId}`);
    await expect(viewer.getByRole('heading', { name: 'Launch plans' })).toBeVisible();
    await expect(viewer.getByRole('button', { name: 'Delete collection' })).toHaveCount(0);
    await expect(viewer.getByRole('button', { name: /Remove/ })).toHaveCount(0);
  } finally {
    await context.close();
    await editorContext.close();
    await viewerContext.close();
  }
});

test('two MCP agents organize a shared collection seen by fresh browsers', async ({ browser, stack }) => {
  await stack.pool.query('UPDATE workspace_feature_policies SET collections_enabled=true WHERE workspace_id=$1',[stack.owner.workspaceId]);
  const scene=await stack.scene('Agent launch board');
  const keys=[] as string[];
  for(let index=0;index<2;index++){
    const issued=await stack.json(`/workspaces/${stack.owner.workspaceId}/agent-keys`,stack.owner.token,stack.owner.workspaceId,'POST',{scopes:['collection:manage','collection:read','scene:read'],sceneIds:[]});
    keys.push(issued.key);
  }
  const clients:Client[]=[];
  const contexts=[] as Awaited<ReturnType<typeof browser.newContext>>[];
  try{
    for(const [index,key] of keys.entries()){
      const client=new Client({name:`collection-agent-${index}`,version:'1'});
      await client.connect(new StreamableHTTPClientTransport(new URL(stack.mcp+'/mcp'),{requestInit:{headers:{Authorization:`Bearer ${key}`}}}));
      clients.push(client);
    }
    const call=async(client:Client,name:string,args:Record<string,unknown>)=>{
      const result=await client.callTool({name,arguments:args});
      expect(result.isError).not.toBe(true);
      return JSON.parse((result.content as {text:string}[])[0].text) as Record<string,any>;
    };
    const workspaceId=stack.owner.workspaceId;
    const created=await call(clients[0],'create_collection',{workspaceId,requestId:randomUUID(),name:'Agent launch plans'});
    const added=await call(clients[1],'add_scene_to_collection',{workspaceId,collectionId:created.id,sceneId:scene.id,requestId:randomUUID(),expectedRevision:created.revision});
    expect(added).toMatchObject({id:created.id,sceneCount:1});
    for(const account of [stack.owner,stack.editor]){
      const context=await browser.newContext({viewport:{width:1024,height:768}});contexts.push(context);
      const page=await context.newPage();
      await login(page,stack,account);
      await page.goto(`${stack.baseURL}/w/${workspaceId}/collections/${created.id}`);
      await expect(page.getByRole('heading',{name:'Agent launch plans'})).toBeVisible();
      await expect(page.getByRole('link',{name:'Open Agent launch board'})).toBeVisible();
    }
    const renamed=await call(clients[0],'update_collection',{workspaceId,collectionId:created.id,requestId:randomUUID(),expectedRevision:added.revision,name:'Agent renamed plans'});
    expect(renamed.name).toBe('Agent renamed plans');
    for(const context of contexts){
      const page=context.pages()[0];await page.reload();
      await expect(page.getByRole('heading',{name:'Agent renamed plans'})).toBeVisible();
    }
  } finally {
    await Promise.all(clients.map(client=>client.close()));
    await Promise.all(contexts.map(context=>context.close()));
  }
});
