local set<const> = require('game/set_piece_actor')
local player<const> = require('game/player')
local pose<const> = require('game/poses')
local pair<const> = require('game/keeper_pose').pair
local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance
local pass<const> = require('game/kick').pass_to
local wait<const> = coroutine.yield
local directions<const>: *u16 = player.directions
rodata corner_facing: u8[] = {96,32,160,224}

-- Tasks 09 and 0a share the run to the flag, but not the ball position,
-- directional input, release tick or follow-through.
local take<const> = function(m,a,g)
	local c<const>,b<const> = m.tracking,m.ball
	local throwing<const> = g.kind==set.throw_in
	local h<const> = throwing and (g.y>=0xe80 and 192 or 64) or corner_facing[g.quadrant]
	set.claim(m,a);c.lock=a;c.locked=true
	a.fx=(a.x<<16)|(a.x<0 and 65535 or 0);a.fy=(a.y<<16)|(a.y<0 and 65535 or 0)
	a.action,a.idle,a.overlay,a.turn_graphic,a.kick_graphic=0,0,0,0,0;a.boost=0
	set.approach(m,a,g.x,g.y,h,a.walk*2)
	c.offset_y=a.y>0xe80 and -40 or 0
	if throwing then
		b.x=(a.x<<16)|(b.x&65535);b.y=(a.y<<16)|(b.y&65535);b.z=(448<<16)|(b.z&65535)
		a.x,a.y=a.fx//65536,a.fy//65536
		b.parked=true;a.throw_pose=true
	else
		c.offset_x=(g.y>0xe80 and 88 or 128)*(g.x>0 and -1 or 1)
		local dx<const>,dy<const> = geo.vector(h,1)
		b.x=((g.x+dx//256)<<16)|(b.x&65535);b.y=((g.y+dy//256)<<16)|(b.y&65535)
		b.z=b.z&65535
	end
	b.speed,b.vz=0,0;a.moving=false;a.layer3=0
	local human<const> = m.teams[a.side].count>0
	local remaining=human and 239 or 59
	local base=0
	repeat
		if human then
			a.facing=h
			if throwing then
				local steer<const> = (a.command>>2)&3
				if steer~=3 then a.facing=(h+(steer==2 and -32 or 32)*(h==192 and -1 or 1))&255 end
			else
				local dir<const> = directions[a.command&15]
				if dir<256 then
					local d<const> = ((dir-h+128)&255)-128
					if d~=0 and d~=-128 then a.facing=(h+(d<0 and -16 or 15))&255 end
				end
			end
		elseif remaining==29 then
			if throwing then
				local dx<const>,dy<const> = geo.vector(h+2*((rng(m)&63)-32),1)
				local receiver<const> = set.pick(m,a.side,a.x+dx//32,a.y+dy//32,a)
				local dir<const> = geo.polar(receiver.x-a.x,receiver.y-a.y)
				local d<const> = ((dir-h+128)&255)-128
				a.facing=(h+math.max(-32,math.min(32,d)))&255
			else a.facing=(h+((rng(m)%3)-1)*16)&255 end
		end
		if throwing then
			local oct<const> = ((a.facing+16)&255)>>5
			base=0x1528+6*(oct-(oct>4 and 2 or 1))
			pair(a,base,base+4,1)
		else player.stand(a,((a.facing+16)&255)>>5) end
		wait()
		if g.age>=124 then
			if human and a.command&48~=48 then break end
			remaining=remaining-1
		end
	until remaining<0
	if throwing then
		set.whistle(m)
		for n=0,11 do
			local graphic<const> = base+(n>>2)
			if n<8 then pair(a,graphic,graphic+4,a.facing>=128 and 255 or 1)
			else a.graphic=graphic;a.layer2=0;a.plain=0 end
			wait()
			if n==8 then
				local dx<const>,dy<const> = geo.vector(a.facing,1)
				b.parked=false
				pass(m,a,a.x+dx//32,a.y+dy//32,32);b.flags=b.flags|0x400
			end
		end
		a.graphic=base+3
		for i=1,30 do wait() end
		a.throw_pose=false
	else
		local dx<const>,dy<const> = geo.vector(a.facing,1)
		pass(m,a,b.x//65536+dx//16,b.y//65536+dy//16,48)
		b.flags=b.flags|0x400;set.whistle(m)
		pose.start(a,0x159,249)
		repeat player.publish(a);wait();pose.advance(a) until a.action==0
	end
	player.stand(a,((a.facing+16)&255)>>5)
	for i=1,30 do wait() end
	a.set_task=nil;a.place=0;a.target=a.facing;a.task=0;a.remaining=0
end
return {take=take}
