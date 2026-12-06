local art<const> = require('video/indexed')
local selection<const> = require('video/selection')
local cabinet<const> = require('game/cabinet')

local draw<const> = function(batch,m)
	if m.phase==cabinet.choose then selection.draw(batch,m);return end
	if m.phase==cabinet.start then
		art.start_background(batch,m.tick)
		art.draw(batch,0x1a47,0,88,112,256,256);art.draw(batch,0x1a48,0,88,128,256,256)
		art.draw(batch,0x1a49,0,256,208,256,256);art.draw(batch,0x1a4a+m.credits,0,312,208,256,256)
		return
	end
	-- 3a030 writes one row-scroll latch for each band of 32 scanlines.
	-- The settled title keeps moving by 32/64 of a pixel per tick.
	for row=0,6 do
		local x=(row&1==0 and 28+(m.tick>>1) or 7-((m.tick+1)>>1))%96-96
		while x<320 do art.draw(batch,0x1a40,0,x,row*32,256,256);x=x+96 end
	end
	art.draw(batch,0x1a42,0,128,15,256,256)
	art.draw(batch,0x1a41,0,0,0,256,256)
	art.draw(batch,0x1a43,0,112,32,256,256)
	art.draw(batch,0x1a44,0,96,166,256,256)
	art.draw(batch,0x1a45,0,40,200,256,256);art.draw(batch,0x1a46,0,80,208,256,256)
end
return {draw=draw}
