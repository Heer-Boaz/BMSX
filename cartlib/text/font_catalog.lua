local system_glyphs<const> = require('gpu/system_glyphs')
local command_list<const> = require('cartlib/gx/command_list')
local atlas<const> = require('cartlib/gx/atlas')
local byte<const> = string.byte
local read_utf8<const> = utf8.read

local font_catalog<const> = {}

local definitions<const> = {}
local resolved_fonts<const> = {}

local build_resolved_font<const> = function(id, definition)
	local advance_padding<const> = definition.advance_padding or 0
	local items<const> = {}
	local advances<const> = {}
	local sources<const> = {}
	local source_count = 0
	local uniform_size = true
	local uniform_size_word
	for glyph, imgid in pairs(definition.glyphs) do
		local source<const>: *gx_image = imgid
		local codepoint<const> = read_utf8(glyph, 1, #glyph)
		items[codepoint] = source
		advances[codepoint] = (source.size & 0xffff) + advance_padding
		source_count = source_count + 1
		sources[source_count] = source
		if uniform_size_word == nil then
			uniform_size_word = source.size
		elseif source.size ~= uniform_size_word then
			uniform_size = false
		end
	end
	local space<const> = items[0x20]
	if space and not items[0x09] then
		items[0x09] = space
		advances[0x09] = advances[0x20] * 4
	end
	local line_glyph<const>: *gx_image = items[0x41] or items[0x61] or items[0x3f]
	local per_source_writer, uniform_writer = command_list.span_writers(sources[1])
	if not uniform_size then
		per_source_writer = command_list.blit_span
		uniform_writer = command_list.blit_uniform_draw_mode_span
	end
	local span_binding<const> = {
		sources = sources,
		source_count = source_count,
		per_source_writer = per_source_writer,
		uniform_writer = uniform_writer,
	}
	atlas.bind_draw_mode_span(span_binding)
	return {
		id = id,
		items = items,
		advances = advances,
		line_height = definition.line_height or (line_glyph.size >> 16),
		span_binding = span_binding,
	}
end

-- Replaces the source definition and returns the rebuilt retained font only
-- when a consumer has already resolved this identity.
function font_catalog.replace(id, definition)
	definitions[id] = definition
	local previous<const> = resolved_fonts[id]
	if previous == nil then
		return nil
	end
	atlas.unbind_draw_mode_span(previous.span_binding)
	local replacement<const> = build_resolved_font(id, definition)
	resolved_fonts[id] = replacement
	return replacement
end

function font_catalog.get(id)
	local resolved_font = resolved_fonts[id]
	if resolved_font == nil then
		local definition = definitions[id]
		if definition == nil and id == 'default' then
			definition = { glyphs = system_glyphs, line_height = 6 }
			definitions[id] = definition
		end
		resolved_font = build_resolved_font(id, definition)
		resolved_fonts[id] = resolved_font
	end
	return resolved_font
end

function font_catalog.write_glyph_range(resolved_font, text, first_byte, last_byte, target)
	local items<const> = resolved_font.items
	local advances<const> = resolved_font.advances
	local fallback<const> = items[0x3f]
	local fallback_advance<const> = advances[0x3f]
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
		local glyph<const>: *gx_image = items[codepoint] or fallback
		target[index] = glyph
		x_offsets[index] = width
		if width < geometry_left then geometry_left = width end
		local right<const> = width + (glyph.size & 0xffff)
		if right > geometry_right then geometry_right = right end
		if (glyph.size >> 16) > geometry_bottom then geometry_bottom = (glyph.size >> 16) end
		width = width + (advances[codepoint] or fallback_advance)
	end
	for index = length + 1, #target do
		target[index] = nil
	end
	target.glyph_count = length
	target.visible_count = length
	target.geometry_left = geometry_left
	target.geometry_right = geometry_right
	target.geometry_bottom = geometry_bottom
	return width
end

return font_catalog
