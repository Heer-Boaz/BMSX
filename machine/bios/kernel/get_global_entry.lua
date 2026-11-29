local names<const> = require('kernel/named_global')

return function(name)
	return names.read(name)
end
