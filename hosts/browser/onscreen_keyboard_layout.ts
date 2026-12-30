import { ON_SCREEN_KEY_DEFINITIONS, type OnScreenKeyboardPage, type OnScreenKeyboardRow } from '../common/input/on_screen_keyboard_keys';

export type BrowserKeyboardRow = OnScreenKeyboardRow & {
	/** Slot of the key that shows the next page. */
	readonly nextPage?: { readonly start: number; readonly span: number };
};
export type BrowserKeyboardPage = Omit<OnScreenKeyboardPage, 'rows'> & {
	readonly label: string;
	readonly description: string;
	readonly rows: readonly BrowserKeyboardRow[];
};

/** Two pages, as on a phone: the widest row decides how wide a key is, and a row
 * of fifteen keys leaves a letter 22 px on a phone held upright. The first page has
 * what text and a game need, ten keys to a row; the second has the function keys,
 * the other punctuation and the editing keys.
 * Shift, Control, Backspace, Enter and the arrows stand in the same place on both
 * pages, and the arrows are an inverted T of a key and a quarter each.
 * These same rows drive packaged geometry and physical-gamepad navigation.
 * The next-page key occupies an authored gap; it is not a fake physical key identity.
 * Closing the keyboard is no key at all: its tab stands on the panel, clear of the rows.
 */
export const BROWSER_KEYBOARD_PAGES: readonly BrowserKeyboardPage[] = [
	{ label: 'ABC', description: 'letters and numbers', initialKey: 15, rows: [
		{ keys: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13],
			starts: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], spans: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.25], units: 11.25 },
		{ keys: [15, 16, 17, 18, 19, 20, 21, 22, 23, 24],
			starts: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], spans: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], units: 10 },
		{ keys: [29, 30, 31, 32, 33, 34, 35, 36, 37, 40],
			starts: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], spans: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1.25], units: 11.25 },
		{ keys: [41, 42, 43, 44, 45, 46, 47, 48, 58, 51],
			starts: [0, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.75, 10], spans: [1.5, 1, 1, 1, 1, 1, 1, 1, 1.25, 1.25], units: 11.25 },
		{
			keys: [53, 49, 55, 50, 56, 57, 59],
			starts: [1.5, 2.75, 3.75, 6.5, 7.5, 8.75, 10],
			spans: [1.25, 1, 2.75, 1, 1.25, 1.25, 1.25],
			units: 11.25,
			nextPage: { start: 0, span: 1.5 },
		},
	] },
	{ label: 'Fn #', description: 'function keys, punctuation and editing keys', initialKey: 62, rows: [
		{ keys: [62, 63, 64, 65, 66, 67, 13],
			starts: [0, 1.5, 3, 4.5, 6, 7.5, 9], spans: [1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 2.25], units: 11.25 },
		{ keys: [68, 69, 70, 71, 72, 73, 52],
			starts: [0, 1.5, 3, 4.5, 6, 7.5, 9], spans: [1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 2.25], units: 11.25 },
		{ keys: [0, 74, 11, 12, 25, 26, 27, 38, 39, 40],
			starts: [0, 2, 3, 4, 5, 6, 7, 8, 9, 10], spans: [2, 1, 1, 1, 1, 1, 1, 1, 1, 1.25], units: 11.25 },
		{ keys: [41, 14, 54, 60, 61, 58],
			starts: [0, 1.5, 3, 4.5, 6, 8.75], spans: [1.5, 1.5, 1.5, 1.5, 1.5, 1.25], units: 11.25 },
		{
			keys: [53, 55, 56, 57, 59],
			starts: [1.5, 2.75, 7.5, 8.75, 10],
			spans: [1.25, 4.75, 1.25, 1.25, 1.25],
			units: 11.25,
			nextPage: { start: 0, span: 1.5 },
		},
	] },
];

/** Key-cap text belongs to the browser presentation, shared by packaging and updates. */
export const BROWSER_KEYBOARD_KEY_LABELS: readonly string[] = ON_SCREEN_KEY_DEFINITIONS.map(key => {
	switch (key.code) {
		case 'ControlLeft': return 'Ctrl';
		case 'AltLeft': return 'Alt';
		case 'Tab': return 'Tab';
		case 'CapsLock': return '⇪';
		case 'Escape': return 'Esc';
		case 'Delete': return 'Del';
		case 'Home': return 'Home';
		case 'End': return 'End';
		case 'ArrowLeft': return '←';
		case 'ArrowDown': return '↓';
		case 'ArrowUp': return '↑';
		case 'ArrowRight': return '→';
		case 'ShiftLeft': return '⇧';
		case 'Backspace': return '⌫';
		case 'Enter': return '↵';
		default: return key.label;
	}
});
