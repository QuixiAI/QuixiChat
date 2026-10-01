import { TEXT_FILE_MEDIA_TYPES } from "./text-files.ts";
import type { ComposerAttachments, ComposerAttachmentsSnapshot } from "./composer-attachments.ts";
import { IMAGE_MEDIA_TYPES, FILE_MEDIA_TYPES, AUDIO_MEDIA_TYPES } from "@quixi/providers";
import "./attachments.css";

const sizeText = (bytes: number) =>
  bytes >= 1_048_576
    ? `${(bytes / 1_048_576).toFixed(1)} MiB`
    : bytes >= 1024
      ? `${Math.round(bytes / 1024)} KiB`
      : `${bytes} bytes`;

/** Staged attachments with image previews and file/audio metadata. Selection
 * goes through the host dialog; drops are handled by the surrounding form. */
export function ComposerAttachmentsView({
  controller,
  snapshot,
  disabled,
  imagesSupported,
  fileMediaTypes = [],
  audioMediaTypes = [],
}: {
  controller: ComposerAttachments;
  snapshot: ComposerAttachmentsSnapshot;
  disabled: boolean;
  imagesSupported: boolean;
  fileMediaTypes?: readonly string[];
  audioMediaTypes?: readonly string[];
}) {
  const locked = disabled || snapshot.busy;
  const filesSupported = fileMediaTypes.some(type => [...FILE_MEDIA_TYPES, ...TEXT_FILE_MEDIA_TYPES].includes(type));
  const audioSupported = audioMediaTypes.some(type => AUDIO_MEDIA_TYPES.includes(type));
  const mediaTypes = [...(imagesSupported ? IMAGE_MEDIA_TYPES : []), ...[...FILE_MEDIA_TYPES, ...TEXT_FILE_MEDIA_TYPES].filter(type => fileMediaTypes.includes(type)), ...AUDIO_MEDIA_TYPES.filter(type => audioMediaTypes.includes(type))];
  return (
    <div className="composer-attachments">
      <div className="composer-attachments-actions">
        <button
          type="button"
          onClick={() => void controller.choose(mediaTypes)}
          disabled={locked || mediaTypes.length === 0}
          aria-describedby="composer-attachments-help"
        >
          {snapshot.busy ? "Attaching…" : filesSupported || audioSupported ? "Attach files" : "Attach image"}
        </button>
        {snapshot.busy && <button type="button" onClick={() => controller.cancelPending()}>Cancel attachment</button>}
        <small id="composer-attachments-help">Drop a file here to chat about it.</small>
        <details className="attachment-formats"><summary>Supported files</summary><p>Text, Markdown, CSV, JSON and XML are sent as text. Images, PDF and audio depend on your model. Up to 20 files, 2.5 MiB total.</p><p>Text and PDF contents become searchable after sending. Images and audio are searchable by filename. Word files are not supported yet.</p></details>
      </div>
      {snapshot.items.length > 0 && (
        <ul className="composer-attachment-list" aria-label={filesSupported || audioSupported || snapshot.items.some(item => item.kind !== "Image") ? "Attached files" : "Attached images"}>
          {snapshot.items.map((item) => (
            <li key={item.id}>
              {item.kind === "Image" && item.previewUrl ? <img src={item.previewUrl} alt={item.filename} /> : <span className="composer-attachment-file" aria-hidden="true">{item.kind === "Audio" ? item.mediaType === "audio/wav" ? "WAV" : "MP3" : item.mediaType === "application/pdf" ? "PDF" : "TXT"}</span>}
              <span>
                {item.filename} · {item.kind === "File" ? `${item.mediaType === "application/pdf" ? "PDF" : "Text"} · ` : item.kind === "Audio" ? `${item.mediaType === "audio/wav" ? "WAV" : "MP3"} · ` : ""}{sizeText(item.byteLength)}
              </span>
              <button
                type="button"
                disabled={locked}
                aria-label={`Remove ${item.filename}`}
                onClick={() => void controller.remove(item.id)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {snapshot.notice && <p role="alert">{snapshot.notice}</p>}
    </div>
  );
}
