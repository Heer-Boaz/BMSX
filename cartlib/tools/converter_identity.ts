import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { buildSync } from 'esbuild';

/** What needs cartlib's checkout. cartlib's release bundles `released_converter_identity.ts` in its
 * place, with the identity of the converter it ships. */

/** The identity of cartlib's asset converter: the program esbuild builds of the conversion, with
 * everything it bundles. A change that does not reach the conversion leaves it as it is. */
export function converterIdentity(): string {
	const [program] = buildSync({ entryPoints: [join(import.meta.dirname, 'build.ts')], bundle: true, write: false,
		platform: 'node', format: 'esm', external: ['esbuild'], logLevel: 'silent' }).outputFiles;
	return createHash('sha256').update(program.contents).digest('hex');
}
