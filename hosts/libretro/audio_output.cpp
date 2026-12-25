#include "audio_output.h"

#include "machine/devices/audio/controller.h"
#include "machine/devices/audio/output_ring.h"
#include "spec/audio/apu.h"
#include "spec/bmsx/model.h"
#include "spec/bmsx/timing.h"

namespace bmsx {

LibretroAudioOutput::LibretroAudioOutput()
	: m_frameTimeSec(static_cast<f64>(HZ_SCALE) / static_cast<f64>(PAL_REFRESH_UFPS_SCALED)) {
	resizeFrameBuffer();
}

void LibretroAudioOutput::setSampleRate(f64 sampleRate) {
	m_sampleRate = sampleRate;
	m_sampleAccumulator = 0.0;
	resizeFrameBuffer();
}

void LibretroAudioOutput::setEmulationFrameTimeSec(f64 seconds) {
	m_frameTimeSec = seconds;
	resizeFrameBuffer();
}

void LibretroAudioOutput::resetPlayback() {
	m_sampleAccumulator = 0.0;
	m_frameCount = 0u;
	m_resampler.reset();
}

bool LibretroAudioOutput::setMuted(AudioController& audioController, bool muted) {
	if (m_muted == muted) {
		return false;
	}
	m_muted = muted;
	resetPlayback();
	if (muted) {
		audioController.synchronizeOutput().clear();
	}
	return true;
}

void LibretroAudioOutput::collectFrame(AudioController& audioController) {
	if (m_muted) {
		m_frameCount = 0u;
		return;
	}
	m_sampleAccumulator += m_sampleRate * m_frameTimeSec;
	const size_t requestedFrames = static_cast<size_t>(m_sampleAccumulator);
	m_sampleAccumulator -= static_cast<f64>(requestedFrames);
	auto& ring = audioController.synchronizeOutput();
#if defined(BMSX_DIAGNOSTIC_APU)
	DiagnosticAudioBlock resample(resampleNs);
#endif
	m_frameCount = m_resampler.pull(
		ring,
		m_samples.data(),
		requestedFrames,
		static_cast<i32>(m_sampleRate)
	);
	// A host call that moved the frame phase, or changed the refresh rate, made
	// more sound than one frame. Half a frame covers the jitter; the rest is delay.
	const size_t reserveFrames = static_cast<size_t>(APU_SAMPLE_RATE_HZ * m_frameTimeSec * 0.5);
	while (ring.queuedFrames() > reserveFrames) ring.readFramePacked();
}

void LibretroAudioOutput::resizeFrameBuffer() {
	const size_t frameCapacity = static_cast<size_t>(m_sampleRate * m_frameTimeSec) + 1u;
	m_samples.resize(frameCapacity * 2u);
}

} // namespace bmsx
