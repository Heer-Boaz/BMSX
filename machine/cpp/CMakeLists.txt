cmake_minimum_required(VERSION 3.16)
project(bmsx VERSION 1.0.0 LANGUAGES C CXX)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

# ======================================================================# Options
# ======================================================================
option(BMSX_BUILD_LIBRETRO "Build libretro core" ON)
option(BMSX_BUILD_LIBRETRO_HOST "Build libretro host executable" OFF)
option(BMSX_BUILD_SDL "Build SDL standalone executable" OFF)
option(BMSX_BUILD_TESTS "Build unit tests" OFF)
option(BMSX_BUILD_EGL_TESTS "Build headless EGL renderer conformance tests (requires GLES2 and EGL 1.5)" OFF)
option(BMSX_ENABLE_NATIVE_BLOCKS "Generate native CPU blocks with precise side exits" ON)
option(BMSX_NATIVE_COMPILER_WORKER "Compile native regions on a bounded background worker" OFF)
option(BMSX_NATIVE_PERF_MAP "Publish generated native-code symbols to Linux perf maps" OFF)
option(BMSX_NATIVE_DECISION_MAP "Capture lowering provenance for the offline ARM32 decision report" OFF)
option(BMSX_NATIVE_EXIT_TRACE "Build the diagnostic native exit/guest debit trace and its replay tool" OFF)
option(BMSX_NATIVE_IR_TRACE "Enable opt-in native compilation IR diagnostics" OFF)
option(BMSX_NATIVE_GATE_PROFILE "Report materialized native C++ gate transitions per libretro run" OFF)
option(BMSX_DIAGNOSTIC_CPU_SLICES "Measure CPU-run consumption and GC phases in diagnostic builds" OFF)
option(BMSX_DIAGNOSTIC_GEO "Report overlap work and thread CPU time per libretro run (Linux)" OFF)
option(BMSX_DIAGNOSTIC_CPU_TIMING "Measure Linux CPU-slice wall/thread time without opcode probes" OFF)
option(BMSX_ENABLE_ZLIB "Enable PNG screenshot output" ON)
set(BMSX_ENABLE_GLES2_DEFAULT ON)
# Previously GLES2 was disabled by default on Windows; enable by default on all platforms
message(STATUS "BMSX: Default BMSX_ENABLE_GLES2=${BMSX_ENABLE_GLES2_DEFAULT}")
option(BMSX_ENABLE_GLES2 "Enable OpenGLES2 backend" ${BMSX_ENABLE_GLES2_DEFAULT})
option(BMSX_GLES2_SOFTWARE_GX "Exact software GX and scanout with GLES2 postprocessing" OFF)
if(BMSX_NATIVE_DECISION_MAP AND (NOT BMSX_NATIVE_PERF_MAP OR NOT CMAKE_SYSTEM_PROCESSOR MATCHES "^arm" OR NOT CMAKE_SIZEOF_VOID_P EQUAL 4 OR BMSX_NATIVE_COMPILER_WORKER))
	message(FATAL_ERROR "The decision capture requires ARM32, native perf map and synchronous compilation")
endif()
if(BMSX_NATIVE_PERF_MAP AND (NOT CMAKE_SYSTEM_NAME STREQUAL "Linux" OR NOT BMSX_ENABLE_NATIVE_BLOCKS))
	message(FATAL_ERROR "BMSX_NATIVE_PERF_MAP requires Linux and native CPU blocks")
endif()
if(BMSX_NATIVE_EXIT_TRACE AND NOT BMSX_ENABLE_NATIVE_BLOCKS)
	message(FATAL_ERROR "BMSX_NATIVE_EXIT_TRACE requires native CPU blocks")
endif()
if(BMSX_NATIVE_IR_TRACE AND NOT BMSX_ENABLE_NATIVE_BLOCKS)
	message(FATAL_ERROR "BMSX_NATIVE_IR_TRACE requires native CPU blocks")
endif()
if(BMSX_NATIVE_GATE_PROFILE AND (NOT CMAKE_SYSTEM_NAME STREQUAL "Linux" OR NOT BMSX_ENABLE_NATIVE_BLOCKS))
	message(FATAL_ERROR "BMSX_NATIVE_GATE_PROFILE requires Linux and native CPU blocks")
endif()
if(BMSX_DIAGNOSTIC_CPU_TIMING AND NOT CMAKE_SYSTEM_NAME STREQUAL "Linux")
	message(FATAL_ERROR "BMSX_DIAGNOSTIC_CPU_TIMING requires Linux thread CPU clocks")
endif()
if(BMSX_GLES2_SOFTWARE_GX AND NOT BMSX_ENABLE_GLES2)
	message(FATAL_ERROR "BMSX_GLES2_SOFTWARE_GX requires BMSX_ENABLE_GLES2")
endif()

# ======================================================================# Find zlib for PNG screenshot output.
# ======================================================================
if(BMSX_ENABLE_ZLIB)
	if(WIN32)
		find_package(ZLIB)
		if(NOT ZLIB_FOUND)
			include(FetchContent)
			set(FETCHCONTENT_BASE_DIR "${CMAKE_BINARY_DIR}/third_party")
			set(ZLIB_BUILD_SHARED OFF CACHE BOOL "" FORCE)
			set(ZLIB_BUILD_STATIC ON CACHE BOOL "" FORCE)
			FetchContent_Declare(
				zlib
				URL https://zlib.net/zlib-1.3.1.tar.gz
				URL_HASH SHA256=9a93b2b7dfdac77ceba5a558a580e74667dd6fede4585b91eefb60f03b72df23
				DOWNLOAD_EXTRACT_TIMESTAMP TRUE
			)
			FetchContent_MakeAvailable(zlib)
			if(TARGET zlibstatic AND NOT TARGET ZLIB::ZLIB)
				add_library(ZLIB::ZLIB ALIAS zlibstatic)
			elseif(TARGET zlib AND NOT TARGET ZLIB::ZLIB)
				add_library(ZLIB::ZLIB ALIAS zlib)
			endif()
			if(TARGET ZLIB::ZLIB)
				set(ZLIB_FOUND TRUE)
			endif()
		endif()
		if(NOT ZLIB_FOUND)
			message(FATAL_ERROR "ZLIB not found. Install zlib or provide it in the build directory.")
		endif()
	else()
		find_package(ZLIB REQUIRED)
	endif()
endif()

# ======================================================================# Compiler flags
# ======================================================================
if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
	add_compile_options(-O3 -Wall -Wextra -Wpedantic)
	if(CMAKE_CXX_COMPILER_ID STREQUAL "GNU")
		add_compile_options(-Wno-psabi)
	endif()
elseif(MSVC)
	add_compile_options(/O2 /W4)
endif()

# ======================================================================# Shared wire-format libraries
# ======================================================================
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
	"${CMAKE_CURRENT_SOURCE_DIR}/render/host_overlay/gles2/shaders/host_overlay.vert.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/host_overlay/gles2/shaders/host_overlay.frag.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_fill.vert.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_fill.frag.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_line.vert.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_line.frag.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_textured.vert.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_textured.frag.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_transfer.vert.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_transfer.frag.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_scanout.vert.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_scanout.frag.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/software_gx_packed_scanout.frag.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_readback.frag.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_shaders.h.in"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/gles2/shaders/fullscreen.vert.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/crt/gles2/shaders/present.frag.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/crt/gles2/shaders/crt.frag.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/crt/gles2/shaders/crt_post_shaders.h.in"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/device_quantize/gles2/shaders/device_quantize.frag.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/device_quantize/gles2/shaders/device_quantize_shaders.h.in"
)

file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/host_overlay/gles2/shaders/host_overlay.vert.glsl"
	BMSX_HOST_OVERLAY_VERTEX_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/host_overlay/gles2/shaders/host_overlay.frag.glsl"
	BMSX_HOST_OVERLAY_FRAGMENT_SHADER
)
configure_file(
	"${CMAKE_CURRENT_SOURCE_DIR}/render/host_overlay/gles2/shaders/host_overlay_shaders.h.in"
	"${CMAKE_CURRENT_BINARY_DIR}/generated/render/host_overlay/gles2/host_overlay_shaders.h"
	@ONLY
)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_words.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_raster_position.glsl")
file(READ "${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_words.glsl"
	BMSX_GX_GPU_WORD_FUNCTIONS)
file(READ "${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_raster_position.glsl"
	BMSX_GX_GPU_RASTER_POSITION)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_fill.vert.glsl"
	BMSX_GX_GPU_FILL_VERTEX_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_fill.frag.glsl"
	BMSX_GX_GPU_FILL_FRAGMENT_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_line.vert.glsl"
	BMSX_GX_GPU_LINE_VERTEX_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_line.frag.glsl"
	BMSX_GX_GPU_LINE_FRAGMENT_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_textured.vert.glsl"
	BMSX_GX_GPU_TEXTURED_VERTEX_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_textured.frag.glsl"
	BMSX_GX_GPU_TEXTURED_FRAGMENT_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_transfer.vert.glsl"
	BMSX_GX_GPU_TRANSFER_VERTEX_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_transfer.frag.glsl"
	BMSX_GX_GPU_TRANSFER_FRAGMENT_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_scanout.vert.glsl"
	BMSX_GX_GPU_SCANOUT_VERTEX_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_scanout.frag.glsl"
	BMSX_GX_GPU_SCANOUT_FRAGMENT_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/software_gx_packed_scanout.frag.glsl"
	BMSX_SOFTWARE_GX_PACKED_SCANOUT_FRAGMENT_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_readback.frag.glsl"
	BMSX_GX_GPU_READBACK_FRAGMENT_SHADER
)
file(READ "${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_cache_copy.vert.glsl"
	BMSX_GX_GPU_CACHE_COPY_VERTEX_SHADER)
file(READ "${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_cache_copy.frag.glsl"
	BMSX_GX_GPU_CACHE_COPY_FRAGMENT_SHADER)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_cache_copy.vert.glsl"
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_cache_copy.frag.glsl")
foreach(shader IN ITEMS
	BMSX_GX_GPU_FILL_VERTEX_SHADER BMSX_GX_GPU_FILL_FRAGMENT_SHADER
	BMSX_GX_GPU_LINE_VERTEX_SHADER BMSX_GX_GPU_LINE_FRAGMENT_SHADER
	BMSX_GX_GPU_TEXTURED_VERTEX_SHADER BMSX_GX_GPU_TEXTURED_FRAGMENT_SHADER
	BMSX_GX_GPU_TRANSFER_FRAGMENT_SHADER BMSX_GX_GPU_SCANOUT_FRAGMENT_SHADER
	BMSX_GX_GPU_CACHE_COPY_FRAGMENT_SHADER BMSX_SOFTWARE_GX_PACKED_SCANOUT_FRAGMENT_SHADER
)
	string(REPLACE "#include \"gx_gpu_words.glsl\"" "${BMSX_GX_GPU_WORD_FUNCTIONS}"
		${shader} "${${shader}}")
	string(REPLACE "#include \"gx_gpu_raster_position.glsl\"" "${BMSX_GX_GPU_RASTER_POSITION}"
		${shader} "${${shader}}")
endforeach()
configure_file(
	"${CMAKE_CURRENT_SOURCE_DIR}/render/backend/gles2/shaders/gx_gpu_shaders.h.in"
	"${CMAKE_CURRENT_BINARY_DIR}/generated/render/backend/gles2/shaders/gx_gpu_shaders.h"
	@ONLY
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/gles2/shaders/fullscreen.vert.glsl"
	BMSX_POST_GLES2_FULLSCREEN_VERTEX_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/crt/gles2/shaders/present.frag.glsl"
	BMSX_PRESENT_FRAGMENT_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/crt/gles2/shaders/crt.frag.glsl"
	BMSX_CRT_FRAGMENT_SHADER
)
file(READ
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/device_quantize/gles2/shaders/device_quantize.frag.glsl"
	BMSX_DEVICE_QUANTIZE_FRAGMENT_SHADER
)
configure_file(
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/crt/gles2/shaders/crt_post_shaders.h.in"
	"${CMAKE_CURRENT_BINARY_DIR}/generated/render/post/crt/gles2/shaders/crt_post_shaders.h"
	@ONLY
)
configure_file(
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/device_quantize/gles2/shaders/device_quantize_shaders.h.in"
	"${CMAKE_CURRENT_BINARY_DIR}/generated/render/post/device_quantize/gles2/shaders/device_quantize_shaders.h"
	@ONLY
)

add_library(bmsx_binary_codec STATIC
	common/serializer/binencoder.cpp
)

add_library(bmsx_number_format STATIC common/number_format.cpp)

add_library(bmsx_blua32_spec STATIC
	spec/blua32/opcode.cpp
	spec/blua32/bytecode.cpp
	spec/blua32/instruction_format.cpp
)

add_library(bmsx_rom_image STATIC
	rompack/format.cpp
	rompack/image.cpp
	rompack/manifest.cpp
)

target_link_libraries(bmsx_rom_image PUBLIC bmsx_binary_codec)

foreach(target bmsx_binary_codec bmsx_number_format bmsx_blua32_spec bmsx_rom_image)
	set_target_properties(${target} PROPERTIES
		POSITION_INDEPENDENT_CODE ON
	)
	target_include_directories(${target} PUBLIC
		${CMAKE_CURRENT_SOURCE_DIR}
		${CMAKE_CURRENT_SOURCE_DIR}/..
	)
endforeach()

# ======================================================================# Machine library (static)
# ======================================================================
add_library(bmsx_core STATIC
	common/scratchbuffer.cpp

	machine/devices/audio/active_slots.cpp
	machine/devices/audio/badp_decoder.cpp
	machine/devices/audio/biquad_filter.cpp
	machine/devices/audio/command_executor.cpp
	machine/devices/audio/command_fifo.cpp
	machine/devices/audio/command_ingress.cpp
	machine/devices/audio/command_latch.cpp
	machine/devices/audio/event_latch.cpp
	machine/devices/audio/sample_memory.cpp
	machine/devices/audio/sample_transfer.cpp
	machine/devices/audio/source.cpp
	machine/devices/audio/selected_slot_latch.cpp
	machine/devices/audio/service_clock.cpp
	machine/devices/audio/slot_bank.cpp
	machine/devices/audio/status_register.cpp
	machine/devices/audio/output_ring.cpp
	machine/devices/audio/queue_status_registers.cpp
	machine/devices/audio/playback.cpp
	machine/devices/audio/output.cpp
	machine/devices/audio/save_state.cpp

	machine/cpu/cpu.cpp
	machine/cpu/execution_image.cpp
	machine/cpu/cpu_concat.cpp
	machine/cpu/cpu_table_join.cpp
	machine/cpu/cpu_close.cpp
	machine/cpu/cpu_table.cpp
	machine/cpu/cpu_builtins_leaf.cpp
	machine/cpu/thread.cpp
	machine/cpu/thread_record.cpp
	machine/cpu/call_state.cpp
	machine/cpu/closure.cpp
	machine/cpu/upvalue.cpp
	machine/cpu/gc_heap.cpp
	machine/cpu/global_bank.cpp
	machine/cpu/heap_allocator.cpp
	../common/dlmalloc/dlmalloc.c
	machine/cpu/lua_heap.cpp
	machine/cpu/table.cpp
	machine/cpu/numeral.cpp
	machine/cpu/value.cpp
	machine/execution_address_space.cpp
	spec/blua32/pow.cpp
	machine/devices/cartridge/card.cpp
	machine/devices/cartridge/controller.cpp
	machine/devices/cartridge/mailbox.cpp
	machine/devices/dma/controller.cpp
	machine/devices/dma/registers.cpp
	machine/devices/imgdec/controller.cpp
	machine/devices/device_status.cpp
	machine/devices/geometry/addressing.cpp
	machine/devices/geometry/xform2.cpp
	machine/devices/geometry/sat2.cpp
	machine/devices/geometry/overlap2d.cpp
	machine/devices/geometry/controller.cpp
	machine/devices/geometry/save_state.cpp
	machine/devices/input/controller.cpp
	machine/devices/input/output_port.cpp
	machine/devices/input/registers.cpp
	machine/devices/input/save_state.cpp
	machine/devices/system/controller.cpp
	machine/devices/system/debug_transmit.cpp
	machine/devices/audio/controller.cpp
	machine/devices/irq/controller.cpp
	machine/devices/irq/save_state.cpp
	machine/machine.cpp
	spec/bmsx/model.cpp
	machine/save_state.cpp
	machine/scheduler/device.cpp
	machine/runtime/runtime.cpp
	machine/runtime/history/history.cpp
	machine/runtime/history/input_journal.cpp
	machine/runtime/history/input_source.cpp
	machine/runtime/history/ram_history.cpp
	machine/runtime/machine_state.cpp
	machine/runtime/save_machine_state.cpp
	machine/runtime/save_state.cpp
	machine/runtime/save_state/codec.cpp
	machine/runtime/cpu_executor.cpp
	machine/runtime/frame/loop.cpp
	machine/scheduler/frame.cpp
	machine/runtime/timing/index.cpp
	machine/runtime/timing/state.cpp
	machine/runtime/timing/config.cpp
	machine/runtime/vblank.cpp
	machine/memory/memory.cpp
	machine/memory/mapped_page.cpp
	machine/devices/gx/gpu.cpp
	machine/devices/gx/gpu_pcrtc.cpp
	machine/devices/gx/gpu_command_timing.cpp
	machine/devices/gx/gpu_prepared_commands.cpp
	machine/devices/gx/vram_power_on.cpp
	machine/devices/gx/gte.cpp
	common/hash.cpp
	machine/cpu/string_pool.cpp
)


# Required for linking static library into shared library.
set_target_properties(bmsx_core PROPERTIES
	POSITION_INDEPENDENT_CODE ON
	OUTPUT_NAME "bmsx"
)

target_include_directories(bmsx_core PUBLIC
	${CMAKE_CURRENT_SOURCE_DIR}
	${CMAKE_CURRENT_SOURCE_DIR}/..
)

target_include_directories(bmsx_core SYSTEM PRIVATE ../../third_party/fast_float/include)
target_link_libraries(bmsx_core PUBLIC bmsx_binary_codec bmsx_number_format bmsx_blua32_spec)

if(BMSX_DIAGNOSTIC_GEO)
	if(NOT CMAKE_SYSTEM_NAME STREQUAL "Linux")
		message(FATAL_ERROR "BMSX_DIAGNOSTIC_GEO requires Linux thread CPU clocks")
	endif()
	target_compile_definitions(bmsx_core PUBLIC BMSX_DIAGNOSTIC_GEO=1)
endif()
if(BMSX_DIAGNOSTIC_CPU_SLICES)
	target_compile_definitions(bmsx_core PUBLIC BMSX_DIAGNOSTIC_CPU_SLICES=1)
endif()
if(BMSX_DIAGNOSTIC_CPU_TIMING)
	target_sources(bmsx_core PRIVATE machine/scheduler/diagnostic_cpu_timing.cpp)
	target_compile_definitions(bmsx_core PUBLIC BMSX_DIAGNOSTIC_CPU_TIMING=1)
endif()
if(BMSX_NATIVE_DECISION_MAP)
	target_compile_definitions(bmsx_core PUBLIC BMSX_NATIVE_DECISION_MAP=1)
	# The offline report quotes the guard expression that built this binary,
	# not whatever currently occupies that line in the working tree.
	file(GLOB decision_sources CONFIGURE_DEPENDS machine/cpu/jit/sljit/*.cpp machine/cpu/jit/sljit/*.h)
	foreach(source IN LISTS decision_sources)
		get_filename_component(name "${source}" NAME)
		configure_file("${source}" "native-decision-sources/${name}" COPYONLY)
	endforeach()
endif()
if(BMSX_NATIVE_EXIT_TRACE)
	target_compile_definitions(bmsx_core PUBLIC BMSX_NATIVE_EXIT_TRACE=1)
endif()
if(BMSX_NATIVE_GATE_PROFILE)
	target_compile_definitions(bmsx_core PUBLIC BMSX_NATIVE_GATE_PROFILE=1)
endif()

if(BMSX_ENABLE_NATIVE_BLOCKS OR BMSX_BUILD_TESTS)
	add_library(bmsx_sljit STATIC ../../third_party/sljit/sljit_src/sljitLir.c)
	set_target_properties(bmsx_sljit PROPERTIES POSITION_INDEPENDENT_CODE ON)
	target_include_directories(bmsx_sljit PUBLIC ../../third_party/sljit/sljit_src)
	target_compile_definitions(bmsx_sljit PUBLIC SLJIT_CONFIG_AUTO=1 SLJIT_VERBOSE=0
		SLJIT_DEBUG=$<IF:$<CONFIG:Debug>,1,0>)
endif()

if(BMSX_ENABLE_NATIVE_BLOCKS)
	target_sources(bmsx_core PRIVATE
		machine/cpu/jit/trace_source.cpp
		machine/cpu/jit/ir/string_range.cpp
		machine/cpu/jit/compile_image.cpp
		machine/cpu/jit/compile_source.cpp
		machine/cpu/jit/trace_hotcount.cpp
		machine/cpu/jit/trace_recording.cpp
		machine/cpu/jit/compiler.cpp
		machine/cpu/jit/source_discovery.cpp

		machine/cpu/jit/ir/dump.cpp
		machine/cpu/jit/ir/exit_planning.cpp
		machine/cpu/jit/ir/trace_progress.cpp
		machine/cpu/jit/ir/stack_extent.cpp
		machine/cpu/jit/ir/field_addresses.cpp
		machine/cpu/jit/ir/hash_refs.cpp
		machine/cpu/jit/ir/reference_values.cpp
		machine/cpu/jit/ir/array_refs.cpp
		machine/cpu/jit/ir/loop_bounds.cpp
		machine/cpu/jit/ir/region_fields.cpp
		machine/cpu/jit/ir/inline_frame.cpp
		machine/cpu/jit/ir/liveness.cpp
		machine/cpu/jit/ir/loop_values.cpp
		machine/cpu/jit/ir/loop_fields.cpp
		machine/cpu/jit/ir/loop_operands.cpp
		machine/cpu/jit/ir/loop_unroll.cpp
		machine/cpu/jit/ir/numeric_plan.cpp
		machine/cpu/jit/ir/record_fusion.cpp
		machine/cpu/jit/ir/region.cpp
		machine/cpu/jit/ir/translate.cpp
		machine/cpu/jit/ir/type_propagation.cpp
		machine/cpu/jit/ir/value_flow.cpp
		machine/cpu/jit/ir/memory_values.cpp

		machine/cpu/jit/sljit/builtin_call.cpp
		machine/cpu/jit/sljit/comparison.cpp
		machine/cpu/jit/sljit/string_range.cpp
		machine/cpu/jit/sljit/context.cpp
		machine/cpu/jit/sljit/control.cpp
		machine/cpu/jit/sljit/entry_layout.cpp
		machine/cpu/jit/sljit/edges.cpp
		machine/cpu/jit/sljit/gate.cpp
		machine/cpu/jit/sljit/gc_barrier.cpp
		machine/cpu/jit/sljit/inline_call.cpp
		machine/cpu/jit/sljit/fixed_call_gate.cpp
		machine/cpu/jit/sljit/return_gate.cpp
		machine/cpu/jit/sljit/length.cpp
		machine/cpu/jit/sljit/table_allocation.cpp
		machine/cpu/jit/sljit/lowering.cpp
		machine/cpu/jit/sljit/memory.cpp
		machine/cpu/jit/sljit/numeric.cpp
		machine/cpu/jit/sljit/numeric_for.cpp
		machine/cpu/jit/sljit/register_cache.cpp
		machine/cpu/jit/sljit/slot_recovery.cpp
		machine/cpu/jit/sljit/snapshot.cpp
		machine/cpu/jit/sljit/recovery.cpp
		machine/cpu/jit/sljit/parent_snapshot.cpp
		machine/cpu/jit/sljit/side_entry.cpp
		machine/cpu/jit/sljit/prototype.cpp
		machine/cpu/jit/sljit/table.cpp
		machine/cpu/jit/sljit/loop_bounds.cpp
		machine/cpu/jit/sljit/loop_fields.cpp
		machine/cpu/jit/sljit/table_access.cpp
		machine/cpu/jit/sljit/hash_index.cpp

		machine/cpu/jit/runtime/block.cpp
		machine/cpu/jit/runtime/code_cache.cpp
		machine/cpu/jit/runtime/closure_call.cpp
		machine/cpu/jit/runtime/trace_constants.cpp
		machine/cpu/jit/runtime/execution.cpp
		machine/cpu/jit/runtime/dispatch.cpp
		machine/cpu/jit/runtime/feedback.cpp
		machine/cpu/jit/runtime/numeric_kernel.cpp
		machine/cpu/jit/runtime/publication.cpp
		machine/cpu/jit/runtime/return.cpp
	)
	target_compile_definitions(bmsx_core PUBLIC BMSX_ENABLE_NATIVE_BLOCKS=1)
	target_link_libraries(bmsx_core PRIVATE bmsx_sljit)
	if(BMSX_NATIVE_PERF_MAP OR BMSX_NATIVE_COMPILER_WORKER)
		find_package(Threads REQUIRED)
		target_link_libraries(bmsx_core PRIVATE Threads::Threads)
	endif()
	if(BMSX_NATIVE_PERF_MAP)
		target_sources(bmsx_core PRIVATE machine/cpu/jit/runtime/perf_map.cpp)
		target_compile_definitions(bmsx_core PUBLIC BMSX_NATIVE_PERF_MAP=1)
	endif()
	if(BMSX_NATIVE_IR_TRACE)
		target_compile_definitions(bmsx_core PRIVATE BMSX_NATIVE_IR_TRACE=1)
	endif()
	if(BMSX_NATIVE_COMPILER_WORKER)
		target_sources(bmsx_core PRIVATE machine/cpu/jit/worker.cpp)
		target_compile_definitions(bmsx_core PUBLIC BMSX_NATIVE_COMPILER_WORKER=1)
	endif()
endif()

# Machine arithmetic must not depend on the host's FMA support. PUBLIC also
# applies the contract to inline machine code compiled by consumers.
if(MSVC)
	target_compile_options(bmsx_core PUBLIC /fp:strict)
elseif(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
	target_compile_options(bmsx_core PUBLIC -fno-fast-math -ffp-contract=off)
endif()

# ======================================================================# Native host support (static)
# ======================================================================
set(SCALABLE_FONT_PIXELS "${CMAKE_CURRENT_BINARY_DIR}/generated/render/host_overlay/scalable_font_pixels.h")
add_custom_command(OUTPUT "${SCALABLE_FONT_PIXELS}"
	COMMAND ${CMAKE_COMMAND}
		-DINPUT=${CMAKE_CURRENT_SOURCE_DIR}/../../hosts/fonts/jetbrains_mono/scalable_font.rgba
		-DOUTPUT=${SCALABLE_FONT_PIXELS} -DSYMBOL=SCALABLE_FONT_PIXELS
		-P ${CMAKE_CURRENT_SOURCE_DIR}/cmake/embed_bytes.cmake
	DEPENDS ${CMAKE_CURRENT_SOURCE_DIR}/../../hosts/fonts/jetbrains_mono/scalable_font.rgba
		${CMAKE_CURRENT_SOURCE_DIR}/cmake/embed_bytes.cmake
	VERBATIM
)

add_library(bmsx_host_support STATIC
	${SCALABLE_FONT_PIXELS}
	common/vector.cpp
	common/byte_hex_string.cpp
	common/mmap_file.cpp
	audio/output_resampler.cpp
	render/shared/software_pixels.cpp
	render/backend/backend.cpp
	render/backend/software/gx_gpu.cpp
	render/backend/software/gx_gpu_execution.cpp
	render/backend/software/gx_gpu_commands.cpp
	render/backend/software/gx_gpu_rasterizer.cpp
	render/backend/software/gx_gpu_scanout.cpp
	render/backend/software/gx_gpu_scanout_palette.cpp
	render/backend/software/gx_gpu_vram.cpp
	render/backend/frame_uniforms.cpp
	render/backend/pass/library.cpp
	render/graph/graph.cpp
	render/host_overlay/atlas.cpp
	render/host_overlay/atlas.generated.cpp
	render/host_overlay/scalable_font.cpp
	render/host_overlay/scalable_font.generated.cpp
	render/host_overlay/pipeline.cpp
	render/host_overlay/overlay_queue.cpp
	render/host_overlay/software/renderer.cpp
	render/host_overlay/software/glyph.cpp
	render/host_overlay/gles2/pipeline.cpp
	render/post/crt/software/pipeline.cpp
	render/post/crt/noise.cpp
	render/post/crt/software/crt_processor.cpp
	render/post/device_quantize/lut.cpp
	render/post/device_quantize/software/pipeline.cpp
	render/shared/bitmap_font.cpp
	render/shared/bmsx_font.cpp
	render/video_presenter.cpp
)

set_target_properties(bmsx_host_support PROPERTIES
	POSITION_INDEPENDENT_CODE ON
)

target_include_directories(bmsx_host_support PUBLIC
	${CMAKE_CURRENT_SOURCE_DIR}
	${CMAKE_CURRENT_SOURCE_DIR}/..
	${CMAKE_CURRENT_BINARY_DIR}/generated
)

target_compile_definitions(bmsx_host_support PUBLIC
	BMSX_ENABLE_GLES2=$<BOOL:${BMSX_ENABLE_GLES2}>
)

target_link_libraries(bmsx_host_support PUBLIC bmsx_core)

if(BMSX_ENABLE_GLES2)
	target_sources(bmsx_host_support PRIVATE
		render/backend/gles2/backend.cpp
		render/backend/gles2/draw_state.cpp
		render/backend/gles2/fullscreen_quad.cpp
		render/backend/gles2/gx_gpu_textured_program.cpp
		render/backend/gles2/gx_gpu_primitive_program.cpp
		render/backend/gles2/gx_gpu_draw_targets.cpp
		render/backend/gles2/texture_copy.cpp
		render/post/crt/gles2/pipeline.cpp
		render/post/device_quantize/gles2/pipeline.cpp
	)
	if(BMSX_GLES2_SOFTWARE_GX)
		target_sources(bmsx_host_support PRIVATE render/backend/gles2/software_gx_gpu.cpp)
		target_compile_definitions(bmsx_host_support PUBLIC BMSX_GLES2_SOFTWARE_GX=1)
	else()
		target_sources(bmsx_host_support PRIVATE render/backend/gles2/gx_gpu.cpp)
	endif()
	find_library(GLESV2_LIBRARY GLESv2 REQUIRED)
	target_link_libraries(bmsx_host_support PUBLIC ${GLESV2_LIBRARY})
	if(UNIX AND NOT APPLE)
		target_link_libraries(bmsx_host_support PUBLIC dl)
	endif()
endif()

# ======================================================================# ROM and BLua32 source diagnostics tooling
# ======================================================================
if(BMSX_BUILD_LIBRETRO OR BMSX_BUILD_TESTS)
	add_library(bmsx_rom_tooling STATIC
		rompack/tokens.cpp
		rompack/toc.cpp
		rompack/tooling/toc_encode.cpp
	)

	set_target_properties(bmsx_rom_tooling PROPERTIES
		POSITION_INDEPENDENT_CODE ON
	)

	target_link_libraries(bmsx_rom_tooling PUBLIC
		bmsx_binary_codec
		bmsx_rom_image
	)

	add_library(bmsx_blua32_tooling STATIC
		rompack/tooling/blua32_image.cpp
		rompack/tooling/blua32_symbols.cpp
		rompack/tooling/blua32_symbols_codec.cpp
		rompack/tooling/blua32_media.cpp
		rompack/tooling/opcode_metadata.cpp
		rompack/tooling/source_text.cpp
		rompack/tooling/disassembler.cpp
	)

	set_target_properties(bmsx_blua32_tooling PROPERTIES
		POSITION_INDEPENDENT_CODE ON
	)

	target_link_libraries(bmsx_blua32_tooling PUBLIC bmsx_rom_tooling bmsx_number_format bmsx_blua32_spec)
endif()

# ======================================================================# Libretro core (shared library)
# ======================================================================
set(BMSX_LIBRETRO_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../hosts/libretro")
set(BMSX_LIBRETRO_HOST_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../../hosts/libretro_host")
set(BMSX_LIBRETRO_CORE_SOURCES
	${BMSX_LIBRETRO_DIR}/audio_output.cpp
	${BMSX_LIBRETRO_DIR}/cartridge_media.cpp
	${BMSX_LIBRETRO_DIR}/content.cpp
	${BMSX_LIBRETRO_DIR}/host_frame.cpp
	${BMSX_LIBRETRO_DIR}/host_keyboard_interaction.cpp
	${BMSX_LIBRETRO_DIR}/host_on_screen_keyboard.cpp
	${BMSX_LIBRETRO_DIR}/on_screen_keyboard.cpp
	${BMSX_LIBRETRO_DIR}/host_overlay_menu.cpp
	${BMSX_LIBRETRO_DIR}/input.cpp
	${BMSX_LIBRETRO_DIR}/ui_input.cpp
	${BMSX_LIBRETRO_DIR}/button_repeat.cpp
	${BMSX_LIBRETRO_DIR}/libretro_state.cpp
	${BMSX_LIBRETRO_DIR}/mem_snapshot.cpp
	${BMSX_LIBRETRO_DIR}/presentation_state.cpp
	${BMSX_LIBRETRO_DIR}/runtime_error.cpp
	${BMSX_LIBRETRO_DIR}/rewind.cpp
	${BMSX_LIBRETRO_DIR}/rewind_timeline.cpp
	${BMSX_LIBRETRO_DIR}/host_shortcuts.c
	${BMSX_LIBRETRO_DIR}/video_output.cpp
)
if(BMSX_NATIVE_GATE_PROFILE)
	list(APPEND BMSX_LIBRETRO_CORE_SOURCES ${BMSX_LIBRETRO_DIR}/native_gate_profile.cpp)
endif()

if(BMSX_ENABLE_GLES2)
	list(APPEND BMSX_LIBRETRO_CORE_SOURCES ${BMSX_LIBRETRO_DIR}/gles_frame_worker.cpp)
	find_package(Threads REQUIRED)
	target_link_libraries(bmsx_host_support PUBLIC Threads::Threads)
endif()

if(BMSX_BUILD_LIBRETRO)
	add_library(bmsx_libretro SHARED
		${BMSX_LIBRETRO_CORE_SOURCES}
		${BMSX_LIBRETRO_DIR}/entry.cpp
	)

	target_link_libraries(bmsx_libretro PRIVATE bmsx_host_support bmsx_blua32_tooling)
	if(UNIX AND NOT APPLE AND CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
		target_link_options(bmsx_libretro PRIVATE
			"-Wl,--no-undefined"
			"-Wl,--version-script=${BMSX_LIBRETRO_DIR}/libretro.map"
		)
		set_target_properties(bmsx_libretro PROPERTIES
			LINK_DEPENDS "${BMSX_LIBRETRO_DIR}/libretro.map"
		)
	endif()
	if(BMSX_SNESMINI_TARGET)
		target_compile_definitions(bmsx_libretro PRIVATE BMSX_PLATFORM_SNESMINI=1)
		target_link_options(bmsx_libretro PRIVATE
			-static-libstdc++
			-static-libgcc
		)
	endif()
	# Libretro naming convention
	set_target_properties(bmsx_libretro PROPERTIES
		PREFIX ""
		OUTPUT_NAME "libretro_bmsx"
	)

	# Platform-specific extensions
	if(WIN32)
		set_target_properties(bmsx_libretro PROPERTIES SUFFIX ".dll")
	elseif(APPLE)
		set_target_properties(bmsx_libretro PROPERTIES SUFFIX ".dylib")
	else()
		set_target_properties(bmsx_libretro PROPERTIES SUFFIX ".so")
	endif()

	# Libretro header
	target_include_directories(bmsx_libretro PRIVATE
		${BMSX_LIBRETRO_DIR}
	)

endif()

# ======================================================================# Libretro host executable (Linux)
# ======================================================================
if(BMSX_BUILD_LIBRETRO_HOST)
	if(NOT UNIX OR APPLE)
		message(FATAL_ERROR "BMSX_BUILD_LIBRETRO_HOST is supported only on Linux-like UNIX platforms.")
	endif()
	if(NOT BMSX_ENABLE_ZLIB)
		message(FATAL_ERROR "BMSX_BUILD_LIBRETRO_HOST requires BMSX_ENABLE_ZLIB for PNG screenshot output.")
	endif()
	if(BMSX_SNESMINI_TARGET)
		add_executable(bmsx_snesmini_input
			${CMAKE_CURRENT_SOURCE_DIR}/../../scripts/snesmini/input_proxy.c
			${CMAKE_CURRENT_SOURCE_DIR}/../../scripts/snesmini/input_merge.c
			${BMSX_LIBRETRO_HOST_DIR}/keyboard_input.c
		)
		target_include_directories(bmsx_snesmini_input PRIVATE ${BMSX_LIBRETRO_HOST_DIR} ${BMSX_LIBRETRO_DIR})
	endif()

	add_executable(bmsx_libretro_host
		${BMSX_LIBRETRO_HOST_DIR}/main.c
		${BMSX_LIBRETRO_HOST_DIR}/clover.c
		${BMSX_LIBRETRO_HOST_DIR}/audio_output.c
		${BMSX_LIBRETRO_HOST_DIR}/audio_queue.c
		${BMSX_LIBRETRO_HOST_DIR}/core_options.c
		${BMSX_LIBRETRO_HOST_DIR}/core_session.c
		${BMSX_LIBRETRO_HOST_DIR}/frame_pacer.c
		${BMSX_LIBRETRO_HOST_DIR}/frame_timing.c
		${BMSX_LIBRETRO_HOST_DIR}/native_compilation_profile.c
		${BMSX_LIBRETRO_HOST_DIR}/execution_profile.c
		${BMSX_LIBRETRO_HOST_DIR}/host_fatal.c
		${BMSX_LIBRETRO_HOST_DIR}/host_control.c
		${BMSX_LIBRETRO_HOST_DIR}/control_transport.c
		${BMSX_LIBRETRO_HOST_DIR}/input_devices.c
		${BMSX_LIBRETRO_HOST_DIR}/input_timeline.c
		${BMSX_LIBRETRO_HOST_DIR}/keyboard_input.c
		${BMSX_LIBRETRO_HOST_DIR}/screenshot.c
		${BMSX_LIBRETRO_HOST_DIR}/software_frame_blitter.c
		${BMSX_LIBRETRO_HOST_DIR}/video_context.c
		${BMSX_LIBRETRO_HOST_DIR}/video_presenter.c
		${CMAKE_CURRENT_SOURCE_DIR}/../../third_party/cjson/cJSON.c
	)

	target_link_libraries(bmsx_libretro_host PRIVATE dl rt pthread m ZLIB::ZLIB)
	target_include_directories(bmsx_libretro_host PRIVATE
		${BMSX_LIBRETRO_DIR}
		${CMAKE_CURRENT_SOURCE_DIR}/../../third_party/cjson
	)

	if(BMSX_SNESMINI_TARGET)
		target_compile_definitions(bmsx_libretro_host PRIVATE BMSX_LIBRETRO_HOST_SNESMINI=1)
	endif()

	if(NOT CMAKE_CROSSCOMPILING)
		find_package(SDL2 REQUIRED CONFIG)
		target_compile_definitions(bmsx_libretro_host PRIVATE BMSX_LIBRETRO_HOST_SDL=1)
		target_link_libraries(bmsx_libretro_host PRIVATE SDL2::SDL2)
	endif()
endif()

# ======================================================================# SDL standalone (for debugging) - TODO: implement
# ======================================================================
if(BMSX_BUILD_SDL)
	message(WARNING "SDL platform not yet implemented")
	# find_package(SDL2 REQUIRED)
	# add_executable(bmsx_sdl ...)
endif()

# ======================================================================# Tests
# ======================================================================
if(BMSX_BUILD_TESTS)
	enable_testing()
	if(CMAKE_SYSTEM_NAME STREQUAL "Linux")
		add_executable(bmsx_snesmini_input_merge_tests
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/snesmini_input_merge_test.c
			${CMAKE_CURRENT_SOURCE_DIR}/../../scripts/snesmini/input_merge.c
		)
		target_include_directories(bmsx_snesmini_input_merge_tests PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/../../scripts/snesmini)
		add_test(NAME bmsx_snesmini_input_merge_tests COMMAND bmsx_snesmini_input_merge_tests)
		add_executable(bmsx_snesmini_input_proxy_tests
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/snesmini_input_proxy_test.c
			${CMAKE_CURRENT_SOURCE_DIR}/../../scripts/snesmini/input_merge.c
			${BMSX_LIBRETRO_HOST_DIR}/keyboard_input.c
		)
		target_include_directories(bmsx_snesmini_input_proxy_tests PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/../../scripts/snesmini ${BMSX_LIBRETRO_HOST_DIR} ${BMSX_LIBRETRO_DIR})
		add_test(NAME bmsx_snesmini_input_proxy_tests COMMAND bmsx_snesmini_input_proxy_tests)
		set_tests_properties(bmsx_snesmini_input_proxy_tests PROPERTIES TIMEOUT 10)
	endif()
	add_executable(bmsx_gx_gpu_dirty_regions_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/gx_gpu_dirty_regions_test.cpp)
	target_include_directories(bmsx_gx_gpu_dirty_regions_tests PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
	add_test(NAME bmsx_gx_gpu_dirty_regions_tests COMMAND bmsx_gx_gpu_dirty_regions_tests)
	add_executable(bmsx_heap_allocator_conformance_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/heap_allocator_conformance_runner.cpp)
	target_link_libraries(bmsx_heap_allocator_conformance_runner PRIVATE bmsx_core)
	if(BMSX_SNESMINI_TARGET)
		target_link_options(bmsx_heap_allocator_conformance_runner PRIVATE -static-libstdc++ -static-libgcc)
	endif()
	add_executable(bmsx_pow_conformance_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/pow_conformance_runner.cpp)
	target_link_libraries(bmsx_pow_conformance_runner PRIVATE bmsx_core)
	if(BMSX_SNESMINI_TARGET)
		target_link_options(bmsx_pow_conformance_runner PRIVATE -static-libstdc++ -static-libgcc)
	endif()
	add_executable(bmsx_geometry_conformance_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/geometry_conformance_runner.cpp)
	target_link_libraries(bmsx_geometry_conformance_runner PRIVATE bmsx_core)
	if(BMSX_SNESMINI_TARGET)
		target_link_options(bmsx_geometry_conformance_runner PRIVATE -static-libstdc++ -static-libgcc)
	endif()
	add_executable(bmsx_geometry_steps_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/geometry_steps_test.cpp)
	target_link_libraries(bmsx_geometry_steps_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_geometry_steps_tests COMMAND bmsx_geometry_steps_tests)
	add_executable(bmsx_geometry_xform_intervals_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/geometry_xform_intervals_test.cpp)
	target_link_libraries(bmsx_geometry_xform_intervals_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_geometry_xform_intervals_tests COMMAND bmsx_geometry_xform_intervals_tests)
	add_executable(bmsx_geometry_sat_intervals_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/geometry_sat_intervals_test.cpp)
	target_link_libraries(bmsx_geometry_sat_intervals_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_geometry_sat_intervals_tests COMMAND bmsx_geometry_sat_intervals_tests)
	add_executable(bmsx_native_register_cache_tests
		../../tests/cpp/native_register_cache_test.cpp
		machine/cpu/jit/sljit/register_cache.cpp
		machine/cpu/jit/sljit/slot_recovery.cpp
		machine/cpu/jit/sljit/snapshot.cpp
		machine/cpu/jit/sljit/recovery.cpp
		machine/cpu/jit/sljit/parent_snapshot.cpp
		machine/memory/mapped_page.cpp)
	target_include_directories(bmsx_native_register_cache_tests PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
	target_link_libraries(bmsx_native_register_cache_tests PRIVATE bmsx_sljit)
	add_test(NAME bmsx_native_register_cache_tests COMMAND bmsx_native_register_cache_tests)

	add_library(bmsx_test_rom OBJECT ../../tests/cpp/support/blua32_test_rom.cpp)
	target_link_libraries(bmsx_test_rom PRIVATE bmsx_core)
	set(BMSX_TEST_ROM_OBJECTS $<TARGET_OBJECTS:bmsx_test_rom>)
	add_executable(bmsx_heap_floor_tests ${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/heap_floor_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_heap_floor_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_heap_floor_tests COMMAND bmsx_heap_floor_tests)

	add_executable(bmsx_libretro_host_frame_pacer_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_frame_pacer_test.c
		${BMSX_LIBRETRO_HOST_DIR}/frame_pacer.c
	)
	target_include_directories(bmsx_libretro_host_frame_pacer_tests PRIVATE ${BMSX_LIBRETRO_HOST_DIR})
	add_test(NAME bmsx_libretro_host_frame_pacer_tests COMMAND bmsx_libretro_host_frame_pacer_tests)

	add_executable(bmsx_libretro_host_frame_timing_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_frame_timing_test.c
		${BMSX_LIBRETRO_HOST_DIR}/frame_timing.c
		${BMSX_LIBRETRO_HOST_DIR}/native_compilation_profile.c
		${BMSX_LIBRETRO_HOST_DIR}/execution_profile.c
	)
	target_include_directories(bmsx_libretro_host_frame_timing_tests PRIVATE
		${BMSX_LIBRETRO_HOST_DIR}
		${BMSX_LIBRETRO_DIR}
	)
	add_test(NAME bmsx_libretro_host_frame_timing_tests COMMAND bmsx_libretro_host_frame_timing_tests)

	add_executable(bmsx_libretro_host_core_options_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_core_options_test.c
		${BMSX_LIBRETRO_HOST_DIR}/core_options.c
	)
	target_include_directories(bmsx_libretro_host_core_options_tests PRIVATE
		${BMSX_LIBRETRO_HOST_DIR}
		${BMSX_LIBRETRO_DIR}
	)
	add_test(NAME bmsx_libretro_host_core_options_tests COMMAND bmsx_libretro_host_core_options_tests)

	add_executable(bmsx_libretro_host_shortcuts_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_shortcuts_test.c
		${BMSX_LIBRETRO_DIR}/host_shortcuts.c
	)
	target_include_directories(bmsx_libretro_host_shortcuts_tests PRIVATE
		${BMSX_LIBRETRO_DIR}
	)
	add_test(NAME bmsx_libretro_host_shortcuts_tests COMMAND bmsx_libretro_host_shortcuts_tests)

	add_executable(bmsx_libretro_host_software_frame_blitter_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_software_frame_blitter_test.c
		${BMSX_LIBRETRO_HOST_DIR}/host_fatal.c
		${BMSX_LIBRETRO_HOST_DIR}/software_frame_blitter.c
	)
	target_include_directories(bmsx_libretro_host_software_frame_blitter_tests PRIVATE
		${BMSX_LIBRETRO_HOST_DIR}
	)
	add_test(
		NAME bmsx_libretro_host_software_frame_blitter_tests
		COMMAND bmsx_libretro_host_software_frame_blitter_tests
	)

	if(UNIX AND NOT APPLE)
		if(BMSX_ENABLE_GLES2 OR BMSX_BUILD_LIBRETRO_HOST)
			foreach(platform IN ITEMS fbdev snesmini)
				add_executable(bmsx_libretro_host_video_context_${platform}_tests
					${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_video_context_test.c
					${BMSX_LIBRETRO_HOST_DIR}/video_context.c
					${BMSX_LIBRETRO_HOST_DIR}/host_fatal.c
				)
				target_include_directories(bmsx_libretro_host_video_context_${platform}_tests PRIVATE ${BMSX_LIBRETRO_HOST_DIR})
				target_link_libraries(bmsx_libretro_host_video_context_${platform}_tests PRIVATE dl)
				target_link_options(bmsx_libretro_host_video_context_${platform}_tests PRIVATE
					LINKER:--wrap=open LINKER:--wrap=ioctl LINKER:--wrap=close LINKER:--wrap=mmap LINKER:--wrap=munmap)
				if(platform STREQUAL "snesmini")
					target_compile_definitions(bmsx_libretro_host_video_context_${platform}_tests PRIVATE BMSX_LIBRETRO_HOST_SNESMINI=1)
				endif()
				add_test(NAME bmsx_libretro_host_video_context_${platform}_tests COMMAND bmsx_libretro_host_video_context_${platform}_tests)
			endforeach()

			add_executable(bmsx_libretro_host_input_timeline_tests
				${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_input_timeline_test.c
				${BMSX_LIBRETRO_HOST_DIR}/input_timeline.c
				${BMSX_LIBRETRO_HOST_DIR}/keyboard_input.c
				${BMSX_LIBRETRO_HOST_DIR}/video_presenter.c
				${BMSX_LIBRETRO_HOST_DIR}/software_frame_blitter.c
				${BMSX_LIBRETRO_HOST_DIR}/host_fatal.c
			)
			target_include_directories(bmsx_libretro_host_input_timeline_tests PRIVATE ${BMSX_LIBRETRO_HOST_DIR} ${BMSX_LIBRETRO_DIR})
			target_link_libraries(bmsx_libretro_host_input_timeline_tests PRIVATE m)
			add_test(NAME bmsx_libretro_host_input_timeline_tests COMMAND bmsx_libretro_host_input_timeline_tests)
		endif()
		if(BMSX_BUILD_LIBRETRO_HOST AND NOT CMAKE_CROSSCOMPILING)
			add_executable(bmsx_libretro_host_input_devices_tests
				${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_input_devices_test.c
				${BMSX_LIBRETRO_DIR}/host_shortcuts.c
				${BMSX_LIBRETRO_HOST_DIR}/keyboard_input.c
				${BMSX_LIBRETRO_HOST_DIR}/host_fatal.c
			)
			target_compile_definitions(bmsx_libretro_host_input_devices_tests PRIVATE BMSX_LIBRETRO_HOST_SDL=1)
			target_include_directories(bmsx_libretro_host_input_devices_tests PRIVATE ${BMSX_LIBRETRO_HOST_DIR} ${BMSX_LIBRETRO_DIR})
			target_link_libraries(bmsx_libretro_host_input_devices_tests PRIVATE SDL2::SDL2)
			add_test(NAME bmsx_libretro_host_input_devices_tests COMMAND bmsx_libretro_host_input_devices_tests)

			add_executable(bmsx_libretro_host_sdl_ports_tests
				${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_sdl_ports_test.c
				${BMSX_LIBRETRO_HOST_DIR}/input_devices.c
				${BMSX_LIBRETRO_HOST_DIR}/keyboard_input.c
				${BMSX_LIBRETRO_HOST_DIR}/host_fatal.c
			)
			target_compile_definitions(bmsx_libretro_host_sdl_ports_tests PRIVATE BMSX_LIBRETRO_HOST_SDL=1)
			target_include_directories(bmsx_libretro_host_sdl_ports_tests PRIVATE ${BMSX_LIBRETRO_HOST_DIR} ${BMSX_LIBRETRO_DIR})
			target_link_libraries(bmsx_libretro_host_sdl_ports_tests PRIVATE SDL2::SDL2)
			add_test(NAME bmsx_libretro_host_sdl_ports_tests COMMAND bmsx_libretro_host_sdl_ports_tests)

			find_package(Python3 REQUIRED COMPONENTS Interpreter)
			add_library(bmsx_libretro_host_signal_test_core SHARED
				${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_signal_core.c)
			target_include_directories(bmsx_libretro_host_signal_test_core PRIVATE ${BMSX_LIBRETRO_DIR})
			add_library(bmsx_libretro_host_cpu_clock_fixture SHARED
				${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_cpu_clock_fixture.c)
			target_link_libraries(bmsx_libretro_host_cpu_clock_fixture PRIVATE dl)
			add_test(NAME bmsx_libretro_host_cpu_timing_tests
				COMMAND ${Python3_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/../../tests/platform/libretro_host_cpu_timing_test.py
					$<TARGET_FILE:bmsx_libretro_host> $<TARGET_FILE:bmsx_libretro_host_signal_test_core>
					$<TARGET_FILE:bmsx_libretro_host_cpu_clock_fixture>)
			add_test(NAME bmsx_libretro_host_signals_tests
				COMMAND ${Python3_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/../../tests/platform/libretro_host_signals_test.py
					$<TARGET_FILE:bmsx_libretro_host> $<TARGET_FILE:bmsx_libretro_host_signal_test_core>)
			add_test(NAME bmsx_libretro_host_execution_profile_tests
				COMMAND ${Python3_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/../../tests/platform/libretro_host_execution_profile_test.py
					$<TARGET_FILE:bmsx_libretro_host> $<TARGET_FILE:bmsx_libretro_host_signal_test_core>)
			add_test(NAME bmsx_libretro_host_guest_timing_tests
				COMMAND ${Python3_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/../../tests/platform/libretro_host_guest_timing_test.py
					$<TARGET_FILE:bmsx_libretro_host> $<TARGET_FILE:bmsx_libretro_host_signal_test_core>)
			add_library(bmsx_libretro_host_clover_test_core SHARED
				${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_clover_core.c)
			target_include_directories(bmsx_libretro_host_clover_test_core PRIVATE ${BMSX_LIBRETRO_DIR})
			add_test(NAME bmsx_libretro_host_clover_tests
				COMMAND ${Python3_EXECUTABLE} ${CMAKE_CURRENT_SOURCE_DIR}/../../tests/platform/libretro_host_clover_test.py
					$<TARGET_FILE:bmsx_libretro_host> $<TARGET_FILE:bmsx_libretro_host_clover_test_core>)
		endif()
		add_executable(bmsx_libretro_host_audio_queue_tests
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_audio_queue_test.c
			${BMSX_LIBRETRO_HOST_DIR}/audio_queue.c
		)
		target_include_directories(bmsx_libretro_host_audio_queue_tests PRIVATE ${BMSX_LIBRETRO_HOST_DIR})
		target_link_libraries(bmsx_libretro_host_audio_queue_tests PRIVATE pthread)
		add_test(NAME bmsx_libretro_host_audio_queue_tests COMMAND bmsx_libretro_host_audio_queue_tests)
		if(CMAKE_SYSTEM_NAME STREQUAL "Linux")
			add_executable(bmsx_libretro_host_audio_output_tests
				${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_host_audio_output_test.c
				${BMSX_LIBRETRO_HOST_DIR}/audio_output.c
				${BMSX_LIBRETRO_HOST_DIR}/audio_queue.c
				${BMSX_LIBRETRO_HOST_DIR}/host_fatal.c
			)
			target_include_directories(bmsx_libretro_host_audio_output_tests PRIVATE ${BMSX_LIBRETRO_HOST_DIR})
			target_link_libraries(bmsx_libretro_host_audio_output_tests PRIVATE pthread)
			target_link_options(bmsx_libretro_host_audio_output_tests PRIVATE
				-Wl,--wrap=open -Wl,--wrap=ioctl -Wl,--wrap=close -Wl,--wrap=pthread_setschedparam)
			add_test(NAME bmsx_libretro_host_audio_output_tests COMMAND bmsx_libretro_host_audio_output_tests)
		endif()
	endif()
	add_executable(bmsx_gx_gte_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/gx_gte_test.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_gx_gte_tests PRIVATE bmsx_core bmsx_rom_tooling)
	add_test(NAME bmsx_gx_gte_tests COMMAND bmsx_gx_gte_tests)

	add_executable(bmsx_gx_gpu_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/gx_gpu_test.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_gx_gpu_tests PRIVATE bmsx_host_support bmsx_rom_tooling)
	add_test(NAME bmsx_gx_gpu_tests COMMAND bmsx_gx_gpu_tests)

	add_executable(bmsx_device_quantize_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/device_quantize_test.cpp
	)
	target_link_libraries(bmsx_device_quantize_tests PRIVATE bmsx_host_support)
	add_test(NAME bmsx_device_quantize_tests COMMAND bmsx_device_quantize_tests)

	add_executable(bmsx_host_system_atlas_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/host_system_atlas_test.cpp
	)
	target_link_libraries(bmsx_host_system_atlas_tests PRIVATE bmsx_host_support)
	add_test(NAME bmsx_host_system_atlas_tests COMMAND bmsx_host_system_atlas_tests)

	add_executable(bmsx_host_overlay_clip_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/host_overlay_clip_test.cpp
	)
	target_link_libraries(bmsx_host_overlay_clip_tests PRIVATE bmsx_host_support)
	add_test(NAME bmsx_host_overlay_clip_tests COMMAND bmsx_host_overlay_clip_tests)

	add_executable(bmsx_gx_gpu_span_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/gx_gpu_span_test.cpp
	)
	target_link_libraries(bmsx_gx_gpu_span_tests PRIVATE bmsx_host_support)
	add_test(NAME bmsx_gx_gpu_span_tests COMMAND bmsx_gx_gpu_span_tests)

	add_executable(bmsx_video_presenter_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/video_presenter_test.cpp
	)
	target_link_libraries(bmsx_video_presenter_tests PRIVATE bmsx_host_support)
	add_test(NAME bmsx_video_presenter_tests COMMAND bmsx_video_presenter_tests)

	add_executable(bmsx_software_pixels_tests ${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/software_pixels_test.cpp)
	target_link_libraries(bmsx_software_pixels_tests PRIVATE bmsx_host_support)
	add_test(NAME bmsx_software_pixels_tests COMMAND bmsx_software_pixels_tests)

	add_executable(bmsx_crt_software_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/crt_software_test.cpp
	)
	target_link_libraries(bmsx_crt_software_tests PRIVATE bmsx_host_support)
	add_test(NAME bmsx_crt_software_tests COMMAND bmsx_crt_software_tests)

	if(UNIX AND NOT APPLE AND BMSX_ENABLE_GLES2)
		add_executable(bmsx_gles2_draw_state_tests
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/gles2_draw_state_test.cpp
			render/backend/gles2/draw_state.cpp)
		target_include_directories(bmsx_gles2_draw_state_tests PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
		add_test(NAME bmsx_gles2_draw_state_tests COMMAND bmsx_gles2_draw_state_tests)
	endif()

	if(UNIX AND NOT APPLE AND BMSX_ENABLE_GLES2)
		find_library(BMSX_TEST_EGL_LIBRARY EGL REQUIRED)
		add_executable(bmsx_runtime_execution_benchmark
			../../tests/cpp/runtime_execution_benchmark.cpp
			${BMSX_LIBRETRO_DIR}/cartridge_media.cpp
			${BMSX_LIBRETRO_DIR}/presentation_state.cpp)
		target_include_directories(bmsx_runtime_execution_benchmark PRIVATE ${BMSX_LIBRETRO_DIR})
		target_link_libraries(bmsx_runtime_execution_benchmark PRIVATE bmsx_host_support bmsx_rom_image ${BMSX_TEST_EGL_LIBRARY})
		configure_file("${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/support/gx_gpu_words_shader.h.in"
			"${CMAKE_CURRENT_BINARY_DIR}/generated/tests/gx_gpu_words_shader.h" @ONLY)
		add_executable(bmsx_gles2_gx_words_tests
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/gles2_gx_words_test.cpp
			${BMSX_LIBRETRO_HOST_DIR}/video_context.c
			${BMSX_LIBRETRO_HOST_DIR}/host_fatal.c)
		target_include_directories(bmsx_gles2_gx_words_tests PRIVATE
			${CMAKE_CURRENT_BINARY_DIR}/generated/tests ${BMSX_LIBRETRO_HOST_DIR})
		target_link_libraries(bmsx_gles2_gx_words_tests PRIVATE bmsx_host_support ${BMSX_TEST_EGL_LIBRARY} dl)
		if(BMSX_SNESMINI_TARGET)
			target_link_options(bmsx_gles2_gx_words_tests PRIVATE -static-libstdc++ -static-libgcc)
		endif()
		add_test(NAME bmsx_gles2_gx_words_tests COMMAND bmsx_gles2_gx_words_tests)
		# Opt-in architecture probe: candidate mismatches are experimental results,
		# not permission to change the installed renderer or relax normal tests.
		add_executable(bmsx_gles2_vram_experiment
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/gles2_vram_format_experiment.cpp
			${BMSX_LIBRETRO_HOST_DIR}/video_context.c
			${BMSX_LIBRETRO_HOST_DIR}/host_fatal.c)
		target_include_directories(bmsx_gles2_vram_experiment PRIVATE
			${CMAKE_CURRENT_BINARY_DIR}/generated/tests ${BMSX_LIBRETRO_HOST_DIR})
		target_link_libraries(bmsx_gles2_vram_experiment PRIVATE bmsx_host_support ${BMSX_TEST_EGL_LIBRARY} dl)
		if(BMSX_SNESMINI_TARGET)
			target_link_options(bmsx_gles2_vram_experiment PRIVATE -static-libstdc++ -static-libgcc)
		endif()
		if(BMSX_GLES2_SOFTWARE_GX)
			add_executable(bmsx_software_gx_gles2_tests ../../tests/cpp/software_gx_gles2_test.cpp)
			target_link_libraries(bmsx_software_gx_gles2_tests PRIVATE bmsx_host_support ${BMSX_TEST_EGL_LIBRARY})
			add_test(NAME bmsx_software_gx_gles2_tests COMMAND bmsx_software_gx_gles2_tests)
		else()
		add_executable(bmsx_gx_gpu_textured_gles2_tests
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/gx_gpu_textured_gles2_test.cpp
			${BMSX_LIBRETRO_HOST_DIR}/video_context.c
			${BMSX_LIBRETRO_HOST_DIR}/host_fatal.c)
		target_include_directories(bmsx_gx_gpu_textured_gles2_tests PRIVATE ${BMSX_LIBRETRO_HOST_DIR})
		target_link_libraries(bmsx_gx_gpu_textured_gles2_tests PRIVATE bmsx_host_support ${BMSX_TEST_EGL_LIBRARY} dl)
		target_link_options(bmsx_gx_gpu_textured_gles2_tests PRIVATE
			LINKER:--wrap=glBindBuffer LINKER:--wrap=glBufferData LINKER:--wrap=glBufferSubData LINKER:--wrap=glReadPixels LINKER:--wrap=glDrawArrays LINKER:--wrap=glTexSubImage2D)
		if(BMSX_SNESMINI_TARGET)
			target_link_options(bmsx_gx_gpu_textured_gles2_tests PRIVATE -static-libstdc++ -static-libgcc)
		endif()
		add_test(NAME bmsx_gx_gpu_textured_gles2_tests COMMAND bmsx_gx_gpu_textured_gles2_tests)
		endif()
		add_executable(bmsx_gles_frame_worker_tests
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/gles_frame_worker_test.cpp
			${BMSX_TEST_ROM_OBJECTS}
			${BMSX_LIBRETRO_DIR}/entry.cpp
			${BMSX_LIBRETRO_CORE_SOURCES})
		target_include_directories(bmsx_gles_frame_worker_tests PRIVATE ${BMSX_LIBRETRO_DIR})
		target_link_libraries(bmsx_gles_frame_worker_tests PRIVATE bmsx_host_support bmsx_blua32_tooling ${BMSX_TEST_EGL_LIBRARY})
		target_link_options(bmsx_gles_frame_worker_tests PRIVATE LINKER:--wrap=glDrawArrays)
		if(BMSX_SNESMINI_TARGET)
			target_link_options(bmsx_gles_frame_worker_tests PRIVATE -static-libstdc++ -static-libgcc)
		endif()
		add_test(NAME bmsx_gles_frame_worker_tests COMMAND bmsx_gles_frame_worker_tests)
		set_tests_properties(bmsx_gles_frame_worker_tests PROPERTIES TIMEOUT 120)
		add_executable(bmsx_crt_gles2_tests
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/crt_gles2_test.cpp
			${BMSX_LIBRETRO_HOST_DIR}/video_context.c
			${BMSX_LIBRETRO_HOST_DIR}/host_fatal.c)
		target_include_directories(bmsx_crt_gles2_tests PRIVATE ${BMSX_LIBRETRO_HOST_DIR})
		target_link_libraries(bmsx_crt_gles2_tests PRIVATE bmsx_host_support ${BMSX_TEST_EGL_LIBRARY} dl)
		if(BMSX_SNESMINI_TARGET)
			target_link_options(bmsx_crt_gles2_tests PRIVATE -static-libstdc++ -static-libgcc)
		endif()
		add_test(NAME bmsx_crt_gles2_tests COMMAND bmsx_crt_gles2_tests)
	endif()

	if(BMSX_BUILD_EGL_TESTS)
		if(NOT BMSX_ENABLE_GLES2)
			message(FATAL_ERROR "BMSX_BUILD_EGL_TESTS requires BMSX_ENABLE_GLES2")
		endif()
		find_package(PkgConfig REQUIRED)
		pkg_check_modules(EGL REQUIRED IMPORTED_TARGET egl>=1.5)
		add_executable(bmsx_host_overlay_gles2_tests
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/host_overlay_gles2_test.cpp
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/host_overlay_gles2_batch_test.cpp
		)
		target_link_libraries(bmsx_host_overlay_gles2_tests PRIVATE bmsx_host_support PkgConfig::EGL)
		target_link_options(bmsx_host_overlay_gles2_tests PRIVATE
			LINKER:--wrap=glBufferData LINKER:--wrap=glDrawArrays LINKER:--wrap=glTexParameteri)
		add_test(NAME bmsx_host_overlay_gles2_tests COMMAND bmsx_host_overlay_gles2_tests)
		add_executable(bmsx_game_capture_tests ${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/game_capture_test.cpp)
		target_link_libraries(bmsx_game_capture_tests PRIVATE bmsx_host_support PkgConfig::EGL)
		add_test(NAME bmsx_game_capture_tests COMMAND bmsx_game_capture_tests)
	endif()

	add_executable(bmsx_glyph_runs_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/glyph_runs_test.cpp
	)
	target_link_libraries(bmsx_glyph_runs_tests PRIVATE bmsx_host_support)
	add_test(NAME bmsx_glyph_runs_tests COMMAND bmsx_glyph_runs_tests)

	add_executable(bmsx_dma_controller_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/dma_controller_test.cpp
	)
	target_link_libraries(bmsx_dma_controller_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_dma_controller_tests COMMAND bmsx_dma_controller_tests)

	add_executable(bmsx_gpu_command_timeline_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/gpu_command_timeline_test.cpp
	)
	target_link_libraries(bmsx_gpu_command_timeline_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_gpu_command_timeline_tests COMMAND bmsx_gpu_command_timeline_tests)

	add_executable(bmsx_cartridge_controller_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/cartridge_controller_test.cpp
	)
	target_link_libraries(bmsx_cartridge_controller_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_cartridge_controller_tests COMMAND bmsx_cartridge_controller_tests)

	add_executable(bmsx_cartridge_card_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/cartridge_card_test.cpp
	)
	target_link_libraries(bmsx_cartridge_card_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_cartridge_card_tests COMMAND bmsx_cartridge_card_tests)

	add_executable(bmsx_cartridge_manifest_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/cartridge_manifest_test.cpp
	)
	target_link_libraries(bmsx_cartridge_manifest_tests PRIVATE bmsx_rom_image)
	add_test(NAME bmsx_cartridge_manifest_tests COMMAND bmsx_cartridge_manifest_tests)

	add_executable(bmsx_rompack_format_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/rompack_format_test.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_rompack_format_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_rompack_format_tests COMMAND bmsx_rompack_format_tests)

	add_executable(bmsx_blua32_media_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/blua32_media_test.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_blua32_media_tests PRIVATE bmsx_blua32_tooling)
	add_test(NAME bmsx_blua32_media_tests COMMAND bmsx_blua32_media_tests)

	add_executable(bmsx_symbols_conformance_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/symbols_conformance_runner.cpp
	)
	target_link_libraries(bmsx_symbols_conformance_runner PRIVATE bmsx_blua32_tooling)

	add_executable(bmsx_imgdec_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/imgdec_test.cpp
	)
	target_link_libraries(bmsx_imgdec_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_imgdec_tests COMMAND bmsx_imgdec_tests)

	add_executable(bmsx_imgdec_throughput_benchmark
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/imgdec_throughput_benchmark.cpp
	)
	target_link_libraries(bmsx_imgdec_throughput_benchmark PRIVATE bmsx_core)

	add_executable(bmsx_audio_controller_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/audio_controller_test.cpp
	)
	target_link_libraries(bmsx_audio_controller_tests PRIVATE bmsx_host_support)
	add_test(NAME bmsx_audio_controller_tests COMMAND bmsx_audio_controller_tests)

	add_executable(bmsx_memory_bus_fault_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/memory_bus_fault_test.cpp
	)
	target_link_libraries(bmsx_memory_bus_fault_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_memory_bus_fault_tests COMMAND bmsx_memory_bus_fault_tests)

	add_executable(bmsx_cpu_supervisor_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/cpu_supervisor_test.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_cpu_supervisor_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_supervisor_tests COMMAND bmsx_cpu_supervisor_tests)

	add_executable(bmsx_coroutine_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/coroutine_runner.cpp
	)
	target_link_libraries(bmsx_coroutine_runner PRIVATE bmsx_core)

	add_executable(bmsx_frame_evaluation_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/frame_evaluation_runner.cpp
	)
	target_link_libraries(bmsx_frame_evaluation_runner PRIVATE bmsx_core)
	add_executable(bmsx_firmware_fsm_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/firmware_fsm_runner.cpp
	)
	target_link_libraries(bmsx_firmware_fsm_runner PRIVATE bmsx_core)
	if(BMSX_NATIVE_EXIT_TRACE OR (BMSX_ENABLE_NATIVE_BLOCKS AND CMAKE_SYSTEM_NAME STREQUAL "Linux"))
		if(BMSX_NATIVE_EXIT_TRACE)
			set(trace_runner bmsx_trace_replay)
		else()
			set(trace_runner bmsx_trace_tick_cost)
		endif()
		add_executable(${trace_runner} ${CMAKE_CURRENT_SOURCE_DIR}/../../tests/benchmarks/native_trace/replay.cpp
			${CMAKE_CURRENT_SOURCE_DIR}/common/mmap_file.cpp ${BMSX_LIBRETRO_DIR}/cartridge_media.cpp)
		target_include_directories(${trace_runner} PRIVATE ${BMSX_LIBRETRO_DIR})
		target_link_libraries(${trace_runner} PRIVATE bmsx_host_support bmsx_rom_image)
	endif()
	if(CMAKE_SYSTEM_NAME STREQUAL "Linux" AND (NOT BMSX_ENABLE_NATIVE_BLOCKS OR (BMSX_NATIVE_PERF_MAP AND NOT BMSX_NATIVE_COMPILER_WORKER)))
		add_executable(bmsx_luajit_compare_runner
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/luajit_compare_runner.cpp
		)
		target_link_libraries(bmsx_luajit_compare_runner PRIVATE bmsx_core)
		option(BMSX_COMPARE_ARM_TIMING_MODEL "Build the scalar comparison driver for gem5 ARM SE" OFF)
		if(BMSX_COMPARE_ARM_TIMING_MODEL)
			if(BMSX_ENABLE_NATIVE_BLOCKS OR NOT CMAKE_SYSTEM_PROCESSOR MATCHES "^arm" OR NOT CMAKE_SIZEOF_VOID_P EQUAL 4)
				message(FATAL_ERROR "The ARM timing-model runner requires an ARM32 interpreter build")
			endif()
			enable_language(ASM)
			target_sources(bmsx_luajit_compare_runner PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/../../tests/benchmarks/native_trace/model/work.S)
			target_compile_definitions(bmsx_luajit_compare_runner PRIVATE BMSX_COMPARE_ARM_TIMING_MODEL)
			target_link_options(bmsx_luajit_compare_runner PRIVATE -static -no-pie)
		endif()
		if(BMSX_ENABLE_NATIVE_BLOCKS)
			target_link_libraries(bmsx_luajit_compare_runner PRIVATE bmsx_sljit)
		endif()
	endif()

	add_executable(bmsx_binary_stream_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/binary_stream_test.cpp
	)
	target_link_libraries(bmsx_binary_stream_tests PRIVATE bmsx_binary_codec)
	add_test(NAME bmsx_binary_stream_tests COMMAND bmsx_binary_stream_tests)
	add_executable(bmsx_binary_codec_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/binary_codec_test.cpp
	)
	target_link_libraries(bmsx_binary_codec_tests PRIVATE bmsx_binary_codec)
	add_test(NAME bmsx_binary_codec_tests COMMAND bmsx_binary_codec_tests)

	add_executable(bmsx_object_storage_pool_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/object_storage_pool_test.cpp
	)
	target_include_directories(bmsx_object_storage_pool_tests PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
	add_test(NAME bmsx_object_storage_pool_tests COMMAND bmsx_object_storage_pool_tests)

	add_executable(bmsx_small_block_pool_tests ../../tests/cpp/small_block_pool_test.cpp)
	target_include_directories(bmsx_small_block_pool_tests PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
	add_test(NAME bmsx_small_block_pool_tests COMMAND bmsx_small_block_pool_tests)
	add_executable(bmsx_cpu32_tests ../../tests/cpp/cpu32_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu32_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu32_tests COMMAND bmsx_cpu32_tests)
	add_executable(bmsx_cpu32_context_tests ../../tests/cpp/cpu32_context_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu32_context_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu32_context_tests COMMAND bmsx_cpu32_context_tests)
	add_executable(bmsx_cpu32_memory_tests ../../tests/cpp/cpu32_memory_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu32_memory_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	foreach(case IN ITEMS load load_displaced store store_displaced contexts)
		add_test(NAME bmsx_cpu32_memory_${case}_tests COMMAND bmsx_cpu32_memory_tests ${case})
	endforeach()
	add_executable(bmsx_value32_tests ../../tests/cpp/value32_test.cpp)
	target_link_libraries(bmsx_value32_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_value32_tests COMMAND bmsx_value32_tests)
	add_executable(bmsx_numeric32_tests ../../tests/cpp/numeric32_test.cpp)
	target_include_directories(bmsx_numeric32_tests PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
	add_test(NAME bmsx_numeric32_tests COMMAND bmsx_numeric32_tests)
	add_executable(bmsx_numeral_tests ../../tests/cpp/numeral_test.cpp)
	target_link_libraries(bmsx_numeral_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_numeral_tests COMMAND bmsx_numeral_tests)
	add_executable(bmsx_value_storage_tests ../../tests/cpp/value_storage_test.cpp)
	target_include_directories(bmsx_value_storage_tests PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
	add_test(NAME bmsx_value_storage_tests COMMAND bmsx_value_storage_tests)
	add_executable(bmsx_heap_reference_tests ../../tests/cpp/heap_reference_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_heap_reference_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_heap_reference_tests COMMAND bmsx_heap_reference_tests)
	add_executable(bmsx_table_storage_pool_tests ../../tests/cpp/table_storage_pool_test.cpp)
	target_link_libraries(bmsx_table_storage_pool_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_table_storage_pool_tests COMMAND bmsx_table_storage_pool_tests)
	if(BMSX_SNESMINI_TARGET)
		target_link_options(bmsx_small_block_pool_tests PRIVATE -static-libstdc++ -static-libgcc)
		target_link_options(bmsx_cpu32_tests PRIVATE -static-libstdc++ -static-libgcc)
		target_link_options(bmsx_cpu32_context_tests PRIVATE -static-libstdc++ -static-libgcc)
		target_link_options(bmsx_cpu32_memory_tests PRIVATE -static-libstdc++ -static-libgcc)
		target_link_options(bmsx_value32_tests PRIVATE -static-libstdc++ -static-libgcc)
		target_link_options(bmsx_numeric32_tests PRIVATE -static-libstdc++ -static-libgcc)
		target_link_options(bmsx_numeral_tests PRIVATE -static-libstdc++ -static-libgcc)
		target_link_options(bmsx_value_storage_tests PRIVATE -static-libstdc++ -static-libgcc)
		target_link_options(bmsx_table_storage_pool_tests PRIVATE -static-libstdc++ -static-libgcc)
	endif()

	add_executable(bmsx_runtime_save_state_codec_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/runtime_save_state_codec_test.cpp
	)
	target_link_libraries(bmsx_runtime_save_state_codec_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_runtime_save_state_codec_tests COMMAND bmsx_runtime_save_state_codec_tests)

	add_executable(bmsx_cpu_save_state_replay_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/cpu_save_state_replay_test.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_cpu_save_state_replay_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_save_state_replay_tests COMMAND bmsx_cpu_save_state_replay_tests)

	add_executable(bmsx_cpu_boundary_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/cpu_boundary_test.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_cpu_boundary_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_boundary_tests COMMAND bmsx_cpu_boundary_tests)
	add_executable(bmsx_cpu_compiled_compare_tests ../../tests/cpp/cpu_compiled_compare_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_compiled_compare_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_compiled_compare_tests COMMAND bmsx_cpu_compiled_compare_tests)
	add_executable(bmsx_cpu_compiled_link_tests ../../tests/cpp/cpu_compiled_link_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_compiled_link_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_compiled_link_tests COMMAND bmsx_cpu_compiled_link_tests)
	add_executable(bmsx_cpu_shared_stack_tests ../../tests/cpp/cpu_shared_stack_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_shared_stack_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_shared_stack_tests COMMAND bmsx_cpu_shared_stack_tests)
	add_executable(bmsx_cpu_exact_grant_tests ../../tests/cpp/cpu_exact_grant_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_exact_grant_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_exact_grant_allocate COMMAND bmsx_cpu_exact_grant_tests allocate)
	add_test(NAME bmsx_cpu_exact_grant_store COMMAND bmsx_cpu_exact_grant_tests store)
	add_test(NAME bmsx_cpu_division_budget COMMAND bmsx_cpu_exact_grant_tests division-budget)
	add_test(NAME bmsx_cpu_exact_grant_sweep COMMAND bmsx_cpu_exact_grant_tests sweep)
	add_test(NAME bmsx_cpu_exact_grant_sweep_scalar_control COMMAND bmsx_cpu_exact_grant_tests sweep-scalar-control)
	add_test(NAME bmsx_cpu_exact_grant_call_vararg COMMAND bmsx_cpu_exact_grant_tests call-vararg-sweep)
	add_test(NAME bmsx_cpu_exact_grant_irq_short COMMAND bmsx_cpu_exact_grant_tests irq-short)
	add_test(NAME bmsx_cpu_exact_grant_nmi_short COMMAND bmsx_cpu_exact_grant_tests nmi-short)
	add_test(NAME bmsx_cpu_exact_grant_rewrite_short COMMAND bmsx_cpu_exact_grant_tests rewrite-short)
	add_test(NAME bmsx_cpu_exact_grant_adaptive_arithmetic COMMAND bmsx_cpu_exact_grant_tests adaptive-arithmetic)
	add_test(NAME bmsx_cpu_exact_grant_copied_arithmetic COMMAND bmsx_cpu_exact_grant_tests copied-arithmetic)
	add_test(NAME bmsx_cpu_exact_grant_native_arithmetic_profile COMMAND bmsx_cpu_exact_grant_tests native-arithmetic-profile)

	add_executable(bmsx_cpu_compiled_calls_tests ../../tests/cpp/cpu_compiled_calls_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_compiled_calls_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	if(BMSX_SNESMINI_TARGET)
		target_link_options(bmsx_cpu_compiled_calls_tests PRIVATE -static-libstdc++ -static-libgcc)
	endif()
	add_test(NAME bmsx_cpu_compiled_calls_tests COMMAND bmsx_cpu_compiled_calls_tests)
	add_executable(bmsx_cpu_native_builtin_leaf_tests ../../tests/cpp/cpu_native_builtin_leaf_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_native_builtin_leaf_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	if(BMSX_ENABLE_NATIVE_BLOCKS)
		target_link_libraries(bmsx_cpu_native_builtin_leaf_tests PRIVATE bmsx_sljit)
	endif()
	if(BMSX_SNESMINI_TARGET)
		target_link_options(bmsx_cpu_native_builtin_leaf_tests PRIVATE -static-libstdc++ -static-libgcc)
	endif()
	add_test(NAME bmsx_cpu_native_builtin_leaf_tests COMMAND bmsx_cpu_native_builtin_leaf_tests)
	add_executable(bmsx_cpu_native_builtin_continuity_tests ../../tests/cpp/cpu_native_builtin_continuity_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_native_builtin_continuity_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	if(BMSX_ENABLE_NATIVE_BLOCKS)
		target_link_libraries(bmsx_cpu_native_builtin_continuity_tests PRIVATE bmsx_sljit)
	endif()
	add_test(NAME bmsx_cpu_native_builtin_continuity_tests COMMAND bmsx_cpu_native_builtin_continuity_tests)
	add_executable(bmsx_cpu_cross_image_resume_tests ../../tests/cpp/cpu_cross_image_resume_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_cross_image_resume_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	if(BMSX_ENABLE_NATIVE_BLOCKS)
		target_link_libraries(bmsx_cpu_cross_image_resume_tests PRIVATE bmsx_sljit)
	endif()
	add_test(NAME bmsx_cpu_cross_image_resume_tests COMMAND bmsx_cpu_cross_image_resume_tests)
	add_executable(bmsx_cpu_compiled_context_tests ../../tests/cpp/cpu_compiled_context_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_compiled_context_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_compiled_context_tests COMMAND bmsx_cpu_compiled_context_tests)
	add_executable(bmsx_cpu_compiled_table_tests ../../tests/cpp/cpu_compiled_table_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_compiled_table_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_compiled_table_tests COMMAND bmsx_cpu_compiled_table_tests)
	add_executable(bmsx_cpu_table_index_work_tests ../../tests/cpp/cpu_table_index_work_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_table_index_work_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_table_index_work_tests COMMAND bmsx_cpu_table_index_work_tests)
	add_executable(bmsx_cpu_table_metamethod_tests ../../tests/cpp/cpu_table_metamethod_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_table_metamethod_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_table_metamethod_tests COMMAND bmsx_cpu_table_metamethod_tests)
	add_executable(bmsx_cpu_table_length_work_tests ../../tests/cpp/cpu_table_length_work_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_table_length_work_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_table_length_work_tests COMMAND bmsx_cpu_table_length_work_tests)
	add_executable(bmsx_cpu_compiled_control_tests ../../tests/cpp/cpu_compiled_control_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_compiled_control_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_compiled_control_tests COMMAND bmsx_cpu_compiled_control_tests)
	add_executable(bmsx_cpu_bulk_costs_tests ../../tests/cpp/cpu_bulk_costs_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_bulk_costs_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_bulk_costs_tests COMMAND bmsx_cpu_bulk_costs_tests)
	add_executable(bmsx_cpu_nominal_costs_tests ../../tests/cpp/cpu_nominal_costs_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_nominal_costs_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_nominal_costs_tests COMMAND bmsx_cpu_nominal_costs_tests)
	add_executable(bmsx_cpu_gc_work_tests ../../tests/cpp/cpu_gc_work_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_gc_work_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_gc_work_tests COMMAND bmsx_cpu_gc_work_tests)
	# Link the instrumented allocator directly, instead of the archive's ordinary
	# allocator object. No other test or product target enables allocation stress.
	add_executable(bmsx_gc_stress_runner ../../tests/cpp/gc_stress_runner.cpp machine/cpu/lua_heap.cpp)
	target_compile_definitions(bmsx_gc_stress_runner PRIVATE BMSX_GC_STRESS=1)
	target_link_libraries(bmsx_gc_stress_runner PRIVATE bmsx_core)
	add_executable(bmsx_cpu_string_work_tests ../../tests/cpp/cpu_string_work_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_string_work_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_string_work_tests COMMAND bmsx_cpu_string_work_tests)

	add_executable(bmsx_cpu_backend_diagnostics_tests ../../tests/cpp/cpu_backend_diagnostics_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_backend_diagnostics_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_backend_diagnostics_tests COMMAND bmsx_cpu_backend_diagnostics_tests)

	add_executable(bmsx_cpu_compiled_heap_tests ../../tests/cpp/cpu_compiled_heap_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_compiled_heap_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_compiled_heap_tests COMMAND bmsx_cpu_compiled_heap_tests)
	add_executable(bmsx_cpu_compiled_words_tests ../../tests/cpp/cpu_compiled_words_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_compiled_words_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_compiled_words_tests COMMAND bmsx_cpu_compiled_words_tests)
	if(BMSX_ENABLE_NATIVE_BLOCKS)
		if(CMAKE_SYSTEM_NAME STREQUAL "Linux")
			add_executable(bmsx_native_perf_map_tests ../../tests/cpp/native_perf_map_test.cpp ${BMSX_TEST_ROM_OBJECTS})
			target_link_libraries(bmsx_native_perf_map_tests PRIVATE bmsx_core bmsx_blua32_tooling bmsx_sljit)
			add_test(NAME bmsx_native_perf_map_tests COMMAND bmsx_native_perf_map_tests)
			if(BMSX_NATIVE_PERF_MAP)
				add_executable(bmsx_a7_fast_path_probe ../../tests/cpp/a7_fast_path_probe.cpp)
				target_link_libraries(bmsx_a7_fast_path_probe PRIVATE bmsx_core)
			endif()
		endif()
		add_executable(bmsx_cpu_native_precompile_tests ../../tests/cpp/cpu_native_precompile_test.cpp ${BMSX_TEST_ROM_OBJECTS})
		target_link_libraries(bmsx_cpu_native_precompile_tests PRIVATE bmsx_core bmsx_blua32_tooling)
		add_test(NAME bmsx_cpu_native_precompile_tests COMMAND bmsx_cpu_native_precompile_tests)
		add_executable(bmsx_cpu_native_image_code_tests ../../tests/cpp/cpu_native_image_code_test.cpp ${BMSX_TEST_ROM_OBJECTS})
		target_link_libraries(bmsx_cpu_native_image_code_tests PRIVATE bmsx_core bmsx_blua32_tooling)
		add_test(NAME bmsx_cpu_native_image_code_tests COMMAND bmsx_cpu_native_image_code_tests)
		add_executable(bmsx_native_continuation_tests ../../tests/cpp/native_continuation_test.cpp ${BMSX_TEST_ROM_OBJECTS})
		target_link_libraries(bmsx_native_continuation_tests PRIVATE bmsx_core bmsx_blua32_tooling)
		add_test(NAME bmsx_native_continuation_tests COMMAND bmsx_native_continuation_tests)
		if(BMSX_NATIVE_COMPILER_WORKER)
			add_executable(bmsx_native_compiler_worker_tests ../../tests/cpp/native_compiler_worker_test.cpp ${BMSX_TEST_ROM_OBJECTS})
			target_link_libraries(bmsx_native_compiler_worker_tests PRIVATE bmsx_core bmsx_blua32_tooling)
			add_test(NAME bmsx_native_compiler_worker_tests COMMAND bmsx_native_compiler_worker_tests)
		endif()
		add_executable(bmsx_native_ir_tests ../../tests/cpp/native_ir_test.cpp)
		target_link_libraries(bmsx_native_ir_tests PRIVATE bmsx_core)
		add_test(NAME bmsx_native_ir_tests COMMAND bmsx_native_ir_tests)
		add_executable(bmsx_native_block_tests ../../tests/cpp/native_block_test.cpp)
		target_link_libraries(bmsx_native_block_tests PRIVATE bmsx_core)
		add_test(NAME bmsx_native_block_tests COMMAND bmsx_native_block_tests)
		add_executable(bmsx_native_float_environment_tests ../../tests/cpp/native_float_environment_test.cpp)
		target_link_libraries(bmsx_native_float_environment_tests PRIVATE bmsx_core)
		add_test(NAME bmsx_native_float_environment_tests COMMAND bmsx_native_float_environment_tests)
		add_executable(bmsx_native_loop_bounds_tests ../../tests/cpp/native_loop_bounds_test.cpp)
		target_link_libraries(bmsx_native_loop_bounds_tests PRIVATE bmsx_core)
		add_test(NAME bmsx_native_loop_bounds_tests COMMAND bmsx_native_loop_bounds_tests)
		add_executable(bmsx_native_recorded_array_tests ../../tests/cpp/native_recorded_array_test.cpp)
		target_link_libraries(bmsx_native_recorded_array_tests PRIVATE bmsx_core)
		add_test(NAME bmsx_native_recorded_array_tests COMMAND bmsx_native_recorded_array_tests)
		add_executable(bmsx_native_recorded_hash_tests ../../tests/cpp/native_recorded_hash_test.cpp)
		target_link_libraries(bmsx_native_recorded_hash_tests PRIVATE bmsx_core)
		add_test(NAME bmsx_native_recorded_hash_tests COMMAND bmsx_native_recorded_hash_tests)
		add_executable(bmsx_native_string_range_tests ../../tests/cpp/native_string_range_test.cpp)
		target_link_libraries(bmsx_native_string_range_tests PRIVATE bmsx_core)
		add_test(NAME bmsx_native_string_range_tests COMMAND bmsx_native_string_range_tests)
		add_executable(bmsx_native_trace_stack_tests ../../tests/cpp/native_trace_stack_test.cpp ${BMSX_TEST_ROM_OBJECTS})
		target_link_libraries(bmsx_native_trace_stack_tests PRIVATE bmsx_core bmsx_blua32_tooling bmsx_sljit)
		add_test(NAME bmsx_native_trace_stack_tests COMMAND bmsx_native_trace_stack_tests)
		add_executable(bmsx_native_block_table_write_tests ../../tests/cpp/native_block_table_write_test.cpp ${BMSX_TEST_ROM_OBJECTS})
		target_link_libraries(bmsx_native_block_table_write_tests PRIVATE bmsx_core bmsx_blua32_tooling)
		add_test(NAME bmsx_native_block_table_write_tests COMMAND bmsx_native_block_table_write_tests)
		add_executable(bmsx_native_gc_barrier_tests ../../tests/cpp/native_gc_barrier_test.cpp ${BMSX_TEST_ROM_OBJECTS})
		target_link_libraries(bmsx_native_gc_barrier_tests PRIVATE bmsx_core bmsx_blua32_tooling)
		add_test(NAME bmsx_native_gc_barrier_tests COMMAND bmsx_native_gc_barrier_tests)
		add_executable(bmsx_cpu_compiled_memory_tests ../../tests/cpp/cpu_compiled_memory_test.cpp ${BMSX_TEST_ROM_OBJECTS})
		target_link_libraries(bmsx_cpu_compiled_memory_tests PRIVATE bmsx_core bmsx_blua32_tooling)
		add_test(NAME bmsx_cpu_compiled_memory_tests COMMAND bmsx_cpu_compiled_memory_tests)
		add_executable(bmsx_cpu_compiled_rom_tests ../../tests/cpp/cpu_compiled_rom_test.cpp ${BMSX_TEST_ROM_OBJECTS})
		target_link_libraries(bmsx_cpu_compiled_rom_tests PRIVATE bmsx_core bmsx_blua32_tooling)
		add_test(NAME bmsx_cpu_compiled_rom_tests COMMAND bmsx_cpu_compiled_rom_tests)
	endif()
	add_executable(bmsx_cpu_decoded_operand_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/cpu_decoded_operand_test.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_cpu_decoded_operand_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_cpu_decoded_operand_tests COMMAND bmsx_cpu_decoded_operand_tests)
	add_executable(bmsx_cpu_native_gate_profile_tests
		../../tests/cpp/cpu_native_gate_profile_test.cpp ${BMSX_TEST_ROM_OBJECTS})
	target_link_libraries(bmsx_cpu_native_gate_profile_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	if(BMSX_ENABLE_NATIVE_BLOCKS)
		target_link_libraries(bmsx_cpu_native_gate_profile_tests PRIVATE bmsx_sljit)
	endif()
	add_test(NAME bmsx_cpu_native_gate_profile_tests COMMAND bmsx_cpu_native_gate_profile_tests)

	add_executable(bmsx_cpu_throughput_benchmark
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/cpu_throughput_benchmark.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_cpu_throughput_benchmark PRIVATE bmsx_core bmsx_blua32_tooling)
	add_executable(bmsx_cpu_execution_benchmark ../../tests/cpp/cpu_execution_benchmark.cpp)
	target_link_libraries(bmsx_cpu_execution_benchmark PRIVATE bmsx_core)
	if(BMSX_DIAGNOSTIC_CPU_TIMING)
		add_executable(bmsx_lua_rebuild_benchmark
			../../tests/cpp/lua_rebuild_benchmark.cpp
			common/mmap_file.cpp
			${BMSX_LIBRETRO_DIR}/cartridge_media.cpp)
		target_include_directories(bmsx_lua_rebuild_benchmark PRIVATE ${BMSX_LIBRETRO_DIR})
		target_link_libraries(bmsx_lua_rebuild_benchmark PRIVATE bmsx_core bmsx_rom_image)
		if(BMSX_SNESMINI_TARGET)
			target_link_options(bmsx_lua_rebuild_benchmark PRIVATE -static-libstdc++ -static-libgcc)
		endif()
	endif()
	if(BMSX_SNESMINI_TARGET)
		target_link_options(bmsx_cpu_execution_benchmark PRIVATE -static-libstdc++ -static-libgcc)
	endif()

	add_executable(bmsx_value_conversion_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/value_conversion_test.cpp
	)
	target_link_libraries(bmsx_value_conversion_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_value_conversion_tests COMMAND bmsx_value_conversion_tests)
	add_executable(bmsx_value_classification_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/value_classification_test.cpp
	)
	target_link_libraries(bmsx_value_classification_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_value_classification_tests COMMAND bmsx_value_classification_tests)

	add_executable(bmsx_table_inspection_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/table_inspection_test.cpp
	)
	target_link_libraries(bmsx_table_inspection_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_table_inspection_tests COMMAND bmsx_table_inspection_tests)
	add_executable(bmsx_table_lookup_benchmark
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/table_lookup_benchmark.cpp
	)
	target_link_libraries(bmsx_table_lookup_benchmark PRIVATE bmsx_core)
	add_executable(bmsx_table_string_key_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/table_string_key_test.cpp
	)
	target_link_libraries(bmsx_table_string_key_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_table_string_key_tests COMMAND bmsx_table_string_key_tests)

	add_executable(bmsx_string_pool_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/string_pool_test.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_string_pool_tests PRIVATE bmsx_core bmsx_blua32_tooling)
	add_test(NAME bmsx_string_pool_tests COMMAND bmsx_string_pool_tests)

	add_executable(bmsx_word_fifo_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/word_fifo_test.cpp
	)
	target_include_directories(bmsx_word_fifo_tests PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
	add_test(NAME bmsx_word_fifo_tests COMMAND bmsx_word_fifo_tests)

	add_executable(bmsx_input_controller_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/input_controller_test.cpp
	)
	target_link_libraries(bmsx_input_controller_tests PRIVATE bmsx_core)
	add_test(NAME bmsx_input_controller_tests COMMAND bmsx_input_controller_tests)

	add_executable(bmsx_system_controller_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/system_controller_test.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_system_controller_tests PRIVATE bmsx_core bmsx_rom_tooling)
	add_test(NAME bmsx_system_controller_tests COMMAND bmsx_system_controller_tests)

	add_executable(bmsx_frame_scheduler_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/frame_scheduler_test.cpp
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/support/boot_rom_fixture.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_frame_scheduler_tests PRIVATE bmsx_host_support bmsx_blua32_tooling)
	add_test(NAME bmsx_frame_scheduler_tests COMMAND bmsx_frame_scheduler_tests)

	add_executable(bmsx_ram_history_tests ../../tests/cpp/ram_history_test.cpp)
	target_link_libraries(bmsx_ram_history_tests PRIVATE bmsx_core)
	if(BMSX_SNESMINI_TARGET)
		# The SDK links libstdc++ statically, after the explicit libraries.
		target_link_options(bmsx_ram_history_tests PRIVATE -pthread)
	endif()
	add_test(NAME bmsx_ram_history_tests COMMAND bmsx_ram_history_tests)

	add_executable(bmsx_geometry_runtime_timing_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/geometry_runtime_timing_test.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_geometry_runtime_timing_tests PRIVATE bmsx_host_support bmsx_blua32_tooling)
	add_test(NAME bmsx_geometry_runtime_timing_tests COMMAND bmsx_geometry_runtime_timing_tests)

	add_executable(bmsx_geometry_store_deadline_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/geometry_store_deadline_test.cpp
		${BMSX_TEST_ROM_OBJECTS}
	)
	target_link_libraries(bmsx_geometry_store_deadline_tests PRIVATE bmsx_host_support bmsx_blua32_tooling)
	add_test(NAME bmsx_geometry_store_deadline_tests COMMAND bmsx_geometry_store_deadline_tests)

	add_executable(bmsx_geometry_runtime_migration_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/geometry_runtime_migration_runner.cpp)
	target_link_libraries(bmsx_geometry_runtime_migration_runner PRIVATE bmsx_core)

	add_executable(bmsx_libretro_save_state_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_save_state_test.cpp
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/support/boot_rom_fixture.cpp
		${BMSX_TEST_ROM_OBJECTS}
		${BMSX_LIBRETRO_DIR}/input.cpp
		${BMSX_LIBRETRO_DIR}/cartridge_media.cpp
		${BMSX_LIBRETRO_DIR}/content.cpp
		${BMSX_LIBRETRO_DIR}/libretro_state.cpp
		${BMSX_LIBRETRO_DIR}/mem_snapshot.cpp
		${BMSX_LIBRETRO_DIR}/host_shortcuts.c
	)
	target_link_libraries(bmsx_libretro_save_state_tests PRIVATE bmsx_host_support bmsx_blua32_tooling)
	target_include_directories(bmsx_libretro_save_state_tests PRIVATE
		${BMSX_LIBRETRO_DIR}
	)
	add_test(NAME bmsx_libretro_save_state_tests COMMAND bmsx_libretro_save_state_tests)

	add_executable(bmsx_libretro_environment_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_environment_test.cpp
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/support/boot_rom_fixture.cpp
		${BMSX_TEST_ROM_OBJECTS}
		${BMSX_LIBRETRO_DIR}/entry.cpp
		${BMSX_LIBRETRO_CORE_SOURCES}
	)
	target_link_libraries(bmsx_libretro_environment_tests PRIVATE bmsx_host_support bmsx_blua32_tooling)
	target_include_directories(bmsx_libretro_environment_tests PRIVATE
		${BMSX_LIBRETRO_DIR}
	)
	add_test(NAME bmsx_libretro_environment_tests COMMAND bmsx_libretro_environment_tests)
	if(BMSX_NATIVE_GATE_PROFILE)
		add_executable(bmsx_libretro_native_gate_profile_tests
			../../tests/cpp/libretro_native_gate_profile_test.cpp
			../../tests/cpp/support/boot_rom_fixture.cpp
			${BMSX_TEST_ROM_OBJECTS}
			${BMSX_LIBRETRO_DIR}/entry.cpp
			${BMSX_LIBRETRO_CORE_SOURCES})
		target_link_libraries(bmsx_libretro_native_gate_profile_tests PRIVATE bmsx_host_support bmsx_blua32_tooling)
		target_include_directories(bmsx_libretro_native_gate_profile_tests PRIVATE ${BMSX_LIBRETRO_DIR})
		target_link_options(bmsx_libretro_native_gate_profile_tests PRIVATE LINKER:--wrap=clock_gettime)
		add_test(NAME bmsx_libretro_native_gate_profile_tests COMMAND bmsx_libretro_native_gate_profile_tests)
	endif()

	add_executable(bmsx_cartridge_conformance_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/cartridge_conformance_runner.cpp
		${CMAKE_CURRENT_SOURCE_DIR}/common/mmap_file.cpp
		${BMSX_LIBRETRO_DIR}/cartridge_media.cpp
	)
	target_link_libraries(bmsx_cartridge_conformance_runner PRIVATE bmsx_core bmsx_rom_image)
	target_include_directories(bmsx_cartridge_conformance_runner PRIVATE
		${BMSX_LIBRETRO_DIR}
	)

	add_executable(bmsx_terminal_conformance_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/terminal_conformance_runner.cpp
		${CMAKE_CURRENT_SOURCE_DIR}/common/mmap_file.cpp
		${BMSX_LIBRETRO_DIR}/cartridge_media.cpp
	)
	target_link_libraries(bmsx_terminal_conformance_runner PRIVATE bmsx_host_support bmsx_rom_image)
	target_include_directories(bmsx_terminal_conformance_runner PRIVATE ${BMSX_LIBRETRO_DIR})

	add_executable(bmsx_runtime_replay_conformance_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/runtime_replay_conformance_runner.cpp
		${CMAKE_CURRENT_SOURCE_DIR}/common/mmap_file.cpp
		${BMSX_LIBRETRO_DIR}/cartridge_media.cpp
	)
	target_link_libraries(bmsx_runtime_replay_conformance_runner PRIVATE bmsx_host_support bmsx_rom_image)
	target_include_directories(bmsx_runtime_replay_conformance_runner PRIVATE ${BMSX_LIBRETRO_DIR})

	add_executable(bmsx_host_ui_input_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/host_ui_input_test.cpp
		${BMSX_LIBRETRO_DIR}/input.cpp
		${BMSX_LIBRETRO_DIR}/ui_input.cpp
		${BMSX_LIBRETRO_DIR}/button_repeat.cpp
		${BMSX_LIBRETRO_DIR}/host_shortcuts.c
	)
	target_link_libraries(bmsx_host_ui_input_tests PRIVATE bmsx_host_support)
	target_include_directories(bmsx_host_ui_input_tests PRIVATE ${BMSX_LIBRETRO_DIR})
	add_test(NAME bmsx_host_ui_input_tests COMMAND bmsx_host_ui_input_tests)

	add_executable(bmsx_libretro_input_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_input_test.cpp
		${BMSX_LIBRETRO_DIR}/input.cpp
		${BMSX_LIBRETRO_DIR}/host_shortcuts.c
	)
	target_link_libraries(bmsx_libretro_input_tests PRIVATE bmsx_core)
	target_include_directories(bmsx_libretro_input_tests PRIVATE ${BMSX_LIBRETRO_DIR})
	add_test(NAME bmsx_libretro_input_tests COMMAND bmsx_libretro_input_tests)

	add_executable(bmsx_host_shortcuts_conformance_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/host_shortcuts_conformance_runner.cpp
		${BMSX_LIBRETRO_DIR}/input.cpp
		${BMSX_LIBRETRO_DIR}/host_shortcuts.c
	)
	target_link_libraries(bmsx_host_shortcuts_conformance_runner PRIVATE bmsx_core)
	target_include_directories(bmsx_host_shortcuts_conformance_runner PRIVATE ${BMSX_LIBRETRO_DIR})

	add_executable(bmsx_host_keyboard_interaction_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/host_keyboard_interaction_test.cpp
		${BMSX_LIBRETRO_DIR}/host_keyboard_interaction.cpp
		${BMSX_LIBRETRO_DIR}/host_on_screen_keyboard.cpp
		${BMSX_LIBRETRO_DIR}/on_screen_keyboard.cpp
		${BMSX_LIBRETRO_DIR}/input.cpp
		${BMSX_LIBRETRO_DIR}/ui_input.cpp
		${BMSX_LIBRETRO_DIR}/button_repeat.cpp
		${BMSX_LIBRETRO_DIR}/host_shortcuts.c
	)
	target_link_libraries(bmsx_host_keyboard_interaction_tests PRIVATE bmsx_host_support)
	target_include_directories(bmsx_host_keyboard_interaction_tests PRIVATE ${BMSX_LIBRETRO_DIR})
	add_test(NAME bmsx_host_keyboard_interaction_tests COMMAND bmsx_host_keyboard_interaction_tests)

	add_executable(bmsx_keyboard_conformance_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/keyboard_conformance_runner.cpp
		${BMSX_LIBRETRO_DIR}/host_keyboard_interaction.cpp
		${BMSX_LIBRETRO_DIR}/host_on_screen_keyboard.cpp
		${BMSX_LIBRETRO_DIR}/on_screen_keyboard.cpp
		${BMSX_LIBRETRO_DIR}/input.cpp
		${BMSX_LIBRETRO_DIR}/ui_input.cpp
		${BMSX_LIBRETRO_DIR}/button_repeat.cpp
		${BMSX_LIBRETRO_DIR}/host_shortcuts.c
	)
	target_link_libraries(bmsx_keyboard_conformance_runner PRIVATE bmsx_host_support)
	target_include_directories(bmsx_keyboard_conformance_runner PRIVATE ${BMSX_LIBRETRO_DIR})

	add_executable(bmsx_on_screen_keyboard_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/on_screen_keyboard_test.cpp
		${BMSX_LIBRETRO_DIR}/on_screen_keyboard.cpp
		${BMSX_LIBRETRO_DIR}/host_on_screen_keyboard.cpp
		${BMSX_LIBRETRO_DIR}/input.cpp
		${BMSX_LIBRETRO_DIR}/host_shortcuts.c
	)
	target_link_libraries(bmsx_on_screen_keyboard_tests PRIVATE bmsx_host_support)
	target_include_directories(bmsx_on_screen_keyboard_tests PRIVATE ${BMSX_LIBRETRO_DIR})
	add_test(NAME bmsx_on_screen_keyboard_tests COMMAND bmsx_on_screen_keyboard_tests)

	add_executable(bmsx_host_on_screen_keyboard_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/host_on_screen_keyboard_test.cpp
		${BMSX_LIBRETRO_DIR}/host_on_screen_keyboard.cpp
		${BMSX_LIBRETRO_DIR}/on_screen_keyboard.cpp
		${BMSX_LIBRETRO_DIR}/input.cpp
		${BMSX_LIBRETRO_DIR}/host_shortcuts.c
	)
	target_link_libraries(bmsx_host_on_screen_keyboard_tests PRIVATE bmsx_host_support)
	target_include_directories(bmsx_host_on_screen_keyboard_tests PRIVATE ${BMSX_LIBRETRO_DIR})
	add_test(NAME bmsx_host_on_screen_keyboard_tests COMMAND bmsx_host_on_screen_keyboard_tests)

	add_executable(bmsx_host_overlay_menu_tests
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/host_overlay_menu_test.cpp
		${BMSX_LIBRETRO_DIR}/button_repeat.cpp
		${BMSX_LIBRETRO_DIR}/host_overlay_menu.cpp
		${BMSX_LIBRETRO_DIR}/host_keyboard_interaction.cpp
		${BMSX_LIBRETRO_DIR}/host_on_screen_keyboard.cpp
		${BMSX_LIBRETRO_DIR}/on_screen_keyboard.cpp
		${BMSX_LIBRETRO_DIR}/input.cpp
		${BMSX_LIBRETRO_DIR}/ui_input.cpp
		${BMSX_LIBRETRO_DIR}/rewind.cpp
		${BMSX_LIBRETRO_DIR}/rewind_timeline.cpp
		${BMSX_LIBRETRO_DIR}/presentation_state.cpp
		${BMSX_LIBRETRO_DIR}/host_shortcuts.c
	)
	target_link_libraries(bmsx_host_overlay_menu_tests PRIVATE bmsx_host_support)
	target_include_directories(bmsx_host_overlay_menu_tests PRIVATE ${BMSX_LIBRETRO_DIR})
	add_test(NAME bmsx_host_overlay_menu_tests COMMAND bmsx_host_overlay_menu_tests)

	foreach(runner IN ITEMS host_rewind libretro_rewind snesmini_host_rewind)
		if(runner STREQUAL "snesmini_host_rewind")
			set(runner_source host_rewind)
		else()
			set(runner_source ${runner})
		endif()
		add_executable(bmsx_${runner}_conformance_runner
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/${runner_source}_conformance_runner.cpp
			${BMSX_LIBRETRO_CORE_SOURCES}
		)
		if(NOT runner STREQUAL "libretro_rewind")
			target_sources(bmsx_${runner}_conformance_runner PRIVATE
				${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/support/boot_rom_fixture.cpp
				${BMSX_TEST_ROM_OBJECTS}
			)
		endif()
		target_link_libraries(bmsx_${runner}_conformance_runner PRIVATE bmsx_host_support bmsx_blua32_tooling)
		target_include_directories(bmsx_${runner}_conformance_runner PRIVATE ${BMSX_LIBRETRO_DIR})
		if(BMSX_SNESMINI_TARGET OR runner STREQUAL "snesmini_host_rewind")
			target_compile_definitions(bmsx_${runner}_conformance_runner PRIVATE BMSX_PLATFORM_SNESMINI=1)
		endif()
		if(BMSX_SNESMINI_TARGET)
			target_link_options(bmsx_${runner}_conformance_runner PRIVATE -static-libstdc++ -static-libgcc)
		endif()
	endforeach()
	target_sources(bmsx_libretro_rewind_conformance_runner PRIVATE ${BMSX_LIBRETRO_DIR}/entry.cpp)
	add_test(NAME bmsx_host_rewind_recording_policy COMMAND bmsx_host_rewind_conformance_runner)
	add_test(NAME bmsx_snesmini_host_rewind_recording_policy COMMAND bmsx_snesmini_host_rewind_conformance_runner)

	if(BMSX_ENABLE_GLES2)
		add_executable(bmsx_libretro_hw_context_tests
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/libretro_hw_context_test.cpp
		)
		target_link_libraries(bmsx_libretro_hw_context_tests PRIVATE bmsx_host_support)
		target_include_directories(bmsx_libretro_hw_context_tests PRIVATE
			${BMSX_LIBRETRO_DIR}
		)
		add_test(NAME bmsx_libretro_hw_context_tests COMMAND bmsx_libretro_hw_context_tests)
	endif()
endif()

# ======================================================================# Installation
# ======================================================================
install(TARGETS
	bmsx_binary_codec
	bmsx_rom_image
	bmsx_core
	bmsx_host_support
	ARCHIVE DESTINATION lib
	LIBRARY DESTINATION lib
)

if(BMSX_BUILD_LIBRETRO)
	install(TARGETS bmsx_libretro
		LIBRARY DESTINATION lib/libretro
		RUNTIME DESTINATION lib/libretro
	)
endif()

install(DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}/
	DESTINATION include/bmsx
	FILES_MATCHING PATTERN "*.h"
)
