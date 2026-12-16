local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local library<const> = require('cartlib/fsm/library')
local clips<const> = require('content/sideline')
local flags<const> = require('rules/ball_flags')
local pitch<const> = require('rules/pitch')

local flag<const> = {}
setmetatable(flag, {__index=world_object})

-- 25a50: only a moving, loose ball strikes a visible pole. A flag
-- gives way on the fifth knock, or on the first hard strike.
local waving<const> = function(self)
	local match<const> = self.scene.members.match
	local ball<const> = match.ball
	if ball.flags&flags.held==0 and ball.speed~=0 and ball.z>>16<144 and
		((ball.x//65536-self.x+96)&65535)<192 and ((ball.y//65536-self.y+96)&65535)<192 then
		self:emit('flag_struck')
		self.hits=self.hits+1
		if self.hits==5 or ball.speed>=42 then return '/broken' end
		return '/struck'
	end
	self.phase=(self.phase+1)%48
	self.cell=self.phase>>2
end

function flag.register(objects)
	library.register('field_flag',{
		initial='waving',
		states={
			waving={
				entering_state=function(self) self.phase,self.cell=0,0 end,
				update=waving,
			},
			struck={
				timelines={body={def=clips.flag_struck,on_finished='/waving'}},
				update=function(self) self.timelines:advance('body') end,
			},
			broken={
				entering_state=function(self)
					local match<const> = self.scene.members.match
					self.cell=40
					match.flags.origin=self
					match.timelines:play('loose_flag')
				end,
			},
		},
	})
	prefab.define({
		def_id='field_flag',class=flag,defaults={hits=0},
		components={timeline_component.new,fsm_component.factory({'field_flag'})},
	})
	-- 21ca6 slots 23..28, including both halfway markers.
	for slot=1,6 do
		local side<const> = 1-(slot-1)//2
		objects[#objects+1]={
			member_id='flag_'..slot,definition_id='field_flag',
			options={slot=slot,x=side*pitch.corner_x,y=slot&1==1 and pitch.far_restart or pitch.near_restart,drift=2*side},
		}
	end
end

function flag:initialize()
	self.scene.members.match.flags[self.slot]=self
end

function flag:bind()
	self.director=self.state_machines:get_machine('field_flag')
end

return flag
