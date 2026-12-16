local routines<const> = require('content/goal_routines')
local reactions<const> = require('content/coach_reactions')
local s16<const> = require('game/words').signed16

-- 24ac6: a last-minute winner takes precedence over the normal rotation.
-- Selection uses the field clock at the goal, never the end of the shot.
local rotation<const> = {
	routines.slide, routines.solo, routines.quartet,
	routines.jumping, routines.running, routines.lineup,
}
local choose<const> = function(score, tick)
	if score.own_goal then return routines.own_goal end
	local lead<const> = s16(score.goals[score.side] - score.goals[1 - score.side])
	if lead == 1 and score.minutes == 0 and score.seconds <= 30 then return routines.late_lead end
	return rotation[1 + (tick & 65535) % #rotation]
end

-- Both the touchline and close-up use the same reaction to the new score.
local coach<const> = function(score, side)
	local lead<const> = s16(score.goals[side] - score.goals[1 - side])
	if side == score.side then return lead <= 1 and reactions.goal or reactions.celebrate end
	if lead > 0 or lead < -2 then return reactions.concede end
	return lead == -2 and reactions.two_down or reactions.disappointed
end

-- 2404C–240BC: expressions for scoring and conceding captains respectively.
local captains<const> = function(score)
	local lead<const> = s16(score.goals[score.side] - score.goals[1 - score.side])
	if lead < 0 then return 'win', 'idle' end
	if lead == 0 then return 'cheer', 'idle' end
	if lead == 1 then return 'win', 'knockdown' end
	return 'cheer', 'loss'
end

return { choose = choose, coach = coach, captains = captains }
