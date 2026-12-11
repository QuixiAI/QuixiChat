import test from 'node:test';
import assert from 'node:assert/strict';
import { discoveredModel, providerProfile } from '../src/profiles.ts';
import { prepare } from '../src/request.ts';
import { NativeNormalizer } from '../src/native-wire.ts';
import { Normalizer } from '../src/normalize.ts';
import { portableToolHistory } from '../src/history-projection.ts';
import { model, input } from './fixtures.ts';
import type { ProviderInput } from '../src/types.ts';
const listed=(raw:Record<string,any>)=>({...model('openai-compatible'),provenance:{source:'provider_list' as const,sourceUrl:null,observedAt:1},raw});
test('discovery respects explicit capabilities and does not invent limits or include embedding-only models',()=>{
 assert.equal(discoveredModel(listed({type:'embedding'}),'mistral'),null);
 assert.equal(discoveredModel(listed({capabilities:{completion_chat:false}}),'mistral'),null);
 const basic=discoveredModel(listed({}),'local')!;assert.equal(basic.capabilities.contextWindow,null);assert.equal(basic.capabilities.images,'unknown');
 const rich=discoveredModel(listed({capabilities:['vision','tools','thinking'],model_info:{'llama.context_length':8192}}),'ollama')!;
 assert.equal(rich.capabilities.images,'supported');assert.equal(rich.capabilities.tools,'supported');assert.equal(rich.capabilities.contextWindow,8192);
 assert.equal(discoveredModel(listed({default_generation_settings:{n_ctx:4096},context_length:131072,status:{value:'sleeping'}}),'llamacpp')!.capabilities.contextWindow,4096);
 assert.equal(discoveredModel(listed({supportedGenerationMethods:['embedContent']}),'gemini'),null);
});
test('compatible profiles omit unsupported OpenAI fields while preserving explicit sampling',()=>{
 const m=model('openai-compatible');m.requestProfile=providerProfile('llamacpp');const body=prepare('openai-compatible',input(),m).body;
 assert.equal(body.max_tokens,100);assert.ok(!('max_completion_tokens'in body));assert.ok(!('store'in body));
 m.requestProfile=providerProfile('openai');assert.equal(prepare('openai-compatible',input(),m).body.max_completion_tokens,100);
});
for(const wire of ['responses','gemini'] as const)test(`${wire} encodes checked history and parses native streaming usage`,()=>{
 const m=model('openai-compatible');m.requestProfile={...providerProfile(wire==='responses'?'openai':'gemini'),wire};
 const original=input(),copy=structuredClone(original);const request=prepare('openai-compatible',original,m);assert.deepEqual(original,copy);
 assert.equal(request.path,wire==='responses'?'/v1/responses':'/v1/gemini/stream');assert.ok(!('messages'in request.body));
 if(wire==='responses'){assert.equal(request.body.store,false);assert.equal(request.body.max_output_tokens,100);assert.ok(Array.isArray(request.body.input));}
 else {assert.equal(request.query?.model,'synthetic-model');assert.ok(Array.isArray(request.body.contents));}
 const n=new NativeNormalizer(wire),accept=(data:unknown)=>n.accept({data:JSON.stringify(data),event:"message",id:null});
 let events;
 if(wire==='responses'){accept({type:'response.created',response:{id:'r'}});events=accept({type:'response.output_text.delta',delta:'Hello'});accept({type:'response.completed',response:{id:'r',usage:{input_tokens:8,output_tokens:3}}});}
 else events=accept({responseId:'r',candidates:[{content:{parts:[{text:'Hello'}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:8,candidatesTokenCount:3}});
 assert.ok(events.some(e=>e.type==='text'&&e.text==='Hello'));assert.equal(n.usage.inputTokens,8);assert.equal(n.usage.outputTokens,3);assert.equal(n.ended,true);
});
test('tool IDs translate consistently without editing the archive and ambiguous records are refused',()=>{
 const request=input();const callId='call|'+ 'x'.repeat(80);
 request.messages=[{role:'assistant',parts:[{id:crypto.randomUUID(),messageId:crypto.randomUUID(),order:0,kind:'ToolCall',data:{name:'lookup',input:{},providerCallId:callId}}]},{role:'tool',parts:[{id:crypto.randomUUID(),messageId:crypto.randomUUID(),order:0,kind:'ToolResult',data:{callPartId:null,unresolvedProviderCallId:callId,content:'ok',isError:false}}]}];
 const before=structuredClone(request),after=portableToolHistory(request);
 assert.deepEqual(request,before);const call=after.messages[0]!.parts[0]!,result=after.messages[1]!.parts[0]!;
 assert.equal(call.kind,'ToolCall');assert.equal(result.kind,'ToolResult');if(call.kind==='ToolCall'&&result.kind==='ToolResult'){assert.match(call.data.providerCallId!,/^[\w-]{1,64}$/);assert.equal(result.data.unresolvedProviderCallId,call.data.providerCallId);}
 assert.throws(()=>portableToolHistory({...request,messages:[request.messages[1]!]}),/no preceding matching call/);
 assert.throws(()=>portableToolHistory({...request,messages:[request.messages[0]!]}),/no result/);
});
test('openai-compatible reasoning deltas accumulate into one ReasoningMetadata part instead of per-token artifacts',()=>{
 const n=new Normalizer('openai-compatible');
 const send=(data:unknown)=>n.accept({data:typeof data==='string'?data:JSON.stringify(data),event:'message',id:null});
 const events=[
  ...send({id:'c1',model:'lfm2.5:24b',choices:[{index:0,delta:{role:'assistant',content:'',reasoning:'Step 1. '},finish_reason:null}]}),
  ...send({id:'c1',model:'lfm2.5:24b',choices:[{index:0,delta:{content:'',reasoning:'Step 2.'},finish_reason:null}]}),
  ...send({id:'c1',model:'lfm2.5:24b',choices:[{index:0,delta:{content:'Hey there!'},finish_reason:null}]}),
  ...send({id:'c1',model:'lfm2.5:24b',choices:[{index:0,delta:{},finish_reason:'stop'}]}),
  ...send('[DONE]'),
 ];
 assert.equal(events.filter(e=>e.type==='artifact').length,0);
 assert.equal(events.filter(e=>e.type==='reasoning').map(e=>e.text).join(''),'Step 1. Step 2.');
 assert.equal(events.filter(e=>e.type==='text').map(e=>e.text).join(''),'Hey there!');
});
