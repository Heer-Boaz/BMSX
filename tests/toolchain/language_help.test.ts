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
import { compileProgram } from '../helpers/machine_program';
import { CORPUS, corpusFile } from './corpus';
import { resolveLuaRequirePath } from '../../toolchain/ts/lua/module_path';
import { listLuaBuiltinDescriptors } from '../../ide/runtime/lua_builtins';
import { PROGRAM_BOOT_GLOBAL_NAMES } from '../../toolchain/ts/lua/compiler/system_boot_symbols';

// Contract 9, language help: go-to-definition and completion answer for the corpus.
// Definitions: every name resolves to a declaration that spells it; a member after . only
// when it has one. Completion:
// at the first reference of each declaration in each file, the Studio offers that name once its
// first letter is typed, and in a require string it offers the module path.

const PRELUDE = ['next', 'type', 'setmetatable', 'getmetatable', 'rawget', 'rawset', 'rawequal', 'select', 'error', 'pcall', 'xpcall']
	.map(name => `${name} = __bmsx_${name}`).join('\n');
/** The program requires the prelude, as the compiled program does. */
const ENTRY = "require('prelude')\n";
/** Names the machine and the dialect declare: they have no declaration in the sources. */
const BUILTIN = new Set(['struct', 'bss', 'data', 'rodata', 'sizeof', 'offsetof', 'module',
	'u8', 'i8', 'u16', 'i16', 'u32', 'i32', 'f32', 'f64', 'addr', 'word', 'string', ...listLuaBuiltinDescriptors().map(descriptor => descriptor.name.split('.')[0]), ...PROGRAM_BOOT_GLOBAL_NAMES.system]);

/** A machine that is not running a program: completion offers what the sources declare. */
const runtime = createTestRuntime(compileProgram('return', 0));
const guest = new SuspendedGuestSession(runtime);
const fault = createRuntimeFaultState();

type Name = { readonly key: string; readonly file: string; readonly row: number; readonly column: number; readonly text: string; readonly field: boolean; readonly attribute: boolean };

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
			field: before === LuaTokenType.Dot, attribute: before === LuaTokenType.Less });
	}
	return result;
}

/** The module paths a file requires, at the first character of each path. */
function requires(file: string, source: string): Name[] {
	const tokens = new LuaLexer(source, file).scanTokens();
	const locations = LuaSourceLocations.fromLexical(file, source, tokens);
	const result: Name[] = [];
	for (let index = 2; index < tokens.significantCount; index++) {
		const token = tokens.getSignificant(index);
		if (token.type !== LuaTokenType.String || tokens.getSignificant(index - 1).type !== LuaTokenType.LeftParen || tokens.getSignificant(index - 2).lexeme !== 'require') continue;
		const { start } = locations.range(token);
		result.push({ key: `${file}:${start.line - 1}:${start.column}`, file, row: start.line - 1, column: start.column, text: token.lexeme.slice(1, -1), field: false, attribute: false });
	}
	return result;
}

/** What the Studio answers for one program: the names whose definition is missing or spells another
 * name, and the names completion does not offer. */
function studioAnswers(t: TestContext, source: string, modules: Readonly<Record<string, string>>) {
	const texts: Record<string, string> = { program: ENTRY + source, prelude: PRELUDE, ...modules };
	const registry: LuaSourceRegistry = { records: [], path2lua: {}, module2lua: {}, entrySourcePath: 'program.lua', projectRootPath: '', can_boot_from_source: true, revision: 0 };
	const modulePaths = new Set(Object.keys(texts));
	const moduleOf = new Map([...modulePaths].map(module => [corpusFile(module), module]));
	for (const [module, text] of Object.entries(texts)) registerLuaSourceRecord(registry, { resid: corpusFile(module), type: 'lua', src: text, base_src: text,
		base_update_timestamp: 0, source_path: corpusFile(module), normalized_source_path: corpusFile(module), module_path: module, update_timestamp: 0,
		generated: false, sourceKind: 'project', program_module: true });
	const sources = createTestSystemImageRuntimeSourceState(createTestRuntimeRomPayload(), registry);
	const { documents, clock } = createTestCodeDocuments(t, editorTextModelService);
	const unresolved: string[] = [];
	const notOffered: string[] = [];
	const completed = new Set<string>();
	for (const [module, text] of Object.entries(texts)) {
		const model = editorTextModelService.retain(sources.catalog.resolveResource({ contextId: TEST_SYSTEM_CONTEXT_ID, path: corpusFile(module) })!, 'lua', text);
		const lines = text.split('\n');
		const view = createCodeEditorViewState();
		const code = createTestCodeControl(t, model, documents, clock, view);
		code.focusTarget.focus();
		const completion = new CompletionController(code, sources, guest, fault, runtime);
		const members = new Set<string>();
		for (const name of names(module, text)) {
			if (name.attribute || BUILTIN.has(name.text)) continue;
			// A member after . is asked once per spelling and file: a table's member has every write as its definition.
			if (name.field && members.has(name.text)) continue;
			if (name.field) members.add(name.text);
			const query = queryDefinitionsAt(sources.catalog, { model, view }, name.row, name.column);
			const definition = query?.definitions[0];
			if (definition === undefined) {
				// A member after . may be a dynamic table's; an implicit self has no declaration to go to.
				if (!name.field && name.text !== 'self') unresolved.push(`${name.key} ${name.text}`);
				continue;
			}
			const { range } = definition.location!;
			const file = moduleOf.get(definition.resource.path)!;
			const target = `${file}:${range.startLine - 1}:${range.startColumn - 1}`;
			// A key written as a string literal is declared by the literal.
			const spelled = (file === module ? lines : texts[file].split('\n'))[range.startLine - 1].slice(range.startColumn - 1, range.endColumn).replace(/^(["'])(.*)\1$/, '$2');
			if (spelled !== name.text) unresolved.push(`${name.key} ${name.text} -> ${target}`);
			// Completion is asked once per declaration and file, at its first reference elsewhere.
			if (target === name.key || name.field || module === 'prelude' || name.text.length === 1 || completed.has(`${module} ${target}`)) continue;
			completed.add(`${module} ${target}`);
			// The name typed up to its first letter; a name of one letter is complete when typed.
			model.pushEditOperations([{ offset: model.buffer.offsetAt(name.row, name.column) + 1, deleteLength: name.text.length - 1, text: '' }]);
			view.cursorRow = name.row; view.cursorColumn = name.column + 1;
			if (!completion.listCompletionCandidates()?.filteredItems.some(item => item.insertText === name.text)) notOffered.push(`${name.key} ${name.text}`);
			model.undo();
		}
		for (const path of requires(module, text)) {
			// The module the spelling names, offered once its first letter is typed.
			const required = resolveLuaRequirePath(modulePaths, path.text);
			model.pushEditOperations([{ offset: model.buffer.offsetAt(path.row, path.column) + 1, deleteLength: path.text.length - 1, text: '' }]);
			view.cursorRow = path.row; view.cursorColumn = path.column + 1;
			if (!completion.listCompletionCandidates()?.filteredItems.some(item => item.insertText === required)) notOffered.push(`${path.key} require ${path.text}`);
			model.undo();
		}
		completion.clearInput();
	}
	return { unresolved, notOffered };
}

for (const [topic, programs] of CORPUS) test(`language help: ${topic}`, async t => {
	for (const [name, source, , modules = {}, build] of programs) {
		if (build === 'cart') continue;
		await t.test(name, t => {
			const answers = studioAnswers(t, source, modules);
			assert.deepEqual(answers.unresolved, [], 'every name resolves to a declaration that spells it');
			assert.deepEqual(answers.notOffered, [], 'completion offers every name that resolves to a declaration');
		});
	}
});
