import ts from 'typescript';
import path from 'node:path';
const files = [
	'toolchain/ts/rompack/blua32_type_metadata.ts', 'toolchain/ts/rompack/blua32_type_contracts.ts',
	'machine/ts/rompack/blua32_type_relocation.ts', 'tests/helpers/managed_type_images.ts',
	'tests/rompacker/managed_array_metadata.test.ts', 'tests/rompacker/managed_array_native_images.test.ts',
].map(file => path.resolve(file));
const config = ts.readConfigFile('tsconfig.base.json', ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
const program = ts.createProgram(files, { ...parsed.options, noEmit: true });
const diagnostics = ts.getPreEmitDiagnostics(program);
const own = diagnostics.filter(diagnostic => diagnostic.file && files.includes(diagnostic.file.fileName));
console.log(JSON.stringify({ scope: 'R2 image metadata and array-test owners', files: files.length,
	ownDiagnostics: own.length, importedDiagnostics: diagnostics.length - own.length }));
if (diagnostics.length !== 0) {
	console.log(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
		getCanonicalFileName: file => file, getCurrentDirectory: () => process.cwd(), getNewLine: () => '\n',
	}));
	process.exitCode = 1;
}
