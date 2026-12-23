import * as constants from './constants';
import { nextCodePointOffset, splitsSurrogatePair } from 'bmsx-common/utf16';

type LuaCommentTextBuffer = {
	readonly version: number;
	getLineCount(): number;
	getLineContent(row: number): string;
};

export function expandTabs(source: string): string {
	if (source.indexOf('\t') === -1) return source;
	let result = '';
	for (let i = 0; i < source.length; i++) {
		const ch = source.charAt(i);
		if (ch === '\t') {
			for (let j = 0; j < constants.TAB_SPACES; j++) result += ' ';
		} else {
			result += ch;
		}
	}
	return result;
}

function isStringQuote(ch: string): boolean {
	switch (ch) {
		case '"':
		case '\'':
		case '`':
			return true;
		default:
			return false;
	}
}

export function uppercaseOutsideStrings(text: string): string {
	let inString = false;
	let quote = '';
	let escapeNext = false;
	let result = '';
	let mutated = false;
	for (let i = 0; i < text.length; i += 1) {
		const ch = text.charAt(i);
		if (inString) {
			if (mutated) {
				result += ch;
			}
			if (escapeNext) {
				escapeNext = false;
				continue;
			}
			if (ch === '\\') {
				escapeNext = true;
				continue;
			}
			if (ch === quote) {
				inString = false;
				quote = '';
			}
			continue;
		}
		if (isStringQuote(ch)) {
			inString = true;
			quote = ch;
			if (mutated) {
				result += ch;
			}
			continue;
		}
		const transformed = ch.toUpperCase();
		if (transformed === ch) {
			if (mutated) {
				result += ch;
			}
			continue;
		}
		if (!mutated) {
			result = text.slice(0, i);
			mutated = true;
		}
		result += transformed;
	}
	return mutated ? result : text;
}

export type TextRangeMeasure = (text: string, start: number, end: number) => number;
export const ELLIPSIS = '…';

/** A one-line cell preview; the owning property retains its complete value. */
export function firstLineTextPreview(text: string): string {
	const end = text.indexOf('\n');
	return end === -1 ? text : text.slice(0, end) + ELLIPSIS;
}

/** Smallest contiguous replacement between two UTF-16 source snapshots. */
export function changedTextRange(previous: string, next: string): { start: number; previousEnd: number; nextEnd: number } | undefined {
	if (previous === next) return undefined;
	let start = 0, previousEnd = previous.length, nextEnd = next.length;
	while (start < previousEnd && start < nextEnd && previous.charCodeAt(start) === next.charCodeAt(start)) start++;
	while (previousEnd > start && nextEnd > start && previous.charCodeAt(previousEnd - 1) === next.charCodeAt(nextEnd - 1)) { previousEnd--; nextEnd--; }
	return { start, previousEnd, nextEnd };
}

/** Source previews must not trim indentation or omit whitespace at a wrap boundary. */
export function writeWrappedSourceLine(lines: string[], text: string, maxWidth: number, measure: TextRangeMeasure): void {
	let start = 0, width = 0;
	for (let index = 0; index < text.length;) {
		const end = nextCodePointOffset(text, index);
		const advance = measure(text, index, end);
		if (index > start && width + advance > maxWidth) {
			lines.push(text.slice(start, index));
			start = index;
			width = 0;
		}
		width += advance;
		index = end;
	}
	lines.push(text.slice(start));
}

function isHorizontalWhitespaceCode(code: number): boolean {
	return code === 32 || code === 9;
}

function skipLeadingHorizontalWhitespace(text: string, index: number, end: number): number {
	let cursor = index;
	while (cursor < end && isHorizontalWhitespaceCode(text.charCodeAt(cursor))) {
		cursor += 1;
	}
	return cursor;
}

function trimTrailingHorizontalWhitespace(text: string, start: number, end: number): number {
	let cursor = end;
	while (cursor > start && isHorizontalWhitespaceCode(text.charCodeAt(cursor - 1))) {
		cursor -= 1;
	}
	return cursor;
}

function findMeasuredWrapEnd(text: string, start: number, end: number, maxWidth: number, measureRange: TextRangeMeasure): number {
	if (maxWidth <= 0) {
		return nextCodePointOffset(text, start);
	}
	let cursor = start;
	let width = 0;
	let breakIndex = start;
	let hasWord = false;
	while (cursor < end) {
		const next = nextCodePointOffset(text, cursor);
		const advance = measureRange(text, cursor, next);
		if (width + advance > maxWidth) {
			if (cursor === start) {
				return next;
			}
			// A word that fits exactly belongs on this row even when its following
			// space does not. The range consumer decides whether to keep that space.
			if (isHorizontalWhitespaceCode(text.charCodeAt(cursor))) return cursor;
			return breakIndex > start ? breakIndex : cursor;
		}
		width += advance;
		cursor = next;
		// A row breaks only after a word: leading whitespace is not a break.
		if (!isHorizontalWhitespaceCode(text.charCodeAt(cursor - 1))) {
			hasWord = true;
		} else if (hasWord) {
			breakIndex = cursor;
		}
	}
	return end;
}

export function findMeasuredPrefixEnd(text: string, maxWidth: number, measureRange: TextRangeMeasure): number {
	let low = 0;
	let high = text.length;
	let best = 0;
	while (low <= high) {
		const mid = (low + high) >>> 1;
		const boundary = splitsSurrogatePair(text, mid) ? mid - 1 : mid;
		if (measureRange(text, 0, boundary) <= maxWidth) {
			best = boundary;
			low = mid + 1;
		} else {
			high = mid - 1;
		}
	}
	return best;
}

/** Retained text owners can supply the natural width instead of measuring the same text twice. */
export function truncateMeasuredText(text: string, maxWidth: number, measureRange: TextRangeMeasure, marker = ELLIPSIS, placement: 'end' | 'middle' = 'end', textWidth?: number): string {
	if (maxWidth <= 0) {
		return '';
	}
	if ((textWidth === undefined ? measureRange(text, 0, text.length) : textWidth) <= maxWidth) {
		return text;
	}
	const markerWidth = measureRange(marker, 0, marker.length);
	if (markerWidth > maxWidth) {
		return '';
	}
	const bodyWidth = maxWidth - markerWidth;
	if (placement === 'end') return text.slice(0, findMeasuredPrefixEnd(text, bodyWidth, measureRange)) + marker;
	// Identifiers need their distinguishing suffix as well as their namespace.
	const prefix = findMeasuredPrefixEnd(text, bodyWidth / 2, measureRange);
	const suffixWidth = bodyWidth - measureRange(text, 0, prefix);
	let low = prefix, high = text.length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		const boundary = splitsSurrogatePair(text, mid) ? mid + 1 : mid;
		if (measureRange(text, boundary, text.length) <= suffixWidth) high = mid;
		else low = mid + 1;
	}
	if (splitsSurrogatePair(text, low)) low++;
	return text.slice(0, prefix) + marker + text.slice(low);
}

export function appendMeasuredTruncationMarker(text: string, maxWidth: number, measureRange: TextRangeMeasure, marker = ELLIPSIS): string {
	const markerWidth = measureRange(marker, 0, marker.length);
	if (markerWidth > maxWidth) {
		return '';
	}
	const bodyWidth = maxWidth - markerWidth;
	if (measureRange(text, 0, text.length) <= bodyWidth) {
		return text + marker;
	}
	return text.slice(0, findMeasuredPrefixEnd(text, bodyWidth, measureRange)) + marker;
}

/** Writes the retained lines and reports whether the line budget truncated the input. */
export function writeWrappedMeasuredText(
	lines: string[],
	text: string,
	firstLineWidth: number,
	subsequentWidth: number,
	maxLines: number,
	measureRange: TextRangeMeasure,
	truncationMarker = ELLIPSIS,
): boolean {
	lines.length = 0;
	let lineStart = skipLeadingHorizontalWhitespace(text, 0, text.length);
	let lineWidth = firstLineWidth;
	let remaining = lineStart < text.length;
	let hardBreak = -1, hardEnd = -1;
	for (let lineIndex = 0; lineIndex < maxLines && remaining; lineIndex += 1) {
		if (lineStart > hardEnd) {
			hardBreak = text.indexOf('\n', lineStart);
			hardEnd = hardBreak < 0 ? text.length : hardBreak;
		}
		const lineEnd = lineStart === hardEnd ? hardEnd : findMeasuredWrapEnd(text, lineStart, hardEnd, lineWidth, measureRange);
		const trimmedEnd = trimTrailingHorizontalWhitespace(text, lineStart, lineEnd);
		lines.push(text.slice(lineStart, trimmedEnd));
		lineStart = skipLeadingHorizontalWhitespace(text, lineEnd, hardEnd);
		if (lineStart === hardEnd) {
			remaining = hardBreak >= 0;
			if (remaining) lineStart = hardBreak + 1;
		}
		lineWidth = subsequentWidth;
	}
	if (lines.length === 0) {
		lines.push('');
		return remaining;
	}
	if (remaining) {
		const lastIndex = lines.length - 1;
		const lastLineWidth = lines.length === 1 ? firstLineWidth : subsequentWidth;
		lines[lastIndex] = appendMeasuredTruncationMarker(lines[lastIndex], lastLineWidth, measureRange, truncationMarker);
	}
	return remaining;
}

/** Word-wrap ranges let styled text retain its source spans without searching substrings. */
export function forEachWrappedMeasuredRange(
	line: string, maxWidth: number, measureRange: TextRangeMeasure,
	emit: (start: number, end: number) => void,
	preserveWhitespace = false,
): void {
	if (line.length === 0) { emit(0, 0); return; }
	let start = 0;
	while (start < line.length) {
		const end = findMeasuredWrapEnd(line, start, line.length, maxWidth, measureRange);
		emit(start, preserveWhitespace ? end : trimTrailingHorizontalWhitespace(line, start, end));
		start = preserveWhitespace ? end : skipLeadingHorizontalWhitespace(line, end, line.length);
	}
}

export function writeWrappedMeasuredLine(
	segments: string[], line: string, maxWidth: number, measureRange: TextRangeMeasure,
): void {
	forEachWrappedMeasuredRange(line, maxWidth, measureRange, (start, end) => segments.push(line.slice(start, end)));
}

function measureWithWholeTextCallback(text: string, start: number, end: number, measure: (text: string) => number): number {
	return start === 0 && end === text.length ? measure(text) : measure(text.slice(start, end));
}

export function wrapTextDynamic(
	text: string,
	firstLineWidth: number,
	subsequentWidth: number,
	measure: (text: string) => number,
	maxLines: number
): string[] {
	const lines: string[] = [];
	writeWrappedMeasuredText(
		lines,
		text,
		firstLineWidth,
		subsequentWidth,
		maxLines,
		(value, start, end) => measureWithWholeTextCallback(value, start, end, measure),
	);
	return lines;
}

export const enum LuaTextContext { Code, String, Comment }

export function getLuaTextContext(
	buffer: LuaCommentTextBuffer,
	targetRow: number,
	targetColumn: number
): LuaTextContext {
	const lineCount = buffer.getLineCount();
	if (targetRow < 0 || targetRow >= lineCount) {
		return LuaTextContext.Code;
	}
	const cache = getLuaCommentContextCache(buffer);
	ensureLuaCommentStateUpTo(buffer, cache, targetRow);
	const line = buffer.getLineContent(targetRow);
	const state = scanLuaLineMode(line, cache.modeState[targetRow], cache.levelState[targetRow], targetColumn, true);
	const mode = stateMode(state);
	return mode === MODE_LONG_COMMENT ? LuaTextContext.Comment
		: mode === MODE_NORMAL ? LuaTextContext.Code : LuaTextContext.String;
}

class LuaCommentContextCache {
	public version = -1;
	public lineCount = 0;
	public validThroughRow = 0;
	public modeState = new Uint8Array(1);
	public levelState = new Uint32Array(1);

	public reset(lineCount: number, version: number): void {
		this.version = version;
		this.lineCount = lineCount;
		this.validThroughRow = 0;
		this.modeState = new Uint8Array(lineCount + 1);
		this.levelState = new Uint32Array(lineCount + 1);
	}
}

const luaCommentContextCache = new WeakMap<LuaCommentTextBuffer, LuaCommentContextCache>();

export function invalidateLuaCommentContextFromRow(buffer: LuaCommentTextBuffer, row: number): void {
	let cache = luaCommentContextCache.get(buffer);
	if (!cache) {
		cache = new LuaCommentContextCache();
		cache.reset(buffer.getLineCount(), buffer.version);
		luaCommentContextCache.set(buffer, cache);
	}
	const lineCount = buffer.getLineCount();
	const clampedRow = Math.min(row, lineCount);
	if (cache.lineCount !== lineCount) {
		const validThroughRow = Math.min(cache.validThroughRow, clampedRow);
		const nextModeState = new Uint8Array(lineCount + 1);
		const nextLevelState = new Uint32Array(lineCount + 1);
		nextModeState.set(cache.modeState.subarray(0, validThroughRow + 1));
		nextLevelState.set(cache.levelState.subarray(0, validThroughRow + 1));
		cache.version = buffer.version;
		cache.lineCount = lineCount;
		cache.validThroughRow = validThroughRow;
		cache.modeState = nextModeState;
		cache.levelState = nextLevelState;
		return;
	}
	cache.version = buffer.version;
	cache.validThroughRow = Math.min(cache.validThroughRow, clampedRow);
}

function getLuaCommentContextCache(buffer: LuaCommentTextBuffer): LuaCommentContextCache {
	let cache = luaCommentContextCache.get(buffer);
	if (!cache) {
		cache = new LuaCommentContextCache();
		cache.reset(buffer.getLineCount(), buffer.version);
		luaCommentContextCache.set(buffer, cache);
	}
	return cache;
}

function ensureLuaCommentStateUpTo(buffer: LuaCommentTextBuffer, cache: LuaCommentContextCache, targetRow: number): void {
	const lineCount = buffer.getLineCount();
	if (cache.lineCount !== lineCount) {
		cache.reset(lineCount, buffer.version);
	}
	if (cache.version !== buffer.version) {
		cache.version = buffer.version;
		cache.validThroughRow = 0;
	}
	while (cache.validThroughRow < targetRow) {
		const row = cache.validThroughRow;
		let mode = cache.modeState[row];
		let level = cache.levelState[row];
		const line = buffer.getLineContent(row);
		const state = scanLuaLineMode(line, mode, level, line.length, false);
		mode = stateMode(state);
		level = stateLevel(state);
		cache.modeState[row + 1] = mode;
		cache.levelState[row + 1] = level;
		cache.validThroughRow = row + 1;
	}
}

const MODE_NORMAL = 0;
const MODE_STRING_SINGLE = 1;
const MODE_STRING_DOUBLE = 2;
const MODE_LONG_STRING = 3;
const MODE_LONG_COMMENT = 4;

function packLuaLineState(mode: number, level: number): number {
	return mode | (level << 3);
}

function stateMode(state: number): number {
	return state & 7;
}

function stateLevel(state: number): number {
	return state >>> 3;
}

function luaStringCloseCode(mode: number): number {
	return mode === MODE_STRING_SINGLE ? 39 : 34;
}

function scanLuaLineMode(line: string, startMode: number, startLevel: number, endColumn: number, keepLineComment: boolean): number {
	let mode = startMode;
	let level = startLevel;
	let index = 0;
	const end = endColumn < line.length ? endColumn : line.length;
	while (index < end) {
		if (mode === MODE_LONG_COMMENT || mode === MODE_LONG_STRING) {
			const ch = line.charCodeAt(index);
			if (ch === 93) {
				const closeLen = longBracketCloseLengthAt(line, index, level);
				if (closeLen > 0) {
					mode = MODE_NORMAL;
					level = 0;
					index += closeLen;
					continue;
				}
			}
			index += 1;
			continue;
		}
		if (mode === MODE_STRING_SINGLE || mode === MODE_STRING_DOUBLE) {
			const ch = line.charCodeAt(index);
			if (ch === 92) {
				const nextIndex = index + 1;
				index += nextIndex < line.length && line.charCodeAt(nextIndex) === 122
					? 2 + skipLuaStringWhitespace(line, index + 2)
					: 2;
				continue;
			}
			if (ch === luaStringCloseCode(mode)) {
				mode = MODE_NORMAL;
				index += 1;
				continue;
			}
			index += 1;
			continue;
		}

		const ch = line.charCodeAt(index);
		const nextIndex = index + 1;
		const next = nextIndex < line.length ? line.charCodeAt(nextIndex) : 0;
		if (ch === 45 && next === 45) {
			const openIndex = index + 2;
			const openLevel = openIndex < line.length ? longBracketLevelAt(line, openIndex) : -1;
			if (openLevel >= 0) {
				mode = MODE_LONG_COMMENT;
				level = openLevel;
				index = openIndex + openLevel + 2;
				continue;
			}
			return packLuaLineState(keepLineComment ? MODE_LONG_COMMENT : mode, level);
		}
		if (ch === 91) {
			const openLevel = longBracketLevelAt(line, index);
			if (openLevel >= 0) {
				mode = MODE_LONG_STRING;
				level = openLevel;
				index += openLevel + 2;
				continue;
			}
		}
		if (ch === 39) {
			mode = MODE_STRING_SINGLE;
			index += 1;
			continue;
		}
		if (ch === 34) {
			mode = MODE_STRING_DOUBLE;
			index += 1;
			continue;
		}
		index += 1;
	}
	return packLuaLineState(mode, level);
}

function longBracketLevelAt(line: string, index: number): number {
	if (line.charCodeAt(index) !== 91) {
		return -1;
	}
	let level = 0;
	let cursor = index + 1;
	while (cursor < line.length && line.charCodeAt(cursor) === 61) {
		level += 1;
		cursor += 1;
	}
	return cursor < line.length && line.charCodeAt(cursor) === 91 ? level : -1;
}

function longBracketCloseLengthAt(line: string, index: number, level: number): number {
	if (line.charCodeAt(index) !== 93) {
		return 0;
	}
	let cursor = index + 1;
	for (let i = 0; i < level; i += 1) {
		if (cursor >= line.length || line.charCodeAt(cursor) !== 61) {
			return 0;
		}
		cursor += 1;
	}
	return cursor < line.length && line.charCodeAt(cursor) === 93 ? level + 2 : 0;
}

function skipLuaStringWhitespace(line: string, index: number): number {
	let skipped = 0;
	let cursor = index;
	while (cursor < line.length) {
		const code = line.charCodeAt(cursor);
		if (!isLuaWhitespaceCode(code)) {
			break;
		}
		cursor += 1;
		skipped += 1;
	}
	return skipped;
}

function isLuaWhitespaceCode(code: number): boolean {
	switch (code) {
		case 9:
		case 10:
		case 11:
		case 12:
		case 13:
		case 32:
			return true;
		default:
			return false;
	}
}
export function truncateWithMeasure(text: string, maxWidth: number, measure: (t: string) => number): string {
	return truncateMeasuredText(text, maxWidth, (value, start, end) => measureWithWholeTextCallback(value, start, end, measure));
}
