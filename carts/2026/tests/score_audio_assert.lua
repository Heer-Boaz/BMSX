local aem<const> = require('cartlib/aem')
local assets<const> = require('bmsx/assets')
local sound<const> = require('game/sound')
local stands<const> = require('game/stands')
local cues<const> = require('audio/field_cues')
local apu<const>: *word = 0x08000120

-- The victory arrangement's largest chord is 19 attacks at frame 282413.
-- Run the real ROM cursor from the start. Only inject the overlapping cues.
return {kind='unit',phase_cycles={victory_chord=406425600},tests={
	victory_chord=function()
		local band<const> = aem.play('music', assets.audio_round_clear)
		local peak<const> = band.origin + 282413
		while apu[56] - band.origin < 269000 do halt_until_irq end
		while apu[56] - peak < -9000 do end
		stands.start(stands.applause)
		while apu[56] - peak < -2400 do end
		aem.fade('music')
		while apu[56] - peak < -1100 do end
		sound.play(cues.penalty)
		sound.play(cues.whistle)
		while apu[56] - peak < -3 do end
		local prior<const> = apu[13]
		while apu[56] - peak < 3 do end
		local active<const> = apu[13]
		local music = active & band.mask & ~prior
		local count = 0
		while music ~= 0 do music = music & (music - 1); count = count + 1 end
		assert(count == 19, 'victory keys at peak: '..count)
		assert(active & aem.current('cheer').mask ~= 0)
		assert(active & aem.current('sfx',assets.audio_cue_0b).mask ~= 0)
		assert(active & aem.current('sfx',assets.audio_cue_22).mask ~= 0)
		assert(apu[25] == 0 and apu[26] == 0, 'late or dropped APU commands')
	end,
}}
