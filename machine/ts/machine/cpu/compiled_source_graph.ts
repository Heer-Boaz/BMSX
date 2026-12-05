import { OpCode } from '../../spec/blua32/opcode';
import { TableRecords, TABLE_RECORD_FIELDS_MAX } from './table';
import { ValueTag } from './value';
import type { CompiledRecord } from './compiled_block';
import type { Blua32ExecutionImage } from './execution_image';
import { nextSetBit } from '../../common/bitset';
import { INSTRUCTION_BYTES } from '../../spec/blua32/instruction_format';
import { COMPILED_BLOCK_MAX_INSTRUCTIONS, compiledBlockEndsBlock, compiledBlockHasContinuation, type CompiledBlockSource } from './compiled_block';
import { COMPILED_VERSION_MAX_PAGES, DECODED_PAGE_SHIFT, DECODED_PAGE_WORDS, type DecodedInstructionPage } from './execution_image';

export const enum SourceWord { Queued = 1, Root = 2, Available = 4 }
const WINDOW_WORDS = COMPILED_VERSION_MAX_PAGES * DECODED_PAGE_WORDS;

// CPU-local numeric workspace. No execution image, page or retired region is
// retained between compilations. The worklist contains each physical head once.
export class CompiledSourceGraph {
	public readonly flags = new Uint8Array(WINDOW_WORDS);
	public readonly pending = new Uint16Array(WINDOW_WORDS);
	public readonly skipWidths = new Uint8Array(WINDOW_WORDS);
	private readonly leaders = new Uint32Array(WINDOW_WORDS >>> 5);
	// Page-local entry word plus one. Zero means no resident source covers it.
	public readonly owners = new Uint16Array(WINDOW_WORDS);
	public pendingCount = 0;
	private basePc = 0;
	private first = 0;
	private end = 0;

	public begin(basePc: number, first: number, end: number): void {
		this.basePc = basePc;
		this.first = first;
		this.end = end;
		this.pendingCount = 0;
		this.flags.fill(0, first, end);
		this.leaders.fill(0, first >>> 5, (end + 31) >>> 5);
	}

	public enqueue(pc: number, leader: boolean, root = false): void {
		const word = (pc - this.basePc) / INSTRUCTION_BYTES;
		if (word < this.first || word >= this.end) return;
		const flags = this.flags[word];
		if (leader || flags & SourceWord.Queued) this.leaders[word >>> 5] |= 1 << (word & 31);
		this.flags[word] = flags | SourceWord.Queued | (root ? SourceWord.Root : 0);
		if (!(flags & SourceWord.Queued)) {
			this.skipWidths[word] = 0;
			this.pending[this.pendingCount++] = word;
		}
	}

	public indexOwners(pages: readonly DecodedInstructionPage[]): void {
		this.owners.fill(0, this.first, this.end);
		for (let index = 0; index < pages.length; ++index) {
			const cache = pages[index].compiledBlocks;
			if (cache === null) continue;
			const base = index * DECODED_PAGE_WORDS, end = Math.min(this.end - base, DECODED_PAGE_WORDS);
			for (let entry = nextSetBit(cache.occupied, 0, end); entry < end; entry = nextSetBit(cache.occupied, entry + 1, end)) {
				const block = cache.entries[entry]!;
				this.owners.fill(entry + 1, Math.max(this.first, base + entry), base + Math.min(entry + block.sourceWords, end));
			}
		}
	}

	private record(page: DecodedInstructionPage, base: number, word: number, instructions: number, image: Pick<Blua32ExecutionImage, 'constTags' | 'constWords'>): CompiledRecord | undefined {
		const count = page.c[word], destination = page.a[word];
		if (page.writeWatches !== null || page.b[word] !== 0 || count < 2 || count > TABLE_RECORD_FIELDS_MAX
			|| instructions + count > COMPILED_BLOCK_MAX_INSTRUCTIONS) return;
		const keys = new Uint32Array(count), operands = new Int16Array(count);
		let end = word + page.widths[word], last = word;
		for (let i = 0; i < count; ++i) {
			if (end >= DECODED_PAGE_WORDS || base + end >= this.end || !(this.flags[base + end] & SourceWord.Available)
				|| page.ops[end] !== OpCode.SETFIELD || page.a[end] !== destination || page.c[end] === destination) return;
			const k = page.b[end], key = image.constWords[k];
			if (image.constTags[k] !== ValueTag.String) return;
			for (let j = 0; j < i; ++j) if (keys[j] === key) return;
			keys[i] = key; operands[i] = page.c[end];
			last = end; end += page.widths[end];
		}
		if (end > DECODED_PAGE_WORDS || base + end > this.end) return;
		// The unfused stores keep their own entries. Split their straight
		// sequence at the actual consumer of the allocated table (often RET).
		const target = base + end;
		if (target < this.end) this.leaders[target >>> 5] |= 1 << (target & 31);
		return { template: TableRecords.planStringRecord(keys), operands, end, last };
	}

	public plan(pages: readonly DecodedInstructionPage[], image: Pick<Blua32ExecutionImage, 'constTags' | 'constWords'>): CompiledBlockSource[] {
		const plans: CompiledBlockSource[] = [];
		for (let head = nextSetBit(this.leaders, this.first, this.end); head < this.end;
			head = nextSetBit(this.leaders, head + 1, this.end)) {
			if (!(this.flags[head] & SourceWord.Available)) continue;
			const page = pages[head >>> DECODED_PAGE_SHIFT], first = head & (DECODED_PAGE_WORDS - 1), base = head - first;
			// Discover the semantic span before partitioning its private groups.
			let cursor = first;
			for (;;) {
				const successor = cursor + page.widths[cursor], index = base + successor;
				if (compiledBlockEndsBlock(page.ops[cursor], page.b[cursor]) || successor >= DECODED_PAGE_WORDS
					|| index >= this.end || !(this.flags[index] & SourceWord.Available)
					|| (this.leaders[index >>> 5] & (1 << (index & 31)))) break;
				cursor = successor;
			}
			const end = cursor + page.widths[cursor];
			let segment = first, instructions = 0;
			for (let word = first; word < end; word += page.widths[word]) {
				const next = word + page.widths[word], final = next === end;
				++instructions;
				if (!final && instructions < COMPILED_BLOCK_MAX_INSTRUCTIONS
					&& !compiledBlockHasContinuation(page.ops[word], page.b[word])) continue;
				plans.push({ page, firstWord: segment, endWord: next, pc: (this.basePc + (base + segment) * INSTRUCTION_BYTES) >>> 0,
					skippedInstructionWidth: final ? this.skipWidths[base + cursor] : 0, fallthrough: !final,
					record: page.ops[word] === OpCode.NEWT ? this.record(page, base, word, instructions, image) : undefined });
				segment = next;
				instructions = 0;
			}
		}
		return plans;
	}
}
