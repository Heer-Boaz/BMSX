require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local flags<const> = require('game/field_flags')
local held<const> = require('rules/ball_flags').held

-- Drive the six pitch markers with the same loose ball. A broken pole
-- no longer makes a sound, and its neighbours keep their own durability.
return {kind='unit',tests={
	breakaway=function()
		local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
		local ball<const> = match.ball
		local impacts=0
		local count<const> = function() impacts=impacts+1 end
		for i=1,6 do match.flags[i]:on({event='flag_struck',handler=count}) end
		for side=-1,1 do
			for edge=0,1 do
				match.scroll_x,match.scroll_y=side*424,edge==0 and -8 or 320
				local x<const>,y<const> = side*0x1a80,edge==0 and 128 or 6528
				local before<const> = impacts
				ball.x,ball.y,ball.z=x<<16,y<<16,0
				ball.flags,ball.speed=held,42
				flags.advance(match)
				ball.flags,ball.z=0,144<<16
				flags.advance(match)
				ball.z,ball.x=0,(x+96)<<16
				flags.advance(match)
				assert(impacts==before)
				ball.x=(x-96)<<16
				ball.speed=edge==0 and 42 or 41
				local hits<const> = edge==0 and 1 or 5
				for hit=1,hits do
					flags.advance(match)
					assert(impacts==before+hit)
					assert(ball.speed==(edge==0 and 42 or 41))
					ball.z=200<<16
					for i=1,32 do flags.advance(match) end
					ball.z=0
				end
				for i=1,110 do flags.advance(match) end
				assert(impacts==before+hits)
			end
		end
	end,
}}
