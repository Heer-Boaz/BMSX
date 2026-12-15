local rules<const> = require('rules/restarts')
local views<const> = require('content/field_views')
local pitch<const> = require('rules/pitch')
local claim<const> = require('game/controls').claim
local geo<const> = require('game/geometry')

-- 75b8/75fa uses only the HIGH word of the squared distance, strict
-- improvement in slot order and DBRA #8; the tenth outfielder is not scanned.
local nearest<const> = function(match,side,x,y)
	-- 75fe initializes A0 to the first slot even if no distance wins.
	local best,dist=match.players[side*11+1],65535
	for i=side*11+1,side*11+9 do
		local footballer<const> = match.players[i]
		if not (footballer.sent_off or footballer.duel.active_frame_work or footballer.assignment or footballer.action~=0 or footballer.footwork.current_id=='aerial') then
			local dx<const>,dy<const> = footballer.x-x,footballer.y-y
			local d<const> = (dx*dx+dy*dy)>>16
			if d<dist then best,dist=footballer,d end
		end
	end
	return best,dist~=65535
end

-- 17dd6..17e78: defenders alternate to opposite sides of the
-- midpoint. The number of wall records depends on distance, not team size.
local begin<const> = function(match,restart)
	match.stop_x,match.stop_y=restart.x,restart.y -- 17dd6, after treatment
	local gx<const> = restart.side==0 and -pitch.goal_line or pitch.goal_line
	local h<const>,d<const> = geo.polar(gx-restart.x,0xe00-restart.y)
	restart.base = h
	match.tracking.lens_target = views.free_kick
	local footballer<const> = nearest(match,restart.side,restart.x,restart.y)
	restart.taker=footballer;footballer.state_machines:dispatch('take_restart');footballer.place=0
	claim(match,footballer)
	local defenders<const> = rules.wall_size(d)
	if defenders>0 then
		local mx<const>,my<const> = (gx+restart.x)//2,(0xe00+restart.y)//2
		for n=defenders-1,0,-1 do
			local p<const>,found<const> = nearest(match,1-restart.side,mx,my)
			if not found then break end
			local x<const>,y<const> = geo.vector(h+192+((n&1)<<7),n<<7)
			p.aim_x,p.aim_y=mx+x//65536,my+y//65536
			p.state_machines:dispatch('join_wall');p.place=0
		end
	end
	for i=1,22 do
		local p<const> = match.players[i]
		if not p.is_goalkeeper and not p.assignment and not p.sent_off then p.place=1 end
	end
end
return {begin=begin}
