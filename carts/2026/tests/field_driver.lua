
-- A one-credit player. This fixture writes ONLY switch levels. No shortened
-- clock, ball placement, score/RNG fixture, field constructor or direct calls
-- to kicks, AI or selection. Left/right and up/down follow the flipped field.
local play<const> = function(m,attack)
	if m.result then
		local f<const> = m.result
		if f.stop_buttons and f.timer==640 then return 16 end
		return 0
	end
	if m:has_tag('await_kickoff') then return 0 end
	local a<const>,b<const> = m.cup.pads[0].actor,m.ball
	-- The cup and restart scenarios aim past the keeper; the keeper
	-- distribution scenario deliberately finishes down the middle.
	if attack and a.has_ball and m:has_tag('live_play') then
		if a.x< -attack.shoot_from then return 24 end
		if a.x< -attack.cut_in then
			if a.y>attack.target_y+50 then return 10 elseif a.y<attack.target_y-50 then return 9 end
		end
		return 8
	end
	if m:has_tag('boundary_restart') or m:has_tag('keeper_service') then return m.tick%32<16 and 8 or 24 end
	if a.has_ball then
		if a.x< -0xd00 and a.y>=0xb00 and a.y<=0x1100 then return 24 end
		-- Run towards the goal mouth; take the horizontal finish.
		if a.y<0xc80 then return 9 elseif a.y>0xf80 then return 10 end
		return 8
	end
	local dx<const>,dy<const> = b.x//65536-a.x,b.y//65536-a.y
	local x<const>,y<const> = math.abs(dx),math.abs(dy)
	local keys=0
	if x>0x30 and x*2>=y then keys=dx<0 and 8 or 4 end
	if y>0x30 and y*2>=x then keys=keys|(dy<0 and 2 or 1) end
	if m.owner and m.owner.side==1 and x+y>250 and x+y<700 and m.tick%16==0 then keys=keys|16 end
	return keys
end

return {play=play,early_shot={cut_in=0,shoot_from=0x600,target_y=3000}}
