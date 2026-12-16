/** A ROM in its window of the guest buffer: `bytes` are the installed ROM at the window's start. */
export class RomStorage {
	public bytes: Uint8Array;
	public view: DataView;

	public constructor(private readonly window: Uint8Array, rom: Uint8Array) {
		this.bytes = window.subarray(0, 0);
		this.view = new DataView(window.buffer, window.byteOffset, 0);
		this.install(rom);
	}

	public install(rom: Uint8Array): void {
		const window = this.window;
		window.set(rom);
		window.fill(0, rom.byteLength, Math.max(rom.byteLength, this.bytes.byteLength));
		this.bytes = window.subarray(0, rom.byteLength);
		this.view = new DataView(window.buffer, window.byteOffset, rom.byteLength);
	}
}
