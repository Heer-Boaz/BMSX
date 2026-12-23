import assert from 'node:assert/strict';
import test from 'node:test';
import { forEachWrappedMeasuredRange, writeWrappedMeasuredText, type TextRangeMeasure } from '../common/text';

const cells: TextRangeMeasure = (_text, start, end) => end - start;

function rows(line: string, width: number, preserveWhitespace: boolean): string[] {
	const result: string[] = [];
	forEachWrappedMeasuredRange(line, width, cells, (start, end) => result.push(line.slice(start, end)), preserveWhitespace);
	return result;
}

test('leading whitespace before a word wider than the row does not take a row of its own', () => {
	assert.deepEqual(rows('  abcdefgh', 5, false), ['  abc', 'defgh']);
	assert.deepEqual(rows('\tabcdefgh', 5, false), ['\tabcd', 'efgh']);
	assert.deepEqual(rows('  ab abcdefgh', 5, false), ['  ab', 'abcde', 'fgh']);
});

test('preserved leading whitespace shares its row with a word wider than the row', () => {
	assert.deepEqual(rows('  abcdefgh', 5, true), ['  abc', 'defgh']);
	assert.deepEqual(rows('\tabcdefgh', 5, true), ['\tabcd', 'efgh']);
	assert.deepEqual(rows('  ab abcdefgh', 5, true), ['  ab ', 'abcde', 'fgh']);
});

test('an indented line after a hard break does not start with an empty row', () => {
	const lines: string[] = [];
	assert.equal(writeWrappedMeasuredText(lines, 'ab\n  abcdefgh', 5, 5, 10, cells), false);
	assert.deepEqual(lines, ['ab', '  abc', 'defgh']);
});

test('a word that fits exactly stays on its row when its following space does not', () => {
	assert.deepEqual(rows('ab cde fg', 6, false), ['ab cde', 'fg']);
	assert.deepEqual(rows('ab cde fg', 6, true), ['ab cde', ' fg']);
	assert.deepEqual(rows('  abc de', 5, false), ['  abc', 'de']);
	assert.deepEqual(rows('  abc de', 5, true), ['  abc', ' de']);
});

test('preserved rows cover the whole source text without gaps', () => {
	for (const line of ['  abcdefgh', '       abcdefgh', 'abcde  fghijkl m', '\t a  bcdefghij  ', '    ', ' 😀😀😀😀 b']) {
		for (let width = 0; width <= line.length; width++) {
			let covered = 0;
			forEachWrappedMeasuredRange(line, width, cells, (start, end) => {
				assert.equal(start, covered, `${JSON.stringify(line)} at ${width}`);
				assert.ok(end > start);
				covered = end;
			}, true);
			assert.equal(covered, line.length, `${JSON.stringify(line)} at ${width}`);
		}
	}
});
