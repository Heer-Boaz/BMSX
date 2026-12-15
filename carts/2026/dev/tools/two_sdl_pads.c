// Test driver only. Press virtual SDL switches in an unmodified WSL host.
// SDL presentation numbers include the BIOS. No guest state is read or written.
#define _GNU_SOURCE
#include <SDL.h>
#include <dlfcn.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>

static SDL_Joystick* pads[4];
enum { VERSUS = 1, COOP = 2, LATE = 4, ALL = 7 };
static unsigned route;
static unsigned frame;

int SDL_InitSubSystem(Uint32 flags) {
	static int (*init)(Uint32);
	if (!init) init = dlsym(RTLD_NEXT, "SDL_InitSubSystem");
	int rc = init(flags);
	if (rc == 0 && flags == SDL_INIT_GAMECONTROLLER && !pads[0]) {
		route = getenv("IC94_FIELD_JOIN") ? LATE : getenv("IC94_COOP") ? COOP : VERSUS;
		for (unsigned i = 0; i < 4; ++i) {
			int index = SDL_JoystickAttachVirtual(SDL_JOYSTICK_TYPE_GAMECONTROLLER,
				SDL_CONTROLLER_AXIS_MAX, SDL_CONTROLLER_BUTTON_MAX, 0);
			pads[i] = SDL_JoystickOpen(index);
			if (!pads[i]) abort();
		}
	}
	return rc;
}

static const struct {
	unsigned frame, port;
	SDL_GameControllerButton button;
	unsigned hold, routes;
} switches[] = {
	{100,0,SDL_CONTROLLER_BUTTON_RIGHTSHOULDER,8,ALL}, {130,0,SDL_CONTROLLER_BUTTON_START,8,ALL},
	{112,1,SDL_CONTROLLER_BUTTON_RIGHTSHOULDER,8,VERSUS|COOP}, {138,1,SDL_CONTROLLER_BUTTON_START,8,VERSUS|COOP},
	// On the eight-member row, right wraps P2 from 7 to P1's member 0.
	{525,1,SDL_CONTROLLER_BUTTON_DPAD_RIGHT,6,COOP},
	{600,0,SDL_CONTROLLER_BUTTON_A,8,ALL}, {600,1,SDL_CONTROLLER_BUTTON_B,8,VERSUS|COOP},
	// Across the top row from CIS to USA, independently of P1's stick.
	{950,1,SDL_CONTROLLER_BUTTON_DPAD_LEFT,6,COOP}, {967,1,SDL_CONTROLLER_BUTTON_DPAD_LEFT,6,COOP},
	{984,1,SDL_CONTROLLER_BUTTON_DPAD_LEFT,6,COOP}, {1001,1,SDL_CONTROLLER_BUTTON_DPAD_LEFT,6,COOP},
	{1018,1,SDL_CONTROLLER_BUTTON_DPAD_LEFT,6,COOP},
	{1090,0,SDL_CONTROLLER_BUTTON_B,8,ALL}, {1090,1,SDL_CONTROLLER_BUTTON_A,8,VERSUS|COOP},
	// The separate in-field join controller is still reachable from a one-credit boot.
	{1745,1,SDL_CONTROLLER_BUTTON_RIGHTSHOULDER,8,LATE}, {1770,1,SDL_CONTROLLER_BUTTON_START,8,LATE},
	{1810,1,SDL_CONTROLLER_BUTTON_A,8,LATE}, {1855,1,SDL_CONTROLLER_BUTTON_B,8,LATE},
	{1900,0,SDL_CONTROLLER_BUTTON_DPAD_RIGHT,40,ALL}, {1900,1,SDL_CONTROLLER_BUTTON_DPAD_UP,40,ALL},
	{1900,2,SDL_CONTROLLER_BUTTON_START,40,ALL}, {1900,3,SDL_CONTROLLER_BUTTON_BACK,40,ALL},
};

void SDL_RenderPresent(SDL_Renderer* renderer) {
	static void (*present)(SDL_Renderer*);
	if (!present) present = dlsym(RTLD_NEXT, "SDL_RenderPresent");
	present(renderer);
	if (!pads[0]) return;
	++frame;
	for (unsigned i = 0; i < sizeof(switches)/sizeof(switches[0]); ++i) {
		const unsigned begin = switches[i].frame;
		if (!(switches[i].routes & route)) continue;
		if (frame != begin && frame != begin + switches[i].hold) continue;
		if (SDL_JoystickSetVirtualButton(pads[switches[i].port], switches[i].button, frame == begin) != 0) abort();
		fprintf(stderr, "[intcup94-sdl] %u P%u button=%d down=%u\n", frame, switches[i].port+1, switches[i].button, frame==begin);
	}
}
