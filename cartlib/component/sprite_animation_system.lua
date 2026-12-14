local clock<const> = require('cartlib/clock')
local component_work<const> = require('cartlib/world/component_work')
local sprite_animation_component<const> = require('cartlib/component/sprite_animation_component')
local tick_group<const> = require('cartlib/world/tick_group')

local sprite_animation_system<const> = {}
local component_view<const> = component_work.active_view(sprite_animation_component, clock.gameplay)

function sprite_animation_system.update(delta_time)
	local components<const> = component_view.components
	for component_index = 1, #components do
		local component<const> = components[component_index]
		local elapsed<const> = component.elapsed_ms + delta_time
		local frame_duration<const> = component.frame_duration_ms
		-- Clock durations may be Float. The frame counter is an Integer, not a time.
		local elapsed_frames<const> = (elapsed // frame_duration) | 0
		if elapsed_frames == 0 then
			component.elapsed_ms = elapsed
		else
			component.elapsed_ms = elapsed - elapsed_frames * frame_duration
			local sequence<const> = component.sequence
			local frame_index = component.frame_index + elapsed_frames
			if frame_index > sequence.frame_count then
				if sequence.loop then
					frame_index = ((frame_index - 1) % sequence.frame_count) + 1
				else
					frame_index = sequence.frame_count
					component:deactivate()
				end
			end
			component.frame_index = frame_index
			local frames<const>: *word = sequence.frames
			component:set_imgid(frames[frame_index - 1])
		end
	end
end

sprite_animation_system.tick = {
	group = tick_group.animation,
	clock_source = clock.gameplay,
	update = sprite_animation_system.update,
}

return sprite_animation_system
