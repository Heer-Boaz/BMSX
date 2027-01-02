import type { BrowserInputHub } from './input';

/** What going on means for every failure the screen that shows stands for; null while none shows. */
let resumes: (() => void)[] | null = null;

/** Something failed, in a frame or outside one, and the player says what is next: try to go on
 * from where the game stands, or load the page again. A frame that failed draws no more until
 * then. The reason is for whoever has to find the cause; one screen stands for all that fails
 * while it shows. */
export function showBrowserRunFailure(error: unknown, input: BrowserInputHub, resume: () => void): void {
	console.error(error);
	if (resumes !== null) {
		resumes.push(resume);
		return;
	}
	const going = resumes = [resume];
	const failure = (document.getElementById('run-failure-screen') as HTMLTemplateElement).content.firstElementChild!.cloneNode(true) as HTMLElement;
	failure.querySelector('#run-failure-reason')!.textContent = error instanceof Error ? error.message : String(error);
	const choices = Array.from(failure.querySelectorAll('button'));
	let chosen = 0;
	// The keys are the game's, and the game has stopped: they choose here.
	input.keyScreen = (event: KeyboardEvent): void => {
		event.preventDefault();
		if (event.type !== 'keydown') return;
		if (event.key === 'Enter' || event.key === ' ') choices[chosen].click();
		else if (event.key.startsWith('Arrow') || event.key === 'Tab') {
			chosen = 1 - chosen;
			choices[chosen].focus();
		}
	};
	// A pad has no keys: any of its buttons that goes down moves the choice, and its first takes it.
	let held = true;
	const pads = (): void => {
		let first = false, any = false;
		for (const pad of navigator.getGamepads()) {
			if (pad === null) continue;
			first ||= pad.buttons[0].pressed;
			any ||= pad.buttons.some(button => button.pressed);
		}
		if (any && !held) {
			if (first) choices[chosen].click();
			else {
				chosen = 1 - chosen;
				choices[chosen].focus();
			}
		}
		held = any;
		if (failure.isConnected) polling = window.requestAnimationFrame(pads);
	};
	let polling = window.requestAnimationFrame(pads);
	choices[0].addEventListener('click', () => {
		input.keyScreen = null;
		window.cancelAnimationFrame(polling);
		failure.remove();
		resumes = null;
		for (const go of going) go();
	});
	choices[1].addEventListener('click', () => window.location.reload());
	document.getElementById('player-surface')!.append(failure);
	choices[0].focus();
}
