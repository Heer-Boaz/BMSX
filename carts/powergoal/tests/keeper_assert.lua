local keeper<const> = require('game/keeper')
local contact<const> = require('game/keeper_contact')
local plan<const> = require('game/keeper_plan')
local geom<const> = require('game/geometry')
local ball<const> = require('game/ball')
local match<const> = require('game/match')
local mix<const> = function(h,v) return (h ~ v)*0x1000193 end

-- keeper_oracle.py: 2.5O 22eea, three starts per observed decision.
-- Initial actor/ball words, not the result trajectory.
local planners<const> = {
	{0,6365,3707,16,80,6048,5040,211,21,93,2327495,255,0x48,0xbf2217db},
	{1,58944,4611,32,50,61147,3192,286,149,63,765700,0,0x48,0xddbb0532},
	{0,6652,4190,26,31,6044,4919,3,13,67,188653,255,0x44,0x2510c4b7},
	{1,59152,3881,16,31,61751,4813,374,134,78,1612579,0,0x40,0x257147f1},
	{0,6626,4625,18,50,6172,3152,769,244,111,1393222,0,0x44,0xcd285243},
	{1,58870,4061,18,31,58956,4261,518,112,101,945045,255,0x44,0x6a9f28a1},
	{0,6941,4426,18,31,3959,3854,842,6,70,2104598,1,0x40,0x309b4811},
	{1,58938,4524,26,31,61308,5074,575,122,73,818485,0,0x43,0x3823be82},
	{1,58903,4566,26,31,60575,4863,442,103,71,-401442,0,0x48,0xb49804fc},
	{0,6390,3564,32,80,4050,4993,668,242,53,-366072,0,0x40,0xd8428e61},
	{1,59186,3997,26,80,59016,3875,703,152,44,1877105,0,0x43,0xaa135e2f},
	{1,58667,4668,18,50,61615,3395,425,131,58,1161708,0,0x43,0x220f9166},
	{1,58739,3246,26,50,59054,3118,842,104,88,-503734,0,0x41,0xd2f04954},
	{1,58538,4225,26,31,59482,4708,478,132,70,2029274,0,0x41,0x1b69e975},
	{1,58836,3590,18,80,59827,3577,650,106,107,-473711,0,0x41,0x1eb6ac64},
	{1,59041,4169,16,80,59655,4308,563,125,75,435814,255,0x42,0x5715a7f9},
	{0,6944,4272,18,31,5884,4352,284,6,88,2365558,0,0x42,0x7a2a0f46},
	{1,58815,3301,26,50,60067,4097,314,136,86,2121765,0,0x42,0x7b52f7df},
}

local lofts<const> = {
	{0,5287,3520,479,249,70,3136140,0,6190,4726,15,8192,0xff,0x19f402e8},
	{1,59607,4454,354,156,54,739033,0,59187,4486,40,8192,0x0,0x1a1bc5aa},
	{0,5646,4539,410,19,35,3385318,255,6898,4470,57,8192,0x0,0x69d1da79},
	{0,5921,4608,155,254,46,3589000,255,6845,5036,69,8192,0xff,0x4c981921},
	{1,59768,3965,317,130,79,2202188,0,58313,5003,4,24576,0x10,0x4e48fcb4},
	{0,6041,4500,937,2,84,3458954,255,6634,4727,20,24576,0x2,0xab8c2b43},
	{0,6945,3425,332,238,34,2466955,255,6762,3909,26,24576,0x1,0x13f4ceb8},
	{0,7149,3886,149,19,76,4318923,0,7024,3548,48,24576,0x2,0x36832fd9},
	{0,6490,3637,555,3,48,1562461,0,6970,3561,43,24576,0x1,0x31d8e1ab},
	{1,59757,4997,236,125,27,3570198,1,58348,3698,78,8192,0x10,0xbc3647c5},
}

-- Ordered MC68020 keeper slots, draw IDs and sound starts through return.
local traces<const> = {
	loft_catch={{1,0x2d5f8f06},{16,0x05e0af02},{28,0x651e1c99}},
	loft_parry={{1,0x2d5f8f06},{16,0x054cd19b},{28,0x022e742d}},
	miss={{1,0xfda837fd},{16,0x58ba9b93},{32,0xd7366a08},{48,0xa7552395},{59,0xb5c3a481}},
	catch={{1,0xfda837fd},{16,0xd903c4c0},{32,0x59ca576d},{48,0x7a1bd6bd},{64,0x013e7e11},{80,0x6b1e1b75},{96,0x674f9e85}},
	parry={{1,0x8d4d3e39},{16,0x2dfcd581},{32,0x208d5447},{48,0x787e881d},{58,0x46758213}},
	throw={{1,0xf9226dc0},{16,0x3e8ed675},{32,0xe6b1c865},{48,0x6eded495},{64,0x6cee293b},{80,0xa48028d8},{96,0x3e9be23a},{112,0xedd7cf4b},{128,0x6441fad4},{144,0xc5b294c5},{160,0x17c1007c},{176,0x4930900f},{182,0xa314e744}},
	punt={{1,0xf9226dc0},{16,0x3e8ed675},{32,0xe6b1c865},{48,0x6eded495},{64,0x6cee293b},{80,0x0491acaf},{96,0x21f6207d},{112,0x65c645f7},{128,0x18fe0eb0},{144,0x357e981e},{160,0x8a8c0b22},{176,0x86158f55},{192,0xb34e8297},{208,0xbde18fae},{215,0xaabd4580}},
	cpu={{1,0xf4e5d2cd},{16,0xa3aad8c5},{32,0x82497285},{48,0x8fa09585},{64,0x58b56b69},{80,0x55dc594f},{96,0xb53894f5},{112,0x56bbd67b},{128,0x14ccf178},{144,0x7e2b5cce},{160,0xe8aa135f},{163,0xb3cea2da}},
}

local throw_frames<const> = {{1,0x9d29db7a},{8,0x421527c2},{16,0x18b2e11b},{24,0x8c760c76},{25,0x5db92657},{32,0x89e2ad6c},{40,0x6642abd0}}

local run_action<const> = function(side,kind)
	local m<const> = match.new()
	local k<const>,b<const> = m.teams[side][10],m.ball
	local hold<const> = kind=='throw' or kind=='punt' or kind=='cpu'
	local high<const> = kind=='loft_catch' or kind=='loft_parry'
	local hit<const> = kind=='catch' or kind=='parry' or high
	m.phase,m.difficulty,m.rng=hold and 'keeper' or 'play',6,(kind=='parry' or kind=='loft_parry') and 0xff00 or 0
	m.teams[1].ball_order[1],m.teams[1].ball_order[2]=0,1
	m.teams[1][0].x,m.teams[1][0].y=0xf830,4096
	m.teams[1][1].x,m.teams[1][1].y=0xfe0c,4200
	k.x,k.y,k.facing,k.flags=(side==1 and -6656 or 6656) & 65535,4096,hold and (side==1 and 0 or 128) or 64,
		(side << 8) | 0x21 | (hold and 0x40 or 0x8000)
	k.height,k.moved_speed,k.sequence,k.overlay,k.frame,k.countdown,k.dir=0,0,0x218ac,0x226f0,0xffff,0,4
	k.run,k.dive_speed,k.reception,k.catch_skill,k.kicking=26,31,88,72,6
	k.action,k.mode,k.iy,k.stride,k.jump,k.face_ball=hold and 0x1e60a or 0x1cc36,0x42,4096,8,4,128
	k.intent,k.timer,k.hold_time,k.release_distance=0,0,0,0x1200
	b.flags=hold and (0x8000 | (side << 14)) or (0x1000 | ((1-side) << 14))
	b.owner=hold and k or m.teams[0][0]; b.last_touch=b.owner
	b.x,b.y,b.z=hold and k.x or ((-2000) & 0xffff),4096,hold and 256 or 100
	b.speed,b.angle,b.dx,b.dy,b.vz,b.protection,b.last_launch=hold and 0 or 64,0,0,0,0,100,0
	if high then
		k.action,k.mode,k.loft_ticks,k.loft_x,k.loft_y=0x1e364,2,16,k.x,k.y+16
		b.flags=0x2000 | ((1-side) << 14)
	end
	local checks<const> = traces[kind]
	local h,index=0x811c9dc5,1
	for tick=1,checks[#checks][1] do
		m.tick,m.sound_count=tick,0
		local keys=tick>=61 and 1 or 0
		if tick>=80 and side==0 then keys=keys | (kind=='throw' and 16 or 32) end
		if hit and tick==6 then b.x,b.y,b.z=k.x,k.y,128 end
		keeper.advance(m,k,keys)
		h=mix(h,k.action)
		for _,v in ipairs({k.flags,k.moved_speed,k.x,k.y,k.height,k.facing,k.dir,k.frame,k.countdown,
			k.sequence,k.timer,k.hold_time,k.intent,m.phase=='keeper' and 5 or 0,b.flags,b.x,b.y,b.z,b.angle,b.speed,b.dx,b.dy,b.protection,b.vz,
			b.owner==k and 1 or 0,b.last_touch==k and 1 or 0,m.sound_count}) do h=mix(h,v) end
		for i=1,m.sound_count do h=mix(h,m.sounds[i]) end
		h=mix(h,k.draw_count)
		for i=1,k.draw_count do h=mix(h,k.ids[i]) end
		if tick==checks[index][1] then
			assert(h==checks[index][2],string.format('%s slot %d, PC %x, digest %08x',kind,tick,k.action,h))
			index=index+1
		end
	end
end

return {
	kind='unit',
	tests={
		original_attract_keeper_throw_into_live_ball = function()
			-- Natural screen frame 3931, already in the wind-up. Both
			-- attract teams are CPU; side is NOT controller ownership.
			local m<const> = match.new()
			local k<const>,b<const> = m.teams[0][10],m.ball
			m.teams[0].human=false
			m.phase,m.taker,m.ball_stopped='keeper',k,true
			-- Only the release slot consumes this external RNG input.
			m.rng=0x7f77
			k.action,k.flags,k.moved_speed,k.x,k.y,k.height=0x1ea2a,0x2071,5,0x18f4,0xf5f,0
			k.run,k.kicking,k.facing,k.dir,k.frame,k.countdown,k.intent=0x16,0x15,0x7d,4,0,5,0
			k.release_distance=0xe98
			b.owner,b.last_touch,b.flags,b.x,b.y,b.z=k,k,0x8018,0x18b9,0xf5f,256
			b.angle,b.speed,b.dx,b.dy,b.age,b.protection,b.vz=0x7d,0,31,0xffe0,46,0xffff,0xf4000
			b.target_x,b.target_y,b.flight,b.last_launch=0x19d4,0xe2e,-1,0xe0
			local h,index=0x811c9dc5,1
			for i=1,40 do
				m.tick,m.sound_count=0xe49+i,0
				keeper.advance(m,k,0)
				if not m.ball_stopped then ball.advance(b) end
				assert((i==25 and m.sound_count==1 and m.sounds[1]==0x5b) or (i~=25 and m.sound_count==0))
				for _,v in ipairs({k.action,k.flags,k.moved_speed,k.x,k.y,k.height,k.facing,k.dir,k.frame,k.countdown,k.intent,
					m.phase=='keeper' and 5 or 0,b.flags & 0xff00,b.x,b.y,b.z,b.angle,b.speed,b.dx,b.dy,b.age,b.protection,b.vz,
					b.target_x,b.target_y,b.flight & 0xffff,b.owner==k and 1 or 0}) do h=mix(h,v) end
				if i==throw_frames[index][1] then
					assert(h==throw_frames[index][2],string.format('MAME throw screen frame %d: %08x',3931+i,h))
					index=index+1
				end
			end
		end,
		original_intercept_plans = function()
			for i,p in ipairs(planners) do
				local k<const> = {side=p[1],x=p[2],y=p[3],run=p[4],dive_speed=p[5],facing=0,
					ix=0,iy=0,iz=0,distance=0,arrival=0,wait_ticks=0,move_ticks=0,jump=0,stride=0}
				local b<const> = {x=p[6],y=p[7],z=p[8],angle=p[9],speed=p[10],vz=p[11],curve=p[12]}
				b.dx,b.dy=geom.keeper_vector(b.angle,b.speed)
				plan.shot(k,b)
				local h=0x811c9dc5
				for _,v in ipairs({k.mode,k.facing,k.low and 1 or 0,k.ix,k.iy,k.iz,k.distance,k.arrival,k.move_ticks,k.wait_ticks,k.jump,k.stride}) do h=mix(h,v) end
				assert(k.mode==p[13] and h==p[14],string.format('planner %d, mode %x, digest %08x',i,k.mode,h))
			end
		end,
		lofted_delivery_rewinds_the_live_trajectory = function()
			for i,p in ipairs(lofts) do
				local k<const> = {side=p[1],x=((1-2*p[1])*6600) & 0xffff,y=4096,run=26,dive_speed=31,facing=0,
					ix=0,iy=0,iz=0,distance=0,arrival=0,wait_ticks=0,move_ticks=0,jump=0,stride=0,loft_ticks=0}
				local b<const> = {x=p[2],y=p[3],z=p[4],angle=p[5],speed=p[6],vz=p[7],curve=p[8],target_x=p[9],target_y=p[10],flight=p[11],flags=p[12]}
				b.dx,b.dy=geom.keeper_vector(b.angle,b.speed)
				local x<const>,y<const> = plan.loft(k,b)
				local mode<const> = k.mode
				if mode==0x10 then plan.loft_intercept(k,b) end
				local h=0x811c9dc5
				for _,v in ipairs({mode,x,y,k.loft_ticks,k.mode,k.facing,k.lofted and 1 or 0,k.ix,k.iy,k.iz,k.distance,k.arrival,k.move_ticks,k.wait_ticks,k.jump,k.stride}) do h=mix(h,v) end
				assert(mode==p[13] and h==p[14],string.format('loft %d, mode %x, digest %08x',i,mode,h))
			end
		end,
		original_attract_keeper_parries_a_live_shot = function()
			-- Natural 2162e call and real RTS, incoming frame word 5693.
			local m<const> = match.new()
			local k<const>,b<const> = m.teams[0][10],m.ball
			k.flags,k.x,k.y,k.height,k.mode,k.directed=0x21,0x1917,0xe12,0,0x40,false
			b.owner=m.teams[1][1]; b.last_touch=b.owner
			b.flags,b.x,b.y,b.z,b.speed,b.last_launch=0x5018,0x18c1,0xe1a,0x32,0x42,0xf2
			m.tick,m.sound_count=0x5693,0
			contact.parry(m,k)
			assert(k.flags==0x2021 and b.flags==0x6018 and b.owner==m.teams[1][1] and b.last_touch==k)
			assert(b.x==0x1917 and b.y==0xe12 and b.z==0x300 and b.angle==0x53 and b.speed==0x23)
			assert(b.dx==0xfff0 and b.dy==31 and b.vz==0x1d90f1 and b.flight==51 and b.curve==0)
			assert(b.target_x==0x15f1 and b.target_y==0x1452 and b.age==0 and b.protection==0xffff)
			assert(m.impact==16 and m.sound_count==2 and m.sounds[1]==0x89 and m.sounds[2]==0x6b)
		end,
		high_delivery_caught_in_the_air = function() run_action(1,'loft_catch') end,
		high_delivery_parried = function() run_action(1,'loft_parry') end,
		keeper_dive_misses = function() run_action(1,'miss') end,
		keeper_dives_and_holds = function() run_action(1,'catch') end,
		keeper_parries_without_taking_ownership = function() run_action(1,'parry') end,
		keeper_aims_and_throws = function() run_action(0,'throw') end,
		keeper_aims_and_punts = function() run_action(0,'punt') end,
		cpu_keeper_returns_ball_to_play = function() run_action(1,'cpu') end,
	},
}
