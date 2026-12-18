local field_kit<const> = require('content/footballer_poses')
local geo<const> = require('game/geometry')
local s16<const> = require('game/words').signed16
local divs<const> = require('game/words').divs
local project<const> = require('video/camera').project
local cosine<const>: *u16 = geo.cosine

-- 240be, not the quantised joystick turn: the last partial step lands
-- on the exact byte; a half-turn goes in the positive direction.
local turn<const> = function(footballer,h)
	local d<const> = (footballer.facing-h)&255
	if d<128 then footballer.facing=(footballer.facing-math.min(8,d))&255
	else footballer.facing=(footballer.facing+math.min(8,256-d))&255 end
end

-- 24168/2417e/2512a: the animation accumulator is a word, distinct
-- from the moving coordinates; 2512a shows a different five-step gait.
local stride<const> = function(footballer,speed,base,limit,look)
	local n<const> = footballer.scene_frac+(speed<<16)//72
	if n>=65536 then footballer.scene_step=(footballer.scene_step+8)%limit end
	footballer.scene_frac=n&65535
	local oct<const> = (((look or footballer.facing)+16)&255)>>5
	footballer.graphic=base+footballer.scene_step+oct
end

-- 24106/24212: DIVS.L in both axes; latch the point reached, not a snap
-- to the destination. 24252 can consume two steps on a single *offscreen*
-- tick while returning home. The second step has no facing or pose call.
local leg<const> = function(footballer,x,y,speed)
	local dx<const>,dy<const> = x-footballer.x,y-footballer.y
	local h<const>,distance<const> = geo.polar(dx,dy)
	local n<const> = distance//speed
	if n==0 then return h,1,dy,dx end
	return h,n,divs(dx<<16,n),divs(dy<<16,n)
end
-- One retained route per player. A route can finish between two field
-- turns: the next action then consumes the current turn, not an idle pose.
local straight<const> = function(player,route)
	route.heading,route.remaining,route.vx,route.vy=leg(player,route.x,route.y,route.speed)
	route.fx,route.fy=player.x<<16,player.y<<16
	route.linear=true
end

local travel<const> = function(player,x,y,speed,control,quick,clamp)
	local route<const> = player.route
	route.x,route.y,route.speed=x,y,speed
	route.quick,route.clamp=quick,clamp
	route.control=control;route.look=nil
	if control then
		route.linear=false;route.remaining=0;route.allowance=96
	else straight(player,route) end
end

-- 24302/2432e/2440e: sample heading once per group. Double the
-- extracted high word, not the original velocity.
local bend<const> = function(player,route,heading,control,speed,orbit)
	local step<const> = control&255
	local d<const> = (heading-player.facing)&255
	if d<step or d>=256-step then
		player.facing=heading
		if route.control then return true end
		-- 24406 keeps the remainder; 24394 snaps to the requested facing.
		if orbit then player.facing=(heading+(d<128 and -step or step))&255 end
	else player.facing=(player.facing+(d<128 and step or -step))&255 end
	route.vx=(s16(cosine[player.facing])*speed >>> 16)*2
	route.vy=(s16(cosine[(player.facing+192)&255])*speed >>> 16)*2
	route.remaining=1+(control>>8)
end

-- A chase samples one bend at a time; a new target and any random
-- variation are chosen by the player only when this one has finished.
local chase<const> = function(player,heading,control,speed,orbit,look)
	local route<const> = player.route
	route.control=nil;route.linear=false;route.clamp=true
	route.speed=speed;route.look=look
	bend(player,route,heading,control,speed,orbit)
end

local advance<const> = function(player,match)
	local route<const> = player.route
	if route.remaining==0 then
		if route.linear or not route.control then return false end
		local control<const> = route.control
		route.allowance=route.allowance+(control&255)
		if route.allowance>=256 or bend(player,route,geo.polar(route.x-player.x,route.y-player.y),control,route.speed,false) then
			straight(player,route)
		end
	end
	route.remaining=route.remaining-1
	if route.linear then
		turn(player,route.heading)
		route.fx,route.fy=route.fx+route.vx,route.fy+route.vy
		player.x,player.y=route.fx >>> 16,route.fy >>> 16
		if route.clamp and player.y>0x1980 then player.y=0x1980 end
		stride(player,route.speed,field_kit.run,80)
		if route.quick and route.remaining>0 then
			local _<const>,sx<const>,sy<const> = project(match,player.x,player.y,0)
			if ((sx+208)&65535)>=416 or ((sy+80)&65535)>=336 then
				route.fx,route.fy=route.fx+route.vx,route.fy+route.vy
				player.x,player.y=route.fx >>> 16,route.fy >>> 16
				route.remaining=route.remaining-1
			end
		end
	else
		player.x,player.y=player.x+route.vx,player.y+route.vy
		if route.look then
			-- 2512A clips the drawing only. 2434A reloads the actual
			-- position, unlike 24168 which limits the run itself.
			player.air_y=math.min(player.y&65535,0x19f0)
			stride(player,route.speed,field_kit.circle,40,route.look)
		else
			if route.clamp and player.y>0x1980 then player.y=0x1980 end
			stride(player,route.speed,field_kit.run,80)
		end
	end
	return true
end

return {leg=leg,travel=travel,chase=chase,advance=advance,turn=turn,stride=stride}
