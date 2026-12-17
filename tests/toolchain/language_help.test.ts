import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createTestRuntime, createTestRuntimeRomPayload, createTestSystemImageRuntimeSourceState, TEST_SYSTEM_CONTEXT_ID } from '../helpers/runtime_sources';
import { createRuntimeFaultState } from '../../ide/runtime/fault_state';
import { SuspendedGuestSession } from '../../ide/runtime/suspended_guest';
import { createTestCodeControl } from '../helpers/code_control';
import { createTestCodeDocuments } from '../helpers/code_documents';
import { registerLuaSourceRecord, type LuaSourceRegistry } from '../../ide/runtime/source_registry';
import { editorTextModelService } from '../../ide/editor/model/model_service';
import { createCodeEditorViewState } from '../../ide/editor/ui/code_editor_state';
import { queryDefinitionsAt } from '../../ide/editor/contrib/definitions/query';
import { CompletionController } from '../../ide/workbench/contrib/code_editor/suggest/completion_controller';
import { LuaLexer } from '../../toolchain/ts/lua/syntax/lexer';
import { LuaTokenType } from '../../toolchain/ts/lua/syntax/token';
import { LuaSourceLocations } from '../../toolchain/ts/lua/syntax/source_locations';
import { compileProgram, outcome } from '../helpers/machine_program';
import { CORPUS } from './corpus';

// Contract 9, language help: go-to-definition and completion answer for the corpus.
// Definitions: renaming every declaration, with every name the Studio resolves to it, keeps
// the outcome the corpus states. Completion: at the end of every name that resolves to a
// declaration elsewhere, the Studio offers that name once its first letter is typed (at the
// first such name of each declaration in each file).

const PRELUDE = ['next', 'type', 'setmetatable', 'getmetatable', 'rawget', 'rawset', 'rawequal', 'select', 'error', 'pcall', 'xpcall']
	.map(name => `${name} = __bmsx_${name}`).join('\n');
/** The program requires the prelude, as the compiled program does. */
const ENTRY = "require('prelude')\n";
/** Declarations a rename may move; fields and the prelude's names stay. */
const RENAMED = new Set(['parameter', 'local', 'constant', 'function', 'global', 'bss', 'data', 'rodata', 'type', 'label']);

/** A machine that is not running a program: completion offers what the sources declare. */
const runtime = createTestRuntime(compileProgram('return', 0));
const guest = new SuspendedGuestSession(runtime);
const fault = createRuntimeFaultState();

type Name = { readonly key: string; readonly file: string; readonly row: number; readonly column: number; readonly text: string; readonly field: boolean; readonly viewField: boolean };

function names(file: string, source: string): Name[] {
	const tokens = new LuaLexer(source, file).scanTokens();
	const locations = LuaSourceLocations.fromLexical(file, source, tokens);
	const result: Name[] = [];
	for (let index = 0; index < tokens.significantCount; index++) {
		const token = tokens.getSignificant(index);
		if (token.type !== LuaTokenType.Identifier) continue;
		const { start } = locations.range(token);
		const before = index === 0 ? undefined : tokens.getSignificant(index - 1).type;
		result.push({ key: `${file}:${start.line - 1}:${start.column - 1}`, file, row: start.line - 1, column: start.column - 1, text: token.lexeme,
			field: before === LuaTokenType.Dot, viewField: before === LuaTokenType.Arrow });
	}
	return result;
}

/** What the Studio answers for one program: the program renamed by its definitions, and the names completion does not offer. */
function studioAnswers(t: TestContext, source: string, modules: Readonly<Record<string, string>>) {
	const texts: Record<string, string> = { program: ENTRY + source, prelude: PRELUDE, ...modules };
	const registry: LuaSourceRegistry = { records: [], path2lua: {}, module2lua: {}, entrySourcePath: 'program.lua', projectRootPath: '', can_boot_from_source: true, revision: 0 };
	for (const [module, text] of Object.entries(texts)) registerLuaSourceRecord(registry, { resid: `${module}.lua`, type: 'lua', src: text, base_src: text,
		base_update_timestamp: 0, source_path: `${module}.lua`, normalized_source_path: `${module}.lua`, module_path: module, update_timestamp: 0,
		generated: false, sourceKind: 'project', program_module: true });
	const sources = createTestSystemImageRuntimeSourceState(createTestRuntimeRomPayload(), registry);
	const { documents, clock } = createTestCodeDocuments(t, editorTextModelService);
	const parent = new Map<string, string>();
	const find = (key: string): string => { const up = parent.get(key)!; if (up === key) return key; const root = find(up); parent.set(key, root); return root; };
	const union = (left: string, right: string) => { for (const key of [left, right]) if (!parent.has(key)) parent.set(key, key); parent.set(find(left), find(right)); };
	const fixed: string[] = [];
	const all: Name[] = [];
	const notOffered: string[] = [];
	const completed = new Set<string>();
	for (const [module, text] of Object.entries(texts)) {
		const model = editorTextModelService.retain(sources.catalog.resolveResource({ contextId: TEST_SYSTEM_CONTEXT_ID, path: `${module}.lua` })!, 'lua', text);
		const view = createCodeEditorViewState();
		const code = createTestCodeControl(t, model, documents, clock, view);
		code.focusTarget.focus();
		const completion = new CompletionController(code, sources, guest, fault, runtime);
		const fields = new Set<string>();
		for (const name of names(module, text)) {
			// A field is never renamed: it is asked once per spelling and file, for completion.
			if (name.field && fields.has(name.text)) continue;
			if (name.field) fields.add(name.text);
			all.push(name);
			const query = queryDefinitionsAt(sources.catalog, { model, view }, name.row, name.column);
			if (query === null) continue;
			let declaration: string | undefined;
			for (const definition of query.definitions) {
				const { range } = definition.location!;
				const target = `${definition.resource.path.replace(/\.lua$/, '')}:${range.startLine - 1}:${range.startColumn - 1}`;
				if (target !== name.key) declaration ??= target;
				// A name that reaches a declaration that stays, stays too; its other declarations need not be joined.
				if (!RENAMED.has(definition.kind) || definition.namePath.length !== 1 || definition.resource.path === 'prelude.lua') {
					union(name.key, name.key);
					fixed.push(name.key);
					break;
				}
				union(name.key, target);
			}
			// Completion is asked once per declaration and file, at its first reference.
			// Open: struct fields have no declarations in the Studio, so a field after -> is not offered.
			if (declaration === undefined || module === 'prelude' || name.text.length === 1 || name.viewField || completed.has(`${module} ${declaration}`)) continue;
			completed.add(`${module} ${declaration}`);
			// The name typed up to its first letter; a name of one letter is complete when typed.
			model.pushEditOperations([{ offset: model.buffer.offsetAt(name.row, name.column) + 1, deleteLength: name.text.length - 1, text: '' }]);
			view.cursorRow = name.row; view.cursorColumn = name.column + 1;
			if (!completion.listCompletionCandidates()?.filteredItems.some(item => item.insertText === name.text)) notOffered.push(`${name.key} ${name.text}`);
			model.undo();
		}
		completion.clearInput();
	}
	const fixedRoots = new Set(fixed.map(find));
	const fresh = new Map<string, string>();
	const renames = new Map<string, Name[]>();
	for (const name of all) {
		if (!parent.has(name.key) || fixedRoots.has(find(name.key))) continue;
		if (!fresh.has(find(name.key))) fresh.set(find(name.key), `renamed_${fresh.size}`);
		(renames.get(name.file) ?? renames.set(name.file, []).get(name.file)!).push(name);
	}
	const renamed = (file: string): string => {
		const lines = texts[file].split('\n');
		for (const name of (renames.get(file) ?? []).reverse()) {
			const line = lines[name.row];
			lines[name.row] = line.slice(0, name.column) + fresh.get(find(name.key)) + line.slice(name.column + name.text.length);
		}
		return lines.join('\n');
	};
	return {
		source: renamed('program').slice(ENTRY.length),
		modules: Object.fromEntries(Object.keys(modules).map(module => [module, renamed(module)])),
		notOffered,
	};
}

for (const [topic, programs] of CORPUS) test(`language help: ${topic}`, async t => {
	for (const [name, source, expected, modules = {}, build] of programs) {
		if (build === 'cart') continue;
		await t.test(name, t => {
			const answers = studioAnswers(t, source, modules);
			assert.deepEqual(answers.notOffered, [], 'completion offers every name that resolves to a declaration');
			assert.deepEqual(outcome(name, answers.source, answers.modules, undefined, build), expected, 'renamed by its definitions');
		});
	}
});
