local match_phase<const> = require('rules/match_phase')
local control<const> = require('game/controls')
local stands<const> = require('game/stands')
local card<const> = require('game/card_scene')
local free<const> = require('game/free_kick')
local camera<const> = require('video/camera')
local relations<const> = require('game/relations')
local geo<const> = require('game/geometry')
local formation_home<const> = require('game/celebration_motion').home
local set<const> = require('game/set_piece_actor')
local slide<const> = require('content/announcements').slide
local pk<const> = require('game/penalties')

-- 1aec0/1af34: dismissals follow controller fouls, not two yellows
-- on one player. CPU teams use the team tally.
local decide<const> = function(match,restart)
	local offender<const> = restart.offender
	local team<const> = match.teams[offender.side]
	offender.fouls=(offender.fouls+1)&255;team.fouls=(team.fouls+1)&255
	local tally=team.fouls
	if restart.officiated then restart.officiated.fouls=(restart.officiated.fouls+1)&255;tally=restart.officiated.fouls end
	restart.red=team.dismissals<4 and (tally==3 or tally==6 or tally==9)
end

-- The foul controller is independent of the ball and of task 28 (the
-- referee). The box test at 17da2 is signed by the DEFENDING team.
local advance<const> = function(match)
	local restart<const> = match.set_piece
	if restart.restart then return end
	if not restart.presentation then
		if not relations.available(restart.offender) then return end
		decide(match,restart)
		card.begin(match,restart)
	elseif card.advance(match,restart) then
		restart.closeup=false
		match.referee.state_machines:dispatch('restart_ready')
		stands.interruption() -- 17d32, after the referee releases the players
		local x<const> = restart.side==0 and -restart.x or restart.x
		if x>=0x1200 and x<0x1a00 and restart.y>=0x580 and restart.y<0x1580 then
			match.tracking.lock=nil;match.phase=match_phase.regulation_penalty
			match.score.caption=0;pk.begin(match,restart.side)
		else free.begin(match,restart) end
	end
end
-- 193aa/19444: a scored regulation penalty has its own centre
-- restart, not another shootout attempt or the ordinary goal celebration.
local penalty<const> = function(match,keys)
	local restart<const>,ball<const> = match.set_piece,match.ball
	if restart.kickoff then
		local n<const> = restart.kickoff
		if n>=64 and n<185 then
			match.score.caption=2;match.score.slide=(restart.side==0 and 1 or -1)*slide(n-64)
		end
		if n==185 then set.whistle(match);match.referee.busy=false
		else restart.kickoff=n+1 end
		return
	end
	local p<const> = match.shootout
	local outcome<const> = pk.advance(match,keys,(match.field_clock+match.tick)&65535)
	if p.resolved==3 and p.after==0 then
		local s<const> = match.score
		s.side=restart.side;s.goals[restart.side]=(s.goals[restart.side]+1)&65535
		if p.taker then p.taker.goals=p.taker.goals+1;p.taker.total=p.taker.total+1 end
	end
	if outcome==0 then return end
	match.shootout=nil;match.score.caption=0
	local tracking<const> = match.tracking
	tracking.angle,tracking.height,tracking.focal=128,120,344;camera.latch(tracking)
	tracking.offset_x,tracking.offset_y,tracking.locked=0,0,false;match.referee.busy=false
	if match.owner then match.owner.has_ball=false end
	ball.speed,ball.vz,ball.vx,ball.vy,ball.old_speed=0,0,0,0,0
	ball.flags=ball.flags&0xe400;ball.parked=false
	if outcome==3 then
		ball.x,ball.y,ball.z=0,0xe80<<16,0
		match.scroll_x,match.scroll_y=0,160;tracking.lock=ball;restart.kickoff=1
		for i=1,22 do
			local footballer<const> = match.players[i]
			if not footballer.is_goalkeeper then
				footballer.x,footballer.y=formation_home(match,footballer);footballer.facing=geo.polar(-footballer.x,0xe80-footballer.y)
				footballer.target=footballer.facing;footballer.task=0;footballer.place=0;footballer.has_ball=false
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
		match.stop_x,match.stop_y=goalkeeper.x,goalkeeper.y;match.phase=match_phase.keeper_possession;match.set_piece=nil
		for i=1,22 do
			local footballer<const> = match.players[i]
			if not footballer.is_goalkeeper then footballer.place=1 end
		end
	end
end
return {advance=advance,penalty=penalty}
