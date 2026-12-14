local rom<const> = require('bmsx/assets')
local enabled<const> = require('game/sound').enabled
local apu<const> = require('cartlib/apu')
local ticks<const>: *u32 = rom.bin_ic_stand_ticks_addr
local words<const>: *u16 = rom.bin_ic_stand_mix_addr
local programs<const>,strips<const> = {},{}
rodata crowd: word[] = {
	rom.audio_ic_stand_2c_addr, rom.audio_ic_stand_2c_len,
	rom.audio_ic_stand_2d_addr, rom.audio_ic_stand_2d_len,
	rom.audio_ic_stand_2e_addr, rom.audio_ic_stand_2e_len,
	rom.audio_ic_stand_2f_addr, rom.audio_ic_stand_2f_len,
}
for seq=0x2c,0x2f do
	local offset<const> = (seq-0x2c)*2
	local header<const>: *badp_header = crowd[offset]
	strips[seq]={wave=crowd[offset],bytes=crowd[offset+1],rate=header.sample_rate_hz,
		slot=seq-0x20,first=ticks[seq-0x2c],playing=false,gain=0}
end
for i=0,rom.bin_ic_stand_mix_len//2-1,3 do programs[words[i]]=i end

-- 1884 -> EN 81/86. Each strip owns a fixed APU voice: a footstep
-- cannot replace a sustained crowd, and a zone change does not rewind it.
local start<const> = function(cue)
	if not enabled(cue) then return end
	local p<const> = programs[cue]
	local s<const> = strips[words[p+1]]
	if s.playing then apu.stop_slot(s.slot,0) end
	s.gain=words[p+2];s.playing=true;s.pos=s.first
	s.origin=apu.sample_sequence();s.due=s.origin+ticks[s.pos]
end
local stop<const> = function(seq)
	local s<const> = strips[seq]
	if s.playing then apu.stop_slot(s.slot,0);s.playing=false end
end
local update<const> = function(now)
	for seq=0x2c,0x2f do
		local s<const> = strips[seq]
		if s.playing and now-s.due>=0 then
			if ticks[s.pos+1]==0xffffffff then stop(seq)
			else
				-- VBlank publishes the command; retain the score's sample
				-- phase even when that edge lands between two presentations.
				local late<const> = (now-s.due)*s.rate//apu.output_sample_rate_hz
				apu.play_badp(s.wave,s.bytes,s.slot,0x10000,s.gain,late,0,apu.filter_coefficient_one,0,0)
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
				if s.playing then apu.set_slot_gain(s.slot,s.gain) end
			end
		end
	end
end
local interruption<const> = function()
	start(0x3c);stop(0x2d);start(0x3e) -- 123be / 175e4 / 1765c / 176fc / 17d32
end
local resume<const> = function()
	stop(0x2f);start(0x6b) -- 17a6c
end
return {start=start,stop=stop,update=update,zone=zone,interruption=interruption,resume=resume}
