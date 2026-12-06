local rom<const> = require('cartlib/rom_dir')
local apu<const> = require('cartlib/apu')
local resource<const> = rom.resource('ic_oneshots')
local notes<const>: *u16 = resource.addr
local sounds<const> = {}
for i=0,resource.len//2-1,2 do
	local cue<const> = notes[i]
	local source<const> = apu.source(rom.audio(string.format('ic_sfx_%02x',cue)))
	source.gain_q12=notes[i+1];sounds[cue]=source
end
local scores<const> = rom.resource('ic_echoes')
local parts<const>: *u16 = scores.addr
for i=0,scores.len//2-1,4 do
	local cue<const> = parts[i]
	local source<const> = apu.source(rom.audio(string.format('ic_sfx_%02x',cue)))
	source.gain_q12=parts[i+1];source.rest=parts[i+2];source.echo=parts[i+3];sounds[cue]=source
end

-- Map independent finite note attacks onto APU slots. Source, both
-- phases of the shout and all ordinary samples stay in cartridge ROM.
local slot=15
local attack<const> = function(note,gain,start)
	apu.play(note,slot,0x10000,gain,start,0,apu.filter_coefficient_one,0,0)
	slot=(slot-1)&15
end
local play<const> = function(cue)
	local note<const> = sounds[cue]
	attack(note,note.gain_q12,0)
end
local shout<const> = function(cue)
	local note<const> = sounds[cue]
	attack(note,note.gain_q12,note.rest);attack(note,note.echo,0)
end

return {play=play,shout=shout}
