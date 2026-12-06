local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local player<const> = require('game/player')
local switches<const> = require('game/credit')
local ball<const> = require('game/ball')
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

local new<const> = function(cup,away,round,difficulty,turf)
	local pair<const> = {[0]=teams.select(cup.side==0 and cup.country or away,0,difficulty),teams.select(cup.side==1 and cup.country or away,1,difficulty)}
	local m<const> = {tick=-69,field_clock=0x94e,stand_zone=-1,credits=0,keys=0,players={},ball=ball.new(),score=score.new(),net=net.new(),owner=nil,roster_revision=0,phase=0,line_pending=false,stop_x=0,stop_y=0,
		scroll_x=0,scroll_y=160,spectators=0,crowd_frame=0,cheer=-1,tracking=camera.new(),ranks={[0]={},[1]={}},landing={[0]={},[1]={}},rank_dist={},pass_cursor={[0]=0,[1]=0},history=0,
		bench=touchline.new(),goal_line=goal_line.new(),ref=referee.new(),cup=cup,teams=pair,turf=turf,rng=0,round=round,difficulty=difficulty,skill=0,chroma=0,foot_sound_phase=0}
	for side=0,1 do
		m.score.panels[side].coach=pair[side].coach
		for i=0,9 do
			m.players[side*11+i+1]=player.new(pair[side],side,i)
		end
		m.players[side*11+11]=keeper.new(pair[side],side,m.difficulty)
	end
	for i=1,22 do
		local a<const> = m.players[i]
		if a.slot~=10 then a.work_mark=m.players[(1-a.side)*11+1] end
		a.scale,a.screen_x,a.screen_y=camera.project(m,a.x,a.y,a.draw_z)
	end
	cup.pads[0].actor=nil;cup.pads[1].actor=nil
	for port=0,1 do
		local p<const> = cup.pads[port]
		p.captain=nil;p.stage=0;p.goals=0;p.fouls=0
		if p.side>=0 then controls.attach(m,p,p.side) end
	end
	if cup.pads[0].actor and cup.pads[1].actor then m.score.minutes=3;m.score.seconds=0 end
	return m
end

-- 81ea: unsigned word boxes, in slot order. First the opposition if the
-- ball is held; for a loose ball, team one then team two as at 7aee.
local contact<const> = function(m,first,count)
	local b<const> = m.ball
	local hx,hy=0x68,0x58
	if b.flags&0x8000~=0 then hx,hy=40,32
	elseif b.speed>40 then hx,hy=64,48 end
	local x<const>,y<const>,z<const> = b.x//65536,b.y//65536,b.z//65536
	local actors<const>,width<const>,height<const> = m.players,2*hx+1,2*hy+1
	for index=first,first+count-1 do
		local a<const> = actors[index]
		if ((x-a.x+hx)&65535)<width and ((y-a.y+hy)&65535)<height and ((z-a.z)&65535)<0x1c0 then
			-- 8210 checks the busy bit only of possible contacts. A
			-- keeper already committed to the jump/parry is unavailable.
			local available<const> = a.slot==10 and (a.mode==0 or a.mode==1 or a.mode==5) or a.action==0
			if available and not a.sent_off and not a.duel and not a.reaction and not a.set_task and not a.parry
				and (a~=m.owner or b.flags&0x1000==0) then return a end
		end
	end
end

local possession<const> = function(m)
	local b<const> = m.ball
	local a
	if b.flags&0x8000==0 then a=contact(m,1,22)
	elseif m.owner.side==0 then a=contact(m,12,11)
	else a=contact(m,1,11) end
	if a then
		local held<const> = (b.flags&0x8000)~=0
		m.history=((m.history<<1)|a.side)&65535;a.new_turn=true
		if m.owner then m.owner.has_ball=false end
		m.owner=a;a.has_ball=true;b.released_by=nil
		b.flags=(b.flags&(held and 0x27fe or 0x07fe))|0x8000|(a.side<<14)|a.side
		if a.slot==10 then
			-- 7b90: this is issued by the BALL, after the keeper's
			-- turn. Finish this flight step; 1217e parks it next tick.
			a.service=service.pickup;m.phase=4
			return
		end
		if not held then
			if b.speed~=0 then sound.play(0x1c) end -- 7bce..7bf0
			b.heading,b.vz=a.facing,0
		end
		b.radius,b.inner=0xe0,0x58
	end
	if b.flags&0x8800==0x8000 then ball.foot(b,m.owner) end
end

local advance<const> = function(m,keys)
	local pressed<const> = switches.sample(m,keys)
	if m.phase~=5 and (m.cup.pads[0].side<0 or m.cup.pads[1].side<0) then controls.join(m,pressed) end
	if m.ball.effects and (m.ball.effects.used~=0 or m.ball.effects.visible~=0) then effects.advance(m) end
	-- 72be counts visible game ticks (not presentations); 2c5ce runs
	-- its own eight-frame program even when the stand leaves the screen.
	if not m.shootout then
		if camera.field_edge(m.tracking,m.scroll_y,432)<208 then
			m.spectators=(m.spectators+1)&31
			if m.spectators&7==0 and m.cheer<0 then m.crowd_frame=m.spectators>>3 end
		end
		if m.cheer>=0 then
			if m.cheer&7==0 then m.crowd_frame=4+(m.cheer>>3) end
			m.cheer=(m.cheer+1)&63
		end
	end
	if m.phase==5 then
		local redraw<const> = finish.advance(m,pressed)
		m.tick=m.tick+1
		if not m.result then return redraw end
		local scene<const> = m.result.scene
		if scene==finish.retry or scene==finish.next_game then
			local round,away,level,turf=m.round,m.teams[1-m.cup.side].id,m.difficulty,m.turf
			if scene==finish.next_game then
				-- 3dd4 / 2f3a4 / 6e30: victory raises the CPU level and
				-- rolls a different field colour, not another paid credit.
				round=round+1;away=m.result.next_team
				level=math.min(32,level+2+math.min(8,math.abs(m.score.goals[0]-m.score.goals[1])))
				turf=random(m)%3;if turf==m.turf then turf=(turf+1)%3 end
			else level=math.max(3+2*(round-1),level-4) end
			local next<const> = new(m.cup,away,round,level,turf)
			next.rng=m.rng;next.credits=m.credits;next.keys=keys
			-- 3b36 starts the field presentation 70 ticks before the
			-- first 22 field tasks. Keep the cabinet clock running through it.
			next.field_clock=(m.field_clock+m.tick+69)&65535
			return true,next
		end
		return redraw
	end
	if m.phase==7 then
		discipline.penalty(m,keys);score.flags(m.score);m.tick=m.tick+1;return true
	end
	if m.score.minutes==0 and m.score.seconds==0 and m.phase~=6 and m.phase~=8 and m.phase~=9 then
		finish.begin(m);m.tick=m.tick+1;return true
	end
	if m.tick<0 then
		if m.tick==-66 then stands.start(0x3c);stands.start(0x6b) end -- 3ba6, 3bb0
		if m.tick>=-64 then score.flags(m.score) end
		score.opening(m.score,m.tick,m.round);m.tick=m.tick+1;return true
	end
	score.flags(m.score)
	for port=0,1 do
		local p<const> = m.cup.pads[port]
		if p.actor then score.portrait(p,p.captain.face) end
	end
	if m.special then special.advance(m) end
	if m.phase==2 then return restart.advance(m) end
	if m.phase==8 or m.phase==9 then
		if m.shake then m.shake() else camera.follow(m) end
		camera.latch(m.tracking)
		if m.phase==9 then m.impact.impact()
		else
			-- 11360/113a0: existing keeper actions can finish, but no
			-- new intercept is planned during the receiver's cutaway.
			for i=11,22,11 do
				local a<const> = m.players[i]
				keeper.advance(m,a);keeper.publish(a)
			end
			special.publish(m)
		end
		if m.phase~=8 or m.special.light~=0 then
			touchline.advance(m);goal_line.advance(m)
			for i=1,22 do camera.publish_actor(m,m.players[i]) end
		end
		m.tick=m.tick+1;return true
	end
	local b<const> = m.ball
	-- 3be6..3c34 / 23d72: two opening presentation waits. On this
	-- US-FRA route control and the normal camera task start together,
	-- 242 game ticks after the original field-player entry.
	if m.phase==0 then score.opening(m.score,m.tick,m.round) end
	if m.tick==242 then
		m.phase=1
		for i=1,22 do
			local a<const> = m.players[i]
			if a.slot~=10 then a.target=a.facing;a.last_face=a.facing end
		end
	end

	if m.phase==1 and b.flags&0x100==0 then score.clock(m.score) end
	if m.phase~=0 then
		local c<const> = m.tracking
		local optics<const> = m.phase==6 or c.regular
		if m.phase==6 then
			local g<const> = m.set_piece
			if g.restart then camera.settle(c,64,152,344)
			elseif g.closeup then camera.settle(c,192,120,600) end
		elseif c.regular then c.regular=not camera.settle(c,128,120,344) end
		camera.follow(m)
		if optics or c.projected_height~=c.height then camera.latch(c) end
		if m.special then special.publish(m) end
		for port=0,1 do
			local p<const> = m.cup.pads[port]
			if p.actor then
				local command<const> = (~(keys>>p.shift))&63
				if m.phase~=6 then relations.select(m,p,command&15) end
				local a<const> = p.actor
				a.last_command=a.command;a.command=command
			end
		end
	end
	local previous_phase<const> = m.phase
	touchline.advance(m)
	goal_line.advance(m)
	if m.ref.show then m.ref.show(m,m.set_piece)
	elseif m.phase~=6 or m.set_piece.restart then referee.advance(m) end
	local t<const> = (m.tick+m.field_clock)&65535 -- phase of the 16-bit F3 field clock on entry
	local g<const> = m.special
	local receiver<const> = g and not g.done and g.actor
	for i=1,22 do
		local a<const> = m.players[i]
		if a.sent_off then goto next_slot end
		local busy
		local taking<const> = a.set_task
		if a==receiver then busy=true
		elseif taking then taking(m,a,m.set_piece)
		elseif a.slot==10 then keeper.advance(m,a)
		else busy=field_task.advance(m,a,t) end
		-- 6760/c73e: projected X feeds the next positioning decision.
		-- cd46 slides draw on the ground even while their contact Z is 1.
		camera.publish_actor(m,a)
		if a.slot==10 then
			keeper.publish(a)
		elseif not taking then
			if not busy then player.animate(m,a) end
			player.publish(a)
		end
		if a.control and m.phase==8 then
			if m.special.actor.slot>a.slot then special.advance(m);special.publish(m) end
			m.tick=m.tick+1;return true
		end
		::next_slot::
	end
	-- No decision reads these records before the end of the opening wait.
	if not b.parked then
		if m.tick>=241 then relations.rank(m,m.ranks,b.x//65536,b.y//65536,true) end
		if m.phase~=4 and b.flags&0xa000==0x2000 then b.land_ticks=b.land_ticks-1 end
		if b.flags&0x100~=0 then special_keeper.contact(m)
		elseif m.phase~=4 and m.phase~=3 and m.phase~=6 and b.flags&0xe0==0 then possession(m) end
		if not b.parked then
			ball.advance(b,t)
			if b.flags&0x200~=0 then
				local sc<const> = camera.project(m,b.x//65536,b.y//65536,b.z//65536)
				if sc>0 and sc<=0x80000 then m.chroma=(m.chroma+1)%31 end
			end
		end
	end
	if m.phase==4 and previous_phase~=4 then
		m.stop_x,m.stop_y=b.x//65536,b.y//65536
		for i=1,22 do if m.players[i].slot~=10 then m.players[i].place=1 end end
	end
	if m.phase==1 and not b.parked then stands.zone(m) end
	-- 7d12..7dcc, the ball centre enters a 0x100-deep end plane.
	local x<const>,y<const>,z<const> = math.abs(b.x//65536),b.y//65536,b.z//65536
	if not b.parked and m.phase==1 and b.flags&0xe0==0 and x>0x1a00 and x<0x1b00 and y>=0xb00 and y<0x1100 and z<=0x260 then
		if y<0xb20 or y>0x10e0 or z>0x240 then
			-- 7d80 / 85f4: the post/crossbar reflects horizontal flight.
			b.flags=b.flags&0xfcff
			b.x=((b.x<0 and -0x19ff or 0x19ff)<<16)|(b.x&65535)
			b.heading=(128-b.heading)&255
		else score.award(m,t) end
	elseif not b.parked and m.phase~=6 then
		-- 7eb4: only the first crossing owns the restart. The ball can
		-- still roll and hit the outer barrier or a pitch attendant.
		if b.flags&0xe0==0 then
			local out=0
			if ((y-0x100)&65535)>0x1800 then out=0x40 elseif x>0x1a00 then out=0x20 end
			if out~=0 then
				b.flags=b.flags|out;m.line_x,m.line_y=b.x//65536,y;m.line_pending=true
			end
		end
		if y<=0 or y>=0x1c00 then
			b.y=((y<=0 and 0 or 0x1c00)<<16)|(b.y&65535)
			b.heading=(-b.heading)&255;b.speed=b.speed>>1
		end
	end
	-- An out during 1217e is pending until 12a34 releases the keeper.
	if m.phase==1 and m.line_pending then
		if b.flags&0x60~=0 then set_piece.begin(m) else m.line_pending=false end
	elseif previous_phase==3 and m.phase==3 then set_piece.advance(m)
	elseif m.phase==6 then discipline.advance(m) end
	m.tick=m.tick+1;return true
end
return {new=new,advance=advance}
