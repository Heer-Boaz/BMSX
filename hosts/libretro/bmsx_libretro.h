#ifndef BMSX_LIBRETRO_H
#define BMSX_LIBRETRO_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "libretro.h"

#define BMSX_LIBRETRO_JOYPAD_PORTS 4u

#ifdef __cplusplus
extern "C" {
#endif

/* BMSX private environment commands. The host and core are built together. */
#define BMSX_ENVIRONMENT_GET_SUPERVISOR_REQUEST_INTERFACE \
	(RETRO_ENVIRONMENT_PRIVATE | 0x4250u)
#define BMSX_ENVIRONMENT_SET_GX_UPLOAD_PROFILE_INTERFACE \
	(RETRO_ENVIRONMENT_PRIVATE | 0x4251u)
#define BMSX_ENVIRONMENT_SET_EXECUTION_DOMAIN_INTERFACE \
	(RETRO_ENVIRONMENT_PRIVATE | 0x4252u)
#define BMSX_ENVIRONMENT_GET_AUDIO_TRANSPORT_INTERFACE \
	(RETRO_ENVIRONMENT_PRIVATE | 0x4253u)
#define BMSX_ENVIRONMENT_SET_INPUT_LIFECYCLE_INTERFACE \
	(RETRO_ENVIRONMENT_PRIVATE | 0x4254u)
#define BMSX_ENVIRONMENT_SET_REWIND_RECORDING_INTERFACE \
	(RETRO_ENVIRONMENT_PRIVATE | 0x4255u)
#define BMSX_ENVIRONMENT_GET_SAVE_STORAGE_INTERFACE \
	(RETRO_ENVIRONMENT_PRIVATE | 0x4257u)
#define BMSX_ENVIRONMENT_SET_SHUTDOWN_REASON \
	(RETRO_ENVIRONMENT_PRIVATE | 0x4256u)
#define BMSX_ENVIRONMENT_SET_EXECUTION_PROFILE_INTERFACE \
	(RETRO_ENVIRONMENT_PRIVATE | 0x425au)
#define BMSX_ENVIRONMENT_SET_GUEST_PROGRESS_INTERFACE \
	(RETRO_ENVIRONMENT_PRIVATE | 0x4258u)
#define BMSX_ENVIRONMENT_SET_APU_PROFILE_INTERFACE \
	(RETRO_ENVIRONMENT_PRIVATE | 0x425bu)
/* The frontend reports the available surface, before fitting the core's
 * picture, at registration in retro_init and on window size changes. */
#define BMSX_ENVIRONMENT_SET_DISPLAY_ASPECT_CALLBACK \
	(RETRO_ENVIRONMENT_PRIVATE | 0x425cu)
typedef void (RETRO_CALLCONV *bmsx_display_aspect_t)(float aspect);
/* The frontend writes a bool. When true, retro_run never starts a second
 * guest tick after completing the first; a partial tick remains pending. */
#define BMSX_ENVIRONMENT_GET_SINGLE_GUEST_TICK \
	(RETRO_ENVIRONMENT_PRIVATE | 0x4259u)

/* Sent immediately before RETRO_ENVIRONMENT_SHUTDOWN. EXIT_GAME asks the
 * frontend to exit without a suspend point; SUSPEND requests one. A frontend
 * may ignore the reason and still receive the standard shutdown request. */
typedef uint32_t BmsxShutdownReason;
enum {
	BMSX_SHUTDOWN_REASON_UNSPECIFIED = 0,
	BMSX_SHUTDOWN_REASON_EXIT_GAME = 1,
	BMSX_SHUTDOWN_REASON_SUSPEND = 2,
};

typedef bool (RETRO_CALLCONV *bmsx_supervisor_request_line_t)(void);

typedef struct BmsxSupervisorRequestInterface {
	bmsx_supervisor_request_line_t request_line_high;
} BmsxSupervisorRequestInterface;

/* One core run on the active GLES backend. CPU-to-VRAM payload and host GL
 * transfers are distinct from the hybrid backend's scanout and texture upload.
 * Times are caller-side elapsed intervals, not GPU completion times. */
typedef struct BmsxGxUploadProfileFrame {
	uint64_t render_frame_serial;
	uint64_t cpu_to_vram_commands;
	uint64_t logical_bytes;
	uint64_t host_calls;
	uint64_t host_bytes;
	uint64_t elapsed_nanoseconds;
	uint64_t max_command_nanoseconds;
	uint64_t software_scanout_pixels;
	uint64_t software_scanout_nanoseconds;
	uint64_t scanout_upload_calls;
	uint64_t scanout_upload_bytes;
	uint64_t scanout_upload_nanoseconds;
} BmsxGxUploadProfileFrame;

typedef bool (RETRO_CALLCONV *bmsx_read_gx_upload_profile_frame_t)(
	uint64_t after_render_frame_serial,
	BmsxGxUploadProfileFrame* frame);

typedef struct BmsxGxUploadProfileInterface {
	bmsx_read_gx_upload_profile_frame_t read_frame;
} BmsxGxUploadProfileInterface;

/* Offered only by BMSX_DIAGNOSTIC_CPU_SLICES cores. Read synchronously after
 * content load and before unload. Reading has no execution or reset effects.
 * Scheduler position is raw signed machine time: reset/restore can move it
 * backwards. The remaining fields are host-only CPU-lifetime measurements,
 * never reset or restored with machine state. gc_max_step_nanoseconds is a
 * lifetime maximum, not a differenceable counter. gc_atomic_nanoseconds
 * overlaps its roots/trace/weak intervals; mark_again is a separate phase.
 * Cycles are CPU::run budget
 * consumption, not host time or a count of retired instructions.
 *
 * Opcode counts are admitted semantic attempts (faulting instructions count;
 * fetch faults do not). */
typedef struct BmsxExecutionProfile {
	int64_t scheduler_now_cycles;
	uint64_t cpu_slice_count;
	int64_t cpu_slice_consumed_cycles;
	uint64_t gc_collections;
	uint64_t gc_total_nanoseconds;
	uint64_t gc_roots_nanoseconds;
	uint64_t gc_trace_nanoseconds;
	uint64_t gc_weak_nanoseconds;
	uint64_t gc_sweep_nanoseconds;
	uint64_t gc_string_reclaim_nanoseconds;
	uint64_t gc_full_collections;
	uint64_t gc_steps;
	uint64_t gc_max_step_nanoseconds;
	uint64_t gc_steps_over_2ms;
	uint64_t gc_steps_over_8ms;
	uint64_t gc_mark_again_nanoseconds;
	uint64_t gc_atomic_nanoseconds;
	uint64_t interpreter_newt_count;
	uint64_t interpreter_call_count;
	uint64_t interpreter_setfield_count;
	uint64_t interpreter_concat_count;
	uint64_t interpreter_concatn_count;
} BmsxExecutionProfile;

typedef void (RETRO_CALLCONV *bmsx_read_execution_profile_t)(BmsxExecutionProfile* profile);

typedef struct BmsxExecutionProfileInterface {
	bmsx_read_execution_profile_t read_profile;
} BmsxExecutionProfileInterface;

typedef int32_t (RETRO_CALLCONV *bmsx_read_execution_domain_id_t)(void);

typedef struct BmsxExecutionDomainInterface {
	bmsx_read_execution_domain_id_t read_active_domain_id;
} BmsxExecutionDomainInterface;

/* Read synchronously with content loaded, outside retro_run. Positions are
 * machine state; reset or restore can move them backwards. */
typedef struct BmsxGuestProgress {
	int64_t tick_sequence;
	int64_t scheduler_cycles;
} BmsxGuestProgress;

typedef void (RETRO_CALLCONV *bmsx_read_guest_progress_t)(BmsxGuestProgress* progress);

typedef struct BmsxGuestProgressInterface {
	bmsx_read_guest_progress_t read_progress;
} BmsxGuestProgressInterface;

/* Offered by diagnostic cores. Read at measurement boundaries only. Sequence
 * and queued frames are positions, not totals. The three inner mix intervals
 * are included in render_ns. BADP includes interpolation, filter and gain. */
typedef struct BmsxApuProfile {
	int64_t sequence;
	uint64_t queued_frames;
	uint64_t frames, voice_frames, channel_frames, badp_voice_frames, filtered_voice_frames;
	uint64_t commands, plays, transfer_words;
	uint64_t render_ns, badp_voice_ns, other_voice_ns, output_ns;
	uint64_t command_ns, transfer_ns, resample_ns, delivery_ns;
} BmsxApuProfile;

typedef struct BmsxApuProfileInterface {
	void (RETRO_CALLCONV *read_profile)(BmsxApuProfile*);
} BmsxApuProfileInterface;

/* The rewind recording, for a frontend that keeps it with a suspended game:
 * the earliest retained state and the input recorded since. save writes at
 * most size() bytes, returns how many, and leaves the machine at that
 * earliest state; it returns 0 when nothing is being recorded. load puts the
 * machine at that state and plays the recording: with review, in rewind,
 * where the player can take over; without, as a presentation. playing tells
 * whether a loaded recording still plays. */
typedef struct BmsxRewindRecordingInterface {
	size_t (RETRO_CALLCONV *size)(void);
	size_t (RETRO_CALLCONV *save)(void* data);
	bool (RETRO_CALLCONV *load)(const void* data, size_t size, bool review);
	bool (RETRO_CALLCONV *playing)(void);
} BmsxRewindRecordingInterface;

/* Where the frontend keeps the saves that the menu makes of the loaded game,
 * each the bytes of one slot. read gives the first size bytes of a save, and
 * returns false when there are not that many. Without this interface the menu
 * has no saves. */
#define BMSX_SAVE_SLOTS 4u
typedef struct BmsxSaveStorageInterface {
	bool (RETRO_CALLCONV *read)(unsigned slot, void* data, size_t size);
	bool (RETRO_CALLCONV *write)(unsigned slot, const void* data, size_t size);
} BmsxSaveStorageInterface;

typedef void (RETRO_CALLCONV *bmsx_set_audio_transport_suspended_t)(bool suspended);

typedef struct BmsxAudioTransportInterface {
	bmsx_set_audio_transport_suspended_t set_suspended;
} BmsxAudioTransportInterface;

typedef void (RETRO_CALLCONV *bmsx_cancel_keyboard_input_t)(void);
typedef void (RETRO_CALLCONV *bmsx_cancel_gamepad_input_t)(unsigned port);

/* Published by retro_init and revoked with null callbacks before retro_deinit.
 * Frontends call synchronously before synthetic releases caused by focus loss
 * or device removal. A normal physical button/key release is not cancellation.
 * The keyboard is the merged physical-keyboard source; gamepad ports are the
 * same zero-based ports supplied to the standard input callbacks. */
typedef struct BmsxInputLifecycleInterface {
	bmsx_cancel_keyboard_input_t cancel_keyboard;
	bmsx_cancel_gamepad_input_t cancel_gamepad;
} BmsxInputLifecycleInterface;

#ifdef __cplusplus
}
#endif

#endif
