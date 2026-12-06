// Test driver only. Press virtual SDL switches in an unmodified WSL host.
// SDL presentation numbers include the BIOS. No guest state is read or written.
#define _GNU_SOURCE
#include <SDL.h>
#include <dlfcn.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>

static SDL_Joystick* pads[4];
static bool coop;
static unsigned frame;

int SDL_InitSubSystem(Uint32 flags) {
	static int (*init)(Uint32);
	if (!init) init = dlsym(RTLD_NEXT, "SDL_InitSubSystem");
	int rc = init(flags);
	if (rc == 0 && flags == SDL_INIT_GAMECONTROLLER && !pads[0]) {
		coop = getenv("IC94_COOP") != NULL;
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
	unsigned hold;
} switches[] = {
	{100,0,SDL_CONTROLLER_BUTTON_RIGHTSHOULDER,10}, {130,0,SDL_CONTROLLER_BUTTON_START,10},
	{500,1,SDL_CONTROLLER_BUTTON_RIGHTSHOULDER,10}, {525,1,SDL_CONTROLLER_BUTTON_START,10},
	{550,1,SDL_CONTROLLER_BUTTON_DPAD_RIGHT,6}, {565,1,SDL_CONTROLLER_BUTTON_A,8},
	{590,1,SDL_CONTROLLER_BUTTON_DPAD_LEFT,6}, {610,1,SDL_CONTROLLER_BUTTON_B,8},
	{696,0,SDL_CONTROLLER_BUTTON_DPAD_RIGHT,40}, {696,1,SDL_CONTROLLER_BUTTON_DPAD_UP,40},
	{696,2,SDL_CONTROLLER_BUTTON_START,40}, {696,3,SDL_CONTROLLER_BUTTON_BACK,40},
};

void SDL_RenderPresent(SDL_Renderer* renderer) {
	static void (*present)(SDL_Renderer*);
	if (!present) present = dlsym(RTLD_NEXT, "SDL_RenderPresent");
	present(renderer);
	if (!pads[0]) return;
	++frame;
	for (unsigned i = 0; i < sizeof(switches)/sizeof(switches[0]); ++i) {
		const unsigned begin = switches[i].frame;
		if (begin == 550 && coop) continue; // both use member zero, in different colours
		if (begin == 590 && !coop) continue; // P2 keeps the opponent's flag
		if (frame != begin && frame != begin + switches[i].hold) continue;
		if (SDL_JoystickSetVirtualButton(pads[switches[i].port], switches[i].button, frame == begin) != 0) abort();
		fprintf(stderr, "[intcup94-sdl] %u P%u button=%d down=%u\n", frame, switches[i].port+1, switches[i].button, frame==begin);
	}
}
