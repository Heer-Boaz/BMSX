module<const>

local finish_results<const> = function(...)
	blua32.svc(0x10035)
end

return { finish_results = finish_results,
	resume = 0x10033, yield = 0x10034, finish = 0x10035, unwind = 0x10036,
}
