import ts from 'typescript';
import path from 'node:path';
const files = [
  'machine/ts/machine/cpu/value.ts', 'toolchain/ts/firmware/stock_managed.ts',
  'toolchain/ts/firmware/stock_table_key.ts', 'toolchain/ts/firmware/stock_tables.ts',
  'ide/runtime/record_lifetimes.ts', 'ide/runtime/suspended_guest.ts', 'ide/runtime/value_snapshot.ts',
  'ide/runtime/value_presentation.ts', 'ide/runtime/inspection_values.ts', 'ide/runtime/lua_inspection.ts',
  'ide/runtime/fault_state.ts', 'ide/runtime/event_history.ts', 'ide/editor/contrib/intellisense/engine.ts',
  'ide/workbench/contrib/debugger/runtime_value_tree.ts', 'ide/workbench/contrib/behavior_lens/runtime_properties.ts',
  'ide/workbench/contrib/events/presentation.ts', 'tests/studio/managed_array_inspection.test.ts',
  'ide/workbench/contrib/actor_lab/watches.ts', 'tests/studio/debug_word_values.test.ts',
  'ide/runtime/value_pages.ts', 'tests/studio/managed_array_expansion.test.ts',
  'toolchain/ts/firmware/observed_value.ts',
  'toolchain/ts/firmware/stock_upvalue.ts',
  'ide/runtime/debug_values.ts',
  'ide/testing/execution.ts',
  'ide/testing/fixture_machine.ts',
  'ide/testing/fixture_operations.ts',
  'ide/testing/guest_fixture.ts',
  'ide/testing/observations/actioneffect.ts',
  'ide/testing/observations/fsm_transition.ts',
  'ide/testing/play_fixture.ts',
  'ide/testing/unit_fixture.ts',
  'ide/workbench/contrib/actor_lab/inspection.ts',
  'ide/workbench/contrib/actor_lab/member_choices.ts',
  'ide/workbench/contrib/actor_lab/methods.ts',
  'ide/workbench/contrib/actor_lab/render_geometry.ts',
  'ide/workbench/contrib/actor_lab/runtime.ts',
  'ide/workbench/contrib/actor_lab/runtime_inspection.ts',
  'ide/workbench/contrib/actor_lab/timeline.ts',
  'ide/workbench/contrib/actor_lab/world_geometry.ts',
  'ide/workbench/contrib/actor_lab/world_outliner.ts',
  'ide/workbench/contrib/behavior_lens/action_effect_runtime.ts',
  'ide/workbench/contrib/behavior_lens/behavior_tree_runtime.ts',
  'ide/workbench/contrib/behavior_lens/runtime_components.ts',
  'ide/workbench/contrib/behavior_lens/runtime_definitions.ts',
  'ide/workbench/contrib/behavior_lens/runtime_inspection.ts',
  'ide/workbench/contrib/behavior_lens/state_machine_runtime.ts',
  'ide/workbench/contrib/lua_program/runtime.ts',
  'ide/workbench/contrib/scene_editor/live.ts',
  'ide/workbench/contrib/scene_editor/live_positions.ts',
  'ide/workbench/contrib/scene_editor/registration_provenance.ts',
  'ide/workbench/services/play/evidence.ts',
  'tests/studio/managed_unsigned_inspection.test.ts',
  'ide/runtime/function_probe.ts',
  'tests/studio/function_probe.test.ts',
  'tests/studio/managed_record_inspection.test.ts',
].map(file => path.resolve(file));
const config = ts.readConfigFile('tsconfig.base.json', ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
const program = ts.createProgram(files, { ...parsed.options, noEmit: true });
const diagnostics = ts.getPreEmitDiagnostics(program);
const own = diagnostics.filter(d => d.file && files.includes(d.file.fileName));
console.log(JSON.stringify({ scope: 'R2 managed value and inspector owners', files: files.length,
  ownDiagnostics: own.length, importedDiagnostics: diagnostics.length - own.length }));
if (diagnostics.length) console.log(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
  getCanonicalFileName: file => file, getCurrentDirectory: () => process.cwd(), getNewLine: () => '\n',
}));
if (own.length) process.exitCode = 1;
