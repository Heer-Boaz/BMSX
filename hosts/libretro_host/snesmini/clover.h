#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "core_session.h"

typedef struct BmsxClover {
	const char* input_directory;
	const char* output_directory;
	const char* screenshot_path;
	const char* input_time_path;
	const char* output_time_path;
	uint64_t previous_seconds;
	bool replay;
	bool demo;
} BmsxClover;

void clover_read_arguments(BmsxClover* clover, int argc, char** argv);
// A suspend point holds the state it was made at and, when the core was recording, the rewind
// recording that led to it. Clover's Rewind resumes in that recording, and Clover's demo plays it.
bool clover_load_state(BmsxClover* clover, const BmsxCoreSession* session);
// The demo lasts until its recording has played or a button is pressed.
bool clover_demo_ended(const BmsxCoreSession* session);
bool clover_save_state(const BmsxClover* clover, const BmsxCoreSession* session, uint64_t elapsed_seconds);
