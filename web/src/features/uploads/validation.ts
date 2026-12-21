import { NAME_LIMIT, NOTE_LIMIT } from '../../shared/constants';
import type { Settings } from './types';

export function fileError(file: File, config: Settings) {
  if (!file.size) return 'This file is empty.';
  const extension = file.name.split('.').pop()?.toLowerCase();
  const fallback =
    extension === 'mov'
      ? 'video/quicktime'
      : config.acceptedContentTypes.find((type) =>
          type.endsWith('/' + (extension === 'jpg' ? 'jpeg' : extension))
        );
  const type = file.type.toLowerCase() || fallback;
  if (!type || !config.acceptedContentTypes.includes(type)) return 'Unsupported photo or video format.';
  const limit = type.startsWith('image/') ? config.maxImageBytes : config.maxVideoBytes;
  if (file.size > limit) return 'Maximum size is ' + limit / 1e6 + ' MB.';
}

export function guestError(name: string, message: string, items: { file: File }[]) {
  if (
    !name.trim() ||
    [...name.trim()].length > NAME_LIMIT ||
    /[\x00-\x1f\x7f-\x9f\ud800-\udfff]/u.test(name)
  ) {
    return `Enter a name of up to ${NAME_LIMIT} characters.`;
  }
  if (
    [...message.trim()].length > NOTE_LIMIT ||
    /[\x00-\x09\x0b-\x1f\x7f-\x9f\ud800-\udfff]/u.test(message)
  ) {
    return `Use up to ${NOTE_LIMIT} characters for your message.`;
  }
  const encodedLength = (text: string) => 4 * Math.ceil(new TextEncoder().encode(text.trim()).length / 3);
  const size =
    'x-amz-meta-original-filename'.length +
    'x-amz-meta-sender-name'.length +
    encodedLength(name) +
    (message.trim() ? 'x-amz-meta-message'.length + encodedLength(message) : 0);
  // Match the signer's percent encoding of the original filename.
  if (
    items.some(({ file }) => size + encodeURIComponent(file.name).replace(/[!'()*]/g, '%%%').length > 2048)
  ) {
    return 'Shorten your message or use shorter filenames before sharing.';
  }
}
