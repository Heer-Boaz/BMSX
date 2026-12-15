local aem<const> = require('cartlib/aem')
local assets<const> = require('bmsx/assets')
local apu<const>: *word = 0x08000120
local start<const> = require('tests/cabinet_start').start
return {kind='integration',tests={
	paid_kicks_and_keeper=function(t)
		start(t)
		t:wait_until('live game',function() return tournament and tournament.current:has_tag('live_play') end,600)
		local m<const> = tournament.current
		m.score.minutes=0;m.score.seconds=0;m.score.goals[0]=1;m.score.goals[1]=1
		t:wait_until('continue',function() return m.result and m.result.sign end,350)
		t:press('Digit5',3);t:press('Digit1',3)
		t:wait_until('PK selection',function() return m.result.choice==0 and not m.result.open_scale end,90)
		t:press('KeyX',3)
		t:wait_until('continue accepted',function()
			return aem.current('sfx', assets.audio_cue_08) ~= nil
		end,30)
		assert(m.result.portrait==0 and m.result.other_scale==0)
		t:wait_until('referee whistle',function()
			return aem.current('sfx', assets.audio_cue_22) ~= nil
		end,160)
		assert(m.result.portrait==7)
		t:wait_until('penalty music and call on independent voices',function()
			local music<const> = aem.current('music', assets.audio_penalty)
			local voice<const> = aem.current('sfx', assets.audio_cue_0b)
			if not music or not voice then return false end
			local active<const> = apu[13]
			return active & music.mask ~= 0 and active & voice.mask ~= 0 and music.mask & voice.mask == 0
		end,500)
		t:wait_until('opening view through the net',function() return m.shootout and m.scroll_y==0 end,100)
		t:capture('resting net behind the keeper')
		t:wait_until('P1 shooter, CPU in goal',function() return m.shootout and m.shootout.power==100 end,650)
		t:capture('P1 kick and live strength meter')
		t:down('ArrowLeft');t:down('ArrowUp')
		t:press('KeyX',4)
		t:wait_until('contact',function() return m.shootout.flight_age>=2 end,135)
		assert(m.ball.heading==0xcc and m.shootout.target==5)
		t:capture('high shot to the side')
		t:up('ArrowLeft');t:up('ArrowUp')
		t:wait_until('ball reaches the left net',function() return m.shootout.net==5 end,50)
		assert(m.scroll_x==80 and m.scroll_y==24)
		t:capture('left post and net at impact')
		t:wait_until('net releases',function() return m.shootout.net==3 end,65)
		t:wait_until('opposition kicks',function() return m.shootout.kicks==1 and m.shootout.power==24 end,750)
		t:capture('P1 defending and first attempt recorded')
		assert(apu[25] == 0 and apu[26] == 0, 'late or dropped APU commands')
		assert(m.shootout.marks[0]~=nil and m.shootout.marks[1]==nil)
		t:down('ArrowLeft')
		local keeper<const> = m.shootout.goalkeeper.penalty
		local centre<const> = keeper.x
		t:wait_until('CPU power locked',function() return m.shootout.locked end,300)
		m.rng=2 -- 186d8: high shot to the keeper's left
		t:wait_until('keeper dives left',function() return keeper.x>centre end,450)
		t:wait_ticks(3)
		t:capture('P1 lateral dive and ground shadow')
		t:up('ArrowLeft')
		t:wait_until('caught in flight',function() return keeper.saved end,30)
		assert(keeper.z>0 and m.shootout.target==5)
		t:wait_until('landing',function() return keeper.landed_at end,25)
		t:capture('ball between the gloves on landing')
	end,
}}
