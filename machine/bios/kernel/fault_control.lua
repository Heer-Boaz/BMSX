module<const>

-- The fault vector receives the reason and, from a physical JAL/JREG
-- entry, the software link.
return { protect = 0x10037, raised = 0x10024, raise_value = 0x10026, call_non_function = 1, out_of_memory = 9, invalid_argument = 10 }
