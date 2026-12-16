import type { AmAttachment } from '../ui-composer-types.js';
import { hostPathFor, MAX_ATTACHMENT_BYTES, readFileAsBase64, TEXT_LIKE, uid } from '../prompt.js';
import { tr } from '../i18n/index.js';

/** Clipboard, picker and drop all use the same attachment policy. Capture live FileLists before awaiting. */
export async function readAttachments(
  files: Iterable<File> | null | undefined,
  cwd: string,
  report: (message: string) => void,
): Promise<AmAttachment[]> {
  const result: AmAttachment[] = [];
  for (const file of Array.from(files || [])) {
    const { name, size, type } = file;
    if (size > MAX_ATTACHMENT_BYTES) {
      report(tr('chat.fileTooLarge', { name }));
      continue;
    }
    const base = { id: uid(), name, size };
    try {
      if (type.startsWith('image/')) {
        const data = await readFileAsBase64(file);
        result.push({ ...base, kind: 'image', mimeType: type, data, preview: `data:${type};base64,${data}` });
        continue;
      }
      const path = hostPathFor(file);
      if (path) {
        result.push({ ...base, kind: 'file', mimeType: type || undefined, path, cwd });
      } else if (TEXT_LIKE.test(name) && size <= 256 * 1024) {
        result.push({
          ...base, kind: 'file', mimeType: type || 'text/plain',
          text: await file.text(), uri: `attachment://${encodeURIComponent(name)}`,
        });
      } else {
        report(tr('chat.fileNotAttachable', { name }));
      }
    } catch (error) {
      console.warn('[agent-mesh] attachment read failed:', error);
      report(tr('chat.readFileFailed', { name }));
    }
  }
  return result;
}
