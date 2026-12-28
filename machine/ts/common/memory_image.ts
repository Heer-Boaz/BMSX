/** Software shares the history bank; GPU renderers retain their own image by slot. */
export type VideoMemoryImage = { slot: number; bytes: Uint8Array };
