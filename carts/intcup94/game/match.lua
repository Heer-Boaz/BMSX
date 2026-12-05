local player<const> = require('game/player')
local ball<const> = require('game/ball')
local relations<const> = require('game/relations')
local field_task<const> = require('game/field_task')
local keeper<const> = require('game/keeper')
local service<const> = require('game/keeper_service')
local touchline<const> = require('game/touchline')
local referee<const> = require('game/referee')
local score<const> = require('game/score')
local net<const> = require('game/goal_net')
local camera<const> = require('video/camera')

local new<const> = function()
	local m<const> = {tick=0,players={},ball=ball.new(),score=score.new(),net=net.new(),owner=nil,selected=nil,phase=0,
		scroll_x=0,scroll_y=160,tracking=camera.new(),ranks={[0]={},[1]={}},landing={[0]={},[1]={}},rank_dist={},pass_cursor={[0]=0,[1]=0},history=0,
		bench=touchline.new(),ref=referee.new(),rng=0,round=1,difficulty=3,skill=0,nibble=15,select_rank=1}
	for side=0,1 do
		for i=0,9 do
			m.players[side*11+i+1]=player.new(side,i)
		end
		m.players[side*11+11]=keeper.new(side,m.difficulty)
	end
	for i=1,22 do
		local a<const> = m.players[i]
		if a.slot~=10 then a.work_mark=m.players[(1-a.side)*11+1] end
		a.scale,a.screen_x,a.screen_y=camera.project(m,a.x,a.y,a.draw_z)
	end
	m.selected=m.players[1];m.selected.kit=0x1c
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
	for index=first,first+count-1 do
		local a<const> = m.players[index]
		-- 8210 checks the actor's busy bit. A keeper running to an
		-- intercept is eligible; one already committed to the jump is not.
		local available<const> = a.slot==10 and (a.mode==0 or a.mode==1 or a.mode==5) or a.action==0
		if available and not a.reaction and ((z-a.z)&65535)<0x1c0
			and ((x-a.x+hx)&65535)<hx*2+1 and ((y-a.y+hy)&65535)<hy*2+1
			and (a~=m.owner or b.flags&0x1000==0) then
			return a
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
		m.owner=a;a.has_ball=true
		b.flags=(b.flags&(held and 0x27fe or 0x07fe))|0x8000|(a.side<<14)|a.side
		if a.slot==10 then
			-- 7b90: this is issued by the BALL, after the keeper's
			-- turn. Finish this flight step; 1217e parks it next tick.
			a.service=service.pickup;m.phase=4
			return
		end
		if not held then b.heading,b.vz=a.facing,0 end
		b.radius,b.inner=0xe0,0x58
	end
	if b.flags&0x8800==0x8000 then ball.foot(b,m.owner) end
end

local advance<const> = function(m,keys)
	if m.phase==3 or (m.phase==2 and m.score.command==4) then return false end
	score.flags(m.score)
	local b<const> = m.ball
	if m.phase==2 then
		local scorer<const> = m.owner
		local busy=false
		if m.score.command==0 and scorer.slot~=10 then
			busy=field_task.resume(m,scorer)
			if busy then player.publish(scorer) end
		end
		-- 7abe inhibits possession, not flight. 2c6f2 is scheduled
		-- after the ball and can change the next tick's vector.
		ball.advance(b,m.tick);net.advance(m.net,b)
		score.advance(m,busy);m.tick=m.tick+1;return true
	end
	local nibble<const> = (~keys)&15
	-- 3be6..3c34 / 23d72: two opening presentation waits. On this
	-- US-FRA route control and the normal camera task start together,
	-- 242 game ticks after the original field-player entry.
	if m.phase==0 then score.opening(m.score,m.tick) end
	if m.tick==242 then
		m.phase=1
		for i=1,22 do
			local a<const> = m.players[i]
			if a.slot~=10 then a.target=a.facing;a.last_face=a.facing end
		end
	end

	if m.phase==1 then score.clock(m.score) end
	m.nibble=nibble
	if m.phase~=0 then
		camera.follow(m)
		relations.select(m,nibble)
		m.selected.last_command=m.selected.command;m.selected.command=(~keys)&63
	end
	local previous_phase<const> = m.phase
	touchline.advance(m)
	referee.advance(m)
	local t<const> = m.tick+0x94e -- phase of the 16-bit F3 field clock on entry
	for i=1,22 do
		local a<const> = m.players[i]
		local busy
		if a.slot==10 then keeper.advance(m,a)
		else
			busy=field_task.advance(m,a,keys,t)
		end
		-- 6760/c73e: projected X feeds the next positioning decision.
		-- cd46 slides draw on the ground even while their contact Z is 1.
		a.scale,a.screen_x,a.screen_y=camera.project(m,a.x,a.y,a.draw_z)
		a.visible=a.scale>0 and a.screen_x>=-224 and a.screen_x<224 and a.screen_y>=-128 and a.screen_y<256
		if a.slot==10 then
			keeper.publish(a)
		else
			if not busy then player.animate(a) end
			player.publish(a)
		end
	end
	-- No decision reads these records before the end of the opening wait.
	if not b.parked then
		if m.tick>=241 then relations.rank(m,m.ranks,b.x//65536,b.y//65536,true) end
		if m.phase~=4 then
			if b.flags&0xa000==0x2000 then b.land_ticks=b.land_ticks-1 end
			possession(m)
		end
		ball.advance(b,m.tick)
	end
	if m.phase==4 then
		if previous_phase~=4 then
			m.stop_x,m.stop_y=b.x//65536,b.y//65536
			for i=1,22 do if m.players[i].slot~=10 then m.players[i].place=1 end end
		end
		m.tick=m.tick+1;return true
	end
	-- 7d12..7dcc, the ball centre enters a 0x100-deep end plane.
	local x<const>,y<const>,z<const> = math.abs(b.x//65536),b.y//65536,b.z//65536
	if x>0x1a00 and x<0x1b00 and y>=0xb00 and y<0x1100 and z<=0x260 then
		if y<0xb20 or y>0x10e0 or z>0x240 then
			-- 7d80 / 85f4: the post/crossbar reflects horizontal flight.
			b.flags=b.flags&0xfcff
			b.x=((b.x<0 and -0x19ff or 0x19ff)<<16)|(b.x&65535)
			b.heading=(128-b.heading)&255
		else score.award(m,t) end
	elseif ((y-0x100)&65535)>0x1800 then b.flags=b.flags|0x40;m.phase=3
	elseif x>0x1a00 then b.flags=b.flags|0x20;m.phase=3 end
	m.tick=m.tick+1;return true
end
return {new=new,advance=advance}
