local rom<const> = require('bmsx/assets')
rodata ascii: word[] = {
	rom.image_pf_sp_addr, rom.image_pf_excl_addr, 0, 0, -- 32
	0, rom.image_pf_percent_addr, 0, rom.image_pf_apo_addr, -- 36
	0, 0, 0, rom.image_pf_qm_addr, -- 40
	rom.image_pf_comma_addr, rom.image_pf_streep_addr, rom.image_pf_dot_addr, rom.image_pf_slash_addr, -- 44
	rom.image_pf_0_addr, rom.image_pf_1_addr, rom.image_pf_2_addr, rom.image_pf_3_addr, -- 48
	rom.image_pf_4_addr, rom.image_pf_5_addr, rom.image_pf_6_addr, rom.image_pf_7_addr, -- 52
	rom.image_pf_8_addr, rom.image_pf_9_addr, rom.image_pf_colon_addr, 0, -- 56
	0, 0, 0, rom.image_pf_qm_addr, -- 60
	0, rom.image_pf_a_addr, rom.image_pf_b_addr, rom.image_pf_c_addr, -- 64
	rom.image_pf_d_addr, rom.image_pf_e_addr, rom.image_pf_f_addr, rom.image_pf_g_addr, -- 68
	rom.image_pf_h_addr, rom.image_pf_i_addr, rom.image_pf_j_addr, rom.image_pf_k_addr, -- 72
	rom.image_pf_l_addr, rom.image_pf_m_addr, rom.image_pf_n_addr, rom.image_pf_o_addr, -- 76
	rom.image_pf_p_addr, rom.image_pf_q_addr, rom.image_pf_r_addr, rom.image_pf_s_addr, -- 80
	rom.image_pf_t_addr, rom.image_pf_u_addr, rom.image_pf_v_addr, rom.image_pf_w_addr, -- 84
	rom.image_pf_x_addr, rom.image_pf_y_addr, rom.image_pf_z_addr, rom.image_pf_speakstart_addr, -- 88
	0, rom.image_pf_speakend_addr, 0, rom.image_pf_line_addr, -- 92
	0, rom.image_pf_a_addr, rom.image_pf_b_addr, rom.image_pf_c_addr, -- 96
	rom.image_pf_d_addr, rom.image_pf_e_addr, rom.image_pf_f_addr, rom.image_pf_g_addr, -- 100
	rom.image_pf_h_addr, rom.image_pf_i_addr, rom.image_pf_j_addr, rom.image_pf_k_addr, -- 104
	rom.image_pf_l_addr, rom.image_pf_m_addr, rom.image_pf_n_addr, rom.image_pf_o_addr, -- 108
	rom.image_pf_p_addr, rom.image_pf_q_addr, rom.image_pf_r_addr, rom.image_pf_s_addr, -- 112
	rom.image_pf_t_addr, rom.image_pf_u_addr, rom.image_pf_v_addr, rom.image_pf_w_addr, -- 116
	rom.image_pf_x_addr, rom.image_pf_y_addr, rom.image_pf_z_addr, 0, -- 120
	0, 0, 0, -- 124
}
local font<const> = require('cartlib/font')

local register_fonts<const> = function()
	font.define('pietious', {
		ascii = ascii,
		glyphs = {
			['–'] = rom.image_pf_streep_addr,
			['—'] = rom.image_pf_streep_addr,
			['█'] = rom.image_pf_line_addr,
			['¡'] = rom.image_pf_ij_addr,
		},
	})
end

return {
	register_fonts = register_fonts,
}
