local rom<const> = require('bmsx/assets')
rodata digits: word[] = {
	rom.image_font_0_addr, rom.image_font_1_addr, rom.image_font_2_addr,
	rom.image_font_3_addr, rom.image_font_4_addr, rom.image_font_5_addr,
	rom.image_font_6_addr, rom.image_font_7_addr, rom.image_font_8_addr,
	rom.image_font_9_addr,
}
rodata letters: word[] = {
	rom.image_font_a_addr, rom.image_font_b_addr, rom.image_font_c_addr,
	rom.image_font_d_addr, rom.image_font_e_addr, rom.image_font_f_addr,
	rom.image_font_g_addr, rom.image_font_h_addr, rom.image_font_i_addr,
	rom.image_font_j_addr, rom.image_font_k_addr, rom.image_font_l_addr,
	rom.image_font_m_addr, rom.image_font_n_addr, rom.image_font_o_addr,
	rom.image_font_p_addr, rom.image_font_q_addr, rom.image_font_r_addr,
	rom.image_font_s_addr, rom.image_font_t_addr, rom.image_font_u_addr,
	rom.image_font_v_addr, rom.image_font_w_addr, rom.image_font_x_addr,
	rom.image_font_y_addr, rom.image_font_z_addr,
}
local font<const> = require('cartlib/font')

local font_id<const> = 'nemesis_s'
local glyphs<const> = {
	[','] = rom.image_font_comma_addr,
	['.'] = rom.image_font_dot_addr,
	['!'] = rom.image_font_exclamation_addr,
	['?'] = rom.image_font_question_addr,
	["'"] = rom.image_font_apostrophe_addr,
	[' '] = rom.image_font_space_addr,
	['-'] = rom.image_font_hyphen_addr,
}

for codepoint = 0x41, 0x5a do
	local glyph<const> = string.char(codepoint)
	glyphs[glyph] = letters[codepoint - 0x41]
end

for codepoint = 0x30, 0x39 do
	local glyph<const> = string.char(codepoint)
	glyphs[glyph] = digits[codepoint - 0x30]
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
