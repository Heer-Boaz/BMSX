local rom<const> = require('cartlib/rom_dir')
local address<const> = rom.resource('ic_animation').addr+32
local durations<const>: *u16 = address
-- c7fa..c834 keeps a word program counter and a DBRA hold count. The
-- active composite is also the pose the renderer sees; no second clock.
local pose<const> = function(a,graphic,pc)
	a.action=graphic;a.pose_pc=pc+1;a.pose_wait=durations[pc]
end
local advance_pose<const> = function(a)
	if a.pose_wait==0 then
		local cycles<const> = durations[a.pose_pc]
		if cycles==65535 then a.action=0
		else a.action=a.action+8;a.pose_pc=a.pose_pc+1;a.pose_wait=cycles end
	else a.pose_wait=a.pose_wait-1 end
end

return {start=pose,advance=advance_pose,program=address}
