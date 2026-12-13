-- Offline regression entry, not cart code. Replay the paid cup by arcade
-- tick, through the gameplay FSM, without host input, rendering or state injections.
-- The input asset is one cabinet button mask per tick. The reference words
-- below are observations only, never inputs to the cabinet.
module<entry>
local rom<const> = require('cartlib/rom_dir')
local vblank<const> = require('cartlib/gx/vblank')
local cabinet<const> = require('game/cabinet')
local results<const> = require('game/full_time')
local tape<const> = rom.resource('ic_test_buttons')
local buttons<const>: *u8 = tape.addr
rodata expected: u32[] = {
	0x32836b14, 0x03349e8a, 0x90d8ddfc, 0x0ac791af, 0xb2a3c545, 0xe95f7c2c, 0x98e6982f, 0xae723c2a,
	0x7ca9f652, 0x6f94cc6f, 0xf0be5fff, 0xab3efc29, 0x86141bdb, 0x84f90cc5, 0xe38f4fc9, 0x642fd73c,
	0x863e03fe, 0x825ecc02, 0x2d212843, 0x8cf75860, 0x655b3ed6, 0x666e49c8, 0x37f1474c, 0xe369432a,
	0xc8b56bd5, 0xec8d297b, 0x39cdc179, 0x01c376f8, 0xf7644959, 0xf4f26fa8, 0xf26a9e37, 0x5d3f5421,
	0x74b11b99, 0x8f57a493, 0x2f4381b0, 0x41043017, 0x01fa1bb2, 0xd8780052, 0x36da4d6f, 0x6690648f,
	0xc9014c05, 0xb535dfd1, 0x99346dae, 0x4be4d952, 0x333bf13f, 0xd3e6caf2, 0xc01c73c5, 0x365e85ce,
	0x52884972, 0xe305d269, 0x3ba2154b, 0x3b438ad9, 0x5d2b01c1, 0x105c1961, 0x36dc8c8b, 0xcebbab2a,
	0xed97f3b2, 0xc49d5c77, 0x6ef86c87, 0xf3607d19, 0x7dfe7d37, 0xe7cf3a04, 0x5e325bfe, 0xc5bd9be9,
	0xf20eaf5e, 0x8e128092, 0x9a92cee7, 0x67a0c8e6, 0x3819af58, 0xc990436d, 0xaf2b27d1, 0xff565fcd,
	0x14071801, 0x77b910d9, 0x45ff17e7, 0x5d469ab5, 0xac921640, 0x50026ff9, 0xcbacc3b9, 0xe2e11a35,
	0x3520a46a, 0xdb1ea183, 0x4c0edd83, 0x49617aae,
}

local world<const> = require('cartlib/world/world')
local fsm_system<const> = require('cartlib/fsm/fsm_system')
require('cartlib/gx/display').reset_320x240_arcade()
world.configure({
	framebuffer_count=2, gameplay_interval_vblanks=1, frame_interval_vblanks=1,
	spaces={'main'}, ticks={fsm_system.gameplay_tick},
})
require('game/session').register()
local director<const> = world.spawn('session')
world.start()
local match
local digest,checkpoint,wins=0x811c9dc5,0,0
for tick=1,tape.len do
	director.buttons=buttons[tick-1]
	world.update()
	match=director.current
	digest=(((digest~match.tick)*16777619~match.phase)*16777619~match.rng)*16777619
	if match.phase>=0 then
		local ball<const>,score<const> = match.ball,match.score
		digest=(((digest~ball.x)*16777619~ball.y)*16777619~ball.z)*16777619
		digest=(((digest~ball.flags)*16777619~score.goals[0])*16777619~score.goals[1])*16777619
		for slot=1,22 do
			local player<const> = match.players[slot]
			digest=(((digest~player.x)*16777619~player.y)*16777619~player.facing)*16777619
			digest=(((digest~player.graphic)*16777619~player.layer2)*16777619~player.layer3)*16777619
		end
		if match.phase==5 and match.result.scene==results.qualified and match.round~=wins then
			assert(match.round==wins+1 and score.goals[0]>score.goals[1])
			wins=match.round
		end
	end
	if tick%1024==0 or tick==tape.len then
		assert(digest==expected[checkpoint],'Cup differs at or before arcade tick '..tick)
		checkpoint=checkpoint+1
	end
	if tick%64==0 then vblank.wait() end
end
assert(wins==7 and match.phase==cabinet.title)
print('CUP TICK REPLAY OK',tape.len,wins,digest)
while true do vblank.wait() end
