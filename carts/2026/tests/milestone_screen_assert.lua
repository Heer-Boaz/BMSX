local world<const> = require('cartlib/world/world')
local framebuffer<const>: *word = 0x0801035c -- PCRTC DISPFB1
local rom<const> = require('bmsx/assets')
local aem<const> = require('cartlib/aem')
local active<const>: *word = 0x08000154 -- APU active voices
local start<const> = require('tests/cabinet_start').start
local score<const> = require('game/score')

-- Change the input score byte, not the awarded goal, caption, tile data or APU.
local show<const> = function(t,prior)
	start(t,true)
	t:wait_until('live game',function() return tournament.current:has_tag('live_play') end,460)
	local m<const> = tournament.current
	local s<const>,a<const> = m.score,m.players[16]
	a.goals=prior;m.owner=a;m.ball.x=0x1a10<<16;score.award(m,0x13b8)
	local kind<const> = prior==2 and rom.image_announce_hat_trick_addr or rom.image_announce_double_hat_trick_addr
	t:wait_until('milestone at rest',function() return s.banner and s.banner.image==kind and s.slide==0 end,480)
	-- Check the gameplay state now. By the time the centred page reaches
	-- scanout the next gameplay group may already be sliding the sign out.
	assert(not s.large,'score replaced milestone')
	assert(s.info.goals==prior+1,'personal total '..s.info.goals)
	assert(s.goals[1]==1,'team total '..s.goals[1])
	assert(s.info.shirt==7,'scorer shirt '..s.info.shirt)
	t:at_boundary(world.request_mutation_boundary(),30)
	local page<const>,offset<const> = framebuffer[0],framebuffer[1]
	t:wait_until('centred page submitted',function()
		return framebuffer[0]~=page or framebuffer[1]~=offset
	end,40)
	t:capture(prior==2 and 'HAT-TRICK' or 'DOUBLE HAT-TRICK')
	local announcement<const> = prior==2 and rom.audio_cue_0e or rom.audio_cue_4a
	t:wait_until('personal goal announcement',function()
		local call<const> = aem.current('sfx',announcement)
		return call and call.mask & *active ~= 0
	end,32)
	t:wait_until('normal score follows',function() return s.large and s.slide==0 end,260)
	assert(s.info.name and not s.banner and s.goals[1]==1)
end

return {kind='integration',tests={
	hat_trick=function(t) show(t,2) end,
	double_hat_trick=function(t) show(t,5) end,
}}
