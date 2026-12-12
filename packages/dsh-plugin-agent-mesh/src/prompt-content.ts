import type { AcpPromptContent } from '@agent-mesh/acp-core';

/** Validation and normalization of prompt content blocks before they reach `session/prompt`. */
const MAX_CONTENT_BLOCKS = 12;
const MAX_TEXT_CHARS = 200_000;
const MAX_BASE64_CHARS = 12 * 1024 * 1024;
const IMAGE_MIME = /^image\/(png|jpe?g|gif|webp|bmp)$/i;

/** Validates prompt content blocks before they reach `session/prompt`. */
export function normalizePromptContent(raw: unknown): AcpPromptContent[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error("Field 'content' must be an array.");
  if (raw.length > MAX_CONTENT_BLOCKS) {
    throw new Error(`Field 'content' accepts at most ${MAX_CONTENT_BLOCKS} blocks.`);
  }

  const out: AcpPromptContent[] = [];
  for (const [index, item] of raw.entries()) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`content[${index}] must be an object.`);
    }
    const block = item as Record<string, unknown>;
    const label = `content[${index}]`;

    if (block.type === 'text') {
      if (typeof block.text !== 'string' || block.text.length > MAX_TEXT_CHARS) {
        throw new Error(`${label}.text must be a string of at most ${MAX_TEXT_CHARS} characters.`);
      }
      out.push({ type: 'text', text: block.text });
      continue;
    }

    if (block.type === 'image') {
      if (typeof block.data !== 'string' || !block.data) {
        throw new Error(`${label}.data must be a non-empty base64 string.`);
      }
      if (block.data.length > MAX_BASE64_CHARS) {
        throw new Error(`${label}.data exceeds the attachment size limit.`);
      }
      if (typeof block.mimeType !== 'string' || !IMAGE_MIME.test(block.mimeType)) {
        throw new Error(`${label}.mimeType must be a supported image type.`);
      }
      out.push({
        type: 'image',
        data: block.data,
        mimeType: block.mimeType,
        ...(typeof block.uri === 'string' && block.uri ? { uri: block.uri } : {}),
      });
      continue;
    }

    if (block.type === 'resource_link') {
      if (typeof block.uri !== 'string' || !block.uri.trim() || block.uri.length > 4096) {
        throw new Error(`${label}.uri must be a non-empty string.`);
      }
      if (typeof block.name !== 'string' || !block.name.trim() || block.name.length > 512) {
        throw new Error(`${label}.name must be a non-empty string.`);
      }
      out.push({
        type: 'resource_link',
        uri: block.uri.trim(),
        name: block.name.trim(),
        ...(typeof block.mimeType === 'string' && block.mimeType
          ? { mimeType: block.mimeType }
          : {}),
        ...(typeof block.size === 'number' && Number.isFinite(block.size)
          ? { size: block.size }
          : {}),
      });
      continue;
    }

    if (block.type === 'resource') {
      const resource = block.resource;
      if (!resource || typeof resource !== 'object' || Array.isArray(resource)) {
        throw new Error(`${label}.resource must be an object.`);
      }
      const rec = resource as Record<string, unknown>;
      if (typeof rec.uri !== 'string' || !rec.uri.trim()) {
        throw new Error(`${label}.resource.uri must be a non-empty string.`);
      }
      const text = typeof rec.text === 'string' ? rec.text : undefined;
      const blob = typeof rec.blob === 'string' ? rec.blob : undefined;
      if (text === undefined && blob === undefined) {
        throw new Error(`${label}.resource needs either 'text' or 'blob'.`);
      }
      if (text !== undefined && text.length > MAX_TEXT_CHARS) {
        throw new Error(`${label}.resource.text exceeds the size limit.`);
      }
      if (blob !== undefined && blob.length > MAX_BASE64_CHARS) {
        throw new Error(`${label}.resource.blob exceeds the attachment size limit.`);
      }
      out.push({
        type: 'resource',
        resource: {
          uri: rec.uri.trim(),
          ...(typeof rec.mimeType === 'string' && rec.mimeType ? { mimeType: rec.mimeType } : {}),
          ...(text !== undefined ? { text } : {}),
          ...(blob !== undefined ? { blob } : {}),
        },
      });
      continue;
    }

    throw new Error(`${label}.type '${String(block.type)}' is not supported.`);
  }

  return out;
}
