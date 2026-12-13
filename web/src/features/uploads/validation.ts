import type { Settings } from './types';

export function fileError(file: File, config: Settings) {
  if (!file.size) return 'This file is empty.';
  const extension = file.name.split('.').pop()?.toLowerCase();
  const fallback = extension === 'mov' ? 'video/quicktime' :
    config.acceptedContentTypes.find(type => type.endsWith('/' + (extension === 'jpg' ? 'jpeg' : extension)));
  const type = file.type.toLowerCase() || fallback;
  if (!type || !config.acceptedContentTypes.includes(type)) return 'Unsupported photo or video format.';
  const limit = type.startsWith('image/') ? config.maxImageBytes : config.maxVideoBytes;
  if (file.size > limit) return 'Maximum size is ' + limit / 1e6 + ' MB.';
}
