local geo<const> = require('game/geometry')
local s16<const> = require('game/words').signed16

-- 80d0..81aa. Rank from the previous ball publication, after the actor
-- task writes. Equal distances keep slot order. Keepers do not enter.
local rank<const> = function(match,orders,bx,by,publish)
	for side=0,1 do
		local order<const> = orders[side]
		local ds<const> = match.rank_dist
		local count=0
		for i=side*11+1,side*11+10 do
			local footballer<const> = match.players[i]
			if footballer.sent_off then goto next_slot end
			local h<const>,d<const> = geo.polar(bx-footballer.x,by-footballer.y)
			if publish then footballer.bearing,footballer.distance=h,d end
			local j=count
			while j>0 and ds[j]>d do
				if j<4 then order[j+1],ds[j+1]=order[j],ds[j] end
				j=j-1
			end
			if j<4 and d<65535 then order[j+1],ds[j+1]=footballer,d;if count<4 then count=count+1 end end
			::next_slot::
		end
	end
end

-- be94 / 76e0 test the sign of the FIELD record, not "currently in a
-- pose": a sliding opponent is still positive, a paired or airborne one is not.
local committed<const> = function(footballer)
	local state<const> = footballer.duel.current_id
	return state ~= 'ready' and state ~= 'challenge'
end

local available<const> = function(v)
	return not v.sent_off and not committed(v) and not v.assignment and v.footwork.current_id~='aerial'
end

-- 76ca scans the ten positive opponents in slot order. No keeper or ball
-- ownership test here: this hit box is shared by the kicking and paired moves.
local opponent_at<const> = function(match,footballer,x,y)
	local base<const> = (1-footballer.side)*11
	for i=base+1,base+10 do
		local v<const> = match.players[i]
		if ((x-v.x+192)&65535)<384 and ((y-v.y+192)&65535)<384 and available(v) then return v end
	end
end

-- be58 uses one opponent per call, NOT the closest actor this frame.
-- Its published result and the minimum of the sweep in progress overlap.
local scan<const> = function(match,footballer,x,y)
	local first<const> = (1-footballer.side)*11+1
	footballer.scan_left=footballer.scan_left-1
	if footballer.scan_left==0 then
		footballer.scan_left=10;footballer.mark_dist,footballer.mark=footballer.work_dist,footballer.work_mark
		footballer.work_dist=footballer.work_dist|0xff000000;footballer.work_mark=match.players[first]
	end
	local other<const> = match.players[first+10-footballer.scan_left]
	if available(other) then
		local dx<const>,dy<const> = s16(other.x-x),s16(other.y-y)
		local d<const> = dx*dx+dy*dy
		if (d~0x80000000)<(footballer.work_dist~0x80000000) then footballer.work_dist,footballer.work_mark=d,other end
		if (d~0x80000000)<(footballer.mark_dist~0x80000000) then footballer.mark_dist,footballer.mark=d,other end
	end
end
-- d4ca: the marker's joystick-to-angle table also accepts a straight
-- axis in some opposing-direction nibbles (unlike bcf4's movement table).
rodata selection_heading: u16[] = {65535,192,64,65535,128,160,96,128,0,224,32,0,65535,192,64,65535}

-- d754..d7ae / d4ea..d5da. At most one ranked record per tick;
-- the captain keeps his special kit regardless of who receives 1P.
local controls<const> = require('game/controls')
local select<const> = function(match,p,nibble)
	local old<const>,side<const> = p.actor,p.side
	if old.has_ball then return end
	local team<const> = match.teams[side]
	local pair<const> = team.count==2
	local footballer
	if match.owner and match.owner.has_ball and match.owner.side==side and not match.owner.control and
		(not pair or (p.port+team.turn)&1==0) then
		footballer=match.owner;team.turn=team.turn+1
	else
		footballer=match.ranks[side][p.rank]
		if committed(footballer) or footballer.sent_off or (footballer.control and footballer~=old) then p.rank=(p.rank&3)+1;return end
		if old==footballer then p.rank=1;return end
		local forward<const> = side==0 and footballer.x or -footballer.x
		if pair then
			-- d5dc..d67c: the second joystick changes the switching
			-- thresholds, including the candidate's projected field window.
			if (footballer.screen_y&65535)>=200 or ((footballer.screen_x+192)&65535)>=384 or old.distance<0x380 or
				old.distance<0x900 and (old.distance-footballer.distance<0x200 or forward<=-0x1200 and (match.ball.flags&1)==side) then
				p.rank=1;return
			end
		elseif not old.is_goalkeeper and old.duel.current_id == 'victim' then
			if footballer.distance>=0x400 then p.rank=1;return end
		elseif not old.is_goalkeeper then
			if old.distance<0x330 or (forward<= -0x1200 and (match.ball.flags&1)==side) then p.rank=1;return end
			if old.distance>=0x680 then
				if old.distance-footballer.distance<0x100 then p.rank=1;return end
			else
				local h<const> = selection_heading[nibble]
				if h==65535 then p.rank=1;return end
				if ((h-footballer.bearing+40)&255)>80 then p.rank=(p.rank&3)+1;return end
			end
		end
	end
	controls.assign(p,footballer)
	old.switch_wait=(match.owner and match.owner.side~=side) and 0x22 or 0
	footballer.boost, footballer.pursuing = 0, false
	footballer.state_machines:dispatch('leave_position')
end
return {rank=rank,scan=scan,select=select,committed=committed,available=available,opponent_at=opponent_at}
