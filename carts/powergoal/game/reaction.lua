local data<const> = require('game/rom_data')
local field<const> = require('game/field')
local proj<const> = require('game/projection')
local signed16<const> = require('game/words').signed16

-- Render helper 1717c takes a direct pose. 17a3a and 17368 add the
-- quantized facing after choosing LOD. Cached fields belong to the actor,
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

-- Enter after pending dispatcher 168d6 / JSR at 16942. The neutral M19
-- seed already includes the dispatcher writes. Each subsequent advance is
-- one real task resume. There is no fall->lying or lying->rise empty tick.
local advance<const> = function(s)
	local a<const> = s.actor
	s.body, s.body_x, s.body_y, s.body_zoom = -1, 0, 0, 0
	s.shadow, s.shadow_x, s.shadow_y, s.shadow_zoom = -1, 0, 0, 0
	s.sound = 0
	local pc = s.boundary
	if pc == 0x16cfe then
		a.flags = a.flags | 0x8000
		a.speed = 16
		field.release(a, s.ball)
		s.d4, a.impulse, a.phase = 1, 40, 0
		local counts<const>: *u16 = data.fall_counts
		s.cursor, s.remaining = 0, counts[0]
		pc = 0x16d24
	elseif pc == 0x16d7e then
		s.remaining = (s.remaining - 1) & 0xffff
		pc = 0x16d24
		if s.remaining == 0xffff then
			a.phase = (a.phase + 1) & 0xffff
			local counts<const>: *u16 = data.fall_counts
			s.cursor = s.cursor + 1
			s.remaining = counts[s.cursor]
			if (s.remaining & 0x8000) ~= 0 then pc = 0x16c16 end
		end
	elseif pc == 0x16c42 then
		s.remaining = (s.remaining - 1) & 0xffff
		if s.remaining ~= 0xffff then pc = 0x16c2e else
			a.heading, a.rise_pose = a.facing, 0
			local counts<const>: *u16 = data.rise_counts
			s.cursor, s.remaining = 0, counts[0]
			pc = 0x17328
		end
	elseif pc == 0x1734e then
		s.remaining = (s.remaining - 1) & 0xffff
		if s.remaining == 0xffff then
			a.rise_pose = (a.rise_pose + 8) & 0xffff
			local counts<const>: *u16 = data.rise_counts
			s.cursor = s.cursor + 1
			s.remaining = counts[s.cursor]
			if (s.remaining & 0x8000) ~= 0 then
				a.speed, a.pending, a.flags = 0, 0, a.flags & 0x3fff
				s.boundary = 0x14ba8 -- JMP player initialization, NOT RTS to 16948
				return
			end
		end
		pc = 0x17328
	end
	if pc == 0x16d24 then
		if a.phase ~= 0 and s.d4 ~= 0 then
			s.d4 = (s.d4 + a.impulse) & 0xffff
			if (s.d4 & 0x8000) ~= 0 then s.d4, s.sound = 0, 0x6d
			else a.impulse = (a.impulse - 4) & 0xffff end
		end
		field.move(a, s.camera)
		local pose = a.phase
		local heading<const> = signed16(a.heading)
		if heading <= 0x40 or heading >= 0xc0 then pose = (pose + 6) & 0xffff end
		a.height = s.d4
		body(s, data.fall_base, pose, a.x, a.y, a.height, false, true)
		local scale<const>, x<const>, y<const> = proj.project(s.camera, a.x, a.y, 0)
		s.shadow, s.shadow_x, s.shadow_y, s.shadow_zoom = 0x3d5, x, y, proj.zoom(s.camera, scale, false)
		s.d4 = a.height -- MOVEM.L restores live D4 after both calls
		s.boundary = 0x16d7e
	elseif pc == 0x16c16 or pc == 0x16c2e then
		if pc == 0x16c16 then
			a.speed = 0
			if s.match_state == 3 then s.remaining = 120 else s.remaining = a.recovery_delay end
		end
		body(s, data.lying_base, 0, a.x, a.y, 0, true, false)
		s.boundary = 0x16c42
	elseif pc == 0x17328 then
		local x<const>, y<const> = a.x, a.y
		field.move(a, s.camera)
		field.turn(a)
		body(s, data.rise_base, a.rise_pose, x, y, 0, true, true)
		s.boundary = 0x1734e
	end
end

return { advance = advance }
