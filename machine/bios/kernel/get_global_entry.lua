local names<const> = require('kernel/named_global')

return function(name)
	local payload<const>, tag<const> = names.read(blua32.payload(name), blua32.tag(name))
	return blua32.value_from_words(payload, tag)
end
