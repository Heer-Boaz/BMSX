import { runStudioMainAuthoring } from './studio_main_authoring';
import { runStudioActivity } from './studio_activity';
import { runStudioPreload } from './studio_preload';
import type { StudioFixture } from './studio_fixture';

export type StudioScenario = { kind: 'activity' | 'main-authoring' | 'preload' };

/** One scenario composition for every renderer project; backend checks remain in their project. */
export function runStudioScenario(test: StudioFixture, scenario: StudioScenario) {
	switch (scenario.kind) {
		case 'activity': return runStudioActivity(test);
		case 'main-authoring': return runStudioMainAuthoring(test);
		case 'preload': return runStudioPreload(test);
	}
}
