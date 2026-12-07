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

local lift<const> = function(striker,pc,h,z,vz)
	striker.air_phase=jump;striker.air_pc=pc;striker.air_hold=prog[pc]+1
	striker.air_dx,striker.air_dy=geo.vector(h,striker.dribble+striker.boost)
	striker.draw_z=z;striker.air_vz=vz
end
local advance<const> = function(match,striker)
	local ball<const>,kind<const> = match.ball,striker.aerial
	if striker.action~=0 then
		poses.advance(striker)
		if striker.action~=0 then return true end
	end
	if striker.air_phase==wind then
		if kind<=long_volley then
			if match.owner==striker then ball.z=ball.z&65535;kick.launch(match,striker,striker.target,54,0x2a0000) end
			if kind==short_volley then poses.start(striker,0x56f,92,4) else poses.start(striker,0x587,121,4) end
			striker.air_phase=recover;return true
		elseif kind==falling or kind==turning then
			if match.owner==striker then ball.z=(0xc0<<16)|(ball.z&65535);kick.launch(match,striker,striker.target,63,0x1e0000) end
			if kind==falling then poses.start(striker,0x557,138);striker.air_phase=fall;return true end
			lift(striker,219,striker.target,0,32)
		elseif kind==heel then
			if match.owner==striker then ball.z=(0x80<<16)|(ball.z&65535);kick.launch(match,striker,striker.target,63,0x200000) end
			poses.start(striker,striker.air_base+3,152,1);striker.air_phase=fall;return true
		elseif kind==overhead then
			lift(striker,215,striker.target,0x40,16);striker.air_dx,striker.air_dy=geo.vector(striker.target,24)
		else
			ball.flags=ball.flags|0x800;lift(striker,237,striker.target,0,36)
		end
	elseif striker.air_phase==fall then
		if kind==heel then poses.start(striker,0x2b9,156);striker.air_phase=recover;return true end
		lift(striker,146,striker.target,0xc0,0)
	end
	if striker.air_phase==jump then
		local z<const> = striker.draw_z+striker.air_vz
		if z<0 then
			striker.draw_z=0;striker.kick_graphic=0
			if kind==header then striker.aerial=0;return false end
			if kind==overhead then poses.start(striker,0x5d7,211)
			else poses.start(striker,0x2c9,140) end
			striker.air_phase=recover;return true
		end
		striker.draw_z=z;striker.air_vz=striker.air_vz-3
		striker.x,striker.y=striker.x+striker.air_dx//65536,striker.y+striker.air_dy//65536
		local raw<const> = prog[striker.air_pc+1]
		local face<const> = ((striker.facing+16)&255)>>5
		striker.kick_graphic=(raw&0x3fff)+(kind==twisting and face>>1 or face)
		if striker.has_ball then
			local x,y=striker.x,striker.y
			if kind==twisting then
				local dx<const>,dy<const> = geo.vector(striker.facing,0x50)
				x,y=x+dx//65536,y+dy//65536
			end
			ball.x=(x<<16)|(ball.x&65535);ball.y=(y<<16)|(ball.y&65535)
			ball.z=((z+(kind==overhead and 0x100 or 0x80))<<16)|(ball.z&65535)
			if raw==0x453f or raw==0x45cf or raw==0x4623 then kick.launch(match,striker,striker.target,63,0x1a0000) end
		end
		striker.air_hold=striker.air_hold-1
		if striker.air_hold==0 then striker.air_pc=striker.air_pc+2;striker.air_hold=prog[striker.air_pc]+1 end
		return true
	elseif striker.air_phase==slide then
		-- afae: here a zero *between* lists releases the ball; ffff
		-- terminates the follow-through. The step is on world X.
		if striker.air_hold==0 then
			striker.air_pc=striker.air_pc+2
			if prog[striker.air_pc]==0 then
				if match.owner==striker then kick.launch(match,striker,striker.target,63,0x1e0000) end
				striker.air_pc=striker.air_pc+1
			end
			if prog[striker.air_pc]==65535 then striker.kick_graphic=0;striker.aerial=0;return false end
			striker.air_hold=prog[striker.air_pc]+1
		end
		striker.x=striker.x+striker.air_dx;striker.kick_graphic=prog[striker.air_pc+1]
		if striker.has_ball then
			ball.x=(striker.x<<16)|(ball.x&65535);ball.y=(striker.y<<16)|(ball.y&65535);ball.z=(0x100<<16)|(ball.z&65535)
		end
		striker.air_hold=striker.air_hold-1;return true
	end
	striker.aerial=0;return false
end

local begin<const> = function(match,striker,t,prev,high)
	local ball<const> = match.ball
	local h<const> = striker.target
	local kind=short_volley
	if high then
		-- 9ed6 simulates button A with a direction for the receiving
		-- actor. Its candidate step is scanned, not written to X/Y.
		local x<const>,y<const> = player.run(striker);scan(match,striker,x,y)
		striker.held_ticks=0x8001
		local delta<const> = (prev-h+16)&0xe0
		if delta==0 then kind=((h&0x60)==0x40 or (t&1)==0) and header or falling
		elseif delta==32 or delta==224 then kind=(t&1)==0 and short_volley or long_volley
		elseif delta==128 then
			if (h&0x60)==0x40 or (t&255)>=0xaa then kind=overhead
			elseif (t&255)<0x55 then kind=heel else kind=scissors end
		else kind=(t&1)==0 and turning or twisting end
	end
	striker.aerial=kind;striker.air_phase=wind
	if kind~=twisting then striker.facing=h end
	if kind==short_volley then poses.start(striker,0x567,89,4)
	elseif kind==long_volley then poses.start(striker,0x57b,117,4)
	elseif kind==header then
		ball.flags=ball.flags|0x800;lift(striker,126,h,0,36);advance(match,striker)
	elseif kind==falling then
		ball.flags=ball.flags|0x800;ball.vx,ball.vy=0,0
		poses.start(striker,0x54f,136)
	elseif kind==heel or kind==scissors then
		ball.flags=ball.flags|0x800
		-- ceae: the original also quantizes the kick heading in the
		-- four sectors nearest vertical.
		local left<const> = h>64 and h<192
		if h>32 and h<=64 then striker.target=32 elseif h>64 and h<96 then striker.target=96
		elseif h>160 and h<192 then striker.target=160 elseif h>=192 and h<224 then striker.target=224 end
		striker.facing=striker.target
		if kind==heel then striker.air_base=0x597+(left and 0 or 6);poses.start(striker,striker.air_base,148,1)
		else
			striker.air_pc=left and 164 or 186;striker.air_dx=left and -16 or 16
			striker.air_hold=prog[striker.air_pc]+1;striker.air_phase=slide;advance(match,striker)
		end
	elseif kind==overhead then ball.flags=ball.flags|0x800;poses.start(striker,0x5b7,208)
	elseif kind==turning then ball.flags=ball.flags|0x800;poses.start(striker,0x5ef,225)
	else
		local mid=(striker.facing+h)>>1
		if ((h-mid+64)&255)>=128 then mid=mid+128 end
		striker.facing=mid&255;poses.start(striker,0x617,234,4)
	end
end
return {begin=begin,advance=advance}
