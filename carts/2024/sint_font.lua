local rom<const> = require('cart_assets')
rodata ascii: word[] = {
	rom.image_letter_space, rom.image_letter_exclamation, 0, 0, -- 32
	0, rom.image_letter_percent, 0, rom.image_letter_apostroph, -- 36
	rom.image_letter_haakjeopen, rom.image_letter_haakjesluit, 0, rom.image_letter_question, -- 40
	rom.image_letter_comma, rom.image_letter_streep, rom.image_letter_dot, rom.image_letter_slash, -- 44
	rom.image_letter_0, rom.image_letter_1, rom.image_letter_2, rom.image_letter_3, -- 48
	rom.image_letter_4, rom.image_letter_5, rom.image_letter_6, rom.image_letter_7, -- 52
	rom.image_letter_8, rom.image_letter_9, rom.image_letter_colon, 0, -- 56
	0, 0, 0, rom.image_letter_question, -- 60
	0, rom.image_letter_a, rom.image_letter_b, rom.image_letter_c, -- 64
	rom.image_letter_d, rom.image_letter_e, rom.image_letter_f, rom.image_letter_g, -- 68
	rom.image_letter_h, rom.image_letter_i, rom.image_letter_j, rom.image_letter_k, -- 72
	rom.image_letter_l, rom.image_letter_m, rom.image_letter_n, rom.image_letter_o, -- 76
	rom.image_letter_p, rom.image_letter_q, rom.image_letter_r, rom.image_letter_s, -- 80
	rom.image_letter_t, rom.image_letter_u, rom.image_letter_v, rom.image_letter_w, -- 84
	rom.image_letter_x, rom.image_letter_y, rom.image_letter_z, rom.image_letter_speakstart, -- 88
	0, rom.image_letter_speakend, 0, 0, -- 92
	0, rom.image_letter_a, rom.image_letter_b, rom.image_letter_c, -- 96
	rom.image_letter_d, rom.image_letter_e, rom.image_letter_f, rom.image_letter_g, -- 100
	rom.image_letter_h, rom.image_letter_i, rom.image_letter_j, rom.image_letter_k, -- 104
	rom.image_letter_l, rom.image_letter_m, rom.image_letter_n, rom.image_letter_o, -- 108
	rom.image_letter_p, rom.image_letter_q, rom.image_letter_r, rom.image_letter_s, -- 112
	rom.image_letter_t, rom.image_letter_u, rom.image_letter_v, rom.image_letter_w, -- 116
	rom.image_letter_x, rom.image_letter_y, rom.image_letter_z, 0, -- 120
	0, 0, 0, -- 124
}
local font<const> = require('cartlib/font')

local font_id<const> = 'sint2024'
local register<const> = function()
	font.define(font_id, {
		ascii = ascii,
		glyphs = {
			['–'] = rom.image_letter_streep,
			['ĳ'] = rom.image_letter_ij,
			['Ĳ'] = rom.image_letter_ij,
		},
		line_height = 8,
	})
end

return {
	font_id = font_id,
	register = register,
}
