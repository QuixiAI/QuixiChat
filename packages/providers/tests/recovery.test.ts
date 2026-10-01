import test from 'node:test';
import assert from 'node:assert/strict';
import type { HostClient } from '@quixi/core/contracts';
import { createOpenAICompatibleAdapter } from '../src/index.ts';
import { input,model,fixture } from './fixtures.ts';
function harness(mode:'retry'|'partial'|'reject') {
 let calls=0;const bodies=new Map<string,Uint8Array>();const ids:string[]=[];
 const host={
  async beginTransfer(){return {transferId:crypto.randomUUID(),maxChunkBytes:65536,maxInFlight:1};},async writeChunk(){},async finishTransfer(){},async releaseTransfer(_r:string,id:string){bodies.delete(id);},async acknowledgeChunk(){},async cancel(){},
  async startProviderHttp(request:any,guard?:()=>Promise<void>){await guard?.();calls++;ids.push(request.requestId);const failed=mode==='reject'||mode==='retry'&&calls<3;const bodyTransferId=crypto.randomUUID();bodies.set(bodyTransferId,new TextEncoder().encode(failed?JSON.stringify({error:{message:'Try later'}}):fixture('openai-compatible',mode==='partial'?'truncated':'complete')));return {requestId:request.requestId,status:failed?503:200,headers:{'content-type':failed?'application/json':'text/event-stream','retry-after':'0'},bodyTransferId};},
  async readChunk(id:string){const bytes=bodies.get(id)!;return {transferId:id,sequence:0,offset:0,final:true,bytes};}
 } as unknown as HostClient;
 const adapter=createOpenAICompatibleAdapter({host,providerType:'local',binding:{providerId:'local',accountId:'a',destinationId:'d',transportId:'t'},credential:null,catalog:[model('openai-compatible')],now:Date.now,nextId:()=>crypto.randomUUID()});
 return {adapter,calls:()=>calls,ids,bodies};
}
for(const mode of ['retry','partial','reject'] as const)test(`recovery ${mode}: bounded retries never restart partial output`,async()=>{
 const h=harness(mode),events=[];for await(const e of h.adapter.stream(input()).events)events.push(e);
 assert.equal(h.calls(),mode==='partial'?1:3);assert.equal(new Set(h.ids).size,h.calls());
 assert.equal(events.at(-1)?.type,'terminal');const last=events.at(-1)!;if(last.type==='terminal')assert.equal(last.status,mode==='retry'?'complete':mode==='partial'?'partial':'failed');assert.equal(h.bodies.size,0);
});
