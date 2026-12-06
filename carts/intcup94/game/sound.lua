local rom<const> = require('cartlib/rom_dir')
local apu<const> = require('cartlib/apu')
local resource<const> = rom.resource('ic_voices')
local words<const>: *u16 = resource.addr
local waves<const>,scores<const> = {},{}
for i=0,words[0]-1 do
	waves[i]=apu.source(rom.audio(string.format('ic_note_%02x',i)))
end
local index=1
while index<resource.len//2 do
	scores[words[index]]=index+1
	index=index+2+3*words[index+1]
end

-- Sound programs and attack/rest offsets stay mapped in cart ROM.
-- The APU mixes each note separately, including overlapping attacks.
local slot=11
local play<const> = function(cue)
	local p<const> = scores[cue]
	for i=p+1,p+3*words[p],3 do
		apu.play(waves[words[i]],slot,0x10000,words[i+1],words[i+2],0,apu.filter_coefficient_one,0,0)
		slot=slot==0 and 11 or slot-1
	end
end
return {play=play}
