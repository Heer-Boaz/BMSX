local rom<const> = require('bmsx/assets')
rodata ascii: word[] = {
	rom.image_font_space, rom.image_font_exclamation, 0, 0, -- 32
	0, 0, 0, rom.image_font_apostrophe, -- 36
	0, 0, 0, 0, -- 40
	rom.image_font_comma, rom.image_font_hyphen, rom.image_font_dot, 0, -- 44
	rom.image_font_0, rom.image_font_1, rom.image_font_2, rom.image_font_3, -- 48
	rom.image_font_4, rom.image_font_5, rom.image_font_6, rom.image_font_7, -- 52
	rom.image_font_8, rom.image_font_9, 0, 0, -- 56
	0, 0, 0, rom.image_font_question, -- 60
	0, rom.image_font_a, rom.image_font_b, rom.image_font_c, -- 64
	rom.image_font_d, rom.image_font_e, rom.image_font_f, rom.image_font_g, -- 68
	rom.image_font_h, rom.image_font_i, rom.image_font_j, rom.image_font_k, -- 72
	rom.image_font_l, rom.image_font_m, rom.image_font_n, rom.image_font_o, -- 76
	rom.image_font_p, rom.image_font_q, rom.image_font_r, rom.image_font_s, -- 80
	rom.image_font_t, rom.image_font_u, rom.image_font_v, rom.image_font_w, -- 84
	rom.image_font_x, rom.image_font_y, rom.image_font_z, 0, -- 88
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

local font_id<const> = 'nemesis_s'
local register<const> = function()
	font.define(font_id, {
		ascii = ascii,
		line_height = 8,
	})
end

return {
	font_id = font_id,
	register = register,
}
