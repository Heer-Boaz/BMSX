local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
-- Packed by dev/tools/selection_art.py in the order of the selection tables.
local countries<const>: *u8 = require('bmsx/assets').bin_ic_select_addr
local offsets<const>: *u8 = countries + 30
local flares<const>: *u8 = countries + 38
local movement<const>: *u8 = countries + 82

local glint<const>: *u8 = countries + 94
local burst_zoom<const>: *u8 = glint + 16
local burst_pose<const>: *u8 = burst_zoom + 39

local member_step<const> = {
	phase = 'presentation', clock_source = clock.manual, frames = timeline.range(6),
	apply = function(seat, frame)
		local x = 48 + 32 * seat.cursor - seat.dx * movement[5 - frame]
		if frame < 2 then
			if seat.cursor == 0 and seat.dx == 1 then x = x + 256
			elseif seat.cursor == 7 and seat.dx == -1 then x = x - 256 end
		end
		seat.cursor_x = x
	end,
}

-- The name returns after six drawings. The last three turns still
-- belong to this step: neither fresh input nor paired cursors are due.
local flag_step<const> = {
	phase = 'presentation', clock_source = clock.manual, frames = timeline.range(9),
	apply = function(seat, frame)
		seat.moving = frame < 6
		local x, y = 80 + 32 * (seat.cursor % 6), 68 + 24 * (seat.cursor // 6)
		if seat.moving then
			x = x - seat.dx * movement[5 - frame]
			y = y - seat.dy * movement[11 - frame]
		end
		seat.cursor_x, seat.cursor_y = x, y
	end,
}

local flag_flash<const> = {
	phase = 'presentation', clock_source = clock.manual, frames = timeline.range(22),
	apply = function(seat, frame) seat.flash = 21 - frame end,
}

-- 1c1e6..1c21e. The first burst is one turn after confirmation.
-- DBRA holds for delay+1 turns before the next instruction runs.
local confirmations<const> = {}
for member = 0, 7 do
	local first<const> = offsets[member]
	local keys<const> = {}
	local frame = 1
	for burst = 0, flares[first] do
		local index<const> = first + 1 + 3 * burst
		keys[burst + 1] = {
			frame = frame, event = 'member_burst', direction = 'forward',
			payload = { x = flares[index], y = 224 - flares[index + 1] },
		}
		frame = frame + flares[index + 2] + 2
	end
	confirmations[member] = { def = {
		phase = 'presentation', clock_source = clock.manual, frames = timeline.range(frame),
		tracks = {{kind = 'event', keys = keys}},
	} }
end

return {
	countries = countries, glint = glint, burst_zoom = burst_zoom, burst_pose = burst_pose,
	member_step = member_step, flag_step = flag_step,
	flag_flash = flag_flash, confirmations = confirmations,
}
