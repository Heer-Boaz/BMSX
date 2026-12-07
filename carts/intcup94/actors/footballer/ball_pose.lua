-- 11d04, 12374, 1298c: a signed order byte is an actual sprite-list
-- instruction. Zero omits the ball; negative submits it before the keeper.
-- The separate ball composite has no team palette displacement.
local pair<const> = function(footballer,body_sprite,ball_sprite,layer_order)
	if layer_order==0 then footballer.graphic=body_sprite;footballer.layer2=0;footballer.plain=0
	elseif layer_order>=128 then footballer.graphic=ball_sprite;footballer.layer2=body_sprite;footballer.plain=1
	else footballer.graphic=body_sprite;footballer.layer2=ball_sprite;footballer.plain=2 end
end
return {show=pair}
