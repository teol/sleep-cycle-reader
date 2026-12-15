import { describe, expect, it } from 'vitest';
import { startupErrorMessage } from '../electron/startup-error.js';

const failure = (code: unknown, cause?: unknown) =>
  Object.assign(new Error('failed at /private/synthetic/path', { cause }), { code });

describe('startup error message', () => {
  it('blames the database only for SQLite errors', () => {
    const message = startupErrorMessage(failure('SQLITE_CORRUPT'));
    expect(message).toContain('database could not be opened');
    expect(message).toContain('Error code: SQLITE_CORRUPT');
    const native = startupErrorMessage(failure('ERR_DLOPEN_FAILED'));
    expect(native).toContain('The application could not start.');
    expect(native).toContain('Error code: ERR_DLOPEN_FAILED');
  });

  it('finds the code of a wrapped error', () => {
    expect(startupErrorMessage(failure(undefined, failure('SQLITE_READONLY')))).toContain(
      'Error code: SQLITE_READONLY',
    );
  });

  it('never shows messages, paths or unexpected codes', () => {
    for (const error of [failure(undefined), failure('/private/synthetic/path'), 'text', null]) {
      const message = startupErrorMessage(error);
      expect(message).not.toContain('private');
      expect(message).not.toContain('Error code');
    }
  });
});
