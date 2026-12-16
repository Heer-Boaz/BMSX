local timeline<const> = require('cartlib/timeline/timeline')
local kit<const> = require('content/footballer_poses')
local timing<const> = require('content/action_timing')
local art<const> = require('content/aerial_poses')

-- All directional kicks use one physical channel per footballer. Expand
-- the short strips once, not when a player receives the ball.
local clock<const> = require('cartlib/timeline/clock_source')
local apply<const> = require('actors/footballer/pose')
local strip<const> = function(first, durations, stride, publish)
	local ticks<const>: *u16 = durations
	local poses<const> = {}
	local index = 0
	while ticks[index] ~= 0 do
		poses[index + 1] = { value = first + index * stride, hold = ticks[index] }
		index = index + 1
	end
	local frames<const> = timeline.build_frame_sequence(poses)
	return {
		phase = 'physical', clock_source = clock.manual,
		frames = frames, params = stride, apply = publish or apply.ground,
	}
end

-- The final untimed drawing is held to landing. An airborne player
-- publishes the first height on takeoff and never publishes a negative one.
local flight<const> = function(poses, height, speed, reach, twisting, apply_pose)
	local heights<const>, frames<const> = {}, {}
	local index, elapsed = 1, 0
	while height + speed >= 0 do
		height, speed = height + speed, speed - 3
		heights[#heights + 1] = height
		local pose<const> = poses[index]
		frames[#frames + 1] = pose
		elapsed = elapsed + 1
		if elapsed == pose.ticks then index, elapsed = index + 1, 0 end
	end
	return {
		phase = 'physical', clock_source = clock.manual,
		frames = frames, apply = apply_pose or apply.flight,
		params = { heights = heights, reach = reach, twisting = twisting },
	}
end

-- Both orientations use identical timing. Lock the travel direction once
-- at state entry; retain the distinct artwork for each side.
local scissors<const> = function(west, east)
	local sequence<const> = {}
	for i = 1, #west do
		sequence[i] = { value = { [-16] = west[i].pose, [16] = east[i].pose }, hold = west[i].ticks }
	end
	return {
		phase = 'physical', clock_source = clock.manual,
		frames = timeline.build_frame_sequence(sequence), apply = apply.scissors,
	}
end

local running<const> = {}
for i = 1, #art.running_feint do
	local pose<const> = art.running_feint[i]
	running[i] = { value = pose.pose, hold = pose.ticks }
end

local clips<const> = {
	trap = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(8) }, -- C2D4
	running = {
		phase = 'physical', clock_source = clock.manual,
		frames = timeline.build_frame_sequence(running), apply = apply.run,
	},
	pass = strip(kit.pass, timing.pass, 8),
	shot = strip(kit.straight_kick, timing.straight_kick, 8),
	lost_boot = strip(kit.lost_boot, timing.restart_kick, 8, apply.restart),
	restart = strip(kit.pass, timing.restart_kick, 8, apply.restart),
	backheel_windup = strip(kit.backheel, timing.backheel_windup, 1, apply.heel),
	backheel_follow = strip(kit.backheel + 3, timing.backheel_follow, 1, apply.heel),
	short_windup = strip(kit.short_volley, timing.short_volley_windup, 4),
	short_follow = strip(kit.short_follow, timing.short_volley_follow, 4),
	long_windup = strip(kit.long_volley, timing.long_volley_windup, 4),
	long_follow = strip(kit.long_follow, timing.long_volley_follow, 4),
	falling_windup = strip(kit.falling_windup, timing.falling_windup, 8),
	falling_follow = strip(kit.falling_follow, timing.falling_follow, 8),
	get_up = strip(kit.get_up, timing.falling_get_up, 8),
	heel_windup = strip(kit.heel_volley, timing.heel_volley_windup, 1, apply.heel),
	heel_follow = strip(kit.heel_volley + 3, timing.heel_volley_follow, 1, apply.heel),
	knee_recovery = strip(kit.knee_recovery, timing.heel_volley_get_up, 8),
	overhead_windup = strip(kit.overhead_windup, timing.overhead_windup, 8),
	overhead_recovery = strip(kit.overhead_recovery, timing.overhead_get_up, 8),
	turning_windup = strip(kit.turning_volley, timing.turning_windup, 8),
	twisting_windup = strip(kit.twisting_volley, timing.twisting_windup, 4),
	chip = flight(art.chip, 0, 28, 0, false, apply.chip),
	chip_landing = { phase = 'physical', clock_source = clock.manual, frames = timeline.range(7) },
	header = flight(art.header, 0, 36, 0x80),
	falling = flight(art.falling, 0xc0, 0, 0x80),
	overhead = flight(art.overhead, 0x40, 16, 0x100),
	turning = flight(art.turning, 0, 32, 0x80),
	twisting = flight(art.twisting, 0, 36, 0x80, true),
	scissors_windup = scissors(art.scissors_west_windup, art.scissors_east_windup),
	scissors_follow = scissors(art.scissors_west_follow, art.scissors_east_follow),
}
return clips
