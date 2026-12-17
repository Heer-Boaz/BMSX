import test from 'node:test';
import assert from 'node:assert/strict';
import { outcome, sameOnNativeMachine } from '../helpers/machine_program';

// Contract 5, IMGDEC: the words a stream decodes to, the progress and status a program
// reads, and the interrupt when the decoder stops. A case is a system program that feeds
// the stream through DATA (or by DMA) and reads the output back, and returns what it
// read. Every case runs at O0 and O3 on the TypeScript and on the C++ machine, and must
// agree.

// Stream tokens: bits 31-30 give the kind. A literal of n is followed by its n words; a
// repeat of n by the word it repeats; a back reference copies `length` words from
// `distance` words back, and may read words it writes itself.
const literal = (n: number) => (n - 1) >>> 0;
const repeat = (n: number) => ((1 << 30) | (n - 1)) >>> 0;
const zeros = (n: number) => ((3 << 30) | (n - 1)) >>> 0;
const back = (length: number, distance: number) => ((2 << 30) | ((length - 3) << 12) | (distance - 1)) >>> 0;
const words = (values: readonly number[]) => values.map(value => `0x${(value >>> 0).toString(16)}`).join(', ');

// IMGDEC registers by word: INPUT_WORD_COUNT 0, OUTPUT_WORD_COUNT 1, CONTROL 4 (bit 0
// START), STATUS 5 (BUSY 1, DONE 2, INPUT_REQUEST 4, OUTPUT_REQUEST 8, FORMAT_FAULT 16),
// DATA 6, INPUT_WORDS_RECEIVED 7, DECODED_WORD_COUNT 8. IRQ_IMGDEC is bit 7.
const SETUP = `local img<const>: *word = 0x080103fc
local irq_flags<const>: *word = 0x08000000
local irq_ack<const>: *word = 0x08000004
bss out: word[1200]
-- Start a job, then feed its input and read its output while the decoder runs.
local function decode(stream, count, output_count)
	local input<const>: *word = stream
	*irq_ack = 0x80
	img[0] = count img[1] = output_count img[4] = 1
	local fed, read = 0, 0
	while (img[5] & 1) ~= 0 do
		local status = img[5]
		if (status & 8) ~= 0 then out[read] = img[6] read = read + 1
		elseif (status & 4) ~= 0 then img[6] = input[fed] fed = fed + 1 end
	end
	return read
end
`;

type Values = readonly number[];
type Case = readonly [name: string, source: string, values: Values];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () =>
		assert.deepEqual(outcome(name, source), { values: values.map(value => value | 0) }));
});

const streamData = (stream: readonly number[]) => `rodata stream: word[${stream.length}] = { ${words(stream)} }
`;

/** A job that decodes: STATUS DONE, both counts, every word read, the interrupt, then the output. */
const decoded = (name: string, stream: readonly number[], output: Values): Case => [name, `${SETUP}${streamData(stream)}local read = decode(stream, ${stream.length}, ${output.length})
return img[5], img[7], img[8], read, *irq_flags & 0x80, ${output.map((_, index) => `out[${index}]`).join(', ')}`,
	[2, stream.length, output.length, output.length, 0x80, ...output]];

check('decoding', [
	decoded('a literal run', [literal(3), 0x11111111, 0x22222222, 0xfedcba98], [0x11111111, 0x22222222, 0xfedcba98]),
	decoded('literal, repeat, zeros and a back reference in one stream',
		[literal(2), 1, 2, repeat(3), 7, zeros(2), back(4, 3)], [1, 2, 7, 7, 7, 0, 0, 7, 0, 0, 7]),
	decoded('a back reference of distance 1 repeats the last word', [literal(1), 9, back(5, 1)], [9, 9, 9, 9, 9, 9]),
	decoded('a back reference reads words it writes itself', [literal(2), 1, 2, back(6, 2)], [1, 2, 1, 2, 1, 2, 1, 2]),
	['an output longer than one block, with a reference across blocks', `${SETUP}${streamData([zeros(300), repeat(300), 5, back(600, 600)])}local read = decode(stream, 4, 1200)
local sum = 0 for index = 0, 1199 do sum = sum + out[index] end
return img[5], img[7], img[8], read, out[299], out[300], out[599], out[600], out[900], out[1199], sum`,
		[2, 4, 1200, 1200, 0, 5, 5, 0, 5, 5, 3000]],
	['an empty job is done at once', `${SETUP}*irq_ack = 0x80
img[0] = 0 img[1] = 0 img[4] = 1
return img[5], img[7], img[8], *irq_flags & 0x80`, [2, 0, 0, 0x80]],
	['START begins a new job: the counts start again', `${SETUP}rodata first: word[2] = { ${words([literal(1), 3])} }
rodata second: word[3] = { ${words([literal(2), 4, 5])} }
decode(first, 2, 1)
local done = img[5]
local read = decode(second, 3, 2)
return done, img[5], img[7], img[8], read, out[0], out[1]`, [2, 2, 3, 2, 2, 4, 5]],
]);

/** A stream the decoder refuses: STATUS is FORMAT_FAULT alone, nothing is read, the interrupt is raised. */
const refused = (name: string, stream: readonly number[], outputCount: number, inputCount = stream.length): Case => [name, `${SETUP}${streamData(stream)}local read = decode(stream, ${inputCount}, ${outputCount})
return img[5], read, *irq_flags & 0x80`, [0x10, 0, 0x80]];

check('format faults stop the decoder', [
	refused('a back reference before any output', [back(3, 1)], 3),
	refused('a back reference further back than the output so far', [literal(1), 4, back(3, 2)], 4),
	refused('a run longer than the output that is left', [zeros(5)], 4),
	refused('input that ends before the output is complete', [literal(3), 1], 3),
	refused('input left over when the output is complete', [zeros(2), zeros(1)], 2),
]);

check('DMA', [
	['one channel feeds the stream, the other takes the output', `${SETUP}${streamData([literal(2), 1, 2, repeat(500), 0x5a5a5a5a, back(98, 2)])}bss target: word[600]
local dma0<const>: *word = 0x0800000c
local dma1<const>: *word = 0x080103e4
img[0] = 6 img[1] = 600 img[4] = 1
dma0[0] = stream dma0[2] = 6 dma0[3] = 3 dma0[5] = 1
dma1[1] = target dma1[2] = 600 dma1[3] = 4 dma1[5] = 1
while (dma1[4] & 2) == 0 do end
while (img[5] & 1) ~= 0 do end
local sum = 0 for index = 0, 599 do sum = sum + (target[index] & 0xff) end
return img[5], img[7], img[8], dma0[4], target[0], target[1], target[2], target[599], sum`,
		[2, 6, 600, 2, 1, 2, 0x5a5a5a5a, 0x5a5a5a5a, 3 + 598 * 0x5a]],
]);

sameOnNativeMachine();
