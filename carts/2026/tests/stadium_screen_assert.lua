local start<const> = require('tests/cabinet_start').start
local camera<const> = require('video/camera')
return {kind='integration',tests={
	stadium_views=function(t)
		start(t)
		t:wait_until('field actors',function() return tournament.current.tick>=60 end,100)
		local m<const> = tournament.current
		-- Stable camera inputs from independent World 2.2O captures. The
		-- cart still runs its field tasks and draws the scene from ROM pens.
		m.scroll_x,m.scroll_y=386,129;t:wait_ticks(4);t:capture('left goal')
		m.scroll_x,m.scroll_y=-400,75;t:wait_ticks(4);t:capture('right goal')
		local stopped<const> = m.crowd.frame
		t:wait_ticks(8);assert(m.crowd.frame==stopped)
		m.scroll_x,m.scroll_y=321,206
		assert(camera.field_edge(m.tracking,206,432)==195)
		t:wait_until('crowd pose one',function() return m.crowd.frame==1 end,36)
		t:capture('spectators at the far touchline')
		m.scroll_x,m.scroll_y=34,368
		m.tracking.angle,m.tracking.focal=192,600;camera.latch(m.tracking)
		assert(camera.field_edge(m.tracking,368,432)==80)
		t:wait_until('normal crowd pose two',function() return m.crowd.frame==2 end,36)
		t:capture('ordinary crowd close')
		-- The reference close-ups are two stadium turns apart.
		t:wait_ticks(1)
		m.crowd:set_celebrating(true)
		t:wait_until('first goal crowd pose',function() return m.crowd.frame==4 end,16)
		t:capture('goal celebration crowd close')

		-- World frames 2954..2955 and 3313..3314 feed the next PF2
		-- scanout. Reverse and forward pans with the standard lens.
		m.tracking.angle,m.tracking.focal=128,344;camera.latch(m.tracking)
		m.scroll_x,m.scroll_y=39,196;t:wait_ticks(1)
		m.scroll_x,m.scroll_y=37,195;t:capture('pan reversal')
		m.scroll_x,m.scroll_y=153,213;t:wait_ticks(1)
		m.scroll_x,m.scroll_y=154,212;t:capture('pan towards touchline')
	end,
}}
