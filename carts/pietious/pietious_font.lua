local rom<const> = require('bmsx/assets')
rodata digits: word[] = {
	rom.image_pf_0_addr, rom.image_pf_1_addr, rom.image_pf_2_addr,
	rom.image_pf_3_addr, rom.image_pf_4_addr, rom.image_pf_5_addr,
	rom.image_pf_6_addr, rom.image_pf_7_addr, rom.image_pf_8_addr,
	rom.image_pf_9_addr,
}
rodata letters: word[] = {
	rom.image_pf_a_addr, rom.image_pf_b_addr, rom.image_pf_c_addr,
	rom.image_pf_d_addr, rom.image_pf_e_addr, rom.image_pf_f_addr,
	rom.image_pf_g_addr, rom.image_pf_h_addr, rom.image_pf_i_addr,
	rom.image_pf_j_addr, rom.image_pf_k_addr, rom.image_pf_l_addr,
	rom.image_pf_m_addr, rom.image_pf_n_addr, rom.image_pf_o_addr,
	rom.image_pf_p_addr, rom.image_pf_q_addr, rom.image_pf_r_addr,
	rom.image_pf_s_addr, rom.image_pf_t_addr, rom.image_pf_u_addr,
	rom.image_pf_v_addr, rom.image_pf_w_addr, rom.image_pf_x_addr,
	rom.image_pf_y_addr, rom.image_pf_z_addr,
}
local font<const> = require('cartlib/font')

local glyphs<const> = {
	[' '] = rom.image_pf_sp_addr,
	[','] = rom.image_pf_comma_addr,
	['.'] = rom.image_pf_dot_addr,
	['!'] = rom.image_pf_excl_addr,
	['?'] = rom.image_pf_qm_addr,
	['\''] = rom.image_pf_apo_addr,
	[':'] = rom.image_pf_colon_addr,
	['-'] = rom.image_pf_streep_addr,
	['–'] = rom.image_pf_streep_addr,
	['—'] = rom.image_pf_streep_addr,
	['_'] = rom.image_pf_line_addr,
	['█'] = rom.image_pf_line_addr,
	['/'] = rom.image_pf_slash_addr,
	['%'] = rom.image_pf_percent_addr,
	['['] = rom.image_pf_speakstart_addr,
	[']'] = rom.image_pf_speakend_addr,
	['+'] = rom.image_pf_qm_addr,
	['¡'] = rom.image_pf_ij_addr,
}
for codepoint = string.byte('0'), string.byte('9') do
	local c<const> = string.char(codepoint)
	glyphs[c] = digits[codepoint - 0x30]
end
for codepoint = string.byte('A'), string.byte('Z') do
	local upper<const> = string.char(codepoint)
	local lower<const> = string.char(codepoint + 32)
	local glyph_id<const> = letters[codepoint - 0x41]
	glyphs[upper] = glyph_id
	glyphs[lower] = glyph_id
end

local register_fonts<const> = function()
	font.define('pietious', {
		glyphs = glyphs,
	})
end

return {
	register_fonts = register_fonts,
}
