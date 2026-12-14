local rom<const> = require('bmsx/assets')
rodata ascii: word[] = {
	rom.image_letter_space_addr, rom.image_letter_exclamation_addr, 0, 0, -- 32
	0, rom.image_letter_percent_addr, 0, rom.image_letter_apostroph_addr, -- 36
	rom.image_letter_haakjeopen_addr, rom.image_letter_haakjesluit_addr, 0, rom.image_letter_question_addr, -- 40
	rom.image_letter_comma_addr, rom.image_letter_streep_addr, rom.image_letter_dot_addr, rom.image_letter_slash_addr, -- 44
	rom.image_letter_0_addr, rom.image_letter_1_addr, rom.image_letter_2_addr, rom.image_letter_3_addr, -- 48
	rom.image_letter_4_addr, rom.image_letter_5_addr, rom.image_letter_6_addr, rom.image_letter_7_addr, -- 52
	rom.image_letter_8_addr, rom.image_letter_9_addr, rom.image_letter_colon_addr, 0, -- 56
	0, 0, 0, rom.image_letter_question_addr, -- 60
	0, rom.image_letter_a_addr, rom.image_letter_b_addr, rom.image_letter_c_addr, -- 64
	rom.image_letter_d_addr, rom.image_letter_e_addr, rom.image_letter_f_addr, rom.image_letter_g_addr, -- 68
	rom.image_letter_h_addr, rom.image_letter_i_addr, rom.image_letter_j_addr, rom.image_letter_k_addr, -- 72
	rom.image_letter_l_addr, rom.image_letter_m_addr, rom.image_letter_n_addr, rom.image_letter_o_addr, -- 76
	rom.image_letter_p_addr, rom.image_letter_q_addr, rom.image_letter_r_addr, rom.image_letter_s_addr, -- 80
	rom.image_letter_t_addr, rom.image_letter_u_addr, rom.image_letter_v_addr, rom.image_letter_w_addr, -- 84
	rom.image_letter_x_addr, rom.image_letter_y_addr, rom.image_letter_z_addr, rom.image_letter_speakstart_addr, -- 88
	0, rom.image_letter_speakend_addr, 0, 0, -- 92
	0, rom.image_letter_a_addr, rom.image_letter_b_addr, rom.image_letter_c_addr, -- 96
	rom.image_letter_d_addr, rom.image_letter_e_addr, rom.image_letter_f_addr, rom.image_letter_g_addr, -- 100
	rom.image_letter_h_addr, rom.image_letter_i_addr, rom.image_letter_j_addr, rom.image_letter_k_addr, -- 104
	rom.image_letter_l_addr, rom.image_letter_m_addr, rom.image_letter_n_addr, rom.image_letter_o_addr, -- 108
	rom.image_letter_p_addr, rom.image_letter_q_addr, rom.image_letter_r_addr, rom.image_letter_s_addr, -- 112
	rom.image_letter_t_addr, rom.image_letter_u_addr, rom.image_letter_v_addr, rom.image_letter_w_addr, -- 116
	rom.image_letter_x_addr, rom.image_letter_y_addr, rom.image_letter_z_addr, 0, -- 120
	0, 0, 0, -- 124
}
local font<const> = require('cartlib/font')

local font_id<const> = 'sint2024'
local register<const> = function()
	font.define(font_id, {
		ascii = ascii,
		glyphs = {
			['–'] = rom.image_letter_streep_addr,
			['ĳ'] = rom.image_letter_ij_addr,
			['Ĳ'] = rom.image_letter_ij_addr,
		},
		line_height = 8,
	})
end

return {
	font_id = font_id,
	register = register,
}
