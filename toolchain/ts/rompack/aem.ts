import { load as loadYaml } from 'js-yaml';

import {
	APU_FILTER_COEFFICIENT_ONE,
	APU_SAMPLE_RATE_HZ,
} from '../../../machine/ts/spec/audio/apu';
import {
	AEM_ACTION_KEYS,
	AEM_CHANNEL_SET,
	AEM_CHOICE_ACTION_KEYS,
	AEM_DOCUMENT_KEYS,
	AEM_EVENT_KEYS,
	AEM_FILTER_KEYS,
	AEM_FILTER_TYPE_SET,
	AEM_MATCHER_KEYS,
	AEM_MUSIC_TRANSITION_ACTION_KEYS,
	AEM_MODULATION_KEYS,
	AEM_MUSIC_TRANSITION_KEYS,
	AEM_PAUSE_MUSIC_ACTION_KEYS,
	AEM_PLAY_ACTION_KEYS,
	AEM_POLICY_SET,
	AEM_RANDOM_ACTION_KEYS,
	AEM_RESUME_MUSIC_ACTION_KEYS,
	AEM_RULE_KEYS,
	AEM_SELECTION_MODE_SET,
	AEM_SEQUENCE_ACTION_KEYS,
	AEM_STINGER_SYNC_KEYS,
	AEM_STOP_ACTION_KEYS,
	AEM_STOP_KEYS,
	AEM_EMPTY_ACTION_KEYS,
	AEM_SYNC_MODE_SET,
} from './aem_contract';
import { audioStreamIndices } from './assets';
import { cookAemFilter, type AemFilterDefinition, type AemFilterWords } from './aem_filter';

// Authoring-time AEM schema and validation. AEM may describe audio behavior,
// but it is not the machine audio device or a host-side shortcut around MMIO.
export type StructuredTextDocumentFormat = 'yaml' | 'json';

export type AemDocument = {
	events: Record<string, unknown>;
};

export function aemDocumentFormat(path: string): StructuredTextDocumentFormat {
	if (path.endsWith('.json')) {
		return 'json';
	}
	return 'yaml';
}

type AudioAction = {
	audio_id?: string;
	modulation_preset?: string;
	modulation_params?: ModulationParams;
	priority?: number;
	cooldown_ms?: number;
};

type AudioActionOneOfSpec = {
	one_of?: Array<AudioAction & { weight?: number }>;
};

type AudioStingerSpec = {
	stinger?: string;
	return_to?: string;
};

type MusicTransitionSpec = {
	music_transition?: {
		audio_id?: string;
		sync?: string | AudioStingerSpec;
		fade_ms?: number;
		crossfade_ms?: number;
		start_at_loop_start?: boolean;
		start_fresh?: boolean;
	};
};

type AudioEventRule = {
	go?: unknown;
};

type AudioFilterParams = {
	type?: string;
	frequency?: number;
	q?: number;
	gain?: number;
};

type ModulationParams = {
	pitchDelta?: number;
	volumeDelta?: number;
	offset?: number;
	playbackRate?: number;
	pitchRange?: unknown;
	volumeRange?: unknown;
	offsetRange?: unknown;
	playbackRateRange?: unknown;
	filter?: AudioFilterParams;
};

type ModulationRange = readonly [number, number];

type CookedModulation = AemFilterWords & {
	pitch_delta: number;
	pitch_range_min: number;
	pitch_range_span: number;
	volume_delta: number;
	volume_range_min: number;
	volume_range_span: number;
	start_sample: number;
	start_range_min: number;
	start_range_span: number;
	rate: number;
	rate_range_min: number;
	rate_range_span: number;
};

type CookedPlayAction = {
	kind: 'play';
	source_index: number;
	priority?: number;
	cooldown_ms?: number;
	modulation?: CookedModulation;
};

type CookedStopAction = {
	kind: 'stop';
	fade_samples: number;
	channel?: string;
};

type CookedPauseMusicAction = {
	kind: 'pause_music';
};

type CookedResumeMusicAction = {
	kind: 'resume_music';
};

type CookedSequenceAction = {
	kind: 'sequence';
	actions: CookedAction[];
};

type CookedRandomUniformAction = {
	kind: 'random_uniform';
	actions: CookedAction[];
	avoid_repeat: boolean;
};

type CookedRandomWeightedAction = {
	kind: 'random_weighted';
	actions: CookedAction[];
	avoid_repeat: boolean;
	weights: number[];
	weight_total: number;
};

type CookedMusicTransitionAction = {
	kind: 'music_transition';
	target_index: number;
	stinger_index?: number;
	fade_samples: number;
	crossfade_samples: number;
	wait_for_current: boolean;
	start_at_loop_start: boolean;
	start_fresh: boolean;
};

type CookedAction = CookedPlayAction
	| CookedStopAction
	| CookedPauseMusicAction
	| CookedResumeMusicAction
	| CookedSequenceAction
	| CookedRandomUniformAction
	| CookedRandomWeightedAction
	| CookedMusicTransitionAction;

type CookedAemRule = {
	when?: unknown;
	action: CookedAction;
};

export type CookedAemEvent = {
	channel: string;
	queued: boolean;
	on_finished?: string;
	rules: CookedAemRule[];
};

export type AemValidationDataRecord = {
	name: string;
	value: unknown;
};

export type AemValidationLookup = {
	audioIds: ReadonlyMap<string, number>;
	dataRecordNames: ReadonlySet<string>;
	dataQualifiedKeys: ReadonlySet<string>;
	dataRecordValues: Readonly<Record<string, unknown>>;
};

export type AemValidationResult = {
	errors: string[];
	warnings: string[];
};

function usesWeightedSelection(action: Record<string, unknown>, choices: Array<Record<string, unknown>>): boolean {
	if (action.pick === 'weighted') {
		return true;
	}
	if (action.pick === 'uniform') {
		return false;
	}
	for (let index = 0; index < choices.length; index += 1) {
		if (choices[index]!.weight !== undefined) {
			return true;
		}
	}
	return false;
}

export function parseStructuredTextDocument(source: string, format: StructuredTextDocumentFormat, label: string): unknown {
	try {
		if (format === 'json') {
			return JSON.parse(source);
		}
		return loadYaml(source);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`Failed to parse ${label}: ${message}`);
	}
}

function collectQualifiedKeys(obj: Record<string, unknown>, prefix: string, depth: number, out: Set<string>): void {
	if (depth < 0) {
		return;
	}
	const keys = Object.keys(obj);
	for (let index = 0; index < keys.length; index += 1) {
		const key = keys[index]!;
		const qualified = prefix.length > 0 ? `${prefix}.${key}` : key;
		out.add(qualified);
		const value = obj[key];
		if (value && typeof value === 'object' && !Array.isArray(value)) {
			collectQualifiedKeys(value as Record<string, unknown>, qualified, depth - 1, out);
		}
	}
}

function checkUnknownKeys(
	obj: Record<string, unknown>,
	allowed: ReadonlySet<string>,
	where: string,
	errors: string[],
): void {
	const keys = Object.keys(obj);
	for (let index = 0; index < keys.length; index += 1) {
		const key = keys[index]!;
		if (!allowed.has(key)) {
			errors.push(`Unknown key '${key}' at ${where}`);
		}
	}
}

export function buildAemValidationLookup(params: {
	audioIds: Iterable<string>;
	dataRecords: Iterable<AemValidationDataRecord>;
	keyDepth?: number;
}): AemValidationLookup {
	const audioIds = audioStreamIndices(params.audioIds);
	const dataRecordNames = new Set<string>();
	const dataQualifiedKeys = new Set<string>();
	const dataRecordValues: Record<string, unknown> = {};
	const keyDepth = params.keyDepth ?? 3;
	for (const record of params.dataRecords) {
		if (typeof record.name !== 'string' || record.name.length === 0) {
			continue;
		}
		dataRecordNames.add(record.name);
		dataRecordValues[record.name] = record.value;
		if (!record.value || typeof record.value !== 'object' || Array.isArray(record.value)) {
			continue;
		}
		collectQualifiedKeys(record.value as Record<string, unknown>, record.name, keyDepth, dataQualifiedKeys);
	}
	return {
		audioIds,
		dataRecordNames,
		dataQualifiedKeys,
		dataRecordValues,
	};
}

function buildRuleKey(file: string, eventName: string | undefined, ruleIndex: number): string {
	return `${file}:${eventName ?? '<root>'}#rule${ruleIndex}`;
}

function validateEventMeta(
	ev: Record<string, unknown>,
	file: string,
	eventName: string | undefined,
	errors: string[],
): void {
	const where = `${file}${eventName ? `:${eventName}` : ''}`;
	checkUnknownKeys(ev, AEM_EVENT_KEYS, where, errors);
	const channel = ev['channel'];
	if (channel === undefined) {
		errors.push(`Missing channel at ${where}: expected one of ${Array.from(AEM_CHANNEL_SET).join(', ')}`);
	} else if (typeof channel !== 'string' || !AEM_CHANNEL_SET.has(channel)) {
		errors.push(`Invalid channel '${channel}' at ${where}: expected one of ${Array.from(AEM_CHANNEL_SET).join(', ')}`);
	}
	const policy = ev['policy'];
	if (policy !== undefined && (typeof policy !== 'string' || !AEM_POLICY_SET.has(policy))) {
		errors.push(`Invalid policy '${policy}' at ${where}: expected one of ${Array.from(AEM_POLICY_SET).join(', ')}`);
	}
}

function validateMatcher(matcher: unknown, where: string, errors: string[]): void {
	if (matcher === undefined) {
		return;
	}
	if (!matcher || typeof matcher !== 'object' || Array.isArray(matcher)) {
		errors.push(`Invalid matcher at ${where}: expected object`);
		return;
	}
	const obj = matcher as Record<string, unknown>;
	checkUnknownKeys(obj, AEM_MATCHER_KEYS, where, errors);
	const equals = obj.equals;
	if (equals !== undefined && (!equals || typeof equals !== 'object' || Array.isArray(equals))) {
		errors.push(`Invalid equals matcher at ${where}: expected object`);
	}
	for (const key of ['any_of', 'in']) {
		const group = obj[key];
		if (group === undefined) {
			continue;
		}
		if (!group || typeof group !== 'object' || Array.isArray(group)) {
			errors.push(`Invalid ${key} matcher at ${where}: expected object`);
			continue;
		}
		const entries = Object.entries(group as Record<string, unknown>);
		for (let index = 0; index < entries.length; index += 1) {
			const [field, list] = entries[index]!;
			if (!Array.isArray(list)) {
				errors.push(`Invalid ${key}.${field} matcher at ${where}: expected array`);
			}
		}
	}
	const hasTag = obj.has_tag;
	if (hasTag !== undefined && !Array.isArray(hasTag)) {
		errors.push(`Invalid has_tag matcher at ${where}: expected array`);
	}
	for (const key of ['and', 'or']) {
		const list = obj[key];
		if (list === undefined) {
			continue;
		}
		if (!Array.isArray(list)) {
			errors.push(`Invalid ${key} matcher at ${where}: expected array`);
			continue;
		}
		for (let index = 0; index < list.length; index += 1) {
			validateMatcher(list[index], `${where}.${key}[${index}]`, errors);
		}
	}
	validateMatcher(obj.not, `${where}.not`, errors);
}

function checkOptionalNumber(
	value: unknown,
	name: string,
	where: string,
	errors: string[],
): void {
	if (value !== undefined && typeof value !== 'number') {
		errors.push(`Invalid ${name} '${value}' at ${where}: expected number`);
	}
}

function checkRange(
	value: unknown,
	name: string,
	where: string,
	errors: string[],
): void {
	if (value === undefined) {
		return;
	}
	if (!Array.isArray(value) || value.length !== 2 || typeof value[0] !== 'number' || typeof value[1] !== 'number') {
		errors.push(`Invalid ${name} at ${where}: expected [min, max] numbers`);
		return;
	}
	if (value[0] > value[1]) {
		errors.push(`Invalid ${name} at ${where}: min must be <= max`);
	}
}

function checkModulationParams(
	value: unknown,
	where: string,
	errors: string[],
): void {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		errors.push(`Invalid modulation_params at ${where}: expected object`);
		return;
	}
	const params = value as ModulationParams;
	checkUnknownKeys(params as Record<string, unknown>, AEM_MODULATION_KEYS, where, errors);
	checkOptionalNumber(params.pitchDelta, 'pitchDelta', where, errors);
	checkOptionalNumber(params.volumeDelta, 'volumeDelta', where, errors);
	checkOptionalNumber(params.offset, 'offset', where, errors);
	checkOptionalNumber(params.playbackRate, 'playbackRate', where, errors);
	checkRange(params.pitchRange, 'pitchRange', where, errors);
	checkRange(params.volumeRange, 'volumeRange', where, errors);
	checkRange(params.offsetRange, 'offsetRange', where, errors);
	checkRange(params.playbackRateRange, 'playbackRateRange', where, errors);
	if (typeof params.offset === 'number' && params.offset < 0 && params.offsetRange === undefined) {
		errors.push(`Invalid offset '${params.offset}' at ${where}: effective APU start sample must be >= 0`);
	}
	if (Array.isArray(params.offsetRange) && typeof params.offsetRange[0] === 'number' && typeof params.offsetRange[1] === 'number') {
		const offsetBase = typeof params.offset === 'number' ? params.offset : 0;
		if (offsetBase + params.offsetRange[0] < 0) {
			errors.push(`Invalid offsetRange at ${where}: effective APU start sample must be >= 0`);
		}
	}
	if (typeof params.playbackRate === 'number' && params.playbackRate <= 0) {
		errors.push(`Invalid playbackRate '${params.playbackRate}' at ${where}: effective APU rate step must be > 0`);
	}
	if (Array.isArray(params.playbackRateRange) && typeof params.playbackRateRange[0] === 'number' && typeof params.playbackRateRange[1] === 'number') {
		const rateBase = typeof params.playbackRate === 'number' ? params.playbackRate : 1;
		if (rateBase + params.playbackRateRange[0] <= 0) {
			errors.push(`Invalid playbackRateRange at ${where}: effective APU rate step must be > 0`);
		}
	}
	if (params.filter === undefined) {
		return;
	}
	const filter = params.filter;
	if (!filter || typeof filter !== 'object' || Array.isArray(filter)) {
		errors.push(`Invalid filter at ${where}: expected object`);
		return;
	}
	checkUnknownKeys(filter as Record<string, unknown>, AEM_FILTER_KEYS, where, errors);
	if (typeof filter.type !== 'string' || !AEM_FILTER_TYPE_SET.has(filter.type)) {
		errors.push(`Invalid filter.type '${filter.type}' at ${where}: expected one of ${Array.from(AEM_FILTER_TYPE_SET).join(', ')}`);
	}
	if (typeof filter.frequency !== 'number') {
		errors.push(`Invalid filter.frequency '${filter.frequency}' at ${where}: expected number`);
	} else if (!(filter.frequency > 0 && filter.frequency < APU_SAMPLE_RATE_HZ / 2)) {
		errors.push(`Invalid filter.frequency '${filter.frequency}' at ${where}: expected a value greater than 0 and below ${APU_SAMPLE_RATE_HZ / 2}`);
	}
	if (typeof filter.q !== 'number') {
		errors.push(`Invalid filter.q '${filter.q}' at ${where}: expected number`);
	} else if (!(filter.q > 0)) {
		errors.push(`Invalid filter.q '${filter.q}' at ${where}: expected a positive value`);
	}
	if (typeof filter.gain !== 'number') {
		errors.push(`Invalid filter.gain '${filter.gain}' at ${where}: expected number`);
	}
}

function resolveDataPath(lookup: AemValidationLookup, path: string): unknown {
	const segments = path.split('.');
	for (let index = 0; index < segments.length; index += 1) {
		if (segments[index]!.length === 0) {
			return undefined;
		}
	}
	let cursor = lookup.dataRecordValues[segments[0]!];
	for (let index = 1; index < segments.length; index += 1) {
		if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) {
			return undefined;
		}
		cursor = (cursor as Record<string, unknown>)[segments[index]!];
	}
	return cursor;
}

function cookModulation(params: ModulationParams): CookedModulation {
	const pitchRange = params.pitchRange as ModulationRange | undefined;
	const volumeRange = params.volumeRange as ModulationRange | undefined;
	const offsetRange = params.offsetRange as ModulationRange | undefined;
	const playbackRateRange = params.playbackRateRange as ModulationRange | undefined;
	const filterWords = params.filter === undefined
		? {
			filter_control: 0,
			filter_b0_b1: APU_FILTER_COEFFICIENT_ONE,
			filter_b2_a1: 0,
			filter_a2: 0,
		}
		: cookAemFilter(params.filter as AemFilterDefinition);
	return {
		pitch_delta: params.pitchDelta ?? 0,
		pitch_range_min: pitchRange?.[0] ?? 0,
		pitch_range_span: pitchRange === undefined ? 0 : pitchRange[1] - pitchRange[0],
		volume_delta: params.volumeDelta ?? 0,
		volume_range_min: volumeRange?.[0] ?? 0,
		volume_range_span: volumeRange === undefined ? 0 : volumeRange[1] - volumeRange[0],
		start_sample: (params.offset ?? 0) * APU_SAMPLE_RATE_HZ,
		start_range_min: (offsetRange?.[0] ?? 0) * APU_SAMPLE_RATE_HZ,
		start_range_span: offsetRange === undefined ? 0 : (offsetRange[1] - offsetRange[0]) * APU_SAMPLE_RATE_HZ,
		rate: params.playbackRate ?? 1,
		rate_range_min: playbackRateRange?.[0] ?? 0,
		rate_range_span: playbackRateRange === undefined ? 0 : playbackRateRange[1] - playbackRateRange[0],
		...filterWords,
	};
}

function cookAction(action: Record<string, unknown>, lookup: AemValidationLookup): CookedAction {
	if (action.audio_id !== undefined) {
		const cooked: CookedPlayAction = {
			kind: 'play',
			source_index: lookup.audioIds.get(action.audio_id as string)!,
		};
		if (action.priority !== undefined) {
			cooked.priority = action.priority as number;
		}
		if (action.cooldown_ms !== undefined) {
			cooked.cooldown_ms = action.cooldown_ms as number;
		}

		const presetPath = action.modulation_preset as string | undefined;
		let modulationParams = action.modulation_params as ModulationParams | undefined;
		if (presetPath !== undefined) {
			modulationParams = resolveDataPath(lookup, presetPath) as ModulationParams;
		}
		if (modulationParams !== undefined) {
			cooked.modulation = cookModulation(modulationParams);
		}
		return cooked;
	}

	const stop = action.stop as { channel?: string; fade_ms?: number } | undefined;
	if (stop !== undefined) {
		const cooked: CookedStopAction = {
			kind: 'stop',
			fade_samples: (stop.fade_ms ?? 0) * APU_SAMPLE_RATE_HZ / 1000,
		};
		if (stop.channel !== undefined) {
			cooked.channel = stop.channel;
		}
		return cooked;
	}
	if (action.pause_music !== undefined) {
		return { kind: 'pause_music' };
	}
	if (action.resume_music !== undefined) {
		return { kind: 'resume_music' };
	}

	const sequence = action.sequence as Array<Record<string, unknown>> | undefined;
	if (sequence !== undefined) {
		const actions: CookedAction[] = new Array(sequence.length);
		for (let index = 0; index < sequence.length; index += 1) {
			actions[index] = cookAction(sequence[index]!, lookup);
		}
		return { kind: 'sequence', actions };
	}

	const oneOf = action.one_of as Array<Record<string, unknown>> | undefined;
	if (oneOf !== undefined) {
		const weighted = usesWeightedSelection(action, oneOf);
		if (weighted) {
			// The cart consumes a dense positive-weight pool. Disabled authoring
			// choices and selection totals never reach the event dispatch path.
			const actions: CookedAction[] = [];
			const weights: number[] = [];
			let weightTotal = 0;
			for (let index = 0; index < oneOf.length; index += 1) {
				const choice = oneOf[index]!;
				const weight = (choice.weight as number | undefined) ?? 1;
				if (weight > 0) {
					actions.push(cookAction(choice, lookup));
					weights.push(weight);
					weightTotal += weight;
				}
			}
			return {
				kind: 'random_weighted',
				actions,
				avoid_repeat: action.avoid_repeat === true,
				weights,
				weight_total: weightTotal,
			};
		}

		const actions: CookedAction[] = new Array(oneOf.length);
		for (let index = 0; index < oneOf.length; index += 1) {
			actions[index] = cookAction(oneOf[index]!, lookup);
		}
		return {
			kind: 'random_uniform',
			actions,
			avoid_repeat: action.avoid_repeat === true,
		};
	}

	const transition = action.music_transition as NonNullable<MusicTransitionSpec['music_transition']>;
	const sync = transition.sync;
	const stinger = typeof sync === 'object' ? sync : undefined;
	const cooked: CookedMusicTransitionAction = {
		kind: 'music_transition',
		target_index: lookup.audioIds.get((stinger?.return_to ?? transition.audio_id)!)!,
		fade_samples: (transition.fade_ms ?? 0) * APU_SAMPLE_RATE_HZ / 1000,
		crossfade_samples: (transition.crossfade_ms ?? 0) * APU_SAMPLE_RATE_HZ / 1000,
		wait_for_current: sync === 'loop',
		start_at_loop_start: transition.start_at_loop_start === true,
		start_fresh: transition.start_fresh === true,
	};
	if (stinger !== undefined) {
		cooked.stinger_index = lookup.audioIds.get(stinger.stinger!)!;
	}
	return cooked;
}

export function buildAemEventMap(document: AemDocument, lookup: AemValidationLookup): Record<string, CookedAemEvent> {
	const sourceEvents = document.events;
	const eventMap: Record<string, CookedAemEvent> = {};
	const eventNames = Object.keys(sourceEvents);
	for (let eventIndex = 0; eventIndex < eventNames.length; eventIndex += 1) {
		const eventName = eventNames[eventIndex]!;
		const sourceEvent = sourceEvents[eventName] as {
			channel: string;
			policy?: string;
			on_finished?: string;
			rules: Array<{ when?: unknown; go: Record<string, unknown> }>;
		};
		const sourceRules = sourceEvent.rules;
		const rules: CookedAemRule[] = new Array(sourceRules.length);
		for (let ruleIndex = 0; ruleIndex < sourceRules.length; ruleIndex += 1) {
			const sourceRule = sourceRules[ruleIndex]!;
			const rule: CookedAemRule = { action: cookAction(sourceRule.go, lookup) };
			if (sourceRule.when !== undefined) {
				rule.when = sourceRule.when;
			}
			rules[ruleIndex] = rule;
		}
		const event: CookedAemEvent = {
			channel: sourceEvent.channel,
			queued: sourceEvent.policy === 'queue',
			rules,
		};
		if (sourceEvent.on_finished !== undefined) {
			event.on_finished = sourceEvent.on_finished;
		}
		eventMap[eventName] = event;
	}
	return eventMap;
}

function actionHasCompletionBoundary(action: Record<string, unknown>): boolean {
	if (action.audio_id !== undefined || action.stop !== undefined) {
		return true;
	}
	const sequence = action.sequence;
	if (Array.isArray(sequence)) {
		return actionHasCompletionBoundary(sequence[sequence.length - 1] as Record<string, unknown>);
	}
	const choices = action.one_of;
	if (Array.isArray(choices)) {
		for (let index = 0; index < choices.length; index += 1) {
			if (!actionHasCompletionBoundary(choices[index] as Record<string, unknown>)) {
				return false;
			}
		}
		return true;
	}
	return false;
}

function checkAction(
	action: AudioAction,
	ctx: { file: string; eventName?: string; ruleIndex?: number; choiceIndex?: number; sequenceIndex?: number },
	lookup: AemValidationLookup,
	errors: string[],
	musicTransitionsWithFallback: Set<string>,
): void {
	const where = `${ctx.file}${ctx.eventName ? `:${ctx.eventName}` : ''}${ctx.ruleIndex != null ? `#rule${ctx.ruleIndex}` : ''}${ctx.sequenceIndex != null ? `.sequence[${ctx.sequenceIndex}]` : ''}${ctx.choiceIndex != null ? `[${ctx.choiceIndex}]` : ''}`;
	checkUnknownKeys(
		action as Record<string, unknown>,
		ctx.choiceIndex === undefined ? AEM_PLAY_ACTION_KEYS : AEM_CHOICE_ACTION_KEYS,
		where,
		errors,
	);
	const ruleKey = ctx.ruleIndex != null ? buildRuleKey(ctx.file, ctx.eventName, ctx.ruleIndex) : null;
	if (action.audio_id === undefined || action.audio_id === null) {
		const hasFallback = ruleKey !== null && musicTransitionsWithFallback.has(ruleKey);
		if (!hasFallback) {
			errors.push(`Missing audio_id at ${where}`);
		}
	} else if (typeof action.audio_id === 'string') {
		if (!lookup.audioIds.has(action.audio_id)) {
			errors.push(`Unknown audio_id '${action.audio_id}' at ${where}`);
		}
	} else {
		errors.push(`Invalid audio_id type (${typeof action.audio_id}) at ${where}`);
	}

	if (action.modulation_preset !== undefined) {
		const value = action.modulation_preset;
		if (typeof value === 'string') {
			const preset = resolveDataPath(lookup, value);
			if (preset === undefined) {
				let hint = '';
				if (value.indexOf('.') === -1) {
					const matches: string[] = [];
					for (const key of lookup.dataQualifiedKeys) {
						if (key.endsWith(`.${value}`)) {
							matches.push(key);
						}
					}
					if (matches.length > 0) {
						hint = ` (did you mean ${matches.join(', ')}?)`;
					}
				}
				errors.push(`Unknown data record or key for modulation_preset '${value}' at ${where}${hint}`);
			} else {
				checkModulationParams(preset, `${where}.modulation_preset(${value})`, errors);
			}
		} else {
			errors.push(`Invalid modulation_preset type (${typeof value}) at ${where}`);
		}
	}
	if (action.modulation_params !== undefined) {
		if (action.modulation_preset !== undefined) {
			errors.push(`Ambiguous modulation at ${where}: provide either modulation_params or modulation_preset, not both`);
		}
		checkModulationParams(action.modulation_params, where, errors);
	}

	if (action.priority !== undefined && (typeof action.priority !== 'number' || action.priority < 0)) {
		errors.push(`Invalid priority '${action.priority}' at ${where}: expected number >= 0`);
	}
	if (action.cooldown_ms !== undefined && (typeof action.cooldown_ms !== 'number' || action.cooldown_ms < 0)) {
		errors.push(`Invalid cooldown_ms '${action.cooldown_ms}' at ${where}: expected number >= 0`);
	}
}

function validateActionSpec(
	action: unknown,
	file: string,
	eventName: string | undefined,
	ruleIndex: number,
	lookup: AemValidationLookup,
	errors: string[],
	warnings: string[],
	musicTransitionsWithFallback: Set<string>,
	sequenceIndex?: number,
): void {
	const where = `${file}${eventName ? `:${eventName}` : ''}#rule${ruleIndex}${sequenceIndex != null ? `.sequence[${sequenceIndex}]` : ''}`;
	if (!action) {
		errors.push(`Missing 'go' action at ${where}`);
		return;
	}
	if (typeof action !== 'object') {
		errors.push(`Invalid action at ${where}: expected object`);
		return;
	}
	const actionObject = action as Record<string, unknown>;
	let commandCount = 0;
	if (actionObject.stop !== undefined) commandCount += 1;
	if (actionObject.pause_music !== undefined) commandCount += 1;
	if (actionObject.resume_music !== undefined) commandCount += 1;
	if (actionObject.sequence !== undefined) commandCount += 1;
	if (actionObject.music_transition !== undefined) commandCount += 1;
	if (actionObject.one_of !== undefined) commandCount += 1;
	if (actionObject.audio_id !== undefined) commandCount += 1;
	let actionKeys = AEM_ACTION_KEYS;
	if (commandCount === 1) {
		if (actionObject.stop !== undefined) actionKeys = AEM_STOP_ACTION_KEYS;
		else if (actionObject.pause_music !== undefined) actionKeys = AEM_PAUSE_MUSIC_ACTION_KEYS;
		else if (actionObject.resume_music !== undefined) actionKeys = AEM_RESUME_MUSIC_ACTION_KEYS;
		else if (actionObject.sequence !== undefined) actionKeys = AEM_SEQUENCE_ACTION_KEYS;
		else if (actionObject.music_transition !== undefined) actionKeys = AEM_MUSIC_TRANSITION_ACTION_KEYS;
		else if (actionObject.one_of !== undefined) actionKeys = AEM_RANDOM_ACTION_KEYS;
		else actionKeys = AEM_PLAY_ACTION_KEYS;
	}
	checkUnknownKeys(actionObject, actionKeys, where, errors);
	if (commandCount !== 1) {
		errors.push(`Invalid action command at ${where}: expected exactly one of audio_id, stop, pause_music, resume_music, sequence, music_transition, one_of`);
	}
	const stop = actionObject.stop;
	if (stop !== undefined) {
		if (!stop || typeof stop !== 'object' || Array.isArray(stop)) {
			errors.push(`Invalid stop at ${where}: expected object`);
			return;
		}
		checkUnknownKeys(stop as Record<string, unknown>, AEM_STOP_KEYS, `${where}.stop`, errors);
		const channel = (stop as { channel?: unknown }).channel;
		if (channel !== undefined && (typeof channel !== 'string' || !AEM_CHANNEL_SET.has(channel))) {
			errors.push(`Invalid stop.channel '${channel}' at ${where}: expected one of ${Array.from(AEM_CHANNEL_SET).join(', ')}`);
		}
		const fadeMs = (stop as { fade_ms?: unknown }).fade_ms;
		if (fadeMs !== undefined && (typeof fadeMs !== 'number' || fadeMs < 0)) {
			errors.push(`Invalid stop.fade_ms '${fadeMs}' at ${where}: expected number >= 0`);
		}
		return;
	}
	const pauseMusic = actionObject.pause_music;
	if (pauseMusic !== undefined) {
		if (!pauseMusic || typeof pauseMusic !== 'object' || Array.isArray(pauseMusic)) {
			errors.push(`Invalid pause_music at ${where}: expected object`);
			return;
		}
		checkUnknownKeys(pauseMusic as Record<string, unknown>, AEM_EMPTY_ACTION_KEYS, `${where}.pause_music`, errors);
		return;
	}
	const resumeMusic = actionObject.resume_music;
	if (resumeMusic !== undefined) {
		if (!resumeMusic || typeof resumeMusic !== 'object' || Array.isArray(resumeMusic)) {
			errors.push(`Invalid resume_music at ${where}: expected object`);
			return;
		}
		checkUnknownKeys(resumeMusic as Record<string, unknown>, AEM_EMPTY_ACTION_KEYS, `${where}.resume_music`, errors);
		return;
	}
	const sequence = actionObject.sequence;
	if (sequence !== undefined) {
		if (!Array.isArray(sequence)) {
			errors.push(`Invalid sequence at ${where}: expected array`);
			return;
		}
		if (sequence.length === 0) {
			errors.push(`Invalid sequence at ${where}: expected at least one item`);
			return;
		}
		for (let index = 0; index < sequence.length; index += 1) {
			validateActionSpec(sequence[index], file, eventName, ruleIndex, lookup, errors, warnings, musicTransitionsWithFallback, index);
		}
		return;
	}
	const transition = (action as MusicTransitionSpec).music_transition;
	if (transition !== undefined) {
		if (!transition || typeof transition !== 'object' || Array.isArray(transition)) {
			errors.push(`Invalid music_transition at ${where}: expected object`);
			return;
		}
		checkUnknownKeys(transition as Record<string, unknown>, AEM_MUSIC_TRANSITION_KEYS, `${where}.music_transition`, errors);
		const sync = transition.sync;
		const ruleKey = buildRuleKey(file, eventName, ruleIndex);
		const stingerSync = sync as AudioStingerSpec;
		if (stingerSync && typeof stingerSync === 'object' && stingerSync.return_to !== undefined) {
			musicTransitionsWithFallback.add(ruleKey);
		}
		checkAction({ audio_id: transition.audio_id }, { file, eventName, ruleIndex, sequenceIndex }, lookup, errors, musicTransitionsWithFallback);
		if (transition.fade_ms !== undefined && (typeof transition.fade_ms !== 'number' || transition.fade_ms < 0)) {
			errors.push(`Invalid fade_ms at ${where}: must be >= 0`);
		}
		if (transition.crossfade_ms !== undefined && (typeof transition.crossfade_ms !== 'number' || transition.crossfade_ms < 0)) {
			errors.push(`Invalid crossfade_ms at ${where}: must be >= 0`);
		}
		if (transition.fade_ms !== undefined && transition.crossfade_ms !== undefined) {
			errors.push(`Ambiguous music_transition at ${where}: fade_ms and crossfade_ms cannot both be set`);
		}
		if (transition.start_at_loop_start !== undefined && typeof transition.start_at_loop_start !== 'boolean') {
			errors.push(`Invalid start_at_loop_start at ${where}: expected boolean`);
		}
		if (transition.start_fresh !== undefined && typeof transition.start_fresh !== 'boolean') {
			errors.push(`Invalid start_fresh at ${where}: expected boolean`);
		}
		if (transition.start_at_loop_start && transition.start_fresh) {
			errors.push(`Ambiguous music_transition at ${where}: start_at_loop_start and start_fresh cannot both be true`);
		}
		if (typeof sync === 'string') {
			if (!AEM_SYNC_MODE_SET.has(sync)) {
				errors.push(`Invalid music_transition sync '${sync}' at ${where}: expected one of ${Array.from(AEM_SYNC_MODE_SET).join(', ')}`);
			}
		} else if (sync && typeof sync === 'object' && !Array.isArray(sync)) {
			checkUnknownKeys(sync as Record<string, unknown>, AEM_STINGER_SYNC_KEYS, `${where}.music_transition.sync`, errors);
			const stinger = (sync as AudioStingerSpec).stinger;
			const hasStinger = stinger !== undefined;
			if (hasStinger) {
				const syncObject = sync as AudioStingerSpec;
				checkAction({ audio_id: syncObject.stinger }, { file, eventName, ruleIndex, sequenceIndex }, lookup, errors, musicTransitionsWithFallback);
				if (syncObject.return_to !== undefined) {
					checkAction({ audio_id: syncObject.return_to }, { file, eventName, ruleIndex, sequenceIndex }, lookup, errors, musicTransitionsWithFallback);
				}
				if (transition.audio_id !== undefined && syncObject.return_to !== undefined && syncObject.return_to !== transition.audio_id) {
					errors.push(`Ambiguous music_transition at ${where}: 'audio_id' (post-stinger target) conflicts with 'return_to' (two targets specified)`);
				} else if (transition.audio_id !== undefined && syncObject.return_to !== undefined) {
					warnings.push(`Redundant music_transition at ${where}: 'audio_id' and 'return_to' both target '${transition.audio_id}'. Consider removing one.`);
				}
			}
			else {
				errors.push(`Invalid music_transition at ${where}: sync object must specify stinger`);
			}
		} else if (sync !== undefined) {
			errors.push(`Invalid music_transition sync at ${where}: expected string or stinger object`);
		}
		return;
	}
	const oneOf = (action as AudioActionOneOfSpec).one_of;
	if (oneOf !== undefined) {
		if (!Array.isArray(oneOf)) {
			errors.push(`Invalid one_of at ${where}: expected array`);
			return;
		}
		if (oneOf.length === 0) {
			errors.push(`Invalid one_of at ${where}: expected at least one item`);
			return;
		}
		const pick = actionObject.pick;
		if (pick !== undefined && (typeof pick !== 'string' || !AEM_SELECTION_MODE_SET.has(pick))) {
			errors.push(`Invalid one_of pick '${String(pick)}' at ${where}: expected one of ${Array.from(AEM_SELECTION_MODE_SET).join(', ')}`);
		}
		if (actionObject.avoid_repeat !== undefined && typeof actionObject.avoid_repeat !== 'boolean') {
			errors.push(`Invalid avoid_repeat at ${where}: expected boolean`);
		}
		let hasExplicitWeight = false;
		let positiveWeightCount = 0;
		for (let index = 0; index < oneOf.length; index += 1) {
			const item = oneOf[index];
			if (item && typeof item === 'object') {
				checkAction(item, { file, eventName, ruleIndex, sequenceIndex, choiceIndex: index }, lookup, errors, musicTransitionsWithFallback);
				const weight = item.weight;
				if (weight === undefined) {
					positiveWeightCount += 1;
				} else {
					hasExplicitWeight = true;
					if (typeof weight !== 'number' || weight < 0) {
						errors.push(`Invalid weight '${weight}' at ${where}[${index}]: expected number >= 0`);
					} else if (weight > 0) {
						positiveWeightCount += 1;
					}
				}
				continue;
			}
			errors.push(`Invalid one_of item at ${where}[${index}]`);
		}
		if (pick === 'uniform' && hasExplicitWeight) {
			errors.push(`Invalid one_of at ${where}: weights are not used by uniform selection`);
		}
		const weighted = usesWeightedSelection(actionObject, oneOf as Array<Record<string, unknown>>);
		if (weighted && positiveWeightCount === 0) {
			errors.push(`Invalid weighted one_of at ${where}: expected at least one positive weight`);
		} else if (actionObject.avoid_repeat === true
			&& positiveWeightCount < 2) {
			errors.push(`Invalid avoid_repeat at ${where}: expected at least two selectable items`);
		}
		return;
	}
	checkAction(action as AudioAction, { file, eventName, ruleIndex, sequenceIndex }, lookup, errors, musicTransitionsWithFallback);
}

function validateRules(
	rules: AudioEventRule[],
	file: string,
	eventName: string | undefined,
	lookup: AemValidationLookup,
	errors: string[],
	warnings: string[],
	musicTransitionsWithFallback: Set<string>,
	requiresNaturalCompletion: boolean,
): void {
	const eventLabel = `${file}${eventName ? `:${eventName}` : ''}`;
	if (!Array.isArray(rules)) {
		errors.push(`Rules for ${eventLabel} must be an array.`);
		return;
	}
	if (rules.length === 0) {
		errors.push(`Rules for ${eventLabel} must contain at least one rule.`);
		return;
	}
	for (let index = 0; index < rules.length; index += 1) {
		const rule = rules[index];
		if (!rule || typeof rule !== 'object') {
			errors.push(`Rule ${index} for ${eventLabel} must be an object.`);
			continue;
		}
		checkUnknownKeys(rule as Record<string, unknown>, AEM_RULE_KEYS, `${eventLabel}#rule${index}`, errors);
		validateMatcher((rule as { when?: unknown }).when, `${eventLabel}#rule${index}.when`, errors);
		const actionErrorCount = errors.length;
		validateActionSpec(rule.go, file, eventName, index, lookup, errors, warnings, musicTransitionsWithFallback);
		if (requiresNaturalCompletion
			&& errors.length === actionErrorCount
			&& !actionHasCompletionBoundary(rule.go as Record<string, unknown>)) {
			errors.push(`Invalid on_finished at ${eventLabel}#rule${index}: the selected action has no physical completion boundary`);
		}
	}
}

function validateEventDefinition(
	eventDefinition: unknown,
	fileTag: string,
	eventName: string,
	lookup: AemValidationLookup,
	errors: string[],
	warnings: string[],
	musicTransitionsWithFallback: Set<string>,
): void {
	if (Array.isArray(eventDefinition)) {
		errors.push(`Event '${eventName ?? '<root>'}' in ${fileTag} must be an object with 'rules'.`);
		return;
	}
	if (!eventDefinition || typeof eventDefinition !== 'object') {
		errors.push(`Event '${eventName ?? '<root>'}' in ${fileTag} must be an object.`);
		return;
	}
	const eventObject = eventDefinition as Record<string, unknown>;
	validateEventMeta(eventObject, fileTag, eventName, errors);
	const onFinished = eventObject.on_finished;
	const hasNaturalCompletion = typeof onFinished === 'string' && onFinished.length > 0;
	if (onFinished !== undefined && !hasNaturalCompletion) {
		errors.push(`Invalid on_finished '${String(onFinished)}' at ${fileTag}:${eventName}: expected a non-empty event name`);
	}
	if (!Array.isArray(eventObject.rules)) {
		errors.push(`Event '${eventName ?? '<root>'}' in ${fileTag} is missing a 'rules' array.`);
		return;
	}
	validateRules(
		eventObject.rules as AudioEventRule[],
		fileTag,
		eventName,
		lookup,
		errors,
		warnings,
		musicTransitionsWithFallback,
		hasNaturalCompletion,
	);
}

export function validateAemDocument(doc: unknown, lookup: AemValidationLookup, fileTag: string): AemValidationResult {
	const errors: string[] = [];
	const warnings: string[] = [];
	const musicTransitionsWithFallback = new Set<string>();
	if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
		errors.push(`AEM document '${fileTag}' must be an object.`);
		return { errors, warnings };
	}
	const object = doc as Record<string, unknown>;
	checkUnknownKeys(object, AEM_DOCUMENT_KEYS, fileTag, errors);
	if (!object.events || typeof object.events !== 'object' || Array.isArray(object.events)) {
		errors.push(`AEM document '${fileTag}' has invalid events: expected object.`);
		return { errors, warnings };
	}
	const eventMap = object.events as Record<string, unknown>;
	const eventNames = Object.keys(eventMap);
	for (let index = 0; index < eventNames.length; index += 1) {
		const eventName = eventNames[index]!;
		validateEventDefinition(eventMap[eventName], fileTag, eventName, lookup, errors, warnings, musicTransitionsWithFallback);
	}
	return { errors, warnings };
}

export function assertValidAemDocument(doc: unknown, lookup: AemValidationLookup, fileTag: string): asserts doc is AemDocument {
	const result = validateAemDocument(doc, lookup, fileTag);
	if (result.warnings.length > 0) {
		for (let index = 0; index < result.warnings.length; index += 1) {
			console.warn(result.warnings[index]);
		}
	}
	if (result.errors.length === 0) {
		return;
	}
	const body = result.errors.map(error => ` - ${error}`).join('\n');
	throw new Error(`Audio Event Map validation failed:\n${body}`);
}
