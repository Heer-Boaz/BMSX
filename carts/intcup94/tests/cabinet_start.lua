local cabinet<const> = require('game/cabinet')
-- Field scenarios operate the same two physical switches as the cabinet.
local start<const> = function(t)
	t:wait_until('attract title',function() return intcup94 and intcup94.phase==cabinet.title end,100)
	t:press('Digit5',4)
	t:wait_until('credit accepted',function() return intcup94.phase==cabinet.start and intcup94.tick>=3 end,40)
	t:press('Digit1',4)
	t:wait_until('first field actors',function() return intcup94.phase==0 and intcup94.tick>=0 end,80)
end
return {start=start}
