require('tests/football_world')
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local formation<const> = require('game/formation')
local dismiss<const> = require('services/roster').remove
local s16<const> = require('game/words').signed16
-- Inputs at 2f0dc, not destinations: original clock, slot, previous RNG,
-- X, Y, facing. One recovering player starts later, as in the actual game.
local entries<const> = {
	{0xe22,0x1,0x32f0,0x7b5,0xa13,0x0},
	{0xe22,0x2,0xfdb4,0x6da,0xe5f,0x0},
	{0xe22,0x3,0x18c4,0xab4,0x79f,0x0},
	{0xe22,0x4,0xa684,0xb57,0x1228,0xe0},
	{0xe22,0x5,0x2d87,0xe40,0xa49,0x0},
	{0xe22,0x6,0x5991,0x120c,0xf54,0xe0},
	{0xe22,0x7,0xa939,0x1009,0xfc5,0xe8},
	{0xe22,0x8,0x66db,0x16da,0x62e,0x40},
	{0xe22,0x9,0x2e62,0x1733,0xe68,0xa8},
	{0xe22,0xc,0x4bfd,0x15fc,0x135a,0xc0},
	{0xe22,0xd,0xe1e9,0x15e0,0xb89,0x1a},
	{0xe22,0xe,0x4a18,0x168d,0x79e,0x40},
	{0xe22,0xf,0xdb55,0x1250,0x128e,0xe0},
	{0xe22,0x10,0xa04b,0xe7e,0x6d0,0x20},
	{0xe22,0x11,0x44a3,0xcf8,0x118f,0xe0},
	{0xe22,0x12,0xb501,0x6d3,0x74d,0x0},
	{0xe22,0x13,0xf77a,0x68a,0xb71,0x0},
	{0xe22,0x14,0xefdf,0x619,0x1353,0x0},
	{0xe22,0x15,0x5270,0xffa0,0xbb2,0x0},
	{0xe7d,0xa,0xa361,0x1641,0xbec,0xa0},
}
return {kind='unit',tests={
	replacement_covers_same_lane=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.stop_x,m.stop_y=0x17bc,0xceb
		m.flow:transition_to('/keeper_possession')
		m.owner=m.players[11]
		local player<const> = m.players[12]
		local x,y
		for run=1,2 do
			if run==2 then dismiss(m,player) end
			m.rng=0x4bfd
			player.x,player.y,player.place=0x15fc,0x135a,1
			for tick=1,512 do
				formation.regroup(m,player)
				if player.place==3 then break end
			end
			assert(player.place==3)
			if run==2 then assert(player.x==x and player.y==y,'replacement left the kickoff lane') end
			x,y=player.x,player.y
		end
		m.scene:dispose()
	end,
	back_into_shape=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.stop_x,m.stop_y=0x17bc,0xceb;m.flow:transition_to('/keeper_possession');m.owner=m.players[11]
		local h,runs,ready=0x811c9dc5,0,0
		for i=1,#entries do
			local f<const> = entries[i]
			local a<const> = m.players[f[2]]
			m.rng=f[3];a.x,a.y,a.facing=s16(f[4]),s16(f[5]),f[6];a.place=1
			for t=f[1],0xea7 do
				formation.regroup(m,a)
				if t==f[1] then h=(h~(a.aim_x&65535))*16777619;h=(h~(a.aim_y&65535))*16777619 end
				h=(h~(a.x&65535))*16777619;h=(h~(a.y&65535))*16777619
				if a.place==3 then ready=ready+1;break end
				h=(h~a.facing)*16777619;runs=runs+1
			end
		end
		assert(h==0x14e12923 and runs==1137 and ready==19,'regroup: '..h..' '..runs..' '..ready)
	end,
}}
