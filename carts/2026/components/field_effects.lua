local base<const> = require('cartlib/component/base_component')
local boot<const> = require('game/flying_boot')
local content<const> = require('content/field_effects')
local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local random<const> = require('game/random').longword

local effects<const> = {}
effects.__index = effects
setmetatable(effects, { __index = base })

-- 775a/778e: the whole field shares eleven slots. Allocation and update
-- both run in slot order, even after holes appear in the active prefix.
local capacity<const> = 11
function effects.new(owner)
	local self<const> = setmetatable(base.new(owner), effects)
	self.slots, self.draws = {}, {}
	self.used, self.visible = 0, 0
	for i = 1, capacity do
		self.slots[i] = { base = 0, frame = 0 }
	end
	return self
end

function effects:on_attach()
	self.owner.field_effects = self
end

function effects:on_detach()
	self.owner.field_effects = nil
end

function effects:reserve(effect, x, y)
	local slots<const> = self.slots
	for i = 1, capacity do
		local particle<const> = slots[i]
		if not particle.effect then
			particle.effect, particle.x, particle.y = effect, x, y
			particle.starting = true
			self.used = math.max(self.used, i)
			return particle
		end
	end
end

function effects:lose_boot(taker)
	local particle<const> = self:reserve(content.boot, taker.x, taker.y)
	if not particle then return false end
	particle.starting = false
	boot.launch(self.owner, particle, taker)
	return true
end

-- 838e writes the bounce heading into the word later used for the
-- sprite base. 80aa (the powered trail) deliberately leaves it alone.
function effects:spray(x,y,heading)
	local particle<const> = self:reserve(content.spray, x, y)
	if particle and heading then particle.base = heading end
end

-- Both draws belong to the Timeline key even if all slots are occupied.
-- The launch velocities are rolled later, on the particle's first turn.
local scatter<const> = function(self)
	local match<const> = self.owner
	local y<const> = self.debris_y + (random(match) & 1023)
	local kind<const> = 1 + (((random(match) & 65535) * 3) >> 16)
	self:reserve(content.debris[kind], self.debris_x, y)
end

function effects:on_bind()
	local match<const> = self.owner
	self.shake = match.timelines:register('net_shake', content.shake)
	match:on({ event = 'net_debris', subscriber = self, handler = scatter })
end

local deferred<const> = {snap_to_start=false}
function effects:shake_net(keeper)
	local match<const> = self.owner
	self.shake_origin = match.scroll_x
	self.debris_x, self.debris_y = keeper.x < 0 and -0x1f00 or 0x1f00, keeper.y
	match.timelines:play('net_shake',deferred)
end

local launch<const> = function(match, particle, effect)
	particle.starting = false
	if effect == content.spray then
		particle.base = effect.first + (((particle.base + 16) >> 3) & 28)
		particle.y, particle.z = particle.y + 1, 0
		particle.left = effect.duration
	elseif effect == content.floating then
		particle.z = 0x100 + (random(match) & 127)
		particle.vx = (32 + (random(match) & 15)) * (particle.x < 0 and 1 or -1)
		particle.left = -1
	else
		particle.base, particle.z = effect.first, 0
		particle.vx = (32 + (random(match) & 15)) * (particle.x < 0 and 1 or -1)
		particle.vz = 24 + (random(match) & 31)
		particle.frame, particle.left = 0, effect.duration
		sound.play(cues.tumbling_gear)
	end
end

local rise<const> = function(particle)
	particle.z = particle.z + 4
	if particle.left < 0 then
		local speed<const> = particle.vx
		if speed == 0 or speed == -1 then
			-- 10E2E falls through into the first blink step at 10E3C.
			particle.z = particle.z + 4
			particle.left = content.floating.blink
		else
			particle.vx = speed + (speed < 0 and 1 or -1)
			particle.x = particle.x + particle.vx
		end
	end
	if particle.left >= 0 then
		particle.left = particle.left - 1
		if particle.left == 0 then particle.effect = nil; return false end
		if particle.left & 1 ~= 0 then return false end
	end
	particle.frame = (particle.frame + 1) & 65535
	particle.graphic = content.floating.first + ((particle.frame >> 3) & 3)
	return true
end

local tumble<const> = function(particle)
	particle.left = particle.left - 1
	if particle.left == 0 then particle.effect = nil; return false end
	particle.x = particle.x + particle.vx
	particle.vz = particle.vz - 3
	particle.z = particle.z + particle.vz
	if particle.z < 0 then
		particle.vz = (-particle.vz) >> 1
		particle.z = particle.z + particle.vz
		if particle.z < 0 then particle.z, particle.vx = 0, particle.vx // 2 end
	end
	if particle.z >= 8 then
		particle.frame = particle.frame + 0x55
		if particle.frame >= 0x600 then particle.frame = 0 end
	end
	local cell<const> = particle.frame >> 8
	particle.graphic = particle.base + (particle.x < 0 and cell or 5 - cell)
	return true
end

function effects:advance()
	local visible, last = 0, 0
	local net<const> = self.owner.net
	net.graphic = 0
	local slots<const>, draws<const> = self.slots, self.draws
	for i = 1, self.used do
		local particle<const> = slots[i]
		local effect<const> = particle.effect
		if effect == net then
			net:deform(self.owner.ball, particle)
			if particle.effect then last = i end
			if net.graphic ~= 0 then
				visible = visible + 1
				draws[visible] = net
			end
		elseif effect then
			if particle.starting then launch(self.owner, particle, effect) end
			local show
			if effect == content.spray then
				particle.graphic = particle.base + ((effect.duration - particle.left) >> 2)
				particle.left = particle.left - 1
				if particle.left == 0 then particle.effect = nil end
				show = true
			elseif effect == content.boot then show = boot.advance(self.owner, particle)
			elseif effect == content.floating then show = rise(particle)
			else show = tumble(particle) end
			if particle.effect then last = i end
			-- A ball turn may already reuse a retired slot before drawing.
			-- Its published graphic and position survive until the next turn.
			if show then
				particle.draw_kit = effect == content.boot and particle.kit
				particle.draw_x, particle.draw_y, particle.draw_z = particle.x, particle.y, particle.z
				visible = visible + 1
				draws[visible] = particle
			end
		end
	end
	self.visible, self.used = visible, last
end

return effects
