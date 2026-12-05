local player<const> = require('game/player')
local ball<const> = require('game/ball')
local relations<const> = require('game/relations')
local field_task<const> = require('game/field_task')
local keeper<const> = require('game/keeper')
local touchline<const> = require('game/touchline')
local referee<const> = require('game/referee')
local camera<const> = require('video/camera')

local new<const> = function()
	local m<const> = {tick=0,players={},ball=ball.new(),owner=nil,selected=nil,phase=0,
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
		if a.slot~=10 and not a.reaction and a.action==0 and ((z-a.z)&65535)<0x1c0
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
		if not held then b.heading,b.vz=a.facing,0 end
		b.radius,b.inner=0xe0,0x58
	end
	if b.flags&0x8800==0x8000 then ball.foot(b,m.owner) end
end

local advance<const> = function(m,keys)
	if m.phase>=2 then return end
	local b<const> = m.ball
	local nibble<const> = (~keys)&15
	-- 3be6..3c34 / 23d72: two opening presentation waits. On this
	-- US-FRA route control and the normal camera task start together,
	-- 242 game ticks after the original field-player entry.
	if m.tick==242 then
		m.phase=1
		for i=1,22 do
			local a<const> = m.players[i]
			if a.slot~=10 then a.target=a.facing;a.last_face=a.facing end
		end
	end

	m.nibble=nibble
	if m.phase==1 then
		camera.follow(m)
		relations.select(m,nibble)
		m.selected.last_command=m.selected.command;m.selected.command=(~keys)&63
	end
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
			if m.phase==4 then return end
		else
			if not busy then player.animate(a) end
			player.publish(a)
		end
	end
	-- No decision reads these records before the end of the opening wait.
	if m.tick>=241 then relations.rank(m,m.ranks,b.x//65536,b.y//65536,true) end
	if b.flags&0xa000==0x2000 then b.land_ticks=b.land_ticks-1 end
	possession(m)
	ball.advance(b,m.tick)
	-- 7d12..7dcc, the ball centre enters a 0x100-deep end plane.
	local x<const>,y<const>,z<const> = math.abs(b.x//65536),b.y//65536,b.z//65536
	if x>0x1a00 and x<0x1b00 and y>=0xb00 and y<0x1100 and z<=0x260 then
		if y<0xb20 or y>0x10e0 or z>0x240 then
			-- 7d80 / 85f4: the post/crossbar reflects horizontal flight.
			b.flags=b.flags&0xfcff
			b.x=((b.x<0 and -0x19ff or 0x19ff)<<16)|(b.x&65535)
			b.heading=(128-b.heading)&255
		else b.flags=(b.flags|0x80)&0xfffd;m.phase=2 end
	elseif ((y-0x100)&65535)>0x1800 then b.flags=b.flags|0x40;m.phase=3
	elseif x>0x1a00 then b.flags=b.flags|0x20;m.phase=3 end
	m.tick=m.tick+1
end
return {new=new,advance=advance}
