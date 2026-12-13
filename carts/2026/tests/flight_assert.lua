require('tests/football_world')
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')

-- Original cold boot: right first takes effect at MAME frame 2897.
-- Digests fold the publicly stored ball words, its signed long velocity
-- and the two camera words for EVERY tick, not only the two endpoints.
local compare<const> = function(button,count,expected_ball,expected_camera)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	for i=1,279 do match.advance(m,0) end
	assert(m.scroll_x==1 and m.scroll_y==156,'ready camera '..m.scroll_x..','..m.scroll_y)
	local h,c=0x811c9dc5,0x811c9dc5
	for i=1,count do
		local keys=8
		if i>=2 and i<7 then keys=keys|button end
		match.advance(m,keys)
		local b<const> = m.ball
		h=(h~b.flags)*16777619;h=(h~(b.x>>16))*16777619;h=(h~(b.y>>16))*16777619
		h=(h~(b.z>>16))*16777619;h=(h~b.speed)*16777619;h=(h~b.heading)*16777619;h=(h~b.vz)*16777619
		c=(c~(m.scroll_x&65535))*16777619;c=(c~(m.scroll_y&65535))*16777619
	end
	assert(h==expected_ball,'ball '..h..' last '..m.ball.x..','..m.ball.z..' '..m.ball.flags)
	assert(c==expected_camera,'camera '..c..' last '..m.scroll_x..','..m.scroll_y)
end
return {kind='unit',tests={
	dribble=function() compare(0,6,0xc7818f67,0x763d3abd) end,
	shoot=function() compare(16,48,0x85565fc0,0xfc9911a2) end,
	pass=function() compare(32,48,0xf7463945,0x02b63448) end,
}}
