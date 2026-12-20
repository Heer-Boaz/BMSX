import type { StudioBuildJob } from '../common/studio_builds';
import type { StudioHttpSession } from './http_session';
import type { PublishedBuildOpenResult } from '../workbench/services/builds';
import { createBrowserWorkspaceIdentity } from './workspace_session';

/** A job identifies the project and its current export, not a stored copy of the ROM. */
export async function loadPublishedBuild(session: StudioHttpSession, requestId: string): Promise<StudioBuildJob> {
	const receipt = await session.request(`/__bmsx__/builds/jobs/${encodeURIComponent(requestId)}`, { cache: 'no-store' });
	if (!receipt.ok) throw new Error(`Cannot open build (${receipt.status}): ${await receipt.text()}`);
	const job: StudioBuildJob = await receipt.json();
	if (!job.output) throw new Error('Only a completed build that has not been replaced can be opened.');
	return job;
}

/** Explicit new-window navigation preserves the current machine and all its unsaved working copies. */
export function openPublishedBuild(requestId: string): PublishedBuildOpenResult {
	const url = new URL(location.href);
	url.search = '';
	url.hash = '';
	url.searchParams.set('build', requestId);
	// With the noopener feature, window.open returns null even on success. Open a
	// blank same-origin tab, sever its opener before navigation, and report denial.
	const opened = window.open('about:blank', '_blank');
	if (opened === null) return { status: 'blocked', url: url.href };
	opened.opener = null;
	createBrowserWorkspaceIdentity(opened.sessionStorage);
	opened.location.replace(url.href);
	return { status: 'opened', url: url.href };
}
