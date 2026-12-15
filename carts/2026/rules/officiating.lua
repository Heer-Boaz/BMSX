local roster<const> = require('services/roster')
local pitch<const> = require('rules/pitch')
local ball_flags<const> = require('rules/ball_flags')
local geo<const> = require('game/geometry')

-- 2071a: a foul needs both an on-screen challenger and a referee who
-- sees the incident in his forward half of the field of view.
local sight_range<const>, half_view<const> = 0x4c0, 64
local visible_foul<const> = function(match, referee, challenger)
	if not match:has_tag('live_play') or match.ball.flags & ball_flags.powered ~= 0 then return end
	if challenger.is_goalkeeper or match.teams[challenger.side].ref_exempt then return end
	if ((challenger.screen_x + 176) & 65535) >= 352 or ((challenger.screen_y + 32) & 65535) >= 480 then return end
	local dx<const> = challenger.x - referee.x // 65536
	local dy<const> = challenger.y - referee.y // 65536
	if ((dx + sight_range) & 65535) >= 2 * sight_range or ((dy + sight_range) & 65535) >= 2 * sight_range then return end
	local heading<const> = geo.polar(dx, dy)
	if ((heading - referee.facing + half_view) & 255) < 2 * half_view then return heading end
end

local spot<const> = function(offender, opponent)
	local x<const> = (offender.x + opponent.x) // 2
	local y<const> = (offender.y + opponent.y) // 2
	return math.max(-0x1900, math.min(0x1900, x)), math.max(0x200, math.min(0x1800, y))
end

-- 20842..20870. Both sides contribute to one match tally. Only
-- C53E (a hard landing) consumes the decision; other fouls still count.
local injury_due<const> = function(match,victim)
	local x<const> = match.stop_x
	if x< -0x1200 or x>=0x1200 or match.teams[victim.side].outfield_count<=roster.minimum_outfield then return false end
	match.injury_fouls=(match.injury_fouls+1)&65535
	return match.injury_fouls>=20
end

-- 1aec0/1af34: dismissals follow controller fouls, not two yellows
-- on one player. CPU teams use the team tally.
local send_off_at<const> = { [3] = true, [6] = true, [9] = true }

local dismiss<const> = function(team, tally)
	return team.outfield_count > roster.minimum_outfield and send_off_at[tally] == true
end

-- 17da2: a foul in the defending team's box. The far boundaries are open.
local penalty<const> = function(restart)
	local x<const> = restart.side == 0 and -restart.x or restart.x
	return x >= pitch.penalty_front and x < pitch.goal_line
		and restart.y >= pitch.penalty_near and restart.y < pitch.penalty_far
end

return { injury_due = injury_due, visible_foul = visible_foul, spot = spot, dismiss = dismiss, penalty = penalty }
