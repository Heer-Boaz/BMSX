local divs<const> = require('game/words').divs

-- D718: both an immediate handoff and arrival after a flight restart
-- the search at the nearest player with a fresh transfer interval.
local settle<const> = function(pad)
	pad.marker_flying, pad.rank, pad.switch_polls = false, 1, 50
end

-- D778 / D7B0: control changes immediately. Only the marker travels,
-- and only after fifty polls without possession since the last switch.
local transfer<const> = function(pad, previous)
	pad.marker_flying = true
	pad.marker_x = previous.screen_x << 16
	pad.marker_y = previous.screen_y << 16
end

-- D7BA: re-aim at the last published projection every field turn.
-- The minor axis keeps its fraction and advances at half the major rate.
local sample<const> = function(pad)
	local player<const> = pad.actor
	local x<const>, y<const> = player.screen_x, player.screen_y
	if pad.marker_flying then
		local dx<const>, dy<const> = x - (pad.marker_x >>> 16), y - (pad.marker_y >>> 16)
		local w<const>, h<const> = math.abs(dx), math.abs(dy)
		if (w >= 16 or h >= 16) and w < 768 and h < 768 then
			if w >= h then
				pad.marker_x = pad.marker_x + (dx < 0 and -0x100000 or 0x100000)
				pad.marker_y = pad.marker_y + (divs(dy << 16, w) << 3)
			else
				pad.marker_y = pad.marker_y + (dy < 0 and -0x100000 or 0x100000)
				pad.marker_x = pad.marker_x + (divs(dx << 16, h) << 3)
			end
		else
			settle(pad)
		end
	end
	if not pad.marker_flying then
		pad.marker_x, pad.marker_y = x << 16, y << 16
	end
	-- DA12 uses the permanent member bit, not the current joystick.
	pad.marker_graphic = not player.held_by and player.scale>0 and
		(0x11e5 + pad.port + 4*player.side + (player.captain and 8 or 0))
	pad.marker_lift = ((player.scale >> 3) * 0xc0) >> 16

	-- DA52: keep the original captain visible when another player
	-- takes the stick. A second human controlling him has his own marker.
	local captain<const> = pad.captain
	local control<const> = captain.control
	pad.show_captain = captain.captain == pad and not captain.sent_off
		and (not control or control.actor ~= captain or control.marker_flying)
		and captain.screen_x >= -224 and captain.screen_x < 224
		and captain.screen_y >= -128 and captain.screen_y < 256
	if pad.show_captain then
		pad.captain_x = captain.screen_x
		pad.captain_y = captain.screen_y + (((captain.scale >> 3) * 0xc0) >> 16)
	end
end

return {settle=settle, transfer=transfer, sample=sample}
