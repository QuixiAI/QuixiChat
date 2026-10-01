import type { JsonObject } from '@quixi/core/model';
import { LIMITS, object, protocolFailure, type ProviderOptions } from './types.ts';
/** Read-only metadata probes use the same bound host transport as chat. No load endpoints. */
export async function metadataRequest(options: ProviderOptions, path: string, body?: JsonObject, signal?: AbortSignal, query?: Record<string,string>, beforeDispatch?:()=>Promise<void>): Promise<JsonObject> {
  const requestId = options.nextId(); let stage: string | null = null, responseId: string | null = null;
  const cancel = () => { void options.host.cancel(requestId).catch(() => {}); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    signal?.throwIfAborted();
    if (body) {
      const bytes = new TextEncoder().encode(JSON.stringify(body));
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2,'0')).join('');
      const transfer = await options.host.beginTransfer(options.nextId(), { purpose:'provider_request', expectedBytes:bytes.length, expectedSha256:hash }); stage = transfer.transferId;
      for (let offset=0, sequence=0; offset<bytes.length; sequence++) { const chunk = bytes.slice(offset, offset+Math.min(65536,transfer.maxChunkBytes)); await options.host.writeChunk({transferId:stage,sequence,offset,bytes:chunk,final:offset+chunk.length===bytes.length}); offset+=chunk.length; }
      await options.host.finishTransfer(options.nextId(),stage,{byteLength:bytes.length,sha256:hash});
    }
    const response = await options.host.startProviderHttp({requestId,binding:options.binding,method:body?'POST':'GET',path,...(query?{query}:{}),headers:body?{'content-type':'application/json'}:{},credential:options.credential,bodyTransferId:stage,timeout:{connectMs:5000,idleMs:5000,totalMs:10000}},async()=>{signal?.throwIfAborted();await beforeDispatch?.();signal?.throwIfAborted();});
    responseId=response.bodyTransferId;
    if(response.status<200||response.status>=300||!responseId) throw new Error('Metadata unavailable');
    const chunks:Uint8Array[]=[];let size=0;
    for(;;){signal?.throwIfAborted();const chunk=await options.host.readChunk(responseId);size+=chunk.bytes.length;if(size>LIMITS.modelResponseBytes)throw new Error('Metadata exceeds limit');chunks.push(chunk.bytes);await options.host.acknowledgeChunk({transferId:chunk.transferId,sequence:chunk.sequence,committedOffset:chunk.offset+chunk.bytes.length});if(chunk.final)break;}
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    return object(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
  } finally { signal?.removeEventListener('abort',cancel);for(const transfer of [stage,responseId])if(transfer)await options.host.releaseTransfer(options.nextId(),transfer).catch(()=>{}); }
}

/** Catalogs contain hundreds of model records; they are not individual SSE events. */
export function parseModelCatalog(bytes: Uint8Array): unknown {
  if (bytes.byteLength > LIMITS.modelResponseBytes)
    throw protocolFailure('Provider model catalog exceeds the 8 MiB limit.', 'limit');
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw protocolFailure('Provider model catalog contains invalid JSON or UTF-8.');
  }
  const pending: [unknown, number][] = [[value, 0]];
  let nodes = 0;
  while (pending.length) {
    const [item, depth] = pending.pop()!;
    if (++nodes > 250_000 || depth > 32)
      throw protocolFailure('Provider model catalog structure exceeds parser bounds.', 'limit');
    if (item && typeof item === 'object') {
      for (const key in item) {
        if (!Object.hasOwn(item, key)) continue;
        if (nodes + pending.length >= 250_000)
          throw protocolFailure('Provider model catalog structure exceeds parser bounds.', 'limit');
        pending.push([(item as Record<string, unknown>)[key], depth + 1]);
      }
    }
  }
  return value;
}
