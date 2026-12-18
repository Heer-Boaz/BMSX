import { textToByteString } from '../../../../machine/ts/common/byte_string';
import { parseNumberConstant } from '../number';
import { OwnedSourceText } from '../../text/owned_source_text';
import { LuaSourceLocations } from './source_locations';
import { createLuaSourceUnit, type LuaSourceUnitPlacement } from './source_layout';
import { LuaTokenSequence, LUA_LEXICAL_BLOCK_CAPACITY, type LuaTokenBlock } from './token_sequence';
import { LuaSyntaxError } from '../errors';
import type { LuaToken, LuaTokenLiteral } from './token';
import { LuaTokenType, resolveKeyword } from './token';

/** Raw scanner failure; source-generation presentation happens at publication. */
class LuaLexicalError extends Error {}

export class LuaLexer {
	private readonly source: string;
	private readonly path: string;
	private readonly text: OwnedSourceText;
	private finished = false;
	private items: LuaToken[] = [];
	private unit: LuaSourceUnitPlacement;
	private readEnd = 0;
	private currentIndex: number;
	private line: number;
	private tokenStartIndex: number;
	private tokenStartLine: number;

	/** A nonzero offset starts at a known base-state lexical item boundary. */
	constructor(source: string, path: string, offset = 0) {
		this.source = source;
		this.path = path;
		this.text = new OwnedSourceText(source);
		this.currentIndex = offset;
		this.line = 1;
		this.tokenStartIndex = offset;
		this.tokenStartLine = 1;
	}

	public get offset(): number { return this.currentIndex; }
	public get done(): boolean { return this.finished; }

	public scanTokens(): LuaTokenSequence {
		const result = this.scanTokensWithRecovery();
		if (result.syntaxError !== null) throw result.syntaxError;
		return result.tokens;
	}

	/** Remaining lexical sequence, including its raw terminal failure if any. */
	public scanSequence(): LuaTokenSequence {
		const blocks: LuaTokenBlock[] = [];
		while (!this.finished) blocks.push(this.scanBlock());
		return LuaTokenSequence.fromBlocks(blocks);
	}

	public scanTokensWithRecovery(): { tokens: LuaTokenSequence; syntaxError: LuaSyntaxError | null } {
		const tokens = this.scanSequence();
		const eof = tokens.get(tokens.length - 1);
		let syntaxError: LuaSyntaxError | null = null;
		if (eof.error !== undefined) {
			const position = LuaSourceLocations.fromSource(this.path, this.source, [], new Map()).positionAt(this.tokenStartIndex);
			syntaxError = new LuaSyntaxError(eof.error, this.path, position.line, position.column);
		}
		return { tokens, syntaxError };
	}

	/** Stop only between complete lexical items, including a partial resync block. */
	public scanBlock(untilOffset = this.source.length + 1): LuaTokenBlock {
		this.items = [];
		this.unit = { unit: createLuaSourceUnit(), offset: this.currentIndex };
		try {
			do {
				if (this.isAtEnd()) { this.emitEof(null); break; }
				this.beginToken();
				this.scanToken();
			} while (this.items.length < LUA_LEXICAL_BLOCK_CAPACITY && this.currentIndex < untilOffset);
		} catch (error) {
			if (!(error instanceof LuaLexicalError)) throw error;
			this.emitEof(error);
		}
		return { unit: this.unit.unit, items: this.items };
	}

	private emitEof(error: LuaLexicalError | null): void {
		const start = error === null ? this.currentIndex : this.tokenStartIndex;
		let breaks = 0;
		if (error !== null) {
			breaks = this.line - this.tokenStartLine;
			for (let index = this.currentIndex; index < this.source.length; index++) {
				if (this.source.charCodeAt(index) === 10) breaks++;
			}
		}
		this.finished = true;
		const relative = start - this.unit.offset;
		this.items.push({
			type: LuaTokenType.Eof, lexeme: '', literal: null,
			unit: this.unit.unit, start: relative, end: relative,
			width: this.source.length - start,
			readWidth: Math.max(this.readEnd, this.source.length + 1) - start,
			breaks,
			error: error === null ? undefined : error.message,
		});
	}

	private beginToken(): void {
		this.tokenStartIndex = this.currentIndex;
		this.readEnd = this.currentIndex;
		this.tokenStartLine = this.line;
	}

	private scanToken(): void {
		const char = this.advance();
		switch (char) {
			case '(':
				this.pushToken(LuaTokenType.LeftParen, null);
				return;
			case ')':
				this.pushToken(LuaTokenType.RightParen, null);
				return;
			case '{':
				this.pushToken(LuaTokenType.LeftBrace, null);
				return;
			case '}':
				this.pushToken(LuaTokenType.RightBrace, null);
				return;
			case '[': {
				const level = this.determineLongBracketLevelAt(this.currentIndex - 1);
				if (level >= 0) {
					this.consumeLongBracketDelimiterTail(level, '[');
					const value = this.readLongString(level);
					this.pushToken(LuaTokenType.String, value);
					return;
				}
				this.pushToken(LuaTokenType.LeftBracket, null);
				return;
			}
			case ']':
				this.pushToken(LuaTokenType.RightBracket, null);
				return;
			case ',':
				this.pushToken(LuaTokenType.Comma, null);
				return;
			case ';':
				this.pushToken(LuaTokenType.Semicolon, null);
				return;
			case '+':
				this.pushToken(this.match('=') ? LuaTokenType.PlusEqual : LuaTokenType.Plus, null);
				return;
			case '-':
				if (this.match('-')) {
					this.scanComment();
					return;
				}
				if (this.match('>')) {
					this.pushToken(LuaTokenType.Arrow, null);
					return;
				}
				this.pushToken(this.match('=') ? LuaTokenType.MinusEqual : LuaTokenType.Minus, null);
				return;
			case '*':
				this.pushToken(this.match('=') ? LuaTokenType.StarEqual : LuaTokenType.Star, null);
				return;
			case '/':
				if (this.match('/')) {
					this.pushToken(LuaTokenType.FloorDivide, null);
					return;
				}
				this.pushToken(this.match('=') ? LuaTokenType.SlashEqual : LuaTokenType.Slash, null);
				return;
			case '%':
				this.pushToken(this.match('=') ? LuaTokenType.PercentEqual : LuaTokenType.Percent, null);
				return;
			case '^':
				this.pushToken(this.match('=') ? LuaTokenType.CaretEqual : LuaTokenType.Caret, null);
				return;
			case '#':
				this.pushToken(LuaTokenType.Hash, null);
				return;
			case '=':
				this.pushToken(this.match('=') ? LuaTokenType.EqualEqual : LuaTokenType.Equal, null);
				return;
			case '<':
				if (this.match('<')) {
					this.pushToken(this.match('<') ? LuaTokenType.ArithmeticShiftLeft : LuaTokenType.ShiftLeft, null);
					return;
				}
				this.pushToken(this.match('=') ? LuaTokenType.LessEqual : LuaTokenType.Less, null);
				return;
			case '>':
				if (this.match('>')) {
					this.pushToken(this.match('>') ? LuaTokenType.ArithmeticShiftRight : LuaTokenType.ShiftRight, null);
					return;
				}
				this.pushToken(this.match('=') ? LuaTokenType.GreaterEqual : LuaTokenType.Greater, null);
				return;
			case '~':
				this.pushToken(this.match('=') ? LuaTokenType.TildeEqual : LuaTokenType.Tilde, null);
				return;
			case '&':
				this.pushToken(LuaTokenType.Ampersand, null);
				return;
			case '|':
				this.pushToken(LuaTokenType.Pipe, null);
				return;
			case ':':
				this.pushToken(this.match(':') ? LuaTokenType.DoubleColon : LuaTokenType.Colon, null);
				return;
			case '.':
				if (LuaLexer.isDigit(this.currentChar())) {
					this.scanNumber(true);
					return;
				}
				if (this.match('.')) {
					this.pushToken(this.match('.') ? LuaTokenType.Vararg : LuaTokenType.DotDot, null);
					return;
				}
				this.pushToken(LuaTokenType.Dot, null);
				return;
			case '"':
			case '\'':
				this.scanString(char);
				return;
			case ' ':
			case '\r':
			case '\t':
			case '\v':
				while (this.currentChar() === char) this.advance();
				this.pushToken(LuaTokenType.WhitespaceTrivia, null);
				return;
			case '\n':
				this.pushToken(LuaTokenType.NewLineTrivia, null);
				return;
			default:
				if (LuaLexer.isDigit(char)) {
					this.scanNumber(false);
					return;
				}
				if (LuaLexer.isIdentifierStart(char)) {
					this.scanIdentifier();
					return;
				}
				throw new LuaLexicalError(`[LuaLexer] Unexpected character '${char}'.`);
		}
	}

	private scanComment(): void {
		if (this.currentChar() === '[') {
			const level = this.determineLongBracketLevelAt(this.currentIndex);
			if (level >= 0) {
				this.advance();
				this.consumeLongBracketDelimiterTail(level, '[');
				this.skipLongBracketContent(level);
				this.pushToken(LuaTokenType.MultiLineCommentTrivia, null);
				return;
			}
		}
		this.skipLineComment();
		this.pushToken(LuaTokenType.SingleLineCommentTrivia, null);
	}

	private skipLineComment(): void {
		while (!this.isAtEnd() && this.currentChar() !== '\n') {
			this.advance();
		}
	}

	private scanIdentifier(): void {
		while (LuaLexer.isIdentifierPart(this.currentChar())) {
			this.advance();
		}
		const lexeme = this.currentLexeme();
		if (LuaLexer.hasUppercaseAscii(lexeme)) {
			throw new LuaLexicalError(`[LuaLexer] Upper-case identifiers are not allowed in cart Lua: '${lexeme}'.`);
		}
		const keywordType = resolveKeyword(lexeme);
		if (keywordType === LuaTokenType.True) {
			this.pushToken(keywordType, true, lexeme);
			return;
		}
		if (keywordType === LuaTokenType.False) {
			this.pushToken(keywordType, false, lexeme);
			return;
		}
		if (keywordType === LuaTokenType.Nil) {
			this.pushToken(keywordType, null, lexeme);
			return;
		}
		this.pushToken(keywordType ?? LuaTokenType.Identifier, null, lexeme);
	}

	private scanNumber(startedWithDot: boolean): void {
		if (!startedWithDot && this.source.charAt(this.tokenStartIndex) === '0' && (this.currentChar() === 'x' || this.currentChar() === 'X')) {
			this.advance();
			this.scanHexadecimalLiteral();
			return;
		}
		if (startedWithDot) {
			this.consumeDigits();
		}
		else {
			this.consumeDigits();
			if (this.currentChar() === '.' && LuaLexer.isDigit(this.nextChar())) {
				this.advance();
				this.consumeDigits();
			}
		}
		if (this.currentChar() === 'e' || this.currentChar() === 'E') {
			this.scanDecimalExponent();
		}
		const lexeme = this.currentLexeme();
		this.pushToken(LuaTokenType.Number, parseNumberConstant(lexeme), lexeme);
	}

	private scanString(delimiter: string): void {
		let value = '';
		let start = this.currentIndex;
		while (!this.isAtEnd()) {
			const char = this.advance();
			if (char === delimiter || char === '\\') {
				value += textToByteString(this.source.slice(start, this.currentIndex - 1));
				if (char === delimiter) {
					this.pushToken(LuaTokenType.String, value);
					return;
				}
				value += this.translateEscape();
				start = this.currentIndex;
			} else if (char === '\n' || char === '\r') {
				throw new LuaLexicalError('[LuaLexer] Unterminated string literal.');
			}
		}
		throw new LuaLexicalError('[LuaLexer] Unterminated string literal.');
	}

	private translateEscape(): string {
		const code = this.advance();
		switch (code) {
			case '\r':
			case '\n':
				this.match(code === '\n' ? '\r' : '\n');
				return '\n';
			case 'a':
				return '\u0007';
			case 'b':
				return '\b';
			case 'f':
				return '\f';
			case 'n':
				return '\n';
			case 'r':
				return '\r';
			case 't':
				return '\t';
			case 'v':
				return '\v';
			case '\\':
				return '\\';
			case '"':
				return '"';
			case '\'':
				return '\'';
			case 'z':
				this.skipWhitespaceSequence();
				return '';
			case 'x': {
				const hexDigits = this.readHexEscapeDigits(2);
				const value = Number.parseInt(hexDigits, 16);
				return String.fromCharCode(value);
			}
			case 'u':
				return LuaLexer.utf8EscapeBytes(this.readUtf8EscapeValue());
			default:
				if (LuaLexer.isDigit(code)) {
					let digits = code;
					for (let index = 0; index < 2 && LuaLexer.isDigit(this.currentChar()); index += 1) {
						digits += this.advance();
					}
					const value = Number.parseInt(digits, 10);
					if (value > 255) {
						throw new LuaLexicalError('[LuaLexer] Invalid decimal escape sequence.');
					}
					return String.fromCharCode(value);
				}
				throw new LuaLexicalError(`[LuaLexer] Unsupported escape sequence '\\${code}'.`);
		}
	}

	private consumeDigits(): void {
		while (LuaLexer.isDigit(this.currentChar())) {
			this.advance();
		}
	}

	private scanDecimalExponent(): void {
		const markerIndex = this.currentIndex;
		this.advance();
		if (this.currentChar() === '+' || this.currentChar() === '-') {
			this.advance();
		}
		if (!LuaLexer.isDigit(this.currentChar())) {
			throw new LuaLexicalError('[LuaLexer] Invalid numeric literal exponent.');
		}
		this.consumeDigits();
		if (this.currentIndex === markerIndex + 1) {
			throw new LuaLexicalError('[LuaLexer] Invalid numeric literal exponent.');
		}
	}

	private scanHexadecimalLiteral(): void {
		let hasDigits = false;
		while (LuaLexer.isHexDigit(this.currentChar())) {
			this.advance();
			hasDigits = true;
		}
		if (this.currentChar() === '.') {
			this.advance();
			while (LuaLexer.isHexDigit(this.currentChar())) {
				this.advance();
				hasDigits = true;
			}
		}
		if (!hasDigits) {
			throw new LuaLexicalError('[LuaLexer] Hexadecimal literal requires digits.');
		}
		if (this.currentChar() === 'p' || this.currentChar() === 'P') {
			this.advance();
			if (this.currentChar() === '+' || this.currentChar() === '-') {
				this.advance();
			}
			if (!LuaLexer.isDigit(this.currentChar())) {
				throw new LuaLexicalError('[LuaLexer] Hexadecimal literal requires binary exponent.');
			}
			this.consumeDigits();
		}
		const lexeme = this.currentLexeme();
		this.pushToken(LuaTokenType.Number, parseNumberConstant(lexeme), lexeme);
	}

	private skipWhitespaceSequence(): void {
		while (!this.isAtEnd() && LuaLexer.isWhitespace(this.currentChar())) {
			this.advance();
		}
	}

	/** llex.c readutf8esc: \u{X...}, at least one digit, at most 0x7FFFFFFF. */
	private readUtf8EscapeValue(): number {
		if (!this.match('{')) throw new LuaLexicalError("[LuaLexer] Missing '{' in \\u{xxxx}.");
		if (!LuaLexer.isHexDigit(this.currentChar())) throw new LuaLexicalError('[LuaLexer] Hexadecimal digit expected in \\u{xxxx}.');
		let value = 0;
		while (LuaLexer.isHexDigit(this.currentChar())) {
			if (value > 0x7ffffff) throw new LuaLexicalError('[LuaLexer] UTF-8 value too large.');
			value = value * 16 + Number.parseInt(this.advance(), 16);
		}
		if (!this.match('}')) throw new LuaLexicalError("[LuaLexer] Missing '}' in \\u{xxxx}.");
		return value;
	}

	/** lobject.c luaO_utf8esc: one to six bytes, as a byte string. */
	private static utf8EscapeBytes(value: number): string {
		if (value < 0x80) return String.fromCharCode(value);
		let bytes = '';
		let firstByteLimit = 0x3f;
		do {
			bytes = String.fromCharCode(0x80 | (value & 0x3f)) + bytes;
			value = Math.floor(value / 64);
			firstByteLimit >>= 1;
		} while (value > firstByteLimit);
		return String.fromCharCode(((~firstByteLimit << 1) | value) & 0xff) + bytes;
	}

	private readHexEscapeDigits(required: number): string {
		let digits = '';
		for (let index = 0; index < required; index += 1) {
			const next = this.currentChar();
			if (!LuaLexer.isHexDigit(next)) {
				throw new LuaLexicalError('[LuaLexer] Invalid hexadecimal escape sequence.');
			}
			digits += this.advance();
		}
		return digits;
	}

	private determineLongBracketLevelAt(index: number): number {
		if (this.charAtIndex(index) !== '[') {
			return -1;
		}
		let level = 0;
		let cursor = index + 1;
		while (this.charAtIndex(cursor) === '=') {
			level += 1;
			cursor += 1;
		}
		return (this.charAtIndex(cursor) === '[') ? level : -1;
	}

		private consumeLongBracketDelimiterTail(level: number, finalExpected: '[' | ']'): void {
			for (let index = 0; index < level; index += 1) {
				const char = this.advance();
				if (char !== '=') {
					throw new LuaLexicalError('[LuaLexer] Malformed long string delimiter.');
				}
			}
			const finalChar = this.advance();
			if (finalChar !== finalExpected) {
				throw new LuaLexicalError('[LuaLexer] Malformed long string delimiter.');
			}
		}

	private readLongString(level: number): string {
		this.consumeOptionalLineBreak();
		const start = this.currentIndex;
		while (!this.isAtEnd()) {
			const char = this.advance();
			if (char === ']' && this.checkLongBracketClose(level)) {
				const end = this.currentIndex - 1;
				this.consumeLongBracketDelimiterTail(level, ']');
				return textToByteString(this.source.slice(start, end));
			}
		}
		throw new LuaLexicalError('[LuaLexer] Unterminated long string literal.');
	}

	private skipLongBracketContent(level: number): void {
		this.consumeOptionalLineBreak();
		while (!this.isAtEnd()) {
				const char = this.advance();
				if (char === ']' && this.checkLongBracketClose(level)) {
					this.consumeLongBracketDelimiterTail(level, ']');
					return;
				}
		}
		throw new LuaLexicalError('[LuaLexer] Unterminated block comment.');
	}

	private checkLongBracketClose(level: number): boolean {
		let index = this.currentIndex;
		for (let count = 0; count < level; count += 1) {
			if (this.charAtIndex(index) !== '=') {
				return false;
			}
			index += 1;
		}
		return this.charAtIndex(index) === ']';
	}

		private consumeOptionalLineBreak(): void {
		const next = this.currentChar();
		if (next === '\r') {
			this.advance();
			if (this.currentChar() === '\n') {
				this.advance();
			}
		} else if (next === '\n') {
			this.advance();
		}
	}

	private charAtIndex(index: number): string {
		if (index >= this.readEnd) this.readEnd = index + 1;
		return this.source.charAt(index) || '\0';
	}


	private pushToken(type: LuaTokenType, literal: LuaTokenLiteral, lexeme = this.currentLexeme()): void {
		const start = this.tokenStartIndex - this.unit.offset;
		const width = this.currentIndex - this.tokenStartIndex;
		this.items.push({
			type, lexeme, literal,
			unit: this.unit.unit, start, end: start + width - 1,
			width, readWidth: this.readEnd - this.tokenStartIndex,
			breaks: this.line - this.tokenStartLine,
		});
	}

	private advance(): string {
		const char = this.charAtIndex(this.currentIndex);
		this.currentIndex += 1;
		if (char === '\n') {
			this.line += 1;
		}
		return char;
	}

	private match(expected: string): boolean {
		if (this.charAtIndex(this.currentIndex) !== expected) {
			return false;
		}
		this.advance();
		return true;
	}

	private currentChar(): string {
		return this.charAtIndex(this.currentIndex);
	}

	private nextChar(): string {
		return this.charAtIndex(this.currentIndex + 1);
	}

	public static isWhitespace(char: string): boolean {
		const code = char.charCodeAt(0);
		return code === 32 || code === 9 || code === 13 || code === 10 || code === 11 || code === 12; // space, tab, \r, \n, \v, \f
	}

	public static isDigit(char: string): boolean {
		const code = char.charCodeAt(0);
		return code >= 48 && code <= 57; // '0' to '9'
	}

	public static isHexDigit(char: string): boolean {
		const code = char.charCodeAt(0);
		return (code >= 48 && code <= 57) || (code >= 97 && code <= 102) || (code >= 65 && code <= 70); // 0-9, a-f, A-F
	}

	public static isIdentifierStart(char: string): boolean {
		const code = char.charCodeAt(0);
		return (code >= 97 && code <= 122) || (code >= 65 && code <= 90) || code === 95 || code === 36; // a-z, A-Z, _, $
	}

	public static isIdentifierPart(char: string): boolean {
		const code = char.charCodeAt(0);
		return (code >= 97 && code <= 122) || (code >= 65 && code <= 90) || code === 95 || code === 36 || (code >= 48 && code <= 57);
	}

	private static hasUppercaseAscii(value: string): boolean {
		for (let index = 0; index < value.length; index += 1) {
			const code = value.charCodeAt(index);
			if (code >= 65 && code <= 90) {
				return true;
			}
		}
		return false;
	}

	private isAtEnd(): boolean {
		if (this.currentIndex >= this.readEnd) this.readEnd = this.currentIndex + 1;
		return this.currentIndex >= this.source.length;
	}

	private currentLexeme(): string {
		return this.text.slice(this.tokenStartIndex, this.currentIndex);
	}
}
