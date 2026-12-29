import { CART_ROM_HEADER_DATA_LENGTH_OFFSET, CART_ROM_HEADER_DATA_OFFSET } from 'bmsx-spec/bmsx/rom_package';

export type BrowserBootMedia = {
	systemRom: Uint8Array;
	cartridgeRom: Uint8Array | null;
};

export async function loadBrowserMedia(systemRomPath: string, defaultRom: string): Promise<BrowserBootMedia> {
	const romUrl = browserCartridgePath(defaultRom);
	const [systemRom, cartridgeRom] = await Promise.all([fetchBuffer(systemRomPath), fetchCartridge(romUrl)]);
	return { systemRom, cartridgeRom };
}

export function browserCartridgePath(defaultRom: string): string {
	const romUrl = new URL(window.location.href).searchParams.get('rom') || defaultRom;
	if (!romUrl) throw new Error('Missing required URL parameter: ?rom=<path-to-rom>');
	return romUrl;
}

async function fetchRom(url: string): Promise<Response> {
	const response = await fetch(url, { cache: 'no-cache' });
	if (!response.ok) {
		throw new Error(`Failed to fetch ROM from "${url}".`);
	}
	return response;
}

export async function fetchBuffer(url: string): Promise<Uint8Array> {
	return new Uint8Array(await (await fetchRom(url)).arrayBuffer());
}

/** The cartridge is nearly the whole download, so its bytes alone fill the first 80% of the boot bar. */
export async function fetchCartridge(url: string): Promise<Uint8Array> {
	const progress = document.getElementById('boot-progress') as HTMLProgressElement;
	const response = await fetchRom(url);
	let size = 0;
	const counted = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
		transform(chunk, controller) {
			// The ROM states its own size; Content-Length is that of the compressed transfer.
			if (size === 0) {
				const header = new DataView(chunk.buffer, chunk.byteOffset);
				size = header.getUint32(CART_ROM_HEADER_DATA_OFFSET, true) + header.getUint32(CART_ROM_HEADER_DATA_LENGTH_OFFSET, true);
			}
			progress.value += 0.8 * chunk.length / size;
			controller.enqueue(chunk);
		},
	}));
	return new Uint8Array(await new Response(counted).arrayBuffer());
}
