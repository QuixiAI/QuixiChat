import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppServices } from '../../src/runtime/library.ts';
import type { Attachment } from '@quixi/core/model';
import { chatDocuments, createAttachmentDocumentIndexer } from '../../src/features/attachments/document-indexing.ts';
import { textFilePart } from '../../src/features/attachments/text-files.ts';
const id = () => crypto.randomUUID();
const attachment = (mimeType: string): Attachment => ({ id: id(), mimeType, availability: 'available', filename: 'note.pdf', sizeBytes: 12, blobSha256: 'a'.repeat(64), rawObjectId: null });
test('chat text mapping retains original part identity while sending complete Unicode text', () => {
  const original = { id: id(), messageId: id(), order: 1, kind: 'File' as const, data: { attachmentId: id(), description: null } };
  const mapped = textFilePart(original, new TextEncoder().encode('jade compass 🧭'), 'notes.md');
  assert.equal(original.kind, 'File');
  assert.equal(mapped.id, original.id);
  assert.equal(mapped.kind, 'Text');
  assert.match(JSON.stringify(mapped), /jade compass 🧭/);
  assert.throws(() => textFilePart(original, new Uint8Array([0xff]), 'bad.txt'), /UTF-8/);
});
test('committed file identities are recovered on reopen; PDFs index once and deliberate clearing is respected', async () => {
  const files = [attachment('application/pdf'), attachment('application/pdf'), attachment('text/plain'), attachment('image/png')];
  const documents = chatDocuments(files, id(), Date.now());
  assert.equal(documents.length, 3);
  const extracted: string[] = [];
  const services = { archiveId: id(), storage: {
    async request(_id: string, operation: string, args: any) {
      if (operation === 'readEntities') return { items: documents, nextCursor: null };
      if (operation === 'readEntity') return files.find(file => file.id === args.id);
      if (operation === 'getDocumentExtraction') return args.documentId === documents[1]!.id ? { state: 'cleared' } : null;
      throw new Error(operation);
    }, sendChunk() {}, readChunk() {}, acknowledgeChunk() {}, cancel() {}, onProgress() {}, onChange() {},
  } } as unknown as AppServices;
  const indexer = createAttachmentDocumentIndexer(services, async options => { extracted.push(options.documentId); return { state: 'completed' } as any; });
  await indexer.start();
  assert.deepEqual(extracted, [documents[0]!.id]);
  indexer.enqueue(documents);
  await indexer.dispose();
  assert.deepEqual(extracted, [documents[0]!.id]);
});
