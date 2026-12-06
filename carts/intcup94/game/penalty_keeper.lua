local random<const> = require('game/random')
-- 18560 is also the CPU taker's six-entry direction table.
rodata commands: u8[] = {15,11,7,14,10,6}
-- 18d1a/28/36: lateral and vertical velocities, reaction delay and gravity.
rodata lateral: word[] = {0x2bc51c,0,0x276499}
rodata lift: word[] = {0x23c71c,0x396666,0x3e6666}

local advance<const> = function(p,m,keys,tick)
	local elapsed<const> = p.flight_age
	local kind<const> = p.target==4 and 1 or (p.target>4 and 2 or 0)
	local delay<const> = kind==0 and 6 or (kind==1 and 2 or 4)
	if p.dive<0 then
		if elapsed<delay then return end
		local d
		if not p.goalie then
			local r<const> = random.advance(m)
			local n=tick%6
			-- 188ce: LSR.B #8 clears the byte; the stock French catch
			-- skill passes this comparison. Otherwise use the cabinet tick.
			if r&255<40 then n=p.target-(p.target>=4 and 1 or 0) end
			d=commands[n]>>2
		else
			d=(~(keys>>(p.goalie.shift+2)))&3
			if (d==3 or d==0) and p.target&3~=0 then return end
		end
		p.dive=d;p.dive_age=0;p.keeper_dx=lateral[kind];p.keeper_vz=lift[kind]
		if d==3 then p.unreachable=p.target&3~=0
		else
			if m.ball.vx==0 then p.unreachable=true;p.keeper_dx=0x1c0000 end
			if d&2==0 then p.keeper_dx=-p.keeper_dx;p.unreachable=true end
			if m.ball.vx~=0 and p.power~=112 and elapsed<=delay+1 then
				p.unreachable=(p.keeper_dx<0)~=(m.ball.vx<0)
			end
		end
	else p.dive_age=p.dive_age+1 end
	local a<const> = p.dive_age
	if p.dive==3 then
		if p.target~=4 then
			p.keeper_pose=p.saved and (a-p.save_at<8 and 0x156a or 0x156b) or 0x1563
			return
		end
		p.keeper_pose=0x1566+math.min(1,a>>2)
	elseif kind==2 then
		p.keeper_pose=0x156d+(p.keeper_dx>=0 and 8 or 0)+math.min(1,a>>2)
	else
		p.keeper_pose=0x157d+(p.keeper_dx>=0 and 9 or 0)+math.min(1,a>>3)
	end
	local start<const> = (p.dive==3 or kind==2) and 8 or 16
	if a<start then return end
	if not p.landed then
		p.keeper_x=p.keeper_x+p.keeper_dx
		p.keeper_z=p.keeper_z+p.keeper_vz
		p.keeper_vz=p.keeper_vz-(kind==0 and 0x20000 or 0x40000)
		if p.keeper_z<=0 then p.keeper_z=0;p.landed=a end
	end
	if p.dive==3 then p.keeper_pose=p.landed and 0x1569 or 0x1568
	else
		local base<const> = (kind==2 and 0x156d or 0x157d)+(p.keeper_dx>=0 and (kind==2 and 8 or 9) or 0)
		p.keeper_pose=base+(p.landed and (a-p.landed<16 and 4 or 5) or (p.keeper_vz>0 and 2 or 3))
	end
end

return {advance=advance,commands=&commands[0]}
