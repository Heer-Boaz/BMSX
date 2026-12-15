local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local hit<const> = require('actors/footballer/hit_reactions').hit
local contact<const> = require('rules/contact')

local foul<const> = function(count,red,slot,t)
	local m<const> = field(cup.new(0x13,0,0),6,1,3,0,t)
	for i=1,250 do match.advance(m,0) end
	local a<const>,v<const>,r<const> = m.players[3],m.players[slot],m.referee
	m.injury_fouls=count
	m.cup.pads[0].fouls=red and 2 or 0
	a.x,a.y,a.screen_x,a.screen_y=0,0x1100,0,96
	a.facing=red and 128 or 0
	v.x,v.y=a.x,a.y
	r.x,r.y,r.busy,r.facing=0,0x1000<<16,false,64
	hit(v,a,contact.knock_back)
	for i=1,19 do v:update(m,i) end
	assert(m.set_piece and m.set_piece.offender==a)
	return m
end
return {foul=foul}
