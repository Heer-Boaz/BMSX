import { OpCode } from '../../spec/blua32/opcode';
import { TableRecords, TABLE_RECORD_FIELDS_MAX } from './table';
import { ValueTag } from './value';
import type { CompiledRecord } from './compiled_block';
import type { Blua32ExecutionImage, DecodedCode } from './execution_image';
import { nextSetBit } from '../../common/bitset';
import { INSTRUCTION_BYTES } from '../../spec/blua32/instruction_format';
import { COMPILED_BLOCK_MAX_INSTRUCTIONS, compiledBlockEndsBlock, compiledBlockHasContinuation, type CompiledBlockSource } from './compiled_block';

export const enum SourceWord { Queued = 1, Root = 2, Available = 4 }

// CPU-local numeric workspace over one function's words. No prepared code or
// retired region is retained between compilations. The worklist contains
// each physical head once.
export class CompiledSourceGraph {
	public flags = new Uint8Array(0);
	public pending = new Uint32Array(0);
	public skipWidths = new Uint8Array(0);
	private leaders = new Uint32Array(0);
	public pendingCount = 0;
	private basePc = 0;
	private end = 0;

	public begin(basePc: number, end: number): void {
		if (this.flags.length < end) {
			this.flags = new Uint8Array(end);
			this.pending = new Uint32Array(end);
			this.skipWidths = new Uint8Array(end);
			this.leaders = new Uint32Array((end + 31) >>> 5);
		}
		this.basePc = basePc;
		this.end = end;
		this.pendingCount = 0;
		this.flags.fill(0, 0, end);
		this.leaders.fill(0, 0, (end + 31) >>> 5);
	}

	public enqueue(pc: number, leader: boolean, root = false): void {
		const word = (pc - this.basePc) / INSTRUCTION_BYTES;
		if (word < 0 || word >= this.end) return;
		const flags = this.flags[word];
		if (leader || flags & SourceWord.Queued) this.leaders[word >>> 5] |= 1 << (word & 31);
		this.flags[word] = flags | SourceWord.Queued | (root ? SourceWord.Root : 0);
		if (!(flags & SourceWord.Queued)) {
			this.skipWidths[word] = 0;
			this.pending[this.pendingCount++] = word;
		}
	}

	private record(decoded: DecodedCode, word: number, instructions: number, image: Pick<Blua32ExecutionImage, 'constTags' | 'constWords'>): CompiledRecord | undefined {
		const count = decoded.c[word], destination = decoded.a[word];
		if (decoded.b[word] !== 0 || count < 2 || count > TABLE_RECORD_FIELDS_MAX
			|| instructions + count > COMPILED_BLOCK_MAX_INSTRUCTIONS) return;
		const keys = new Uint32Array(count), operands = new Int16Array(count);
		let end = word + 1, last = word;
		for (let i = 0; i < count; ++i) {
			if (end >= this.end || !(this.flags[end] & SourceWord.Available)
				|| decoded.ops[end] !== OpCode.SETFIELD || decoded.a[end] !== destination || decoded.c[end] === destination) return;
			const k = decoded.b[end], key = image.constWords[k];
			if (image.constTags[k] !== ValueTag.String) return;
			for (let j = 0; j < i; ++j) if (keys[j] === key) return;
			keys[i] = key; operands[i] = decoded.c[end];
			last = end; ++end;
		}
		if (end > this.end) return;
		// The unfused stores keep their own entries. Split their straight
		// sequence at the actual consumer of the allocated table (often RET).
		if (end < this.end) this.leaders[end >>> 5] |= 1 << (end & 31);
		return { template: TableRecords.planStringRecord(keys), operands, end, last };
	}

	public plan(decoded: DecodedCode, image: Pick<Blua32ExecutionImage, 'constTags' | 'constWords'>): CompiledBlockSource[] {
		const plans: CompiledBlockSource[] = [];
		for (let head = nextSetBit(this.leaders, 0, this.end); head < this.end;
			head = nextSetBit(this.leaders, head + 1, this.end)) {
			if (!(this.flags[head] & SourceWord.Available)) continue;
			// Discover the semantic span before partitioning its private groups.
			let cursor = head;
			for (;;) {
				const successor = cursor + 1;
				if (compiledBlockEndsBlock(decoded.ops[cursor], decoded.b[cursor])
					|| successor >= this.end || !(this.flags[successor] & SourceWord.Available)
					|| (this.leaders[successor >>> 5] & (1 << (successor & 31)))) break;
				cursor = successor;
			}
			const end = cursor + 1;
			let segment = head, instructions = 0;
			for (let word = head; word < end; ++word) {
				const next = word + 1, final = next === end;
				++instructions;
				if (!final && instructions < COMPILED_BLOCK_MAX_INSTRUCTIONS
					&& !compiledBlockHasContinuation(decoded.ops[word], decoded.b[word])) continue;
				plans.push({ decoded, firstWord: segment, endWord: next, pc: (this.basePc + segment * INSTRUCTION_BYTES) >>> 0,
					skippedInstructionWidth: final ? this.skipWidths[cursor] : 0, fallthrough: !final,
					record: decoded.ops[word] === OpCode.NEWT ? this.record(decoded, word, instructions, image) : undefined });
				segment = next;
				instructions = 0;
			}
		}
		return plans;
	}
}
