import type { JsonObject, JsonValue } from '@quixi/core/model';
import { Normalizer } from './normalize.ts';
import { object, protocolFailure, CompatibilityError, LIMITS, type PreparedRequest } from './types.ts';
import { parseEvent, type SSERecord } from './sse.ts';
export type Wire = 'chat-completions'|'responses'|'gemini';
/** Convert an already checked canonical projection; never mutate archive messages. */
export function nativeRequest(prepared:PreparedRequest,wire:Wire):PreparedRequest {
 const unsupported: (message:string)=>never = (message)=>{throw new CompatibilityError([{code:'native_input_unsupported',message,messageIndex:null,partId:null}]);};
 if(wire==='chat-completions')return prepared;
 const original=prepared.body,messages=original.messages! as JsonObject[],items:JsonObject[]=[],names=new Map<string,string>();
 let system='';
 for(const message of messages){
  if(message.role! ==='system'||message.role! ==='developer'){system+=(system?'\n\n':'')+String(message.content!??'');continue;}
  if(message.role! ==='tool'){
   const id=String(message.tool_call_id!);
   if(wire==='responses')items.push({type:'function_call_output',call_id:id,output:message.content!});
   else {const name=names.get(id);if(!name)unsupported('Tool result has no matching function name.');items.push({role:'user',parts:[{functionResponse:{id,name,response:{result:message.content!}}}]});}continue;
  }
  const parts:JsonObject[]=[];
  const content=Array.isArray(message.content!)?message.content!:message.content!?[{type:'text',text:message.content!}]:[];
  for(const value of content){const block=object(value);
   if(block.type! ==='text')parts.push(wire==='responses'?{type:'input_text',text:block.text!}:{text:block.text!});
   else if(block.type! ==='image_url'){
    const url=String(object(block.image_url!).url);
    if(wire==='responses')parts.push({type:'input_image',image_url:url});
    else {const match=/^data:([^;]+);base64,(.+)$/.exec(url);if(!match)unsupported('Gemini requires verified inline image bytes.');parts.push({inlineData:{mimeType:match[1]!,data:match[2]!}});}
   } else if(block.type! ==='file'){
    const file=object(block.file!);if(wire==='responses')parts.push({type:'input_file',filename:file.filename!,file_data:file.file_data!});
    else {const match=/^data:([^;]+);base64,(.+)$/.exec(String(file.file_data!));if(!match)unsupported('Gemini requires verified inline file bytes.');parts.push({inlineData:{mimeType:match[1]!,data:match[2]!}});}
   } else unsupported('This native protocol does not support this attachment encoding.');
  }
  if(wire==='responses'&&parts.length)items.push({role:message.role!,content:parts});
  for(const value of (message.tool_calls! as JsonValue[]??[])){const call=object(value),fn=object(call.function!);names.set(String(call.id!),String(fn.name!));if(wire==='responses')items.push({type:'function_call',call_id:call.id!,name:fn.name!,arguments:fn.arguments!});else parts.push({functionCall:{id:call.id!,name:fn.name!,args:JSON.parse(String(fn.arguments!))}});}
  if(wire==='gemini'&&parts.length)items.push({role:message.role! ==='assistant'?'model':'user',parts});
 }
 const tools=(original.tools! as JsonObject[]??[]).map(tool=>object(tool.function!));
 let body:JsonObject;
 if(wire==='responses'){
  if(original.stop!)unsupported('Stop sequences are not supported by Responses.');
  body={model:original.model!,input:items,stream:true,store:false,max_output_tokens:original.max_completion_tokens!??original.max_tokens!};
  if(original.reasoning_effort)body.reasoning={effort:original.reasoning_effort};
  if(system)body.instructions=system;if(tools.length)body.tools=tools.map(tool=>({type:'function',...tool,strict:false}));
  for(const field of ['temperature','top_p'])if(original[field] !==undefined)body[field]=original[field]!;
 } else {
  const generationConfig:JsonObject={maxOutputTokens:original.max_tokens!??original.max_completion_tokens!};
  if(original.temperature !==undefined)generationConfig.temperature=original.temperature!;
  if(original.top_p !==undefined)generationConfig.topP=original.top_p!;
  if(original.stop!)generationConfig.stopSequences=original.stop!;
  body={contents:items,generationConfig};if(system)body.systemInstruction={parts:[{text:system}]};
  if(tools.length)body.tools=[{functionDeclarations:tools.map(tool=>({name:tool.name!,description:tool.description!,parameters:tool.parameters!}))}];
 }
 if(new TextEncoder().encode(JSON.stringify(body)).length>LIMITS.requestBytes)throw protocolFailure('Encoded native request exceeds its bound.','limit');
 return {...prepared,body,path:wire==='responses'?'/v1/responses':'/v1/gemini/stream',...(wire==='gemini'?{query:{model:prepared.model.id.replace(/^models\//,''),alt:'sse'}}:{})};
}
/** Native envelopes normalize through the same bounded tool/text parser. Original bytes remain retained. */
export class NativeNormalizer {
 private base=new Normalizer('openai-compatible');private id='';private nextTool=0;private tools=new Map<string,number>();
 constructor(private wire:Exclude<Wire,'chat-completions'>){}
 get ended(){return this.base.ended;}get responseId(){return this.base.responseId;}get usage(){return this.base.usage;}get stopReason(){return this.base.stopReason;}
 terminalStatus(){return this.base.terminalStatus();}
 accept(record:SSERecord):ReturnType<Normalizer['accept']>{
  const data=object(parseEvent(record.data));if(data.error!)throw protocolFailure('Provider reported a native stream error.','provider_error');
  const events:ReturnType<Normalizer['accept']>=[];
  const emit=(delta:JsonObject={},finish:string|null=null,usage?:JsonObject)=>{events.push(...this.base.accept({...record,data:JSON.stringify({id:this.id,choices:[{index:0,delta,finish_reason:finish}],...(usage?{usage}:{})})}));};
  const end=(finish:string,usage?:JsonObject)=>{emit({},finish,usage);events.push(...this.base.accept({...record,data:'[DONE]'}));};
  if(this.wire==='responses'){
   const type=data.type!;
   if(type==='response.created'){const response=object(data.response!);if(typeof response.id!=='string'||!response.id)throw protocolFailure('Response identity is missing.');this.id=response.id;emit();}
   else if(type==='response.output_text.delta')emit({content:data.delta!});
   else if(type==='response.refusal.delta')emit({refusal:data.delta!});
   else if(type==='response.reasoning_summary_text.delta')emit({reasoning_content:data.delta!});
   else if(type==='response.output_item.added'){
    const item=object(data.item!);if(item.type! ==='function_call'){const index=this.nextTool++;this.tools.set(String(item.id!),index);emit({tool_calls:[{index,id:item.call_id!,function:{name:item.name!,arguments:''}}]});}
   } else if(type==='response.function_call_arguments.delta'){
    const index=this.tools.get(String(data.item_id!));if(index===undefined)throw protocolFailure('Function delta without a matching call.');emit({tool_calls:[{index,function:{arguments:data.delta!}}]});
   } else if(type==='response.completed'||type==='response.incomplete'){
    const response=object(data.response!);if(response.id !==this.id)throw protocolFailure('Response identity changed.');const usage=object(response.usage??{});
    end(type==='response.incomplete'?'length':this.tools.size?'tool_calls':'stop',{prompt_tokens:usage.input_tokens!,completion_tokens:usage.output_tokens!,prompt_tokens_details:usage.input_tokens_details!??{},completion_tokens_details:usage.output_tokens_details!??{}});
   } else if(type==='response.failed'||type==='error')throw protocolFailure('Provider generation failed.','provider_error');
  } else {
   if(!this.id)this.id=typeof data.responseId! ==='string'?data.responseId!:'gemini-stream';
   if(data.responseId!&&data.responseId !==this.id)throw protocolFailure('Gemini response identity changed.');
   const candidates=data.candidates!;if(!Array.isArray(candidates)){if(data.promptFeedback!)throw protocolFailure('Gemini blocked this request.','provider_error');return events;}
   if(candidates.length>1)throw protocolFailure('Multiple Gemini candidates are not supported.');
   for(const value of candidates){const candidate=object(value),content=object(candidate.content??{});for(const raw of (content.parts as JsonValue[]??[])){
    const part=object(raw);if(typeof part.text==='string')emit(part.thought===true?{reasoning_content:part.text}:{content:part.text});
    if(part.functionCall){const fn=object(part.functionCall),index=this.nextTool++;emit({tool_calls:[{index,id:typeof fn.id! ==='string'?fn.id!:`gemini_call_${index}`,function:{name:fn.name!,arguments:JSON.stringify(fn.args!??{})}}]});}
   }
   if(candidate.finishReason){const usage=object(data.usageMetadata!??{});const reason=candidate.finishReason;if(!['STOP','MAX_TOKENS'].includes(String(reason)))throw protocolFailure(`Gemini stopped: ${String(reason).slice(0,80)}.`,'provider_error');end(reason==='MAX_TOKENS'?'length':this.nextTool?'tool_calls':'stop',{prompt_tokens:usage.promptTokenCount!,completion_tokens:typeof usage.candidatesTokenCount! ==='number'?usage.candidatesTokenCount!+(typeof usage.thoughtsTokenCount! ==='number'?usage.thoughtsTokenCount!:0):null,prompt_tokens_details:{cached_tokens:usage.cachedContentTokenCount!??0},completion_tokens_details:{reasoning_tokens:usage.thoughtsTokenCount!??0}});}
   }
  }
  return events;
 }
}
