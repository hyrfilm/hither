export class VfsError extends Error {
  override readonly name = 'VfsError';
  constructor(
    readonly code: 'PATH' | 'TEXT' | 'BUNDLE' | 'COLLISION' | 'IS_DIRECTORY' | 'NOT_DIRECTORY' | 'NOT_FOUND' | 'SNAPSHOT' | 'STORAGE' | 'STALE',
    message: string,
    options?: ErrorOptions,
  ) { super(message, options); }
}
