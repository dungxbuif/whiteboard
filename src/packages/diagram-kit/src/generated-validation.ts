import {validateSceneContent,type NativeElement,type JsonValue} from '@collab/contracts';

/** Validate compiler output with the ownership record that the writer will create. */
export function validateGeneratedCompilation(kind:'chart'|'table',objectId:string,source:Record<string,JsonValue>,frameId:string|null,elements:NativeElement[],context:NativeElement[]=[]):void {
 validateSceneContent({
  elements:[...context,...elements],appState:{},files:{},
  generatedObjects:{[objectId]:{
   kind,schemaVersion:1,source,frameId,elementIds:elements.map(element=>element.id),
   fingerprints:Object.fromEntries(elements.map(element=>[element.id,'0'.repeat(64)])),
  }},
 });
}
