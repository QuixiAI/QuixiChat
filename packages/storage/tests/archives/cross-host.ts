/** Plan 09 cross-host restore helpers shared by the web harness (export side)
 * and the native Tauri harness (restore side). Both sides reduce an archive
 * to per-collection record digests and per-file blob hashes so a bounded
 * report can prove the restored candidate equals the exported archive. */
import { canonicalJson } from '@quixi/core/contracts';
import type { EntityPage, StorageOperations } from '@quixi/core/contracts';
import type { CanonicalHistory, JsonValue } from '@quixi/core/model';

export const CROSS_HOST_COLLECTIONS = ['threads', 'threadStates', 'contexts', 'messages', 'generations', 'parts', 'events', 'attachments', 'documents', 'rawObjects', 'importSources', 'sourceIdentities', 'provenance', 'tombstones', 'summaryProposals'] as const;
export type CrossHostCollection = typeof CROSS_HOST_COLLECTIONS[number];
export interface CollectionDigest { count: number; sha256: string }
export interface BlobHash { path: string; sha256: string; bytes: number }
export interface CrossHostDump { collections: Record<CrossHostCollection, CollectionDigest>; records: number; blobs: BlobHash[] }
type Read = <K extends 'readEntities'>(operation: K, args: StorageOperations[K]['args']) => Promise<StorageOperations[K]['result']>;
type StorageRequest = <K extends keyof StorageOperations>(operation: K, args: StorageOperations[K]['args']) => Promise<StorageOperations[K]['result']>;
/** The storage-client surface the cross-host seed/export helpers use:
 * request operations plus the blob/transfer methods. */
export interface CrossHostStorage {
  request<K extends keyof StorageOperations>(id: string, operation: K, args: StorageOperations[K]['args']): Promise<StorageOperations[K]['result']>;
  sendChunk(chunk: { transferId: string; sequence: number; offset: number; bytes: Uint8Array; final: boolean }): Promise<unknown>;
  readChunk(transferId: string): Promise<{ sequence: number; offset: number; bytes: Uint8Array; final: boolean }>;
  acknowledgeChunk(value: { transferId: string; sequence: number; committedOffset: number }): Promise<unknown>;
}
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
export async function sha256Hex(bytes: Uint8Array | string): Promise<string> {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : new Uint8Array(bytes);
  return hex(await crypto.subtle.digest('SHA-256', data));
}
/** Every record of every collection, sorted by identity, reduced to a count and a canonical-JSON digest. */
export interface SeedResult { seedMs: number; batches: number; threadIds: string[] }

/** Seeds the shared cross-host shape: `threads` conversations of `perThread`
 * sealed alternating-role messages through the production worker's bounded
 * commit protocol. Identical content on both hosts keeps dumps comparable. */
export async function seedThreads(storage: CrossHostStorage, workspaceId: string, sizes: { threads: number; perThread: number }): Promise<SeedResult> {
  const id = () => crypto.randomUUID();
  const request = (operation: Parameters<CrossHostStorage["request"]>[1], args: unknown) => storage.request(id(), operation, args as never);
  const started = performance.now();
  let batches = 0;
  const commit = async (mutations: unknown[]) => {
    for (let at = 0; at < mutations.length; at += 125) {
      batches++;
      await request("commit", { transactionId: id(), expectedThreadRevisions: [], stagedBlobIds: [], mutations: mutations.slice(at, at + 125) } as never);
    }
  };
  const mutation = (kind: string, payload: unknown, recordedAt: number) => ({ version: 1, operationId: id(), kind, recordedAt, payload });
  const base = Date.now() - sizes.threads * sizes.perThread * 1000, threadIds: string[] = [];
  let pending: unknown[] = [];
  for (let t = 0; t < sizes.threads; t++) {
    const threadId = id(), contextId = id(), at = base + t * sizes.perThread * 1000;
    threadIds.push(threadId);
    pending.push(mutation("CreateThread", {
      thread: { id: threadId, workspaceId, createdAt: at, recordedAt: at, systemPrompt: null, preferredRoute: null, importSourceId: null },
      context: { id: contextId, threadId, previousId: null, version: 1, systemPrompt: null, preferredRoute: null, recordedAt: at },
      state: { threadId, title: `Scale thread ${String(t + 1).padStart(5, "0")}`, tags: [], pinned: false, archived: false, activeLeafMessageId: null, contextSnapshotId: contextId, routingProfile: null, revision: 0 },
    }, at));
    let parent: string | null = null;
    for (let n = 0; n < sizes.perThread; n++) {
      const messageId = id(), when = at + n * 1000;
      const text = `Passage ${n + 1} of thread ${t + 1} discussing item ${(t * 31 + n * 7) % 997}.`;
      pending.push(mutation("CreateMessage", { message: { id: messageId, threadId, parentId: parent, role: n % 2 ? "assistant" : "user", createdAt: when, recordedAt: when, generationId: null, editedFromMessageId: null, partCount: 1, sealed: true }, parts: [{ id: id(), messageId, order: 0, kind: "Text", data: { text } }] }, when));
      parent = messageId;
      if (n === sizes.perThread - 1) pending.push(mutation("SetActiveBranch", { threadId, value: messageId }, when));
      if (pending.length >= 120) { await commit(pending); pending = []; }
    }
  }
  if (pending.length) await commit(pending);
  return { seedMs: performance.now() - started, batches, threadIds };
}

/** Stages a verified PNG through the production blob protocol and commits a
 * sealed user message carrying it as an Image part, so the archive holds a
 * real blob file for the cross-host hash comparison. */
export async function seedImageAttachment(storage: CrossHostStorage, workspaceId: string, png: Uint8Array, title: string): Promise<{ sha256: string; byteLength: number }> {
  const id = () => crypto.randomUUID();
  const request = (operation: Parameters<CrossHostStorage["request"]>[1], args: unknown) => storage.request(id(), operation, args as never);
  const sha256 = await sha256Hex(png);
  const stage = await request("beginBlobTransfer", { operationId: id(), purpose: "attachment", expectedBytes: png.length, expectedSha256: sha256 }) as { transferId: string };
  await storage.sendChunk({ transferId: stage.transferId, sequence: 0, offset: 0, bytes: png, final: false });
  await storage.sendChunk({ transferId: stage.transferId, sequence: 1, offset: png.length, bytes: new Uint8Array(), final: true });
  await request("finishBlobTransfer", { operationId: id(), transferId: stage.transferId, expectedBytes: png.length, expectedSha256: sha256 });
  const now = Date.now(), threadId = id(), contextId = id(), attachmentId = id(), messageId = id();
  const mutation = (kind: string, payload: unknown) => ({ version: 1, operationId: id(), kind, recordedAt: now, payload });
  await request("commit", {
    transactionId: id(), expectedThreadRevisions: [], stagedBlobIds: [stage.transferId],
    mutations: [
      mutation("RegisterAttachment", { attachment: { id: attachmentId, availability: "available", filename: "seed.png", mimeType: "image/png", sizeBytes: png.length, blobSha256: sha256, rawObjectId: null } }),
      mutation("CreateThread", {
        thread: { id: threadId, workspaceId, createdAt: now, recordedAt: now, systemPrompt: null, preferredRoute: null, importSourceId: null },
        context: { id: contextId, threadId, previousId: null, version: 1, systemPrompt: null, preferredRoute: null, recordedAt: now },
        state: { threadId, title, tags: [], pinned: false, archived: false, activeLeafMessageId: null, contextSnapshotId: contextId, routingProfile: null, revision: 0 },
      }),
      mutation("CreateMessage", {
        message: { id: messageId, threadId, parentId: null, role: "user", createdAt: now, recordedAt: now, generationId: null, editedFromMessageId: null, partCount: 2, sealed: true },
        parts: [
          { id: id(), messageId, order: 0, kind: "Text", data: { text: "What is in this picture?" } },
          { id: id(), messageId, order: 1, kind: "Image", data: { attachmentId, description: "seeded PNG" } },
        ],
      }),
      mutation("SetActiveBranch", { threadId, value: messageId }),
    ],
  } as never);
  return { sha256, byteLength: png.length };
}

export interface PortableExport { bytes: Uint8Array; sha256: string; advances: number; phases: string[]; byteLength: number }

/** Exports the portable container through the production bounded job
 * protocol and reads it back, verifying the digest before the bytes leave
 * the page. Mirrors the web harness's archiveScale.export without its
 * retained-bytes bookkeeping. */
export async function exportPortable(storage: CrossHostStorage): Promise<PortableExport> {
  const id = () => crypto.randomUUID();
  const request = (operation: Parameters<CrossHostStorage["request"]>[1], args: unknown) => storage.request(id(), operation, args as never);
  const operationId = id();
  let job = await request("beginArchiveExport", { operationId, format: "portable" }) as unknown as { state: string; jobId: string; phase: string; failure: { reason: string } | null; output: unknown };
  let advances = 0;
  const phases: string[] = [];
  while (job.state === "working") {
    job = await request("advanceArchiveJob", { operationId: id(), jobId: job.jobId, maxRecords: 128, maxBytes: 1_048_576 }) as unknown as typeof job;
    advances++;
    if (phases.at(-1) !== job.phase) phases.push(job.phase);
    if (advances > 1_000_000) throw new Error("Export did not finish");
  }
  if (job.state !== "ready" || !job.output) throw new Error(`Export ended ${job.state}: ${job.failure?.reason ?? "no output"}`);
  const source = await request("openArchiveExport", { jobId: job.jobId }) as unknown as { transferId: string; byteLength: number; sha256: string };
  const parts: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const chunk = await storage.readChunk(source.transferId);
    parts.push(chunk.bytes); received += chunk.bytes.length;
    await storage.acknowledgeChunk({ transferId: source.transferId, sequence: chunk.sequence, committedOffset: chunk.offset + chunk.bytes.length });
    if (chunk.final) break;
  }
  const bytes = new Uint8Array(received);
  let at = 0; for (const part of parts) { bytes.set(part, at); at += part.length; }
  const sha256 = await sha256Hex(bytes);
  if (sha256 !== source.sha256 || received !== source.byteLength) throw new Error("Export bytes do not match the job's digest");
  await request("releaseArchiveJob", { operationId: id(), jobId: job.jobId });
  return { bytes, sha256, advances, phases, byteLength: received };
}

export async function dumpCollections(read: Read): Promise<{ collections: Record<CrossHostCollection, CollectionDigest>; records: number }> {
  const collections = {} as Record<CrossHostCollection, CollectionDigest>;
  let records = 0;
  for (const collection of CROSS_HOST_COLLECTIONS) {
    const items: Record<string, unknown>[] = [];
    let cursor: string | null = null;
    for (let pageIndex = 0; pageIndex < 10_000; pageIndex++) {
      const page: EntityPage = await read('readEntities', { collection: collection as Exclude<keyof CanonicalHistory, 'version'>, threadId: null, page: { maxItems: 64, maxBytes: 900_000, cursor } });
      items.push(...(page.items as Record<string, unknown>[]));
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    items.sort((a, b) => String(a.id ?? a.threadId).localeCompare(String(b.id ?? b.threadId)));
    collections[collection] = { count: items.length, sha256: await sha256Hex(canonicalJson(items as unknown as JsonValue)) };
    records += items.length;
  }
  return { collections, records };
}
/** Hashes every managed blob file under `<archiveDirectory>/blobs/xx/<digest>` from the page's OPFS root. */
export async function hashBlobDirectory(archiveDirectory: string): Promise<BlobHash[]> {
  const root = await navigator.storage.getDirectory();
  const out: BlobHash[] = [];
  let archive: FileSystemDirectoryHandle;
  try { archive = await root.getDirectoryHandle(archiveDirectory); } catch { return out; }
  let blobs: FileSystemDirectoryHandle;
  try { blobs = await archive.getDirectoryHandle('blobs'); } catch { return out; }
  for await (const [prefix, entry] of (blobs as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    if (entry.kind !== 'directory') continue;
    for await (const [name, file] of (entry as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      if (file.kind !== 'file') continue;
      const blob = await (file as FileSystemFileHandle).getFile();
      out.push({ path: `blobs/${prefix}/${name}`, sha256: await sha256Hex(new Uint8Array(await blob.arrayBuffer())), bytes: blob.size });
      if (out.length > 4096) throw new Error('Cross-host blob hash exceeded its bound');
    }
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
/** Sends portable bytes into an isolated restore candidate and validates it; never activates or releases it. */
export async function restorePortable(storage: { request<K extends keyof StorageOperations>(id: string, operation: K, args: StorageOperations[K]['args']): Promise<StorageOperations[K]['result']>; sendChunk(chunk: { transferId: string; sequence: number; offset: number; bytes: Uint8Array; final: boolean }): Promise<unknown> }, bytes: Uint8Array) {
  const id = () => crypto.randomUUID();
  const jobId = id(), digest = await sha256Hex(bytes);
  const begun = await storage.request(id(), 'beginArchiveRestore', { operationId: jobId, expectedBytes: bytes.length, expectedSha256: digest });
  let offset = 0, sequence = 0;
  while (offset < bytes.length) {
    const part = bytes.subarray(offset, offset + begun.inputTransfer.maxChunkBytes);
    await storage.sendChunk({ transferId: begun.inputTransfer.transferId, sequence: sequence++, offset, bytes: part, final: offset + part.length === bytes.length });
    offset += part.length;
  }
  let job = await storage.request(id(), 'finishArchiveRestore', { operationId: id(), jobId, byteLength: bytes.length, sha256: digest });
  let advances = 0; const phases: string[] = [];
  while (job.state === 'working') {
    job = await storage.request(id(), 'advanceArchiveJob', { operationId: id(), jobId, maxRecords: 128, maxBytes: 1_048_576 });
    advances++;
    if (phases.at(-1) !== job.phase) phases.push(job.phase);
    if (advances > 1_000_000) throw new Error('Restore validation did not finish');
  }
  return { jobId, digest, job, advances, phases };
}
