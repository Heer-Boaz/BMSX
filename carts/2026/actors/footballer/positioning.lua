local library<const> = require('cartlib/fsm/library')
local flags<const> = require('rules/ball_flags')
local geo<const> = require('game/geometry')
local scan<const> = require('game/relations').scan
local challenge<const> = require('actors/footballer/challenges')
local intercept<const>: *u8 = geo.intercept

local stand<const> = function(self)
	scan(self.scene.members.match, self, self.x, self.y)
	-- 2E7A0: after winning possession, finish turning toward the chosen
	-- direction instead of chasing the ball around the player’s own feet.
	if not self.has_ball then self.target = (self.bearing + 16) & 0xe0 end
	self:turn_toward(self.target)
	self.last_face = self.facing
	if not self.has_ball and self.distance <= 0x400 then self:set_ready_stance() end
end

-- 2E6B4: movement and facing correction shared by runs into space
-- and direct pursuit. Only the former slows near its destination.
local run_step<const> = function(match,player)
	player.x, player.y = player:step_for_ai()
	scan(match, player, player.x, player.y)
	local turn<const> = (player.target - player.facing) & 255
	if turn < 128 and player.turn_sign < 0 then
		player.turn_sign = 1
		if turn <= 64 then player.facing = player.last_face end
	elseif turn >= 128 and player.turn_sign >= 0 then
		player.turn_sign = -1
		if turn >= 192 then player.facing = player.last_face end
	end
	player.last_face = player.facing
	player.moving = true
end

-- 2e672 / 2e7d2: positioning runs and ball pursuit are different tasks.
local position<const> = function(match, player, x, y, stop)
	local heading<const>, distance<const> = geo.polar(x - player.x, y - player.y)
	if distance <= stop then stand(player); return end
	player.boost = player.boost + ((math.min(distance, 640) - 640) >>> 6)
	if ((heading - player.target + 3) & 255) > 6 then player.target = heading end
	run_step(match,player)
end

-- 2FF1A screens the pass on the goal side of the projected landing.
-- 2FFA4 instead challenges directly for the landing spot.
local intercept_landing<const> = function(self,direct)
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	local x<const> = math.max(-0x1980,math.min(0x1980,ball.land_x))
	local y<const> = math.max(0x180,math.min(0x1880,ball.land_y))
	self.aim_x,self.aim_y,self.pursuing=x,y,true
	if direct then
		position(match,self,x,y,32)
	else
		local heading<const> = geo.polar((self.side==0 and 0x1a00 or -0x1a00)-x,0xe80-y)
		local dx<const>,dy<const> = geo.vector(heading,768)
		position(match,self,x+(dx >>> 16),y+(dy >>> 16),64)
	end
end

-- 2FF44 / 2FFBC: after each step either reassess the defender's
-- rank or finish the run before joining the new attack.
local after_interception_step<const> = function(self)
	return self.defending and '/shape' or '/recover'
end

local watch_pass<const> = function(direct)
	return {
		entering_state=function(self)
			local match<const> = self.scene.members.match
			local offscreen<const> = self.screen_x < -240 or self.screen_x >= 240
			self.run_left=math.max(6,(direct and 23 or 20)-(match.difficulty>>2)-self.conceded-match.round
				+(offscreen and 4 or 0)+(math.abs(self.x)>=0x1000 and (direct and 2 or 1) or 0))
			stand(self)
		end,
		update=function(self)
			if self.run_left==0 then
				if not self.defending then return '/recover' end
				return direct and '/landing' or '/lane'
			end
			self.run_left=self.run_left-1
			stand(self)
		end,
	}
end

-- Receiving the ball changes how the next stride is resolved, even
-- before the player is free to choose a new run.
local stride<const> = function(self)
	local match<const> = self.scene.members.match
	local before<const> = self.facing
	local x<const>, y<const> = self:step_for_ai()
	self.moving = true
	scan(match, self, x, y)
	if self.has_ball then
		self.held_ticks = self.held_ticks + 1
		challenge.carry(match, self, x, y, before)
	else
		challenge.shadow(self, x, y)
	end
end

-- 2ee44: screen the goal halfway to the live ball, not the position
-- where the defender started waiting.
local screen_goal<const> = function(self)
	if not self.defending then return '/recover' end
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	local bx<const>, by<const> = ball.x >>> 16, ball.y >>> 16
	local heading<const>, distance<const> = geo.polar(
		bx + (((self.side==0 and 0x1900 or -0x1900) - bx) >>> 1) - self.x, by + ((0xe80 - by) >>> 1) - self.y)
	if distance <= 64 then return '/shape' end
	self.target = heading
	local x<const>, y<const> = self:step_for_ai()
	self.moving = true
	if distance > 512 then
		scan(match, self, x, y)
		challenge.shadow(self, x, y)
	else
		self.x, self.y = x, y
		-- 2eea0 replaces the current mark, not the sweep in progress.
		self.mark = ball
		challenge.face_mark(self, bx, by)
	end
end

-- 2E558 chases the ball; 2E5AE leads it using the World intercept table.
local pursuit_heading<const> = function(self,match,lead)
	local ball<const>, owner<const> = match.ball, match.owner
	local speed = ball.speed
	-- 2E56A / 2E5BC test the team seat count, even before a stick transfer.
	if ball.flags & flags.held ~= 0 and (match.teams[owner.side].count==0 or owner.command & 15 ~= 15) then
		speed = owner.walk + owner.boost
	end
	if speed<=16 then return self.bearing end
	if not lead then return (self.bearing+16)&0xe0 end
	local sector<const> = ((self.bearing-ball.heading+8)&0xf0)>>4
	return (ball.heading+intercept[sector])&0xe0
end

-- 2E4AC: re-evaluate the intercept on every attacking turn.
local chase_loose<const> = function(match,player,primary)
	player.primary_run=primary
	player.pursuing=true
	player.boost=primary and 4 or 3
	player.target=pursuit_heading(player,match,true)
	run_step(match,player)
end

-- 2EFCA keeps the old direction for five shortening steps and a stop.
local brake<const> = function(self)
	self.boost=self.run_left==0 and -self.walk or 2*(self.run_left-6)
	stride(self)
end

local press<const> = function(self)
	local match<const> = self.scene.members.match
	self.target=pursuit_heading(self,match,match.round>1)
	self.pursuing = true
	local phase<const> = (match.field_clock + match.tick) & 7
	self.run_left = math.max(4, 22 + (match.round <= 1 and 3 or 0)
		- ((phase + match.difficulty) >> 2) - self.conceded - match.round)
	stride(self)
end

-- A human team's support defender leads a fast ball instead of
-- committing to the CPU opponent's delayed tackle.
local intercept_pass<const> = function(self)
	local match<const> = self.scene.members.match
	self.target=pursuit_heading(self,match,true)
	self.run_left = 7 - (self.conceded >> 1)
	stride(self)
end

local pursue<const> = function(self)
	if not self.defending then return '/recover' end
	if self.run_left == 0 then
		-- 2FEB8 records only completed runs, including support runs.
		self.pursuit_heading=self.target
		return '/shape'
	end
	self.run_left = self.run_left - 1
	stride(self)
end

-- 30084 has one final stand after its wait. 2E4E2 waits one turn longer.
local recovery<const> = function(delay)
	return {
		entering_state = function(self)
			self.run_left=delay-(self.scene.members.match.difficulty>>3)
			self.pursuing=false
			stand(self)
		end,
		update = function(self)
			if self.run_left==0 then return '/shape' end
			self.run_left=self.run_left-1
			stand(self)
		end,
	}
end

-- Entry consumes the first turn. Only admitted CPU turns count down;
-- a duel, pivot or human controller can own the intervening frames.
local carry_stride<const> = function(self)
	-- 2EC92 / 2EDA0 call 2EFF6 on every stride. A touchline turn
	-- becomes the new course, including for the own-goal check below.
	local heading = self.target
	if (self.y <= 0x2a0 and heading > 128) or (self.y >= 0x1760 and heading < 128) then
		if (heading & 127) == 64 then heading = self.side == 0 and 128 or 0
		else heading = (heading + 63) & 128 end
	end
	if (self.side == 0 and self.x >= 0x1860 and (heading < 64 or heading > 192)) or
		(self.side == 1 and self.x <= -0x1860 and heading > 64 and heading < 192) then
		heading = heading < 128 and 64 or 192
	end
	self.target = heading
	self.boost = self.boost + self.carry_boost
	stride(self)
end

local register<const> = function()
	library.register('positioning', {
		initial = 'shape',
		on = { interrupted = '/shape', leave_position = '/shape', receive_ball = '/shape' },
		states = {
			shape = {},
			-- 9E9E: a restarted field task watches the ball directly until
			-- the celebration releases it, even after losing the joystick.
			watch_ball = {
				entering_state=function(self)
					-- 9E9E forces BC60 to begin a fresh seven-turn stance.
					self.gait,self.side_gait=0,0
					self.mark=self.scene.members.match.ball
				end,
				update=function(self)
					local ball<const> = self.mark
					self.target=geo.polar((ball.x >>> 16)-self.x,(ball.y >>> 16)-self.y)
					self:turn_toward(self.target)
					self:set_ready_stance()
				end,
			},
			lane = {
				entering_state=function(self) intercept_landing(self,false) end,
				update=after_interception_step,
			},
			landing = {
				entering_state=function(self) intercept_landing(self,true) end,
				update=after_interception_step,
			},
			watch_lane = watch_pass(false),
			watch_landing = watch_pass(true),
			watch = {
				entering_state = function(self)
					local match<const> = self.scene.members.match
					local offscreen<const> = self.screen_x < -240 or self.screen_x >= 240
					self.run_left = math.max(5, 20 + (match.round <= 1 and 3 or 0)
						- (match.difficulty >> 2) - self.conceded - match.round
						+ (offscreen and 8 or 0) + (math.abs(self.x) >= 0x1200 and 1 or 0))
					stand(self)
				end,
				update = function(self)
					-- The reaction delay survives a turnover (2e7c2).
					if self.run_left == 0 then
						if self.defending and not self.has_ball then return '/press' end
						return '/recover' -- 2FE20 → 30084
					end
					self.run_left = self.run_left - 1
					stand(self)
				end,
			},
			brake = {
				entering_state = function(self)
					self.run_left=5
					brake(self)
				end,
				update = function(self)
					if self.run_left==0 then return self.defending and '/press' or '/recover' end
					self.run_left=self.run_left-1
					brake(self)
				end,
			},
			press = { entering_state = press, update = pursue },
			intercept = { entering_state = intercept_pass, update = pursue },
			cover_delay = {
				entering_state = function(self)
					self.run_left = 15
					stand(self)
				end,
				update = function(self)
					if self.run_left == 0 then
						if not self.defending then return '/recover' end
						if not self.has_ball and self.distance >= 0x300 then return '/cover' end
						return '/shape'
					end
					self.run_left = self.run_left - 1
					stand(self)
				end,
			},
			cover = { entering_state = screen_goal, update = screen_goal },
			carry = {
				entering_state = carry_stride,
				update = function(self)
					if self.defending or self.run_left == 0 then return '/shape' end
					self.run_left = self.run_left - 1
					carry_stride(self)
				end,
			},
			recover = recovery(11),
			release_lane = recovery(12),
			hold_space = {
				entering_state = function(self)
					self.run_left = 12
					stand(self)
				end,
				update = function(self)
					if self.run_left == 0 then return '/shape' end
					self.run_left = self.run_left - 1
					stand(self)
				end,
			},
		},
	})
end

return { register = register, stand = stand, position = position, chase_loose = chase_loose }
