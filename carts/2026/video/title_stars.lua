local rom<const> = require('bmsx/assets')
local random<const> = require('game/random').advance
local image<const> = require('cartlib/gx/image')
local list<const> = require('cartlib/gx/command_list')
local inks<const> = require('video/indexed').banks
local programs<const>: *u8 = rom.bin_ic_title_stars_addr

struct title_star
	x: word
	velocity: word
	y: word
	first: u8
	last: u8
	strip: u16
end
bss stars: title_star[64]
bss ink_phase: word[65]

-- 3A97A: the delay and strip share a draw. Each star inherits the ball's
-- velocity on its birth turn, not the current velocity of the logo.
local launch<const> = function(cabinet)
	for i=0,64 do ink_phase[i]=0 end
	for i=0,63 do
		local star<const>: *title_star = &stars[i]
		local seed<const> = random(cabinet)
		local birth<const> = (seed>>8)&31
		local strip<const> = seed&3
		-- The first pose reaches the display one turn after the corresponding ball pose.
		star.first=birth+1
		star.last=star.first+programs[strip]
		star.strip=4+96*strip
		local spread<const> = random(cabinet)&255
		local travel<const> = 416*birth-3*birth*(birth-1)
		star.velocity=(416-6*birth)<<11
		star.x=((253-((travel+31) >>> 5))<<16)+spread*spread*spread
		star.y=60-(random(cabinet)>>10)
		ink_phase[star.first]=ink_phase[star.first]+1
		ink_phase[star.last]=ink_phase[star.last]-1
	end
	-- 3A958 rotates even off screen. Integrate the visible counts once
	-- so dropped presentations cannot change the following picture.
	local active,phase=0,0
	for i=0,64 do
		active=active+ink_phase[i]
		ink_phase[i]=phase
		phase=phase+active
	end
end

local draw<const> = function(batch,tick)
	local sheet<const> = image.acquire(batch,rom.image_title_stars)
	local phase=ink_phase[tick]
	if batch.word_count+257>batch.word_capacity then list.submit(batch) end
	for i=0,63 do
		local star<const>: *title_star = &stars[i]
		if tick>=star.first and tick<star.last then
			phase=phase+1
			local age<const> = tick-star.first
			local frame<const> = star.strip+3*age
			local size<const> = programs[frame+2]
			local x<const> = 160-((star.x+(age+1)*star.velocity) >>> 16)-(size >>> 1)
			if x<320 and x+size>0 then
				image.draw_source_rect(sheet,batch,programs[frame],programs[frame+1],size,size,
					x,star.y-(size >>> 1),0xffffffff,0,0,inks[0x159+(phase&3)])
			end
		end
	end
end

return {launch=launch,draw=draw}
