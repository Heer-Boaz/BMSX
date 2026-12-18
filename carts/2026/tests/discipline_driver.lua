local bearing<const> = require('game/geometry').polar

-- Play for a witnessed foul: chase an opponent in front of the official;
-- when in grabbing range release the stick and press B. No state writes.
local play<const> = function(m)
	local a<const> = m.cup.pads[0].actor
	local r<const> = m.referee
	local rx<const>,ry<const> = r.x >>> 16,r.y >>> 16
	local d,dx,dy,range=0x7fffffff,0,0,0
	for i=12,21 do
		local p<const> = m.players[i]
		local x<const>,y<const> = p.x-a.x,p.y-a.y
		local dist<const> = x*x+y*y
		local vx<const>,vy<const> = p.x-rx,p.y-ry
		local cost<const> = dist+3*(vx*vx+vy*vy)+(((bearing(vx,vy)-r.facing+64)&255)>=128 and 0x300000 or 0)
		if not p.sent_off and cost<d then d,dx,dy,range=cost,x,y,dist end
	end
	if not a.has_ball and range<0x9000 and m.tick%15<9 then return 32 end
	if a.has_ball and math.abs(a.x-rx)<0x280 and math.abs(a.y-ry)<0x280 then
		-- Let a defender challenge near the official instead of sending
		-- the ball away from the contact and taking his gaze with it.
		return 0
	end
	if a.has_ball then dx,dy=rx-a.x,ry-a.y end
	local x<const>,y<const> = math.abs(dx),math.abs(dy)
	local keys=0
	if x>40 and x*2>=y then keys=dx<0 and 8 or 4 end
	if y>40 and y*2>=x then keys=keys|(dy<0 and 2 or 1) end
	return keys
end

local flank_keys<const> = function(tick)
	if tick>=2606 and tick<2646 then return 10 end
	if tick>=2710 and tick<2734 or tick==3585 then return 9 end
	if tick>=2646 and tick<3585 then return 8 end
	if tick>=3586 and tick<3590 then return 25 end
	return 0
end

return {play=play,flank_keys=flank_keys}
