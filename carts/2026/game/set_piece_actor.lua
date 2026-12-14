local ball_flags<const> = require('rules/ball_flags')
local match_phase<const> = require('rules/match_phase')
local stands<const> = require('game/stands')
local s16<const> = require('game/words').signed16

-- 177b0: nearest TWO available field players by squared distance. Prefer
-- the second within 0x500, keeping slot order on ties; not the ball ranks.
local pick<const> = function(match,side,x,y,except)
	local start<const> = side*11+1
	local first,second=match.players[start],match.players[start]
	local d1,d2=0x7fffffff,0x7fffffff
	for i=start,start+9 do
		local footballer<const> = match.players[i]
		if footballer~=except and not footballer.sent_off and not footballer.duel and footballer.action==0 and not footballer.reaction and footballer.footwork.current_id~='aerial' and not footballer.assignment and footballer.place~=2 then
			local dx<const>,dy<const> = s16(x-footballer.x),s16(y-footballer.y)
			local d<const> = (dx*dx+dy*dy)~0x80000000
			if d<d1 then second,d2=first,d1;first,d1=footballer,d
			elseif d<d2 then second,d2=footballer,d end
		end
	end
	return d2<=(0x190000~0x80000000) and second or first
end

local whistle<const> = function(match)
	local c<const> = match.tracking
	match.ball.flags=match.ball.flags&(0xffff~ball_flags.stopped);c.lock=nil;c.offset_x,c.offset_y=0,0;c.locked=false
	stands.resume();match.stand_zone=-1;match.phase=match_phase.open_play;match.score.caption=0;match.set_piece=nil
end
return {pick=pick,whistle=whistle}
