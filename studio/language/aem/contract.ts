export const AEM_POLICIES = ['replace', 'queue'] as const;
export const AEM_SYNC_MODES = ['immediate', 'loop'] as const;
export const AEM_FILTER_TYPES = ['lowpass', 'highpass', 'bandpass', 'notch', 'allpass', 'peaking', 'lowshelf', 'highshelf'] as const;
export const AEM_SELECTION_MODES = ['uniform', 'weighted'] as const;

export const AEM_DOCUMENT_KEYS: ReadonlySet<string> = new Set(['channels', 'events']);
export const AEM_CHANNEL_KEYS: ReadonlySet<string> = new Set(['max_playbacks', 'gain']);
export const AEM_TRANSPORT_KEYS: ReadonlySet<string> = new Set(['channel']);
export const AEM_EVENT_KEYS: ReadonlySet<string> = new Set(['channel', 'policy', 'on_finished', 'rules']);
export const AEM_RULE_KEYS: ReadonlySet<string> = new Set(['when', 'go']);
export const AEM_MATCHER_KEYS: ReadonlySet<string> = new Set(['equals', 'any_of', 'in', 'has_tag', 'and', 'or', 'not']);
export const AEM_ACTION_KEYS: ReadonlySet<string> = new Set([
	'audio',
	'modulation_params',
	'priority',
	'cooldown_ms',
	'stop',
	'fade',
	'pause',
	'resume',
	'sequence',
	'music_transition',
	'one_of',
	'pick',
	'avoid_repeat',
]);
export const AEM_PLAY_ACTION_KEYS: ReadonlySet<string> = new Set([
	'audio',
	'modulation_params',
	'priority',
	'cooldown_ms',
]);
export const AEM_CHOICE_ACTION_KEYS: ReadonlySet<string> = new Set([
	...AEM_PLAY_ACTION_KEYS,
	'weight',
]);
export const AEM_STOP_ACTION_KEYS: ReadonlySet<string> = new Set(['stop']);
export const AEM_FADE_ACTION_KEYS: ReadonlySet<string> = new Set(['fade']);
export const AEM_PAUSE_ACTION_KEYS: ReadonlySet<string> = new Set(['pause']);
export const AEM_RESUME_ACTION_KEYS: ReadonlySet<string> = new Set(['resume']);
export const AEM_SEQUENCE_ACTION_KEYS: ReadonlySet<string> = new Set(['sequence']);
export const AEM_RANDOM_ACTION_KEYS: ReadonlySet<string> = new Set(['one_of', 'pick', 'avoid_repeat']);
export const AEM_MUSIC_TRANSITION_ACTION_KEYS: ReadonlySet<string> = new Set(['music_transition']);
export const AEM_STOP_KEYS: ReadonlySet<string> = new Set(['channel', 'fade_ms']);
export const AEM_MUSIC_TRANSITION_KEYS: ReadonlySet<string> = new Set([
	'audio',
	'sync',
	'fade_ms',
	'crossfade_ms',
	'start_at_loop_start',
	'start_fresh',
]);
export const AEM_STINGER_SYNC_KEYS: ReadonlySet<string> = new Set(['stinger', 'return_to']);
export const AEM_MODULATION_KEYS: ReadonlySet<string> = new Set([
	'pitchDelta',
	'volumeDelta',
	'playbackRate',
	'pitchRange',
	'volumeRange',
	'playbackRateRange',
	'filter',
]);
export const AEM_FILTER_KEYS: ReadonlySet<string> = new Set(['type', 'frequency', 'q', 'gain']);
