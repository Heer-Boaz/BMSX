local rom<const> = require('bmsx/assets')
local apu<const> = require('cartlib/apu')
-- 18be/18c8: CHEERS WITHOUT suppresses only bits set in the World
-- dispatch mask; referee, speech, music and even cue 3D remain enabled.
local mask<const>: *u8 = rom.bin_ic_sound_mask_addr
local enabled<const> = function(cue)
	return mask[cue>>3]&(128>>(cue&7))==0
end
local mixer<const> = require('audio/mixer')
local clock<const>: *word = apu.sample_sequence
local words<const>: *word = rom.bin_ic_voices_addr
local scores<const> = {}
local index=0
while index<rom.bin_ic_voices_len//4 do
	scores[words[index]]={first=index+1,mask=0}
	index=index+2+4*words[index+1]
end

local play<const> = function(cue)
	if not enabled(cue) then return end
	local effect<const> = scores[cue]
	local p<const> = effect.first
	local now<const> = *clock
	for i=p+1,p+4*words[p],4 do
		mixer.note(effect,mixer.effect,now+words[i],words[i+1],words[i+2],words[i+3],0x40004000,now)
	end
end

local stop_reactions<const> = function()
	for cue=0x38,0x3b do mixer.stop(scores[cue]) end
end
return {play=play,enabled=enabled,stop_reactions=stop_reactions}
