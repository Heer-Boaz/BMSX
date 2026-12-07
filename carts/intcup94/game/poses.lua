local rom<const> = require('cartlib/rom_dir')
local address<const> = rom.resource('ic_animation').addr+32
local durations<const>: *u16 = address
-- c7fa..c834 keeps a word program counter and a DBRA hold count. The
-- active composite is also the pose the renderer sees; no second clock.
local pose<const> = function(footballer,graphic,pc,stride)
	footballer.pose_stride=stride or 8;footballer.action=graphic;footballer.pose_pc=pc+1;footballer.pose_wait=durations[pc]
end
local advance_pose<const> = function(footballer)
	if footballer.pose_wait==0 then
		local cycles<const> = durations[footballer.pose_pc]
		if cycles==65535 then footballer.action=0;footballer.pose_stride=8
		else footballer.action=footballer.action+footballer.pose_stride;footballer.pose_pc=footballer.pose_pc+1;footballer.pose_wait=cycles end
	else footballer.pose_wait=footballer.pose_wait-1 end
end

return {start=pose,advance=advance_pose,program=address,get_up_sprite=0x2c9,get_up_program=13}
