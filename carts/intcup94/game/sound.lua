local rom<const> = require('cartlib/rom_dir')
local apu<const> = require('cartlib/apu')
local resource<const> = rom.resource('ic_oneshots')
local notes<const>: *u16 = resource.addr
local sounds<const> = {}
for i=0,resource.len//2-1,2 do
	local cue<const> = notes[i]
	local source<const> = apu.source(rom.audio(string.format('ic_sfx_%02x',cue)))
	source.gain_q12=notes[i+1]
	sounds[cue]=source
end

-- Independent finite notes: the kick must not stop the whistle or the
-- previous footstep. BADP stays in mapped ROM; no upload per contact.
local slot=15
local play<const> = function(cue)
	local note<const> = sounds[cue]
	apu.play(note,slot,0x10000,note.gain_q12,0,0,apu.filter_coefficient_one,0,0)
	slot=(slot-1)&15
end

return {play=play}
