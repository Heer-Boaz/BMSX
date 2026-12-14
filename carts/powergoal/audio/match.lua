local apu<const> = require('cartlib/apu')
local rom<const> = require('bmsx/assets')
local sources<const> = {
	[0x0a]={rom.audio_pg_sfx0a_addr,rom.audio_pg_sfx0a_len},
	[0x2a]={rom.audio_pg_sfx2a_addr,rom.audio_pg_sfx2a_len},
	[0x52]={rom.audio_pg_sfx52_addr,rom.audio_pg_sfx52_len},
	[0x5b]={rom.audio_pg_sfx5b_addr,rom.audio_pg_sfx5b_len},
	[0x60]={rom.audio_pg_sfx60_addr,rom.audio_pg_sfx60_len},
	[0x67]={rom.audio_pg_sfx67_addr,rom.audio_pg_sfx67_len},
	[0x69]={rom.audio_pg_sfx69_addr,rom.audio_pg_sfx69_len},
	[0x6b]={rom.audio_pg_sfx6b_addr,rom.audio_pg_sfx6b_len},
	[0x6c]={rom.audio_pg_sfx6c_addr,rom.audio_pg_sfx6c_len},
	[0x6d]={rom.audio_pg_sfx6d_addr,rom.audio_pg_sfx6d_len},
	[0x6e]={rom.audio_pg_sfx6e_addr,rom.audio_pg_sfx6e_len},
	[0x6f]={rom.audio_pg_sfx6f_addr,rom.audio_pg_sfx6f_len},
	[0x70]={rom.audio_pg_sfx70_addr,rom.audio_pg_sfx70_len},
	[0x71]={rom.audio_pg_sfx71_addr,rom.audio_pg_sfx71_len},
	[0x74]={rom.audio_pg_sfx74_addr,rom.audio_pg_sfx74_len},
	[0x7c]={rom.audio_pg_sfx7c_addr,rom.audio_pg_sfx7c_len},
	[0x7e]={rom.audio_pg_sfx7e_addr,rom.audio_pg_sfx7e_len},
	[0x88]={rom.audio_pg_sfx88_addr,rom.audio_pg_sfx88_len},
	[0x89]={rom.audio_pg_sfx89_addr,rom.audio_pg_sfx89_len},
	[0x9e]={rom.audio_pg_sfx9e_addr,rom.audio_pg_sfx9e_len},
}
local voice = 0

-- Call order belongs to the game tick, not to the render frame. These
-- recovered command samples are not a substitute for the F3 music sequencer.
local request<const> = function(m, command)
	local i<const> = m.sound_count+1
	m.sounds[i], m.sound_count = command, i
end

local init<const> = function()
	-- 51/52 select the same measured source wave.
	sources[0x51] = sources[0x52]
end

local play<const> = function(m)
	for i = 1, m.sound_count do
		local wave<const> = sources[m.sounds[i]]
		apu.play_badp(wave[1],wave[2],voice,0x10000,0x1000,0,0,apu.filter_coefficient_one,0,0)
		voice = (voice+1) & 7
	end
end

return {request=request, init=init, play=play}
