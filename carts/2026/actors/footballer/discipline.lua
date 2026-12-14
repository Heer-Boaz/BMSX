local field_kit<const> = require('content/footballer_poses')
local cues<const> = require('audio/field_cues')
local motion<const> = require('game/celebration_motion')
local sound<const> = require('game/sound')
local rng<const> = require('game/random').advance
local wait<const> = coroutine.yield
local reactions<const> = require('content/card_reactions')

-- Only participants need a transport. Reuse it on later cards and
-- repeated objections; no clip is registered on the other field slots.
local play<const> = function(footballer,id)
	local timelines<const> = footballer.timelines
	if not timelines:get(id) then timelines:register(id,reactions[id]) end
	footballer.layer2,footballer.layer3=0,0
	return timelines:play(id)
end

rodata protest_offset: u16[] = {256,112,128,224,272,272}
rodata protest_face: u8[] = {160,224,96,32}
-- 24542: one to three teammates approach the official from their own
-- side, then play their authored four-cell objection while task 30 waits.
local protest<const> = function(footballer,match,restart)
	local official<const> = match.referee
	local x<const>,y<const> = official.x//65536,official.y//65536
	local i<const> = footballer.protest*2
	footballer.scene_step,footballer.scene_frac=0,0
	motion.travel(footballer,x+protest_offset[i]*(x<footballer.x and 1 or -1),
		y+protest_offset[i+1]*(x>=footballer.x and official.facing>=128 and -1 or 1),24)
	while motion.advance(footballer,match) do wait() end
	restart.protesters=restart.protesters-1
	local quadrant<const> = (footballer.x<official.x//65536 and 1 or 0)+(footballer.y<official.y//65536 and 2 or 0)
	footballer.facing=protest_face[quadrant]
	repeat
		local id<const> = reactions.protests[1+((rng(match)&6)>>1)]
		local clip<const> = play(footballer,id)
		repeat
			wait()
			footballer.timelines:advance(id)
		until clip.ended
	until restart.leave_group
	footballer.protest=nil;footballer.assignment,footballer.card_task=nil,nil;footballer.place=0;footballer.target=footballer.facing
	footballer.state_machines:dispatch('leave_position')
end

local stumble<const> = function(footballer,restart,dx)
	-- 24706: the trip at midfield is optional and shortens
	-- the controller's post-exit delay by the same 120 ticks.
	sound.play(cues.body_hit);restart.exit_wait=reactions.stumble_hold
	local velocity=dx<<16
	local clip<const> = play(footballer,'trip')
	repeat
		local vx<const> = velocity//65536
		if not clip:value().grounded then footballer.x=footballer.x+vx
		elseif vx < -1 or vx > 1 then
			-- 2475a: -1, 0 and +1 neither move nor decay.
			footballer.x=footballer.x+vx;velocity=velocity-velocity//8
		end
		wait()
		footballer.timelines:advance('trip')
	until clip.ended
end

local leave_pitch<const> = function(footballer,match,restart)
	local sign<const> = footballer.side==0 and 1 or -1
	footballer.scene_step,footballer.scene_frac=0,0
	motion.travel(footballer,-0xb00*sign,0x1900,28)
	while motion.advance(footballer,match) do wait() end
	motion.travel(footballer,-0xb00*sign,0x1a80,28)
	while motion.advance(footballer,match) do wait() end
	motion.travel(footballer,-0xa00*sign,0x1b60,28)
	while motion.advance(footballer,match) do wait() end
	footballer.target=sign==1 and 0 or 128
	local dx<const> = 28*sign
	restart.exit_wait=reactions.walk_hold
	for part=1,2 do
		local end_x<const> = part==1 and 0 or 0xd00*sign
		repeat
			footballer.x=footballer.x+dx;motion.turn(footballer,footballer.target);motion.stride(footballer,28,field_kit.run,80);wait()
		until ((footballer.x-end_x)~(footballer.x-end_x-dx))&0x8000~=0
		if part==1 and rng(match)&0x8000==0 then
			stumble(footballer,restart,dx)
		end
	end
	restart.exited=true
end

-- 24448: the offender faces the official. His reaction begins when the
-- official actually raises the card, independent of the scrolling caption.
local cautioned<const> = function(footballer,match,restart)
	-- 1af90 diverts the field task; a positive bb24 pose must not
	-- resume after the official releases its player at the free kick.
	if footballer.duel.active_frame_work or footballer.footwork.active_frame_work or footballer.attack.active_frame_work then footballer.state_machines:dispatch('interrupted') end
	footballer.action=0;footballer.pose_stride=8;footballer.z=0
	local heading<const> = footballer.y<match.referee.y//65536 and 64 or 192
	footballer.facing=footballer.facing&0xf8
	while footballer.facing~=heading do
		motion.turn(footballer,heading);footballer:stand(((footballer.facing+16)&255)>>5);wait()
	end
	while not restart.raised do footballer:stand(heading>>5);wait() end
	if not restart.release_actor then
		local clip=play(footballer,restart.red and 'dismissal' or 'caution')
		while not clip.ended do
			wait()
			if restart.release_actor then
				footballer.timelines:stop(clip.id)
				break
			end
			footballer.timelines:advance(clip.id)
			if clip.ended and not restart.red then clip=play(footballer,'caution_idle') end
		end
		-- A dismissal holds the last drawing until the protests end.
		while not restart.release_actor do wait() end
	end
	if restart.red then leave_pitch(footballer,match,restart) end
	footballer.assignment,footballer.card_task=nil,nil;footballer.place=0;footballer.target=footballer.facing
	footballer.state_machines:dispatch('leave_position')
end
return {receive_card=cautioned,protest_card=protest}
