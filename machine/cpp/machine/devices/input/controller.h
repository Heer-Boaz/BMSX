#pragma once
#include "machine/memory/memory.h"
#include "machine/devices/input/contracts.h"
#include "machine/devices/input/output_port.h"
#include "machine/devices/input/save_state.h"

namespace bmsx {
class SystemController;

// Input ports: at every VBlank edge the registers take the levels of the host's controls.
class InputController {
public:
	InputController(Memory& memory, InputControllerInputSource& input, SystemController& system);
	void reset();
	void onVblankEdge();
	InputControllerState captureState() const;
	void restoreState(const InputControllerState& state);

private:
	void mirrorWords();
	void mirror();

	Memory& m_memory;
	InputControllerInputSource& m_input;
	SystemController& m_system;
	// The latched words, as the registers show them.
	std::array<u32, INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT> m_words{};
	bool m_supervisorRequestLineWasHigh = false;
	InputControllerSnapshot m_snapshot;
	InputControllerOutputPort m_outputPort;
};
} // namespace bmsx
