#define _GNU_SOURCE

#include "input_devices.h"

#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#ifdef BMSX_LIBRETRO_HOST_SDL
#include <SDL.h>
#endif
#include <linux/input.h>
#include <stdio.h>
#include <string.h>
#include <sys/inotify.h>
#include <sys/ioctl.h>
#include <time.h>
#include <unistd.h>

#include "host_fatal.h"
#include "keyboard_input.h"
#include "video_presenter.h"

enum {
	kMaximumInputDevices = KEYBOARD_INPUT_EVDEV_SOURCE_COUNT,
	kMouseButtonPrimary = 1 << 0,
	kMouseButtonSecondary = 1 << 1,
	kMouseButtonAux = 1 << 2,
	kMouseButtonBack = 1 << 3,
	kMouseButtonForward = 1 << 4,
};

static const uint64_t kExitComboHoldMilliseconds = 2000;
static const uint16_t kPadDirections = (1u << RETRO_DEVICE_ID_JOYPAD_UP) | (1u << RETRO_DEVICE_ID_JOYPAD_DOWN)
	| (1u << RETRO_DEVICE_ID_JOYPAD_LEFT) | (1u << RETRO_DEVICE_ID_JOYPAD_RIGHT);

// An axis that the device does not have keeps an empty range.
typedef struct EvdevAxis {
	int32_t value;
	int32_t minimum;
	int32_t maximum;
} EvdevAxis;

typedef struct InputDevice {
	const char* path;
	int fd;
	EvdevAxis hat[2];
	EvdevAxis sticks[2][2];
	bool has_dpad;
	bool clovercon_buttons;
	bool needs_pad_port;
	unsigned pad_port;
	uint16_t pad_state;
	uint16_t published_pad_state;
} InputDevice;

typedef struct RemotePointer {
	bool active;
	int x;
	int y;
	int pending_x;
	int pending_y;
	int pending_wheel;
	int delta_x;
	int delta_y;
	int wheel;
	uint8_t buttons;
	int16_t pointer_x;
	int16_t pointer_y;
	bool inside;
} RemotePointer;

typedef struct InputDevices {
	BmsxInputDriverKind driver;
	const BmsxVideoSurface* surface;
	InputDevice devices[kMaximumInputDevices];
	char paths[kMaximumInputDevices][64];
	size_t device_count;
	int evdev_watch_fd;
	bool evdev_watch_active;
	unsigned connected_ports;
	uint16_t pad_states[BMSX_LIBRETRO_JOYPAD_PORTS];
	int16_t sticks[BMSX_LIBRETRO_JOYPAD_PORTS][2][2];
	int32_t mouse_absolute_x;
	int32_t mouse_absolute_y;
	int32_t mouse_delta_x;
	int32_t mouse_delta_y;
	int32_t mouse_wheel_y;
	uint8_t mouse_buttons;
	bool mouse_position_valid;
	int16_t pointer_x;
	int16_t pointer_y;
	bool pointer_inside_game_viewport;
	RemotePointer remote;
	uint64_t exit_combo_start_milliseconds;
	bool quit_requested;
#ifdef BMSX_LIBRETRO_HOST_SDL
	struct {
		SDL_GameController* handle;
		SDL_JoystickID id;
	} controllers[BMSX_LIBRETRO_JOYPAD_PORTS];
	bool focused;
#endif
} InputDevices;

static InputDevices g_input_devices;
static bmsx_cancel_gamepad_input_t g_cancel_gamepad_input;

void input_devices_set_cancel_gamepad_callback(bmsx_cancel_gamepad_input_t callback) {
	g_cancel_gamepad_input = callback;
}

static uint64_t monotonic_milliseconds(void) {
	struct timespec time;
	clock_gettime(CLOCK_MONOTONIC, &time);
	return (uint64_t)time.tv_sec * 1000ull + (uint64_t)time.tv_nsec / 1000000ull;
}

static int clamp_int(int value, int minimum, int maximum) {
	if (value < minimum) return minimum;
	if (value > maximum) return maximum;
	return value;
}

static void reset_mouse_frame_state(void) {
	g_input_devices.mouse_delta_x = 0;
	g_input_devices.mouse_delta_y = 0;
	g_input_devices.mouse_wheel_y = 0;
}

static void clamp_mouse_position_to_surface(void) {
	InputDevices* input = &g_input_devices;
	input->mouse_absolute_x = clamp_int(
			input->mouse_absolute_x,
			0,
			input->surface->width - 1);
	input->mouse_absolute_y = clamp_int(
			input->mouse_absolute_y,
			0,
			input->surface->height - 1);
}

static void add_mouse_relative_delta(int x, int y) {
	InputDevices* input = &g_input_devices;
	input->mouse_delta_x += x;
	input->mouse_delta_y += y;
	if (!input->mouse_position_valid) {
		input->mouse_absolute_x = 0;
		input->mouse_absolute_y = 0;
		input->mouse_position_valid = true;
	}
	input->mouse_absolute_x += x;
	input->mouse_absolute_y += y;
	clamp_mouse_position_to_surface();
}

static void update_pointer_from_surface(void) {
	InputDevices* input = &g_input_devices;
	if (!input->mouse_position_valid) {
		input->pointer_x = 0;
		input->pointer_y = 0;
		input->pointer_inside_game_viewport = false;
		return;
	}
	video_presenter_map_surface_point(
			input->mouse_absolute_x,
			input->mouse_absolute_y,
			&input->pointer_x,
			&input->pointer_y,
			&input->pointer_inside_game_viewport);
}

static uint8_t map_evdev_key_to_mouse(uint16_t code) {
	switch (code) {
		case BTN_LEFT:
			return kMouseButtonPrimary;
		case BTN_RIGHT:
			return kMouseButtonSecondary;
		case BTN_MIDDLE:
			return kMouseButtonAux;
		case BTN_SIDE:
			return kMouseButtonBack;
		case BTN_EXTRA:
			return kMouseButtonForward;
		default:
			return 0;
	}
}

static uint16_t map_evdev_key_to_pad(uint16_t code, bool clovercon_buttons) {
	switch (code) {
#ifdef BTN_TRIGGER_HAPPY3
		case BTN_TRIGGER_HAPPY3:
#endif
		case BTN_DPAD_UP:
			return (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_UP);
#ifdef BTN_TRIGGER_HAPPY4
		case BTN_TRIGGER_HAPPY4:
#endif
		case BTN_DPAD_DOWN:
			return (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_DOWN);
#ifdef BTN_TRIGGER_HAPPY1
		case BTN_TRIGGER_HAPPY1:
#endif
		case BTN_DPAD_LEFT:
			return (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_LEFT);
#ifdef BTN_TRIGGER_HAPPY2
		case BTN_TRIGGER_HAPPY2:
#endif
		case BTN_DPAD_RIGHT:
			return (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_RIGHT);
		case BTN_TL:
			return (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_L);
		case BTN_TR:
			return (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_R);
		case BTN_TL2:
			return (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_L2);
		case BTN_TR2:
			return (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_R2);
		case BTN_START:
			return (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_START);
		case BTN_SELECT:
			return (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_SELECT);
		case BTN_SOUTH:
			return (uint16_t)(1u << (clovercon_buttons ? RETRO_DEVICE_ID_JOYPAD_A : RETRO_DEVICE_ID_JOYPAD_B));
		case BTN_EAST:
			return (uint16_t)(1u << (clovercon_buttons ? RETRO_DEVICE_ID_JOYPAD_B : RETRO_DEVICE_ID_JOYPAD_A));
		case BTN_NORTH:
			return (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_X);
		case BTN_WEST:
			return (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_Y);
		default:
			return 0;
	}
}

// The kernel also answers for an axis that the device does not have, with zeros.
static EvdevAxis read_evdev_axis(int fd, unsigned code) {
	struct input_absinfo axis = {0};
	ioctl(fd, EVIOCGABS(code), &axis);
	return (EvdevAxis){axis.value, axis.minimum, axis.maximum};
}

static void open_evdev_device(const char* path) {
	InputDevices* input = &g_input_devices;
	size_t slot = input->device_count;
	for (size_t index = 0; index < input->device_count; ++index) {
		if (input->devices[index].fd >= 0 && strcmp(input->devices[index].path, path) == 0) return;
		if (input->devices[index].fd < 0 && slot == input->device_count) slot = index;
	}
	if (slot == kMaximumInputDevices) return;
	const int fd = open(path, O_RDONLY | O_NONBLOCK);
	if (fd < 0) {
		fprintf(stderr, "[libretro-host] Failed to open %s: %s\n", path, strerror(errno));
		return;
	}
	InputDevice device = {.fd = fd};
	// Clovercon reports Nintendo A/B labels as BTN_A/B instead of the Linux
	// south/east positions. Its X/Y codes already match north/west positions.
	char name[64];
	device.clovercon_buttons = ioctl(fd, EVIOCGNAME(sizeof(name)), name) >= 0
		&& strncmp(name, "Nintendo Clovercon - controller", sizeof("Nintendo Clovercon - controller") - 1) == 0;
	// Only EV_KEY nodes with mapped pad buttons own a RetroPad port.
	// An ABS_X/Y tablet, a keyboard or a composite HID mouse must not
	// consume a player's port. Numbered Clovercons prefer their socket.
	uint8_t key_bits[(KEY_MAX + 8) / 8] = {0};
	uint16_t pad_buttons = 0;
	if (ioctl(fd, EVIOCGBIT(EV_KEY, sizeof(key_bits)), key_bits) >= 0) {
		for (unsigned code = BTN_MISC; code <= KEY_MAX; ++code) {
			if (key_bits[code / 8] & (1u << (code % 8))) pad_buttons |= map_evdev_key_to_pad(code, false);
		}
	}
	device.needs_pad_port = pad_buttons != 0;
	device.pad_port = BMSX_LIBRETRO_JOYPAD_PORTS;
	if (device.clovercon_buttons) {
		const char* number = name + sizeof("Nintendo Clovercon - controller") - 1;
		if ((unsigned)(number[0] - '1') < BMSX_LIBRETRO_JOYPAD_PORTS && number[1] == '\0')
			device.pad_port = (unsigned)(number[0] - '1');
	}
	uint8_t pressed[(KEY_MAX + 8) / 8] = {0};
	if (ioctl(fd, EVIOCGKEY(sizeof(pressed)), pressed) >= 0) {
		for (unsigned code = BTN_MISC; code <= KEY_MAX; ++code) {
			if (pressed[code / 8] & (1u << (code % 8))) {
				device.pad_state |= map_evdev_key_to_pad(code, device.clovercon_buttons);
			}
		}
	}
	snprintf(
			input->paths[slot],
			sizeof(input->paths[slot]),
			"%s",
			path);
	device.path = input->paths[slot];
	device.hat[0] = read_evdev_axis(fd, ABS_HAT0X);
	device.hat[1] = read_evdev_axis(fd, ABS_HAT0Y);
	device.sticks[RETRO_DEVICE_INDEX_ANALOG_LEFT][RETRO_DEVICE_ID_ANALOG_X] = read_evdev_axis(fd, ABS_X);
	device.sticks[RETRO_DEVICE_INDEX_ANALOG_LEFT][RETRO_DEVICE_ID_ANALOG_Y] = read_evdev_axis(fd, ABS_Y);
	device.sticks[RETRO_DEVICE_INDEX_ANALOG_RIGHT][RETRO_DEVICE_ID_ANALOG_X] = read_evdev_axis(fd, ABS_RX);
	device.sticks[RETRO_DEVICE_INDEX_ANALOG_RIGHT][RETRO_DEVICE_ID_ANALOG_Y] = read_evdev_axis(fd, ABS_RY);
	device.has_dpad = (pad_buttons & kPadDirections) != 0 || device.hat[0].maximum > device.hat[0].minimum;
	input->devices[slot] = device;
	if (slot == input->device_count) ++input->device_count;
	fprintf(stderr, "[libretro-host] input %s opened%s\n", path, device.clovercon_buttons ? " (Clovercon)" : "");
}

// A discovery batch has no player order (readdir/inotify). Preserve live
// assignments, seat new numbered Clovercons first, then fill the free ports.
static void assign_evdev_ports(void) {
	InputDevices* input = &g_input_devices;
	unsigned occupied = input->connected_ports;
	for (size_t i = 0; i < input->device_count; ++i) {
		InputDevice* d = &input->devices[i];
		if (d->needs_pad_port && d->pad_port < BMSX_LIBRETRO_JOYPAD_PORTS && !(occupied & (1u << d->pad_port))) {
			occupied |= 1u << d->pad_port;
			d->needs_pad_port = false;
		}
	}
	for (size_t i = 0; i < input->device_count; ++i) {
		InputDevice* d = &input->devices[i];
		if (d->needs_pad_port) {
			unsigned port = 0;
			while (port < BMSX_LIBRETRO_JOYPAD_PORTS && (occupied & (1u << port))) ++port;
			d->pad_port = port;
			d->needs_pad_port = false;
			if (port < BMSX_LIBRETRO_JOYPAD_PORTS) occupied |= 1u << port;
		}
	}
	input->connected_ports = occupied;
}

static void open_evdev_devices(void) {
	DIR* directory = opendir("/dev/input");
	if (!directory) host_fatal("Cannot open /dev/input: %s", strerror(errno));
	struct dirent* entry = NULL;
	while ((entry = readdir(directory)) != NULL) {
		if (strncmp(entry->d_name, "event", 5) != 0) {
			continue;
		}
		char path[64];
		const size_t prefix_length = sizeof("/dev/input/") - 1;
		const size_t maximum_name_length = sizeof(path) - prefix_length - 1;
		snprintf(path, sizeof(path), "/dev/input/%.*s", (int)maximum_name_length, entry->d_name);
		open_evdev_device(path);
	}
	closedir(directory);
}

static void poll_evdev_hotplug(void) {
	union { char bytes[4096]; struct inotify_event aligned; } buffer;
	for (;;) {
		const ssize_t count = read(g_input_devices.evdev_watch_fd, buffer.bytes, sizeof(buffer.bytes));
		if (count < 0 && errno == EINTR) continue;
		if (count < 0 && errno == EAGAIN) return;
		if (count <= 0) host_fatal("Cannot read evdev device notifications: %s", strerror(errno));
		for (size_t offset = 0; offset < (size_t)count;) {
			const struct inotify_event* event = (const struct inotify_event*)(buffer.bytes + offset);
			if (event->mask & IN_Q_OVERFLOW) {
				open_evdev_devices();
			} else if ((event->mask & (IN_CREATE | IN_MOVED_TO)) && strncmp(event->name, "event", 5) == 0) {
				char path[64];
				snprintf(path, sizeof(path), "/dev/input/%.*s", (int)(sizeof(path) - sizeof("/dev/input/")), event->name);
				open_evdev_device(path);
			}
			offset += sizeof(*event) + event->len;
		}
		assign_evdev_ports();
	}
}

static void close_evdev_device(InputDevice* device, size_t index) {
	if (device->pad_port < BMSX_LIBRETRO_JOYPAD_PORTS && (device->pad_state | device->published_pad_state) != 0 && g_cancel_gamepad_input) {
		g_cancel_gamepad_input(device->pad_port);
	}
	keyboard_input_release_source(
			KEYBOARD_INPUT_SOURCE_EVDEV_FIRST + (unsigned)index);
	close(device->fd);
	device->fd = -1;
	if (device->pad_port < BMSX_LIBRETRO_JOYPAD_PORTS) g_input_devices.connected_ports &= ~(1u << device->pad_port);
	device->pad_state = 0;
	device->published_pad_state = 0;
}

static void finalize_pad_state(const uint16_t pads[BMSX_LIBRETRO_JOYPAD_PORTS]) {
	InputDevices* input = &g_input_devices;
	memcpy(input->pad_states, pads, sizeof(input->pad_states));
	const uint16_t pad_state = pads[0];
	const bool exit_combo_down =
			(pad_state & (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_START)) &&
			(pad_state & (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_L)) &&
			(pad_state & (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_R));
	if (!exit_combo_down) {
		input->exit_combo_start_milliseconds = 0;
		return;
	}
	const uint64_t now = monotonic_milliseconds();
	if (!input->exit_combo_start_milliseconds) {
		input->exit_combo_start_milliseconds = now;
		return;
	}
	if (now - input->exit_combo_start_milliseconds >=
			kExitComboHoldMilliseconds) {
		fprintf(
				stderr,
				"[libretro-host] exit combo held %llums, exiting\n",
				(unsigned long long)(
					now - input->exit_combo_start_milliseconds));
		input->quit_requested = true;
		input->exit_combo_start_milliseconds = 0;
	}
}

static uint16_t evdev_axis_buttons(const EvdevAxis* axis, unsigned negative, unsigned positive) {
	const int64_t range = (int64_t)axis->maximum - axis->minimum;
	const int64_t midpoint = axis->minimum + range / 2;
	if (axis->value < midpoint - range / 8) return (uint16_t)(1u << negative);
	if (axis->value > midpoint + range / 8) return (uint16_t)(1u << positive);
	return 0;
}

static int16_t evdev_stick_position(const EvdevAxis* axis) {
	const int64_t range = (int64_t)axis->maximum - axis->minimum;
	if (range <= 0) return 0;
	const int64_t offset = (int64_t)axis->value * 2 - axis->minimum - axis->maximum;
	return (int16_t)(offset * (offset < 0 ? -(int64_t)INT16_MIN : INT16_MAX) / range);
}

static void poll_evdev_devices(void) {
	InputDevices* input = &g_input_devices;
	uint16_t pad_states[BMSX_LIBRETRO_JOYPAD_PORTS] = {0};
	memset(input->sticks, 0, sizeof(input->sticks));
	reset_mouse_frame_state();
	for (size_t index = 0; index < input->device_count; ++index) {
		InputDevice* device = &input->devices[index];
		if (device->fd < 0) {
			continue;
		}
		struct input_event event;
		for (;;) {
			const ssize_t bytes = read(device->fd, &event, sizeof(event));
			if (bytes < 0) {
				if (errno == EAGAIN || errno == EWOULDBLOCK) {
					break;
				}
				if (errno == ENODEV) {
					close_evdev_device(device, index);
					break;
				}
				host_fatal(
						"read(%s) failed: %s",
						device->path,
						strerror(errno));
			}
			if (!bytes) {
				close_evdev_device(device, index);
				break;
			}
			if ((size_t)bytes != sizeof(event)) {
				host_fatal("Short read from %s: %zd", device->path, bytes);
			}
			if (event.type == EV_KEY) {
				const enum retro_key keyboard_key =
						keyboard_input_key_from_evdev(event.code);
				if (keyboard_key != RETROK_UNKNOWN &&
						(event.value == 0 || event.value == 1)) {
					keyboard_input_post(
							KEYBOARD_INPUT_SOURCE_EVDEV_FIRST +
								(unsigned)index,
							keyboard_key,
							event.value != 0);
				}
				const uint8_t mouse_button =
						map_evdev_key_to_mouse(event.code);
				if (mouse_button) {
					if (event.value) {
						input->mouse_buttons |= mouse_button;
					} else {
						input->mouse_buttons &= (uint8_t)~mouse_button;
					}
				}
				const uint16_t pad_button = map_evdev_key_to_pad(event.code, device->clovercon_buttons);
				if (pad_button) {
					if (event.value) {
						device->pad_state |= pad_button;
					} else {
						device->pad_state &= (uint16_t)~pad_button;
					}
				}
			} else if (event.type == EV_ABS) {
				switch (event.code) {
					case ABS_HAT0X:
						device->hat[0].value = event.value;
						break;
					case ABS_HAT0Y:
						device->hat[1].value = event.value;
						break;
					case ABS_X:
						device->sticks[RETRO_DEVICE_INDEX_ANALOG_LEFT][RETRO_DEVICE_ID_ANALOG_X].value = event.value;
						break;
					case ABS_Y:
						device->sticks[RETRO_DEVICE_INDEX_ANALOG_LEFT][RETRO_DEVICE_ID_ANALOG_Y].value = event.value;
						break;
					case ABS_RX:
						device->sticks[RETRO_DEVICE_INDEX_ANALOG_RIGHT][RETRO_DEVICE_ID_ANALOG_X].value = event.value;
						break;
					case ABS_RY:
						device->sticks[RETRO_DEVICE_INDEX_ANALOG_RIGHT][RETRO_DEVICE_ID_ANALOG_Y].value = event.value;
						break;
					default:
						break;
				}
			} else if (event.type == EV_REL) {
				switch (event.code) {
					case REL_X:
						add_mouse_relative_delta(event.value, 0);
						break;
					case REL_Y:
						add_mouse_relative_delta(0, event.value);
						break;
					case REL_WHEEL:
						input->mouse_wheel_y -= event.value;
						break;
					default:
						break;
				}
			}
		}
		if (device->fd < 0) {
			continue;
		}
		if (device->pad_port == BMSX_LIBRETRO_JOYPAD_PORTS) continue;
		// On a gamepad without a D-pad, ABS_X/Y is the D-pad.
		const EvdevAxis* directions = device->has_dpad ? device->hat : device->sticks[RETRO_DEVICE_INDEX_ANALOG_LEFT];
		device->published_pad_state = device->pad_state
			| evdev_axis_buttons(&directions[0], RETRO_DEVICE_ID_JOYPAD_LEFT, RETRO_DEVICE_ID_JOYPAD_RIGHT)
			| evdev_axis_buttons(&directions[1], RETRO_DEVICE_ID_JOYPAD_UP, RETRO_DEVICE_ID_JOYPAD_DOWN);
		pad_states[device->pad_port] = device->published_pad_state;
		if (device->has_dpad) {
			for (unsigned stick = 0; stick < 2; ++stick) {
				for (unsigned axis = 0; axis < 2; ++axis)
					input->sticks[device->pad_port][stick][axis] = evdev_stick_position(&device->sticks[stick][axis]);
			}
		}
	}
	update_pointer_from_surface();
	finalize_pad_state(pad_states);
}

#ifdef BMSX_LIBRETRO_HOST_SDL
typedef struct SdlControllerPadBinding {
	SDL_GameControllerButton controller_button;
	uint16_t pad_button;
} SdlControllerPadBinding;

static uint8_t map_sdl_mouse_buttons(uint32_t buttons) {
	uint8_t mapped = 0;
	if (buttons & SDL_BUTTON(SDL_BUTTON_LEFT)) mapped |= kMouseButtonPrimary;
	if (buttons & SDL_BUTTON(SDL_BUTTON_RIGHT)) mapped |= kMouseButtonSecondary;
	if (buttons & SDL_BUTTON(SDL_BUTTON_MIDDLE)) mapped |= kMouseButtonAux;
	if (buttons & SDL_BUTTON(SDL_BUTTON_X1)) mapped |= kMouseButtonBack;
	if (buttons & SDL_BUTTON(SDL_BUTTON_X2)) mapped |= kMouseButtonForward;
	return mapped;
}

static void open_sdl_controller(int device_index) {
	InputDevices* input = &g_input_devices;
	const SDL_JoystickID id = SDL_JoystickGetDeviceInstanceID(device_index);
	unsigned free_port = BMSX_LIBRETRO_JOYPAD_PORTS;
	for (unsigned port = 0; port < BMSX_LIBRETRO_JOYPAD_PORTS; ++port) {
		if (input->controllers[port].handle) {
			if (input->controllers[port].id == id) return; // startup enumeration plus DEVICEADDED
		} else if (free_port == BMSX_LIBRETRO_JOYPAD_PORTS) free_port = port;
	}
	if (free_port == BMSX_LIBRETRO_JOYPAD_PORTS) return;
	SDL_GameController* handle = SDL_GameControllerOpen(device_index);
	if (!handle) return;
	input->controllers[free_port].handle = handle;
	input->controllers[free_port].id = id;
	input->connected_ports |= 1u << free_port;
	fprintf(stderr, "[libretro-host] SDL gamepad %u: %s\n", free_port + 1, SDL_GameControllerName(handle));
}

static void close_sdl_controller(unsigned port) {
	if (g_cancel_gamepad_input) g_cancel_gamepad_input(port);
	SDL_GameControllerClose(g_input_devices.controllers[port].handle);
	g_input_devices.controllers[port].handle = NULL;
	g_input_devices.connected_ports &= ~(1u << port);
}

static void set_mouse_absolute_position(int x, int y, bool update_delta) {
	InputDevices* input = &g_input_devices;
	const bool had_previous = input->mouse_position_valid;
	const int previous_x = input->mouse_absolute_x;
	const int previous_y = input->mouse_absolute_y;
	input->mouse_absolute_x = x;
	input->mouse_absolute_y = y;
	input->mouse_position_valid = true;
	clamp_mouse_position_to_surface();
	if (update_delta && had_previous) {
		input->mouse_delta_x = input->mouse_absolute_x - previous_x;
		input->mouse_delta_y = input->mouse_absolute_y - previous_y;
	}
}

static void update_sdl_mouse_position(void) {
	InputDevices* input = &g_input_devices;
	int window_x = 0;
	int window_y = 0;
	input->mouse_buttons = map_sdl_mouse_buttons(
			SDL_GetMouseState(&window_x, &window_y));
	int surface_x = 0;
	int surface_y = 0;
	if (!bmsx_video_context_window_point_to_surface(
			window_x,
			window_y,
			&surface_x,
			&surface_y)) {
		return;
	}
	set_mouse_absolute_position(surface_x, surface_y, true);
	video_presenter_map_surface_point(
			surface_x,
			surface_y,
			&input->pointer_x,
			&input->pointer_y,
			&input->pointer_inside_game_viewport);
}

static uint16_t sdl_controller_pad_state(SDL_GameController* controller) {
	static const SdlControllerPadBinding bindings[] = {
		{SDL_CONTROLLER_BUTTON_DPAD_UP, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_UP)},
		{SDL_CONTROLLER_BUTTON_DPAD_DOWN, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_DOWN)},
		{SDL_CONTROLLER_BUTTON_DPAD_LEFT, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_LEFT)},
		{SDL_CONTROLLER_BUTTON_DPAD_RIGHT, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_RIGHT)},
		{SDL_CONTROLLER_BUTTON_LEFTSHOULDER, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_L)},
		{SDL_CONTROLLER_BUTTON_RIGHTSHOULDER, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_R)},
		{SDL_CONTROLLER_BUTTON_START, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_START)},
		{SDL_CONTROLLER_BUTTON_BACK, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_SELECT)},
		{SDL_CONTROLLER_BUTTON_A, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_B)},
		{SDL_CONTROLLER_BUTTON_B, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_A)},
		{SDL_CONTROLLER_BUTTON_X, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_Y)},
		{SDL_CONTROLLER_BUTTON_Y, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_X)},
		{SDL_CONTROLLER_BUTTON_LEFTSTICK, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_L3)},
		{SDL_CONTROLLER_BUTTON_RIGHTSTICK, (uint16_t)(1u << RETRO_DEVICE_ID_JOYPAD_R3)},
	};
	uint16_t pad_state = 0;
	for (size_t index = 0;
			index < sizeof(bindings) / sizeof(bindings[0]);
			++index) {
		if (SDL_GameControllerGetButton(
				controller,
				bindings[index].controller_button)) {
			pad_state |= bindings[index].pad_button;
		}
	}
	return pad_state;
}

static void handle_sdl_window_event(const SDL_WindowEvent* event) {
	InputDevices* input = &g_input_devices;
	switch (event->event) {
		case SDL_WINDOWEVENT_FOCUS_LOST:
			for (unsigned port = 0; port < BMSX_LIBRETRO_JOYPAD_PORTS; ++port) {
				if (input->controllers[port].handle && g_cancel_gamepad_input) g_cancel_gamepad_input(port);
			}
			input->focused = false;
			input->mouse_buttons = 0;
			input->mouse_wheel_y = 0;
			keyboard_input_release_source(KEYBOARD_INPUT_SOURCE_SDL);
			break;
		case SDL_WINDOWEVENT_FOCUS_GAINED:
			input->focused = true;
			break;
		case SDL_WINDOWEVENT_SIZE_CHANGED:
		case SDL_WINDOWEVENT_DISPLAY_CHANGED:
			if (bmsx_video_context_refresh_drawable_size()) {
				video_presenter_surface_changed();
				clamp_mouse_position_to_surface();
			}
			break;
		default:
			break;
	}
}

static void poll_sdl_devices(void) {
	InputDevices* input = &g_input_devices;
	SDL_PumpEvents();
	reset_mouse_frame_state();
	SDL_Event event;
	while (SDL_PollEvent(&event)) {
		switch (event.type) {
			case SDL_QUIT:
				input->quit_requested = true;
				break;
			case SDL_KEYDOWN:
			case SDL_KEYUP:
				if (!event.key.repeat) {
					const enum retro_key keyboard_key =
							keyboard_input_key_from_sdl(
								event.key.keysym.scancode);
					if (keyboard_key != RETROK_UNKNOWN) {
						keyboard_input_post(
								KEYBOARD_INPUT_SOURCE_SDL,
								keyboard_key,
								event.type == SDL_KEYDOWN);
					}
				}
				break;
			case SDL_WINDOWEVENT:
				handle_sdl_window_event(&event.window);
				break;
			case SDL_CONTROLLERDEVICEADDED:
				open_sdl_controller(event.cdevice.which);
				break;
			case SDL_CONTROLLERDEVICEREMOVED:
				for (unsigned port = 0; port < BMSX_LIBRETRO_JOYPAD_PORTS; ++port) {
					if (input->controllers[port].handle && input->controllers[port].id == event.cdevice.which) {
						close_sdl_controller(port);
						break;
					}
				}
				break;
			case SDL_MOUSEWHEEL: {
				int wheel_y = event.wheel.y;
				if (event.wheel.direction == SDL_MOUSEWHEEL_FLIPPED) {
					wheel_y = -wheel_y;
				}
				input->mouse_wheel_y -= wheel_y;
				break;
			}
			default:
				break;
		}
	}
	uint16_t pads[BMSX_LIBRETRO_JOYPAD_PORTS] = {0};
	memset(input->sticks, 0, sizeof(input->sticks));
	if (input->focused) {
		update_sdl_mouse_position();
		for (unsigned port = 0; port < BMSX_LIBRETRO_JOYPAD_PORTS; ++port) {
			SDL_GameController* controller = input->controllers[port].handle;
			if (!controller) continue;
			pads[port] = sdl_controller_pad_state(controller);
			int16_t (*sticks)[2] = input->sticks[port];
			sticks[RETRO_DEVICE_INDEX_ANALOG_LEFT][RETRO_DEVICE_ID_ANALOG_X] = SDL_GameControllerGetAxis(controller, SDL_CONTROLLER_AXIS_LEFTX);
			sticks[RETRO_DEVICE_INDEX_ANALOG_LEFT][RETRO_DEVICE_ID_ANALOG_Y] = SDL_GameControllerGetAxis(controller, SDL_CONTROLLER_AXIS_LEFTY);
			sticks[RETRO_DEVICE_INDEX_ANALOG_RIGHT][RETRO_DEVICE_ID_ANALOG_X] = SDL_GameControllerGetAxis(controller, SDL_CONTROLLER_AXIS_RIGHTX);
			sticks[RETRO_DEVICE_INDEX_ANALOG_RIGHT][RETRO_DEVICE_ID_ANALOG_Y] = SDL_GameControllerGetAxis(controller, SDL_CONTROLLER_AXIS_RIGHTY);
		}
	}
	finalize_pad_state(pads);
}
#endif

void input_devices_open(
		BmsxInputDriverKind driver,
		bool initial_focus,
		const BmsxVideoSurface* surface) {
	g_input_devices = (InputDevices){
		.driver = driver,
		.surface = surface,
#ifdef BMSX_LIBRETRO_HOST_SDL
		.focused = initial_focus,
#endif
	};
	if (driver == BMSX_INPUT_DRIVER_EVDEV) {
		g_input_devices.evdev_watch_fd = inotify_init1(IN_NONBLOCK | IN_CLOEXEC);
		if (g_input_devices.evdev_watch_fd < 0 || inotify_add_watch(g_input_devices.evdev_watch_fd,
				"/dev/input", IN_CREATE | IN_MOVED_TO) < 0) {
			host_fatal("Cannot watch /dev/input: %s", strerror(errno));
		}
		g_input_devices.evdev_watch_active = true;
		open_evdev_devices();
		assign_evdev_ports();
		if (!g_input_devices.device_count) host_fatal("No input devices opened in /dev/input");
		return;
	}
#ifdef BMSX_LIBRETRO_HOST_SDL
	if (SDL_InitSubSystem(SDL_INIT_GAMECONTROLLER) != 0) {
		host_fatal(
				"SDL game-controller initialization failed: %s",
				SDL_GetError());
	}
	SDL_ShowCursor(SDL_DISABLE);
	const int joystick_count = SDL_NumJoysticks();
	for (int index = 0; index < joystick_count; ++index)
		if (SDL_IsGameController(index)) open_sdl_controller(index);
#else
	(void)initial_focus;
	host_fatal("SDL input driver not available in this build");
#endif
}

void input_devices_close(void) {
	InputDevices* input = &g_input_devices;
#ifdef BMSX_LIBRETRO_HOST_SDL
	if (input->driver == BMSX_INPUT_DRIVER_SDL) {
		for (unsigned port = 0; port < BMSX_LIBRETRO_JOYPAD_PORTS; ++port)
			if (input->controllers[port].handle) close_sdl_controller(port);
		keyboard_input_release_source(KEYBOARD_INPUT_SOURCE_SDL);
		SDL_QuitSubSystem(SDL_INIT_GAMECONTROLLER);
		return;
	}
#endif
	if (input->evdev_watch_active) close(input->evdev_watch_fd);
	for (size_t index = 0; index < input->device_count; ++index) {
		if (input->devices[index].fd >= 0) {
			close_evdev_device(&input->devices[index], index);
		}
	}
}

void input_devices_poll(void) {
#ifdef BMSX_LIBRETRO_HOST_SDL
	if (g_input_devices.driver == BMSX_INPUT_DRIVER_SDL) {
		poll_sdl_devices();
	} else
#endif
	{
		poll_evdev_devices();
		if (g_input_devices.evdev_watch_active) poll_evdev_hotplug();
	}
	RemotePointer* remote = &g_input_devices.remote;
	remote->delta_x = remote->pending_x;
	remote->delta_y = remote->pending_y;
	remote->wheel = remote->pending_wheel;
	remote->pending_x = remote->pending_y = remote->pending_wheel = 0;
	if (remote->active) {
		video_presenter_map_surface_point(remote->x, remote->y,
			&remote->pointer_x, &remote->pointer_y, &remote->inside);
	}
	// All SDL/evdev events and prior remote/timeline deliveries are now published.
	keyboard_input_mark_sampled();
}

void input_devices_remote_pointer(int x, int y) {
	RemotePointer* remote = &g_input_devices.remote;
	remote->pending_x += x - remote->x;
	remote->pending_y += y - remote->y;
	remote->x = x;
	remote->y = y;
	remote->active = true;
}

void input_devices_remote_button(unsigned button, bool down) {
	RemotePointer* remote = &g_input_devices.remote;
	const uint8_t mask = (uint8_t)(1u << button);
	if (down) remote->buttons |= mask;
	else remote->buttons &= (uint8_t)~mask;
}

void input_devices_remote_wheel(int delta_y) {
	g_input_devices.remote.pending_wheel += delta_y;
}

void input_devices_remote_release(void) {
	g_input_devices.remote = (RemotePointer){0};
}

unsigned input_devices_connected_ports(void) {
	return g_input_devices.connected_ports;
}

int16_t input_devices_state(
		unsigned port,
		unsigned device,
		unsigned index,
		unsigned id) {
	InputDevices* input = &g_input_devices;
	if (device == RETRO_DEVICE_JOYPAD) {
		return port < BMSX_LIBRETRO_JOYPAD_PORTS && (input->pad_states[port] & (uint16_t)(1u << id)) ? 1 : 0;
	}
	if (device == RETRO_DEVICE_ANALOG) {
		return port < BMSX_LIBRETRO_JOYPAD_PORTS && index <= RETRO_DEVICE_INDEX_ANALOG_RIGHT ? input->sticks[port][index][id] : 0;
	}
	if (port != 0) {
		return 0;
	}
	if (device == RETRO_DEVICE_MOUSE) {
		const uint8_t buttons = input->mouse_buttons | input->remote.buttons;
		const int wheel = input->mouse_wheel_y + input->remote.wheel;
		switch (id) {
			case RETRO_DEVICE_ID_MOUSE_X:
				return (int16_t)(input->mouse_delta_x + input->remote.delta_x);
			case RETRO_DEVICE_ID_MOUSE_Y:
				return (int16_t)(input->mouse_delta_y + input->remote.delta_y);
			case RETRO_DEVICE_ID_MOUSE_LEFT:
				return (buttons & kMouseButtonPrimary) ? 1 : 0;
			case RETRO_DEVICE_ID_MOUSE_RIGHT:
				return (buttons & kMouseButtonSecondary) ? 1 : 0;
			case RETRO_DEVICE_ID_MOUSE_WHEELUP:
				return wheel < 0 ? (int16_t)-wheel : 0;
			case RETRO_DEVICE_ID_MOUSE_WHEELDOWN:
				return wheel > 0 ? (int16_t)wheel : 0;
			case RETRO_DEVICE_ID_MOUSE_MIDDLE:
				return (buttons & kMouseButtonAux) ? 1 : 0;
			case RETRO_DEVICE_ID_MOUSE_BUTTON_4:
				return (buttons & kMouseButtonBack) ? 1 : 0;
			case RETRO_DEVICE_ID_MOUSE_BUTTON_5:
				return (buttons & kMouseButtonForward) ? 1 : 0;
			default:
				return 0;
		}
	}
	if (device == RETRO_DEVICE_POINTER) {
		if (index != 0) return 0;
		const RemotePointer* remote = &input->remote;
		switch (id) {
			case RETRO_DEVICE_ID_POINTER_X:
				return remote->active ? remote->pointer_x : input->pointer_x;
			case RETRO_DEVICE_ID_POINTER_Y:
				return remote->active ? remote->pointer_y : input->pointer_y;
			case RETRO_DEVICE_ID_POINTER_PRESSED:
				return (remote->active ? remote->inside : input->pointer_inside_game_viewport) &&
					((input->mouse_buttons | remote->buttons) & kMouseButtonPrimary)
					? 1
					: 0;
			default:
				return 0;
		}
	}
	return 0;
}

bool input_devices_quit_requested(void) {
	return g_input_devices.quit_requested;
}
