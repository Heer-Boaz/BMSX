-- One directional composite strip per action. The pointer travels through
-- that strip's authored tick counts, never through an unrelated move.
local start<const> = function(footballer,first_sprite,durations,stride)
	local cells<const>: *u16 = durations
	footballer.action=first_sprite
	footballer.pose_stride=stride or 8
	footballer.pose_next=&cells[1]
	footballer.pose_wait=cells[0]-1
end
local advance<const> = function(footballer)
	if footballer.pose_wait~=0 then footballer.pose_wait=footballer.pose_wait-1;return end
	local cells<const>: *u16 = footballer.pose_next
	local ticks<const> = cells[0]
	if ticks==0 then footballer.action=0;footballer.pose_stride=8;return end
	footballer.action=footballer.action+footballer.pose_stride
	footballer.pose_next=&cells[1]
	footballer.pose_wait=ticks-1
end
return {start=start,advance=advance}
