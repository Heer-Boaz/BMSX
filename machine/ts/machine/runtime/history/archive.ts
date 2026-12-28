import type { VideoMemoryImage } from 'bmsx-common/memory_image';
import { APU_SAMPLE_RAM_BYTES } from 'bmsx-spec/audio/apu';
import type { Runtime } from '../runtime';
import { applyRuntimeCheckpointState, RuntimeRestoreOrigin, type RuntimeCheckpointState } from '../save_state';
import type { HistoryOptions } from './history';
import { HISTORY_WASM_BASE64 } from './pages_wasm.generated';

type HistoryPages = {
	readonly __heap_base: WebAssembly.Global;
	history_capacity(budget: number, limit: number, bytes: number, residentBytes: number): number;
	history_init(store: number, budget: number, slots: number, bytes: number): void;
	history_reserve(store: number, slot: number, retained: number): number;
	history_store(store: number, offset: number, image: number, bytes: number): void;
	history_load(store: number, slot: number, offset: number, image: number, bytes: number): void;
};

let compiled: WebAssembly.Module | undefined;

// The worker and the frame loop take turns owning the same Wasm memory.
// After setup a message transfers ownership, never the bank contents.
const STORE_WORKER = `
onmessage = ({ data: { module, memory, store, image, bytes } }) => {
	const { history_store } = new WebAssembly.Instance(module, {env: {memory}}).exports;
	onmessage = () => {
		history_store(store, 0, image, bytes);
		postMessage(null);
	};
};`;

/** One staging image and a fixed page pool, including all slot maps. */
export class CheckpointArchive {
	public readonly capacity: number;
	public readonly ram: Uint8Array;
	public readonly video: VideoMemoryImage;
	public readonly samples: Uint8Array;
	public readonly cartridge: Uint8Array;
	public busy = false;
	private readonly pages: HistoryPages;
	private readonly store: number;
	private readonly image: number;
	private readonly bytes: number;
	private readonly worker: Worker | undefined;

	public constructor(runtime: Runtime, options: HistoryOptions) {
		const { checkpointCapacity, bankBudget, residentVideo } = options;
		const videoBytes = runtime.model.gxGpuVramBytes;
		const residentBytes = residentVideo ? videoBytes : 0;
		const ramBytes = runtime.machine.memory.ramByteCount();
		const cartBytes = runtime.machine.cartridgeController.ramByteCount();
		compiled ??= new WebAssembly.Module(Uint8Array.from(atob(HISTORY_WASM_BASE64), byte => byte.charCodeAt(0)));
		const memory = new WebAssembly.Memory({ initial: 1, maximum: bankBudget >>> 16, shared: true });
		this.pages = new WebAssembly.Instance(compiled, { env: { memory } }).exports as unknown as HistoryPages;
		this.image = this.pages.__heap_base.value;
		this.bytes = ramBytes + videoBytes - residentBytes + APU_SAMPLE_RAM_BYTES + cartBytes;
		this.store = (this.image + this.bytes + 63) & ~63;
		this.capacity = this.pages.history_capacity(bankBudget - this.store, checkpointCapacity, this.bytes, residentBytes);
		const cpuBudget = bankBudget - this.capacity * residentBytes;
		memory.grow((cpuBudget >>> 16) - 1);
		this.pages.history_init(this.store, cpuBudget - this.store, this.capacity, this.bytes);
		let offset = this.image;
		const bank = (length: number) => {
			const view = new Uint8Array(memory.buffer, offset, length);
			offset += length;
			return view;
		};
		this.ram = bank(ramBytes);
		this.video = { slot: 0, bytes: bank(videoBytes - residentBytes) };
		this.samples = bank(APU_SAMPLE_RAM_BYTES);
		this.cartridge = bank(cartBytes);
		if (options.background) {
			const url = URL.createObjectURL(new Blob([STORE_WORKER], { type: 'text/javascript' }));
			this.worker = new Worker(url, { name: 'BMSX rewind' });
			URL.revokeObjectURL(url);
			this.worker.onmessage = () => { this.busy = false; };
			this.worker.postMessage({ module: compiled, memory, store: this.store, image: this.image, bytes: this.bytes });
		}
	}

	public dispose(): void { this.worker?.terminate(); }

	public reserve(slot: number, retained: number): number {
		this.video.slot = slot;
		return this.pages.history_reserve(this.store, slot, retained);
	}

	public submit(): void {
		if (this.worker) {
			this.busy = true;
			this.worker.postMessage(null);
		} else {
			// A headless replay may advance many ticks in one synchronous call.
			this.pages.history_store(this.store, 0, this.image, this.bytes);
		}
	}

	public restore(runtime: Runtime, state: RuntimeCheckpointState, slot: number): VideoMemoryImage {
		if (this.video.slot !== slot) {
			this.pages.history_load(this.store, slot, 0, this.image, this.bytes);
			this.video.slot = slot;
		}
		runtime.machine.memory.ramData().set(this.ram);
		applyRuntimeCheckpointState(runtime, state, RuntimeRestoreOrigin.HistorySeek);
		return this.video;
	}
}
