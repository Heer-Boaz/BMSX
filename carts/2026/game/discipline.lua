local views<const> = require('content/field_views')
local rules<const> = require('rules/officiating')
local control<const> = require('game/controls')
local stands<const> = require('game/stands')
local free<const> = require('game/free_kick')
local camera<const> = require('video/camera')
local relations<const> = require('game/relations')
local geo<const> = require('game/geometry')
local formation_home<const> = require('game/celebration_motion').home
local pk<const> = require('game/penalties')

-- d0c6: the first two records have fixed kickoff jobs. Dismiss their
-- player, NOT the kickoff job: move a surviving player's record there.
local dismiss<const> = function(match,offender)
	local team<const> = match.teams[offender.side]
	team.dismissals = team.dismissals + 1
	local gone=offender
	if offender.slot<2 then
		for i=offender.side*11+3,offender.side*11+10 do
			local p<const> = match.players[i]
			if not p.sent_off then gone=p;break end
		end
		offender.x,offender.y,offender.kit=gone.x,gone.y,gone.kit;offender.captain=nil
		-- d108 replaces the formation role, not the goal/foul bytes at +18/+19.
		offender.role,offender.lanes,offender.receivers=gone.role,gone.lanes,gone.receivers
	end
	-- The vacated slot may still be playing its last protest. Exit its
	-- assignment before removing it from the field update order.
	gone.state_machines:dispatch('sent_off')
	for i=1,22 do
		local p<const> = match.players[i]
		if p.receiver==gone then p.receiver=nil end
	end
	if gone.control then
		for i=offender.side*11+1,offender.side*11+10 do
			local next<const> = match.players[i]
			if not next.control and not next.sent_off then control.assign(gone.control,next);break end
		end
	end
end

local decide<const> = function(match, restart)
	local offender<const> = restart.offender
	local team<const> = match.teams[offender.side]
	offender.fouls = (offender.fouls + 1) & 255
	team.fouls = (team.fouls + 1) & 255
	local controller<const> = restart.officiated
	if controller then controller.fouls = (controller.fouls + 1) & 255 end
	restart.red = rules.dismiss(team, controller and controller.fouls or team.fouls)
end

local restart_play<const> = function(match)
	match.referee.state_machines:dispatch('restart_ready')
	stands.interruption()
	if rules.penalty(match.set_piece) then
		match.flow:transition_to('/regulation_penalty')
	else
		free.begin(match, match.set_piece)
	end
end

-- 193aa/19444: a scored regulation penalty has its own centre
-- restart, not another shootout attempt or the ordinary goal celebration.
local penalty<const> = function(match)
	local restart<const>,ball<const> = match.set_piece,match.ball
	if not pk.advance(match) then return end
	local outcome<const> = match.shootout.resolved
	match.shootout=nil;match.score.caption=0
	local tracking<const> = match.tracking
	tracking.angle, tracking.height, tracking.focal = views.play.angle, views.play.height, views.play.focal
	camera.latch(tracking)
	tracking.offset_x,tracking.offset_y,tracking.locked=0,0,false;match.referee.busy=false
	if match.owner then match.owner.has_ball=false end
	ball.speed,ball.vz,ball.vx,ball.vy,ball.old_speed=0,0,0,0,0
	ball.flags=ball.flags&0xe400;ball.parked=false
	if outcome==pk.scored then
		ball.x,ball.y,ball.z=0,0xe80<<16,0
		match.scroll_x,match.scroll_y=0,160;tracking.lock=ball
		match.flow:transition_to('/penalty_kickoff')
		for i=1,22 do
			local footballer<const> = match.players[i]
			if not footballer.is_goalkeeper then
				footballer.x,footballer.y=formation_home(match,footballer);footballer.facing=geo.polar(-footballer.x,0xe80-footballer.y)
				footballer.target=footballer.facing;footballer.place=0;footballer.has_ball=false
				footballer.state_machines:dispatch('leave_position')
				footballer:stand(((footballer.facing+16)&255)>>5)
			end
			footballer.scale,footballer.screen_x,footballer.screen_y=camera.project(match,footballer.x,footballer.y,0)
		end
		relations.rank(match,match.ranks,0,0xe80,true);control.claim(match,match.ranks[1-restart.side][1])
	else
		-- 19186..191ec: the defending keeper receives the ball in hand.
		local goalkeeper<const> = match.teams[1-restart.side].goalkeeper
		goalkeeper:receive_missed_penalty(match)
		control.claim(match,goalkeeper)
		match.tracking.lock=goalkeeper;match.scroll_x,match.scroll_y=goalkeeper.x//16,160
		match.stop_x,match.stop_y=goalkeeper.x,goalkeeper.y;match.flow:transition_to('/keeper_possession');match.set_piece=nil
		for i=1,22 do
			local footballer<const> = match.players[i]
			if not footballer.is_goalkeeper then footballer.place=1 end
		end
	end
end
return {decide=decide, dismiss=dismiss, restart_play=restart_play, penalty=penalty}
