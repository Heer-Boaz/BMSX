local vblank<const> = require('cartlib/gx/vblank')
local clock<const> = require('cartlib/clock')
local gp0<const> = require('cartlib/gx/gp0')
local gpu_port<const>: *word = 0x0801023c

return {
	kind = 'integration',
	tests = {
		wait_ignores_missed_frames_and_gpu_irq = function(t)
			t:wait_until('cartlib fixture', function() return cartlib_test_ready end, 120)
			vblank.wait()
			local start<const> = clock.milliseconds()
			-- Let two 50 Hz frames pass without calling wait.
			repeat await interrupt until clock.milliseconds() - start >= 39
			local before<const> = clock.milliseconds()
			*gpu_port = gp0.irq_request
			vblank.wait()
			local elapsed<const> = clock.milliseconds() - before
			assert(elapsed >= 19 and elapsed <= 21, 'expected the next VBlank, waited '..elapsed..' ms')
		end,
	},
}
