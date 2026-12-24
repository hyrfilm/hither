import { VfsError } from './error.js';

/** Absolute, case-sensitive paths. No URL decoding or Unicode normalization. */
export function normalizePath(path: string): string {
  if (typeof path !== 'string' || !path.startsWith('/') || /[\\\u0000-\u001f\u007f]/u.test(path)) {
    throw new VfsError('PATH', 'Expected an absolute path without backslashes or control characters');
  }
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (!parts.length) throw new VfsError('PATH', 'Path escapes root');
      parts.pop();
    } else parts.push(part);
  }
  return '/' + parts.join('/');
}

export const below = (path: string, parent: string) => parent === '/' ? path !== '/' : path.startsWith(parent + '/');
export const within = (path: string, parent: string) => path === parent || below(path, parent);
export const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
