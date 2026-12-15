import type { YAMLMap } from 'yaml';
import { AEM_CHANNEL_KEYS, AEM_DOCUMENT_KEYS, AEM_TRANSPORT_KEYS, AEM_PLAY_ACTION_KEYS, AEM_CHOICE_ACTION_KEYS, AEM_RANDOM_ACTION_KEYS, AEM_SEQUENCE_ACTION_KEYS, AEM_MUSIC_TRANSITION_ACTION_KEYS, AEM_STOP_ACTION_KEYS, AEM_FADE_ACTION_KEYS, AEM_PAUSE_ACTION_KEYS, AEM_RESUME_ACTION_KEYS, AEM_ACTION_KEYS, AEM_EVENT_KEYS, AEM_RULE_KEYS, AEM_MODULATION_KEYS, AEM_FILTER_KEYS, AEM_MUSIC_TRANSITION_KEYS, AEM_STOP_KEYS, AEM_MATCHER_KEYS } from '../../../language/aem/contract';

type Template = { readonly name: string; readonly value: string };
const VALUES: Readonly<Record<string, string>> = {
	channel: '""', policy: '"replace"', rules: '[]', on_finished: '"game.audio.finished"', when: '{}', go: '{}', audio: '""',
	priority: '0', cooldown_ms: '0', modulation_params: '{}', stop: '{}', fade: '{}', pause: '{}', resume: '{}',
	sequence: '[]', music_transition: '{}', one_of: '[]', weight: '1', pick: '"uniform"', avoid_repeat: 'true',
	sync: '"immediate"', fade_ms: '0', crossfade_ms: '0', start_at_loop_start: 'false', start_fresh: 'true',
	pitchDelta: '0', volumeDelta: '0', playbackRate: '1', pitchRange: '[0, 0]', volumeRange: '[0, 0]', playbackRateRange: '[1, 1]',
	filter: '{}', type: '"lowpass"', frequency: '1000', q: '1', gain: '0', equals: '{}', any_of: '{}', in: '{}', has_tag: '"tag"', and: '[]', or: '[]', not: '{}',
};

export function aemFieldTemplates(path: readonly (string | number)[], collection: YAMLMap): readonly Template[] {
	let keys: ReadonlySet<string>;
	if (path.length === 0) return [...AEM_DOCUMENT_KEYS].map(name => ({ name, value: '{}' }));
	if (path.length === 2 && path[0] === 'channels') {
		return [...AEM_CHANNEL_KEYS].map(name => ({ name, value: name === 'gain' ? '4096' : '1' }));
	}
	if (path.length === 2 && path[0] === 'events') keys = AEM_EVENT_KEYS;
	else if (path[path.length - 2] === 'rules') keys = AEM_RULE_KEYS;
	else if (path[path.length - 2] === 'one_of') keys = AEM_CHOICE_ACTION_KEYS;
	else if (path[path.length - 2] === 'sequence' || path[path.length - 1] === 'go') {
		if (collection.has('audio')) keys = AEM_PLAY_ACTION_KEYS;
		else if (collection.has('one_of')) keys = AEM_RANDOM_ACTION_KEYS;
		else if (collection.has('sequence')) keys = AEM_SEQUENCE_ACTION_KEYS;
		else if (collection.has('music_transition')) keys = AEM_MUSIC_TRANSITION_ACTION_KEYS;
		else if (collection.has('stop')) keys = AEM_STOP_ACTION_KEYS;
		else if (collection.has('fade')) keys = AEM_FADE_ACTION_KEYS;
		else if (collection.has('pause')) keys = AEM_PAUSE_ACTION_KEYS;
		else if (collection.has('resume')) keys = AEM_RESUME_ACTION_KEYS;
		else keys = AEM_ACTION_KEYS;
	}
	else switch (path[path.length - 1]) {
		case 'modulation_params': keys = AEM_MODULATION_KEYS; break;
		case 'filter': keys = AEM_FILTER_KEYS; break;
		case 'music_transition': keys = AEM_MUSIC_TRANSITION_KEYS; break;
		case 'fade': case 'pause': case 'resume': keys = AEM_TRANSPORT_KEYS; break;
		case 'stop': keys = AEM_STOP_KEYS; break;
		case 'when': case 'not': keys = AEM_MATCHER_KEYS; break;
		default: return [];
	}
	return [...keys].map(name => ({ name, value: VALUES[name] }));
}
export function aemSequenceTemplate(path: readonly (string | number)[], audioId: string): string {
	const action = { audio: { $asset: 'audio:' + audioId } };
	return JSON.stringify(path[path.length - 1] === 'rules' ? { go: action } : action);
}

export function aemSequenceValueTemplate(path: readonly (string | number)[]): string | undefined {
	const field = path[path.length - 1];
	if (field === 'rules' || field === 'one_of' || field === 'sequence') return;
	if (field === 'playbackRateRange') return '1';
	if (field === 'pitchRange' || field === 'volumeRange') return '0';
	return '{}';
}
