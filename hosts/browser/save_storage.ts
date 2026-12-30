import type { RgbaImage } from 'bmsx-common/rgba_image';
import type { HostSaveStorage } from '../common/saves';

const PICTURES = 'pictures', STATES = 'states';

function resultOf<T>(request: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

function openDatabase(): Promise<IDBDatabase> {
	const request = indexedDB.open('bmsx.saves');
	request.onupgradeneeded = () => {
		request.result.createObjectStore(PICTURES);
		request.result.createObjectStore(STATES);
	};
	return resultOf(request);
}

/** The games of a site share its storage, so each keeps its saves under the file name of its ROM: the folder changes with every version. */
export class BrowserSaveStorage implements HostSaveStorage {
	private readonly database = openDatabase();

	public constructor(private readonly game: string) {}

	public async readPicture(slot: number): Promise<RgbaImage | undefined> {
		return resultOf((await this.database).transaction(PICTURES).objectStore(PICTURES).get([this.game, slot]));
	}

	public async readState(slot: number): Promise<Uint8Array> {
		const state: Blob = await resultOf((await this.database).transaction(STATES).objectStore(STATES).get([this.game, slot]));
		return new Uint8Array(await new Response(state.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
	}

	public async write(slot: number, picture: RgbaImage, state: Uint8Array): Promise<void> {
		const compressed = await new Response(new Blob([state as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
		const transaction = (await this.database).transaction([PICTURES, STATES], 'readwrite');
		transaction.objectStore(PICTURES).put(picture, [this.game, slot]);
		transaction.objectStore(STATES).put(compressed, [this.game, slot]);
		await new Promise<void>((resolve, reject) => {
			transaction.oncomplete = () => resolve();
			transaction.onabort = () => reject(transaction.error);
		});
	}
}
