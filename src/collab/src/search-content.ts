import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {nativeElementSchema,type NativeElement,type SceneContent,type SceneRef} from '@collab/contracts';
import {CollabError} from './auth.js';

export type SearchContentInput={query?:string;types?:string[];frameId?:string;cursor?:string;limit?:number};
export type SearchContentPage=SceneRef&{sequence:string;items:{element:NativeElement}[];nextCursor?:string};
export type SearchElementSource={length:number;at(index:number):NativeElement};

const types=new Set(['rectangle','diamond','ellipse','text','line','arrow','freedraw','image','frame','magicframe']);
const maxResponseBytes=220*1024;
const cursorLifetimeMs=5*60*1000;
type Cursor={v:1;workspaceId:string;sceneId:string;sequence:string;filters:string;limit:number;offset:number;expiresAt:number};

function invalid(message='Invalid scene search input'):never{throw new CollabError('INVALID_INPUT',message,400);}
function fold(value:string):string{return value.normalize('NFKC').toLowerCase().replace(/[\s\p{Pd}_.,:;\/\\]+/gu,'');}
function cursorKey(secret:string):Buffer{return createHmac('sha256',secret).update('whiteboard:scene-search-cursor:v1').digest();}
function encodeCursor(value:Cursor,secret:string):string{
 const payload=Buffer.from(JSON.stringify(value)).toString('base64url');
 const signature=createHmac('sha256',cursorKey(secret)).update(payload).digest('base64url');
 return payload+'.'+signature;
}
function decodeCursor(token:string,secret:string):Cursor{
 if(token.length>2048||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))invalid();
 const [payload,signature]=token.split('.');
 const expected=createHmac('sha256',cursorKey(secret)).update(payload).digest();
 const given=Buffer.from(signature,'base64url');
 if(given.length!==expected.length||!timingSafeEqual(given,expected))invalid();
 let value:Cursor;
 try{value=JSON.parse(Buffer.from(payload,'base64url').toString('utf8')) as Cursor;}catch{invalid();}
 if(value.v!==1||typeof value.workspaceId!=='string'||typeof value.sceneId!=='string'||typeof value.sequence!=='string'||typeof value.filters!=='string'||!Number.isInteger(value.limit)||!Number.isInteger(value.offset)||!Number.isInteger(value.expiresAt))invalid();
 return value;
}
function filterInput(input:SearchContentInput):{query:string;types:string[];frameId:string|null;limit:number;fingerprint:string}{
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['query','types','frameId','cursor','limit'].includes(key)))invalid();
 const query=input.query===undefined?'':typeof input.query==='string'?input.query.trim():invalid();
 if([...query].length>200||input.query!==undefined&&!query)invalid();
 if(input.types!==undefined&&(!Array.isArray(input.types)||input.types.length<1||input.types.length>10||input.types.some(type=>typeof type!=='string'||!types.has(type))||new Set(input.types).size!==input.types.length))invalid();
 const selectedTypes=(input.types??[]).slice().sort();
 const frameId=input.frameId===undefined?null:input.frameId;
 if(frameId!==null&&(typeof frameId!=='string'||!/^[A-Za-z0-9_-]{1,256}$/.test(frameId)))invalid();
 if(!query&&!selectedTypes.length&&!frameId)invalid('Scene search needs a text, type or frame locator');
 if(query&&!fold(query)&&!selectedTypes.length&&!frameId)invalid('Scene search needs a searchable locator');
 const limit=input.limit??25;
 if(!Number.isInteger(limit)||limit<1||limit>50)invalid();
 const fingerprint=createHash('sha256').update(JSON.stringify({query:fold(query),types:selectedTypes,frameId})).digest('hex');
 return {query:fold(query),types:selectedTypes,frameId,limit,fingerprint};
}

export function searchContentPage(content:SceneContent|SearchElementSource,ref:SceneRef,sequence:string,input:SearchContentInput,secret:string,now=Date.now(),clock=()=>performance.now()):SearchContentPage {
 const started=clock();
 const source:SearchElementSource='elements' in content?{length:content.elements.length,at:index=>content.elements[index]}:content;
 const filters=filterInput(input);
 let offset=0;
 if(input.cursor!==undefined){
  if(typeof input.cursor!=='string')invalid();
  const prior=decodeCursor(input.cursor,secret);
  if(prior.workspaceId!==ref.workspaceId||prior.sceneId!==ref.sceneId||prior.filters!==filters.fingerprint||prior.limit!==filters.limit||now>=prior.expiresAt||prior.offset<0||prior.offset>source.length)invalid();
  if(prior.sequence!==sequence)throw new CollabError('CONFLICT','Scene changed; restart search',409);
  offset=prior.offset;
 }
 const result:SearchContentPage={...ref,sequence,items:[]};
 const matches=(element:NativeElement):boolean=>!element.isDeleted&&(!filters.types.length||filters.types.includes(element.type))&&(!filters.frameId||element.frameId===filters.frameId)&&(!filters.query||fold(element.type==='text'?element.text:'').includes(filters.query));
 for(let index=offset;index<source.length;index++){
  if(index%256===0&&clock()-started>1000)throw new CollabError('SEARCH_OVERLOADED','Scene search exceeded its scan budget; retry a narrower locator',503,true);
  const element=source.at(index);
  if(!matches(element))continue;
  const candidate={element:nativeElementSchema.parse(element) as NativeElement};
  const nextCursor=encodeCursor({v:1,...ref,sequence,filters:filters.fingerprint,limit:filters.limit,offset:index+1,expiresAt:now+cursorLifetimeMs},secret);
  const projected={...result,items:[...result.items,candidate],nextCursor};
  if(Buffer.byteLength(JSON.stringify(projected))>maxResponseBytes){
   if(!result.items.length)throw new CollabError('PROJECTION_TOO_LARGE','Single matching element exceeds search response limit',413);
   result.nextCursor=encodeCursor({v:1,...ref,sequence,filters:filters.fingerprint,limit:filters.limit,offset:index,expiresAt:now+cursorLifetimeMs},secret);
   break;
  }
  result.items.push(candidate);
  if(result.items.length===filters.limit){
   for(let next=index+1;next<source.length;next++)if(matches(source.at(next))){result.nextCursor=nextCursor;break;}
   break;
  }
 }
 if(clock()-started>1000)throw new CollabError('SEARCH_OVERLOADED','Scene search exceeded its scan budget; retry a narrower locator',503,true);
 return result;
}
