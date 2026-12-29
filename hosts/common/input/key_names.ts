import { hidKeyUsageForCode } from './hid_keys';

const NAMES: Readonly<Record<string, string>> = {
	Enter: 'ENTER', Escape: 'ESC', Backspace: 'BKSP', Tab: 'TAB', Space: 'SPACE',
	Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: '\'', Backquote: '`', Comma: ',', Period: '.', Slash: '/',
	CapsLock: 'CAPS', PrintScreen: 'PRSCR', Pause: 'PAUSE', Insert: 'INS', Home: 'HOME', PageUp: 'PGUP', Delete: 'DEL', End: 'END', PageDown: 'PGDN',
	ArrowRight: '→', ArrowLeft: '←', ArrowDown: '↓', ArrowUp: '↑',
	NumLock: 'NUM', NumpadDivide: 'NUM /', NumpadMultiply: 'NUM *', NumpadSubtract: 'NUM -', NumpadAdd: 'NUM +', NumpadEnter: 'NUM E', NumpadDecimal: 'NUM .', NumpadEqual: 'NUM =',
	IntlBackslash: '\\', ContextMenu: 'MENU', IntlRo: 'RO', IntlYen: 'YEN',
	ControlLeft: 'LCTRL', ShiftLeft: 'LSHFT', AltLeft: 'LALT', MetaLeft: 'LMETA',
	ControlRight: 'RCTRL', ShiftRight: 'RSHFT', AltRight: 'RALT', MetaRight: 'RMETA',
};

/** What the keys that can play a button are called, by HID usage. The others belong to the host or the browser. */
export const KEY_NAMES: ReadonlyMap<number, string> = new Map([
	...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', letter => [hidKeyUsageForCode(`Key${letter}`), letter] as const),
	...Array.from('0123456789', digit => [hidKeyUsageForCode(`Digit${digit}`), digit] as const),
	...Array.from('0123456789', digit => [hidKeyUsageForCode(`Numpad${digit}`), `NUM ${digit}`] as const),
	...Object.entries(NAMES).map(([code, name]) => [hidKeyUsageForCode(code), name] as const),
]);
