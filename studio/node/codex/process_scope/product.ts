import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Build publication shared by the product builder and the Node runtime. Not served to browsers. */
declare const BMSX_STUDIO_SCOPE_TARGET: string | null;
export const PROCESS_SCOPE_TARGET = `${process.platform}-${process.arch}`;
export const PROCESS_SCOPE_SUPPORTED = typeof BMSX_STUDIO_SCOPE_TARGET === 'undefined'
	? process.platform === 'linux' || process.platform === 'win32'
	: PROCESS_SCOPE_TARGET === BMSX_STUDIO_SCOPE_TARGET;
export const PROCESS_SCOPE_BINARY = process.platform === 'win32' ? 'process-scope.exe' : 'process-scope';
export const PROCESS_SCOPE_NATIVE_DIRECTORY = fileURLToPath(new URL('./native/', import.meta.url));
export const PROCESS_SCOPE_PRODUCT_DIRECTORY = fileURLToPath(new URL('../../../.bmsx/process-scope/', import.meta.url));
export const PROCESS_SCOPE_PRODUCT_FILE = join(PROCESS_SCOPE_PRODUCT_DIRECTORY, `${PROCESS_SCOPE_TARGET}.json`);
export type ProcessScopeProduct = { fingerprint: string; executable: string };

// A release owns a single executable beside the server. Only a checkout publishes generations.
export async function processScopeExecutable(): Promise<string> {
	if (typeof BMSX_STUDIO_SCOPE_TARGET !== 'undefined') {
		return join(import.meta.dirname, PROCESS_SCOPE_BINARY);
	}
	let product: ProcessScopeProduct;
	try { product = JSON.parse(await readFile(PROCESS_SCOPE_PRODUCT_FILE, 'utf8')); }
	catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
		throw new Error('Node host tools are not built. Run npm run build:product -- --target node-host-tools before starting the server.', { cause: error });
	}
	return join(PROCESS_SCOPE_PRODUCT_DIRECTORY, product.executable);
}
