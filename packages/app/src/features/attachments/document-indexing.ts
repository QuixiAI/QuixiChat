import { TEXT_FILE_MEDIA_TYPES } from "./text-files.ts";
import type { EntityPage, StorageClient } from '@quixi/core/contracts';
import type { Attachment, Document } from '@quixi/core/model';
import type { AppServices } from '../../runtime/library.ts';
import type { PdfPersistenceOptions } from '@quixi/documents/storage';

/** Documents share the original chat attachment bytes; no second upload. */
export function chatDocuments(attachments: readonly Attachment[], workspaceId: string, now: number): Document[] {
  return attachments.filter(item => item.mimeType === 'application/pdf' || TEXT_FILE_MEDIA_TYPES.includes(item.mimeType ?? '')).map(item => ({
    id: crypto.randomUUID(), workspaceId, attachmentId: item.id,
    title: item.filename?.replace(/\.pdf$/i, '') || 'Attached document',
    createdAt: now, recordedAt: now, importSourceId: null,
  }));
}

/** One bounded extraction at a time. Saved documents are rediscovered on reopen,
 * including a chat committed before this process could enqueue its indexing. */
export function createAttachmentDocumentIndexer(services: AppServices, extract = async (options: PdfPersistenceOptions) =>
  (await import('@quixi/documents/storage')).persistPdfDocument(options)) {
  const client = services.storage;
  const storage: StorageClient & { readonly archiveId: string } = {
    archiveId: services.archiveId,
    request: (...args) => disposed ? Promise.reject(new Error('Archive indexing stopped.')) : client.request(...args),
    sendChunk: client.sendChunk.bind(client), readChunk: client.readChunk.bind(client),
    acknowledgeChunk: client.acknowledgeChunk.bind(client), cancel: client.cancel.bind(client),
    onProgress: client.onProgress.bind(client), onChange: client.onChange.bind(client), close: async () => {},
  };
  const queue = new Map<string, Document>();
  const attempted = new Set<string>();
  const listeners = new Set<() => void>();
  let snapshot = { busy: false, notice: null as string | null };
  let disposed = false, running: Promise<void> | null = null, discovery: Promise<void> | null = null;
  const abort = new AbortController();
  const patch = (value: Partial<typeof snapshot>) => {
    if (disposed) return;
    snapshot = { ...snapshot, ...value }; listeners.forEach(listener => listener());
  };
  const unsubscribe = services.archiveSession?.onSelectionChange(() => { disposed = true; abort.abort(); queue.clear(); });
  function drain() {
    if (running || disposed) return;
    running = (async () => {
      for (const [documentId, document] of queue) {
        queue.delete(documentId);
        if (disposed) break;
        if (attempted.has(documentId)) continue;
        attempted.add(documentId);
        try {
          const attachment = await storage.request(crypto.randomUUID(), 'readEntity', { collection: 'attachments', id: document.attachmentId }) as unknown as Attachment | null;
          if (disposed) break;
          if (attachment?.mimeType !== 'application/pdf' || attachment.availability !== 'available') continue;
          const run = await storage.request(crypto.randomUUID(), 'getDocumentExtraction', { documentId });
          if (disposed) break;
          // Respect deliberate clearing/cancellation and do not repeatedly retry damaged files.
          if (run && !(run.state === 'working' || run.state === 'interrupted' && run.failure === 'confirmed_producer_loss')) continue;
          patch({ busy: true, notice: `Making ${document.title} searchable…` });
          const result = await extract({ storage, documentId, signal: abort.signal });
          if (disposed) break;
          patch({ notice: result.state === 'completed' ? `${document.title} is ready to search.` : `${document.title} is saved. Its text could not be fully indexed; review it under Preferences → Advanced tools → Files & indexing.` });
        } catch {
          if (!disposed) patch({ notice: `${document.title} is saved, but search indexing needs attention. Review it under Preferences → Advanced tools → Files & indexing.` });
        }
      }
    })().finally(() => { running = null; patch({ busy: false }); if (queue.size && !disposed) drain(); });
  }
  function enqueue(documents: readonly Document[]) {
    if (disposed) return;
    for (const document of documents) if (!attempted.has(document.id)) queue.set(document.id, document);
    drain();
  }
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => snapshot,
    enqueue,
    start() {
      if (discovery || disposed) return discovery ?? Promise.resolve();
      discovery = (async () => {
        let cursor: string | null = null;
        do {
          const result: EntityPage = await storage.request(crypto.randomUUID(), 'readEntities', { collection: 'documents', threadId: null, page: { maxItems: 16, maxBytes: 65536, cursor } });
          if (disposed) return;
          enqueue(result.items as unknown as Document[]);
          if (running) await running;
          cursor = result.nextCursor;
        } while (cursor && !disposed);
      })().catch(() => { patch({ notice: 'Background file indexing could not start. Your saved files are unchanged.' }); });
      return discovery;
    },
    async dispose() { disposed = true; abort.abort(); queue.clear(); unsubscribe?.(); listeners.clear(); await Promise.allSettled([running, discovery]); },
  };
}
