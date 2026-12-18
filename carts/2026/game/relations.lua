local pitch<const> = require('rules/pitch')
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
		for i=count+1,4 do order[i]=nil end
	end
end

-- 2E490 / 2FCF8: the second runner cuts across the flight on attack
-- or covers the goal on defence. 2EF68 only considers ranks 2..4.
local backup<const> = function(order,player,ball)
	if order[2]~=player and order[3]~=player and order[4]~=player then return false end
	local heading = ball.heading
	if player.defending then
		local goal_x<const> = player.side==0 and pitch.goal_line or -pitch.goal_line
		heading=geo.polar(goal_x-(ball.x >>> 16),pitch.restart_split-(ball.y >>> 16))
	end
	for i=2,#order do
		local angle<const> = (order[i].bearing-heading)&255
		if angle>=80 and angle<=176 then return order[i]==player end
	end
	return false
end

-- be94 / 76e0 test the sign of the FIELD record, not "currently in a
-- pose": slides and aerial shots remain positive. Bit 13 prevents a
-- second ball touch (8216), not marking or close contact.
local committed<const> = function(footballer)
	local state<const> = footballer.duel.current_id
	return state ~= 'ready' and state ~= 'challenge'
end

local available<const> = function(v)
	-- 1751E and 1780A keep a regrouping runner negative until 9DC0.
	return not v.sent_off and not v.assignment and v.place~=1 and v.place~=2 and not committed(v)
end

-- 75b8/75fa uses only the HIGH word of the squared distance, strict
-- improvement in slot order and DBRA #8; the tenth outfielder is not scanned.
local nearest<const> = function(match,side,x,y)
	-- 75fe initializes A0 to the first slot even if no distance wins.
	local best,dist=match.players[side*11+1],65535
	for i=side*11+1,side*11+9 do
		local footballer<const> = match.players[i]
		if available(footballer) then
			local dx<const>,dy<const> = footballer.x-x,footballer.y-y
			local d<const> = (dx*dx+dy*dy)>>16
			if d<dist then best,dist=footballer,d end
		end
	end
	return best,dist~=65535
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
-- BECE completes all ten scan steps before a pass or close duel.
local sweep<const> = function(match, player, x, y)
	for i=1,10 do scan(match,player,x,y) end
end

-- 2eea0 can leave the live ball as the mark until the next scan
-- publishes an opponent. Contacts use field coordinates for either.
local mark_pose<const> = function(player)
	local mark<const> = player.mark
	if mark==player.scene.members.match.ball then return mark.x >>> 16,mark.y >>> 16,mark.heading end
	return mark.x,mark.y,mark.facing
end
return {nearest=nearest,mark_pose=mark_pose,rank=rank,backup=backup,scan=scan,sweep=sweep,committed=committed,available=available,opponent_at=opponent_at}
