import { quoteLuaString } from '../../../../../toolchain/ts/lua/syntax/string_literal';
import { DEFAULT_NEW_LUA_RESOURCE_CONTENT } from '../../../../common/constants';
import type { EditorResourceCreationCommandId } from '../../../../common/commands';
import { workspaceSourceDirectoryAccepts, type WorkspaceSourceFileKind } from '../../../../workspace/source_files';

export type NewLuaSourceKind = 'animation' | 'sprite_animation' | 'empty' | 'action_effect' | 'progression' | 'input';
export type NewSourceKind = NewLuaSourceKind | 'aem';

const SOURCE_FILE_KINDS: Readonly<Record<NewSourceKind, WorkspaceSourceFileKind>> = {
	empty: 'lua', animation: 'lua', sprite_animation: 'lua', action_effect: 'lua', progression: 'lua', input: 'lua', aem: 'aem',
};

export function canCreateNewSourceInDirectory(kind: NewSourceKind, directory: string): boolean {
	return workspaceSourceDirectoryAccepts(directory, SOURCE_FILE_KINDS[kind]);
}

/** A valid child-path proposal relative to the chosen source directory, not a guessed admission probe. */
export function newSourceInitialName(kind: NewSourceKind, directory: string): string {
	switch (SOURCE_FILE_KINDS[kind]) {
		case 'lua': return '';
		case 'aem': return directory.length === 0 ? 'res/data/events.aem.yaml' : directory === 'res' ? 'data/events.aem.yaml' : 'events.aem.yaml';
	}
}

export const RESOURCE_CREATION_KINDS: Readonly<Record<EditorResourceCreationCommandId, NewSourceKind>> = {
	createResource: 'empty', 'aem.create': 'aem', 'animation.create': 'animation', 'animation.createSprite': 'sprite_animation',
	'progression.createProgram': 'progression', 'input.createBindings': 'input', 'behaviorLens.createEffect': 'action_effect',
};

export const NEW_AEM_SOURCE = { yaml: 'channels: {}\nevents: {}\n', json: '{"channels": {}, "events": {}}\n' } as const;

/** Starting source, not a second authoring format or a runtime default. Cart code owns installation. */
export function newLuaSource(kind: NewLuaSourceKind, relativePath: string): string {
	if (kind === 'empty') return DEFAULT_NEW_LUA_RESOURCE_CONTENT;
	if (kind === 'sprite_animation') return `local sprite_animation<const> = require('cartlib/component/sprite_animation_component')
-- Add image IDs, then install this factory in the cart-owned prefab.
return sprite_animation.factory({
	frames = {},
	frame_run = 1,
	loop = true,
})
`;
	if (kind === 'animation') return `-- Install this definition with the cart-owned timeline component.
return {
	frame_duration = 20,
	duration_ms = 1000,
	tracks = {},
}
`;
	if (kind === 'action_effect') return `local actioneffects<const> = require('cartlib/actioneffects')
local effect_id<const> = ${quoteLuaString(relativePath.slice(0, -4))}
actioneffects.register_effect(effect_id, {
\thandler = function(owner, payload)
\tend,
})
return effect_id
`;
	if (kind === 'progression') return `local progression<const> = require('cartlib/progression')
local definition<const> = {}
definition.program, definition.filters = progression.compile_program({
\trules = {},
\tfilters = {},
\thandlers = {},
})
-- Import this module and mount definition.program on the cart-owned context.
return definition
`;
	return `local input_component<const> = require('cartlib/input/actioneffect/actioneffect_component')
return input_component.factory({
\tprogram = {
\t\tbindings = {},
\t},
})
`;
}
