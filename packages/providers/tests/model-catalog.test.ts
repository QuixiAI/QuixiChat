import test from 'node:test';
import assert from 'node:assert/strict';
import type { HostClient } from '@quixi/core/contracts';
import { createOpenAICompatibleAdapter } from '../src/index.ts';
import { parseModelCatalog } from '../src/discovery.ts';
import { parseEvent } from '../src/sse.ts';

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
// Representative metadata density, exceeding the individual stream-event node limit.
const catalog = {data: Array.from({length: 600}, (_, i) => ({
  id: `vendor/model-${i}`, name: `Model ${i}`, description: 'Model documentation. '.repeat(100),
  context_length: 128000, architecture: {input_modalities:['text','image'], output_modalities:['text']},
  supported_parameters: ['temperature','top_p','max_tokens','tools','reasoning'],
  pricing: Object.fromEntries(Array.from({length: 30}, (_, j) => [`price_${j}`, '0.000001'])),
}))};

test('large OpenRouter-style catalog loads through the adapter while stream bounds stay strict', async () => {
  const bytes = encode(catalog);
  assert.ok(bytes.byteLength > 1024 * 1024);
  assert.throws(() => parseEvent(new TextDecoder().decode(bytes)), /parser bounds/);
  let released = false;
  const host = {
    async startProviderHttp() { return {requestId:'catalog',status:200,headers:{},bodyTransferId:'body'}; },
    async readChunk() { return {transferId:'body',sequence:0,offset:0,final:true,bytes}; },
    async acknowledgeChunk() {}, async releaseTransfer() { released=true; }, async cancel() {},
  } as unknown as HostClient;
  const adapter = createOpenAICompatibleAdapter({host,providerType:'openrouter',binding:{providerId:'openrouter',accountId:'test',destinationId:'test',transportId:'test'},credential:null,catalog:[],nextId:()=>crypto.randomUUID(),now:Date.now});
  const result = await adapter.listModels();
  assert.equal(result.models.length,600);
  assert.equal(result.models[599]?.id,'vendor/model-599');
  assert.equal(released,true);
});

test('catalog parser rejects malformed, oversized, deep, and excessive structures', () => {
  assert.throws(() => parseModelCatalog(new TextEncoder().encode('{')), /invalid JSON/);
  assert.throws(() => parseModelCatalog(new Uint8Array(8*1024*1024+1)), /8 MiB/);
  let deep: unknown = null; for(let i=0;i<34;i++) deep={nested:deep};
  assert.throws(() => parseModelCatalog(encode(deep)), /parser bounds/);
  assert.throws(() => parseModelCatalog(encode(Array(250001).fill(null))), /parser bounds/);
});
