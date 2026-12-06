import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {normalizeOfficialLibraryItem,OFFICIAL_NETWORK_ITEMS,OFFICIAL_NETWORK_REVISION,OFFICIAL_NETWORK_SOURCE_SHA256,OFFICIAL_ADAPTER_VERSION} from '../dist/official-library.js';

const root=dirname(fileURLToPath(import.meta.url));
const fixture=join(root,'../fixtures/official-catalog');
const output=join(fixture,'generated');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const sourceBytes=readFileSync(join(fixture,'network-elements.excalidrawlib'));
if(hash(sourceBytes)!==OFFICIAL_NETWORK_SOURCE_SHA256)throw new Error('Pinned source hash mismatch');
const source=JSON.parse(sourceBytes.toString('utf8'));
const check=process.argv.includes('--check');
if(!check)mkdirSync(output,{recursive:true});
const artifacts=[];
for(const entry of OFFICIAL_NETWORK_ITEMS){
 const original=source.libraryItems.filter(item=>item.id===entry.nativeItemId);
 if(original.length!==1||original[0].name!==entry.name)throw new Error(`Pinned catalog item drift: ${entry.name}`);
 const item={...entry};
 if(entry.compatible){
  const normalized=normalizeOfficialLibraryItem(source,entry.nativeItemId);
  const bytes=Buffer.from(JSON.stringify(normalized)+'\n');
  item.artifact=`${entry.nativeItemId}.json`;
  item.outputSha256=hash(bytes);
  const path=join(output,item.artifact);
  if(check){if(!readFileSync(path).equals(bytes))throw new Error(`Generated artifact drift: ${item.name}`);}
  else writeFileSync(path,bytes);
 }
 artifacts.push(item);
}
const manifest={catalogId:'excalidraw-network-elements',sourcePath:'libraries/samu_x86/network-elements.excalidrawlib',sourceRevision:OFFICIAL_NETWORK_REVISION,sourceSha256:OFFICIAL_NETWORK_SOURCE_SHA256,adapterVersion:OFFICIAL_ADAPTER_VERSION,license:'MIT',items:artifacts};
const manifestBytes=Buffer.from(JSON.stringify(manifest,null,2)+'\n');
const manifestPath=join(output,'manifest.json');
if(check){if(!readFileSync(manifestPath).equals(manifestBytes))throw new Error('Generated manifest drift');}
else writeFileSync(manifestPath,manifestBytes);
