import type { LuaSourceRange } from './syntax/ast';

export class LuaError extends Error {
	public readonly path: string;
	public readonly line: number;
	public readonly column: number;

	constructor(message: string, path: string, line: number, column: number) {
		super(message);
		this.name = 'LuaError';
		this.path = path;
		this.line = line;
		this.column = column;
	}
}

export class LuaSyntaxError extends LuaError {
	constructor(message: string, path: string, line: number, column: number) {
		super(message, path, line, column);
		this.name = 'Syntax Error';
	}
}

export class LuaRuntimeError extends LuaError {
	constructor(message: string, path: string, line: number, column: number) {
		super(message, path, line, column);
		this.name = 'Run Error';
	}
}

/** Stable identity of a refused program; tools match on it, never on the message text. */
export type LuaDiagnosticCode =
	| 'syntax'
	| 'jump'
	| 'undeclared-name'
	| 'undefined-name'
	| 'type-as-value'
	| 'reserved-name'
	| 'const-assignment'
	| 'const-initializer'
	| 'builtin-assignment'
	| 'storage-assignment'
	| 'struct-assignment'
	| 'struct-type'
	| 'struct-field'
	| 'struct-layout'
	| 'static-initializer'
	| 'static-value'
	| 'require'
	| 'const-module'
	| 'cop0'
	| 'intrinsic'
	| 'link-value'
	| 'register-limit'
	| 'function-length'
	| 'constant-limit'
	| 'global-limit'
	| 'jump-distance';

/**
 * One refusal of an authored program. The range is the responsible syntax as
 * the compiler bound it: `range.path` names the source, `end` is inclusive.
 */
export type LuaDiagnostic = {
	readonly code: LuaDiagnosticCode;
	readonly message: string;
	readonly range: LuaSourceRange;
};

/**
 * The compiler refused the program. Anything else a compiler throws is an
 * internal fault; one that follows a refusal travels here with its stack, so
 * the author sees the refusals and the defect is still reported.
 */
export class LuaCompileError extends Error {
	public constructor(public readonly diagnostics: readonly LuaDiagnostic[], public readonly internalFault?: Error) {
		super(diagnostics.map(formatLuaDiagnostic).join('\n')
			+ (internalFault === undefined ? '' : `\nInternal compiler error after these refusals: ${internalFault.message}`));
		this.name = 'LuaCompileError';
	}
}

export function compileError(code: LuaDiagnosticCode, message: string, range: LuaSourceRange): LuaCompileError {
	return new LuaCompileError([{ code, message, range }]);
}

/** The parser names the point where the text stopped being Lua. */
export function syntaxDiagnostic(error: LuaSyntaxError): LuaDiagnostic {
	const position = { line: error.line, column: error.column };
	return { code: 'syntax', message: error.message, range: { path: error.path, start: position, end: position } };
}

export function formatLuaDiagnostic(diagnostic: LuaDiagnostic): string {
	const start = diagnostic.range.start;
	return `${diagnostic.range.path}:${start.line}:${start.column}: ${diagnostic.message}`;
}
