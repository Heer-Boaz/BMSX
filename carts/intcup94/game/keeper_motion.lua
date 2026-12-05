-- 135c6/135e4/13624: the keeper carries two 16.16 registers even
-- though the other actors read only the published integer halves.
local move<const> = function(a,dx,dy)
	a.fx,a.fy=a.fx+dx,a.fy+dy;a.x,a.y=a.fx//65536,a.fy//65536
end
local inside<const> = function(a)
	local x<const> = math.abs(a.x)
	return x>=0x1280 and x<0x1980 and a.y>=0x600 and a.y<0x1500
end
local clamp<const> = function(a)
	a.x=math.max(0x1280,math.min(0x1980,math.abs(a.x)))*(a.x<0 and -1 or 1)
	a.y=math.max(0x600,math.min(0x1500,a.y))
	a.fx=(a.x<<16)|(a.fx&65535);a.fy=(a.y<<16)|(a.fy&65535)
end
return {move=move,inside=inside,clamp=clamp}
