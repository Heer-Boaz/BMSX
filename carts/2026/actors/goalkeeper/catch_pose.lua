local state<const> = require('actors/goalkeeper/states')
local show_pair<const> = require('actors/footballer/ball_pose').show
local address<const> = require('cartlib/rom_dir').resource('ic_keeper').addr
local orders<const>: *u8 = address
local airborne<const> = function(goalkeeper,stage)
	local seq<const>,oct<const> = goalkeeper.save_style,((goalkeeper.facing+16)&255)>>5
	local order,offset
	if seq==state.style.upright_catch then
		offset=3
		if stage==0 then order=((goalkeeper.facing-112)&255)>=128 and 255 or 1
		else order=orders[64+(oct>>1)*4+stage-1] end
	elseif seq==state.style.reaching_catch then order=orders[oct*7+stage];offset=7
	elseif seq==state.style.high_diving_catch then order=orders[80+(goalkeeper.jump_heading>=128 and 3 or 0)+stage];offset=3
	else
		if stage>=2 then offset=7;order=orders[(goalkeeper.facing>>2)-(goalkeeper.facing>>5)+stage+1]
		else offset=2;order=orders[86+(goalkeeper.jump_heading>=128 and 2 or 0)+stage] end
	end
	show_pair(goalkeeper,goalkeeper.graphic,goalkeeper.graphic+offset,order)
end
return {airborne=airborne,orders=address}
