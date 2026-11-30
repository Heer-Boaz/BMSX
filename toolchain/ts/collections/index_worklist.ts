/** A deduplicated worklist ordered by a fixed domain's dependency ordinals. */
export class IndexWorklist {
	private readonly pending: Uint8Array;
	private readonly heap: number[] = [];

	constructor(size: number) { this.pending = new Uint8Array(size); }

	get length(): number { return this.heap.length; }

	add(index: number): void {
		if (this.pending[index]) return;
		this.pending[index] = 1;
		let at = this.heap.length;
		this.heap.push(index);
		while (at > 0) {
			const parent = (at - 1) >>> 1;
			if (this.heap[parent] <= index) break;
			this.heap[at] = this.heap[parent]; at = parent;
		}
		this.heap[at] = index;
	}

	take(): number {
		const result = this.heap[0], last = this.heap.pop()!;
		this.pending[result] = 0;
		if (this.heap.length === 0) return result;
		let at = 0;
		while (at * 2 + 1 < this.heap.length) {
			let child = at * 2 + 1;
			if (child + 1 < this.heap.length && this.heap[child + 1] < this.heap[child]) ++child;
			if (this.heap[child] >= last) break;
			this.heap[at] = this.heap[child]; at = child;
		}
		this.heap[at] = last;
		return result;
	}
}
