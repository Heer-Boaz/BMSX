#pragma once

#include "common/primitives.h"

namespace bmsx::hid_key_usage {

constexpr u8 ModifierFirstUsage = 0xe0u;
constexpr u8 ModifierMaskShift = 0x22u;
constexpr u8 ModifierMaskControl = 0x11u;
constexpr u8 ModifierMaskAlt = 0x44u;

constexpr u8 A = 4u;
constexpr u8 B = 5u;
constexpr u8 C = 6u;
constexpr u8 D = 7u;
constexpr u8 E = 8u;
constexpr u8 F = 9u;
constexpr u8 G = 10u;
constexpr u8 H = 11u;
constexpr u8 I = 12u;
constexpr u8 J = 13u;
constexpr u8 K = 14u;
constexpr u8 L = 15u;
constexpr u8 M = 16u;
constexpr u8 N = 17u;
constexpr u8 O = 18u;
constexpr u8 P = 19u;
constexpr u8 Q = 20u;
constexpr u8 R = 21u;
constexpr u8 S = 22u;
constexpr u8 T = 23u;
constexpr u8 U = 24u;
constexpr u8 V = 25u;
constexpr u8 W = 26u;
constexpr u8 X = 27u;
constexpr u8 Y = 28u;
constexpr u8 Z = 29u;
constexpr u8 Digit1 = 30u;
constexpr u8 Digit2 = 31u;
constexpr u8 Digit3 = 32u;
constexpr u8 Digit4 = 33u;
constexpr u8 Digit5 = 34u;
constexpr u8 Digit6 = 35u;
constexpr u8 Digit7 = 36u;
constexpr u8 Digit8 = 37u;
constexpr u8 Digit9 = 38u;
constexpr u8 Digit0 = 39u;
constexpr u8 Enter = 40u;
constexpr u8 Escape = 41u;
constexpr u8 Backspace = 42u;
constexpr u8 Tab = 43u;
constexpr u8 Space = 44u;
constexpr u8 Minus = 45u;
constexpr u8 Equal = 46u;
constexpr u8 BracketLeft = 47u;
constexpr u8 BracketRight = 48u;
constexpr u8 Backslash = 49u;
constexpr u8 Semicolon = 51u;
constexpr u8 Quote = 52u;
constexpr u8 Backquote = 53u;
constexpr u8 Comma = 54u;
constexpr u8 Period = 55u;
constexpr u8 Slash = 56u;
constexpr u8 CapsLock = 57u;
constexpr u8 F1 = 58u;
constexpr u8 F2 = 59u;
constexpr u8 F10 = 67u;
constexpr u8 Home = 74u;
constexpr u8 Delete = 76u;
constexpr u8 End = 77u;
constexpr u8 ArrowRight = 79u;
constexpr u8 ArrowLeft = 80u;
constexpr u8 ArrowDown = 81u;
constexpr u8 ArrowUp = 82u;
constexpr u8 NumpadEnter = 88u;
constexpr u8 ControlLeft = 224u;
constexpr u8 ShiftLeft = 225u;
constexpr u8 AltLeft = 226u;
constexpr u8 ControlRight = 228u;
constexpr u8 ShiftRight = 229u;
constexpr u8 AltRight = 230u;

} // namespace bmsx::hid_key_usage
