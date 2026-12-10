import test from 'node:test';
import assert from 'node:assert/strict';
import type { AssistantConfiguration } from '../../hosts/common/assistant_protocol';
import { setFieldText } from '../../ide/editor/ui/inline/text_field';
import { createNodeStudioFixture } from '../helpers/node_studio_fixture';
import { ScriptedAssistant } from '../helpers/scripted_assistant';
import { check } from '../helpers/studio_driver';
import { submitAssistantText } from '../helpers/studio_assistant_composer';

const LOOPBACK_URL = 'https://auth.example.test/oauth/authorize?redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback';
const DEVICE_URL = 'https://auth.example.test/device';
const SIGNED_IN = { connected: true, requiresLogin: false, email: 'player@example.test', plan: 'plus' };
const CONFIGURATION: AssistantConfiguration = { agent: 'scripted', model: 'scripted-model', provider: 'scripted', effort: 'medium', serviceTier: null };

test('Studio assistant sign-in: retained draft, device authorization, account refresh, reconnect and sign-out', async t => {
	// The provider's account lives across connections; each connection reports it on arrival.
	const assistant = new ScriptedAssistant([], {
		account: { connected: false, requiresLogin: true },
		onConnect: assistant => {
			if (!assistant.account.connected) return;
			assistant.emit({ type: 'configuration', configuration: CONFIGURATION });
			assistant.emit({ type: 'usage', usage: { weeklyRemaining: 63 } });
		},
		handle: {
			'login-start': ({ method }, assistant) => {
				assistant.emit(method.type === 'loopback' ? { type: 'login-started', url: LOOPBACK_URL } : { type: 'login-started', url: DEVICE_URL, code: 'TEST-CODE' });
				return undefined;
			},
			'login-cancel': () => undefined,
			history: () => ({ threads: [], nextCursor: null }),
			'sign-out': (_command, assistant) => { assistant.account = { connected: false, requiresLogin: true }; return undefined; },
		},
	});
	// The user approves on the issuer's page: the provider completes the attempt and refreshes the account.
	const authorize = () => {
		assistant.account = SIGNED_IN;
		assistant.emit({ type: 'account-refreshing' });
		assistant.emit({ type: 'login-completed', success: true });
		assistant.emit({ type: 'configuration', configuration: CONFIGURATION });
		assistant.emit({ type: 'account-changed', account: SIGNED_IN });
		assistant.emit({ type: 'usage', usage: { weeklyRemaining: 63 } });
	};
	const f = await createNodeStudioFixture(t, { assistant });
	const { ide, until, press, frame } = f;
	await f.waitForTestFrame();
	await press('ControlRight', 'ShiftRight'); await f.runPaletteCommand('Run: Pause');
	ide.editor.preferences.fontVariant = 'tiny';
	await f.runPaletteCommand('View: Codex Assistant');
	const view = ide.editor.editorParts.activeGroup.model.activeTab; if (view.kind !== 'assistant') throw new Error('Assistant pane expected');
	const conversation = ide.editor.assistant;
	await submitAssistantText(f, 'Keep this draft; do not submit.');
	await until(() => conversation.loginUrl !== undefined, 'login: implicit browser authorization');
	check(conversation.loginCode === undefined && conversation.loginUrl === LOOPBACK_URL, 'the provider\'s authorization destination is shown unchanged with no code to carry');
	check(view.draft.text === 'Keep this draft; do not submit.' && conversation.entries.every(entry => entry.kind !== 'user'),
		'implicit connect and browser authorization retain the unsent prompt');
	await submitAssistantText(f, '/cancel');
	await until(() => conversation.state === 'ready', 'login: cancel the implicit browser attempt');
	await submitAssistantText(f, '/login device');
	await until(() => conversation.loginCode !== undefined, 'login: device-code attempt');
	check(conversation.loginCode === 'TEST-CODE', 'the provider\'s device code reaches the pane');
	// Typed while the attempt is pending: completing authorization must not consume or send it.
	setFieldText(view.draft, 'Keep this draft; do not submit.', true);
	authorize();
	await until(() => conversation.state === 'ready' && !conversation.accountRefreshing && conversation.account!.connected, 'login: authoritative account snapshot');
	const account = { ...conversation.account! };
	await until(() => conversation.usage?.weeklyRemaining === 63, 'login: initial account quota reaches the UI');
	check(conversation.configuration?.model != null && conversation.configuration.effort != null, 'login: defaults are available without choosing a model or sending a prompt');
	check(conversation.canSend && conversation.loginCode === undefined, 'only the completed account refresh opens prompt admission');
	check(view.draft.text === 'Keep this draft; do not submit.' && conversation.entries.every(entry => entry.kind !== 'user'), 'account authorization does not consume or automatically send the draft');
	await frame();
	ide.editor.preferences.fontVariant = 'msx'; await frame();
	ide.editor.preferences.fontVariant = 'tiny'; await frame();
	await press('ControlLeft', 'KeyW');
	check(conversation.state === 'disconnected' && conversation.account === undefined, 'closing the pane retires authority without signing out');
	await f.runPaletteCommand('View: Codex Assistant');
	await submitAssistantText(f, '/history');
	await until(() => conversation.state === 'ready', 'login: a new connection resumes the account, not conversation authority');
	check(JSON.stringify(conversation.account) === JSON.stringify(account), 'the explicit reconnect reads the provider\'s account');
	await until(() => conversation.usage?.weeklyRemaining === 63, 'login: reconnect reports the account quota');
	await until(() => !(ide.editor.editorParts.activeGroup.model.activeTab as typeof view).commandPending, 'login: history finished');
	await press('Escape');
	check(conversation.entries.every(entry => entry.kind !== 'user'), 'earlier drafts are not silently replayed');
	await submitAssistantText(f, '/logout');
	await until(() => conversation.state === 'disconnected', 'login: sign-out disconnects');
	await frame();
	await f.runPaletteCommand('View: Codex Assistant');
	await submitAssistantText(f, '/history');
	await until(() => conversation.state === 'ready', 'login: reconnect after sign-out needs new authorization');
	check(conversation.account!.requiresLogin && !conversation.account!.connected && !conversation.canSend, 'retired credentials cannot reopen prompt admission');
	await until(() => !(ide.editor.editorParts.activeGroup.model.activeTab as typeof view).commandPending, 'login: final history finished');
	await press('Escape');
	await press('ControlLeft', 'KeyW');

	assistant.verify();
	assert.equal(assistant.connects, 3);
	assert.deepEqual(assistant.commands.map(command => command.type).filter(type => type !== 'history'),
		['login-start', 'login-cancel', 'login-start', 'sign-out']);
	assert.deepEqual(assistant.opened, []);
});
