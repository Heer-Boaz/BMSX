import test from 'node:test';
import assert from 'node:assert/strict';
import { STUDIO_ACCOUNT_LOGIN_URL } from '../../hosts/common/assistant_protocol';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';

const LOOPBACK_URL = 'https://auth.example.test/authorize?redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback';

test('Studio assistant account controls: device code, cancel, failure, late start and connection retirement', async t => {
	// Each device attempt's outcome, in order; the browser attempt simply stays pending.
	const attempts = ['pending', 'failure', 'held-start', 'pending', 'pending'];
	const heldStart = Promise.withResolvers<void>(), releaseStart = Promise.withResolvers<void>();
	// This provider answers a cancel only after the start it cancels has answered.
	let starting: Promise<unknown> = Promise.resolve();
	const assistant = new ScriptedAssistant([], { account: { connected: false, requiresLogin: true }, handle: {
		'login-start': async ({ method }, assistant) => {
			if (method.type === 'loopback') { assistant.emit({ type: 'login-started', url: LOOPBACK_URL }); return undefined; }
			const attempt = attempts.shift();
			if (attempt === 'failure') assistant.emit({ type: 'login-completed', success: false, error: 'authorization declined' });
			else if (attempt === 'held-start') {
				starting = releaseStart.promise;
				heldStart.resolve(); await releaseStart.promise;
				// A start that answers after its cancellation still reports its code.
				assistant.emit({ type: 'login-started', url: STUDIO_ACCOUNT_LOGIN_URL, code: 'LATE-CODE' });
			} else assistant.emit({ type: 'login-started', url: STUDIO_ACCOUNT_LOGIN_URL, code: 'ABCD-EFGH' });
			return undefined;
		},
		'login-cancel': async () => { await starting; return undefined; },
	} });
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, until, press, frame } = f;
	await f.waitForTestFrame();
	await press('ControlRight', 'ShiftRight'); await f.runPaletteCommand('Run: Pause');
	ide.editor.preferences.fontVariant = 'tiny';
	await f.runPaletteCommand('View: Codex Assistant');
	let view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant pane expected');
	const conversation = ide.editor.assistant;
	check(conversation.state === 'disconnected', 'view attachment does not start authentication');
	await submitAssistantText(f, 'Do not send before authorization.');
	await until(() => conversation.state === 'signing-in' && conversation.loginUrl === LOOPBACK_URL, 'account: implicit submission requests browser authorization');
	check(view.draft.text === 'Do not send before authorization.' && conversation.entries.every(entry => entry.kind !== 'user'), 'implicit connect and login retain the unsent prompt');
	check(conversation.loginCode === undefined && !conversation.canSend, 'browser authorization exposes no code to carry');
	await submitAssistantText(f, '/cancel');
	await until(() => conversation.state === 'ready', 'account: cancel the implicit browser attempt');
	// The rest of this scenario covers the device-code method, for a browser on another machine.
	await submitAssistantText(f, '/login device');
	await until(() => conversation.loginCode !== undefined, 'account: device-code request reaches the pane');
	check(conversation.loginCode === 'ABCD-EFGH' && !conversation.canSend, 'only the public code is available while polling');
	await frame();
	ide.editor.preferences.fontVariant = 'msx'; await frame();
	ide.editor.preferences.fontVariant = 'tiny'; await frame();
	await submitAssistantText(f, '/copy-code');
	check((await f.clipboard.readText()) === 'ABCD-EFGH', 'Copy code copies exactly the public device code');
	await submitAssistantText(f, '/open');
	check(assistant.opened.length === 1 && assistant.opened[0] === STUDIO_ACCOUNT_LOGIN_URL, '/open hands the admitted address to the host opener');
	await submitAssistantText(f, '/cancel');
	await until(() => conversation.state === 'ready', 'account: cancel the polling attempt');
	check(conversation.loginCode === undefined && !conversation.canSend, 'cancellation hides code and does not authorize a prompt');
	await submitAssistantText(f, '/login device');
	await until(() => conversation.state === 'ready', 'account: a failed authorization settles the attempt');
	check(!conversation.canSend && conversation.loginCode === undefined, 'failed authorization requires an explicit retry');
	await frame();
	await submitAssistantText(f, '/login device');
	await heldStart.promise;
	await submitAssistantText(f, '/cancel');
	check(conversation.state === 'cancelling-sign-in' && conversation.loginCode === undefined, 'Cancel is available before the device-code response');
	releaseStart.resolve();
	await until(() => conversation.state === 'ready', 'account: late start response cannot restore canceled code');
	for (let index = 0; index < 4; index++) await frame();
	check(conversation.loginCode === undefined && conversation.state === 'ready', 'no late code is projected');
	await submitAssistantText(f, '/login device');
	await until(() => conversation.loginCode !== undefined, 'account: another explicit pending attempt');
	await press('ControlLeft', 'KeyW');
	check(conversation.state === 'disconnected' && conversation.loginCode === undefined, 'closing the pane retires pending authentication');
	await f.runPaletteCommand('View: Codex Assistant');
	view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant pane expected');
	check(conversation.state === 'disconnected', 'reopening never retries login');
	await submitAssistantText(f, '/login device');
	await until(() => conversation.loginCode !== undefined, 'account: a new connection owns its own attempt');
	await press('ControlLeft', 'KeyW');
	check(conversation.state === 'disconnected' && conversation.loginCode === undefined, 'closing the new pane retires its pending authentication');
	await f.runPaletteCommand('View: Codex Assistant');
	await frame();

	assistant.verify();
	assert.equal(assistant.connects, 2);
	// One implicit browser attempt, then five explicit device-code attempts.
	assert.equal(assistant.commands.filter(command => command.type === 'login-start').length, 6);
	assert.equal(assistant.commands.filter(command => command.type === 'login-cancel').length, 3);
	assert.ok(assistant.commands.every(command => command.type !== 'start' && command.type !== 'queue'), 'the unauthorized draft is never sent');
	assert.equal(attempts.length, 0);
});
