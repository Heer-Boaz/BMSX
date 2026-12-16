export const HISTORY_PAGE_BYTE_SHIFT = 10;
export const HISTORY_PAGE_BYTE_SIZE = 1 << HISTORY_PAGE_BYTE_SHIFT;
export const HISTORY_PAGE_BYTE_MASK = HISTORY_PAGE_BYTE_SIZE - 1;

// A page's word while rewind history tracks it and nothing has written it.
// The first physical write clears it (dlmalloc.c does so for the allocator's own words).
export const HISTORY_PAGE_CLEAN = 1 << 8;

/** Rewind history's view of RAM writes: one word per page. */
export class HistoryPageWrites {
	private readonly values: Uint32Array;
	private epoch = 0;

	public constructor(byteLength: number, groupBuffer: ArrayBuffer, groupOffset: number) {
		this.values = new Uint32Array(groupBuffer, groupOffset, (byteLength + HISTORY_PAGE_BYTE_SIZE - 1) >>> HISTORY_PAGE_BYTE_SHIFT);
	}

	public pageData(): Uint32Array { return this.values; }

	public historyPageDirty(firstPage: number, endPage: number): boolean {
		for (let page = firstPage; page < endPage; ++page)
			if (this.values[page] === 0) return true;
		return false;
	}

	public armHistoryWrites(): void {
		this.values.fill(HISTORY_PAGE_CLEAN);
		this.epoch = ((this.epoch + 2) | 1) >>> 0;
	}

	public disarmHistoryWrites(): void {
		this.values.fill(0);
		this.epoch = (this.epoch & ~1) >>> 0;
	}

	public consumeHistoryWrites(offset: number, byteLength: number): void {
		if (byteLength === 0) return;
		const lastPage = (offset + byteLength - 1) >>> HISTORY_PAGE_BYTE_SHIFT;
		for (let page = offset >>> HISTORY_PAGE_BYTE_SHIFT; page <= lastPage; ++page) this.values[page] = 0;
	}

	// One aligned slot (a whole Value, or one of its words) cannot straddle a page.
	public recordPrivateValueWrite(offset: number): void {
		this.values[offset >>> HISTORY_PAGE_BYTE_SHIFT] = 0;
	}

	// The low bit enables tracking. A new epoch re-arms register windows.
	public historyEpoch(): number { return this.epoch; }
	public historyWritesArmed(): boolean { return (this.epoch & 1) !== 0; }
}
