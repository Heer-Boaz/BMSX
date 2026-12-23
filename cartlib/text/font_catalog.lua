local command_list<const> = require('cartlib/gx/command_list')
local byte<const> = string.byte
local read_utf8<const> = utf8.read

local font_catalog<const> = {}

local fonts<const> = {}

-- A packed face directly indexes U+0020..U+007E in ROM. Zero denotes a
-- missing glyph. Sparse definitions also cover the system and custom faces.
local glyph_at<const> = function(ascii, items, codepoint)
	if ascii and codepoint >= 32 and codepoint <= 126 then
		local packed<const>: *word = ascii
		local address<const> = packed[codepoint - 32]
		if address ~= 0 then return address end
	end
	return items[codepoint]
end

local empty<const> = {}
local build_font<const> = function(id, definition)
	local ascii<const> = definition.ascii
	local items = empty
	if definition.glyphs then
		items = {}
		for glyph, address in pairs(definition.glyphs) do
			local codepoint<const> = read_utf8(glyph, 1, #glyph)
			items[codepoint] = address
		end
	end
	local fallback<const> = glyph_at(ascii, items, 0x3f)
	local lower<const>: *gx_image = glyph_at(ascii, items, 0x61)
	local line<const>: *gx_image = glyph_at(ascii, items, 0x41) or lower or fallback
	local face<const> = {
		id = id, ascii = ascii, items = items, fallback = fallback,
		advance_padding = definition.advance_padding or 0,
		line_height = definition.line_height or (line.size >> 16),
		char_width = lower and (lower.size & 0xffff),
		tab = not items[9] and glyph_at(ascii, items, 32),
	}
	fonts[id] = face
	return face
end

function font_catalog.replace(id, definition)
	local previous<const> = fonts[id]
	local face<const> = build_font(id, definition)
	if previous then return face end
end

function font_catalog.get(id)
	return fonts[id]
end

-- The horizontal advance of one codepoint, as write_glyph_range lays it out.
function font_catalog.advance(face, codepoint)
	local tab<const> = codepoint == 9 and face.tab
	local glyph<const>: *gx_image = tab or glyph_at(face.ascii, face.items, codepoint) or face.fallback
	return ((glyph.size & 0xffff) + face.advance_padding) * (tab and 4 or 1)
end

function font_catalog.write_glyph_range(face, text, first_byte, last_byte, target)
	local ascii<const>, items<const> = face.ascii, face.items
	local padding<const>, fallback<const> = face.advance_padding, face.fallback
	local page, size
	local uniform_page, uniform_size = true, true
	local x_offsets = target.x_offsets
	if x_offsets == nil then
		x_offsets = {}
		target.x_offsets = x_offsets
	end
	local width = 0
	local geometry_left = 0
	local geometry_right = 0
	local geometry_bottom = 0
	local length = 0
	local position = first_byte
	while position <= last_byte do
		local codepoint = byte(text, position)
		if codepoint < 0x80 then
			position = position + 1
		else
			codepoint, position = read_utf8(text, position, last_byte)
		end
		length = length + 1
		local index<const> = length
		local tab<const> = codepoint == 9 and face.tab
		local glyph<const>: *gx_image = tab or glyph_at(ascii, items, codepoint) or fallback
		local extent<const> = glyph.size
		if length == 1 then
			page, size = glyph.page, extent
		else
			if page ~= glyph.page then uniform_page = false end
			if size ~= extent then uniform_size = false end
		end
		target[index] = glyph
		x_offsets[index] = width
		if width < geometry_left then geometry_left = width end
		local glyph_width<const> = extent & 0xffff
		local right<const> = width + glyph_width
		if right > geometry_right then geometry_right = right end
		if (extent >> 16) > geometry_bottom then geometry_bottom = (extent >> 16) end
		width = width + (glyph_width + padding) * (tab and 4 or 1)
	end
	for index = length + 1, #target do
		target[index] = nil
	end
	target.draw = length == 0 and command_list.blit_span or command_list.span_writer(target[1], uniform_size, uniform_page)
	target.glyph_count = length
	target.visible_count = length
	target.geometry_left = geometry_left
	target.geometry_right = geometry_right
	target.geometry_bottom = geometry_bottom
	return width
end

return font_catalog
