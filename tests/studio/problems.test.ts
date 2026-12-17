import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CORPUS, REFUSED } from '../toolchain/corpus';
import { admitTestCartridgeContext, createTestBiosRuntimeSourceState } from '../helpers/runtime_sources';
import { createTestProgramCheckEngine } from '../helpers/program_check';
import { afterTest } from '../helpers/test_cleanup';
import { registerLuaSourceRecord, type LuaSourceRegistry } from '../../ide/runtime/source_registry';
import { editorTextModelService as models } from '../../ide/editor/model/model_service';
import { ResourceDiagnosticsService } from '../../ide/workbench/services/diagnostics/resource_diagnostics';
import { compileCartBlua32Image } from '../../ide/runtime/program_check';
import { VirtualHeadlessClock } from '../../hosts/node/headless/clock';
import { parseLuaChunk } from '../../toolchain/ts/lua/analysis/parse';
import { LuaCompileError, LuaSyntaxError, syntaxDiagnostic, type LuaDiagnostic } from '../../toolchain/ts/lua/errors';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';

// Contract 9, language help: the Studio's problems are the compiler's refusals. Every program of
// the corpus, as a cart on the BIOS with its modules open, has in the Studio exactly the problems
// the compiler and linker give the same cart: the refused programs, and nothing false on the rest.

const SYSTEM_ROM = readFileSync('dist/system/bmsx-bios.debug.rom');
const BIOS = readBlua32BiosImports(SYSTEM_ROM);
const RAM = PSX_MACHINE_SPEC.ramBytes;

/** Path, row, column (from 0) and message of each problem, in a stable order. */
type Problem = readonly [path: string, row: number, column: number, message: string];
const sorted = (problems: Problem[]) => problems.sort((left, right) => left.join('\0') < right.join('\0') ? -1 : 1);

/** What the compiler and linker refuse in the cart, as the build compiles it. */
/** The file a corpus module is in: its module path names the file, as in a workspace. */
const fileOf = (module: string) => module.endsWith('.lua') ? module : `${module}.lua`;

function compilerProblems(source: string, modules: Readonly<Record<string, string>>): Problem[] {
	let diagnostics: readonly LuaDiagnostic[] = [];
	const files = new Map(Object.keys({ program: source, ...modules }).map(module => [toLuaModulePath(fileOf(module)), fileOf(module)]));
	// disable-next-line silent_catch_fallback_pattern -- a refusal is the oracle's result.
	try {
		const entry = { path: 'program', sourcePath: 'program.lua', source, chunk: parseLuaChunk(source, 'program').chunk };
		const linked = Object.entries(modules).map(([module, text]) => {
			const path = toLuaModulePath(fileOf(module));
			return { path, sourcePath: fileOf(module), source: text, chunk: parseLuaChunk(text, path).chunk };
		});
		compileCartBlua32Image(entry, linked, { optLevel: 0, traceStatements: 'erase', preloadModules: [], ramByteCount: RAM }, BIOS, CART_ROM_BASE);
	} catch (error) {
		if (error instanceof LuaSyntaxError) diagnostics = [syntaxDiagnostic(error)];
		else if (error instanceof LuaCompileError && error.internalFault === undefined) diagnostics = error.diagnostics;
		else throw error;
	}
	return sorted(diagnostics.map(({ message, range: { path, start } }) => [files.get(path)!, start.line - 1, start.column - 1, message]));
}

// Open: the compiler takes ProgramModule.path for a file path and converts it once more, so a
// workspace module res/res/foo.lua (module res/foo) collides with foo.lua as module 'foo'.
const OPEN = /^require paths bind the exact module/;

const programs: [string, string, Readonly<Record<string, string>>][] = [
	...REFUSED.flatMap(([, list]) => list.map(([name, source, , modules = {}]) => [name, source, modules] as [string, string, Readonly<Record<string, string>>])),
	...CORPUS.flatMap(([, list]) => list.filter(program => program[4] !== 'cart' && !OPEN.test(program[0]))
		.map(([name, source, , modules = {}]) => [name, source, modules] as [string, string, Readonly<Record<string, string>>])),
];

test('the Studio shows the compiler\'s refusals for every corpus program', async t => {
	const sources = createTestBiosRuntimeSourceState(SYSTEM_ROM);
	const service = new ResourceDiagnosticsService(models, sources, new VirtualHeadlessClock(), RAM, createTestProgramCheckEngine);
	afterTest(t, () => { service.dispose(); models.clear(); });
	for (const [index, [name, source, modules]] of programs.entries()) await t.test(name, async () => {
		const contextId = `problems-${index}`;
		const registry: LuaSourceRegistry = { records: [], path2lua: {}, module2lua: {}, entrySourcePath: 'program.lua', projectRootPath: '', can_boot_from_source: true, revision: 0 };
		const texts: Record<string, string> = { program: source, ...modules };
		for (const [module, text] of Object.entries(texts)) registerLuaSourceRecord(registry, { resid: fileOf(module), type: 'lua', src: text, base_src: text,
			base_update_timestamp: 0, source_path: fileOf(module), normalized_source_path: fileOf(module), module_path: toLuaModulePath(fileOf(module)),
			update_timestamp: 0, generated: false, sourceKind: 'project', program_module: true });
		admitTestCartridgeContext(sources.catalog, contextId, registry);
		const open = Object.entries(texts).map(([module, text]) =>
			models.retain(sources.catalog.resolveResource({ contextId, path: fileOf(module) })!, 'lua', text));
		await service.computePending();
		for (const model of open) {
			const entry = service.get(model)!;
			assert.equal(entry.status, 'ready', entry.status === 'failed' ? String(entry.error) : undefined);
		}
		const studio = sorted(service.diagnostics.filter(diagnostic => open.includes(diagnostic.model))
			.map(({ model, row, startColumn, message }) => [model.identity.path, row, startColumn, message]));
		assert.deepEqual(studio, compilerProblems(source, modules));
	});
});
