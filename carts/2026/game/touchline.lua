local flags<const> = require('game/field_flags')
local camera<const> = require('video/camera')
local member<const> = require('actors/bench')
local s16<const> = require('game/words').signed16
local records<const>: *u16 = require('bmsx/assets').bin_ic_touchline_addr+120
-- 21ca6 slots 29..34: scene composition and projection share seat order.
local register<const> = function(objects)
	member.register()
	for seat = 1, 6 do
		local offset<const> = (seat - 1) * 3
		local coach<const> = seat == 1 or seat == 4
		local x<const> = s16(records[offset])
		objects[#objects+1] = {
			member_id = 'bench_' .. seat,
			definition_id = coach and 'coach' or 'substitute',
			options = {
				seat = seat, x = x, y = records[offset+1],
				kit = coach and (records[offset+2] >> 8) & 1 or (x < 0 and 1 or 0),
			},
		}
	end
end

-- 2220c / 23292: only actors admitted by the original near/far projector
-- advance. They consume the same RNG as the field players, in scene order.
local advance<const> = function(match)
	flags.advance(match)
	for i=1,6 do
		local attendant<const> = match.bench[i]
		local sc<const>,sx<const>,sy<const> = camera.project(match,attendant.x,attendant.y,0)
		local far<const> = sc<=0x20000
		if attendant.coach then
			attendant.visible=far and ((sx+180)&65535)<368 and ((sy+48)&65535)<288 or
				not far and ((sx+200)&65535)<416 and ((sy+112)&65535)<352
		else
			attendant.visible=far and ((sx+176)&65535)<352 and ((sy+28)&65535)<272 or
				not far and ((sx+192)&65535)<384 and ((sy+72)&65535)<320
		end
		if attendant.visible then
			attendant.scale=far and sc*2 or sc;attendant.sx,attendant.sy=sx,sy
			attendant:perform(far)
		end
	end
end
-- 192CC / 221E0 / 2326E: task 25 restarts the sideline after
-- a regulation penalty. Only a visible seat begins its next action.
local reset<const> = function(match)
	for i=1,6 do
		local member<const> = match.bench[i]
		member.visible=false
		member.reaction=nil
		member.director:transition_to('/ready')
	end
end

return {reset=reset,register=register,advance=advance}
