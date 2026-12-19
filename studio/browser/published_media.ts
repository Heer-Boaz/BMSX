import type { RomBuildFiles } from 'cartlib/tools/media';
import type { BrowserBootMedia } from 'bmsx-hosts/browser/boot';
import type { StudioBuildJob } from '../common/studio_builds';
import type { StudioProjectAdmission } from '../common/studio_projects';
import { romCompanion, type RomArtifact, type RomBuildOutput } from 'bmsx/toolchain/ts/rompack/build_manifest';
import { CART_RESOURCES_FILE } from 'cartlib/tools/resources';
import type { StudioHttpSession } from './http_session';
import type { PublishedBuildOpenResult } from '../workbench/services/builds';
import { createBrowserWorkspaceIdentity } from './workspace_session';

export type PublishedBuild = { media: BrowserBootMedia; files: RomBuildFiles; project: StudioProjectAdmission };

/** The receipt owns source admission; its immutable artifact owns the matching ROM bytes. */
export async function loadPublishedBuild(session: StudioHttpSession, requestId: string): Promise<PublishedBuild> {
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
	const bios = await receiptFor(artifact.systemId!);
	const load = async (unit: RomArtifact, output: RomBuildOutput): Promise<Uint8Array> => {
		const response = await session.request(`${base}${unit.id}/${output.file}`);
		if (!response.ok) throw new Error(`Cannot load published ROM (${response.status}): ${await response.text()}`);
		return new Uint8Array(await response.arrayBuffer());
	};
	const resourcesFile = artifact.attachments.find(output => output.file === `${romCompanion(artifact.rom.file)}/${CART_RESOURCES_FILE}`);
	const [systemRom, cartridgeRom, system, cartridge, resources] = await Promise.all([
		load(bios, bios.rom), load(artifact, artifact.rom), load(bios, bios.index), load(artifact, artifact.index),
		resourcesFile === undefined ? null : load(artifact, resourcesFile),
	]);
	return { media: { systemRom, cartridgeRom }, files: { system, cartridge, resources }, project: job.project };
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
