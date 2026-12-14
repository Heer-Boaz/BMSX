local clock<const> = require('cartlib/clock')
local sprite_component<const> = require('cartlib/component/sprite_component')

local sprite_animation_component<const> = {}
sprite_animation_component.__index = sprite_animation_component
setmetatable(sprite_animation_component, { __index = sprite_component })

-- The definition owns the ordered ROM span and playback policy. Only the
-- active selection and clock belong to the sprite. Resolve beat lengths
-- after world cadence has been configured, never while building the prefab.
local select_sequence<const> = function(self, sequence)
	self.sequence = sequence
	self.frame_duration_ms = sequence.frame_duration_ms or (sequence.frame_run or 1) * clock.gameplay_delta_milliseconds()
	self.frame_index = 1
	self.elapsed_ms = 0
	local frames<const>: *word = sequence.frames
	self:set_imgid(frames[0])
end

function sprite_animation_component.factory(definition)
	return function(owner, configuration, id_local)
		local self<const>, input<const> = sprite_component.new(owner, configuration, id_local or definition.id_local, definition)
		setmetatable(self, sprite_animation_component)
		local animations<const> = definition.animations
		if animations then
			self.animations = animations
			self:set_animation(input.animation or definition.animation)
		else
			select_sequence(self, definition)
		end
		self:set_tick_clock_enabled(clock.gameplay, true)
		return self
	end
end

function sprite_animation_component:set_animation(name)
	if self.animation ~= name then
		self.animation = name
		select_sequence(self, self.animations[name])
	end
	return self
end

-- Positions the retained sequence once at an authored playback time. Looping
-- sequences wrap at their duration; one-shot callers provide a position inside
-- the authored sequence. The animation system can then continue from the
-- direct frame fields without a clock-mode branch in its update loop.
function sprite_animation_component:set_playback_position(time_ms)
	local frame_duration_ms<const> = self.frame_duration_ms
	local position_ms = time_ms
	if self.sequence.loop then
		position_ms = position_ms % (self.sequence.frame_count * frame_duration_ms)
	end
	local frame_index<const> = ((position_ms // frame_duration_ms) | 0) + 1
	self.frame_index = frame_index
	self.elapsed_ms = position_ms - (frame_index - 1) * frame_duration_ms
	local frames<const>: *word = self.sequence.frames
	self:set_imgid(frames[frame_index - 1])
	return self
end

-- Activation restarts the animation and admits this visual to both the
-- retained render set and gameplay animation lane. Deactivation removes it
-- from both sets; there is no dormant render entry or per-frame playing test.
function sprite_animation_component:activate()
	self.frame_index = 1
	self.elapsed_ms = 0
	local frames<const>: *word = self.sequence.frames
	self:set_imgid(frames[0])
	self:set_enabled(true)
end

function sprite_animation_component:deactivate()
	self:set_enabled(false)
end

return sprite_animation_component
