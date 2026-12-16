local animation<const> = require('actors/goalkeeper/animation')
local kit<const> = require('content/goalkeeper_poses')
local movement<const> = require('actors/goalkeeper/states').movement
local available<const> = require('game/relations').available
local reaction<const> = require('actors/footballer/hit_reactions')
local contact<const> = require('rules/contact')
local sound<const> = require('game/sound')
local cues<const> = require('audio/field_cues')

-- 12AFC: release before the ball task. Either player can recover the ball;
-- a keeper pickup interrupts the wind-up through the normal collect event.
local begin<const> = function(self)
	local match<const> = self.scene.members.match
	local target<const> = self.challenge_target
	match.ball:drop(match.owner,target)
	self.movement=movement.action_pose
	self.facing=target.x<self.x and 128 or 0
	self.base=self.facing==0 and kit.challenge_east or kit.challenge_west
end

-- 12B4C: strike the original opponent, not whoever has the ball now.
local pose<const> = function(self,offset,params,evaluation)
	self.graphic=self.base+offset
	if evaluation.frame==12 then
		sound.play(cues.strike_connects)
		local target<const> = self.challenge_target
		-- 12B60: a moving ball has already posted receipt (7BD4), not yet consumed at C1E2.
		if available(target) and not target:has_tag('first_touch') then
			reaction.hit(target,self,contact.knock_back)
		end
	end
end

return {
	entering_state=begin,
	exiting_state=function(self) self.challenge_target=nil end,
	update=animation.advance,
	timelines=animation.strip({
		{hold=4,value=0},{hold=4,value=1},{hold=4,value=2},
		{hold=4,value=3},{hold=4,value=4},{hold=4,value=5},
	},pose,'/tracking'),
}
