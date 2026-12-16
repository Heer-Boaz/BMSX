local cup<const> = require('game/cup')
local stars<const> = require('video/title_stars')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')

-- 895e, 8a9e, 8aae: two complete turns of the first stick starting up.
-- Only changes count, including the final release. The cart accepts the
-- codes during the unpaid title instead of requiring a demo match.
rodata circle: u8[] = {1,5,4,6,2,10,8,9}
local secret<const> = function(cabinet,keys)
	if keys==cabinet.previous_stick then return end
	cabinet.previous_stick=keys
	local step<const> = cabinet.circle_step
	if step==0 then
		if keys==1 then cabinet.circle_step=1 end
	elseif step==16 then
		return cabinet.circle_direction==1 and '/secret' or '/visitor'
	else
		if step==1 then cabinet.circle_direction=keys==5 and 1 or -1 end
		if keys==circle[(step*cabinet.circle_direction)&7] then cabinet.circle_step=step+1
		else cabinet.circle_step=0 end
	end
end

local advance<const> = function(self)
	self:sample_menu()
	if self.credits~=0 then return '/start' end
	if self.tick==211 then stars.launch(self);self:emit('title_stars') end
end

return {
	title={
		entering_state=function(self)
			cup.attract_draw(self)
			self.previous_stick,self.circle_step=0,0
		end,
		update=function(self)
			local next_state<const> = advance(self)
			if next_state then return next_state end
			return secret(self,self.keys&0x3f)
		end,
	},
	visitor={
		tags={'title_visitor'},
		entering_state=function(self) self.visitor_start=self.tick end,
		update=advance,
	},
	secret={
		tags={'secret_picture'},
		timelines={selection_board={
			def={phase='physical',clock_source=clock.manual,frames=timeline.range(300)},
			on_finished='/lobby',
		}},
		update=function(self)
			self:sample_menu()
			if self.credits~=0 then return '/start' end
			self.timelines:advance('selection_board')
		end,
	},
}
