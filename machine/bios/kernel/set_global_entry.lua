local names<const> = require('kernel/named_global')

return function(name, replacement)
	names.write(blua32.payload(name), blua32.tag(name), blua32.payload(replacement), blua32.tag(replacement))
end
