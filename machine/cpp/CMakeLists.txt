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
option(BMSX_ARM32_DISPATCH "Use the ARM32 assembly interpreter for scalar execution" OFF)
option(BMSX_DIAGNOSTIC_CPU_SLICES "Measure CPU-run consumption and GC phases in diagnostic builds" OFF)
option(BMSX_DIAGNOSTIC_GEO "Report overlap work and thread CPU time per libretro run (Linux)" OFF)
option(BMSX_DIAGNOSTIC_APU "Measure APU and libretro audio blocks for timing reports" OFF)
option(BMSX_DIAGNOSTIC_CPU_TIMING "Measure Linux CPU-slice wall/thread time without opcode probes" OFF)
option(BMSX_ENABLE_ZLIB "Enable PNG screenshot output" ON)
set(BMSX_ENABLE_GLES2_DEFAULT ON)
# Previously GLES2 was disabled by default on Windows; enable by default on all platforms
message(STATUS "BMSX: Default BMSX_ENABLE_GLES2=${BMSX_ENABLE_GLES2_DEFAULT}")
option(BMSX_ENABLE_GLES2 "Enable OpenGLES2 backend" ${BMSX_ENABLE_GLES2_DEFAULT})
option(BMSX_GLES2_SOFTWARE_GX "Exact software GX and scanout with GLES2 postprocessing" OFF)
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
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/crt/gles2/shaders/crt.vert.glsl"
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
	"${CMAKE_CURRENT_SOURCE_DIR}/render/post/crt/gles2/shaders/crt.vert.glsl"
	BMSX_CRT_VERTEX_SHADER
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

	machine/devices/audio/output_ring.cpp
	machine/devices/audio/output.cpp
	machine/devices/audio/voice_block.cpp

	machine/cpu/cpu.cpp
	machine/cpu/global_bank.cpp
	machine/cpu/builtins/primitives.cpp
	machine/cpu/builtins/prototype.cpp
	machine/cpu/builtins/scalar.cpp
	machine/cpu/builtins/table_join.cpp
	machine/cpu/frames/call_state.cpp
	machine/cpu/frames/closure.cpp
	machine/cpu/frames/thread.cpp
	machine/cpu/frames/thread_record.cpp
	machine/cpu/frames/upvalue.cpp
	machine/cpu/heap/gc_heap.cpp
	machine/cpu/heap/heap_allocator.cpp
	../common/dlmalloc/dlmalloc.c
	machine/cpu/heap/lua_heap.cpp
	machine/cpu/image/image_validation.cpp
	machine/cpu/interpreter/close.cpp
	machine/cpu/interpreter/concat.cpp
	machine/cpu/interpreter/dispatch.cpp
	machine/cpu/interpreter/numeric_for.cpp
	machine/cpu/interpreter/table_ops.cpp
	machine/cpu/values/numeral.cpp
	machine/cpu/values/string_pool.cpp
	machine/cpu/values/table.cpp
	machine/cpu/values/value.cpp
	machine/execution_address_space.cpp
	spec/blua32/numeric.cpp
	spec/blua32/pow.cpp
	spec/blua32/trig.cpp
	spec/blua32/inverse_trig.cpp
	spec/blua32/exp_log.cpp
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
	machine/memory/guest_space.cpp
	machine/devices/gx/gpu.cpp
	machine/devices/gx/gpu_pcrtc.cpp
	machine/devices/gx/gpu_command_timing.cpp
	machine/devices/gx/vram_power_on.cpp
	machine/devices/gx/gte.cpp
	common/hash.cpp
)

if(BMSX_ARM32_DISPATCH)
	if(NOT (CMAKE_CXX_COMPILER_ID STREQUAL "GNU" AND CMAKE_SYSTEM_PROCESSOR MATCHES "^arm" AND CMAKE_SIZEOF_VOID_P EQUAL 4))
		message(FATAL_ERROR "BMSX_ARM32_DISPATCH requires GNU C++ for ARM32")
	endif()
	if(BMSX_DIAGNOSTIC_CPU_SLICES)
		message(FATAL_ERROR "CPU opcode counters require C++ dispatch; ARM runs bypass those probes")
	endif()
	include(cmake/arm32_vm.cmake)
elseif(CMAKE_CXX_COMPILER_ID STREQUAL "GNU" AND CMAKE_SYSTEM_PROCESSOR MATCHES "^arm" AND CMAKE_SIZEOF_VOID_P EQUAL 4)
	# Replicate computed-goto dispatch tails in the portable interpreter.
	set_source_files_properties(machine/cpu/interpreter/dispatch.cpp PROPERTIES COMPILE_OPTIONS "-marm;--param=max-goto-duplication-insns=24;-fno-lto")
endif()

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

if(BMSX_DIAGNOSTIC_APU)
	target_compile_definitions(bmsx_core PUBLIC BMSX_DIAGNOSTIC_APU=1)
endif()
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
		rompack/tooling/tokens.cpp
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
			${CMAKE_CURRENT_SOURCE_DIR}/../../scripts/snesmini/input_proxy/input_proxy.c
			${CMAKE_CURRENT_SOURCE_DIR}/../../scripts/snesmini/input_proxy/input_merge.c
		)
	endif()

	add_executable(bmsx_libretro_host
		${BMSX_LIBRETRO_HOST_DIR}/main.c
		${BMSX_LIBRETRO_HOST_DIR}/snesmini/clover.c
		${BMSX_LIBRETRO_HOST_DIR}/audio_output.c
		${BMSX_LIBRETRO_HOST_DIR}/audio_queue.c
		${BMSX_LIBRETRO_HOST_DIR}/core_options.c
		${BMSX_LIBRETRO_HOST_DIR}/core_session.c
		${BMSX_LIBRETRO_HOST_DIR}/frame_pacer.c
		${BMSX_LIBRETRO_HOST_DIR}/frame_timing.c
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
		${BMSX_LIBRETRO_HOST_DIR}
		${BMSX_LIBRETRO_DIR}
		${CMAKE_CURRENT_SOURCE_DIR}/../../third_party/cjson
	)

	if(BMSX_SNESMINI_TARGET)
		target_sources(bmsx_libretro_host PRIVATE ${BMSX_LIBRETRO_HOST_DIR}/snesmini/scanout.c)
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
	# Runners the test suites drive, and benchmarks. Tests protect contracts
	# through programs that both machines run; see tests/CONTRACTS.md.
	add_executable(bmsx_program_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/program_runner.cpp
	)
	target_link_libraries(bmsx_program_runner PRIVATE bmsx_host_support)

	add_executable(bmsx_execute_rom ../../tests/cpp/execute_rom.cpp)
	target_link_libraries(bmsx_execute_rom PRIVATE bmsx_core)
	if(BMSX_SNESMINI_TARGET)
		target_link_options(bmsx_execute_rom PRIVATE -static-libstdc++ -static-libgcc)
	endif()

	add_executable(bmsx_monitor_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/monitor_runner.cpp
		${CMAKE_CURRENT_SOURCE_DIR}/common/mmap_file.cpp
		${BMSX_LIBRETRO_DIR}/cartridge_media.cpp
	)
	target_link_libraries(bmsx_monitor_runner PRIVATE bmsx_host_support bmsx_rom_image)
	target_include_directories(bmsx_monitor_runner PRIVATE ${BMSX_LIBRETRO_DIR})

	# Rewind and replay: tests/conformance/runtime_replay.
	add_executable(bmsx_runtime_replay_conformance_runner
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/runtime_replay_conformance_runner.cpp
		${CMAKE_CURRENT_SOURCE_DIR}/common/mmap_file.cpp
		${BMSX_LIBRETRO_DIR}/cartridge_media.cpp
	)
	target_link_libraries(bmsx_runtime_replay_conformance_runner PRIVATE bmsx_host_support bmsx_rom_image)
	target_include_directories(bmsx_runtime_replay_conformance_runner PRIVATE ${BMSX_LIBRETRO_DIR})
	foreach(runner IN ITEMS host_rewind libretro_rewind)
		add_executable(bmsx_${runner}_conformance_runner
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/${runner}_conformance_runner.cpp
			${BMSX_LIBRETRO_CORE_SOURCES}
		)
		target_link_libraries(bmsx_${runner}_conformance_runner PRIVATE bmsx_host_support bmsx_blua32_tooling)
		target_include_directories(bmsx_${runner}_conformance_runner PRIVATE ${BMSX_LIBRETRO_DIR})
		if(BMSX_SNESMINI_TARGET)
			target_compile_definitions(bmsx_${runner}_conformance_runner PRIVATE BMSX_PLATFORM_SNESMINI=1)
			target_link_options(bmsx_${runner}_conformance_runner PRIVATE -static-libstdc++ -static-libgcc)
		endif()
	endforeach()
	target_sources(bmsx_libretro_rewind_conformance_runner PRIVATE ${BMSX_LIBRETRO_DIR}/entry.cpp)

	# Benchmarks.
	add_executable(bmsx_imgdec_throughput_benchmark
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/imgdec_throughput_benchmark.cpp
	)
	target_link_libraries(bmsx_imgdec_throughput_benchmark PRIVATE bmsx_core)
	add_executable(bmsx_table_lookup_benchmark
		${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/table_lookup_benchmark.cpp
	)
	target_link_libraries(bmsx_table_lookup_benchmark PRIVATE bmsx_core)
	if(UNIX AND NOT APPLE AND BMSX_ENABLE_GLES2)
		find_library(BMSX_TEST_EGL_LIBRARY EGL REQUIRED)
		add_executable(bmsx_runtime_execution_benchmark
			../../tests/cpp/runtime_execution_benchmark.cpp
			${BMSX_LIBRETRO_DIR}/cartridge_media.cpp
			${BMSX_LIBRETRO_DIR}/presentation_state.cpp)
		target_include_directories(bmsx_runtime_execution_benchmark PRIVATE ${BMSX_LIBRETRO_DIR})
		target_link_libraries(bmsx_runtime_execution_benchmark PRIVATE bmsx_host_support bmsx_rom_image ${BMSX_TEST_EGL_LIBRARY})
	endif()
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
	if(CMAKE_SYSTEM_NAME STREQUAL "Linux")
		add_executable(bmsx_trace_tick_cost
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/benchmarks/native_trace/replay.cpp
			${CMAKE_CURRENT_SOURCE_DIR}/common/mmap_file.cpp ${BMSX_LIBRETRO_DIR}/cartridge_media.cpp)
		target_include_directories(bmsx_trace_tick_cost PRIVATE ${BMSX_LIBRETRO_DIR})
		target_link_libraries(bmsx_trace_tick_cost PRIVATE bmsx_host_support bmsx_rom_image)
		add_executable(bmsx_luajit_compare_runner
			${CMAKE_CURRENT_SOURCE_DIR}/../../tests/cpp/luajit_compare_runner.cpp
		)
		target_link_libraries(bmsx_luajit_compare_runner PRIVATE bmsx_core)
		option(BMSX_COMPARE_ARM_TIMING_MODEL "Build the scalar comparison driver for gem5 ARM SE" OFF)
		if(BMSX_COMPARE_ARM_TIMING_MODEL)
			if(NOT CMAKE_SYSTEM_PROCESSOR MATCHES "^arm" OR NOT CMAKE_SIZEOF_VOID_P EQUAL 4)
				message(FATAL_ERROR "The ARM timing-model runner requires an ARM32 interpreter build")
			endif()
			enable_language(ASM)
			target_sources(bmsx_luajit_compare_runner PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/../../tests/benchmarks/native_trace/model/work.S)
			target_compile_definitions(bmsx_luajit_compare_runner PRIVATE BMSX_COMPARE_ARM_TIMING_MODEL)
			target_link_options(bmsx_luajit_compare_runner PRIVATE -static -no-pie)
		endif()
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
