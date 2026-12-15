local start<const> = require('tests/cabinet_start').start
local entry<const> = require('tests/special_entry')
local match<const> = require('game/match')
local possession<const> = require('services/possession')

local show<const> = function(t,variant)
	start(t,true)
	t:wait_until('live field',function() return tournament.current:has_tag('live_play') end,460)
	local m<const> = entry.open_goal(12,variant==2 and 0xb70 or 0xb6a+variant,variant==2,t)
	tournament.current.scene:dispose();tournament.current=m
	match.advance(m,40)
	local g<const> = m.special
	assert(g and g.variant==variant)
	t:wait_until('settled announcement',function() return g.caption>=55 end,390)
	assert(g.still and g.boot and g.light==0)
	t:capture('caption and frozen kick')
	t:wait_until('launch',function() return m.ball.flags&0x100~=0 end,110)
	t:wait_ticks(24)
	t:capture('powered ball')
	t:wait_until('net impact',function() return m.net.graphic~=0 end,200)
	t:wait_ticks(8)
	t:capture('stretched net')
end

return {kind='integration',tests={
	bicycle=function(t) show(t,0) end,
	overhead=function(t) show(t,1) end,
	hyper=function(t) show(t,2) end,
	carry=function(t)
		start(t,true)
		t:wait_until('live field',function() return tournament.current:has_tag('live_play') end,460)
		local m<const>,keeper<const>,ball<const> = entry.keeper_contact(2,t)
		tournament.current.scene:dispose();tournament.current=m
		m.scroll_x=-384;m.scroll_y=128
		ball.x=(keeper.x+39)<<16
		assert(possession.resolve_power_contact(m))
		t:wait_until('keeper carried into the net',function() return m.net.graphic~=0 end,80)
		t:capture('keeper against the net')
		t:wait_until('keeper rebounds above the field',function()
			return keeper.vx>0 and keeper.x> -0x1900 and keeper.draw_z>0
		end,100)
		assert(m.impact==keeper and not ball.parked)
		t:capture('keeper and ground shadow')
		t:wait_until('second landing',function() return not m.impact end,100)
		t:capture('keeper on the ground')
	end,
}}
