local names<const> = require('kernel/named_global')

return function(name)
	local cell<const>: *value = names.read(blua32.payload(name), blua32.tag(name))
	return *cell
end
