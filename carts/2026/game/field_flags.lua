local camera<const> = require('video/camera')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')

-- 259d4: the field-object visibility window is narrower than the
-- general sprite clip. Outside it a pole cannot be hit and stops waving.
local project<const> = function(match,part,x,y,z)
	local scale<const>,sx<const>,sy<const> = camera.project(match,x,y,z)
	local far<const> = scale<=0x20000
	if far then
		if sx< -176 or sx>=176 or sy< -12 or sy>=244 then return end
	elseif sx< -192 or sx>=192 or sy< -40 or sy>=248 then return end
	part.sx,part.sy,part.scale=sx,sy,far and scale*2 or scale
	local flags<const> = match.flags
	flags.count=flags.count+1
	flags.visible[flags.count]=part
	return far and 0x14ff or 0x14d6
end

-- 25b6e reserves a single flying pennant. The ground shadow and
-- cloth are projected separately, at the same painter depth.
local flight<const> = {
	phase='physical',clock_source=clock.manual,frames=timeline.range(105),
	apply=function(match,turn)
		if turn==0 or (turn>64 and turn&1~=0) then return end
		local group<const> = match.flags
		local pole<const> = group.origin
		local x<const>,y<const> = pole.x+turn*pole.drift,pole.y+4*turn
		-- Sum of (64-i) ASR 1 over the first 'turn' steps.
		local z<const> = 32*turn-((turn+1)*(turn+1) >>> 2)
		local shadow<const>,cloth<const> = group.shadow,group.cloth
		local ground<const> = project(match,shadow,x,y,0)
		if ground then shadow.pose,shadow.y=ground+33+turn%5,y end
		local air<const> = project(match,cloth,x,y,z)
		if air then cloth.pose,cloth.y=air+28+turn%5,y end
	end,
}

local advance<const> = function(match)
	local group<const> = match.flags
	group.count=0
	if group.flight.playing then match.timelines:advance('loose_flag') end
	for i=1,6 do
		local pole<const> = group[i]
		-- 25B14–25B1A: the bend continues offscreen. Its final turn
		-- re-enters 25A4C before this turn's visibility and contact test.
		if pole.bend.playing then pole.timelines:advance('body') end
		local base<const> = project(match,pole,pole.x,pole.y,0)
		if base then
			if pole.director.active_frame_work then pole.director:update() end
			pole.pose=base+pole.cell
		end
	end
end

return {advance=advance,flight=flight}
