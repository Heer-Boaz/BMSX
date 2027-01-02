import type { BrowserInputHub } from './input';

/** A frame failed, and no more are drawn until the player says what is next: try to go on from
 * where the game stands, or load the page again. The reason is for whoever has to find the cause. */
export function showBrowserRunFailure(error: unknown, input: BrowserInputHub, resume: () => void): void {
	console.error(error);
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
	choices[0].addEventListener('click', () => {
		input.keyScreen = null;
		failure.remove();
		resume();
	});
	choices[1].addEventListener('click', () => window.location.reload());
	document.getElementById('player-surface')!.append(failure);
	choices[0].focus();
}
