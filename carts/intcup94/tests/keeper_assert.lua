local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local keeper<const> = require('game/keeper')
local ball<const> = require('game/ball')

-- The projector can reject a keeper without suspending his task. Fold
-- exactly the ordered composites submitted to 2f7a, not a stale pose.
local pose<const> = function(h,a)
	h=(h~a.fx)*16777619;h=(h~a.fy)*16777619;h=(h~a.fz)*16777619
	h=(h~a.facing)*16777619
	if not a.visible then return h*16777619 end
	local n<const> = 1+(a.layer2~=0 and 1 or 0)+(a.layer3~=0 and 1 or 0)
	h=(h~n)*16777619;h=(h~a.graphic)*16777619
	if a.layer2~=0 then h=(h~a.layer2)*16777619 end
	if a.layer3~=0 then h=(h~a.layer3)*16777619 end
	return h
end

-- Original shot releases, before the next keeper dispatch. The touch
-- word belongs to the rest of the match; all prediction, motion, contact,
-- flight, layers and recovery are computed by production BLua32.
local replay<const> = function(t,e,last,fx,fy,face,gait,x,y,z,vz,heading,r,ek,eb)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	local a<const>,b<const> = m.players[11],m.ball
	m.phase=1;m.rng=r
	a.fx,a.fy,a.x,a.y=fx,fy,fx//65536,fy//65536
	a.facing,a.gait=face,gait;a.visible=true
	b.kicks=1;b.flags=0x5001;b.x,b.y,b.z,b.vz=x,y,z,vz;b.speed=54;b.heading=heading
	local hk,hb=0x811c9dc5,0x811c9dc5
	for i=t+1,last do
		m.tick=i-0x94e;keeper.advance(m,a);keeper.publish(a);ball.advance(b,m.tick)
		hk=pose(hk,a)
		if i<=e then
			hb=(hb~b.x)*16777619;hb=(hb~b.y)*16777619;hb=(hb~b.z)*16777619;hb=(hb~b.vz)*16777619
			hb=(hb~b.speed)*16777619;hb=(hb~b.heading)*16777619;hb=(hb~b.flags)*16777619
		end
	end
	assert(hk==ek,'keeper motion and submitted layers: '..hk)
	assert(hb==eb,'ball through palm contact: '..hb)
end
return {kind='unit',phase_cycles={open_play_both_goals=67737600},tests={
	open_play_both_goals=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.rng=0x908e
		local h=0x811c9dc5
		for i=0x94e,0xad5 do
			match.advance(m,i>=0xa65 and i<0xaa1 and 8 or 0)
			h=pose(pose(h,m.players[11]),m.players[22])
		end
		assert(h==0xe8cdaa5b,'both keepers from field entry: '..h)
	end,
	short_lateral_parry=function()
		replay(0xc51,0xc6e,0xc93,0x180c3ab2,0xebfb4fa,0x78,0x40,0x143fa2c8,0x100a8b8e,0x28e000,0x282000,1,0x97d8,0x6ab762c5,0x0ac23bb1)
	end,
	diagonal_dive=function()
		replay(0xd1b,0xd3d,0xd46,0x183b2f52,0x100f4990,0x69,0x90,0x16c286c0,0x1052ee1a,0x283000,0x282000,0xdf,0x258b,0xf77e1ff9,0x422605fc)
	end,
	high_lateral_parry=function()
		replay(0xd53,0xd7d,0xd7d,0x171bd004,0xe1af280,0xc1,0x48,0x15435632,0xd57e06c,0x285000,0x282000,0xf4,0x281f,0xf2e6a3aa,0x65e8622c)
	end,
}}
