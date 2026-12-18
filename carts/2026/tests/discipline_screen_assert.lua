local camera<const> = require('video/camera')
local assign<const> = require('game/controls').assign
local start<const> = require('tests/cabinet_start').start
local aem<const> = require('cartlib/aem')
local assets<const> = require('cart_assets')

-- World 2098c: the first and third offenders have roles 2 and 5.
local show<const> = function(t,red)
	start(t,true)
	t:wait_until('live field',function()
		return tournament.current:has_tag('live_play') and tournament.current.tick>=250
	end,580)
	local m<const> = tournament.current
	local a<const>,v<const>,r<const> = m.players[red and 6 or 3],m.players[21],m.referee
	assign(m.cup.pads[0],a)
	m.cup.pads[0].fouls=red and 2 or 0
	a.x,a.y=0,0x1100
	camera.publish_actor(m,a)
	v.x,v.y=a.x,a.y
	r.x,r.y,r.busy,r.facing=0,0x1000<<16,false,64
	r:judge_contact(a,v)
	local s<const> = m.score
	assert(m.set_piece.offender==a)
	t:wait_until('foul',function() return s.caption==10 and s.slide==0 end,180)
	t:capture('foul')
	assert(m.set_piece.red==red)
	t:wait_until('card',function() return s.caption==(red and 12 or 11) and s.slide==0 end,200)
	assert(aem.current('sfx',red and assets.audio_cue_06 or assets.audio_cue_05))
	assert(s.info.name and s.info.shirt==11-a.role and s.info.fouls==1)
	t:capture(red and 'red' or 'yellow')
	if red then
		t:wait_until('referee answers the protest',function() return s.caption==0 and r.appearance=='protest' end,400)
		t:capture('protest')
		local pose<const> = r.pose
		t:wait_until('next referee gesture',function() return r.appearance=='protest' and r.pose~=pose end,24)
		t:capture('response')
		t:wait_until('departure',function() return s.caption==13 and s.slide==0 end,500)
		assert(s.info.name and aem.current('sfx',assets.audio_cue_4d))
		t:capture('exit')
	end
	t:wait_until('free kick',function() return s.caption==14 and s.slide==0 end,1300)
	assert(not s.info.name)
	t:capture('free')
end

return {kind='integration',tests={
	yellow=function(t) show(t,false) end,
	red=function(t) show(t,true) end,
}}
