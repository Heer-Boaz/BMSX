local geo<const> = require('game/geometry')
local kick<const> = require('game/kick')
local poses<const> = require('game/poses')
local scan<const> = require('game/relations').scan
local player<const> = require('game/player')
local prog<const>: *u16 = poses.program

-- The first-touch branch (a2f0) selects a different *program*, not just
-- different art for the same ball. ae4e/aea6 release between two lists;
-- cb0c/cb98 release at a particular pose while the actor is in flight.
local short_volley<const>,long_volley<const>,header<const>,falling<const> = 1,2,3,4
local heel<const>,scissors<const>,overhead<const>,turning<const>,twisting<const> = 5,6,7,8,9
local wind<const>,jump<const>,slide<const>,recover<const>,fall<const> = 1,2,3,4,5

local lift<const> = function(a,pc,h,z,vz)
	a.air_phase=jump;a.air_pc=pc;a.air_hold=prog[pc]+1
	a.air_dx,a.air_dy=geo.vector(h,a.dribble+a.boost)
	a.draw_z=z;a.air_vz=vz
end
local advance<const> = function(m,a)
	local b<const>,kind<const> = m.ball,a.aerial
	if a.action~=0 then
		poses.advance(a)
		if a.action~=0 then return true end
	end
	if a.air_phase==wind then
		if kind<=long_volley then
			if m.owner==a then b.z=b.z&65535;kick.launch(m,a,a.target,54,0x2a0000) end
			if kind==short_volley then poses.start(a,0x56f,92,4) else poses.start(a,0x587,121,4) end
			a.air_phase=recover;return true
		elseif kind==falling or kind==turning then
			if m.owner==a then b.z=(0xc0<<16)|(b.z&65535);kick.launch(m,a,a.target,63,0x1e0000) end
			if kind==falling then poses.start(a,0x557,138);a.air_phase=fall;return true end
			lift(a,219,a.target,0,32)
		elseif kind==heel then
			if m.owner==a then b.z=(0x80<<16)|(b.z&65535);kick.launch(m,a,a.target,63,0x200000) end
			poses.start(a,a.air_base+3,152,1);a.air_phase=fall;return true
		elseif kind==overhead then
			lift(a,215,a.target,0x40,16);a.air_dx,a.air_dy=geo.vector(a.target,24)
		else
			b.flags=b.flags|0x800;lift(a,237,a.target,0,36)
		end
	elseif a.air_phase==fall then
		if kind==heel then poses.start(a,0x2b9,156);a.air_phase=recover;return true end
		lift(a,146,a.target,0xc0,0)
	end
	if a.air_phase==jump then
		local z<const> = a.draw_z+a.air_vz
		if z<0 then
			a.draw_z=0;a.kick_graphic=0
			if kind==header then a.aerial=0;return false end
			if kind==overhead then poses.start(a,0x5d7,211)
			else poses.start(a,0x2c9,140) end
			a.air_phase=recover;return true
		end
		a.draw_z=z;a.air_vz=a.air_vz-3
		a.x,a.y=a.x+a.air_dx//65536,a.y+a.air_dy//65536
		local raw<const> = prog[a.air_pc+1]
		local face<const> = ((a.facing+16)&255)>>5
		a.kick_graphic=(raw&0x3fff)+(kind==twisting and face>>1 or face)
		if a.has_ball then
			local x,y=a.x,a.y
			if kind==twisting then
				local dx<const>,dy<const> = geo.vector(a.facing,0x50)
				x,y=x+dx//65536,y+dy//65536
			end
			b.x=(x<<16)|(b.x&65535);b.y=(y<<16)|(b.y&65535)
			b.z=((z+(kind==overhead and 0x100 or 0x80))<<16)|(b.z&65535)
			if raw==0x453f or raw==0x45cf or raw==0x4623 then kick.launch(m,a,a.target,63,0x1a0000) end
		end
		a.air_hold=a.air_hold-1
		if a.air_hold==0 then a.air_pc=a.air_pc+2;a.air_hold=prog[a.air_pc]+1 end
		return true
	elseif a.air_phase==slide then
		-- afae: here a zero *between* lists releases the ball; ffff
		-- terminates the follow-through. The step is on world X.
		if a.air_hold==0 then
			a.air_pc=a.air_pc+2
			if prog[a.air_pc]==0 then
				if m.owner==a then kick.launch(m,a,a.target,63,0x1e0000) end
				a.air_pc=a.air_pc+1
			end
			if prog[a.air_pc]==65535 then a.kick_graphic=0;a.aerial=0;return false end
			a.air_hold=prog[a.air_pc]+1
		end
		a.x=a.x+a.air_dx;a.kick_graphic=prog[a.air_pc+1]
		if a.has_ball then
			b.x=(a.x<<16)|(b.x&65535);b.y=(a.y<<16)|(b.y&65535);b.z=(0x100<<16)|(b.z&65535)
		end
		a.air_hold=a.air_hold-1;return true
	end
	a.aerial=0;return false
end

local begin<const> = function(m,a,t,prev,high)
	local b<const> = m.ball
	local h<const> = a.target
	local kind=short_volley
	if high then
		-- 9ed6 simulates button A with a direction for the receiving
		-- actor. Its candidate step is scanned, not written to X/Y.
		local x<const>,y<const> = player.run(a);scan(m,a,x,y)
		a.held_ticks=0x8001
		local delta<const> = (prev-h+16)&0xe0
		if delta==0 then kind=((h&0x60)==0x40 or (t&1)==0) and header or falling
		elseif delta==32 or delta==224 then kind=(t&1)==0 and short_volley or long_volley
		elseif delta==128 then
			if (h&0x60)==0x40 or (t&255)>=0xaa then kind=overhead
			elseif (t&255)<0x55 then kind=heel else kind=scissors end
		else kind=(t&1)==0 and turning or twisting end
	end
	a.aerial=kind;a.air_phase=wind
	if kind~=twisting then a.facing=h end
	if kind==short_volley then poses.start(a,0x567,89,4)
	elseif kind==long_volley then poses.start(a,0x57b,117,4)
	elseif kind==header then
		b.flags=b.flags|0x800;lift(a,126,h,0,36);advance(m,a)
	elseif kind==falling then
		b.flags=b.flags|0x800;b.vx,b.vy=0,0
		poses.start(a,0x54f,136)
	elseif kind==heel or kind==scissors then
		b.flags=b.flags|0x800
		-- ceae: the original also quantizes the kick heading in the
		-- four sectors nearest vertical.
		local left<const> = h>64 and h<192
		if h>32 and h<=64 then a.target=32 elseif h>64 and h<96 then a.target=96
		elseif h>160 and h<192 then a.target=160 elseif h>=192 and h<224 then a.target=224 end
		a.facing=a.target
		if kind==heel then a.air_base=0x597+(left and 0 or 6);poses.start(a,a.air_base,148,1)
		else
			a.air_pc=left and 164 or 186;a.air_dx=left and -16 or 16
			a.air_hold=prog[a.air_pc]+1;a.air_phase=slide;advance(m,a)
		end
	elseif kind==overhead then b.flags=b.flags|0x800;poses.start(a,0x5b7,208)
	elseif kind==turning then b.flags=b.flags|0x800;poses.start(a,0x5ef,225)
	else
		local mid=(a.facing+h)>>1
		if ((h-mid+64)&255)>=128 then mid=mid+128 end
		a.facing=mid&255;poses.start(a,0x617,234,4)
	end
end
return {begin=begin,advance=advance}
