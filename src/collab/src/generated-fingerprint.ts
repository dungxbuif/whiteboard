import {createHash} from 'node:crypto';
import type {NativeElement} from '@collab/contracts';

const volatile=new Set(['version','versionNonce','updated','index']);
function canonical(value:unknown,topLevel=false):unknown {
 if(Array.isArray(value))return value.map(entry=>canonical(entry));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!topLevel||!volatile.has(key)).sort(([a],[b])=>a.localeCompare(b)).map(([key,entry])=>[key,canonical(entry)]));
 return value;
}
export function generatedFingerprint(element:NativeElement):string {
 return createHash('sha256').update(JSON.stringify(canonical(element,true))).digest('hex');
}
