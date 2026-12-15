local rom<const> = require('bmsx/assets')
local aem<const> = require('cartlib/aem')
-- 18be/18c8: CHEERS WITHOUT suppresses only bits set in the World
-- dispatch mask; referee, speech, music and even cue 3D remain enabled.
local mask<const>: *u8 = rom.bin_ic_sound_mask_addr
local enabled<const> = function(cue)
	return mask[cue>>3]&(128>>(cue&7))==0
end
local effects<const> = rom.data_effects

local play<const> = function(cue)
	if not enabled(cue) then return end
	-- Only these four crowd reactions stop together before a penalty.
	local channel<const> = cue >= 0x38 and cue <= 0x3b and 'reactions' or 'sfx'
	aem.play(channel, effects[cue])
end

return {play=play, enabled=enabled}
