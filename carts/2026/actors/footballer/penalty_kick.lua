local clips<const> = require('content/penalty_kick')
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
	local weak<const> = kick.power<=48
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

-- This is a cabinet role, not necessarily a footballer on the pitch.
-- The match owns one pair of clips, reused across changes of side.
local prepare<const> = function(match,kick)
	local timelines<const> = match.timelines
	if not timelines:get('penalty_stance') then
		timelines:register('penalty_stance',clips.stance)
		timelines:register('penalty_run',clips.run)
		match:on({event='penalty_contact',handler=strike})
	end
	kick.power,kick.locked=0,false
	kick.opening=kick.kicks==0 and 173 or 49
	kick.shooter_kit=kick.taker and kick.taker.captain.kit or kick.side
	if kick.taker then kick.timer=299
	else
		kick.timer=90+(random(match)&63)
		kick.aim_full=random(match)&63<match.difficulty
	end
	kick.stance=timelines:play('penalty_stance')
end

local meter<const> = function(match,kick)
	local full<const> = rules.full_power
	local power=kick.power+2
	if power>full then power=0 end
	kick.timer=kick.timer-1
	if kick.taker then
		kick.locked=(match.keys>>kick.taker.shift)&48~=0 or kick.timer<0
	else
		kick.locked=(kick.aim_full and power==full-2) or (kick.timer<0 and power>=56)
	end
	if kick.locked then
		-- af4 / 2d1ae: the lock strobe adds one step. A full-power
		-- attempt can finish one unit short depending on the low bits.
		power=power+2
		if power>full then power=0
		elseif power==full and random(match)&3~=0 then power=full-1 end
	end
	kick.power=power
end

local advance<const> = function(match,kick)
	if kick.stance then
		if kick.age==0 then return end -- setup already sampled the first pose
		if kick.age>=kick.opening and not kick.locked then meter(match,kick) end
		local timelines<const> = match.timelines
		if timelines:advance('penalty_stance').wrapped and kick.locked then
			timelines:stop('penalty_stance')
			kick.stance=nil
			kick.run=timelines:play('penalty_run')
		end
	elseif kick.run and match.timelines:advance('penalty_run').ended then
		kick.run=nil
	end
end

return {prepare=prepare,advance=advance}
