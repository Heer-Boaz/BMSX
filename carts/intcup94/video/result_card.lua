local art<const> = require('video/indexed')
-- 1fb56 replaces two eight-line bands per PF rectangle. The released
-- pitch is still underneath the first bands; there is no framebuffer dump.
local draw<const> = function(batch,f,s)
	local last<const> = math.min(13,(f.age-39)//2)
	for i=0,last do art.draw(batch,0x1a00+i,0,0,i<<4,256,256) end
	if f.age>=84 then
		local x<const> = 240-f.player_x//65536
		for i=0x18,0x1d do art.draw(batch,i,0,x,208,256,256) end
	end
	if f.age>=83 and f.age<=348 then
		local x<const> = 321-f.scroll//64
		art.draw(batch,0x1900+s.portrait,0,x+16,64,256,256)
		if f.age>=87 then
			art.draw(batch,0x1a0e,0,x+64,64,256,256)
			art.draw(batch,0x1a10+math.min(9,s.personal_goals),0,x+112,64,256,256)
			art.draw(batch,0x1a10+math.min(9,s.fouls),0,x+112,80,256,256)
		end
		if f.age>=93 then
			art.draw(batch,0x1a0f,0,x+144,64,256,256)
			if s.total>=10 then art.draw(batch,0x1a20+s.total//10,0,x+224,64,256,256) end
			art.draw(batch,0x1a20+s.total%10,0,x+240,64,256,256)
		end
		art.draw(batch,0x11,0,384-f.panel_x//64,96,256,256)
	end
end
return {draw=draw}
