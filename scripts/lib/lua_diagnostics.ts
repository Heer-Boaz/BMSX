import { LuaCompileError } from '../../toolchain/ts/lua/errors';
import type { LuaSourceFile } from '../../toolchain/ts/rompack/blua32_image_builder';

/** The terminal shows each refusal at its authored file, with the line and a caret. */
export function reportLuaCompileErrors<T>(compile: () => T, sources: readonly LuaSourceFile[]): T {
	try { return compile(); } catch (error) {
		if (!(error instanceof LuaCompileError)) throw error;
		throw new Error(formatLuaCompileError(error, sources));
	}
}

function formatLuaCompileError(error: LuaCompileError, sources: readonly LuaSourceFile[]): string {
	const files = new Map<string, LuaSourceFile>();
	for (const file of sources) files.set(file.path, file);
	const lines: string[] = [];
	for (const diagnostic of error.diagnostics) {
		const { path, start } = diagnostic.range;
		const file = files.get(path)!;
		lines.push(`${file.displayPath}:${start.line}:${start.column}: ${diagnostic.message} [${diagnostic.code}]`);
		// disable-next-line newline_normalization_pattern -- Diagnostic line numbers refer to captured source.
		const line = file.source.split(/\r\n|\r|\n/)[start.line - 1];
		lines.push(line, `${line.slice(0, start.column - 1).replace(/[^\t]/g, ' ')}^`);
	}
	if (error.internalFault !== undefined) lines.push('', 'Internal compiler error after these refusals:', error.internalFault.stack!);
	return lines.join('\n');
}
