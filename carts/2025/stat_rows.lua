local theme<const> = require('theme')
local layout<const> = require('pietsona_font').layout
local smoothstep<const> = require('cartlib/easing').smoothstep
local rows<const> = {}

local names<const> = {
	planning = layout('Planning'), rust = layout('Rust'),
	opdekin = layout('Op-de-kin'), makeup = layout('Make-up'),
}
local amounts<const> = {
	[-2] = layout('-2'), [-1] = layout('-1'), [1] = layout('+1'), [2] = layout('+2'), [3] = layout('+3'),
}
local loss<const> = 0xffff866b
local stride<const> = 3

function rows.cue(owner, rewards, elapsed)
	if elapsed >= 0 and elapsed % stride == 0 then
		local row<const> = elapsed // stride + 1
		if row <= #rewards then
			owner:emit(rewards[row].add > 0 and 'stat.up' or 'stat.down')
		end
	end
end

function rows.draw(draw, rewards, elapsed, x, y, travel)
	for i = 1, #rewards do
		local age<const> = elapsed - (i-1)*stride
		if age < 0 then break end
		local left<const> = age >= 2 and x or x+travel*(1-smoothstep(age/2))
		local top<const> = y + (i-1)*28
		local effect<const> = rewards[i]
		local tint<const> = effect.add > 0 and theme.gold or loss
		draw:quad(left+7,top,left+128,top,left,top+21,left+121,top+21,theme.blue)
		draw:quad(left+98,top,left+132,top,left+91,top+21,left+125,top+21,tint)
		names[effect.stat]:draw(draw,left+12,top+7,theme.white)
		amounts[effect.add]:draw(draw,left+106,top+7,theme.ink)
	end
end

return rows
