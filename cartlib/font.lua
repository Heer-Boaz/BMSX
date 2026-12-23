local text_component<const> = require('cartlib/text/text_component')
local font_catalog<const> = require('cartlib/text/font_catalog')
local world<const> = require('cartlib/world/world')

local font<const> = {
	get = font_catalog.get,
	write_glyph_range = font_catalog.write_glyph_range,
	advance = font_catalog.advance,
}

function font.define(id, definition)
	local resolved_font<const> = font_catalog.replace(id, definition)
	if resolved_font == nil then
		return
	end
	world.visit_admitted_components(text_component, function(component)
		if component.font.id == id then
			component:set_font(resolved_font)
		end
	end)
end

return font
