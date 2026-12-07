local random<const> = require('game/random')
-- 18560 is also the CPU taker's six-entry direction table.
rodata commands: u8[] = {15,11,7,14,10,6}
-- 18d1a/28/36: lateral and vertical velocities, reaction delay and gravity.
rodata lateral: word[] = {0x2bc51c,0,0x276499}
rodata lift: word[] = {0x23c71c,0x396666,0x3e6666}

local advance<const> = function(shootout,match,keys,tick)
	local elapsed<const> = shootout.flight_age
	local kind<const> = shootout.target==4 and 1 or (shootout.target>4 and 2 or 0)
	local delay<const> = kind==0 and 6 or (kind==1 and 2 or 4)
	if shootout.dive<0 then
		if elapsed<delay then return end
		local d
		if not shootout.goalie then
			local r<const> = random.advance(match)
			local n=tick%6
			-- 188ce: LSR.B #8 clears the byte; the stock French catch
			-- skill passes this comparison. Otherwise use the cabinet tick.
			if r&255<40 then n=shootout.target-(shootout.target>=4 and 1 or 0) end
			d=commands[n]>>2
		else
			d=(~(keys>>(shootout.goalie.shift+2)))&3
			if (d==3 or d==0) and shootout.target&3~=0 then return end
		end
		shootout.dive=d;shootout.dive_age=0;shootout.keeper_dx=lateral[kind];shootout.keeper_vz=lift[kind]
		if d==3 then shootout.unreachable=shootout.target&3~=0
		else
			if match.ball.vx==0 then shootout.unreachable=true;shootout.keeper_dx=0x1c0000 end
			if d&2==0 then shootout.keeper_dx=-shootout.keeper_dx;shootout.unreachable=true end
			if match.ball.vx~=0 and shootout.power~=112 and elapsed<=delay+1 then
				shootout.unreachable=(shootout.keeper_dx<0)~=(match.ball.vx<0)
			end
		end
	else shootout.dive_age=shootout.dive_age+1 end
	local dive_ticks<const> = shootout.dive_age
	if shootout.dive==3 then
		if shootout.target~=4 then
			shootout.keeper_pose=shootout.saved and (dive_ticks-shootout.save_at<8 and 0x156a or 0x156b) or 0x1563
			return
		end
		shootout.keeper_pose=0x1566+math.min(1,dive_ticks>>2)
	elseif kind==2 then
		shootout.keeper_pose=0x156d+(shootout.keeper_dx>=0 and 8 or 0)+math.min(1,dive_ticks>>2)
	else
		shootout.keeper_pose=0x157d+(shootout.keeper_dx>=0 and 9 or 0)+math.min(1,dive_ticks>>3)
	end
	local start<const> = (shootout.dive==3 or kind==2) and 8 or 16
	if dive_ticks<start then return end
	if not shootout.landed then
		shootout.keeper_x=shootout.keeper_x+shootout.keeper_dx
		shootout.keeper_z=shootout.keeper_z+shootout.keeper_vz
		shootout.keeper_vz=shootout.keeper_vz-(kind==0 and 0x20000 or 0x40000)
		if shootout.keeper_z<=0 then shootout.keeper_z=0;shootout.landed=dive_ticks end
	end
	if shootout.dive==3 then shootout.keeper_pose=shootout.landed and 0x1569 or 0x1568
	else
		local base<const> = (kind==2 and 0x156d or 0x157d)+(shootout.keeper_dx>=0 and (kind==2 and 8 or 9) or 0)
		shootout.keeper_pose=base+(shootout.landed and (dive_ticks-shootout.landed<16 and 4 or 5) or (shootout.keeper_vz>0 and 2 or 3))
	end
end

return {advance=advance,commands=&commands[0]}
