local camera<const> = require('video/camera')
local s16<const> = require('game/words').signed16
local actor<const> = require('actors/attendant')
local records<const>: *u16 = require('bmsx/assets').bin_ic_touchline_addr + 156

-- 21ca6 slots 35..50. One set of objects serves both ends. 22b14
-- reflects their X and the composite; it does not allocate another row.
local register<const> = function(objects)
	actor.register()
	for slot = 1, 16 do
		local index<const> = (slot - 1) * 3
		local variant<const> = records[index + 2]
		objects[#objects+1] = {
			member_id = 'attendant_' .. slot, definition_id = 'attendant',
			options = {
				slot = slot, x = records[index], y = records[index + 1],
				kit = (variant >> 8) & 3, period = variant & 255, animated = variant & 0x8000 ~= 0,
			},
		}
	end
end

-- 22b98..22d20: only visible attendants take a turn. Unlike the bench,
-- leaving the screen retires the reaction and resets the watching cycle.
local advance<const> = function(match)
	local group<const>, ball<const> = match.goal_line, match.ball
	local right<const> = match.scroll_x >= 0
	local sign<const> = right and 1 or -1
	-- With this ground lens the farthest Y has the smallest scale.
	-- If even the closest X at that Y is outside, the whole row is out.
	local _<const>, edge<const> = camera.project(match, sign * 0x1a80, 0x1700, 0)
	if ((edge + 176) & 65535) >= 352 then
		for j = 1, group.count do group[group.order[j]].state_machines:dispatch('leave_view') end
		group.count = 0
		return
	end
	local bx<const>, by<const> = ball.x // 65536, ball.y // 65536
	group.count = 0
	for i = 1, 16 do
		local member<const> = group[i]
		local x<const> = sign * member.x
		local scale<const>, sx<const>, sy<const> = camera.project(match, x, member.y, 0)
		local far<const> = scale <= 0x20000
		local director<const> = member.director
		if ((sx + 176) & 65535) >= 352 or ((sy + 32) & 65535) >= (far and 272 or 320) then
			if director.current_id ~= 'offscreen' then member.state_machines:dispatch('leave_view') end
		else
			group.count = group.count + 1
			group.order[group.count] = i
			member.sx, member.sy, member.scale, member.mirror = sx, sy, far and scale * 2 or scale, right
			if director.current_id == 'offscreen' then member.state_machines:dispatch('enter_view') end
			if director.active_frame_work then
				member.dx, member.dy = bx - x, by - member.y
				director:update()
			end
			member.pose = 0x13dd + member.cell + (far and 25 or 0)
			if member.double then member.offset = s16(scale >> 4) * member.shift * 4 // 65536 end
		end
	end
end

return { register = register, advance = advance }
