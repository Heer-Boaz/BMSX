local rom<const> = require('bmsx/assets')
rodata ascii: word[] = {
	rom.image_font_space_addr, rom.image_font_exclamation_addr, 0, 0, -- 32
	0, 0, 0, rom.image_font_apostrophe_addr, -- 36
	0, 0, 0, 0, -- 40
	rom.image_font_comma_addr, rom.image_font_hyphen_addr, rom.image_font_dot_addr, 0, -- 44
	rom.image_font_0_addr, rom.image_font_1_addr, rom.image_font_2_addr, rom.image_font_3_addr, -- 48
	rom.image_font_4_addr, rom.image_font_5_addr, rom.image_font_6_addr, rom.image_font_7_addr, -- 52
	rom.image_font_8_addr, rom.image_font_9_addr, 0, 0, -- 56
	0, 0, 0, rom.image_font_question_addr, -- 60
	0, rom.image_font_a_addr, rom.image_font_b_addr, rom.image_font_c_addr, -- 64
	rom.image_font_d_addr, rom.image_font_e_addr, rom.image_font_f_addr, rom.image_font_g_addr, -- 68
	rom.image_font_h_addr, rom.image_font_i_addr, rom.image_font_j_addr, rom.image_font_k_addr, -- 72
	rom.image_font_l_addr, rom.image_font_m_addr, rom.image_font_n_addr, rom.image_font_o_addr, -- 76
	rom.image_font_p_addr, rom.image_font_q_addr, rom.image_font_r_addr, rom.image_font_s_addr, -- 80
	rom.image_font_t_addr, rom.image_font_u_addr, rom.image_font_v_addr, rom.image_font_w_addr, -- 84
	rom.image_font_x_addr, rom.image_font_y_addr, rom.image_font_z_addr, 0, -- 88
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
