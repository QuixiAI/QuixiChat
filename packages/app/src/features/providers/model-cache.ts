import type { ModelDescription } from '@quixi/providers';
export interface ModelCache { read(scope:string): {models:ModelDescription[];savedAt:number}|null; write(scope:string,models:ModelDescription[],savedAt:number):void; remove(scope:string):void; }
/** Bounded non-secret catalog cache; scope includes the endpoint binding and credential digest. */
export function browserModelCache(storage:Storage):ModelCache {
 const prefix='quixi.model-catalog.v1.';
 return {
  read(scope){try{const text=storage.getItem(prefix+scope);if(!text||text.length>2_000_000)return null;const value=JSON.parse(text);if(!Number.isSafeInteger(value.savedAt)||!Array.isArray(value.models)||value.models.length>2048)return null;for(const m of value.models)if(!m||typeof m.id!=='string'||m.id.length>256||typeof m.name!=='string'||!['anthropic','openai-compatible'].includes(m.protocol)||!m.capabilities||!Array.isArray(m.capabilities.inputModalities)||!Array.isArray(m.capabilities.parameters)||!m.provenance)return null;return value;}catch{return null;}},
  write(scope,models,savedAt){try{const text=JSON.stringify({savedAt,models:models.map(m=>({...m,raw:null}))});if(text.length>2_000_000)return;const keys=Object.keys(storage).filter(k=>k.startsWith(prefix));if(keys.length>=32&&!keys.includes(prefix+scope))storage.removeItem(keys[0]!);storage.setItem(prefix+scope,text);}catch{/* A full cache never prevents chat. */}},
  remove(scope){try{storage.removeItem(prefix+scope);}catch{}}
 };
}
