/** Error codes are safe to display, unlike messages and stacks, which may contain private paths. */
function errorCode(error: unknown): string | undefined {
  for (let current = error, depth = 0; current instanceof Error && depth < 5; depth += 1) {
    const { code } = current as { code?: unknown };
    if (typeof code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(code)) return code;
    current = current.cause;
  }
  return undefined;
}

export function startupErrorMessage(error: unknown): string {
  const code = errorCode(error);
  const explanation = code?.startsWith('SQLITE_')
    ? 'The local sleep database could not be opened. Check that your disk is not full and that the application can write to its data folder, then try again.'
    : 'The application could not start. Try again, then reinstall it if the problem continues. Reinstalling keeps your sleep data.';
  return code ? `${explanation}\n\nError code: ${code}` : explanation;
}
