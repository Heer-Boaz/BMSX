import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { CompiledSourceGraph, SourceWord } from '../../machine/ts/machine/cpu/compiled_source_graph';
import { createDecodedInstructionPage } from '../../machine/ts/machine/cpu/execution_image';

test('long linear sources form bounded groups, respect semantic roots and reset for a new compilation window', () => {
	const page = createDecodedInstructionPage({ key: 0, cacheable: true, readBytes: null, readByteOffset: 0,
		writeWatches: null, writeWatchIndex: 0 });
	const image = { constTags: new Uint8Array(), constWords: new Uint32Array() };
	page.widths.fill(1);
	page.ops.fill(OpCode.K1);
	const graph = new CompiledSourceGraph(), start = 31, split = start + 64, end = split + 3;
	graph.begin(0, start, end);
	for (let word = start; word < end; ++word) {
		graph.enqueue(word * INSTRUCTION_BYTES, word === start);
		graph.flags[word] |= SourceWord.Available;
	}
	graph.skipWidths[end - 1] = 2;
	assert.deepEqual(graph.plan([page], image).map(p => [p.firstWord, p.endWord, p.skippedInstructionWidth, p.fallthrough]),
		[[start, split, 0, true], [split, end, 2, false]]);
	graph.enqueue(split * INSTRUCTION_BYTES, true);
	assert.deepEqual(graph.plan([page], image).map(p => [p.firstWord, p.endWord, p.skippedInstructionWidth, p.fallthrough]),
		[[start, split, 0, false], [split, end, 2, false]]);

	graph.begin(0, split - 1, end);
	for (let word = split - 1; word < end; ++word) {
		graph.enqueue(word * INSTRUCTION_BYTES, word === split - 1);
		graph.flags[word] |= SourceWord.Available;
	}
	assert.deepEqual(graph.plan([page], image).map(p => [p.firstWord, p.endWord, p.skippedInstructionWidth]),
		[[split - 1, end, 0]]);
});
