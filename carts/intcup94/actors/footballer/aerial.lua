local field_kit<const> = require('content/footballer_poses')
local timing<const> = require('content/action_timing')
local geo<const> = require('game/geometry')
local kick<const> = require('game/kick')
local poses<const> = require('actors/footballer/pose')
local scan<const> = require('game/relations').scan
local art<const> = require('content/aerial_poses')

-- The first-touch branch (a2f0) selects a different *program*, not just
-- different art for the same ball. ae4e/aea6 release between two lists;
-- cb0c/cb98 release at a particular pose while the actor is in flight.
local short_volley<const>,long_volley<const>,header<const>,falling<const> = 1,2,3,4
local heel<const>,scissors<const>,overhead<const>,turning<const>,twisting<const> = 5,6,7,8,9
local wind<const>,jump<const>,slide<const>,recover<const>,fall<const> = 1,2,3,4,5

local lift<const> = function(striker,flight,heading,height,vertical_speed)
	striker.air_phase=jump;striker.air_strip=flight;striker.air_cell=1;striker.air_hold=flight[1].ticks
	striker.air_dx,striker.air_dy=geo.vector(heading,striker.dribble+striker.boost)
	striker.draw_z=height;striker.air_vz=vertical_speed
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
			if kind==short_volley then poses.start(striker,field_kit.short_follow,timing.short_volley_follow,4) else poses.start(striker,field_kit.long_follow,timing.long_volley_follow,4) end
			striker.air_phase=recover;return true
		elseif kind==falling or kind==turning then
			if match.owner==striker then ball.z=(0xc0<<16)|(ball.z&65535);kick.launch(match,striker,striker.target,63,0x1e0000) end
			if kind==falling then poses.start(striker,field_kit.falling_follow,timing.falling_follow);striker.air_phase=fall;return true end
			lift(striker,art.turning,striker.target,0,32)
		elseif kind==heel then
			if match.owner==striker then ball.z=(0x80<<16)|(ball.z&65535);kick.launch(match,striker,striker.target,63,0x200000) end
			poses.start(striker,striker.air_base+3,timing.heel_volley_follow,1);striker.air_phase=fall;return true
		elseif kind==overhead then
			lift(striker,art.overhead,striker.target,0x40,16);striker.air_dx,striker.air_dy=geo.vector(striker.target,24)
		else
			ball.flags=ball.flags|0x800;lift(striker,art.twisting,striker.target,0,36)
		end
	elseif striker.air_phase==fall then
		if kind==heel then poses.start(striker,field_kit.knee_recovery,timing.heel_volley_get_up);striker.air_phase=recover;return true end
		lift(striker,art.falling,striker.target,0xc0,0)
	end
	if striker.air_phase==jump then
		local height<const> = striker.draw_z+striker.air_vz
		if height<0 then
			striker.draw_z=0;striker.kick_graphic=0
			if kind==header then striker.aerial=0;return false end
			if kind==overhead then poses.start(striker,field_kit.overhead_recovery,timing.overhead_get_up)
			else poses.start(striker,field_kit.get_up,timing.falling_get_up) end
			striker.air_phase=recover;return true
		end
		striker.draw_z=height;striker.air_vz=striker.air_vz-3
		striker.x,striker.y=striker.x+striker.air_dx//65536,striker.y+striker.air_dy//65536
		local frame<const> = striker.air_strip[striker.air_cell]
		local facing_octant<const> = ((striker.facing+16)&255)>>5
		striker.kick_graphic=frame.pose+(kind==twisting and facing_octant>>1 or facing_octant)
		if striker.has_ball then
			local x,y=striker.x,striker.y
			if kind==twisting then
				local dx<const>,dy<const> = geo.vector(striker.facing,0x50)
				x,y=x+dx//65536,y+dy//65536
			end
			ball.x=(x<<16)|(ball.x&65535);ball.y=(y<<16)|(ball.y&65535)
			ball.z=((height+(kind==overhead and 0x100 or 0x80))<<16)|(ball.z&65535)
			if frame.kick then kick.launch(match,striker,striker.target,63,0x1a0000) end
		end
		if striker.air_hold then -- the last flight pose is held until the feet touch down
			striker.air_hold=striker.air_hold-1
			if striker.air_hold==0 then
				striker.air_cell=striker.air_cell+1
				striker.air_hold=striker.air_strip[striker.air_cell].ticks
			end
		end
		return true
	elseif striker.air_phase==slide then
		-- AFAE releases the ball between the wind-up and follow-through.
		if striker.air_hold==0 then
			striker.air_cell=striker.air_cell+1
			if striker.air_cell>#striker.air_strip then
				if not striker.air_follow then striker.kick_graphic=0;striker.aerial=0;return false end
				if match.owner==striker then kick.launch(match,striker,striker.target,63,0x1e0000) end
				striker.air_strip=striker.air_follow;striker.air_follow=nil;striker.air_cell=1
			end
			striker.air_hold=striker.air_strip[striker.air_cell].ticks
		end
		striker.x=striker.x+striker.air_dx
		striker.kick_graphic=striker.air_strip[striker.air_cell].pose
		if striker.has_ball then
			ball.x=(striker.x<<16)|(ball.x&65535);ball.y=(striker.y<<16)|(ball.y&65535);ball.z=(0x100<<16)|(ball.z&65535)
		end
		striker.air_hold=striker.air_hold-1;return true
	end
	striker.aerial=0;return false
end

local begin<const> = function(match,striker,field_clock,incoming_heading,high)
	local ball<const> = match.ball
	local aim_heading<const> = striker.target
	local kind=short_volley
	if high then
		-- 9ed6 simulates button A with a direction for the receiving
		-- actor. Its candidate step is scanned, not written to X/Y.
		local x<const>,y<const> = striker:step_for_ai();scan(match,striker,x,y)
		striker.held_ticks=0x8001
		local delta<const> = (incoming_heading-aim_heading+16)&0xe0
		if delta==0 then kind=((aim_heading&0x60)==0x40 or (field_clock&1)==0) and header or falling
		elseif delta==32 or delta==224 then kind=(field_clock&1)==0 and short_volley or long_volley
		elseif delta==128 then
			if (aim_heading&0x60)==0x40 or (field_clock&255)>=0xaa then kind=overhead
			elseif (field_clock&255)<0x55 then kind=heel else kind=scissors end
		else kind=(field_clock&1)==0 and turning or twisting end
	end
	striker.aerial=kind;striker.air_phase=wind
	if kind~=twisting then striker.facing=aim_heading end
	if kind==short_volley then poses.start(striker,field_kit.short_volley,timing.short_volley_windup,4)
	elseif kind==long_volley then poses.start(striker,field_kit.long_volley,timing.long_volley_windup,4)
	elseif kind==header then
		ball.flags=ball.flags|0x800;lift(striker,art.header,aim_heading,0,36);advance(match,striker)
	elseif kind==falling then
		ball.flags=ball.flags|0x800;ball.vx,ball.vy=0,0
		poses.start(striker,field_kit.falling_windup,timing.falling_windup)
	elseif kind==heel or kind==scissors then
		ball.flags=ball.flags|0x800
		-- ceae: the original also quantizes the kick heading in the
		-- four sectors nearest vertical.
		local left<const> = aim_heading>64 and aim_heading<192
		if aim_heading>32 and aim_heading<=64 then striker.target=32 elseif aim_heading>64 and aim_heading<96 then striker.target=96
		elseif aim_heading>160 and aim_heading<192 then striker.target=160 elseif aim_heading>=192 and aim_heading<224 then striker.target=224 end
		striker.facing=striker.target
		if kind==heel then striker.air_base=field_kit.heel_volley+(left and 0 or 6);poses.start(striker,striker.air_base,timing.heel_volley_windup,1)
		else
			striker.air_strip=left and art.scissors_west_windup or art.scissors_east_windup
			striker.air_follow=left and art.scissors_west_follow or art.scissors_east_follow
			striker.air_cell=1;striker.air_dx=left and -16 or 16
			striker.air_hold=striker.air_strip[1].ticks;striker.air_phase=slide;advance(match,striker)
		end
	elseif kind==overhead then ball.flags=ball.flags|0x800;poses.start(striker,field_kit.overhead_windup,timing.overhead_windup)
	elseif kind==turning then ball.flags=ball.flags|0x800;poses.start(striker,field_kit.turning_volley,timing.turning_windup)
	else
		local half_turn=(striker.facing+aim_heading)>>1
		if ((aim_heading-half_turn+64)&255)>=128 then half_turn=half_turn+128 end
		striker.facing=half_turn&255;poses.start(striker,field_kit.twisting_volley,timing.twisting_windup,4)
	end
end
return {begin=begin,advance=advance}
