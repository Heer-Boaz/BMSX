import type { RomBuildFiles } from 'cartlib/tools/media';
import type { BrowserBootMedia } from 'bmsx-hosts/browser/boot';
import type { StudioBuildJob } from '../common/studio_builds';
import type { StudioProjectAdmission } from '../common/studio_projects';
import { romCompanion, type RomArtifact, type RomBuildOutput } from 'bmsx/toolchain/ts/rompack/build_manifest';
import { SYSTEM_ROM_NAME } from 'bmsx/toolchain/ts/rompack/system';
import { CART_RESOURCES_FILE } from 'cartlib/tools/resources';
import type { StudioHttpSession } from './http_session';
import type { PublishedBuildOpenResult } from '../workbench/services/builds';
import { createBrowserWorkspaceIdentity } from './workspace_session';

export type PublishedBuild = { media: BrowserBootMedia; files: RomBuildFiles; project: StudioProjectAdmission };

/** The receipt owns source admission; its immutable artifact owns the cartridge, and the workspace's BIOS
 * of the build's recipe (beside `systemRom`, this page's BIOS) runs it. */
export async function loadPublishedBuild(session: StudioHttpSession, requestId: string, systemRom: string): Promise<PublishedBuild> {
	const receipt = await session.request(`/__bmsx__/builds/jobs/${encodeURIComponent(requestId)}`, { cache: 'no-store' });
	if (!receipt.ok) throw new Error(`Cannot open published build (${receipt.status}): ${await receipt.text()}`);
	const job: StudioBuildJob = await receipt.json();
	if (job.state !== 'completed') throw new Error('The build has no completed published artifact.');
	if (!job.artifactAvailable) throw new Error('This build output has been collected. Build the project again before opening Studio.');
	const base = '/__bmsx__/builds/artifacts/';
	const receiptFor = async (id: string): Promise<RomArtifact> => {
		const response = await session.request(base + encodeURIComponent(id), { cache: 'no-store' });
		if (!response.ok) throw new Error(`Cannot open published build (${response.status}): ${await response.text()}`);
		return response.json();
	};
	const artifact = await receiptFor(job.artifact!);
	const bios = new URL(`${SYSTEM_ROM_NAME}${job.request.debug ? '.debug' : ''}.rom`, new URL(systemRom, document.baseURI));
	const bytes = async (response: Response): Promise<Uint8Array> => {
		if (!response.ok) throw new Error(`Cannot load published ROM (${response.status}): ${await response.text()}`);
		return new Uint8Array(await response.arrayBuffer());
	};
	const load = async (output: RomBuildOutput) => bytes(await session.request(`${base}${artifact.id}/${output.file}`));
	const resourcesFile = artifact.attachments.find(output => output.file === `${romCompanion(artifact.rom.file)}/${CART_RESOURCES_FILE}`);
	const [biosRom, cartridgeRom, system, cartridge, resources] = await Promise.all([
		bytes(await fetch(bios)), load(artifact.rom), bytes(await session.request(`/__bmsx__/builds/exports${bios.pathname}/index.bin`)), load(artifact.index),
		resourcesFile === undefined ? null : load(resourcesFile),
	]);
	return { media: { systemRom: biosRom, cartridgeRom }, files: { system, cartridge, resources }, project: job.project };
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
