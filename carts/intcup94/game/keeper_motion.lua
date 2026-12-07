-- 135c6/135e4/13624: the keeper carries two 16.16 registers even
-- though the other actors read only the published integer halves.
local move<const> = function(goalkeeper,dx,dy)
	goalkeeper.fx,goalkeeper.fy=goalkeeper.fx+dx,goalkeeper.fy+dy;goalkeeper.x,goalkeeper.y=goalkeeper.fx//65536,goalkeeper.fy//65536
end
local inside<const> = function(goalkeeper)
	local x<const> = math.abs(goalkeeper.x)
	return x>=0x1280 and x<0x1980 and goalkeeper.y>=0x600 and goalkeeper.y<0x1500
end
local clamp<const> = function(goalkeeper)
	goalkeeper.x=math.max(0x1280,math.min(0x1980,math.abs(goalkeeper.x)))*(goalkeeper.x<0 and -1 or 1)
	goalkeeper.y=math.max(0x600,math.min(0x1500,goalkeeper.y))
	goalkeeper.fx=(goalkeeper.x<<16)|(goalkeeper.fx&65535);goalkeeper.fy=(goalkeeper.y<<16)|(goalkeeper.fy&65535)
end
return {move=move,inside=inside,clamp=clamp}
