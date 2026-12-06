local geo<const> = require('game/geometry')
local s16<const> = require('game/words').signed16

-- 80d0..81aa. Rank from the previous ball publication, after the actor
-- task writes. Equal distances keep slot order. Keepers do not enter.
local rank<const> = function(m,orders,bx,by,publish)
	for side=0,1 do
		local order<const> = orders[side]
		local ds<const> = m.rank_dist
		local count=0
		for i=side*11+1,side*11+10 do
			local a<const> = m.players[i]
			if a.sent_off then goto next_slot end
			local h<const>,d<const> = geo.polar(bx-a.x,by-a.y)
			if publish then a.bearing,a.distance=h,d end
			local j=count
			while j>0 and ds[j]>d do
				if j<4 then order[j+1],ds[j+1]=order[j],ds[j] end
				j=j-1
			end
			if j<4 and d<65535 then order[j+1],ds[j+1]=a,d;if count<4 then count=count+1 end end
			::next_slot::
		end
	end
end

-- be94 / 76e0 test the sign of the FIELD record, not "currently in a
-- pose": a sliding opponent is still positive, a paired or airborne one is not.
local available<const> = function(v)
	return not v.sent_off and not v.duel and not v.reaction and not v.set_task and v.aerial==0
end

-- 76ca scans the ten positive opponents in slot order. No keeper or ball
-- ownership test here: this hit box is shared by the kicking and paired moves.
local opponent_at<const> = function(m,a,x,y)
	local base<const> = (1-a.side)*11
	for i=base+1,base+10 do
		local v<const> = m.players[i]
		if ((x-v.x+192)&65535)<384 and ((y-v.y+192)&65535)<384 and available(v) then return v end
	end
end

-- be58 uses one opponent per call, NOT the closest actor this frame.
-- Its published result and the minimum of the sweep in progress overlap.
local scan<const> = function(m,a,x,y)
	local first<const> = (1-a.side)*11+1
	a.scan_left=a.scan_left-1
	if a.scan_left==0 then
		a.scan_left=10;a.mark_dist,a.mark=a.work_dist,a.work_mark
		a.work_dist=a.work_dist|0xff000000;a.work_mark=m.players[first]
	end
	local other<const> = m.players[first+10-a.scan_left]
	if available(other) then
		local dx<const>,dy<const> = s16(other.x-x),s16(other.y-y)
		local d<const> = dx*dx+dy*dy
		if (d~0x80000000)<(a.work_dist~0x80000000) then a.work_dist,a.work_mark=d,other end
		if (d~0x80000000)<(a.mark_dist~0x80000000) then a.mark_dist,a.mark=d,other end
	end
end
-- d4ca: the marker's joystick-to-angle table also accepts a straight
-- axis in some opposing-direction nibbles (unlike bcf4's movement table).
rodata selection_heading: u16[] = {65535,192,64,65535,128,160,96,128,0,224,32,0,65535,192,64,65535}

-- d754..d7ae / d4ea..d5da. At most one ranked record per tick;
-- the captain keeps his special kit regardless of who receives 1P.
local controls<const> = require('game/controls')
local select<const> = function(m,p,nibble)
	local old<const>,side<const> = p.actor,p.side
	if old.has_ball then return end
	local team<const> = m.teams[side]
	local pair<const> = team.count==2
	local a
	if m.owner and m.owner.has_ball and m.owner.side==side and not m.owner.control and
		(not pair or (p.port+team.turn)&1==0) then
		a=m.owner;team.turn=team.turn+1
	else
		a=m.ranks[side][p.rank]
		if a.reaction or a.duel or a.sent_off or (a.control and a~=old) then p.rank=(p.rank&3)+1;return end
		if old==a then p.rank=1;return end
		local forward<const> = side==0 and a.x or -a.x
		if pair then
			-- d5dc..d67c: the second joystick changes the switching
			-- thresholds, including the candidate's projected field window.
			if (a.screen_y&65535)>=200 or ((a.screen_x+192)&65535)>=384 or old.distance<0x380 or
				old.distance<0x900 and (old.distance-a.distance<0x200 or forward<=-0x1200 and (m.ball.flags&1)==side) then
				p.rank=1;return
			end
		elseif old.reaction then
			if a.distance>=0x400 then p.rank=1;return end
		elseif old.slot~=10 then
			if old.distance<0x330 or (forward<= -0x1200 and (m.ball.flags&1)==side) then p.rank=1;return end
			if old.distance>=0x680 then
				if old.distance-a.distance<0x100 then p.rank=1;return end
			else
				local h<const> = selection_heading[nibble]
				if h==65535 then p.rank=1;return end
				if ((h-a.bearing+40)&255)>80 then p.rank=(p.rank&3)+1;return end
			end
		end
	end
	controls.assign(p,a)
	old.switch_wait=(m.owner and m.owner.side~=side) and 0x22 or 0
	a.boost=0;a.task=0;a.remaining=0;a.pursuing=false
end
return {rank=rank,scan=scan,select=select,available=available,opponent_at=opponent_at}
