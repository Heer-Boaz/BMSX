local apu<const> = require('cartlib/apu')
local rom<const> = require('cartlib/rom_dir')
local sources<const> = {}
local voice = 0

-- Call order belongs to the game tick, not to the render frame. These
-- recovered command samples are not a substitute for the F3 music sequencer.
local request<const> = function(m, command)
	local i<const> = m.sound_count+1
	m.sounds[i], m.sound_count = command, i
end

local init<const> = function()
	for _, id in ipairs({0x0a,0x2a,0x52,0x5b,0x60,0x67,0x69,0x6b,0x6c,0x6d,0x6e,0x6f,0x70,0x71,0x74,0x7c,0x7e,0x88,0x89,0x9e}) do
		sources[id] = apu.source(rom.audio(string.format('pg_sfx%02x',id)))
	end
	-- 51/52 select the same measured source wave.
	sources[0x51] = sources[0x52]
end

local play<const> = function(m)
	for i = 1, m.sound_count do
		apu.play_plain(sources[m.sounds[i]],voice)
		voice = (voice+1) & 7
	end
end

return {request=request, init=init, play=play}
