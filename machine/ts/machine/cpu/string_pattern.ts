// Lua byte patterns for string.find, string.match and the gmatch/gsub search.
// The matcher keeps the BIOS matcher's structure, depth bound and messages; that
// one was adapted from LuaJIT lib_string.c: (C) 2005-2026 Mike Pall,
// (C) 1994-2008 Lua.org, PUC-Rio. License: third_party/luajit/COPYRIGHT.
import { LUA_FAULT_REASON_INVALID_ARGUMENT } from '../../spec/blua32/cop0';
import type { MemoryByteView } from '../memory/memory';
import type { BuiltinArgsView, BuiltinResults } from './builtin_values';
import { LuaExecutionError, LuaThrownValueError } from './errors';
import { libraryInteger, libraryString } from './string_library';
import type { StringId, StringPool } from './string_pool';
import { isNil, valueBool, valueInteger, valueNil, valueString } from './value';
import type { ValueSlots } from './value_slots';

const UNFINISHED = -1;
const POSITION = -2;
const MAX_CAPTURES = 32;
const MAX_DEPTH = 200;
const ESCAPE = 37;
const BRACKET = 91;
const CARET = 94;

// ASCII class bits and escape masks from LuaJIT lj_char.c and match_class.
const BYTE_CLASSES = new Uint8Array([
	1, 1, 1, 1, 1, 1, 1, 1, 1, 3, 3, 3, 3, 3, 1, 1,
	1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
	2, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
	152, 152, 152, 152, 152, 152, 152, 152, 152, 152, 4, 4, 4, 4, 4, 4,
	4, 176, 176, 176, 176, 176, 176, 160, 160, 160, 160, 160, 160, 160, 160, 160,
	160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 4, 4, 4, 4, 132,
	4, 208, 208, 208, 208, 208, 208, 192, 192, 192, 192, 192, 192, 192, 192, 192,
	192, 192, 192, 192, 192, 192, 192, 192, 192, 192, 192, 4, 4, 4, 4, 1,
	...new Array<number>(128).fill(128),
]);
const LETTER_CLASSES = new Uint8Array([
	0, 96, 0, 1, 8, 0, 0, 108, 0, 0, 0, 0, 64, 0, 0, 0,
	4, 0, 0, 2, 0, 32, 0, 104, 16, 0, 0, 0, 0, 0, 0, 0,
]);
// ^$*+?.([%-
const MAGIC = new Uint8Array(256);
for (const code of [94, 36, 42, 43, 63, 46, 40, 91, 37, 45]) MAGIC[code] = 1;

function classMatch(c: number, token: number): boolean {
	if ((token & 0xc0) === 0x40) {
		const mask = LETTER_CLASSES[token & 31];
		if (mask !== 0) return ((BYTE_CLASSES[c] & mask) !== 0) === ((token & 32) !== 0);
		if (token === 122) return c === 0; // %z
		if (token === 90) return c !== 0; // %Z
	}
	return c === token;
}

// Like posrelatI: the gap just past the last byte can still match.
function startPosition(slots: ValueSlots, base: number, count: number, index: number, length: number, strings: StringPool): number {
	const arg = index < count ? slots.get(base + index) : valueNil();
	if (isNil(arg)) return 1;
	const i = libraryInteger(arg, strings);
	if (i > 0) return i;
	if (i === 0 || i < -length) return 1;
	return length + i + 1;
}

// One reusable matcher per CPU. Subject and pattern are views of immutable
// string records; capture starts are 0-based subject offsets.
export class PatternMatcher {
	private s: Uint8Array = new Uint8Array(0);
	private sBase = 0;
	private sLength = 0;
	private p: Uint8Array = new Uint8Array(0);
	private pBase = 0;
	private pLength = 0;
	private readonly starts = new Int32Array(MAX_CAPTURES);
	private readonly lengths = new Int32Array(MAX_CAPTURES);
	private level = 0;
	private end = 0;
	private readonly subjectView: MemoryByteView = { bytes: new Uint8Array(0), byteOffset: 0, byteLength: 0 };
	private readonly patternView: MemoryByteView = { bytes: new Uint8Array(0), byteOffset: 0, byteLength: 0 };

	public constructor(private readonly strings: StringPool) {}

	private fail(message: string): never {
		throw new LuaThrownValueError(valueString(this.strings.intern(message)));
	}

	private bind(subject: StringId, pattern: StringId): void {
		const s = this.subjectView, p = this.patternView;
		this.strings.bindView(subject, s);
		this.strings.bindView(pattern, p);
		this.s = s.bytes; this.sBase = s.byteOffset; this.sLength = s.byteLength;
		this.p = p.bytes; this.pBase = p.byteOffset; this.pLength = p.byteLength;
	}

	private itemEnd(i: number, token: number): number {
		const p = this.p, pb = this.pBase, pn = this.pLength;
		if (token === ESCAPE) {
			if (i === pn - 1) this.fail('malformed pattern (ends with %)');
			return i + 2;
		}
		if (token !== BRACKET) return i + 1;
		i += 1;
		if (i < pn && p[pb + i] === CARET) i += 1;
		do { // the first ']' in a set is a member
			if (i >= pn) this.fail('unfinished pattern set');
			if (p[pb + i] === ESCAPE) i += 1;
			i += 1;
		} while (i >= pn || p[pb + i] !== 93);
		return i + 1;
	}

	private inSet(c: number, i: number, close: number): boolean {
		const p = this.p, pb = this.pBase;
		i += 1;
		const positive = p[pb + i] !== CARET;
		if (!positive) i += 1;
		while (i < close) {
			const token = p[pb + i];
			if (token === ESCAPE) {
				if (classMatch(c, p[pb + i + 1])) return positive;
				i += 2;
			} else if (i + 2 < close && p[pb + i + 1] === 45) {
				if (c >= token && c <= p[pb + i + 2]) return positive;
				i += 3;
			} else {
				if (c === token) return positive;
				i += 1;
			}
		}
		return !positive;
	}

	private single(c: number, i: number, token: number, after: number): boolean {
		if (token === ESCAPE) return classMatch(c, this.p[this.pBase + i + 1]);
		if (token === BRACKET) return this.inSet(c, i, after - 1);
		return token === 46 || token === c;
	}

	// Returns the exclusive end of a match at `at`, or -1. Only real
	// backtracking frames count against the depth, not a literal run.
	private matchAt(at: number, i: number, level: number, depth: number): number {
		if (depth === MAX_DEPTH) this.fail('pattern too complex');
		const s = this.s, sb = this.sBase, sn = this.sLength, p = this.p, pb = this.pBase, pn = this.pLength;
		while (i < pn) {
			const token = p[pb + i];
			if (token === 40) { // '('
				if (level === MAX_CAPTURES) this.fail('too many captures');
				this.starts[level] = at;
				if (i + 1 < pn && p[pb + i + 1] === 41) {
					this.lengths[level] = POSITION;
					i += 2;
				} else {
					this.lengths[level] = UNFINISHED;
					i += 1;
				}
				level += 1;
				continue;
			}
			if (token === 41) { // ')'
				let k = level - 1;
				while (k >= 0 && this.lengths[k] !== UNFINISHED) k -= 1;
				if (k < 0) this.fail('invalid pattern capture');
				this.lengths[k] = at - this.starts[k];
				const last = this.matchAt(at, i + 1, level, depth + 1);
				if (last < 0) this.lengths[k] = UNFINISHED;
				return last;
			}
			if (token === 36 && i === pn - 1) {
				if (at !== sn) return -1;
				this.level = level;
				return at;
			}
			if (token === ESCAPE && i + 1 < pn) {
				const command = p[pb + i + 1];
				if (command === 98) { // %bxy
					if (i + 3 >= pn) this.fail('missing balanced pattern delimiters');
					const opening = p[pb + i + 2], closing = p[pb + i + 3];
					if (at >= sn || s[sb + at] !== opening) return -1;
					let balance = 1;
					do {
						at += 1;
						if (at >= sn) return -1;
						const c = s[sb + at];
						if (c === closing) balance -= 1;
						else if (c === opening) balance += 1;
					} while (balance !== 0);
					at += 1;
					i += 4;
					continue;
				}
				if (command === 102) { // %f[set]
					i += 2;
					if (i >= pn || p[pb + i] !== BRACKET) this.fail('missing frontier set');
					const after = this.itemEnd(i, BRACKET);
					const previous = at === 0 ? 0 : s[sb + at - 1];
					const current = at < sn ? s[sb + at] : 0;
					if (this.inSet(previous, i, after - 1) || !this.inSet(current, i, after - 1)) return -1;
					i = after;
					continue;
				}
				if (command >= 48 && command <= 57) { // %1 .. %9
					const k = command - 48;
					if (k === 0 || k > level || this.lengths[k - 1] === UNFINISHED) this.fail('invalid capture index');
					const n = this.lengths[k - 1];
					if (n === POSITION || at + n > sn) return -1;
					const start = this.starts[k - 1];
					for (let j = 0; j < n; ++j) if (s[sb + start + j] !== s[sb + at + j]) return -1;
					at += n;
					i += 2;
					continue;
				}
			}
			const after = this.itemEnd(i, token);
			const suffix = after < pn ? p[pb + after] : -1;
			const matched = at < sn && this.single(s[sb + at], i, token, after);
			if (suffix === 63) { // ?
				if (matched) {
					const last = this.matchAt(at + 1, after + 1, level, depth + 1);
					if (last >= 0) return last;
				}
				i = after + 1;
			} else if (suffix === 42 || suffix === 43) { // * or +
				if (!matched) {
					if (suffix === 43) return -1;
					i = after + 1;
				} else {
					const first = suffix === 43 ? at + 1 : at;
					at += 1;
					while (at < sn && this.single(s[sb + at], i, token, after)) at += 1;
					while (at > first) {
						const last = this.matchAt(at, after + 1, level, depth + 1);
						if (last >= 0) return last;
						at -= 1;
					}
					i = after + 1;
				}
			} else if (suffix === 45) { // shortest expansion
				while (at < sn) {
					const last = this.matchAt(at, after + 1, level, depth + 1);
					if (last >= 0) return last;
					if (!this.single(s[sb + at], i, token, after)) return -1;
					at += 1;
				}
				i = after + 1;
			} else {
				if (!matched) return -1;
				at += 1;
				i = after;
			}
		}
		this.level = level;
		return at;
	}

	// The first match at or after `first` (0-based) whose end differs from
	// `previousEnd`; -1 if none. An anchored pattern is tried once.
	private search(first: number, patternStart: number, anchored: boolean, previousEnd: number): number {
		for (let at = first; at <= this.sLength; ++at) {
			const last = this.matchAt(at, patternStart, 0, 0);
			if (last >= 0 && last !== previousEnd) {
				this.end = last;
				return at;
			}
			if (anchored) break;
		}
		return -1;
	}

	private pushCapture(subject: StringId, k: number, out: BuiltinResults): boolean {
		const n = this.lengths[k], start = this.starts[k];
		if (n === UNFINISHED) return false;
		out.push(n === POSITION ? valueInteger(start + 1) : valueString(this.strings.internSlice(subject, start, n)));
		return true;
	}

	// Lua results of one match: the captures, or the whole match without any.
	private pushResults(subject: StringId, first: number, out: BuiltinResults): void {
		if (this.level === 0) {
			out.push(valueString(this.strings.internSlice(subject, first, this.end - first)));
			return;
		}
		for (let k = 0; k < this.level; ++k) if (!this.pushCapture(subject, k, out)) this.fail('unfinished capture');
	}

	private hasPattern(): boolean {
		const p = this.p, pb = this.pBase;
		for (let i = 0; i < this.pLength; ++i) if (MAGIC[p[pb + i]]) return true;
		return false;
	}

	private plainFind(first: number): number {
		const s = this.s, sb = this.sBase, p = this.p, pb = this.pBase, n = this.pLength;
		if (n === 0) return first;
		const head = p[pb];
		for (let at = first; at <= this.sLength - n; ++at) {
			if (s[sb + at] !== head) continue;
			let i = 1;
			while (i < n && s[sb + at + i] === p[pb + i]) i += 1;
			if (i === n) return at;
		}
		return -1;
	}

	/** string.find (find) and string.match. */
	public findOrMatch(args: BuiltinArgsView, out: BuiltinResults, find: boolean): void {
		const { registers, base, length } = args, strings = this.strings;
		const subject = libraryString(length > 0 ? registers.get(base) : valueNil(), strings);
		const pattern = libraryString(length > 1 ? registers.get(base + 1) : valueNil(), strings);
		const subjectLength = strings.byteLength(subject);
		const start = startPosition(registers, base, length, 2, subjectLength, strings);
		if (start > subjectLength + 1) { out.push(valueNil()); return; }
		this.bind(subject, pattern);
		if (find && ((length > 3 && registers.isTruthy(base + 3)) || !this.hasPattern())) {
			const at = this.plainFind(start - 1);
			if (at < 0) { out.push(valueNil()); return; }
			out.push(valueInteger(at + 1));
			out.push(valueInteger(at + this.pLength));
			return;
		}
		const anchored = this.pLength > 0 && this.p[this.pBase] === CARET;
		const first = this.search(start - 1, anchored ? 1 : 0, anchored, -1);
		if (first < 0) { out.push(valueNil()); return; }
		if (!find) { this.pushResults(subject, first, out); return; }
		out.push(valueInteger(first + 1));
		out.push(valueInteger(this.end));
		for (let k = 0; k < this.level; ++k) if (!this.pushCapture(subject, k, out)) this.fail('unfinished capture');
	}

	/**
	 * gmatch/gsub step: (subject, pattern, init, anchored, previousEnd). Returns
	 * nil, or the 1-based start, the exclusive end, whether every capture closed,
	 * and the Lua results of the match with false for an unfinished capture.
	 */
	public searchStep(args: BuiltinArgsView, out: BuiltinResults): void {
		const { registers, base, length } = args, strings = this.strings;
		const subject = libraryString(length > 0 ? registers.get(base) : valueNil(), strings);
		const pattern = libraryString(length > 1 ? registers.get(base + 1) : valueNil(), strings);
		const init = libraryInteger(length > 2 ? registers.get(base + 2) : valueNil(), strings);
		const anchored = length > 3 && registers.isTruthy(base + 3);
		const previous = length > 4 ? registers.get(base + 4) : valueNil();
		const previousEnd = isNil(previous) ? -1 : libraryInteger(previous, strings) - 1;
		if (init < 1) throw new LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
		this.bind(subject, pattern);
		const first = this.search(init - 1, anchored ? 1 : 0, anchored, previousEnd);
		if (first < 0) { out.push(valueNil()); return; }
		out.push(valueInteger(first + 1));
		out.push(valueInteger(this.end + 1));
		if (this.level === 0) {
			out.push(valueBool(true));
			out.push(valueString(strings.internSlice(subject, first, this.end - first)));
			return;
		}
		let complete = true;
		for (let k = 0; k < this.level; ++k) if (this.lengths[k] === UNFINISHED) complete = false;
		out.push(valueBool(complete));
		for (let k = 0; k < this.level; ++k) if (!this.pushCapture(subject, k, out)) out.push(valueBool(false));
	}
}
