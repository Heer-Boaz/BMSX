local transfer<const> = require('kernel/coroutine_control_ids')
return function(fn, ...)
	transfer.finish_results(fn(...))
end
