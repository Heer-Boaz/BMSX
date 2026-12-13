local font<const> = require('cartlib/font')

-- Pulse is the dialogue face. Rush has forward-leaning capitals and figures
-- for headings. Both use the packed glyph widths as proportional advances.
local pulse<const> = {
	['é'] = 'pulse_233', ['ó'] = 'pulse_243', ['…'] = 'pulse_8230',
	['•'] = 'pulse_8226', ['—'] = 'pulse_8212', ['–'] = 'pulse_45',
	['█'] = 'pulse_9608', ['¡'] = 'pulse_161',
}
for code = 32, 126 do
	pulse[string.char(code)] = 'pulse_' .. code
end
local rush<const> = { [' '] = 'pulse_32', ['!'] = 'rush_33' }
for code = 65, 90 do
	rush[string.char(code)] = 'rush_' .. code
end
for code = 48, 57 do
	rush[string.char(code)] = 'rush_' .. code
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
