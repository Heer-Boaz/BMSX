local cues<const> = require('audio/field_cues')
local match_phase<const> = require('rules/match_phase')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local player<const> = require('game/player')
local switches<const> = require('game/credit')
local ball_physics<const> = require('game/ball')
local relations<const> = require('game/relations')
local field_task<const> = require('game/field_task')
local keeper<const> = require('game/keeper')
local service<const> = require('game/keeper_service')
local effects<const> = require('game/field_effects')
local special<const> = require('game/special_shot')
local special_keeper<const> = require('game/special_keeper')
local set_piece<const> = require('game/set_piece')
local goal_line<const> = require('game/goal_line')
local touchline<const> = require('game/touchline')
local discipline<const> = require('game/discipline')
local referee<const> = require('game/referee')
local score<const> = require('game/score')
local restart<const> = require('game/goal_restart')
local finish<const> = require('game/full_time')
local net<const> = require('game/goal_net')
local camera<const> = require('video/camera')

local controls<const> = require('game/controls')
local teams<const> = require('game/teams')
local random<const> = require('game/random').advance

local new<const> = function(cup,away,round,difficulty,turf,rng,field_clock)
	local pair<const> = {[0]=teams.select(cup.side==0 and cup.country or away,0,difficulty),teams.select(cup.side==1 and cup.country or away,1,difficulty)}
	local match<const> = {tick=-69,field_clock=field_clock,stand_zone=-1,credits=0,keys=0,players={},ball=ball_physics.new(),score=score.new(),net=net.new(),owner=nil,roster_revision=0,phase=match_phase.field_entry,line_pending=false,stop_x=0,stop_y=0,
		scroll_x=0,scroll_y=160,spectators=0,crowd_frame=0,cheer=-1,tracking=camera.new(),ranks={[0]={},[1]={}},landing={[0]={},[1]={}},rank_dist={},pass_cursor={[0]=0,[1]=0},history=0,
		bench=touchline.new(),goal_line=goal_line.new(),ref=referee.new(),cup=cup,teams=pair,turf=turf,rng=rng,round=round,difficulty=difficulty,skill=0,chroma=0,foot_sound_phase=0}
	for side=0,1 do
		match.score.panels[side].coach=pair[side].coach
		for i=0,9 do
			match.players[side*11+i+1]=player.new(pair[side],side,i)
		end
		match.players[side*11+11]=keeper.new(pair[side],side,match.difficulty)
	end
	for i=1,22 do
		local footballer<const> = match.players[i]
		if footballer.slot~=10 then footballer.work_mark=match.players[(1-footballer.side)*11+1] end
		footballer.scale,footballer.screen_x,footballer.screen_y=camera.project(match,footballer.x,footballer.y,footballer.draw_z)
	end
	cup.pads[0].actor=nil;cup.pads[1].actor=nil
	for port=0,1 do
		local p<const> = cup.pads[port]
		p.captain=nil;p.stage=0;p.goals=0;p.fouls=0
		if p.side>=0 then controls.attach(match,p,p.side) end
	end
	if cup.pads[0].actor and cup.pads[1].actor then match.score.minutes=3;match.score.seconds=0 end
	return match
end

-- 81ea: unsigned word boxes, in slot order. First the opposition if the
-- ball is held; for a loose ball, team one then team two as at 7aee.
local contact<const> = function(match,first,count)
	local ball<const> = match.ball
	local hx,hy=0x68,0x58
	if ball.flags&0x8000~=0 then hx,hy=40,32
	elseif ball.speed>40 then hx,hy=64,48 end
	local x<const>,y<const>,z<const> = ball.x//65536,ball.y//65536,ball.z//65536
	local actors<const>,width<const>,height<const> = match.players,2*hx+1,2*hy+1
	for index=first,first+count-1 do
		local footballer<const> = actors[index]
		if ((x-footballer.x+hx)&65535)<width and ((y-footballer.y+hy)&65535)<height and ((z-footballer.z)&65535)<0x1c0 then
			-- 8210 checks the busy bit only of possible contacts. A
			-- keeper already committed to the jump/parry is unavailable.
			local available<const> = footballer.slot==10 and (footballer.mode==0 or footballer.mode==1 or footballer.mode==5) or footballer.action==0
			if available and not footballer.sent_off and not footballer.duel and not footballer.reaction and not footballer.set_task and not footballer.parry
				and (footballer~=match.owner or ball.flags&0x1000==0) then return footballer end
		end
	end
end

local possession<const> = function(match)
	local ball<const> = match.ball
	local footballer
	if ball.flags&0x8000==0 then footballer=contact(match,1,22)
	elseif match.owner.side==0 then footballer=contact(match,12,11)
	else footballer=contact(match,1,11) end
	if footballer then
		local held<const> = (ball.flags&0x8000)~=0
		match.history=((match.history<<1)|footballer.side)&65535;footballer.new_turn=true
		if match.owner then match.owner.has_ball=false end
		match.owner=footballer;footballer.has_ball=true;ball.released_by=nil
		ball.flags=(ball.flags&(held and 0x27fe or 0x07fe))|0x8000|(footballer.side<<14)|footballer.side
		if footballer.slot==10 then
			-- 7b90: this is issued by the BALL, after the keeper's
			-- turn. Finish this flight step; 1217e parks it next tick.
			footballer.service=service.pickup;match.phase=match_phase.keeper_possession
			return
		end
		if not held then
			if ball.speed~=0 then sound.play(cues.first_touch) end -- 7bce..7bf0
			ball.heading,ball.vz=footballer.facing,0
		end
		ball.radius,ball.inner=0xe0,0x58
	end
	if ball.flags&0x8800==0x8000 then ball_physics.foot(ball,match.owner) end
end

local advance<const> = function(match,keys)
	local pressed<const> = switches.sample(match,keys)
	if match.phase~=match_phase.full_time and (match.cup.pads[0].side<0 or match.cup.pads[1].side<0) then controls.join(match,pressed) end
	if match.ball.effects and (match.ball.effects.used~=0 or match.ball.effects.visible~=0) then effects.advance(match) end
	-- 72be counts visible game ticks (not presentations); 2c5ce runs
	-- its own eight-frame program even when the stand leaves the screen.
	if not match.shootout then
		if camera.field_edge(match.tracking,match.scroll_y,432)<208 then
			match.spectators=(match.spectators+1)&31
			if match.spectators&7==0 and match.cheer<0 then match.crowd_frame=match.spectators>>3 end
		end
		if match.cheer>=0 then
			if match.cheer&7==0 then match.crowd_frame=4+(match.cheer>>3) end
			match.cheer=(match.cheer+1)&63
		end
	end
	if match.phase==match_phase.full_time then
		local redraw<const> = finish.advance(match,pressed)
		match.tick=match.tick+1
		if not match.result then return redraw end
		local scene<const> = match.result.scene
		if scene==finish.retry or scene==finish.next_game then
			local round,away,level,turf=match.round,match.teams[1-match.cup.side].id,match.difficulty,match.turf
			if scene==finish.next_game then
				-- 3dd4 / 2f3a4 / 6e30: victory raises the CPU level and
				-- rolls a different field colour, not another paid credit.
				round=round+1;away=match.result.next_team
				level=math.min(32,level+2+math.min(8,math.abs(match.score.goals[0]-match.score.goals[1])))
				turf=random(match)%3;if turf==match.turf then turf=(turf+1)%3 end
			else level=math.max(3+2*(round-1),level-4) end
			local next<const> = new(match.cup,away,round,level,turf,match.rng,(match.field_clock+match.tick+69)&65535)
			next.credits=match.credits;next.keys=keys
			return true,next
		end
		return redraw
	end
	if match.phase==match_phase.regulation_penalty then
		discipline.penalty(match,keys);score.flags(match.score);match.tick=match.tick+1;return true
	end
	if match.score.minutes==0 and match.score.seconds==0 and match.phase~=match_phase.foul and match.phase~=match_phase.super_shot_cutaway and match.phase~=match_phase.keeper_impact then
		finish.begin(match);match.tick=match.tick+1;return true
	end
	if match.tick<0 then
		if match.tick==-66 then stands.start(0x3c);stands.start(0x6b) end -- 3ba6, 3bb0
		if match.tick>=-64 then score.flags(match.score) end
		score.opening(match.score,match.tick,match.round);match.tick=match.tick+1;return true
	end
	score.flags(match.score)
	for port=0,1 do
		local p<const> = match.cup.pads[port]
		if p.actor then score.portrait(p,p.captain.face) end
	end
	if match.special then special.advance(match) end
	if match.phase==match_phase.goal_celebration then return restart.advance(match) end
	if match.phase==match_phase.super_shot_cutaway or match.phase==match_phase.keeper_impact then
		if match.shake then match.shake() else camera.follow(match) end
		camera.latch(match.tracking)
		if match.phase==match_phase.keeper_impact then match.impact.impact()
		else
			-- 11360/113a0: existing keeper actions can finish, but no
			-- new intercept is planned during the receiver's cutaway.
			for i=11,22,11 do
				local footballer<const> = match.players[i]
				keeper.advance(match,footballer);keeper.publish(footballer)
			end
			special.publish(match)
		end
		if match.phase~=match_phase.super_shot_cutaway or match.special.light~=0 then
			touchline.advance(match);goal_line.advance(match)
			for i=1,22 do camera.publish_actor(match,match.players[i]) end
		end
		match.tick=match.tick+1;return true
	end
	local ball<const> = match.ball
	-- 3be6..3c34 / 23d72: two opening presentation waits. On this
	-- US-FRA route control and the normal camera task start together,
	-- 242 game ticks after the original field-player entry.
	if match.phase==match_phase.field_entry then score.opening(match.score,match.tick,match.round) end
	if match.tick==242 then
		match.phase=match_phase.open_play
		for i=1,22 do
			local footballer<const> = match.players[i]
			if footballer.slot~=10 then footballer.target=footballer.facing;footballer.last_face=footballer.facing end
		end
	end

	if match.phase==match_phase.open_play and ball.flags&0x100==0 then score.clock(match.score) end
	if match.phase~=match_phase.field_entry then
		local c<const> = match.tracking
		local optics<const> = match.phase==match_phase.foul or c.regular
		if match.phase==match_phase.foul then
			local g<const> = match.set_piece
			if g.restart then camera.settle(c,64,152,344)
			elseif g.closeup then camera.settle(c,192,120,600) end
		elseif c.regular then c.regular=not camera.settle(c,128,120,344) end
		camera.follow(match)
		if optics or c.projected_height~=c.height then camera.latch(c) end
		if match.special then special.publish(match) end
		for port=0,1 do
			local p<const> = match.cup.pads[port]
			if p.actor then
				local command<const> = (~(keys>>p.shift))&63
				if match.phase~=match_phase.foul then relations.select(match,p,command&15) end
				local footballer<const> = p.actor
				footballer.last_command=footballer.command;footballer.command=command
			end
		end
	end
	local previous_phase<const> = match.phase
	touchline.advance(match)
	goal_line.advance(match)
	if match.ref.show then match.ref.show(match,match.set_piece)
	elseif match.phase~=match_phase.foul or match.set_piece.restart then referee.advance(match) end
	local t<const> = (match.tick+match.field_clock)&65535 -- phase of the 16-bit F3 field clock on entry
	local g<const> = match.special
	local receiver<const> = g and not g.done and g.actor
	for i=1,22 do
		local footballer<const> = match.players[i]
		if footballer.sent_off then goto next_slot end
		local busy
		local taking<const> = footballer.set_task
		if footballer==receiver then busy=true
		elseif taking then taking(match,footballer,match.set_piece)
		elseif footballer.slot==10 then keeper.advance(match,footballer)
		else busy=field_task.advance(match,footballer,t) end
		-- 6760/c73e: projected X feeds the next positioning decision.
		-- cd46 slides draw on the ground even while their contact Z is 1.
		camera.publish_actor(match,footballer)
		if footballer.slot==10 then
			keeper.publish(footballer)
		elseif not taking then
			if not busy then player.animate(match,footballer) end
			player.publish(footballer)
		end
		if footballer.control and match.phase==match_phase.super_shot_cutaway then
			if match.special.actor.slot>footballer.slot then special.advance(match);special.publish(match) end
			match.tick=match.tick+1;return true
		end
		::next_slot::
	end
	-- No decision reads these records before the end of the opening wait.
	if not ball.parked then
		if match.tick>=241 then relations.rank(match,match.ranks,ball.x//65536,ball.y//65536,true) end
		if match.phase~=match_phase.keeper_possession and ball.flags&0xa000==0x2000 then ball.land_ticks=ball.land_ticks-1 end
		if ball.flags&0x100~=0 then special_keeper.contact(match)
		elseif match.phase~=match_phase.keeper_possession and match.phase~=match_phase.ball_out and match.phase~=match_phase.foul and ball.flags&0xe0==0 then possession(match) end
		if not ball.parked then
			ball_physics.advance(ball,t)
			if ball.flags&0x200~=0 then
				local sc<const> = camera.project(match,ball.x//65536,ball.y//65536,ball.z//65536)
				if sc>0 and sc<=0x80000 then match.chroma=(match.chroma+1)%31 end
			end
		end
	end
	if match.phase==match_phase.keeper_possession and previous_phase~=match_phase.keeper_possession then
		match.stop_x,match.stop_y=ball.x//65536,ball.y//65536
		for i=1,22 do if match.players[i].slot~=10 then match.players[i].place=1 end end
	end
	if match.phase==match_phase.open_play and not ball.parked then stands.zone(match) end
	-- 7d12..7dcc, the ball centre enters a 0x100-deep end plane.
	local x<const>,y<const>,z<const> = math.abs(ball.x//65536),ball.y//65536,ball.z//65536
	if not ball.parked and match.phase==match_phase.open_play and ball.flags&0xe0==0 and x>0x1a00 and x<0x1b00 and y>=0xb00 and y<0x1100 and z<=0x260 then
		if y<0xb20 or y>0x10e0 or z>0x240 then
			-- 7d80 / 85f4: the post/crossbar reflects horizontal flight.
			ball.flags=ball.flags&0xfcff
			ball.x=((ball.x<0 and -0x19ff or 0x19ff)<<16)|(ball.x&65535)
			ball.heading=(128-ball.heading)&255
		else score.award(match,t) end
	elseif not ball.parked and match.phase~=match_phase.foul then
		-- 7eb4: only the first crossing owns the restart. The ball can
		-- still roll and hit the outer barrier or a pitch attendant.
		if ball.flags&0xe0==0 then
			local out=0
			if ((y-0x100)&65535)>0x1800 then out=0x40 elseif x>0x1a00 then out=0x20 end
			if out~=0 then
				ball.flags=ball.flags|out;match.line_x,match.line_y=ball.x//65536,y;match.line_pending=true
			end
		end
		if y<=0 or y>=0x1c00 then
			ball.y=((y<=0 and 0 or 0x1c00)<<16)|(ball.y&65535)
			ball.heading=(-ball.heading)&255;ball.speed=ball.speed>>1
		end
	end
	-- An out during 1217e is pending until 12a34 releases the keeper.
	if match.phase==match_phase.open_play and match.line_pending then
		if ball.flags&0x60~=0 then set_piece.begin(match) else match.line_pending=false end
	elseif previous_phase==match_phase.ball_out and match.phase==match_phase.ball_out then set_piece.advance(match)
	elseif match.phase==match_phase.foul then discipline.advance(match) end
	match.tick=match.tick+1;return true
end
return {new=new,advance=advance}
