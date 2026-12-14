local rng<const> = require('game/random').advance
local controls<const> = require('game/controls')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local sample_sequence<const>: *word = apu.sample_sequence
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local clips<const> = require('content/card_presentation')
local wait<const> = coroutine.yield

local play<const> = function(match,id)
	local timelines<const> = match.timelines
	if not timelines:get(id) then timelines:register(id,clips[id]) end
	match.set_piece.presentation=timelines:play(id)
end

-- d0c6: the first two records have fixed kickoff jobs. Dismiss their
-- player, NOT the kickoff job: move a surviving player's record there.
local dismiss<const> = function(match,offender)
	local gone=offender
	if offender.slot<2 then
		for i=offender.side*11+3,offender.side*11+10 do
			local p<const> = match.players[i]
			if not p.sent_off then gone=p;break end
		end
		offender.x,offender.y,offender.kit=gone.x,gone.y,gone.kit;offender.captain=nil
		-- d108 replaces the formation role, not the goal/foul bytes at +18/+19.
		offender.role,offender.lanes,offender.receivers=gone.role,gone.lanes,gone.receivers
	end
	gone.sent_off=true;gone.has_ball=false;gone.set_task=nil
	for i=1,22 do
		local p<const> = match.players[i]
		if p.receiver==gone then p.receiver=nil end
	end
	if gone.control then
		for i=offender.side*11+1,offender.side*11+10 do
			local next<const> = match.players[i]
			if not next.control and not next.sent_off then controls.assign(gone.control,next);break end
		end
	end
end

-- 1ae40/1ae86: choose teammates by Manhattan distance to the referee
-- (ties go to the last record); retain the sign/side of each running actor.
local gather_protesters<const> = function(match)
	local restart<const> = match.set_piece
	stands.start(0x3e);stands.start(0x3c);stands.start(0x6b) -- 1b050..1b068
	local footballer<const>,official<const> = restart.offender,match.referee
	local count=rng(match)&3
	if count==3 then count=1 end
	restart.protesters=count+1
	for n=0,count do
		local best,closest_distance=nil,65535
		for i=footballer.side*11+1,footballer.side*11+10 do
			local teammate<const> = match.players[i]
			if teammate~=footballer and not teammate.sent_off and not teammate.set_task then
				local distance<const> = math.abs(teammate.x-official.x//65536)+math.abs(teammate.y-official.y//65536)
				if distance<=closest_distance then closest_distance,best=distance,teammate end
			end
		end
		best.protest=n;best.set_task=coroutine.wrap(best.protest_card)
	end
end

local card_voice<const> = function(match,event,emitter,cue)
	sound.play(cue)
end

local clear_offender<const> = function(match)
	match.score.info.name=nil
end

local release_cautioned_player<const> = function(match)
	match.set_piece.release_actor=true
	music.band.stop()
end

local bind<const> = function(match)
	match:on({event='card_voice',handler=card_voice})
	match:on({event='clear_offender',handler=clear_offender})
	match:on({event='release_cautioned_player',handler=release_cautioned_player})
	match:on({event='protest_card',handler=gather_protesters})
end

-- 1b0ac..1b0e2: the first arrival starts the deadline for the rest
-- of the group. The sign runs independently of the actual walk.
local send_off<const> = function(match,restart)
	local offender<const> = restart.offender
	local group<const> = restart.protesters
	repeat wait() until restart.protesters~=group
	for i=1,281 do if restart.protesters==0 then break end;wait() end
	for i=1,120 do wait() end
	stands.stop(0x2f);music.band.start(music.exit,*sample_sequence)
	local team<const> = match.teams[offender.side]
	team.dismissals=team.dismissals+1
	restart.release_actor=true
	play(match,'send_off')
	while not restart.exited do wait() end
	clear_offender(match)
	restart.leave_group=true
	for i=1,restart.exit_wait+2 do wait() end
	dismiss(match,offender);music.band.stop() -- 1b186
	for i=1,30 do wait() end
	return true
end

local begin<const> = function(match,restart)
	local offender<const>,c<const> = restart.offender,match.tracking
	c.lock=offender;c.locked=true;c.offset_y=48;restart.closeup=true
	offender.set_task=coroutine.wrap(offender.receive_card)
	match.referee.state_machines:dispatch('card_decided')
	-- 1af9c: FOUL begins on the yellow decision, not on the card pose.
	if restart.red then
		play(match,'red_card')
	else
		music.band.start(music.foul,*sample_sequence)
		play(match,'yellow_card')
	end
end

local advance<const> = function(match,restart)
	local clip<const> = restart.presentation
	if not clip.ended then match.timelines:advance(clip.id) end
	if not restart.red then return clip.ended end
	if restart.protesters then
		if not restart.send_off then restart.send_off=coroutine.wrap(send_off) end
		return restart.send_off(match,restart)
	end
end

return {bind=bind,begin=begin,advance=advance}
