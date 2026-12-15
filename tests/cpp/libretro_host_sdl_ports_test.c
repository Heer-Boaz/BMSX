#include "input_devices.h"

#include <SDL.h>
#include <stdio.h>
#include <stdlib.h>

// Only the video owner is absent. SDL enumeration, event delivery,
// controller mapping and the libretro frontend callbacks are the real ones.
bool bmsx_video_context_refresh_drawable_size(void) { abort(); }
void video_presenter_surface_changed(void) { abort(); }
bool bmsx_video_context_window_point_to_surface(int x, int y, int* sx, int* sy) {
	(void)x; (void)y; (void)sx; (void)sy;
	return false;
}
void video_presenter_map_surface_point(int x, int y, int16_t* px, int16_t* py, bool* inside) {
	(void)x; (void)y; (void)px; (void)py; (void)inside;
	abort();
}

static unsigned cancelled;

static void check(bool passed, const char* message) {
	if (!passed) {
		fprintf(stderr, "%s (%s)\n", message, SDL_GetError());
		exit(EXIT_FAILURE);
	}
}

static void RETRO_CALLCONV cancel(unsigned port) { cancelled |= 1u << port; }

static SDL_Joystick* attach(void) {
	const int index = SDL_JoystickAttachVirtual(SDL_JOYSTICK_TYPE_GAMECONTROLLER,
			SDL_CONTROLLER_AXIS_MAX, SDL_CONTROLLER_BUTTON_MAX, 0);
	check(index >= 0 && SDL_IsGameController(index), "virtual RetroPad created");
	SDL_Joystick* stick = SDL_JoystickOpen(index);
	check(stick != NULL, "test owns physical switch handle");
	return stick;
}

static void expect_pads(uint16_t one, uint16_t two, uint16_t three, uint16_t four) {
	const uint16_t expected[4] = {one, two, three, four};
	input_devices_poll();
	for (unsigned port = 0; port < 4; ++port) {
		uint16_t actual = 0;
		for (unsigned id = 0; id < 16; ++id)
			actual |= input_devices_state(port, RETRO_DEVICE_JOYPAD, 0, id) << id;
		if (actual != expected[port]) {
			fprintf(stderr, "P%u: expected %04x, got %04x\n", port + 1, expected[port], actual);
			exit(EXIT_FAILURE);
		}
	}
}

int main(void) {
	SDL_SetHint(SDL_HINT_GAMECONTROLLER_IGNORE_DEVICES_EXCEPT, "0x0000/0x0000"); // SDL virtual pads, not operator devices
	SDL_SetHint(SDL_HINT_JOYSTICK_ALLOW_BACKGROUND_EVENTS, "1");
	check(SDL_Init(SDL_INIT_GAMECONTROLLER) == 0, "SDL input initialized");
	SDL_Joystick* sticks[4] = {attach(), NULL, NULL, NULL};
	sticks[1] = attach();
	input_devices_set_cancel_gamepad_callback(cancel);
	input_devices_open(BMSX_INPUT_DRIVER_SDL, true, NULL);
	sticks[2] = attach();
	sticks[3] = attach();
	const SDL_GameControllerButton buttons[] = {SDL_CONTROLLER_BUTTON_A, SDL_CONTROLLER_BUTTON_DPAD_RIGHT,
			SDL_CONTROLLER_BUTTON_X, SDL_CONTROLLER_BUTTON_START};
	const uint16_t a = 1u << RETRO_DEVICE_ID_JOYPAD_B, right = 1u << RETRO_DEVICE_ID_JOYPAD_RIGHT;
	const uint16_t x = 1u << RETRO_DEVICE_ID_JOYPAD_Y, start = 1u << RETRO_DEVICE_ID_JOYPAD_START;
	for (unsigned i = 0; i < 4; ++i)
		check(SDL_JoystickSetVirtualButton(sticks[i], buttons[i], SDL_PRESSED) == 0, "press independent switch");
	expect_pads(a, right, x, start);

	// SDL renumbers its device *indices* at removal but never its instance IDs.
	const SDL_JoystickID removed = SDL_JoystickInstanceID(sticks[1]);
	for (int i = 0; i < SDL_NumJoysticks(); ++i) {
		if (SDL_JoystickGetDeviceInstanceID(i) == removed) {
			check(SDL_JoystickDetachVirtual(i) == 0, "controller unplugged");
			break;
		}
	}
	SDL_JoystickClose(sticks[1]);
	expect_pads(a, 0, x, start);
	check(cancelled == 2, "only player two's pending gestures cancelled");
	sticks[1] = attach();
	check(SDL_JoystickSetVirtualButton(sticks[1], SDL_CONTROLLER_BUTTON_DPAD_UP, SDL_PRESSED) == 0, "replacement held");
	const uint16_t up = 1u << RETRO_DEVICE_ID_JOYPAD_UP;
	expect_pads(a, up, x, start);

	SDL_Event event = {.window = {.type = SDL_WINDOWEVENT, .event = SDL_WINDOWEVENT_FOCUS_LOST}};
	check(SDL_PushEvent(&event) == 1, "focus loss delivered");
	cancelled = 0;
	expect_pads(0, 0, 0, 0);
	check(cancelled == 15, "each active port cancelled on focus loss");
	event.window.event = SDL_WINDOWEVENT_FOCUS_GAINED;
	check(SDL_PushEvent(&event) == 1, "focus gain delivered");
	expect_pads(a, up, x, start);

	input_devices_close();
	for (unsigned i = 0; i < 4; ++i) SDL_JoystickClose(sticks[i]);
	SDL_Quit();
	puts("LIBRETRO-HOST-FOUR-SDL-PORTS:PASS");
	return 0;
}
