import { z } from 'zod';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { GoClient } from './go-client.js';

const id=z.uuid();
const sceneRef={workspaceId:id,sceneId:id};
const threadRef={...sceneRef,threadId:id};
const messageRef={...threadRef,messageId:id};
const page={cursor:id.optional(),limit:z.number().int().min(1).max(50).default(50)};
const requestId=id;
const revision=z.string().regex(/^[1-9][0-9]*$/);
const body=z.string().min(1).refine(value=>[...value].length<=4000 && value.trim().length>0);
const anchor=z.object({elementId:z.string().min(1).max(255).optional(),x:z.number().finite(),y:z.number().finite()}).strict();

const schemas={
  list_comment_threads:z.object({...sceneRef,...page}).strict(),
  get_comment_thread:z.object({...threadRef,...page}).strict(),
  create_comment_thread:z.object({...sceneRef,requestId,anchor,body}).strict(),
  reply_comment_thread:z.object({...threadRef,requestId,body}).strict(),
  edit_comment_message:z.object({...messageRef,requestId,expectedRevision:revision,body}).strict(),
  delete_comment_message:z.object({...messageRef,requestId,expectedRevision:revision}).strict(),
  set_comment_thread_resolved:z.object({...threadRef,requestId,expectedRevision:revision,resolved:z.boolean()}).strict(),
};
const descriptions:Record<keyof typeof schemas,string>={
  list_comment_threads:'Page comment threads in a scene. Requires comment:read and current scene access.',
  get_comment_thread:'Read one comment thread and up to 50 messages. Requires comment:read.',
  create_comment_thread:'Create an anchored thread with an exact request ID. Requires comment:write and current scene edit access.',
  reply_comment_thread:'Reply to an existing thread with an exact request ID. Requires comment:write.',
  edit_comment_message:'Edit your own agent message at its expected revision. Requires comment:write.',
  delete_comment_message:'Delete your own agent message at its expected revision. Requires comment:write.',
  set_comment_thread_resolved:'Set a thread resolved/open at its expected revision. Requires comment:write and current scene edit access.',
};
export const commentTools:Tool[]=Object.entries(schemas).map(([name,schema])=>({
  name,description:descriptions[name as keyof typeof schemas],inputSchema:z.toJSONSchema(schema) as Tool['inputSchema'],
  annotations:{readOnlyHint:name==='list_comment_threads'||name==='get_comment_thread',destructiveHint:name==='delete_comment_message',idempotentHint:true,openWorldHint:false},
}));

export async function callCommentTool(name:string,args:unknown,api:GoClient):Promise<Record<string,unknown>|undefined>{
  if(!(name in schemas))return undefined;
  const a=schemas[name as keyof typeof schemas].parse(args) as Record<string,unknown>;
  const base=`/api/v1/agent/workspaces/${a.workspaceId}/scenes/${a.sceneId}/comment-threads`;
  switch(name){
    case 'list_comment_threads':{
      const query=new URLSearchParams({limit:String(a.limit),...(a.cursor?{cursor:String(a.cursor)}:{})});
      return api.request(`${base}?${query}`);
    }
    case 'get_comment_thread':{
      const query=new URLSearchParams({limit:String(a.limit),...(a.cursor?{cursor:String(a.cursor)}:{})});
      return api.request(`${base}/${a.threadId}?${query}`);
    }
    case 'create_comment_thread':return api.request(base,'POST',{requestId:a.requestId,anchor:a.anchor,body:a.body});
    case 'reply_comment_thread':return api.request(`${base}/${a.threadId}/replies`,'POST',{requestId:a.requestId,body:a.body});
    case 'edit_comment_message':return api.request(`${base}/${a.threadId}/messages/${a.messageId}`,'PUT',{requestId:a.requestId,expectedRevision:a.expectedRevision,body:a.body});
    case 'delete_comment_message':return api.request(`${base}/${a.threadId}/messages/${a.messageId}/delete`,'POST',{requestId:a.requestId,expectedRevision:a.expectedRevision});
    case 'set_comment_thread_resolved':return api.request(`${base}/${a.threadId}/resolved`,'PUT',{requestId:a.requestId,expectedRevision:a.expectedRevision,resolved:a.resolved});
  }
  return undefined;
}
