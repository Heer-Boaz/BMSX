local kind<const> = require('rules/restart_kind')
local flags<const> = require('rules/ball_flags')

-- Use the first crossing and the side that last played the ball.
local boundary<const> = function(x, ball_flags)
	local side<const> = 1 - (ball_flags & 1)
	if ball_flags & flags.past_goal_line == 0 then return kind.throw_in, side end
	if (x < 0) == (side == 1) then return kind.goal_kick, side end
	return kind.corner, side
end

-- 17dd6..17e78: four defenders at the edge of range, five closer in.
local wall_size<const> = function(distance)
	if distance > 0x1200 then return 0 end
	if distance > 0xe00 then return 4 end
	return 5
end

return {
	boundary = boundary, wall_size = wall_size,
	human_turns = 240, cpu_turns = 60,
	formation_turns = 300,
	long_kick = { half_angle = 80, range = 0xb00, speed = 44 },
	short_kick = { range = 0x400, speed = 32 },
}
