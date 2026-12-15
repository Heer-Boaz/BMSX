local proj<const> = require('game/projection')

-- Shared original sprite helpers: 1717c takes a direct pose; 179c4,
-- 17a3a and 17368 add the quantized facing after LOD. Caches belong to the actor,
-- while body/shadow submissions live only for this scheduler interval.
local body<const> = function(s, base_address, pose, x, y, z, directional, tilt)
	local a<const>, c<const> = s.actor, s.camera
	local scale, px<const>, py<const> = proj.project(c, x, y, z)
	a.cache_x, a.cache_y = px, py
	if not proj.visible(px, py) then
		a.cache_zoom = s.d4 & 0xffff
		return
	end
	a.cache_scale, a.cache_y_sort = scale, y
	local lod = c.lod
	if lod ~= 0 and (scale ~ 0x80000000) < (0x20000 ~ 0x80000000) then lod, scale = 3, scale * 2 end
	local bases<const>: *u16 = base_address
	local id = bases[lod] + pose
	if directional then id = id + (((a.facing & 0xff00) | ((a.facing + 16) & 255)) >> 5) end
	local zoom<const> = proj.zoom(c, scale, tilt)
	s.d4, a.cache_zoom = zoom, zoom
	s.body, s.body_x, s.body_y, s.body_zoom = (a.render_word << 16) | (id & 0xffff), px, py, zoom
end

-- 177fa calls ground projection independently, after the body submission.
local shadow<const> = function(s)
	local a<const> = s.actor
	local scale<const>, x<const>, y<const> = proj.project(s.camera, a.x, a.y, 0)
	s.shadow, s.shadow_x, s.shadow_y, s.shadow_zoom = 0x3d5, x, y, proj.zoom(s.camera, scale, false)
end

-- Submission registers are per original scheduler interval. No sprite call
-- on a terminal branch; the physical presenter has its own retained latch.
local begin_interval<const> = function(s)
	s.body, s.body_x, s.body_y, s.body_zoom = -1, 0, 0, 0
	s.shadow, s.shadow_x, s.shadow_y, s.shadow_zoom = -1, 0, 0, 0
end

return { body = body, shadow = shadow, begin_interval = begin_interval }
