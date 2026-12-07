local address<const> = require('cartlib/rom_dir').resource('ic_keeper').addr
-- 11d04, 12374, 1298c: a signed order byte is an actual sprite-list
-- instruction. Zero omits the ball; negative submits it before the keeper.
-- The separate ball composite has no team palette displacement.
local pair<const> = function(goalkeeper,body,ball,order)
	if order==0 then goalkeeper.graphic=body;goalkeeper.layer2=0;goalkeeper.plain=0
	elseif order>=128 then goalkeeper.graphic=ball;goalkeeper.layer2=body;goalkeeper.plain=1
	else goalkeeper.graphic=body;goalkeeper.layer2=ball;goalkeeper.plain=2 end
end
local orders<const>: *u8 = address
local airborne<const> = function(goalkeeper,stage)
	local seq<const>,oct<const> = goalkeeper.sequence,((goalkeeper.facing+16)&255)>>5
	local order,offset
	if seq==1 then
		offset=3
		if stage==0 then order=((goalkeeper.facing-112)&255)>=128 and 255 or 1
		else order=orders[64+(oct>>1)*4+stage-1] end
	elseif seq==2 then order=orders[oct*7+stage];offset=7
	elseif seq==3 then order=orders[80+(goalkeeper.jump_heading>=128 and 3 or 0)+stage];offset=3
	else
		if stage>=2 then offset=7;order=orders[(goalkeeper.facing>>2)-(goalkeeper.facing>>5)+stage+1]
		else offset=2;order=orders[86+(goalkeeper.jump_heading>=128 and 2 or 0)+stage] end
	end
	pair(goalkeeper,goalkeeper.graphic,goalkeeper.graphic+offset,order)
end
return {pair=pair,airborne=airborne,orders=address}
