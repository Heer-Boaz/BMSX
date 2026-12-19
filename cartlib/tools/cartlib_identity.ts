import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { FileAccess } from 'bmsx/scripts/lib/file_access';
import { sourceTreeIdentity } from 'bmsx/scripts/rompacker/build_state';

/** What needs cartlib's checkout. cartlib's release bundles `released_identity.ts` in its place,
 * with its identity fixed when the release is made. */

/** The identity of cartlib's tools, as the conversions they run depend on it. */
// disable-next-line single_line_method_pattern -- the seam cartlib's release replaces with its fixed identity.
export function cartlibIdentity(access: FileAccess): string {
	return sourceTreeIdentity([join(dirname(createRequire(import.meta.url).resolve('cartlib/package.json')), 'tools')], access);
}
