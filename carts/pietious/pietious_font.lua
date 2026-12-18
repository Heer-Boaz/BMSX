local rom<const> = require('bmsx/assets')
rodata ascii: word[] = {
	rom.image_pf_sp, rom.image_pf_excl, 0, 0, -- 32
	0, rom.image_pf_percent, 0, rom.image_pf_apo, -- 36
	0, 0, 0, rom.image_pf_qm, -- 40
	rom.image_pf_comma, rom.image_pf_streep, rom.image_pf_dot, rom.image_pf_slash, -- 44
	rom.image_pf_0, rom.image_pf_1, rom.image_pf_2, rom.image_pf_3, -- 48
	rom.image_pf_4, rom.image_pf_5, rom.image_pf_6, rom.image_pf_7, -- 52
	rom.image_pf_8, rom.image_pf_9, rom.image_pf_colon, 0, -- 56
	0, 0, 0, rom.image_pf_qm, -- 60
	0, rom.image_pf_a, rom.image_pf_b, rom.image_pf_c, -- 64
	rom.image_pf_d, rom.image_pf_e, rom.image_pf_f, rom.image_pf_g, -- 68
	rom.image_pf_h, rom.image_pf_i, rom.image_pf_j, rom.image_pf_k, -- 72
	rom.image_pf_l, rom.image_pf_m, rom.image_pf_n, rom.image_pf_o, -- 76
	rom.image_pf_p, rom.image_pf_q, rom.image_pf_r, rom.image_pf_s, -- 80
	rom.image_pf_t, rom.image_pf_u, rom.image_pf_v, rom.image_pf_w, -- 84
	rom.image_pf_x, rom.image_pf_y, rom.image_pf_z, rom.image_pf_speakstart, -- 88
	0, rom.image_pf_speakend, 0, rom.image_pf_line, -- 92
	0, rom.image_pf_a, rom.image_pf_b, rom.image_pf_c, -- 96
	rom.image_pf_d, rom.image_pf_e, rom.image_pf_f, rom.image_pf_g, -- 100
	rom.image_pf_h, rom.image_pf_i, rom.image_pf_j, rom.image_pf_k, -- 104
	rom.image_pf_l, rom.image_pf_m, rom.image_pf_n, rom.image_pf_o, -- 108
	rom.image_pf_p, rom.image_pf_q, rom.image_pf_r, rom.image_pf_s, -- 112
	rom.image_pf_t, rom.image_pf_u, rom.image_pf_v, rom.image_pf_w, -- 116
	rom.image_pf_x, rom.image_pf_y, rom.image_pf_z, 0, -- 120
	0, 0, 0, -- 124
}
local font<const> = require('cartlib/font')

local register_fonts<const> = function()
	font.define('pietious', {
		ascii = ascii,
		glyphs = {
			['–'] = rom.image_pf_streep,
			['—'] = rom.image_pf_streep,
			['█'] = rom.image_pf_line,
			['¡'] = rom.image_pf_ij,
		},
	})
end

return {
	register_fonts = register_fonts,
}
