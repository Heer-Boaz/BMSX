local names<const> = require('kernel/named_global')

return function(name, replacement)
	names.write(name, replacement)
end
