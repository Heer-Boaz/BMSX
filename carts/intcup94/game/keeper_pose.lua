local address<const> = require('cartlib/rom_dir').resource('ic_keeper').addr
-- 11d04, 12374, 1298c: a signed order byte is an actual sprite-list
-- instruction. Zero omits the ball; negative submits it before the keeper.
-- The separate ball composite has no team palette displacement.
local pair<const> = function(a,body,ball,order)
	if order==0 then a.graphic=body;a.layer2=0;a.plain=0
	elseif order>=128 then a.graphic=ball;a.layer2=body;a.plain=1
	else a.graphic=body;a.layer2=ball;a.plain=2 end
end
local orders<const>: *u8 = address
local airborne<const> = function(a,stage)
	local seq<const>,oct<const> = a.sequence,((a.facing+16)&255)>>5
	local order,offset
	if seq==1 then
		offset=3
		if stage==0 then order=((a.facing-112)&255)>=128 and 255 or 1
		else order=orders[64+(oct>>1)*4+stage-1] end
	elseif seq==2 then order=orders[oct*7+stage];offset=7
	elseif seq==3 then order=orders[80+(a.jump_heading>=128 and 3 or 0)+stage];offset=3
	else
		if stage>=2 then offset=7;order=orders[(a.facing>>2)-(a.facing>>5)+stage+1]
		else offset=2;order=orders[86+(a.jump_heading>=128 and 2 or 0)+stage] end
	end
	pair(a,a.graphic,a.graphic+offset,order)
end
return {pair=pair,airborne=airborne,orders=address}
