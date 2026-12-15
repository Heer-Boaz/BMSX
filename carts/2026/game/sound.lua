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
	aem.play('sfx', effects[cue])
end

return {play=play, enabled=enabled}
