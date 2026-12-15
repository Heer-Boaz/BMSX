local aem<const> = require('cartlib/aem')
local enabled<const> = require('game/sound').enabled
local presets<const> = require('bmsx/assets').data_stands

-- The operator switch gates requests, not the four independent strips.
local ambience<const>, applause<const>, reaction<const> = 0x3c, 0x3d, 0x3e
local field_play<const>, goal_swell<const> = 0x6b, 0x3f
local start<const> = function(cue)
	if not enabled(cue) then return end
	local preset<const> = presets[cue]
	aem.play(preset.channel, preset.audio, preset.gain)
end

local silence<const> = function()
	aem.stop('terrace')
	aem.stop('play')
	aem.stop('cheer')
	aem.stop('break')
end

-- 7f7e: the ball task changes both gains only on entering another fifth.
local zone<const> = function(match)
	local fifth<const> = math.min(math.abs(match.ball.x // 65536), 0x19fe) // 0x533
	if match.stand_zone == fifth then return end
	match.stand_zone = fifth
	for bank = 0, 1 do
		local cue<const> = 0x6d + 5 * bank + fifth
		if enabled(cue) then
			local preset<const> = presets[cue]
			aem.gain(preset.channel, preset.gain)
		end
	end
end

local opening<const> = function()
	start(ambience); start(field_play) -- 3ba6, 3bb0
end
local interruption<const> = function()
	start(ambience); aem.stop('play'); start(reaction) -- 123be / 175e4 / 1765c / 176fc / 17d32
end
local resume<const> = function()
	aem.stop('break'); start(field_play) -- 17a6c
end

return {
	-- The four short responses are gated individually, before the AEM
	-- chooses their sounds. The first is shared by goals and fouls.
	short_reaction = enabled(0x38),
	penalty_setback = enabled(0x39),
	boot_lock = enabled(0x3a),
	weak_penalty = enabled(0x3b),
	start=start, silence=silence, zone=zone, opening=opening, interruption=interruption, resume=resume,
	ambience=ambience, applause=applause, reaction=reaction, field_play=field_play, goal_swell=goal_swell,
}
