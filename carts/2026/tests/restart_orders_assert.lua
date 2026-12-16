require('tests/football_world')
local field<const> = require('tests/field_entry').players
local camera<const> = require('video/camera')
local cup<const> = require('game/cup')
local actions<const> = require('rules/special_menu')

-- World 2.2O: the same paid USA-France inputs as capture_match.lua.
-- Enable the action board only after the interruption.
local far_line<const> = {{2606,1}}
local home_line<const> = {{2606,10},{2630,8},{2694,9},{2702,8},{3696,0}}
local foul<const> = {{2606,10},{2646,8},{2710,9},{2734,8},{3318,25}}
local corner<const> = {{2606,5},{2686,4},{3366,0}}
local wide<const> = {{2606,10},{2646,8},{2710,9},{2734,8},{3568,10},{3578,26},{3582,0}}
local save<const> = {{2606,10},{2646,8},{2710,9},{2734,8},{3561,24},{3564,0}}

local play<const> = function(route,open,close,release,speed,resume,blocked)
	local m<const> = field(cup.new(0x13,0,0),6,1,3,0)
	m.rng=0x908e
	local station<const>,pad<const> = m.stations[0],m.cup.pads[0]
	local index,stick=1,0
	for tick=0x94e,math.max(release,resume+1) do
		if route[index] and tick==route[index][1] then
			stick=route[index][2]
			index=index+1
		end
		if tick==(blocked or open) then
			m.cup.special_menu,pad.points=true,5
		end
		local press<const> = tick==open or tick==close or tick==blocked
		m:advance(press and (stick|(1<<16)) or stick)
		if tick==blocked then assert(not station:has_tag('choosing_order'),'board opened during announcement') end
		if tick>=open then
			if (not close or tick<close) and tick<=resume then
				assert(station:has_tag('choosing_order'),'board missing at '..tick)
			else
				assert(not station:has_tag('choosing_order'),'board still open at '..tick)
			end
			if route==save and speed==40 and tick>=3844 and tick<release then
				-- The keeper drops the ball before the punt. It bounces once.
				assert(m.ball.speed==(tick<3861 and 30 or 23),'punt approach at '..tick)
			elseif tick<release then
				assert(m.ball.speed~=speed,'early delivery at '..tick)
			elseif tick==release then
				assert(m.ball.speed==speed,'no delivery at '..tick)
			end
			if tick==resume-1 and (route==corner or route==home_line or route==far_line) then
			-- 17ACE: the high view covers more ground at the same screen width.
			local scale<const> = camera.project(m,m.scroll_x<<4,(m.scroll_y+16)<<4,0)
			assert(scale==(344<<16)//152,'high view before delivery: '..scale)
		end
		if tick==resume then assert(m:has_tag('live_play'),'play did not resume at '..tick) end
		end
	end
	if not close then assert(not pad.order and pad.points==5) end
	if route==far_line then assert(pad.order==actions.super,'held up on C release selects the affordable shot') end
	m.scene:dispose()
end

return {kind='unit',phase_cycles={
	throw_in=180000000,home_throw=310000000,align=240000000,corner=260000000,goal_kick=310000000,run_up=310000000,
	collect=310000000,keeper=310000000,windup=310000000,
},tests={
	throw_in=function() play(far_line,2870,2940,2949,32,2940,2820) end,
	home_throw=function() play(home_line,3660,3890,3899,32,3890) end,
	align=function() play(foul,3319,nil,3321,44,3321) end,
	corner=function() play(corner,3490,3540,3540,48,3540,3410) end,
	goal_kick=function() play(wide,3740,3830,3854,48,3854,3700) end,
	run_up=function() play(wide,3804,nil,3820,48,3820) end,
	collect=function() play(save,3615,3670,3807,36,3825) end,
	keeper=function() play(save,3698,3840,3868,40,3900) end,
	windup=function() play(save,3793,nil,3807,36,3825) end,
}}
