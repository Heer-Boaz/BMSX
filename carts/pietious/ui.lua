local rom<const> = require('bmsx/assets')
local world_object<const> = require('cartlib/world/world_object')
local fsm_library<const> = require('cartlib/fsm/library')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local image<const> = require('cartlib/gx/image')
local prefab<const> = require('cartlib/world/prefab')
local custom_visual_component<const> = require('cartlib/component/custom_visual_component')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local timeline<const> = require('cartlib/timeline/timeline')
local clamp<const> = require('cartlib/util/clamp')
local abs<const> = math.abs
require('constants')

local ui<const> = {}
ui.__index = ui
setmetatable(ui, { __index = world_object })
local hud_hidden_events<const> = {
	'intro',
	'story',
	'epilogue',
	'end_demo',
	'title',
}
local sources<const> = {
	header = rom.image_game_header_addr,
	health_stripe = rom.image_energybar_stripe_blue_addr,
	weapon_stripe = rom.image_energybar_stripe_red_addr,
	secondary_weapon = {
		pepernoot = rom.image_pepernoot_16_addr,
		spyglass = rom.image_spyglass_addr,
	},
}
local health_animation_timeline_id<const> = 'ui.tl.health'
local weapon_animation_timeline_id<const> = 'ui.tl.weapon'

local apply_health_frame<const> = function(target, frame, params)
	target.hud_health_level = params.from + params.direction * (frame // hud_health_anim_step_frames)
end

local apply_weapon_frame<const> = function(target, frame, params)
	target.hud_weapon_level = params.from + params.direction * (frame // hud_weapon_anim_step_frames)
end

local play_meter_animation<const> = function(self, timeline_id, playback, current, target, step_frames)
	if current == target then
		self.timelines:stop(timeline_id)
		return
	end
	local params<const> = playback.params
	params.from = current
	params.direction = target > current and 1 or -1
	playback.frame_count = abs(target - current) * step_frames + 1
	self.timelines:play(timeline_id, playback)
end

local draw_ui<const> = function(component, draw)
	local owner<const> = component.owner
	local player<const> = owner.player
	image.blit(sources.header, draw, 0, 0)
	for i = 0, (owner.hud_health_level - 1) do
		image.blit(sources.health_stripe, draw, hud_health_bar_x + i, hud_health_bar_y)
	end
	for i = 0, (owner.hud_weapon_level - 1) do
		image.blit(sources.weapon_stripe, draw, hud_weapon_bar_x + i, hud_weapon_bar_y)
	end
	local equipped_source<const> = sources.secondary_weapon[player.status.secondary_weapon]
	if equipped_source ~= nil then
		image.blit(equipped_source, draw, hud_equipped_item_x * room_tile_size, hud_equipped_item_y * room_tile_size)
	end
end

function ui:animate_health_change(_state, event)
	local target<const> = clamp(event.value // 1, 0, damage_max_health)
	if target == self.hud_health_target then
		return
	end
	self.hud_health_target = target
	play_meter_animation(
		self,
		health_animation_timeline_id,
		self.health_playback,
		self.hud_health_level,
		target,
		hud_health_anim_step_frames
	)
end

function ui:sync_health()
	self.timelines:stop(health_animation_timeline_id)
	local health<const> = clamp(self.player.status.health // 1, 0, damage_max_health)
	self.hud_health_level = health
	self.hud_health_target = health
end

function ui:animate_weapon_change(_state, event)
	local target<const> = clamp(event.value // 1, 0, hud_weapon_level)
	if target == self.hud_weapon_target then
		return
	end
	self.hud_weapon_target = target
	play_meter_animation(
		self,
		weapon_animation_timeline_id,
		self.weapon_playback,
		self.hud_weapon_level,
		target,
		hud_weapon_anim_step_frames
	)
end

function ui:ctor()
	self.health_playback = { snap_to_start = false, frame_count = 1, params = { from = 0, direction = 1 } }
	self.weapon_playback = { snap_to_start = false, frame_count = 1, params = { from = 0, direction = 1 } }
	self.visual = self:get_component(custom_visual_component)
	self.visual:set_draw_function(draw_ui)
	local player<const> = self.player
	local weapon<const> = clamp(player.status.weapon_level // 1, 0, hud_weapon_level)
	self.visual.visible = true
	self:sync_health()
	self.hud_weapon_level = weapon
	self.hud_weapon_target = weapon
end

function ui:show_hud()
	self.visual.visible = true
end

function ui:hide_hud()
	self.visual.visible = false
end

local define_ui_fsm<const> = function()
	local listeners<const> = {
		['room'] = {
			emitter = 'd',
			go = '/active',
		},
		['victory_dance'] = {
			emitter = 'd',
			go = '/active',
		},
		['player.health_changed'] = {
			emitter = 'pietolon',
			go = ui.animate_health_change,
		},
		['respawn'] = {
			emitter = 'pietolon',
			go = ui.sync_health,
		},
		['player.weapon_changed'] = {
			emitter = 'pietolon',
			go = ui.animate_weapon_change,
		},
	}
	for i = 1, #hud_hidden_events do
		listeners[hud_hidden_events[i]] = {
			emitter = 'd',
			go = '/hidden',
		}
	end
	fsm_library.register('ui', {
		initial = 'active',
		timelines = {
			[health_animation_timeline_id] = {
				def = {
					phase = 'presentation',
					frames = timeline.range(damage_max_health * hud_health_anim_step_frames + 1),
					playback_mode = 'once',
					apply = apply_health_frame,
				},
				autoplay = false,
			},
			[weapon_animation_timeline_id] = {
				def = {
					phase = 'presentation',
					frames = timeline.range(hud_weapon_level * hud_weapon_anim_step_frames + 1),
					playback_mode = 'once',
					apply = apply_weapon_frame,
				},
				autoplay = false,
			},
		},
		listen = listeners,
		states = {
			active = {
				entering_state = ui.show_hud,
			},
			hidden = {
				entering_state = ui.hide_hud,
			},
		},
	})
end

local register_ui_definition<const> = function()
	prefab.define({
		def_id = 'ui',
		class = ui,
		components = {
			function(owner) return custom_visual_component.new(owner, owner) end,
			timeline_component.new,
			fsm_component.factory({ 'ui' }),
		},
		defaults = {
			hud_health_level = hud_health_level,
			hud_health_target = hud_health_level,
			hud_weapon_level = hud_weapon_level,
			hud_weapon_target = hud_weapon_level,
		},
	})
end

return {
	ui = ui,
	define_ui_fsm = define_ui_fsm,
	register_ui_definition = register_ui_definition,
}
