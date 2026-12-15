# LuaJIT's host minilua -> DynASM -> host buildvm -> target assembler.
# Only the final interpreter is linked into the emulator.
enable_language(ASM)
find_program(BMSX_HOST_CC NAMES cc gcc clang NO_CMAKE_FIND_ROOT_PATH REQUIRED)
set(lj "${CMAKE_CURRENT_SOURCE_DIR}/../../third_party/luajit")
set(vm "${CMAKE_CURRENT_SOURCE_DIR}/machine/cpu/interpreter/arm32")
set(gen "${CMAKE_CURRENT_BINARY_DIR}/arm32")
file(MAKE_DIRECTORY "${gen}")
file(GLOB vm_sources CONFIGURE_DEPENDS "${vm}/*.dasc")

add_custom_command(OUTPUT "${gen}/minilua"
	COMMAND "${BMSX_HOST_CC}" -O2 "${lj}/src/host/minilua.c" -lm -o "${gen}/minilua"
	DEPENDS "${lj}/src/host/minilua.c" VERBATIM)

# Like asm-offsets: use the target compiler's own layouts, even on a 64-bit host.
add_library(bmsx_arm_offsets OBJECT "${vm}/offsets.cpp")
set_target_properties(bmsx_arm_offsets PROPERTIES INTERPROCEDURAL_OPTIMIZATION OFF)
target_compile_options(bmsx_arm_offsets PRIVATE -S -marm)
target_compile_definitions(bmsx_arm_offsets PRIVATE BMSX_ARM32_DISPATCH)
target_include_directories(bmsx_arm_offsets PRIVATE . .. ../../third_party/fast_float/include)
add_custom_command(OUTPUT "${gen}/layout.dasc"
	COMMAND sh -c "awk '$1 == \"|.define\" || $1 == \"#define\" {print}' \"$1\" > \"$2\"" sh
		$<TARGET_OBJECTS:bmsx_arm_offsets> "${gen}/layout.dasc"
	DEPENDS bmsx_arm_offsets $<TARGET_OBJECTS:bmsx_arm_offsets> VERBATIM)

add_custom_command(OUTPUT "${gen}/buildvm_arch.h"
	COMMAND "${gen}/minilua" "${lj}/dynasm/dynasm.lua" -I "${gen}" -I "${vm}"
		-o "${gen}/buildvm_arch.h" "${vm}/vm_arm.dasc"
	DEPENDS "${gen}/minilua" "${gen}/layout.dasc" ${vm_sources}
		"${lj}/dynasm/dynasm.lua" "${lj}/dynasm/dasm_arm.lua" VERBATIM)
add_custom_command(OUTPUT "${gen}/buildvm"
	COMMAND "${BMSX_HOST_CC}" -O2 "-I${lj}/dynasm" "-I${gen}" "-I${CMAKE_CURRENT_SOURCE_DIR}"
		"${vm}/buildvm.c" -o "${gen}/buildvm"
	DEPENDS "${vm}/buildvm.c" "${gen}/buildvm_arch.h" "${lj}/dynasm/dasm_arm.h"
		"${lj}/dynasm/dasm_proto.h" spec/blua32/bytecode_list.inl spec/blua32/builtin_list.inl VERBATIM)
add_custom_command(OUTPUT "${gen}/vm_arm.S"
	COMMAND "${gen}/buildvm" "${gen}/vm_arm.S" DEPENDS "${gen}/buildvm" VERBATIM)

set_source_files_properties(machine/cpu/interpreter/dispatch.cpp PROPERTIES COMPILE_DEFINITIONS BMSX_ARM32_DISPATCH)
set_source_files_properties("${gen}/vm_arm.S" PROPERTIES COMPILE_OPTIONS -marm)
target_sources(bmsx_core PRIVATE "${gen}/vm_arm.S")
