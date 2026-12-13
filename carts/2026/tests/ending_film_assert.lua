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

local run<const> = function(kind,seed,action,first,dark,last)
	local m<const> = field(cup.new(0x13,0,0),0xb,7,21,2)
	local f<const> = {age=0}
	m.rng=seed;staff.begin(m,f)
	assert(f.ending==kind)
	for t=1,last do
		f.age=t
		local done<const> = staff.advance(m,f,t==action and 16 or 0)
		assert(done==(t==last))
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
end

return {kind='unit',phase_cycles={lap=406425600,medals=406425600,exchange=406425600},tests={
	lap=function() run(1,1,0,2495,2559,5805);run(1,1,2512,2495,0,2584) end,
	medals=function() run(2,2,0,3625,3689,5805);run(2,2,3602,3602,0,3667) end,
	exchange=function() run(3,0x2a2f,0,2622,2686,5809);run(3,0x2a2f,5172,2622,2686,5244) end,
}}
