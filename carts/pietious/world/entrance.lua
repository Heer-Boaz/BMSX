local rom<const> = require('bmsx/assets')
local fsm_library<const> = require('cartlib/fsm/library')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local prefab<const> = require('cartlib/world/prefab')
local sprite_object<const> = require('cartlib/sprite')
local timeline<const> = require('cartlib/timeline/timeline')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
require('constants')

local world_entrance_sprite_ids<const> = {
	closed = rom.image_world_entrance_addr,
	opening_1 = rom.image_world_entrance_addr,
	opening_2 = rom.image_world_entrance_half_open_addr,
	opening_3 = rom.image_world_entrance_open_addr,
	open = rom.image_world_entrance_open_addr,
}

local opening_timeline_id<const> = 'world_entrance.opening'
local opening_half_event<const> = 'world_entrance.opening.half'
local opening_visual_event<const> = 'world_entrance.opening.visual'

local world_entrance<const> = {}
world_entrance.__index = world_entrance
setmetatable(world_entrance, { __index = sprite_object })

function world_entrance:set_entrance_state(entrance_state)
	self.entrance_state = entrance_state
	self.sprite_component:set_imgid(world_entrance_sprite_ids[entrance_state])
end

function world_entrance:mark_half_open()
	self:set_entrance_state('opening_2')
	self.castle:emit('world_entrance.opening_2', {
		target = self.target,
	})
end

function world_entrance:mark_visually_open()
	self:set_entrance_state('opening_3')
	self.castle:emit('world_entrance.opening_3', {
		target = self.target,
	})
end

function world_entrance:finish_opening()
	self.entrance_state = 'open'
	self.castle:emit('world_entrance.opened', {
		target = self.target,
	})
end

local define_world_entrance_fsm<const> = function()
	fsm_library.register('world_entrance', {
		initial = 'closed',
		states = {
			closed = {
				listen = {
					['world_entrance.open.request'] = {
						emitter = 'c',
						go = function(self, _state, event)
							if event.target == self.target then
								return '/opening'
							end
						end,
					},
				},
			},
			opening = {
				entering_state = function(self)
					self:set_entrance_state('opening_1')
				end,
				timelines = {
					[opening_timeline_id] = {
						def = {
							phase = 'physical',
							frames = timeline.range(world_entrance_open_phase_frames * 3),
							playback_mode = 'once',
							tracks = {
								{
									kind = 'event',
									keys = {
										{
											frame = world_entrance_open_phase_frames,
											event = opening_half_event,
											direction = 'forward',
										},
										{
											frame = world_entrance_open_phase_frames * 2,
											event = opening_visual_event,
											direction = 'forward',
										},
									},
								},
							},
						},
						autoplay = true,
						stop_on_exit = true,
						play_options = {
							rewind = true,
							snap_to_start = true,
						},
						on_finished = function(self)
							self:finish_opening()
							return '/open'
						end,
					},
				},
				listen = {
					[opening_half_event] = function(self)
						self:mark_half_open()
					end,
					[opening_visual_event] = function(self)
						self:mark_visually_open()
					end,
				},
			},
			open = {},
		},
	})
end

local register_world_entrance_definition<const> = function()
	prefab.define({
		def_id = 'world_entrance',
		class = world_entrance,
		components = { timeline_component.new, fsm_component.factory({ 'world_entrance' }) },
		defaults = {
			order = 22,
			imgid = world_entrance_sprite_ids.closed,
			target = nil,
			entrance_state = 'closed',
		},
	})
end

return {
	define_world_entrance_fsm = define_world_entrance_fsm,
	register_world_entrance_definition = register_world_entrance_definition,
}
