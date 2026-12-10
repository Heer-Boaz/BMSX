import { NEW_INDEX_KEY } from '../../spec/blua32/machine_strings';
import { ValueTag } from '../../spec/blua32/value';
import { OpCode } from '../../spec/blua32/opcode';
import { TableRecords } from './table';
import type { CompiledRecord } from './compiled_block';
import type { Blua32ExecutionImage, DecodedCode } from './execution_image';
import { nextSetBit } from '../../common/bitset';
import { INSTRUCTION_BYTES } from '../../spec/blua32/instruction_format';
import { COMPILED_BLOCK_MAX_INSTRUCTIONS, compiledBlockEndsBlock, compiledBlockHasContinuation, type CompiledBlockSource } from './compiled_block';

export const enum SourceWord { Queued = 1, Root = 2, Available = 4 }
type CompiledSourceImage = Pick<Blua32ExecutionImage, 'constSlots' | 'tableTemplates'>;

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

	// TDUP and the stores into its own String keys that follow it: lj_opt_mem.c
	// fwd_hrefk drops the key guard on a TDUP table and lj_opt_fold.c
	// barrier_tnew_tdup the barrier on a new table. Each key's node is the
	// template's, so a fused store writes its node directly. A __newindex store
	// changes the absence byte and remains an ordinary store.
	private record(decoded: DecodedCode, word: number, instructions: number, image: CompiledSourceImage): CompiledRecord | undefined {
		const destination = decoded.a[word], template = image.tableTemplates[image.constSlots[2 * decoded.bx[word]]];
		const nodes: number[] = [], operands: number[] = [];
		let end = word + 1;
		for (; end < this.end && instructions + nodes.length < COMPILED_BLOCK_MAX_INSTRUCTIONS; ++end) {
			if (!(this.flags[end] & SourceWord.Available) || decoded.ops[end] !== OpCode.SETFIELD
				|| decoded.a[end] !== destination || decoded.c[end] === destination) break;
			const k = decoded.b[end], key = image.constSlots[2 * k];
			if (image.constSlots[2 * k + 1] !== ValueTag.String || key === NEW_INDEX_KEY) break;
			const node = TableRecords.templateStringNode(template, key);
			if (node < 0) break;
			nodes.push(node); operands.push(decoded.c[end]);
		}
		if (nodes.length === 0) return;
		// The unfused stores keep their own entries. Split their straight
		// sequence at the actual consumer of the allocated table (often RET).
		if (end < this.end) this.leaders[end >>> 5] |= 1 << (end & 31);
		return { nodes: Int16Array.from(nodes), operands: Int16Array.from(operands), end, last: end - 1 };
	}

	public plan(decoded: DecodedCode, image: CompiledSourceImage): CompiledBlockSource[] {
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
					record: decoded.ops[word] === OpCode.TDUP ? this.record(decoded, word, instructions, image) : undefined });
				segment = next;
				instructions = 0;
			}
		}
		return plans;
	}
}
