local match_phase<const> = require('rules/match_phase')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local actor<const> = require('game/set_piece_actor')
local field<const> = require('game/field_restart').take
local slide<const> = require('content/announcements').slide
local restart_kind<const> = require('rules/restart_kind')

-- 17578: remember where the ball went OUT, not where it rolls to later.
-- The signed announcement follows the ROM controller, not the taker's kit.
local begin<const> = function(match)
	local ball<const> = match.ball
	local x<const>,y<const> = match.line_x,match.line_y
	local side<const> = 1-(ball.flags&1)
	local kind
	if ball.flags&32==0 then kind=restart_kind.throw_in
	elseif (x<0)==(side==1) then kind=restart_kind.goal_kick
	else kind=restart_kind.corner end
	local restart<const> = {kind=kind,side=side,x=x,y=y,age=0}
	if kind==restart_kind.corner then
		restart.quadrant=(x<0 and 1 or 0)+(y>0xe80 and 2 or 0)
		restart.x=x<0 and -0x1a80 or 0x1a80;restart.y=y>0xe80 and 0x1980 or 0x80
		match.stop_x,match.stop_y=restart.x,restart.y
	end
	stands.interruption()
	match:stop_for_restart(match_phase.ball_out,restart)
	if kind~=restart_kind.goal_kick then match.referee.state_machines:dispatch('ball_out') end
end

-- At +30 the controller interrupts task 08/09/0a; those actors issue on
-- their NEXT slot. Task 31 drops its caption AFTER the field slots at +124.
local advance<const> = function(match)
	local restart<const> = match.set_piece
	restart.age=restart.age+1
	if restart.age==30 then
		if restart.kind==restart_kind.throw_in then restart.y=restart.y>0xe80 and 0x1980 or 0x80 end
		match.stop_x,match.stop_y=restart.x,restart.y
		if restart.kind==restart_kind.goal_kick then
			restart.taker=match.teams[restart.side].goalkeeper
			restart.taker.state_machines:dispatch('goal_kick')
		else
			restart.taker=actor.pick(match,restart.side,restart.x,restart.y)
			restart.taker.set_task=coroutine.wrap(field)
		end
		for i=1,22 do
			local footballer<const> = match.players[i]
			if footballer~=restart.taker and not footballer.is_goalkeeper then footballer.place=1 end
		end
	end
	-- 23d7e..23dee issues the ROM caption cue when the sign has slid in.
	if restart.age==41 then sound.play(restart.kind==restart_kind.throw_in and 0x09 or (restart.kind==restart_kind.corner and 0x0a or 0x0c)) end
	if restart.age>=3 and restart.age<124 then match.score.caption=3+restart.kind;match.score.slide=-slide(restart.age-3)
	elseif restart.age==124 then match.score.caption=0 end
end

return {begin=begin,advance=advance}
