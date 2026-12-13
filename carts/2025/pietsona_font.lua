local rom<const> = require('bmsx/assets')
rodata pulse_ascii: word[] = {
	rom.image_pulse_32_addr, rom.image_pulse_33_addr, rom.image_pulse_34_addr,
	rom.image_pulse_35_addr, rom.image_pulse_36_addr, rom.image_pulse_37_addr,
	rom.image_pulse_38_addr, rom.image_pulse_39_addr, rom.image_pulse_40_addr,
	rom.image_pulse_41_addr, rom.image_pulse_42_addr, rom.image_pulse_43_addr,
	rom.image_pulse_44_addr, rom.image_pulse_45_addr, rom.image_pulse_46_addr,
	rom.image_pulse_47_addr, rom.image_pulse_48_addr, rom.image_pulse_49_addr,
	rom.image_pulse_50_addr, rom.image_pulse_51_addr, rom.image_pulse_52_addr,
	rom.image_pulse_53_addr, rom.image_pulse_54_addr, rom.image_pulse_55_addr,
	rom.image_pulse_56_addr, rom.image_pulse_57_addr, rom.image_pulse_58_addr,
	rom.image_pulse_59_addr, rom.image_pulse_60_addr, rom.image_pulse_61_addr,
	rom.image_pulse_62_addr, rom.image_pulse_63_addr, rom.image_pulse_64_addr,
	rom.image_pulse_65_addr, rom.image_pulse_66_addr, rom.image_pulse_67_addr,
	rom.image_pulse_68_addr, rom.image_pulse_69_addr, rom.image_pulse_70_addr,
	rom.image_pulse_71_addr, rom.image_pulse_72_addr, rom.image_pulse_73_addr,
	rom.image_pulse_74_addr, rom.image_pulse_75_addr, rom.image_pulse_76_addr,
	rom.image_pulse_77_addr, rom.image_pulse_78_addr, rom.image_pulse_79_addr,
	rom.image_pulse_80_addr, rom.image_pulse_81_addr, rom.image_pulse_82_addr,
	rom.image_pulse_83_addr, rom.image_pulse_84_addr, rom.image_pulse_85_addr,
	rom.image_pulse_86_addr, rom.image_pulse_87_addr, rom.image_pulse_88_addr,
	rom.image_pulse_89_addr, rom.image_pulse_90_addr, rom.image_pulse_91_addr,
	rom.image_pulse_92_addr, rom.image_pulse_93_addr, rom.image_pulse_94_addr,
	rom.image_pulse_95_addr, rom.image_pulse_96_addr, rom.image_pulse_97_addr,
	rom.image_pulse_98_addr, rom.image_pulse_99_addr, rom.image_pulse_100_addr,
	rom.image_pulse_101_addr, rom.image_pulse_102_addr, rom.image_pulse_103_addr,
	rom.image_pulse_104_addr, rom.image_pulse_105_addr, rom.image_pulse_106_addr,
	rom.image_pulse_107_addr, rom.image_pulse_108_addr, rom.image_pulse_109_addr,
	rom.image_pulse_110_addr, rom.image_pulse_111_addr, rom.image_pulse_112_addr,
	rom.image_pulse_113_addr, rom.image_pulse_114_addr, rom.image_pulse_115_addr,
	rom.image_pulse_116_addr, rom.image_pulse_117_addr, rom.image_pulse_118_addr,
	rom.image_pulse_119_addr, rom.image_pulse_120_addr, rom.image_pulse_121_addr,
	rom.image_pulse_122_addr, rom.image_pulse_123_addr, rom.image_pulse_124_addr,
	rom.image_pulse_125_addr, rom.image_pulse_126_addr,
}
rodata rush_caps: word[] = {
	rom.image_rush_65_addr, rom.image_rush_66_addr, rom.image_rush_67_addr,
	rom.image_rush_68_addr, rom.image_rush_69_addr, rom.image_rush_70_addr,
	rom.image_rush_71_addr, rom.image_rush_72_addr, rom.image_rush_73_addr,
	rom.image_rush_74_addr, rom.image_rush_75_addr, rom.image_rush_76_addr,
	rom.image_rush_77_addr, rom.image_rush_78_addr, rom.image_rush_79_addr,
	rom.image_rush_80_addr, rom.image_rush_81_addr, rom.image_rush_82_addr,
	rom.image_rush_83_addr, rom.image_rush_84_addr, rom.image_rush_85_addr,
	rom.image_rush_86_addr, rom.image_rush_87_addr, rom.image_rush_88_addr,
	rom.image_rush_89_addr, rom.image_rush_90_addr,
}
rodata rush_digits: word[] = {
	rom.image_rush_48_addr, rom.image_rush_49_addr, rom.image_rush_50_addr,
	rom.image_rush_51_addr, rom.image_rush_52_addr, rom.image_rush_53_addr,
	rom.image_rush_54_addr, rom.image_rush_55_addr, rom.image_rush_56_addr,
	rom.image_rush_57_addr,
}
local font<const> = require('cartlib/font')

-- Pulse is the dialogue face. Rush has forward-leaning capitals and figures
-- for headings. Both use the packed glyph widths as proportional advances.
local pulse<const> = {
	['é'] = rom.image_pulse_233_addr, ['ó'] = rom.image_pulse_243_addr, ['…'] = rom.image_pulse_8230_addr,
	['•'] = rom.image_pulse_8226_addr, ['—'] = rom.image_pulse_8212_addr, ['–'] = rom.image_pulse_45_addr,
	['█'] = rom.image_pulse_9608_addr, ['¡'] = rom.image_pulse_161_addr,
}
for code = 32, 126 do
	pulse[string.char(code)] = pulse_ascii[code - 32]
end
local rush<const> = { [' '] = rom.image_pulse_32_addr, ['!'] = rom.image_rush_33_addr }
for code = 65, 90 do
	rush[string.char(code)] = rush_caps[code - 65]
end
for code = 48, 57 do
	rush[string.char(code)] = rush_digits[code - 48]
end

font.define('default', { glyphs = pulse, line_height = 10 })
font.define('rush', { glyphs = rush, line_height = 8 })

-- Retain the layout, not the current atlas placement. The span binding tracks
-- residency changes while HUD ribbons move without re-laying out their text.
local label<const> = {}
label.__index = label

function label:draw(draw, x, y, color)
	local binding<const> = self.binding
	binding.writer(draw, self, self.x_offsets, 1, self.glyph_count, x, y, color, binding.uniform_draw_mode_source)
end

local typesetter<const> = function(face)
	return function(text)
		local run<const> = setmetatable({ binding = face.span_binding }, label)
		run.width = font.write_glyph_range(face, text, 1, #text, run)
		return run
	end
end

return {
	layout = typesetter(font.get('default')),
	heading = typesetter(font.get('rush')),
}
