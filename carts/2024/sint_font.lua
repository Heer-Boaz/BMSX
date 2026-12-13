local rom<const> = require('bmsx/assets')
rodata digits: word[] = {
	rom.image_letter_0_addr, rom.image_letter_1_addr, rom.image_letter_2_addr,
	rom.image_letter_3_addr, rom.image_letter_4_addr, rom.image_letter_5_addr,
	rom.image_letter_6_addr, rom.image_letter_7_addr, rom.image_letter_8_addr,
	rom.image_letter_9_addr,
}
rodata letters: word[] = {
	rom.image_letter_a_addr, rom.image_letter_b_addr, rom.image_letter_c_addr,
	rom.image_letter_d_addr, rom.image_letter_e_addr, rom.image_letter_f_addr,
	rom.image_letter_g_addr, rom.image_letter_h_addr, rom.image_letter_i_addr,
	rom.image_letter_j_addr, rom.image_letter_k_addr, rom.image_letter_l_addr,
	rom.image_letter_m_addr, rom.image_letter_n_addr, rom.image_letter_o_addr,
	rom.image_letter_p_addr, rom.image_letter_q_addr, rom.image_letter_r_addr,
	rom.image_letter_s_addr, rom.image_letter_t_addr, rom.image_letter_u_addr,
	rom.image_letter_v_addr, rom.image_letter_w_addr, rom.image_letter_x_addr,
	rom.image_letter_y_addr, rom.image_letter_z_addr,
}
local font<const> = require('cartlib/font')

local font_id<const> = 'sint2024'
local glyphs<const> = {
	[' '] = rom.image_letter_space_addr,
	[','] = rom.image_letter_comma_addr,
	['.'] = rom.image_letter_dot_addr,
	['!'] = rom.image_letter_exclamation_addr,
	['?'] = rom.image_letter_question_addr,
	['\''] = rom.image_letter_apostroph_addr,
	[':'] = rom.image_letter_colon_addr,
	['-'] = rom.image_letter_streep_addr,
	['–'] = rom.image_letter_streep_addr,
	['/'] = rom.image_letter_slash_addr,
	['%'] = rom.image_letter_percent_addr,
	['['] = rom.image_letter_speakstart_addr,
	[']'] = rom.image_letter_speakend_addr,
	['('] = rom.image_letter_haakjeopen_addr,
	[')'] = rom.image_letter_haakjesluit_addr,
	['+'] = rom.image_letter_question_addr,
	['ĳ'] = rom.image_letter_ij_addr,
	['Ĳ'] = rom.image_letter_ij_addr,
}

for codepoint = string.byte('0'), string.byte('9') do
	local character<const> = string.char(codepoint)
	glyphs[character] = digits[codepoint - 0x30]
end

for codepoint = string.byte('A'), string.byte('Z') do
	local upper<const> = string.char(codepoint)
	local lower<const> = string.char(codepoint + 32)
	local glyph_id<const> = letters[codepoint - 0x41]
	glyphs[upper] = glyph_id
	glyphs[lower] = glyph_id
end

local register<const> = function()
	font.define(font_id, {
		glyphs = glyphs,
		line_height = 8,
	})
end

return {
	font_id = font_id,
	register = register,
}
