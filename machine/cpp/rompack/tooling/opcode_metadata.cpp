#include "rompack/tooling/opcode_metadata.h"

namespace bmsx {

const std::array<const char*, OPCODE_COUNT> OPCODE_NAMES{
#define OP(name) #name,
#include "spec/blua32/opcode_list.inl"
#undef OP
};

const std::array<const char*, BC_COUNT> BC_NAMES{
#define BC(name) #name,
#include "spec/blua32/bytecode_list.inl"
#undef BC
};

const std::array<const char*, OPCODE_COUNT> OPCODE_CATEGORY{
	"load/move",
	"load/move",
	"load/move",
	"memory I/O",
	"load/move",
	"load/move",
	"load/move",
	"load/move",
	"load/move",
	"memory I/O",
	"memory I/O",
	"table get/set",
	"table get/set",
	"table creation",
	"arithmetic",
	"arithmetic",
	"arithmetic",
	"arithmetic",
	"arithmetic",
	"arithmetic",
	"arithmetic",
	"bitwise",
	"bitwise",
	"bitwise",
	"bitwise",
	"bitwise",
	"string concat",
	"string concat",
	"arithmetic",
	"logical",
	"length",
	"bitwise",
	"comparison",
	"comparison",
	"comparison",
	"system control",
	"system control",
	"branch/jump",
	"branch/jump",
	"branch/jump",
	"closure creation",
	"upvalue",
	"upvalue",
	"vararg",
	"call/return",
	"call/return",
	"memory I/O",
	"system control",
	"load/move",
	"global/sys access",
	"global/sys access",
	"global/sys access",
	"global/sys access",
	"table get/set",
	"table get/set",
	"table get/set",
	"table get/set",
	"table get/set",
	"sleep/halt",
	"table creation", "global/sys access", "branch/jump",
	"arithmetic", "arithmetic", "arithmetic", "arithmetic",
	"call/return", "branch/jump",
};

} // namespace bmsx
