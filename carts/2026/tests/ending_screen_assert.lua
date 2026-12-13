local start<const> = require('tests/cabinet_start').start
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local staff<const> = require('game/staff_roll')
local finish<const> = require('game/full_time')

local screen<const> = function(t,seed,kind)
	start(t,true)
	t:wait_until('live field',function() return tournament.current.phase==1 end,460)
	local m<const> = field(cup.new(0x13,0,0),0xb,7,21,2,t)
	m.phase=5;m.rng=seed;tournament.current.scene:dispose();tournament.current=m
	local f<const> = {age=0,scene=finish.credits_roll,paid=0,portrait=-1}
	m.result=f;staff.begin(m,f)
	assert(f.ending==kind)
	for _,age in ipairs({340,900,1500,2400,kind==2 and 3300 or (kind==1 and 2529 or 2656),kind==2 and 3660 or 3300,5170}) do
		-- Leave all framebuffer and DMA ownership with the cartridge, including
		-- the in-flight presentation that preceded this observation.
		-- Run the quiet gap with the same controller. The last 64 arcade
		-- ticks always run through the ordinary display/audio scheduler.
		while f.age<age-64 do finish.advance(m,0) end
		t:wait_until('film exposure',function() return f.age>=age end,3600)
		local before<const> = f.age
		t:capture('World film '..kind..' at '..age)
		t:log('film '..kind..' exposure '..age..': '..before..' / '..f.age)
	end
end
return {kind='integration',phase_cycles={lap=406425600,medals=406425600,exchange=406425600},tests={
	lap=function(t) screen(t,1,1) end,medals=function(t) screen(t,2,2) end,
	exchange=function(t) screen(t,0x2a2f,3) end}}
