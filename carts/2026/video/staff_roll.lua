local art<const> = require('video/indexed')

-- 27e0a writes into an independent 20-column PF over the ending pitch.
-- The 68020 script publishes whole rows. Only its currently visible
-- lines are submitted; no full-length credits bitmap is kept in VRAM.
local draw<const> = function(batch,f)
	local zoom=0
	if f.op==2 then zoom=math.max(0,8*(f.wait-1))
	elseif f.op==3 then zoom=math.min(255,8*(33-f.wait)) end
	local scale<const> = 65536//(256-math.min(255,zoom))
	local cx<const>,cy<const> = f.center_x,f.center_y
	local x<const> = cx-(cx*scale)//256
	for row=0,13 do
		local id<const> = f.rows[row]
		if id then
			local y<const> = cy+((224-16*row-cy)*scale)//256
			art.draw(batch,id,0,x,y,scale,scale)
			if f.digits and row==11 then art.draw(batch,f.digits,0,x,y,scale,scale) end
		end
	end
	if f.publisher then art.draw(batch,0x1c40,0,32,112,256,256) end
end
return {draw=draw}
