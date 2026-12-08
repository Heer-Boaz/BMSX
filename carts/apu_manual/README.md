# APU: four audio sources

Plays four sources in turn through `cartlib/apu`, on slots 2–5: a looping
440 Hz PCM16 waveform in ROM, the same data uploaded to and played from APU
sample RAM, a 440 Hz square wave, and a one-shot BADP sample. Each voice ends
by a fade or naturally, and the cart's APU callback records its end event.
The headless host discards sound output.

Manual: [Audio processing unit](../../docs/book1/apu.md#sec-apu)

- `cart.lua`: the four routes and the APU event callback.
- `results.lua`: retained observations in typed BSS.
- `res/audio/tone.wav`: mono PCM16 source that the build packs as BADP; the
  program addresses it through `bmsx/assets.audio_tone_addr` / `_len`.

Guest test: `tests/carts/apu_manual/apu_manual_assert.lua`.
See [Building and running a cart](../README.md).
