local weight<const> = require('rules/highlights')
local pitch<const> = require('rules/pitch')
local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local ball_flags<const> = require('rules/ball_flags')
local camera<const> = require('video/camera')
local geo<const> = require('game/geometry')
local s16<const> = require('game/words').signed16
local ball_actor<const> = {}
setmetatable(ball_actor, { __index = world_object })

-- x/y/z are signed 16.16; these are the live registers, not the truncated
-- actor-record words. Their integer half is exposed by the original stores.
function ball_actor.register()
	prefab.define({
		def_id = 'ball',
		class = ball_actor,
		defaults = {parked=false,contact_delay=0,kicks=0,land_x=0,land_y=0,land_ticks=0,x=0,y=0xe80<<16,z=0,vx=0,vy=0,vz=0,speed=0,heading=0xc0,flags=0,
		old_speed=0,old_heading=0xc0,last_x=0,last_y=0,radius=0xe0,inner=0x58,spin=0},
	})
end

-- 83a6..845e: leave the fractional halves alone when pulling the ball
-- toward the boot. A still player cancels horizontal speed, not gravity.
function ball_actor:follow_boot(footballer)
	if footballer.x==self.last_x and footballer.y==self.last_y then self.speed=0 end
	self.last_x,self.last_y=footballer.x,footballer.y
	local angle<const>,dist=geo.polar((self.x >>> 16)-footballer.x,(self.y >>> 16)-footballer.y)
	local d<const> = ((angle-footballer.facing+128)&255)-128
	local reposition=false
	if d==0 then
		if dist>self.radius then dist=self.radius;reposition=true
		elseif dist<self.inner then dist=self.inner;reposition=true end
	else
		dist=math.min(dist,self.radius)
		local size<const> = math.abs(d)
		if size<=8 then self.heading=footballer.facing
		else
			local step<const> = size>32 and 16 or 8
			self.heading=(self.heading&0xff00)|((self.heading+(d<0 and step or -step))&255)
			dist=dist-(dist>>3)
		end
		reposition=true
	end
	if reposition then
		local dx<const>,dy<const> = geo.vector(self.heading,dist)
		self.x=((footballer.x+(dx >>> 16))<<16)|(self.x&65535)
		self.y=((footballer.y+(dy >>> 16))<<16)|(self.y&65535)
	end
	if dist<=self.inner then self.speed,self.vz=0x22,-0x130000 end
end

-- 82b0..83a4 applies gravity first. Soft and hard contacts both clear
-- bit 12; the soft branch decays ground speed only on even game ticks.
function ball_actor:advance_flight(position,tick)
	if self.old_speed~=self.speed or self.old_heading~=self.heading then
		self.old_speed,self.old_heading=self.speed,self.heading
		self.vx,self.vy=geo.vector(self.heading,s16(self.speed))
	end
	position.x,position.y=position.x+self.vx,position.y+self.vy
	if (self.flags & ball_flags.powered)==0 then
		self.vz=math.max(-0x800000,self.vz-((self.flags & 0x2000)~=0 and 0x1a000 or 0x1e000))
		position.z=position.z+self.vz
		if position.z<0 then
			local hard<const> = self.vz < -0xd0000
			self.flags=self.flags & 0xefff
			if hard then
				self.vz=(-self.vz)>>1
				if self.speed>32 or (self.vz>0x200000 and (position.y>>16)<=0x1a00) then
					self.scene.members.match.field_effects:spray(position.x >>> 16,position.y >>> 16,self.heading)
				end
			else self.vz=0 end
			position.z=0
			if hard or tick&1==0 then
				self.speed=self.speed-(self.speed>>2)
				if self.speed<=4 then self.speed=0 end
			end
		end
	end
end

-- 181C6 / 191CA: a new spot replaces the integer coordinates, not
-- the field task's subpixel position.
function ball_actor:spot(x,y,z)
	self.x=(x<<16)|(self.x&65535)
	self.y=(y<<16)|(self.y&65535)
	self.z=(z<<16)|(self.z&65535)
	self.speed,self.vz,self.vx,self.vy,self.old_speed=0,0,0,0,0
end

function ball_actor:advance(tick)
	self:advance_flight(self,tick)
	-- 7cb4..7cf6: on service re-entry clear only the out flags
	-- whose plane is actually back in bounds.
	if self.flags&ball_flags.reentering~=0 then
		if math.abs(self.x >>> 16)<pitch.goal_line then self.flags=self.flags & ball_flags.clear_end_plane end
		if (((self.y >>> 16)-pitch.touchline)&65535)<=pitch.playing_width then self.flags=self.flags & ball_flags.clear_touchline end
		if self.flags & ball_flags.boundary_mask==0 then self.flags=self.flags&~ball_flags.reentering end
	end
end

-- 7FD0 skips both animation clocks, not the powered trail. Sample the
-- field lens here, before task 4D shakes the camera, even on undrawn ticks.
function ball_actor:animate(match,tick)
	local x<const>,y<const> = self.x >>> 16,self.y >>> 16
	local scale<const> = camera.project(match,x,y,self.z >>> 16)
	if scale>=0 and scale<=0x80000 then
		self.spin=(self.spin+self.speed)&65535
		if self.flags&ball_flags.hyper~=0 then match.chroma=(match.chroma+1)%31 end
	end
	if self.flags&ball_flags.power_mask~=0 and tick&1==0 then match.field_effects:spray(x,y) end
end

-- 85f4 / 85ee reflect only the angle byte, not the turn accumulated by D998.
function ball_actor:reflect_x()
	self.heading = (self.heading & 0xff00) | ((128 - self.heading) & 255)
end

function ball_actor:reflect_y()
	self.heading = (self.heading & 0xff00) | ((-self.heading) & 255)
end

-- 7d12..7dcc: only the open goal mouth scores. A frame hit returns the
-- centre one unit inside the pitch without disturbing the fraction.
function ball_actor:resolve_boundaries(open_play)
	local x<const>, y<const> = self.x >>> 16, self.y >>> 16
	local depth<const> = math.abs(x)
	local net<const> = self.scene.members.net
	local aperture = false
	if depth > pitch.goal_line then
		aperture = net:advance(self)
		-- 7D80 precedes the restart gate: a dead ball still hits the frame.
		if aperture and (y < pitch.near_post + pitch.frame_width or y > pitch.far_post - pitch.frame_width
			or self.z >>> 16 > pitch.crossbar - pitch.frame_width) then
			self:emit('goal_frame_hit')
			self.scene.members.match.highlight=weight.woodwork
			self.flags = self.flags & ball_flags.clear_power
			local inside<const> = pitch.goal_line - 1
			self.x = ((x < 0 and -inside or inside) << 16) | (self.x & 65535)
			self:reflect_x()
			return false
		end
		if aperture then net:enter_goal() end
	elseif net.planes ~= 0 then
		net.planes = 0
	end
	if self.flags & ball_flags.boundary_mask == 0 then
		if ((y - pitch.touchline) & 65535) > pitch.playing_width then
			self.flags = self.flags | ball_flags.past_touchline
		elseif depth <= pitch.goal_line then
			return false
		elseif open_play and aperture then
			-- 7DC4 belongs to crossing the line, not scoring after a keeper impact.
			self.flags = self.flags & ~ball_flags.in_net
			return true
		else
			self.flags = self.flags | ball_flags.past_goal_line
		end
		self.exit_x, self.exit_y = x, y
	end
	-- 7eb4: even after the first crossing the ball can reach the barrier.
	if y <= 0 or y >= pitch.outer_wall then
		self.y = ((y <= 0 and 0 or pitch.outer_wall) << 16) | (self.y & 65535)
		self:reflect_y()
		self.speed = self.speed >> 1
	end
	return false
end

-- 852a is the shared release datapath, after the caller's own sound.
function ball_actor:release(owner,footballer,heading,speed,lift)
	if footballer~=owner then return end
	self.flags=(self.flags&0x57ff)|0x1000
	self.released_by=footballer.control
	self.kicks=self.kicks+1
	self.heading,self.speed,self.vz=heading,speed,lift
	footballer.has_ball=false
end

-- 85c8 releases a held ball without imparting velocity or changing last touch.
-- An uncontrolled actor does not overwrite the releasing controller word.
function ball_actor:drop(owner,footballer)
	if self.flags&ball_flags.held==0 or footballer~=owner then return end
	if footballer.control then self.released_by=footballer.control end
	self.flags=self.flags&0x7fff;footballer.has_ball=false
end

return ball_actor
