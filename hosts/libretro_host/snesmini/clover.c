#include "clover.h"

#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <zlib.h>

#include "host_fatal.h"
#include "input_devices.h"
#include "video_presenter.h"

void clover_read_arguments(BmsxClover* clover, int argc, char** argv) {
	for (int index = 0; index < argc; ++index) {
		const char* option = argv[index];
		const char** destination = NULL;
		if (strcmp(option, "--rollback-input-dir") == 0) destination = &clover->input_directory;
		else if (strcmp(option, "--rollback-output-dir") == 0) destination = &clover->output_directory;
		else if (strcmp(option, "--save-screenshot-on-quit") == 0) destination = &clover->screenshot_path;
		else if (strcmp(option, "--load-time-path") == 0) destination = &clover->input_time_path;
		else if (strcmp(option, "--save-time-path") == 0) destination = &clover->output_time_path;
		else if (strcmp(option, "--load-state-file") == 0) {
			// Clover's demo names a snapshot of the point it shows; the point's files are beside it.
			if (++index == argc) host_fatal("Clover option %s requires a value", option);
			*strrchr(argv[index], '/') = '\0';
			clover->input_directory = argv[index];
			clover->demo = true;
		}
		else if (strcmp(option, "--rollback-mode") == 0) {
			if (++index == argc) host_fatal("Clover option %s requires a value", option);
			clover->replay = strcmp(argv[index], "replay") == 0;
		}
		if (destination) {
			if (++index == argc) host_fatal("Clover option %s requires a value", option);
			*destination = argv[index];
		}
	}
}

// Reads a compressed file of at most capacity bytes. The caller frees the result.
static void* read_compressed(const char* directory, const char* name, size_t capacity, size_t* size) {
	char path[PATH_MAX];
	if (snprintf(path, sizeof(path), "%s/%s", directory, name) >= (int)sizeof(path)) return NULL;
	gzFile file = gzopen(path, "rb");
	if (!file) return NULL;
	void* data = malloc(capacity);
	if (!data) { gzclose(file); return NULL; }
	const int read_bytes = gzread(file, data, (unsigned)capacity);
	unsigned char extra;
	const int trailing_bytes = gzread(file, &extra, 1);
	const bool compressed = gzdirect(file) == 0;
	const int close_result = gzclose(file);
	if (read_bytes < 0 || trailing_bytes != 0 || !compressed || close_result != Z_OK) { free(data); return NULL; }
	*size = (size_t)read_bytes;
	return data;
}

static bool write_compressed(const char* directory, const char* name, const void* data, size_t size) {
	char path[PATH_MAX], temporary[PATH_MAX];
	if (snprintf(path, sizeof(path), "%s/%s", directory, name) >= (int)sizeof(path) ||
			snprintf(temporary, sizeof(temporary), "%s/%s.tmp", directory, name) >= (int)sizeof(temporary)) return false;
	gzFile file = gzopen(temporary, "wb1");
	if (!file) return false;
	const int written = gzwrite(file, data, (unsigned)size);
	const int close_result = gzclose(file);
	return written == (int)size && close_result == Z_OK && rename(temporary, path) == 0;
}

static bool load_recording(const BmsxClover* clover, const BmsxCoreSession* session, bool review) {
	size_t size;
	void* recording = read_compressed(clover->input_directory, "rewind", session->rewind_recording.size(), &size);
	if (!recording) return false;
	const bool loaded = session->rewind_recording.load(recording, size, review);
	free(recording);
	return loaded;
}

static bool load_state(const BmsxClover* clover, const BmsxLibretroApi* core) {
	const size_t capacity = core->retro_serialize_size();
	size_t size;
	void* state = read_compressed(clover->input_directory, "savestate", capacity, &size);
	if (!state) return false;
	const bool loaded = size == capacity && core->retro_unserialize(state, size);
	free(state);
	return loaded;
}

bool clover_load_state(BmsxClover* clover, const BmsxCoreSession* session) {
	if (clover->demo) return load_recording(clover, session, false);
	if (!clover->input_directory) return !clover->input_time_path;
	if (!clover->input_time_path) return false;
	// A point made without a recording resumes where it was made.
	if (!(clover->replay && load_recording(clover, session, true)) && !load_state(clover, &session->api)) return false;
	FILE* time_file = fopen(clover->input_time_path, "r");
	if (!time_file) return false;
	unsigned long long seconds;
	const bool read_time = fscanf(time_file, "%llu", &seconds) == 1;
	fclose(time_file);
	if (!read_time) return false;
	clover->previous_seconds = (uint64_t)seconds;
	return true;
}

bool clover_demo_ended(const BmsxCoreSession* session) {
	if (!session->rewind_recording.playing()) return true;
	for (unsigned port = 0; port < BMSX_LIBRETRO_JOYPAD_PORTS; ++port) {
		for (unsigned button = 0; button <= RETRO_DEVICE_ID_JOYPAD_R3; ++button) {
			if (input_devices_state(port, RETRO_DEVICE_JOYPAD, 0, button)) return true;
		}
	}
	return false;
}

bool clover_save_state(const BmsxClover* clover, const BmsxCoreSession* session, uint64_t elapsed_seconds) {
	if (clover->demo) return true;
	if (!clover->output_directory) return !clover->output_time_path && !clover->screenshot_path;
	if (!clover->output_time_path || !clover->screenshot_path) return false;
	const BmsxLibretroApi* core = &session->api;
	const size_t size = core->retro_serialize_size();
	void* state = malloc(size);
	if (!state) return false;
	const bool saved = core->retro_serialize(state, size) && write_compressed(clover->output_directory, "savestate", state, size);
	free(state);
	if (!saved) return false;
	FILE* time_file = fopen(clover->output_time_path, "w");
	if (!time_file) return false;
	const bool wrote_time = fprintf(time_file, "%llu", (unsigned long long)(clover->previous_seconds + elapsed_seconds)) > 0;
	const bool closed = fclose(time_file) == 0;
	if (!wrote_time || !closed || !video_presenter_save_screenshot(clover->screenshot_path)) return false;
	// Last: saving the recording leaves the machine at the recording's start.
	void* recording = malloc(session->rewind_recording.size());
	if (!recording) return false;
	const size_t recorded = session->rewind_recording.save(recording);
	const bool kept = recorded == 0 || write_compressed(clover->output_directory, "rewind", recording, recorded);
	free(recording);
	return kept;
}
