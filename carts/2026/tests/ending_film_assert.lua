require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local staff<const> = require('game/staff_roll')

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

local run<const> = function(kind,seed,action,first,dark,last,expected,cast)
	local m<const> = field(cup.new(0x13,0,0),0xb,7,21,2)
	m.result = {age=0}
	local f<const> = m.result
	local signature, performers = 0, 0
	m.rng=seed;staff.begin(m,f)
	assert(f.ending==kind)
	for t=1,last do
		f.age=t
		local done<const> = staff.advance(m,f,t==action and 16 or 0)
		assert(done==(t==last))
		if not f.dark then
			if action == 0 then
				for i=1,23 do
					local player<const> = i==23 and f.marshal or m.players[i]
					performers = performers * 31 + player.film_model
					if player.film_model ~= 0 then
						performers = ((performers * 31 + player.x) * 31 + player.y) * 31 + player.graphic
						if i <= 22 then
							performers = (performers * 31 + player.film_prop) * 31 + player.film_shirt
						end
					end
				end
			end
			local lens<const> = m.tracking
			signature = ((signature * 31 + lens.angle) * 31 + lens.height) * 31 + lens.focal
			signature = ((signature * 31 + lens.offset_y) * 31 + m.scroll_x) * 31 + m.scroll_y
			signature = (signature * 31 + m.ball.x) * 31 + m.ball.y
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
		if t<first then assert(f.mixer==0x7707) end
		if t==first then assert(f.mixer==(first==action and 0x8808 or 0x7807)) end
		assert(f.dark==(dark>0 and t>=dark))
	end
	if action == 0 then assert(performers == cast, 'performers '..performers) end
	assert(signature == expected, 'camera '..signature)
end

return {kind='unit',phase_cycles={interrupt=406425600,lap=406425600,medals=406425600,exchange=406425600},tests={
	interrupt = function()
		local match<const> = field(cup.new(0x13,0,0),0xb,7,21,2)
		match.result = {age=0}
		local film<const> = match.result
		match.rng = 2
		staff.begin(match,film)
		local first<const> = match.players[1]
		local presenting<const> = match.timelines:get('presenter')
		local receiving<const> = first.timelines:get('celebration')
		for tick=1,2400 do
			film.age = tick
			staff.advance(match,film,0)
			if first.film_ready then break end
		end
		assert(first.film_ready and presenting.playing and receiving.playing)
		for delay=0,65 do
			film.age = film.age + 1
			local done<const> = staff.advance(match,film,delay==0 and 16 or 0)
			assert(done == (delay==65))
		end
		assert(not presenting.playing and not receiving.playing)
		for i=1,22 do assert(not match.players[i].film_director.active_frame_work) end
	end,
	lap=function() run(1,1,0,2495,2559,5805,-853840129,-106371639);run(1,1,2512,2495,0,2584,1834692025) end,
	medals=function() run(2,2,0,3625,3689,5805,-1463333884,-183280215);run(2,2,3602,3602,0,3667,-384625095) end,
	exchange=function() run(3,0x2a2f,0,2622,2686,5809,-1537033649,1474486966);run(3,0x2a2f,5172,2622,2686,5244,-1537033649) end,
}}
