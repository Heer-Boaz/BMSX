#include "rompack/tooling/opcode_metadata.h"

namespace bmsx {

const std::array<const char*, BC_COUNT> BC_NAMES{
#define BC(name) #name,
#include "spec/blua32/bytecode_list.inl"
#undef BC
};

} // namespace bmsx
