-- The bench and both rows of attendants execute the same 22422/223f6
-- byte programs. ROM offsets, timers and relative jumps stay in this owner.
local frames<const>: *u8 = require('cartlib/rom_dir').resource('ic_touchline').addr+252

-- 22422 / 223f6: the first pair lasts one extra call. A zero duration
-- ends this part of the program and leaves the cursor just after the pair.
local start<const> = function(a,pc)
	a.timer=frames[pc]
	if a.timer~=0 then a.timer=a.timer+1 end
	a.cell=frames[pc+1];a.pc=pc+2
end
local playing<const> = function(a)
	if a.timer~=0 then
		a.timer=a.timer-1
		if a.timer==0 then
			local p=a.pc
			if frames[p]>=128 then p=p+frames[p]-256 end -- 2241a: relative byte branch
			a.cell=frames[p+1];a.timer=frames[p];a.pc=p+2
		end
	end
	return a.timer~=0
end

return {frames=frames,start=start,playing=playing}
