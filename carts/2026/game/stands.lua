local rom<const> = require('bmsx/assets')
local enabled<const> = require('game/sound').enabled
local apu<const> = require('cartlib/apu')
local ticks<const>: *u32 = rom.bin_ic_stand_ticks_addr
local words<const>: *u16 = rom.bin_ic_stand_mix_addr
local programs<const>,strips<const> = {},{}
local mixer<const> = require('audio/mixer')
local clock<const>: *word = apu.sample_sequence
for seq=0x2c,0x2f do
	strips[seq]={mask=0,first=ticks[seq-0x2c],playing=false,gain=0}
end
for i=0,rom.bin_ic_stand_mix_len//2-1,4 do programs[words[i]]=i end

local start<const> = function(cue)
	if not enabled(cue) then return end
	local p<const> = programs[cue]
	local s<const> = strips[words[p+1]]
	if s.playing then mixer.stop(s) end
	s.patch=words[p+3];s.gain=words[p+2];s.playing=true;s.pos=s.first
	s.origin=*clock;s.due=s.origin+ticks[s.pos]
end
local stop<const> = function(seq)
	local s<const> = strips[seq]
	if s.playing then mixer.stop(s);s.playing=false end
end
local update<const> = function(limit)
	for seq=0x2c,0x2f do
		local s<const> = strips[seq]
		if s.playing and limit-s.due>=0 then
			if ticks[s.pos+1]==0xffffffff then stop(seq)
			else
				if s.pos~=s.first then mixer.stop(s) end
				mixer.note(s,mixer.crowd,s.due,s.patch,0,s.gain,0x40004000,limit)
				s.pos=s.pos+1;s.due=s.origin+ticks[s.pos]
			end
		end
	end
end

-- 7f7e: unsigned word magnitude, clamp, DIVU 0533; the ball task
-- posts two 86 packets only on entry into a different fifth of the pitch.
local zone<const> = function(match)
	local z<const> = math.min(math.abs(match.ball.x//65536),0x19fe)//0x533
	if match.stand_zone~=z then
		match.stand_zone=z
		for i=0,1 do
			local cue<const> = 0x6d+5*i+z
			if enabled(cue) then
				local p<const> = programs[cue]
				local s<const> = strips[words[p+1]]
				s.gain=words[p+2]
				if s.playing then mixer.gain(s,s.gain,*clock) end
			end
		end
	end
end
local opening<const> = function()
	start(0x3c);start(0x6b) -- 3ba6, 3bb0
end
local interruption<const> = function()
	start(0x3c);stop(0x2d);start(0x3e) -- 123be / 175e4 / 1765c / 176fc / 17d32
end
local resume<const> = function()
	stop(0x2f);start(0x6b) -- 17a6c
end
return {start=start,stop=stop,update=update,zone=zone,opening=opening,interruption=interruption,resume=resume}
