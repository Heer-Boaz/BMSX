local field_kit<const> = require('content/footballer_poses')
local timing<const> = require('content/action_timing')
local possession<const> = require('services/possession')
local match_phase<const> = require('rules/match_phase')
local claim<const> = require('game/controls').claim
local geo<const> = require('game/geometry')
local set<const> = require('game/set_piece_actor')
local pose<const> = require('actors/footballer/pose')
local pass<const> = require('game/kick').pass_to
local random<const> = require('game/random').advance
local sound<const> = require('game/sound')
local slide<const> = require('game/score').slide
local wait<const> = coroutine.yield
local directions<const>: *u16 = require('rules/field_input').directions

-- 75b8/75fa uses only the HIGH word of the squared distance, strict
-- improvement in slot order and DBRA #8; the tenth outfielder is not scanned.
local nearest<const> = function(match,side,x,y)
	-- 75fe initializes A0 to the first slot even if no distance wins.
	local best,dist=match.players[side*11+1],65535
	for i=side*11+1,side*11+9 do
		local footballer<const> = match.players[i]
		if not (footballer.sent_off or footballer.duel or footballer.reaction or footballer.set_task or footballer.sliding or footballer.action~=0 or footballer.aerial~=0) then
			local dx<const>,dy<const> = footballer.x-x,footballer.y-y
			local d<const> = (dx*dx+dy*dy)>>16
			if d<dist then best,dist=footballer,d end
		end
	end
	return best,dist~=65535
end

local wall<const> = function(footballer,match,restart)
	-- 17e62 assigns the wall job before 18148/1815c decides
	-- whether this individual target must rejoin ordinary formation.
	if footballer.aim_y<0x180 or footballer.aim_y>=0x1880 or math.abs(footballer.aim_x)>=0x1980 then
		footballer.set_task=nil;footballer.place=1
		return
	end
	footballer.fx,footballer.fy=footballer.x<<16,footballer.y<<16
	set.approach(match,footballer,footballer.aim_x,footballer.aim_y,(restart.base+128)&255,footballer.walk*2)
	footballer:stand(((footballer.facing+16)&255)>>5);footballer.wall_ready=true
	repeat wait() until match.phase~=match_phase.foul
	footballer.wall_ready=nil;footballer.set_task=nil;footballer.place=0;footballer.target=footballer.facing
end

local take<const> = function(footballer,match,restart)
	local c<const>,ball<const> = match.tracking,match.ball
	possession.claim_for_restart(match,footballer);c.lock=footballer;c.locked=true
	footballer.fx,footballer.fy=footballer.x<<16,footballer.y<<16
	local dx<const>,dy<const> = geo.vector(restart.base+128,0x80)
	set.approach(match,footballer,restart.x+dx//65536,restart.y+dy//65536,restart.base,footballer.walk*2)
	local vx<const>,vy<const> = geo.vector(restart.base,1)
	c.offset_x,c.offset_y=vx*0xa0//131072,vy*0x60//131072
	for n=1,300 do
		local waiting=false
		for i=1,22 do
			local p<const> = match.players[i]
			if p~=footballer and not p.sent_off and (p.place==1 or p.place==2 or p.set_task and not p.wall_ready) then waiting=true;break end
		end
		if not waiting then break end
		footballer:stand(((footballer.facing+16)&255)>>5);wait()
	end
	-- 17f78 only writes the integer position. Preserve the fractions
	-- and set the signed playfield caption after the positioning barrier.
	ball.heading=restart.base;ball.x=(restart.x<<16)|(ball.x&65535);ball.y=(restart.y<<16)|(ball.y&65535)
	ball.z=ball.z&65535;ball.speed,ball.vz=0,0
	footballer:stand(((footballer.facing+16)&255)>>5)
	for n=0,120 do
		match.score.caption=14;match.score.slide=(footballer.side==0 and 1 or -1)*slide(n)
		if n==40 then sound.play(4) end
		wait()
	end
	match.score.caption=0
	local h=restart.base
	if footballer.control then
		local left=239
		repeat wait();left=left-1 until footballer.command&48~=48 or left<0
		local cmd<const> = directions[footballer.command&15]
		if cmd<256 then h=cmd end
	else
		for i=1,60 do wait() end
		local rx<const>,ry<const> = geo.vector(random(match),1)
		local dest<const> = set.pick(match,footballer.side,footballer.x+rx//32,footballer.y+ry//32,footballer)
		h=geo.polar(dest.x-footballer.x,dest.y-footballer.y)
	end
	-- 18084/136e2 turns in steps of eight before 8460 can publish the kick.
	footballer.target=h
	set.approach(match,footballer,footballer.x,footballer.y,h,2*footballer.walk)
	local long<const> = ((h-restart.base+80)&255)<=160
	local kx<const>,ky<const> = geo.vector(h,long and 0xb00 or 0x400)
	pass(match,footballer,math.max(-0x1980,math.min(0x1980,restart.x+kx//65536)),
		math.max(0x180,math.min(0x1880,restart.y+ky//65536)),long and 44 or 32)
	ball.flags=ball.flags|0x400
	set.whistle(match);match.referee.busy=false;c.regular=true
	pose.start(footballer,field_kit.pass,timing.restart_kick)
	repeat footballer:publish_pose();wait();pose.advance(footballer) until footballer.action==0
	footballer:stand(((h+16)&255)>>5)
	for n=1,30 do wait() end
	footballer.set_task=nil;footballer.place=0;footballer.task=0;footballer.remaining=0
end

-- 17dd6..17e78: defenders alternate to opposite sides of the
-- midpoint. The number of wall records depends on distance, not team size.
local begin<const> = function(match,restart)
	local gx<const> = restart.side==0 and -0x1a00 or 0x1a00
	local h<const>,d<const> = geo.polar(gx-restart.x,0xe00-restart.y)
	restart.base=h;restart.restart=true
	local footballer<const> = nearest(match,restart.side,restart.x,restart.y)
	restart.taker=footballer;footballer.set_task=coroutine.wrap(take);footballer.place=0
	claim(match,footballer)
	local left<const> = 0x1200-d
	if left>=0 then
		local mx<const>,my<const> = (gx+restart.x)//2,(0xe00+restart.y)//2
		for n=math.min(4,3+(left>>10)),0,-1 do
			local p<const>,found<const> = nearest(match,1-restart.side,mx,my)
			if not found then break end
			local x<const>,y<const> = geo.vector(h+192+((n&1)<<7),n<<7)
			p.aim_x,p.aim_y=mx+x//65536,my+y//65536
			p.set_task=coroutine.wrap(wall);p.place=0
		end
	end
	for i=1,22 do
		local p<const> = match.players[i]
		if not p.is_goalkeeper and not p.set_task and not p.sent_off then p.place=1 end
	end
end
return {begin=begin}
