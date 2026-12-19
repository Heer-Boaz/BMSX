module<entry>
-- A Lua fault on a booted cart (tests/machine/monitor.test.ts).
print('MONITOR FAULT PROBE BOOTED')

local callbacks<const> = {
	invoke = function()
		local nothing<const> = nil
		nothing()
	end,
}
callbacks.invoke()
