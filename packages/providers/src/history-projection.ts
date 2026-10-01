import { CompatibilityError, type ProviderInput } from './types.ts';
/** Translate correlation IDs only on a disposable outgoing projection. */
export function portableToolHistory(input:ProviderInput):ProviderInput {
 const messages=structuredClone(input.messages),pending=new Map<string,string>(),used=new Set<string>(),byPart=new Map<string,string>();let serial=0;
 const reject=(message:string,partId:string)=>{throw new CompatibilityError([{code:'tool_history',message,partId,messageIndex:null}]);};
 for(const message of messages)for(const part of message.parts){
  if(part.kind==='ToolCall'){
   const original=part.data.providerCallId??part.id;byPart.set(part.id,original);
   if(pending.has(original))reject('Two unresolved tool calls share an ID. Resolve the imported tool records before sending.',part.id);
   let id=original;
   if(!/^[a-zA-Z0-9_-]{1,64}$/.test(id)||used.has(id)){do{id=`qx_${serial++}_${original.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,40)}`;}while(used.has(id));}
   used.add(id);pending.set(original,id);part.data.providerCallId=id;
  } else if(part.kind==='ToolResult'){
   const original=(part.data.callPartId?byPart.get(part.data.callPartId):undefined)??part.data.unresolvedProviderCallId??'',id=pending.get(original);
   if(!id)reject('This tool result has no preceding matching call. Resolve the imported tool record before sending.',part.id);
   part.data.unresolvedProviderCallId=id!;pending.delete(original);
  }
 }
 if(pending.size)throw new CompatibilityError([{code:'tool_history',message:'A tool call has no result. Complete or exclude that branch before sending.',partId:null,messageIndex:null}]);
 return {...input,messages};
}
