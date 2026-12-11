import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {
 beginGeminiImport,
 importGeminiSource,
 beginGrokImport,
 importGrokSource,
 importProviderZip,
} from '../src/index.ts';
import type {ImportRuntime,ImportByteSource} from '../src/index.ts';
import type {Message,ContentPart,ThreadState} from '@quixi/core/model';
import {StorageHarness} from './storage-harness.ts';
import {makeZip,zipSource} from './zip-fixture.ts';

const now=1788870000000;
const page={maxItems:1000,maxBytes:1_000_000,cursor:null};

function jsonSource(value:unknown,name='export.json'):ImportByteSource{
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 return{
  name,
  byteLength:bytes.length,
  async*open(start=0,end=bytes.length){
   for(let offset=start;offset<end;offset+=1024)yield bytes.slice(offset,Math.min(end,offset+1024));
  },
 };
}

const entities=(h:StorageHarness,collection:Parameters<StorageHarness['repository']['readEntities']>[0]['collection'])=>
 h.repository.readEntities({collection,threadId:null,page}).items;

function allPartTexts(h:StorageHarness):string[]{
 const messages=entities(h,'messages') as unknown as Message[];
 const texts:string[]=[];
 for(const message of messages){
  const parts=h.repository.readMessageParts({messageId:message.id,page}).items as unknown as ContentPart[];
  for(const part of parts){
   if(part.kind==='Text'&&typeof part.data.text==='string')texts.push(part.data.text);
  }
 }
 return texts;
}

test('Gemini Google Takeout MyActivity.json normalizes prompt/response HTML cleanly and deduplicates on reimport',async()=>{
 const h=new StorageHarness();
 const runtime:ImportRuntime={storage:h.client,withRunLock:async(_id,work)=>work(),nextId:randomUUID,now:()=>now,cancelled:()=>false};
 const workspaceId=randomUUID();
 const takeout=[
  {
   header:'Gemini Apps',
   title:'Prompted Explain quantum entanglement briefly',
   time:'2026-01-15T14:30:00.123Z',
   products:['Gemini Apps'],
   safeHtmlItem:[
    {html:'<p>Quantum entanglement links two particles &amp; their states.</p><p>Measuring one determines the other.</p>'},
   ],
  },
 ];

 const run1=randomUUID();
 await beginGeminiImport(runtime,{operationId:randomUUID(),runId:run1,workspaceId,accountScope:'Personal',recordedAt:now});
 const res1=await importGeminiSource(runtime,{runId:run1,sourceKey:'takeout-0',source:jsonSource(takeout,'MyActivity.json')});
 assert.equal(res1.state,'complete');

 assert.equal(entities(h,'threads').length,1);
 const messages=entities(h,'messages') as unknown as Message[];
 assert.equal(messages.length,2);
 const user=messages.find(m=>m.role==='user')!;
 const assistant=messages.find(m=>m.role==='assistant')!;
 assert.equal(assistant.parentId,user.id);

 const texts=allPartTexts(h);
 assert.ok(texts.includes('Explain quantum entanglement briefly'),`Expected cleaned prompt text, got: ${JSON.stringify(texts)}`);
 assert.ok(texts.some(t=>t.includes('Quantum entanglement links two particles & their states.')&&t.includes('Measuring one determines the other.')),`Expected cleaned HTML response, got: ${JSON.stringify(texts)}`);

 const state=entities(h,'threadStates')[0] as unknown as ThreadState;
 assert.equal(state.title,'Explain quantum entanglement briefly');
 assert.equal(state.activeLeafMessageId,assistant.id);

 // Reimport the exact same Takeout file -> no duplicate threads or messages
 const run2=randomUUID();
 await beginGeminiImport(runtime,{operationId:randomUUID(),runId:run2,workspaceId,accountScope:'Personal',recordedAt:now});
 await importGeminiSource(runtime,{runId:run2,sourceKey:'takeout-1',source:jsonSource(takeout,'MyActivity.json')});
 assert.equal(entities(h,'threads').length,1);
 assert.equal(entities(h,'messages').length,2);

 await h.client.close();
});

test('Gemini generic conversation JSON array and Takeout ZIP import cleanly',async()=>{
 const h=new StorageHarness();
 const runtime:ImportRuntime={storage:h.client,withRunLock:async(_id,work)=>work(),nextId:randomUUID,now:()=>now,cancelled:()=>false};
 const workspaceId=randomUUID();

 const conversations=[
  {
   id:'gemini-thread-42',
   title:'Architecture Review',
   create_time:'2026-02-01T10:00:00Z',
   messages:[
    {id:'g-m1',role:'user',parts:[{text:'Compare SQLite and Postgres for local-first apps.'}],timestamp:'2026-02-01T10:00:00Z'},
    {id:'g-m2',role:'model',parts:[{text:'SQLite runs in-process with zero server overhead.'}],timestamp:'2026-02-01T10:00:04Z'},
   ],
  },
 ];

 const runId=randomUUID();
 await beginGeminiImport(runtime,{operationId:randomUUID(),runId,workspaceId,accountScope:'Work',recordedAt:now});
 const zipBytes=makeZip([
  {name:'Takeout/My Activity/Gemini Apps/MyActivity.json',bytes:new TextEncoder().encode(JSON.stringify(conversations))},
 ]);
 const result=await importProviderZip(runtime,{runId,sourceKey:'gemini-zip',source:zipSource(zipBytes),maxEntryBytes:2_000_000});
 assert.equal(result.state,'complete');

 assert.equal(entities(h,'threads').length,1);
 const messages=entities(h,'messages') as unknown as Message[];
 assert.equal(messages.length,2);
 const texts=allPartTexts(h);
 assert.ok(texts.includes('Compare SQLite and Postgres for local-first apps.'));
 assert.ok(texts.includes('SQLite runs in-process with zero server overhead.'));
 const state=entities(h,'threadStates')[0] as unknown as ThreadState;
 assert.equal(state.title,'Architecture Review');
 assert.equal(state.activeLeafMessageId,messages.find(m=>m.role==='assistant')!.id);

 await h.client.close();
});

test('Grok prod-grok-backend.json normalizes wrapped responses, MongoDB dates, parent links, and starred state',async()=>{
 const h=new StorageHarness();
 const runtime:ImportRuntime={storage:h.client,withRunLock:async(_id,work)=>work(),nextId:randomUUID,now:()=>now,cancelled:()=>false};
 const workspaceId=randomUUID();

 const grokExport={
  conversations:[
   {
    conversation:{
     id:'grok-conv-99',
     title:'Orbital Mechanics',
     create_time:'2026-01-20T08:00:00.000Z',
     starred:true,
    },
    responses:[
     {
      response:{
       _id:'resp-2',
       conversation_id:'grok-conv-99',
       message:'A Hohmann transfer uses two engine burns along an elliptical orbit.',
       sender:'assistant',
       create_time:{$date:{$numberLong:'1768896005000'}},
       parent_response_id:'resp-1',
       model:'grok-3',
      },
     },
     {
      response:{
       _id:'resp-1',
       conversation_id:'grok-conv-99',
       message:'How does a Hohmann transfer orbit work?',
       sender:'human',
       create_time:{$date:{$numberLong:'1768896000000'}},
       parent_response_id:null,
      },
     },
    ],
   },
  ],
 };

 const run1=randomUUID();
 await beginGrokImport(runtime,{operationId:randomUUID(),runId:run1,workspaceId,accountScope:'Personal',recordedAt:now});
 const res1=await importGrokSource(runtime,{runId:run1,sourceKey:'grok-0',source:jsonSource(grokExport,'prod-grok-backend.json')});
 assert.equal(res1.state,'complete');

 assert.equal(entities(h,'threads').length,1);
 const messages=entities(h,'messages') as unknown as Message[];
 assert.equal(messages.length,2);
 const user=messages.find(m=>m.role==='user')!;
 const assistant=messages.find(m=>m.role==='assistant')!;
 assert.equal(user.parentId,null);
 assert.equal(assistant.parentId,user.id,'out-of-order parent_response_id resolves to user message');
 assert.equal(user.createdAt,1768896000000,'MongoDB $date.$numberLong timestamp preserved');

 const texts=allPartTexts(h);
 assert.ok(texts.includes('How does a Hohmann transfer orbit work?'));
 assert.ok(texts.includes('A Hohmann transfer uses two engine burns along an elliptical orbit.'));

 const state=entities(h,'threadStates')[0] as unknown as ThreadState;
 assert.equal(state.title,'Orbital Mechanics');
 assert.equal(state.pinned,true);
 assert.equal(state.activeLeafMessageId,assistant.id);

 // Reimport via ZIP -> deduplicates cleanly
 const run2=randomUUID();
 await beginGrokImport(runtime,{operationId:randomUUID(),runId:run2,workspaceId,accountScope:'Personal',recordedAt:now});
 const zipBytes=makeZip([
  {name:'ttl/30d/export_data/user-1/prod-grok-backend.json',bytes:new TextEncoder().encode(JSON.stringify(grokExport))},
 ]);
 const res2=await importProviderZip(runtime,{runId:run2,sourceKey:'grok-zip',source:zipSource(zipBytes),maxEntryBytes:2_000_000});
 assert.equal(res2.state,'complete');
 assert.equal(entities(h,'threads').length,1);
 assert.equal(entities(h,'messages').length,2);

 await h.client.close();
});

test('Gemini and Grok reject unsupported root and conversation shapes explicitly',async()=>{
 const h=new StorageHarness();
 const runtime:ImportRuntime={storage:h.client,withRunLock:async(_id,work)=>work(),nextId:randomUUID,now:()=>now,cancelled:()=>false};
 const workspaceId=randomUUID();

 const gemRun=randomUUID();
 await beginGeminiImport(runtime,{operationId:randomUUID(),runId:gemRun,workspaceId,accountScope:'Bad',recordedAt:now});
 await assert.rejects(
  importGeminiSource(runtime,{runId:gemRun,sourceKey:'bad-gem',source:jsonSource({unrelated:123})}),
  /lacks a supported conversations array/,
 );

 const grokRun=randomUUID();
 await beginGrokImport(runtime,{operationId:randomUUID(),runId:grokRun,workspaceId,accountScope:'Bad',recordedAt:now});
 await assert.rejects(
  importGrokSource(runtime,{runId:grokRun,sourceKey:'bad-grok',source:jsonSource([{id:'no-responses'}])}),
  /requires responses or messages array/,
 );

 await h.client.close();
});
