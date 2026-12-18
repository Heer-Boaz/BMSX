local rom<const> = require('cart_assets')
rodata pulse_ascii: word[] = {
	rom.image_pulse_32, rom.image_pulse_33, rom.image_pulse_34,
	rom.image_pulse_35, rom.image_pulse_36, rom.image_pulse_37,
	rom.image_pulse_38, rom.image_pulse_39, rom.image_pulse_40,
	rom.image_pulse_41, rom.image_pulse_42, rom.image_pulse_43,
	rom.image_pulse_44, rom.image_pulse_45, rom.image_pulse_46,
	rom.image_pulse_47, rom.image_pulse_48, rom.image_pulse_49,
	rom.image_pulse_50, rom.image_pulse_51, rom.image_pulse_52,
	rom.image_pulse_53, rom.image_pulse_54, rom.image_pulse_55,
	rom.image_pulse_56, rom.image_pulse_57, rom.image_pulse_58,
	rom.image_pulse_59, rom.image_pulse_60, rom.image_pulse_61,
	rom.image_pulse_62, rom.image_pulse_63, rom.image_pulse_64,
	rom.image_pulse_65, rom.image_pulse_66, rom.image_pulse_67,
	rom.image_pulse_68, rom.image_pulse_69, rom.image_pulse_70,
	rom.image_pulse_71, rom.image_pulse_72, rom.image_pulse_73,
	rom.image_pulse_74, rom.image_pulse_75, rom.image_pulse_76,
	rom.image_pulse_77, rom.image_pulse_78, rom.image_pulse_79,
	rom.image_pulse_80, rom.image_pulse_81, rom.image_pulse_82,
	rom.image_pulse_83, rom.image_pulse_84, rom.image_pulse_85,
	rom.image_pulse_86, rom.image_pulse_87, rom.image_pulse_88,
	rom.image_pulse_89, rom.image_pulse_90, rom.image_pulse_91,
	rom.image_pulse_92, rom.image_pulse_93, rom.image_pulse_94,
	rom.image_pulse_95, rom.image_pulse_96, rom.image_pulse_97,
	rom.image_pulse_98, rom.image_pulse_99, rom.image_pulse_100,
	rom.image_pulse_101, rom.image_pulse_102, rom.image_pulse_103,
	rom.image_pulse_104, rom.image_pulse_105, rom.image_pulse_106,
	rom.image_pulse_107, rom.image_pulse_108, rom.image_pulse_109,
	rom.image_pulse_110, rom.image_pulse_111, rom.image_pulse_112,
	rom.image_pulse_113, rom.image_pulse_114, rom.image_pulse_115,
	rom.image_pulse_116, rom.image_pulse_117, rom.image_pulse_118,
	rom.image_pulse_119, rom.image_pulse_120, rom.image_pulse_121,
	rom.image_pulse_122, rom.image_pulse_123, rom.image_pulse_124,
	rom.image_pulse_125, rom.image_pulse_126,
}
rodata rush_ascii: word[] = {
	rom.image_pulse_32, rom.image_rush_33, 0, 0, -- 32
	0, 0, 0, 0, -- 36
	0, 0, 0, 0, -- 40
	0, 0, 0, 0, -- 44
	rom.image_rush_48, rom.image_rush_49, rom.image_rush_50, rom.image_rush_51, -- 48
	rom.image_rush_52, rom.image_rush_53, rom.image_rush_54, rom.image_rush_55, -- 52
	rom.image_rush_56, rom.image_rush_57, 0, 0, -- 56
	0, 0, 0, 0, -- 60
	0, rom.image_rush_65, rom.image_rush_66, rom.image_rush_67, -- 64
	rom.image_rush_68, rom.image_rush_69, rom.image_rush_70, rom.image_rush_71, -- 68
	rom.image_rush_72, rom.image_rush_73, rom.image_rush_74, rom.image_rush_75, -- 72
	rom.image_rush_76, rom.image_rush_77, rom.image_rush_78, rom.image_rush_79, -- 76
	rom.image_rush_80, rom.image_rush_81, rom.image_rush_82, rom.image_rush_83, -- 80
	rom.image_rush_84, rom.image_rush_85, rom.image_rush_86, rom.image_rush_87, -- 84
	rom.image_rush_88, rom.image_rush_89, rom.image_rush_90, 0, -- 88
	0, 0, 0, 0, -- 92
	0, 0, 0, 0, -- 96
	0, 0, 0, 0, -- 100
	0, 0, 0, 0, -- 104
	0, 0, 0, 0, -- 108
	0, 0, 0, 0, -- 112
	0, 0, 0, 0, -- 116
	0, 0, 0, 0, -- 120
	0, 0, 0, -- 124
}
local font<const> = require('cartlib/font')

-- Pulse is the dialogue face. Rush has forward-leaning capitals and figures
-- for headings. Both use the packed glyph widths as proportional advances.
local pulse<const> = {
	['Ⓐ'] = rom.image_pulse_9398, ['Ⓑ'] = rom.image_pulse_9399,
	['é'] = rom.image_pulse_233, ['ó'] = rom.image_pulse_243, ['…'] = rom.image_pulse_8230,
	['•'] = rom.image_pulse_8226, ['—'] = rom.image_pulse_8212, ['–'] = rom.image_pulse_45,
	['█'] = rom.image_pulse_9608, ['¡'] = rom.image_pulse_161,
}
font.define('pulse', { ascii = pulse_ascii, glyphs = pulse, line_height = 10 })
font.define('rush', { ascii = rush_ascii, line_height = 8 })

local typesetter<const> = function(face)
	return function(text)
		local run<const> = {}
		run.width = font.write_glyph_range(face, text, 1, #text, run)
		return run
	end
end

return {
	pulse = font.get('pulse'),
	layout = typesetter(font.get('pulse')),
	heading = typesetter(font.get('rush')),
}
