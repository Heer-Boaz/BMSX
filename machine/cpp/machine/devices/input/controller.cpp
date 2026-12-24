#include "machine/devices/input/controller.h"

#include "spec/bmsx/io.h"
#include "machine/devices/system/controller.h"

namespace bmsx {

InputController::InputController(Memory& memory, InputControllerInputSource& input, SystemController& system)
	: m_memory(memory)
	, m_input(input)
	, m_system(system)
	, m_outputPort(memory, input) {
}

void InputController::reset() {
	m_words.fill(0u);
	m_supervisorRequestLineWasHigh = false;
	m_outputPort.port = 0u;
	m_outputPort.intensityQ16 = 0u;
	m_outputPort.durationMs = 0u;
	mirror();
}

void InputController::onVblankEdge() {
	m_input.sampleInputControllerSnapshot(
		m_snapshot,
		m_system.supervisorContextActive()
			? InputControllerSampleContext::Supervisor
			: InputControllerSampleContext::Normal);
	// The wheel turns a free-running counter.
	const u32 wheel = m_words[INPUT_CONTROLLER_POINTER_WHEEL_WORD];
	storeInputControllerSnapshotWords(m_snapshot, m_words, 0);
	m_words[INPUT_CONTROLLER_POINTER_WHEEL_WORD] += wheel;
	mirrorWords();
	const bool supervisorRequestLineHigh = m_input.supervisorRequestLineHigh();
	if (supervisorRequestLineHigh && !m_supervisorRequestLineWasHigh) {
		m_system.requestSupervisorLineEdge();
	}
	m_supervisorRequestLineWasHigh = supervisorRequestLineHigh;
}

void InputController::mirrorWords() {
	for (u32 word = 0; word < static_cast<u32>(INPUT_CONTROLLER_PORT_WORD_COUNT); word += 1u) {
		m_memory.writeIoU32(IO_INP_KEYS + word * IO_WORD_SIZE, m_words[word]);
	}
	m_memory.writeIoU32(IO_INP_OUTPUT_STATUS, m_words[INPUT_CONTROLLER_PORT_WORD_COUNT]);
}

void InputController::mirror() {
	mirrorWords();
	m_outputPort.mirror();
}

} // namespace bmsx
