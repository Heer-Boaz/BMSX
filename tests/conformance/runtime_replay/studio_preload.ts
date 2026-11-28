import { nativeHeapReference } from '../../helpers/native_heap/reference';
import { valueInteger, valuePayload } from '../../../machine/ts/machine/cpu/value';
import { buildModuleExportSlotName } from '../../../toolchain/ts/lua/module_path';
import { traceSinkFieldName } from '../../../toolchain/ts/lua/compiler/trace_statement';
import { PRELOAD_TRACE_CHANNELS } from '../../helpers/preload_source_fixture';
import { getTextFileRuntimeSourceStatus } from '../../../ide/workbench/services/working_copy/runtime_source_status';
import { chooseBehavior } from './studio_behavior_picker';
import { check, type StudioFixture } from './studio_fixture';

/** Tool-selected initialization survives the ordinary Studio source/install workflow. */
export async function runStudioPreload(test: StudioFixture) {
	const { runtime, ide, tasks, harness, guest, press, until, cycles, runMenuCommand, runPaletteCommand, rewind, history, settle } = test;
	await until(() => cycles() > runtime.timing.cpuHz * 13, 'preload: normal BIOS and independent source cart boot');
	await press('ControlRight', 'ShiftRight'); await runMenuCommand('pause');
	const moduleValue = (path: string) => guest.global(buildModuleExportSlotName(path, []));
	const registrations = () => guest.readStringMember(moduleValue('game'), 'registrations');
	const observation = moduleValue('observation'), actor = guest.readStringMember(moduleValue('game'), 'actor');
	const recorded = (expectedType: string) => {
		const current = moduleValue('observation');
		const actor = guest.readStringMember(moduleValue('game'), 'actor');
		const bindings = valuePayload(guest.readStringMember(current, 'completed_bindings'));
		const program = nativeHeapReference(guest.cpu).gc.tables.get(bindings, actor);
		const programs = valuePayload(guest.readStringMember(current, 'programs'));
		const capture = nativeHeapReference(guest.cpu).gc.tables.get(programs, program);
		const nodes = guest.readStringMember(capture, 'nodes');
		const types = valuePayload(guest.readStringMember(nodes, 'type'));
		check(guest.readStringMember(capture, 'node_count') === valueInteger(2) && guest.formatValue(nativeHeapReference(guest.cpu).gc.tables.getInteger(types, 1)) === expectedType,
			`preload: actual completed compilation retains ${expectedType}, including erased single-child structure`);
		return program;
	};
	const configuration = () => {
		const image = ide.sources.currentBlua32Media.cartridgeSlots[0]!;
		check(JSON.stringify(image.symbols!.metadata.traceStatements) === JSON.stringify(PRELOAD_TRACE_CHANNELS)
			&& JSON.stringify(image.symbols!.metadata.preloadModules) === '["observation"]', 'preload: installed settings survive source rebuild');
		check(!image.layout.constants.includes(traceSinkFieldName('fixture.tick')),
			'preload: unrelated tick statement remains erased');
	};
	check(registrations() === valueInteger(1), 'preload: first registration occurred before entry');
	let previousProgram = recorded('sequence'); configuration();
	await runPaletteCommand('Behavior Lens: Open Behavior Tree (BT)');
	await chooseBehavior(test, 'BT preload.tree');
	await runPaletteCommand('Behavior Tree: Inspect Runtime Instance');
	check(ide.editor.editorParts.activePart.quickInput.visible && ide.editor.editorParts.activePart.quickInput.model.list.rows.length === 1,
		'preload: ordinary Studio inspector attaches late to the actual indexed actor');
	await press('Enter'); await press('Escape');

	await runPaletteCommand('Run: Hot Resume');
	await until(() => tasks.ready && registrations() === valueInteger(2) && !runtime.completionCallPending(), 'preload: no-change init recompiles the BT');
	await press('ControlRight', 'ShiftRight'); await runMenuCommand('pause');
	check(moduleValue('observation') === observation && guest.readStringMember(moduleValue('game'), 'actor') === actor,
		'preload: init retains observation and actor identities');
	let program = recorded('sequence'); check(program !== previousProgram, 'preload: init recorded a new real program');
	previousProgram = program;
	harness.openLuaSource('game.lua');
	const model = harness.getActiveEditorDocument().model;
	const position = model.buffer.getText().indexOf("type = 'sequence'") + "type = '".length;
	model.pushEditOperations([{ offset: position, deleteLength: 'sequence'.length, text: 'selector' }]);
	model.pushEditOperations([{ offset: model.buffer.length, deleteLength: 0, text: '\nlocal =\n' }]);
	const beforeFailure = ide.sources.currentBlua32Media, failurePosition = cycles();
	await runPaletteCommand('Run: Hot Resume'); await press('Enter');
	await until(() => tasks.ready, 'preload: invalid source is rejected by the normal compiler');
	check(ide.sources.currentBlua32Media === beforeFailure && cycles() === failurePosition && registrations() === valueInteger(2)
		&& moduleValue('observation') === observation, 'preload: failed compilation neither installs settings nor resets observation');
	recorded('sequence');
	model.undo();
	await runPaletteCommand('Run: Hot Resume');
	check(test.ide.editor.actionPrompt.visible, 'preload: changed source goes through Save/Hot Resume');
	await press('Enter');
	await until(() => tasks.ready && registrations() === valueInteger(3) && !runtime.completionCallPending(), 'preload: changed module installed and rebound');
	await press('ControlRight', 'ShiftRight'); await runMenuCommand('pause');
	configuration(); program = recorded('selector');
	check(getTextFileRuntimeSourceStatus(ide.sources, model) === 'applied', 'preload: changed authored source matches the live installation');
	check(program !== previousProgram && moduleValue('observation') === observation
		&& guest.readStringMember(moduleValue('game'), 'actor') === actor,
		'preload: changed lowering recorded without resetting the observer or the actor');

	// Changed source forces the boot rebuild path, not merely reuse of existing code.
	harness.openLuaSource('game.lua'); await press('ControlLeft', 'KeyZ');
	await runPaletteCommand('Run: Reboot');
	check(test.ide.editor.actionPrompt.visible, 'preload: source Undo requires Save/Reboot');
	await press('Enter');
	await until(() => tasks.ready && cycles() > runtime.timing.cpuHz * 13, 'preload: reboot completes');
	await press('ControlRight', 'ShiftRight'); await runMenuCommand('pause');
	check(registrations() === valueInteger(1) && moduleValue('observation') !== observation, 'preload: cold startup creates a new recorder before registration');
	configuration(); recorded('sequence');
	check(getTextFileRuntimeSourceStatus(ide.sources, model) === 'applied', 'preload: source Undo matches the rebooted installation');
	await runMenuCommand('pause');
	await until(() => history.latestCycles > history.earliestCycles + runtime.timing.cpuHz * 2, 'preload: snapshots include the observation tables');
	await press('ControlRight', 'ShiftRight'); await runMenuCommand('pause');
	rewind.seekTo(history.earliestCycles); await settle(); recorded('sequence');
	rewind.seekTo(history.latestCycles); await settle(); recorded('sequence');
	check(getTextFileRuntimeSourceStatus(ide.sources, model) === 'applied', 'preload: rewind retains the installed source revision');
	console.info('STUDIO: preloaded BT compilation, late instance inspection, init, source Hot Resume, Reboot and rewind PASS');
	return { hostFrames: test.observations.hostFrames, hotResumeInstalls: 1 };
}
