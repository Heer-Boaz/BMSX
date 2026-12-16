local set<const> = require('game/set_piece_actor')
local rules<const> = require('rules/officiating')
local control<const> = require('game/controls')
local stands<const> = require('game/stands')
local free<const> = require('game/free_kick')
local camera<const> = require('video/camera')
local touchline<const> = require('game/touchline')
local relations<const> = require('game/relations')
local formation_home<const> = require('game/formation').home
local pk<const> = require('game/penalties')

local decide<const> = function(match, restart)
	local offender<const> = restart.offender
	local team<const> = match.teams[offender.side]
	offender.fouls = (offender.fouls + 1) & 255
	local record<const> = restart.officiated
	record.fouls = (record.fouls + 1) & 255
	restart.red = rules.dismiss(team, record.fouls)
end

local restart_play<const> = function(match)
	stands.interruption()
	if rules.penalty(match.set_piece) then
		match.referee.state_machines:dispatch('restart_ready')
		return '/penalty_handoff'
	end
	free.begin(match, match.set_piece)
	return '/idle'
end

-- 193aa/19444: a scored regulation penalty has its own centre
-- restart, not another shootout attempt or the ordinary goal celebration.
local penalty<const> = function(match)
	local restart<const>,ball<const> = match.set_piece,match.ball
	if not pk.advance(match) then return end
	local outcome<const> = match.shootout.resolved
	match.shootout=nil;match.score.caption=0
	local tracking<const> = match.tracking
	-- 192A8 / 193AA: restart the field pan, not the lens.
	tracking.subject,tracking.delay=nil,0
	camera.cut(match,0,224)
	touchline.reset(match)
	tracking.offset_x,tracking.offset_y,tracking.locked=0,0,false
	if match.owner then match.owner.has_ball=false end
	ball.speed,ball.vz,ball.vx,ball.vy,ball.old_speed=0,0,0,0,0
	ball.flags=ball.flags&0xe400;ball.parked=false
	if outcome==pk.scored and match.teams[1-restart.side].outfield_count>0 then
		-- The camera and keepers see the shot before the centre spot.
		tracking.lock=ball
		camera.follow(match)
		match.flow:transition_to('/penalty_kickoff')
		match.referee.state_machines:dispatch('line_up')
		for side=0,1 do
			local first<const> = side*11+1
			for i=first,first+9 do
				local player<const> = match.players[i]
				if not player.sent_off then
					player.state_machines:dispatch('penalty_lineup')
					camera.publish_actor(match,player)
				end
			end
			local keeper<const> = match.teams[side].goalkeeper
			keeper:place_for_restart(formation_home(match,keeper))
			keeper.state_machines:dispatch('kickoff')
			camera.publish_actor(match,keeper)
		end
		ball.x,ball.y,ball.z=0,0xe80<<16,0
		relations.rank(match,match.ranks,0,0xe80,true);control.claim(match,match.ranks[1-restart.side][1])
	else
		-- 192A8 / DC74: reload the last kickoff formation. Unlike a
		-- scored kick the players immediately run to their service marks.
		match.referee.state_machines:dispatch('keeper_restart')
		set.restart_in_hand(match, 1-restart.side)
		for i=1,22 do
			local player<const> = match.players[i]
			if player.sent_off then goto next_player end
			if player~=match.owner then
				if player.is_goalkeeper then
					player:place_for_restart(formation_home(match,player))
					player.state_machines:dispatch('kickoff')
				else
					player.x,player.y=formation_home(match,player)
					player.z,player.draw_z=0,0
				end
			end
			camera.publish_actor(match,player)
			::next_player::
		end
		match.owner:publish_pose()
		relations.rank(match,match.ranks,ball.x//65536,ball.y//65536,true)
		match.flow:transition_to('/penalty_service')
	end
end
return {decide=decide, restart_play=restart_play, penalty=penalty}
