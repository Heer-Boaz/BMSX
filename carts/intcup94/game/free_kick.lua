local claim<const> = require('game/controls').claim
local geo<const> = require('game/geometry')
local set<const> = require('game/set_piece_actor')
local player<const> = require('game/player')
local pose<const> = require('game/poses')
local pass<const> = require('game/kick').pass_to
local random<const> = require('game/random').advance
local sound<const> = require('game/sound')
local slide<const> = require('game/score').slide
local wait<const> = coroutine.yield
local directions<const>: *u16 = player.directions

-- 75b8/75fa uses only the HIGH word of the squared distance, strict
-- improvement in slot order and DBRA #8; the tenth outfielder is not scanned.
local nearest<const> = function(m,side,x,y)
	-- 75fe initializes A0 to the first slot even if no distance wins.
	local best,dist=m.players[side*11+1],65535
	for i=side*11+1,side*11+9 do
		local a<const> = m.players[i]
		if not (a.sent_off or a.duel or a.reaction or a.set_task or a.sliding or a.action~=0 or a.aerial~=0) then
			local dx<const>,dy<const> = a.x-x,a.y-y
			local d<const> = (dx*dx+dy*dy)>>16
			if d<dist then best,dist=a,d end
		end
	end
	return best,dist~=65535
end

local wall<const> = function(m,a,g)
	-- 17e62 assigns the wall job before 18148/1815c decides
	-- whether this individual target must rejoin ordinary formation.
	if a.aim_y<0x180 or a.aim_y>=0x1880 or math.abs(a.aim_x)>=0x1980 then
		a.set_task=nil;a.place=1
		return
	end
	a.fx,a.fy=a.x<<16,a.y<<16
	set.approach(m,a,a.aim_x,a.aim_y,(g.base+128)&255,a.walk*2)
	player.stand(a,((a.facing+16)&255)>>5);a.wall_ready=true
	repeat wait() until m.phase~=6
	a.wall_ready=nil;a.set_task=nil;a.place=0;a.target=a.facing
end

local take<const> = function(m,a,g)
	local c<const>,b<const> = m.tracking,m.ball
	set.claim(m,a);c.lock=a;c.locked=true
	a.fx,a.fy=a.x<<16,a.y<<16
	local dx<const>,dy<const> = geo.vector(g.base+128,0x80)
	set.approach(m,a,g.x+dx//65536,g.y+dy//65536,g.base,a.walk*2)
	local vx<const>,vy<const> = geo.vector(g.base,1)
	c.offset_x,c.offset_y=vx*0xa0//131072,vy*0x60//131072
	for n=1,300 do
		local waiting=false
		for i=1,22 do
			local p<const> = m.players[i]
			if p~=a and not p.sent_off and (p.place==1 or p.place==2 or p.set_task and not p.wall_ready) then waiting=true;break end
		end
		if not waiting then break end
		player.stand(a,((a.facing+16)&255)>>5);wait()
	end
	-- 17f78 only writes the integer position. Preserve the fractions
	-- and set the signed playfield caption after the positioning barrier.
	b.heading=g.base;b.x=(g.x<<16)|(b.x&65535);b.y=(g.y<<16)|(b.y&65535)
	b.z=b.z&65535;b.speed,b.vz=0,0
	player.stand(a,((a.facing+16)&255)>>5)
	for n=0,120 do
		m.score.caption=14;m.score.slide=(a.side==0 and 1 or -1)*slide(n)
		if n==40 then sound.play(4) end
		wait()
	end
	m.score.caption=0
	local h=g.base
	if a.control then
		local left=239
		repeat wait();left=left-1 until a.command&48~=48 or left<0
		local cmd<const> = directions[a.command&15]
		if cmd<256 then h=cmd end
	else
		for i=1,60 do wait() end
		local rx<const>,ry<const> = geo.vector(random(m),1)
		local dest<const> = set.pick(m,a.side,a.x+rx//32,a.y+ry//32,a)
		h=geo.polar(dest.x-a.x,dest.y-a.y)
	end
	-- 18084/136e2 turns in steps of eight before 8460 can publish the kick.
	a.target=h
	set.approach(m,a,a.x,a.y,h,2*a.walk)
	local long<const> = ((h-g.base+80)&255)<=160
	local kx<const>,ky<const> = geo.vector(h,long and 0xb00 or 0x400)
	pass(m,a,math.max(-0x1980,math.min(0x1980,g.x+kx//65536)),
		math.max(0x180,math.min(0x1880,g.y+ky//65536)),long and 44 or 32)
	b.flags=b.flags|0x400
	set.whistle(m);m.ref.busy=false;c.regular=true
	pose.start(a,0x159,249)
	repeat player.publish(a);wait();pose.advance(a) until a.action==0
	player.stand(a,((h+16)&255)>>5)
	for n=1,30 do wait() end
	a.set_task=nil;a.place=0;a.task=0;a.remaining=0
end

-- 17dd6..17e78: defenders alternate to opposite sides of the
-- midpoint. The number of wall records depends on distance, not team size.
local begin<const> = function(m,g)
	local gx<const> = g.side==0 and -0x1a00 or 0x1a00
	local h<const>,d<const> = geo.polar(gx-g.x,0xe00-g.y)
	g.base=h;g.restart=true
	local a<const> = nearest(m,g.side,g.x,g.y)
	g.taker=a;a.set_task=coroutine.wrap(take);a.place=0
	claim(m,a)
	local left<const> = 0x1200-d
	if left>=0 then
		local mx<const>,my<const> = (gx+g.x)//2,(0xe00+g.y)//2
		for n=math.min(4,3+(left>>10)),0,-1 do
			local p<const>,found<const> = nearest(m,1-g.side,mx,my)
			if not found then break end
			local x<const>,y<const> = geo.vector(h+192+((n&1)<<7),n<<7)
			p.aim_x,p.aim_y=mx+x//65536,my+y//65536
			p.set_task=coroutine.wrap(wall);p.place=0
		end
	end
	for i=1,22 do
		local p<const> = m.players[i]
		if p.slot~=10 and not p.set_task and not p.sent_off then p.place=1 end
	end
end
return {begin=begin}
