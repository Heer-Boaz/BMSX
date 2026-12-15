local views<const> = require('content/field_views')
local pitch<const> = require('rules/pitch')
local control<const> = require('game/controls')
local stands<const> = require('game/stands')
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
	if restart.taker then return end
	if not restart.director then
		if not relations.available(restart.offender) then return end
		decide(match,restart)
		restart.director = match.state_machines:get_machine('card_scene')
		match.state_machines:dispatch('issue_card')
		return
	end
	restart.director:update()
	if restart.director.current_id == 'idle' then
		match.referee.state_machines:dispatch('restart_ready')
		stands.interruption(match) -- 17d32, after the referee releases the players
		local x<const> = restart.side==0 and -restart.x or restart.x
		if x>=0x1200 and x<pitch.goal_line and restart.y>=0x580 and restart.y<0x1580 then
			match.flow:transition_to('/regulation_penalty')
		else free.begin(match,restart) end
	end
end
-- 193aa/19444: a scored regulation penalty has its own centre
-- restart, not another shootout attempt or the ordinary goal celebration.
local penalty<const> = function(match)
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
		match.scroll_x,match.scroll_y=0,160;tracking.lock=ball;restart.kickoff=1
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
return {advance=advance,penalty=penalty}
