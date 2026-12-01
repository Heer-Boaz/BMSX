import ts from 'typescript';
import path from 'node:path';
const baseline = process.argv[2] === '--r1-runtime-graph';
const files = (baseline ? [
	'tests/conformance/heap_allocator/managed_record_native.test.ts',
	'tests/conformance/managed_records/browser.test.ts', 'tests/conformance/managed_records/browser_runner.ts',
	'tests/machine/runtime_media_binding.test.ts',
] : [
	'toolchain/ts/rompack/blua32_type_metadata.ts', 'toolchain/ts/rompack/blua32_type_contracts.ts',
	'machine/ts/rompack/blua32_type_relocation.ts', 'tests/helpers/managed_type_images.ts',
	'tests/rompacker/managed_array_metadata.test.ts', 'tests/rompacker/managed_array_native_images.test.ts',
	'tests/conformance/heap_allocator/managed_array_native.test.ts',
	'tests/conformance/heap_allocator/managed_array_replay.test.ts',
	'tests/conformance/managed_records/browser.test.ts', 'tests/conformance/managed_records/browser_runner.ts',
]).map(file => path.resolve(file));
const config = ts.readConfigFile('tsconfig.base.json', ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
const program = ts.createProgram(files, { ...parsed.options, noEmit: true });
const diagnostics = ts.getPreEmitDiagnostics(program);
const own = diagnostics.filter(diagnostic => diagnostic.file && files.includes(diagnostic.file.fileName));
console.log(JSON.stringify({ scope: baseline ? 'R1 native/browser/media baseline importgraph'
	: 'R2 image metadata and source/native/browser/replay test owners', files: files.length,
	ownDiagnostics: own.length, importedDiagnostics: diagnostics.length - own.length }));
if (diagnostics.length !== 0) {
	console.log(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
		getCanonicalFileName: file => file, getCurrentDirectory: () => process.cwd(), getNewLine: () => '\n',
	}));
	process.exitCode = 1;
}
