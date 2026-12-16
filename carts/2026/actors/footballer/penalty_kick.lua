local actions<const> = require('game/switches').actions
local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local rules<const> = require('rules/penalty_kick')
local random<const> = require('game/random').advance
local commands<const>: *u8 = rules.cpu_directions
rodata direction: u8[] = {0xc0,0xb4,0xcc,0xc0}

-- 18702 reads the live stick at foot contact, not when power is locked.
local strike<const> = function(match)
	local kick<const>,ball<const> = match.shootout,match.ball
	local cmd
	if kick.taker then cmd=(~(match.keys>>kick.taker.shift))&15
	else cmd=commands[random(match)%6] end
	local horizontal<const> = (cmd>>2)&3
	local target=(~horizontal)&3
	if target==3 then target=0 end
	local weak<const> = kick.power<=rules.weak_power
	ball.speed=weak and kick.power or 104
	ball.heading=direction[horizontal]
	ball.vz=0x280000
	if cmd&1==0 or (target==0 and kick.power==rules.full_power) then
		ball.vz=weak and 0x140000 or 0x3c0000
		target=target+rules.high_centre
	end
	kick.target,kick.flight_age=target,0
	sound.play(cues.kick)
end

-- A cabinet role, not necessarily a footballer on the pitch.
local prepare<const> = function(match,kick)
	kick.power,kick.fill,kick.locked=0,0,false
	kick.shooter_kit=kick.taker and kick.taker.captain.kit or kick.side
	if kick.taker then kick.timer=299
	else
		kick.timer=90+(random(match)&63)
		kick.aim_full=random(match)&63<match.difficulty
	end
	kick.motion=match.timelines:play('penalty_motion')
end

local meter<const> = function(match,kick)
	local full<const> = rules.full_power
	local power=kick.power+2
	if power>full then power=0 end
	-- 2ce64 draws the sampled fill before the lock strobe adds its step.
	kick.fill=power
	kick.timer=kick.timer-1
	if kick.taker then
		kick.locked=match.keys&actions[kick.taker.port]~=0 or kick.timer<0
	else
		kick.locked=(kick.aim_full and power==full-2) or (kick.timer<0 and power>=56)
	end
	if kick.locked then
		kick.timer=0 -- 18604: next stance turn confirms the latched power.
		-- af4 / 2d1ae: the lock strobe adds one step. A full-power
		-- attempt can finish one unit short depending on the low bits.
		power=power+2
		if power>full then power=0
		elseif power==full and random(match)&3~=0 then power=full-1 end
	end
	kick.power=power
end

return {prepare=prepare, meter=meter, strike=strike}
