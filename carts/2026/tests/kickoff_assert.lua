require('tests/football_world')
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local camera<const> = require('video/camera')
return {
	kind='unit',
	tests={
		original_first_contact=function()
			local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
			assert(m.players[1].x==0x640 and m.players[1].y==0xe68,'formation '..m.players[1].x..' '..m.players[1].y)
			for i=1,54 do match.advance(m,0) end
			local a<const>,b<const> = m.players[1],m.ball
			assert(a.x==0x58 and a.has_ball,'tick '..m.tick..' x '..a.x..' flags '..b.flags)
			assert(b.x==0xffe7a79c and b.y==0xe515e20 and b.speed==26,'ball '..b.x..' '..b.y..' speed '..b.speed)
			match.advance(m,0)
			assert(a.x==0x40 and a.facing==0x88,'landed '..a.x..' '..a.facing)
			assert(b.x==0xffcd27c8 and b.y==0xe514bc0,'foot '..b.x..' '..b.y)
		end,
		neutral_and_right=function()
			local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
			for i=1,279 do match.advance(m,0) end
			local a<const>,b<const> = m.players[1],m.ball
			assert(a.has_ball and a.x==64 and a.facing==136 and b.x==0xffcd27c8 and b.z==0,'idle '..a.x..' '..a.facing..' '..b.x..' '..b.y..' '..b.z)
			match.advance(m,8)
			assert(a.x==39 and a.facing==128 and b.x==0xffb4280c and b.y==0xe684bc0 and b.speed==26,'right '..a.x..' '..b.x..' '..b.y..' '..b.speed)
		end,
		field_centre_projection=function()
			local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
			local sc<const>,sx<const>,sy<const> = camera.project(m,0,3712,128)
			assert(sc==141788 and sx==0 and sy==113,'projection '..sc..' '..sx..' '..sy)
		end,
	}
}
