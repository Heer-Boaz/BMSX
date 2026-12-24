#include "machine/devices/input/controller.h"

namespace bmsx {

InputControllerState InputController::captureState() const {
	InputControllerState state;
	state.words = m_words;
	state.supervisorRequestLineHigh = m_supervisorRequestLineWasHigh;
	state.outputPort = m_outputPort.port;
	state.outputIntensityQ16 = m_outputPort.intensityQ16;
	state.outputDurationMs = m_outputPort.durationMs;
	return state;
}

void InputController::restoreState(const InputControllerState& state) {
	m_words = state.words;
	m_supervisorRequestLineWasHigh = state.supervisorRequestLineHigh;
	m_outputPort.port = state.outputPort;
	m_outputPort.intensityQ16 = state.outputIntensityQ16;
	m_outputPort.durationMs = state.outputDurationMs;
	mirror();
}

} // namespace bmsx
