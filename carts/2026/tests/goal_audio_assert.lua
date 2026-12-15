local world<const> = require('cartlib/world/world')
local start<const> = require('tests/cabinet_start').start
local score<const> = require('game/score')
local stands<const> = require('game/stands')
local music<const> = require('game/music')
local active<const>: *word = 0x08000154 -- APU active voices, not a cart event log

-- Only goal-entry inputs are seeded. Observe real sequencer starts via the
-- active APU mask while the ordinary match, letter and audio clocks run.
local goal<const> = function(t,previous,powered,own)
	start(t,true)
	t:wait_until('live field, previous PA clear',function()
		return tournament.current.phase==1 and (*active&(music.band.mask|music.announcer.mask))==0
	end,580)
	-- Awarding a goal mutates the field and the audio sequencer together.
	t:at_boundary(world.request_mutation_boundary(),30)
	local m<const> = tournament.current
	local s<const>,b<const> = m.score,m.ball
	s.goals[1]=previous;m.owner=m.players[own and 1 or 16]
	b.x=0x1a10<<16;b.flags=powered and 0x1101 or 0x1001
	score.award(m,0x13b8)
	t:wait_ticks(4)
	assert(s.goals[1]==previous+1)
	local early<const> = *active&(music.band.mask|music.announcer.mask)
	if own then
		assert(early==0 and s.kind==-1)
		t:wait_until('own-goal score centred',function() return s.large and s.slide==0 end,370)
		assert((*active&(music.band.mask|music.announcer.mask))==0)
	elseif powered or previous==1 then
		assert(early~=0 and early==(*active&music.band.mask) and early&(early-1)==0,'first PA key, no long call yet')
		t:wait_until('independent echo key',function() local keys<const> = *active&music.band.mask;return keys&(keys-1)~=0 end,20)
		t:wait_until('GOAL zoom',function() return s.zoom>=0 and m.timelines:get('goal').head>=22 end,210)
		assert((*active&music.announcer.mask)==0)
		t:wait_until('after the 30-tick decision',function() return m.timelines:get('goal').head>=43 end,40)
		assert(((*active&music.announcer.mask)~=0)==not powered,'special never chains the regular shout')
	else
		assert(early~=0 and early==(*active&music.announcer.mask) and early&(early-1)==0,'first long GOAL articulation')
		t:wait_until('second GOAL articulation',function() return (*active&music.announcer.mask&~early)~=0 end,250)
	end
end

return {kind='integration',tests={
	terrace_restart_and_silence=function(t)
		start(t,true)
		t:at_boundary(world.request_mutation_boundary(),30)
		local match<const> = tournament.current
		local cheer<const> = match.stands[stands.cheer]
		stands.start(match,stands.applause)
		-- World 2E: no attack before the first 8166-sample offset.
		assert(cheer.mask==0 and cheer.due-cheer.origin==8166)
		t:wait_until('first cheer',function() return *active&cheer.mask~=0 end,32)
		assert(cheer.due-cheer.origin==394041)
		t:at_boundary(world.request_mutation_boundary(),30)
		local first<const> = cheer.mask
		stands.start(match,stands.applause)
		assert(cheer.mask==0 and cheer.due-cheer.origin==8166)
		t:wait_until('replaced cheer released',function() return *active&first==0 end,8)
		t:wait_until('new cheer',function() return *active&cheer.mask~=0 end,32)
		t:at_boundary(world.request_mutation_boundary(),30)
		local second<const> = cheer.mask
		stands.silence(match)
		t:wait_until('stands silent',function() return *active&second==0 end,8)
		assert(cheer.mask==0 and not cheer.playback.playing)
	end,
	first_team_goal=function(t) goal(t,0,false,false) end,
	second_team_goal=function(t) goal(t,1,false,false) end,
	powered_even_goal=function(t) goal(t,1,true,false) end,
	own_goal_bypasses_both=function(t) goal(t,0,false,true) end,
}}
