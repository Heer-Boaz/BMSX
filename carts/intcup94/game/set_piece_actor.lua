local match_phase<const> = require('rules/match_phase')
local stands<const> = require('game/stands')
local s16<const> = require('game/words').signed16
local run_to<const> = require('game/formation').run_to
local player<const> = require('game/player')
local wait<const> = coroutine.yield

-- 177b0: nearest TWO available field players by squared distance. Prefer
-- the second within 0x500, keeping slot order on ties; not the ball ranks.
local pick<const> = function(match,side,x,y,except)
	local start<const> = side*11+1
	local first,second=match.players[start],match.players[start]
	local d1,d2=0x7fffffff,0x7fffffff
	for i=start,start+9 do
		local footballer<const> = match.players[i]
		if footballer~=except and not footballer.sent_off and not footballer.duel and footballer.action==0 and not footballer.reaction and not footballer.sliding and footballer.aerial==0 and not footballer.set_task and footballer.place~=2 then
			local dx<const>,dy<const> = s16(x-footballer.x),s16(y-footballer.y)
			local d<const> = (dx*dx+dy*dy)~0x80000000
			if d<d1 then second,d2=first,d1;first,d1=footballer,d
			elseif d<d2 then second,d2=footballer,d end
		end
	end
	return d2<=(0x190000~0x80000000) and second or first
end

-- 8578 differs from a contact: do not normalize the low ball flags.
local claim<const> = function(match,footballer)
	local ball<const>,old<const> = match.ball,match.owner
	local changed<const> = ball.flags&0x8000~=0 and old~=footballer
	if changed then old.has_ball=false end
	match.history=((match.history<<1)|(changed and 1 or 0))&65535
	ball.flags=(ball.flags&0x37fe)|0x8000|(footballer.side<<14)|footballer.side
	match.owner=footballer;footballer.has_ball=true
end

-- 13738 shares 13640 with formation, then turns in steps of eight and
-- snaps the facing. The later throw target still uses the unsnapped D2/D3.
local approach<const> = function(match,footballer,x,y,h,speed)
	while run_to(footballer,x,y,speed) do
		if footballer.slot~=10 then player.animate(match,footballer);player.publish(footballer) end
		wait()
	end
	while true do
		local d<const> = ((h-footballer.facing+128)&255)-128
		if math.abs(d)<=8 then break end
		footballer.facing=(footballer.facing+(d>0 and 8 or -8))&255
		if footballer.slot==10 then footballer.x,footballer.y=footballer.fx//65536,footballer.fy//65536;footballer.motion=4
		else player.stand(footballer,((footballer.facing+16)&255)>>5) end
		wait()
	end
	footballer.facing=h
end

local whistle<const> = function(match)
	local c<const> = match.tracking
	match.ball.flags=match.ball.flags&0xf7ff;c.lock=nil;c.offset_x,c.offset_y=0,0;c.locked=false
	stands.resume();match.stand_zone=-1;match.phase=match_phase.open_play;match.score.caption=0;match.set_piece=nil
end
return {pick=pick,claim=claim,approach=approach,whistle=whistle,throw_in=2}
