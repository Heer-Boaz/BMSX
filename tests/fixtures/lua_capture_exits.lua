local first
local second
for i = 1, 2 do
	local x = i * 10
	local read = function() return i * 100 + x end
	if i == 1 then first = read else second = read end
end

local before
local after
local n = 0
while n < 2 do
	local outer = n * 10
	while true do
		local inner = outer + 1
		if inner > 0 then
			local pair = function() return outer + inner end
			if n == 0 then before = pair else after = pair end
			break
		end
	end
	outer = outer + 2
	n = n + 1
end
return first(), second(), before(), after()
