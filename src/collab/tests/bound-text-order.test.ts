import {expect,it} from 'vitest';
import * as Y from 'yjs';
import {commandUpdate} from '../src/commands.js';
import {createSceneDoc,materializeScene} from '../src/document.js';
import {rectangle} from './fixture.js';

const shape={...rectangle('box'),boundElements:[{id:'label',type:'text'}]};
const label={...rectangle('label'),type:'text',fontSize:20,fontFamily:1,text:'Hello',originalText:'Hello',textAlign:'center',verticalAlign:'middle',containerId:'box',autoResize:true,lineHeight:1.25};
const empty=()=>createSceneDoc({elements:[],appState:{},files:{}});
const apply=(doc:Y.Doc,commands:unknown[])=>{
 const update=commandUpdate(doc,{workspaceId:'00000000-0000-4000-8000-000000000001',sceneId:'00000000-0000-4000-8000-000000000002',requestId:'bound-order',expectedSequence:'0',commands} as any);
 Y.applyUpdate(doc,update);
};

it('places bound text after a later container in one add batch',()=>{
 const doc=empty();apply(doc,[{op:'add',elements:[label,shape]}]);
 expect(materializeScene(doc).elements.map(e=>e.id)).toEqual(['box','label']);doc.destroy();
});

it('places bound text after a container added by a later command',()=>{
 const doc=empty();apply(doc,[{op:'add',elements:[label]},{op:'add',elements:[shape]}]);
 expect(materializeScene(doc).elements.map(e=>e.id)).toEqual(['box','label']);doc.destroy();
});

it('rejects binding earlier existing text to later container without changing original',()=>{
 const doc=createSceneDoc({elements:[{...label,containerId:null},{...shape,boundElements:null}],appState:{},files:{}});
 const before=materializeScene(doc);
 expect(()=>apply(doc,[{op:'patch',patches:[{id:'label',fields:{containerId:'box'}},{id:'box',fields:{boundElements:[{id:'label',type:'text'}]}}]}])).toThrow(/Bound text must follow/);
 expect(materializeScene(doc)).toEqual(before);doc.destroy();
});
