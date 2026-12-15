local ball_flags<const> = require('rules/ball_flags')
local match_phase<const> = require('rules/match_phase')
local stands<const> = require('game/stands')
local actor<const> = require('game/set_piece_actor')
local signs<const> = require('content/restart_presentation').restarts
local restart_kind<const> = require('rules/restart_kind')

-- 17578: remember where the ball went OUT, not where it rolls to later.
-- The signed announcement follows the ROM controller, not the taker's kit.
local begin<const> = function(match)
	local ball<const> = match.ball
	local x<const>,y<const> = match.line_x,match.line_y
	local side<const> = 1-(ball.flags&1)
	local kind
	if ball.flags&ball_flags.past_goal_line==0 then kind=restart_kind.throw_in
	elseif (x<0)==(side==1) then kind=restart_kind.goal_kick
	else kind=restart_kind.corner end
	local restart<const> = {kind=kind,side=side,x=x,y=y}
	if kind==restart_kind.corner then
		restart.quadrant=(x<0 and 1 or 0)+(y>0xe80 and 2 or 0)
		restart.x=x<0 and -0x1a80 or 0x1a80;restart.y=y>0xe80 and 0x1980 or 0x80
		match.stop_x,match.stop_y=restart.x,restart.y
	end
	stands.interruption()
	match:stop_for_restart(match_phase.ball_out,restart)
	restart.presentation = match.timelines:play('restart_sign', signs[kind])
	if kind~=restart_kind.goal_kick then match.referee.state_machines:dispatch('ball_out') end
end

local appoint<const> = function(match)
	local restart<const> = match.set_piece
	if restart.kind==restart_kind.throw_in then restart.y=restart.y>0xe80 and 0x1980 or 0x80 end
	match.stop_x,match.stop_y=restart.x,restart.y
	if restart.kind==restart_kind.goal_kick then
		restart.taker=match.teams[restart.side].goalkeeper
		restart.taker.state_machines:dispatch('goal_kick')
	else
		restart.taker=actor.pick(match,restart.side,restart.x,restart.y)
		restart.taker.state_machines:dispatch('take_restart')
	end
	for i=1,22 do
		local footballer<const> = match.players[i]
		if footballer~=restart.taker and not footballer.is_goalkeeper then footballer.place=1 end
	end
end

-- Task 31 drops the caption after the field slots. The taker sees
-- completion on the next turn, even when already standing at the spot.
local advance<const> = function(match)
	local clip<const> = match.set_piece.presentation
	if not clip.ended and match.timelines:advance(clip.id).ended then
		match.score.caption=0
	end
end

return {begin=begin,appoint=appoint,advance=advance}
