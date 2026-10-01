import type { ContentPart } from '@quixi/core/model';
export const TEXT_FILE_MEDIA_TYPES: readonly string[] = Object.freeze(['text/plain', 'text/markdown', 'text/csv', 'application/json', 'application/xml', 'text/xml']);
export function textFileMediaType(name: string): string | null {
  const extension = name.toLowerCase().split('.').pop();
  return ({ txt: 'text/plain', md: 'text/markdown', markdown: 'text/markdown', csv: 'text/csv', json: 'application/json', xml: 'application/xml', log: 'text/plain' } as Record<string, string>)[extension ?? ''] ?? null;
}
export function decodeTextFile(bytes: Uint8Array): string {
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error('This text file is not valid UTF-8. Save a UTF-8 copy and attach it again.'); }
  if (/[\u0000-\u0008\u000e-\u001f]/.test(text)) throw new Error('This file contains binary data. Attach a plain UTF-8 text file instead.');
  return text;
}
/** Preserve the original File in history; send its complete text as model context. */
export function textFilePart(part: ContentPart, bytes: Uint8Array, filename: string): ContentPart {
  return { id: part.id, messageId: part.messageId, order: part.order, kind: 'Text', data: { text: `Attached file: ${filename}\n\n${decodeTextFile(bytes)}` } };
}
