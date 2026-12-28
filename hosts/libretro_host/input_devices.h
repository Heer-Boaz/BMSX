#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "bmsx_libretro.h"
#include "video_context.h"

typedef enum BmsxInputDriverKind {
	BMSX_INPUT_DRIVER_EVDEV,
	BMSX_INPUT_DRIVER_SDL,
} BmsxInputDriverKind;

void input_devices_open(
		BmsxInputDriverKind driver,
		bool initial_focus,
		const BmsxVideoSurface* surface);
void input_devices_close(void);
void input_devices_set_cancel_gamepad_callback(bmsx_cancel_gamepad_input_t callback);

void input_devices_poll(void);
// One bit for every port with a gamepad.
unsigned input_devices_connected_ports(void);
int16_t input_devices_state(unsigned port, unsigned device, unsigned index, unsigned id);
bool input_devices_quit_requested(void);

void input_devices_remote_pointer(int x, int y);
void input_devices_remote_button(unsigned button, bool down);
void input_devices_remote_wheel(int delta_y);
void input_devices_remote_release(void);
