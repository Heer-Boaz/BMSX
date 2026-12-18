local kind<const> = require('rules/restart_kind')
local views<const> = require('content/field_views')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local aem<const> = require('cartlib/aem')
local random<const> = require('game/random').advance
local camera<const> = require('video/camera')
local signs<const> = require('content/restart_presentation')
local stands<const> = require('game/stands')

-- 1759e / 1b194: one operator counter shared by both teams and both
-- interruptions. In World the factory setting contributes nothing.
local due<const> = function(match)
	local season<const> = match.cup
	if season.invader_rate==0 then return false end
	local weight<const> = match.teams[match.owner.side].duel_level>=5 and 4 or 1
	season.invader_points=season.invader_points+weight*season.invader_rate
	if season.invader_points<120 then return false end
	season.invader_points=0
	return true
end

local announce<const> = function(match)
	match:emit('happening')
	match:emit('interruption_music')
	stands.opening()
end

-- 256dc: the camera leads the run by 1024 field units. The World
-- program enters at 2560a + 25e = 25868, not the alternative 257d0.
local arrive<const> = function(match)
	local target<const> = match.tracking.lock or match.ball
	local x<const> = math.max(-0x1700,math.min(0x1700,target==match.ball and target.x >>> 16 or target.x))
	local y<const> = target==match.ball and target.y >>> 16 or target.y
	local direction<const> = x>=0 and 1 or -1
	local focus<const> = {x=x-2048*direction,y=(y<0xe80 and 0x300 or 0x1500)+(random(match)&511),facing=0}
	match.invader={x=focus.x-1024*direction,y=focus.y,direction=direction,focus=focus,run_frame=0}
	match.tracking.lock,match.tracking.locked,match.tracking.offset_y=focus,true,32
	match.tracking.lens_target=views.close_up
	match.referee.state_machines:dispatch('pursue_invader')
end

local run<const> = function(match)
	local actor<const> = match.invader
	actor.x=actor.x+12*actor.direction
	actor.focus.x=actor.x
	actor.run_frame=actor.run_frame+1
	actor.graphic=0x149c+6+(actor.run_frame >>> 3)%6
end

-- 258b8: turn, surprise, then four waves. The last two poses alternate
-- with no further sound requests.
local poses<const> = timeline.build_frame_sequence({
	{hold=79,value=26},{hold=10,value=27},{hold=80,value=28},
	{hold=8,value=29},{hold=8,value=30},{hold=138,value=31},
	{hold=12,value=32},{hold=12,value=33},{hold=12,value=32},{hold=12,value=33},
	{hold=12,value=32},{hold=12,value=33},{hold=12,value=32},{hold=12,value=33},
})
local perform<const> = function(match,frame)
	local actor<const> = match.invader
	actor.graphic=0x149c+poses[frame+1]
	if frame==185 then
		actor.x=actor.x+96*actor.direction
		match:emit('invader_surprise')
		match.referee.state_machines:dispatch('invader_surprise')
	elseif frame==224 then stands.start(stands.applause) end
end

local leave<const> = function(match,frame)
	local actor<const> = match.invader
	actor.x=actor.x+8*actor.direction
	actor.graphic=0x149c+34+(frame >>> 3)%6
	local scale<const>,sx<const>,sy<const> = camera.project(match,actor.x,actor.y,0)
	if scale<=0 or sx< -224 or sx>=224 or sy< -104 or sy>=248 then
		match.state_machines:dispatch('invader_departed')
	end
end

local clear<const> = function(match)
	aem.stop('music')
	match:emit('silence_cheer')
	stands.start(stands.ambience)
end

-- 1AD5A: task 32 gets its first turn immediately after a card
-- (controller 40CB6A), but next tick on a boundary call (40E76A).
local same_turn<const>,next_turn<const> = {frame_count=40},{frame_count=41}

local sequence<const> = {
	tags={'pitch_invasion','defer_whistle'},
	initial='wait',
	update=function(match)
		match.timelines:advance('card_delay')
	end,
	states={
		wait={timelines={card_delay={
			def={phase='physical',clock_source=clock.manual,frames=timeline.range(60)},
			on_finished='../show',
		}}},
		show={
			entering_state=announce,
			initial='sign',
			states={
				-- 1ACAA waits for the sign before 1AD50's 40 turns.
				sign={
					tags={'invasion_sign'},
					timelines={card_delay={def=signs.invasion,on_finished='../lead'}},
					exiting_state=function(match) match.score.caption=0 end,
				},
				lead={timelines={card_delay={
					def={phase='physical',clock_source=clock.manual,frames=timeline.range(41)},
					play_options=function(match)
						return match.set_piece.kind==kind.foul and same_turn or next_turn
					end,
					on_finished='../arrival',
				}}},
				arrival={
					entering_state=arrive,
					timelines={card_delay={
						def={phase='physical',clock_source=clock.manual,frames=timeline.range(3)},
						on_finished='../run',
					}},
				},
				run={
					timelines={card_delay={
						def={phase='physical',clock_source=clock.manual,frames=timeline.range(180),apply=run},
						on_finished='../perform',
					}},
					on={invader_reached='../caught'},
				},
				caught={timelines={card_delay={
					-- The referee requests the change before this turn's run.
					play_options={snap_to_start=false},
					def={phase='physical',clock_source=clock.manual,frames=timeline.range(70),apply=run},
					on_finished='../perform',
				}}},
				perform={timelines={card_delay={
					def={phase='physical',clock_source=clock.manual,frames=timeline.range(#poses),apply=perform},
					on_finished='../leave',
				}}},
				leave={
					timelines={card_delay={
						def={phase='physical',clock_source=clock.manual,frames=timeline.range(48),playback_mode='loop',apply=leave},
					}},
					on={invader_departed='/invasion/empty'},
					exiting_state=function(match) match.invader=nil end,
				},
			},
		},
		-- 25660 → 1AD74 reverses the handoff: the boundary controller
		-- sees the runner leave immediately, the card controller next turn.
		empty={timelines={card_delay={
			def={phase='physical',clock_source=clock.manual,frames=timeline.range(41)},
			play_options=function(match)
				return match.set_piece.kind==kind.foul and next_turn or same_turn
			end,
			on_finished='../returning',
		}}},
		returning={
			entering_state=clear,
			timelines={card_delay={
				def={phase='physical',clock_source=clock.manual,frames=timeline.range(130)},
				on_finished='/restart_after_invasion',
			}},
		},
	},
}

return {due=due,sequence=sequence}
