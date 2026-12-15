require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local projection<const> = require('content/credits').projection
local finish<const> = require('game/full_time')

local start<const> = function(seed)
	local match<const> = field(cup.new(0x13,0,0),0xb,7,21,2)
	finish.begin(match)
	match.rng = seed
	match.state_machines:transition_to('full_time:/credits_roll')
	return match
end

-- 22 World actor coordinates (word-at-a-time FNV), the winners' facing
-- words, lens, and both raster scrolls. Never supplied to the simulation.
local views<const> = {
	{
		[600]={0x900ec81b,0x73b252bb,128,472,340,324},
		[900]={0x5a57b596,0xeab5bc5c,128,472,375,35},
		[1500]={0xf94810f8,0x92d8c894,128,472,-197,-7},
		[1800]={0xc1d47cfc,0x5383afe1,71,247,-395,160},
		[2400]={0xfa1ca0a7,0x462e0cd7,192,472,0,340},
	},
	{
		[600]={0xb33b6909,0xe081ea56,113,363,172,159},
		[900]={0x4750442a,0x982e8ded,64,216,-1,309},
		[1500]={0x4750442a,0x462e0cd7,64,216,-1,313},
		[1800]={0x4750442a,0x462e0cd7,64,216,-1,313},
		[2400]={0x4750442a,0x462e0cd7,192,600,31,364},
	},
	{
		[600]={0x5189a136,0xc2bccb39,128,600,-96,177},
		[900]={0x5896dcb6,0xc2bccb39,128,600,-96,177},
		[1500]={0x5896dcb6,0xc2bccb39,128,600,64,281},
		[1800]={0x5896dcb6,0xc2bccb39,192,600,-227,248},
		[2400]={0x5896dcb6,0xc2bccb39,32,344,-48,59},
	},
}

local run<const> = function(kind,seed,action,first,dark,last,expected)
	local m<const> = start(seed)
	local f<const> = m.result
	local signature = 0
	local tick, music, fade, silence = 0, 0, 0, 0
	m:on({event='credits_roll',handler=function() assert(music==0);music=tick end})
	m:on({event='credits_fade',handler=function() assert(fade==0);fade=tick end})
	m:on({event='credits_finished',handler=function() assert(silence==0);silence=tick end})
	assert(f.ending==kind)
	for t=1,last do
		tick=t
		finish.advance(m,t==action and 16 or 0)
		assert(f.age==t and f.director.current_id==(t==last and 'game_over' or 'credits_roll'))
		if dark==0 or t<dark then
			local lens<const> = m.tracking
			signature = ((signature * 31 + lens.angle) * 31 + lens.height) * 31 + lens.focal
			signature = ((signature * 31 + lens.offset_y) * 31 + m.scroll_x) * 31 + m.scroll_y
			signature = (signature * 31 + m.ball.x) * 31 + m.ball.y
		end
		-- 27e78: the first heading settles vertically before the names.
		if music>0 and t>=music+368 and t<music+400 then
			assert(f.heading and not f.names and not f.lens_start)
			assert(f.heading_step==t-music-367)
		end
		-- 27eb0: the first departing page scrolls vertically one turn
		-- before the horizontal origin and line step change together.
		if music>0 and t>=music+653 and t<music+685 then
			local elapsed<const> = t-music-653
			assert(f.heading and f.names)
			local zoom<const>,scroll<const> = projection(f.lens_start,m.timelines:get('credits').head)
			assert(scroll==112*8*elapsed)
			assert(zoom==8*math.max(0,elapsed-1))
		end
		local v<const> = views[kind][t]
		if v then
			local xy,head=0x811c9dc5,0x811c9dc5
			for i=1,22 do
				local a<const> = m.players[i]
				xy=((xy~(a.x&65535))*16777619~(a.y&65535))*16777619
				if i<=11 then head=(head~a.facing)*16777619 end
			end
			assert(xy==v[1],'22 positions at '..t)
			assert(head==v[2],'11 headings at '..t)
			local c<const> = m.tracking
			assert(c.angle==v[3] and c.height==120 and c.focal==v[4],'lens at '..t)
			assert(m.scroll_x==v[5] and m.scroll_y==v[6],'raster at '..t)
		end
		if t<first then assert(f.field_light==8) end
		if t==first then assert(f.field_light==7) end
		if t==first+56 then assert(f.field_light==0) end
		if action==5668 and t==5738 then assert(f.credit_light==0) end
		if t==last-66 then assert(f.credit_light==8) end
		if t==last-65 then assert(f.credit_light==7) end
		if t>=last-9 then assert(f.credit_light==0) end
		if t==(dark==0 and last-1 or dark) then
			assert(not m.timelines:get('ending_lens').playing)
			for i=1,22 do assert(not m.players[i].film_director.active_frame_work) end
		end
	end
	assert(music==(kind==3 and 222 or 218) and silence==last)
	assert(fade==(last>=music+4980 and music+4980 or 0))
	if action == 0 then
		if kind == 1 then
			assert(f.waiting == 0 and f.posing == 0, 'all eleven finished the lap and saluted')
		elseif kind == 2 then
			-- The camera ends this ceremony before the eighth award.
			for i=1,11 do
				assert(m.players[m.cup.side*11+i].film_ready == (i <= 7), 'medal for winner '..i)
			end
		else
			for slot=0,10 do assert(f.traded[slot], 'shirt exchange for pair '..slot) end
		end
	end
	assert(signature == expected, 'camera '..signature)
end

return {kind='unit',phase_cycles={interrupt=406425600,lap=406425600,medals=406425600,exchange=406425600,coda=406425600},tests={
	coda = function()
		-- An early cut can finish on the music fade itself. At the other
		-- boundary the timeout replaces even the last exposure of a cut.
		run(1,1,5126,2495,2559,5198,-853840129)
		run(1,1,5668,2495,2559,5805,-853840129)
	end,
	interrupt = function()
		local match<const> = start(2)
		local first<const> = match.players[1]
		local presenting<const> = match.timelines:get('presenter')
		local receiving<const> = first.timelines:get('celebration')
		for tick=1,2400 do
			finish.advance(match,0)
			if first.film_ready then break end
		end
		assert(first.film_ready and presenting.playing and receiving.playing)
		for delay=0,65 do
			finish.advance(match,delay==0 and 16 or 0)
			assert((match.result.director.current_id=='game_over') == (delay==65))
		end
		assert(not presenting.playing and not receiving.playing)
		for i=1,22 do assert(not match.players[i].film_director.active_frame_work) end
	end,
	lap=function() run(1,1,0,2495,2559,5805,-853840129);run(1,1,2512,2495,0,2584,1834692025) end,
	medals=function() run(2,2,0,3625,3689,5805,-1463333884);run(2,2,3602,3602,0,3667,-384625095) end,
	exchange=function() run(3,0x2a2f,0,2622,2686,5809,-1537033649);run(3,0x2a2f,5172,2622,2686,5244,-1537033649) end,
}}
