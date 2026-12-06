local score<const> = require('game/score')

-- Round one's 1f932 task group. The player artwork (1fcd0) moves in
-- 16.16, the controller's results strip (1fdda) in 10.6. Its PF scroll
-- uses the sample from two publications ago; the 1P sprite does not.
local begin<const> = function(f)
	f.player_x=0x1410000;f.player_speed=0x100000
	f.panel_x=-64;f.panel_speed=0x400;f.panel_last=0;f.scroll=0
end
local advance<const> = function(f,m)
	local age<const> = f.age
	if age>=84 and age<=114 then
		f.player_x=f.player_x-f.player_speed;f.player_speed=f.player_speed-0x6000
	end
	if age>=83 and age<=115 or age>=316 and age<=348 then
		f.scroll=f.panel_last;f.panel_last=f.panel_x
		if age<=113 or age>=316 and age<=346 then
			f.panel_x=f.panel_x+f.panel_speed
			f.panel_speed=f.panel_speed+(age<=113 and -24 or 24)
		end
	end
	if age>=82 and age<326 then
		for port=0,1 do
			local p<const> = m.cup.pads[port]
			if p.side>=0 then
				if age==82 then p.face=3;p.face_step=0;p.face_wait=1
				else score.portrait(p,3) end
			end
		end
	end
end
return {begin=begin,advance=advance}
