import {z} from 'zod';
import type {Tool} from '@modelcontextprotocol/sdk/types.js';
import {AccessError} from './auth.js';

const prefix='whiteboard://formats/';
const empty=z.object({}).strict();
const guides={
 diagram:{
  version:1,format:'diagram',summary:'Build editable native diagrams with the supported typed presets or the documented Mermaid subset.',
  workflow:[
   'Call list_diagram_types, then get_diagram_template for a supported preset; inspect its schema resource.',
   'Set a stable instanceId, schemaVersion 1, theme and direction; validate_diagram before writing.',
   'Read the current scene sequence with get_scene using scene:read, then call generate_diagram with scene:write, requestId and expectedSequence. dryRun compiles without writing.',
   'On CONFLICT, inspect the new scene and submit a new requestId and sequence. On uncertain completion, retry the exact same arguments.',
  ],
  example:{discover:{tool:'list_diagram_types',arguments:{}},template:{tool:'get_diagram_template',arguments:{preset:'flowchart'}},write:{tool:'generate_diagram',arguments:{preset:'flowchart',data:'Use the validated template data',instanceId:'stable-diagram-id',schemaVersion:1,theme:'clean',direction:'LR',sceneRef:{workspaceId:'<workspace UUID>',sceneId:'<scene UUID>'},requestId:'<unique request ID>',expectedSequence:'<current decimal sequence>'}}},
  resources:['whiteboard://diagrams/catalog'],
  limits:['Only presets returned by list_diagram_types are supported.','compile_mermaid accepts the documented flowchart/sequence subset and does not write the scene.','Each generated diagram is committed through one durable scene mutation; no automatic update of an existing diagram source is provided.'],
 },
 presentation:{
  version:2,format:'presentation',summary:'Use native frame elements as editable slides and save their presentation order in a Whiteboard scene.',
  workflow:[
   'Read whiteboard://elements/frame and whiteboard://elements/frame-child-example for complete native element fields.',
   'Read the scene sequence with get_scene using scene:read. A write-only key needs the sequence supplied independently.',
   'Call add_elements with a native frame and its children in one batch; give each direct child the frame ID in frameId. Use unique element IDs, requestId and expectedSequence.',
   'To change the saved slide order, read all live frame IDs and call reorder_presentation with each ID exactly once, the latest scene sequence and a fresh requestId.',
   'After writing, inspect the receipt and reload the scene. On CONFLICT, inspect current content and submit a new requestId; retry uncertain completion with the identical request.',
  ],
  example:{resource:'whiteboard://elements/frame-child-example',write:{tool:'add_elements',arguments:{sceneRef:{workspaceId:'<workspace UUID>',sceneId:'<scene UUID>'},requestId:'<unique request ID>',expectedSequence:'<current decimal sequence>',elements:'Use complete elements from the frame-child-example resource with fresh IDs'}},order:{tool:'reorder_presentation',arguments:{sceneRef:{workspaceId:'<workspace UUID>',sceneId:'<scene UUID>'},requestId:'<new request ID>',expectedSequence:'<latest decimal sequence>',frameIds:['<every live frame ID in desired order>']}}},
  resources:['whiteboard://elements/frame','whiteboard://elements/frame-child-example','whiteboard://elements/text'],
  limits:['Only type frame appears in the slide navigator; magicframe does not.','New frames append after the currently visible slide order. reorder_presentation sets the complete saved order; it does not control a live host or audience. Speaker notes, reveal effects and semantic slide composition are not implemented.','add_elements accepts 1–100 complete native elements under the 1 MiB command limit. reorder_presentation accepts at most 1000 live frame IDs.'],
 },
 freeform:{
  version:1,format:'freeform',summary:'Build and edit native shapes, text, arrows and frames with revision-fenced scene mutations.',
  workflow:[
   'Read the authenticated whiteboard://elements/<type> schema for every element type you intend to create.',
   'Read get_scene for the current sequence, or search_scene_content when the full projection exceeds its 500-element/256 KiB cap.',
   'Call add_elements for 1–100 complete native elements; use patch_elements or delete_elements for targeted edits, always with a requestId and expectedSequence.',
   'Inspect the receipt and current scene before additional edits. On CONFLICT, refresh content and use a new requestId; on uncertain completion, retry identical arguments.',
  ],
  example:{resource:'whiteboard://elements/rectangle',write:{tool:'add_elements',arguments:{sceneRef:{workspaceId:'<workspace UUID>',sceneId:'<scene UUID>'},requestId:'<unique request ID>',expectedSequence:'<current decimal sequence>',elements:'Use complete validated native elements with fresh IDs'}}},
  resources:['whiteboard://elements/rectangle','whiteboard://elements/text','whiteboard://elements/arrow','whiteboard://elements/frame-child-example'],
  limits:['All element IDs must be unique and unused. Children of a frame carry its ID in frameId.','Bound text and arrows must satisfy the native schema and writer integrity checks; read the related elements before patching.','Images need an existing authorized asset reference; native element search never includes image bytes.'],
 },
} as const;
type Format=keyof typeof guides;
const formats=Object.keys(guides) as Format[];
export const formatTools:Tool[]=formats.map(format=>({name:`read_${format}_format`,description:`Read versioned native ${format} authoring instructions and limitations. Requires an authenticated agent key; no scene data is read.`,inputSchema:z.toJSONSchema(empty) as Tool['inputSchema'],annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}}));
export function callFormatTool(name:string,args:Record<string,unknown>):Record<string,unknown>|undefined{
 const format=formats.find(value=>name===`read_${value}_format`);
 if(!format)return undefined;
 empty.parse(args);
 return guides[format] as unknown as Record<string,unknown>;
}
export function formatResources(){return formats.map(format=>({uri:prefix+format,name:`Native ${format} format guide`,mimeType:'application/json'}));}
export function readFormatResource(uri:string):Record<string,unknown>{
 const format=formats.find(value=>uri===prefix+value);
 if(!format)throw new AccessError(404,'NOT_FOUND');
 return guides[format] as unknown as Record<string,unknown>;
}
export const formatResourcePrefix=prefix;
