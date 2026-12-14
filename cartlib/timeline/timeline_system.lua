-- Every playback belongs to one complete phase. External clocks are sampled
-- once before physics; late programs consume the same retained scalar delta.
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local tick_lane<const> = timeline_component._tick_lane
local timeline_clock_source<const> = require('cartlib/timeline/clock_source')
local clock<const> = require('cartlib/clock')
local component_work<const> = require('cartlib/world/component_work')
local tick_group<const> = require('cartlib/world/tick_group')
local world<const> = require('cartlib/world/world')

local timeline_system<const> = {}
local active_view<const> = component_work.active_view
local physical<const> = timeline_clock_source.physical
local gameplay_tick_view<const> = active_view(timeline_component, timeline_clock_source.gameplay)
local frame_tick_view<const> = active_view(timeline_component, timeline_clock_source.frame)
local platform_tick_view<const> = active_view(timeline_component, timeline_clock_source.platform)
local audio_tick_view<const> = active_view(timeline_component, timeline_clock_source.audio)
local physical_gameplay_tick_view<const> = active_view(timeline_component, physical[timeline_clock_source.gameplay])
local physical_frame_tick_view<const> = active_view(timeline_component, physical[timeline_clock_source.frame])
local physical_platform_tick_view<const> = active_view(timeline_component, physical[timeline_clock_source.platform])
local physical_audio_tick_view<const> = active_view(timeline_component, physical[timeline_clock_source.audio])
-- External clocks are sampled once per update in the physical frame tick.
local platform_sample
local platform_sample_revision
local audio_sample
local audio_sample_revision
local physical_platform_time
local physical_platform_space
local presentation_platform_time
local presentation_platform_space
local physical_audio_sample
local physical_audio_space
local presentation_audio_sample
local presentation_audio_space

function timeline_system.update_physical(delta_time)
	local revision<const> = world.update_revision()
	local components<const> = physical_gameplay_tick_view.components
	for index = 1, #components do
		local component<const> = components[index]
		tick_lane(component, component._physical_gameplay_tick_lane, delta_time, revision)
	end
end

function timeline_system.update(delta_time)
	local revision<const> = world.update_revision()
	local components<const> = gameplay_tick_view.components
	for index = 1, #components do
		local component<const> = components[index]
		tick_lane(component, component._gameplay_tick_lane, delta_time, revision)
	end
end

function timeline_system.update_frame_physical(delta_time)
	local revision<const> = world.update_revision()
	local components<const> = physical_frame_tick_view.components
	for index = 1, #components do
		local component<const> = components[index]
		tick_lane(component, component._physical_frame_tick_lane, delta_time, revision)
	end
	local space<const> = world.active_space()
	local platform<const> = physical_platform_tick_view.components
	local presentation_platform<const> = platform_tick_view.components
	platform_sample_revision = nil
	if #platform + #presentation_platform > 0 then
		platform_sample = clock.milliseconds()
		platform_sample_revision = revision
	end
	if #presentation_platform == 0 then presentation_platform_time = nil end
	if #platform == 0 then
		physical_platform_time = nil
	else
		local current<const> = platform_sample
		local previous<const> = physical_platform_time
		local previous_space<const> = physical_platform_space
		physical_platform_time = current
		physical_platform_space = space
		if previous ~= nil and previous_space == space and current ~= previous then
			local delta<const> = clock.elapsed_milliseconds(previous, current)
			for index = 1, #platform do
				local component<const> = platform[index]
				tick_lane(component, component._physical_platform_tick_lane, delta, revision)
			end
		end
	end
	local audio<const> = physical_audio_tick_view.components
	local presentation_audio<const> = audio_tick_view.components
	audio_sample_revision = nil
	if #audio + #presentation_audio > 0 then
		audio_sample = *sample_sequence
		audio_sample_revision = revision
	end
	if #presentation_audio == 0 then presentation_audio_sample = nil end
	if #audio == 0 then
		physical_audio_sample = nil
	else
		local current<const> = audio_sample
		local previous<const> = physical_audio_sample
		local previous_space<const> = physical_audio_space
		physical_audio_sample = current
		physical_audio_space = space
		if previous ~= nil and previous_space == space and current ~= previous then
			local delta<const> = apu.elapsed_milliseconds(previous, current)
			for index = 1, #audio do
				local component<const> = audio[index]
				tick_lane(component, component._physical_audio_tick_lane, delta, revision)
			end
		end
	end
end

function timeline_system.update_frame(delta_time)
	local revision<const> = world.update_revision()
	local components<const> = frame_tick_view.components
	for index = 1, #components do
		local component<const> = components[index]
		tick_lane(component, component._frame_tick_lane, delta_time, revision)
	end
	local space<const> = world.active_space()
	local platform<const> = platform_tick_view.components
	if #platform == 0 then
		presentation_platform_time = nil
	elseif platform_sample_revision == revision then
		local current<const> = platform_sample
		local previous<const> = presentation_platform_time
		local previous_space<const> = presentation_platform_space
		presentation_platform_time = current
		presentation_platform_space = space
		if previous ~= nil and previous_space == space and current ~= previous then
			local delta<const> = clock.elapsed_milliseconds(previous, current)
			for index = 1, #platform do
				local component<const> = platform[index]
				tick_lane(component, component._platform_tick_lane, delta, revision)
			end
		end
	end
	local audio<const> = audio_tick_view.components
	if #audio == 0 then
		presentation_audio_sample = nil
	elseif audio_sample_revision == revision then
		local current<const> = audio_sample
		local previous<const> = presentation_audio_sample
		local previous_space<const> = presentation_audio_space
		presentation_audio_sample = current
		presentation_audio_space = space
		if previous ~= nil and previous_space == space and current ~= previous then
			local delta<const> = apu.elapsed_milliseconds(previous, current)
			for index = 1, #audio do
				local component<const> = audio[index]
				tick_lane(component, component._audio_tick_lane, delta, revision)
			end
		end
	end
end

timeline_system.physical_gameplay_tick = {
	group = tick_group.prephysics, clock_source = clock.gameplay, update = timeline_system.update_physical,
}
timeline_system.physical_frame_tick = {
	group = tick_group.prephysics, clock_source = clock.frame, update = timeline_system.update_frame_physical,
}
timeline_system.gameplay_tick = {
	group = tick_group.animation, clock_source = clock.gameplay, update = timeline_system.update,
}
timeline_system.frame_tick = {
	group = tick_group.animation, clock_source = clock.frame, update = timeline_system.update_frame,
}

return timeline_system
