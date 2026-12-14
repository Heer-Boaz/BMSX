local rom<const> = require('bmsx/assets')
local world_object<const> = require('cartlib/world/world_object')
local sprite_component<const> = require('cartlib/component/sprite_component')
local scene_library<const> = require('cartlib/world/scene_library')
local scene<const> = require('scenes/title')
local fsm_library<const> = require('cartlib/fsm/library')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local prefab<const> = require('cartlib/world/prefab')
local timeline<const> = require('cartlib/timeline/timeline')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
require('constants')

local title_screen<const> = {}
title_screen.__index = title_screen
setmetatable(title_screen, { __index = world_object })

local sparkle_timeline_id<const> = 'title_screen.sparkle'
local start_timeline_id<const> = 'title_screen.start'

local title_exit_events<const> = {
	'intro',
	'room',
	'transition',
	'halo',
	'shrine',
	'item',
	'lithograph',
	'story',
	'epilogue',
	'end_demo',
	'victory_dance',
	'death',
	'seal_dissolution',
	'daemon_appearance',
}

local sparkle_sweep_sprite_ids<const> = {
	rom.image_tsf4_addr,
	rom.image_tsf5_addr,
	rom.image_tsf6_addr,
	rom.image_tsf7_addr,
}

local sparkle_sweep_start_x<const> = 0
local sparkle_sweep_y<const> = 0
local sparkle_sweep_stage_frames<const> = 7
local sparkle_sweep_step_x<const> = 2
local sparkle_burst_single<const> = { sprite_id = rom.image_tsf_burst_single_addr, x = 64, y = -8 }
local sparkle_burst_pair<const> = { sprite_id = rom.image_tsf_pair_addr, x = 62, y = -8 }

local sparkle_delay_frames<const> = 48
local sparkle_burst_single_frames<const> = 16
local sparkle_burst_pair_frames<const> = 32
local sparkle_burst_return_frames<const> = 16
local sparkle_tail_frames<const> = 120

local build_title_sparkle_frames<const> = function()
	local frames<const> = {}
	local add_hidden_frame<const> = function(phase, hold)
		frames[#frames + 1] = {
			value = {
				phase = phase,
				sparkle_sprite = {
					enabled = false,
				},
			},
			hold = hold,
		}
	end
	local add_single_frame<const> = function(phase, sprite_id, x, y, hold)
		frames[#frames + 1] = {
			value = {
				phase = phase,
				sparkle_sprite = {
					enabled = true,
					imgid = sprite_id,
					offset_x = x,
					offset_y = y,
				},
			},
			hold = hold,
		}
	end
	add_hidden_frame('delay', sparkle_delay_frames)
	for i = 1, #sparkle_sweep_sprite_ids do
		local x = sparkle_sweep_start_x + ((i - 1) * sparkle_sweep_stage_frames * sparkle_sweep_step_x)
		for _ = 1, sparkle_sweep_stage_frames do
			add_single_frame('sweep', sparkle_sweep_sprite_ids[i], x, sparkle_sweep_y, 1)
			x = x + sparkle_sweep_step_x
		end
	end
	add_single_frame('burst_single', sparkle_burst_single.sprite_id, sparkle_burst_single.x, sparkle_burst_single.y, sparkle_burst_single_frames)
	add_single_frame('burst_pair', sparkle_burst_pair.sprite_id, sparkle_burst_pair.x, sparkle_burst_pair.y, sparkle_burst_pair_frames)
	add_single_frame('burst_return', sparkle_burst_single.sprite_id, sparkle_burst_single.x, sparkle_burst_single.y, sparkle_burst_return_frames)
	add_hidden_frame('tail', sparkle_tail_frames)
	return timeline.build_frame_sequence(frames)
end

local apply_title_sparkle_frame<const> = function(self, frame)
	self.phase = frame.phase
	local sprite<const> = self.sparkle_sprite
	local sprite_frame<const> = frame.sparkle_sprite
	sprite:set_enabled(sprite_frame.enabled)
	if sprite_frame.enabled then
		sprite:set_imgid(sprite_frame.imgid)
		sprite:set_presentation_origin(sprite_frame.offset_x, sprite_frame.offset_y)
	end
end

local build_title_start_frames<const> = function()
	local frames<const> = {}
	for _ = 1, flow_title_start_blink_cycles do
		frames[#frames + 1] = {
			value = rom.image_title_screen_play_start_addr,
			hold = flow_title_start_blink_phase_frames,
		}
		frames[#frames + 1] = {
			value = rom.image_title_screen_play_start_blink_addr,
			hold = flow_title_start_blink_phase_frames,
		}
	end
	frames[#frames + 1] = {
		value = rom.image_title_screen_play_start_addr,
		hold = flow_title_start_blink_phase_frames,
	}
	frames[#frames + 1] = {
		value = rom.image_title_screen_play_start_blink_addr,
		hold = flow_title_start_blink_tail_frames,
	}
	return timeline.build_frame_sequence(frames)
end

function title_screen:ctor()
	self.presentation = scene_library.instantiate(scene.id)
	self.members = self.presentation.members
	self.sparkle_sprite = self.members.sparkle.sprite_component
	self.sparkle_sprite:set_enabled(false)
end

local build_title_listeners<const> = function(show_path)
	local on<const> = {
		['title'] = {
			emitter = 'd',
			go = show_path,
		},
	}
	for i = 1, #title_exit_events do
		local event_name<const> = title_exit_events[i]
		on[event_name] = {
			emitter = 'd',
			go = '/hidden',
		}
	end
	return on
end

local define_title_screen_fsm<const> = function()
	fsm_library.register('title_screen', {
		initial = 'hidden',
		listen = build_title_listeners('/idle'),
		states = {
			hidden = {},
			idle = {
				entering_state = function(self)
					self.members.background.sprite_component:set_imgid(rom.image_title_screen_addr)
				end,
				timelines = {
					[sparkle_timeline_id] = {
						def = {
							phase = 'presentation',
							frames = build_title_sparkle_frames(),
							playback_mode = 'once',
							apply = apply_title_sparkle_frame,
						},
						autoplay = true,
						stop_on_exit = true,
						play_options = {
							rewind = true,
							snap_to_start = true,
						},
					},
				},
				input_event_handlers = {
					{
						pattern = 'confirm[jp]',
						go = function(self)
							self.sparkle_sprite:set_enabled(false)
							self:emit('title_start')
							return '/starting'
						end,
					},
				},
			},
			starting = {
				timelines = {
					[start_timeline_id] = {
						target_path = { 'members', 'background', 'sprite_component' },
						def = {
							phase = 'presentation',
							frames = build_title_start_frames(),
							playback_mode = 'once',
							apply = sprite_component.set_imgid,
						},
						autoplay = true,
						stop_on_exit = true,
						play_options = {
							rewind = true,
							snap_to_start = true,
						},
						on_finished = function(self)
							self:emit('title_screen_done')
							return '/hidden'
						end,
					},
				},
			},
		},
	})
end

local register_title_screen_definition<const> = function()
	scene.register()
	prefab.define({
		def_id = 'title_screen',
		class = title_screen,
		components = { timeline_component.new, fsm_component.factory({ 'title_screen' }) },
		defaults = { player_index = 1 },
	})
end

return {
	define_title_screen_fsm = define_title_screen_fsm,
	register_title_screen_definition = register_title_screen_definition,
}
