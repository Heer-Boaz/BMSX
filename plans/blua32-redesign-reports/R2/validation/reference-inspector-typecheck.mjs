import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
const ts = createRequire(process.cwd() + '/package.json')('typescript');
import path from 'node:path';
const files = [
  'machine/ts/machine/cpu/value.ts', 'toolchain/ts/firmware/stock_records.ts',
  'toolchain/ts/firmware/stock_table_key.ts', 'toolchain/ts/firmware/stock_tables.ts',
  'ide/runtime/record_lifetimes.ts', 'ide/runtime/suspended_guest.ts', 'ide/runtime/value_snapshot.ts',
  'ide/runtime/value_presentation.ts', 'ide/runtime/inspection_values.ts', 'ide/runtime/lua_inspection.ts',
  'ide/runtime/fault_state.ts', 'ide/runtime/event_history.ts', 'ide/editor/contrib/intellisense/engine.ts',
  'ide/workbench/contrib/debugger/runtime_value_tree.ts', 'ide/workbench/contrib/behavior_lens/runtime_properties.ts',
  'ide/workbench/contrib/events/presentation.ts', 'tests/studio/managed_array_inspection.test.ts',
  'ide/workbench/contrib/actor_lab/watches.ts', 'tests/studio/debug_word_values.test.ts',
  'ide/runtime/value_pages.ts', 'tests/studio/managed_array_expansion.test.ts',
].filter(file => existsSync(file)).map(file => path.resolve(file));
const config = ts.readConfigFile('tsconfig.base.json', ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
const program = ts.createProgram(files, { ...parsed.options, noEmit: true });
const diagnostics = ts.getPreEmitDiagnostics(program);
const own = diagnostics.filter(d => d.file && files.includes(d.file.fileName));
console.log(JSON.stringify({ scope: 'R1 corresponding existing inspector owners', files: files.length,
  ownDiagnostics: own.length, importedDiagnostics: diagnostics.length - own.length }));
if (diagnostics.length) console.log(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
  getCanonicalFileName: file => file, getCurrentDirectory: () => process.cwd(), getNewLine: () => '\n',
}));
if (own.length) process.exitCode = 1;
