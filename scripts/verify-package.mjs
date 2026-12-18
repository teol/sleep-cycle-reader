import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { listPackage } from '@electron/asar';

const ALLOWED = new Set(['build', 'dist', 'drizzle', 'node_modules', 'package.json']);
const PRIVATE_FILE = /(^|\/)\.env|\.(csv|db|sqlite3?)(-(wal|shm|journal))?$/i;

/** Returns every packaged path that is neither application code nor a dependency. */
export function unexpectedFiles(paths) {
  return paths
    .map((path) => path.replaceAll('\\', '/').replace(/^\//, ''))
    .filter((path) => !ALLOWED.has(path.split('/')[0]) || PRIVATE_FILE.test(path));
}

function resourcesDirectory({ appOutDir, electronPlatformName, packager }) {
  return electronPlatformName === 'darwin'
    ? join(appOutDir, `${packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
    : join(appOutDir, 'resources');
}

/**
 * electron-builder hook: stops before any installer is made if local files, such as a sleep
 * export or database at the repository root, were packaged by a configuration mistake.
 */
export default async function verifyPackage(context) {
  const resources = resourcesDirectory(context);
  const unpacked = join(resources, 'app.asar.unpacked');
  const unexpected = unexpectedFiles([
    ...listPackage(join(resources, 'app.asar'), { isPack: false }),
    ...readdirSync(unpacked, { recursive: true }),
  ]);
  if (unexpected.length)
    throw new Error(
      `Refusing to package ${unexpected.length} unexpected files, including: ${unexpected.slice(0, 5).join(', ')}`,
    );
}
