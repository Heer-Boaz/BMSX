local rom<const> = require('bmsx/assets')
local atlas<const> = require('cartlib/gx/atlas')
local gp0<const> = require('cartlib/gx/gp0')
local assert_gameplay_textures<const> = function(hud_sources)
	for _, id in ipairs({ rom.texture_gameplay, rom.texture_status, rom.texture_font }) do
		assert(atlas.residents[id] ~= nil,
			'gameplay admission evicted required texture ' .. id)
	end
	-- Retained HUD packet words must follow atlas relocation across scene reloads.
	for _, address in ipairs(hud_sources) do
		local source<const>: *gx_image = address
		local texture<const> = atlas.residents[source.texture]
		local record<const>: *gx_texture = source.texture
		local page<const>: *gx_page = source.page
		assert(page.mode == gp0.palette4_draw_mode(texture.x, 0, texture.y, gp0.draw_mode_blend_half)
			and page.clut == gp0.uv_clut(0, 0, texture.x, texture.y + record.height),
			'HUD page did not follow its current texture allocation')
	end
end
local fixture<const> = require('tests/carts/nemesis_s/fixture')

return {
	kind = 'integration',
	tests = {
		gameplay_texture_residency = function(t)
			local hud_sources<const> = { rom.image_status_powerup_empty_addr, rom.image_font_9_addr }
			local director<const> = fixture.start_game(t)
			assert_gameplay_textures(hud_sources)
			local previous<const> = director.gameplay
			director.state_machines:transition_to('/game_start')
			t:wait_until('replacement gameplay textures', function()
				return director.gameplay ~= nil and director.gameplay ~= previous
			end, 30)
			assert_gameplay_textures(hud_sources)
		end,
	},
}
