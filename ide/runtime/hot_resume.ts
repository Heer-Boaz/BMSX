import type { Blua32ExecutionBoot } from '../../machine/ts/machine/execution_address_space';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { buildBlua32ExecutionRevision } from '../../toolchain/ts/rompack/blua32_revision';
import { buildBlua32Media, installBlua32Media, layoutBlua32MediaInstallation, type Blua32MediaInstallation, type Blua32BuildRequest, type RuntimeRomAssetEditBatch } from './lua_pipeline';
import { CARTRIDGE_RESOURCE_DOMAINS } from '../common/resource';
import { SYSTEM_EXECUTION_DOMAIN_ID, executionDomainBit, type ExecutionDomainId, type ExecutionDomainMask } from '../../machine/ts/spec/blua32/execution_domain';
import type { RuntimeSourceState } from './sources';
import { applyHotResumeRelocation, buildHotResumeRelocation, type HotResumeRelocation, type HotResumeRevision, type HotResumeRevisions } from './hot_resume_relocation';
import { verifyHotResumeBinding } from './hot_resume_binding';
import { blua32ToolingImageForDomain } from '../../toolchain/ts/rompack/blua32_media';

export type BuiltBlua32Revision = {
	sourceEditDomains: ExecutionDomainMask;
	mediaInstallation: Blua32MediaInstallation;
	revisions: HotResumeRevisions;
};

export function buildBlua32Revision(
	sources: RuntimeSourceState,
	runtime: Runtime,
	request: Blua32BuildRequest,
	assetEdits?: RuntimeRomAssetEditBatch,
): BuiltBlua32Revision {
	const rebuilt = buildBlua32Media(
		sources,
		runtime.machine.memory.ramByteCount(),
		request,
		'live',
		assetEdits,
	);
	const revisions: [
		HotResumeRevision | null,
		HotResumeRevision | null,
		HotResumeRevision | null,
	] = [null, null, null];
	if (rebuilt.system !== null) {
		revisions[0] = {
			previousImage: rebuilt.system.previousImage,
			nextImage: rebuilt.system.linked.layout,
			revision: buildBlua32ExecutionRevision(
				rebuilt.system.previousImage,
				rebuilt.system.previousSymbols,
				sources.systemInstalledBlua32Sources,
				rebuilt.system.linked,
				rebuilt.system.sources,
				rebuilt.system.sourceCorrespondence,
			),
		};
	}
	for (const slot of CARTRIDGE_RESOURCE_DOMAINS) {
		const image = rebuilt.cartridgeSlots[slot];
		if (image === null) {
			continue;
		}
		const cartridge = sources.cartridgeSlots[slot]!;
		revisions[slot + 1] = {
			previousImage: image.previousImage,
			nextImage: image.linked.layout,
			revision: buildBlua32ExecutionRevision(
				image.previousImage,
				image.previousSymbols,
				cartridge.installedBlua32Sources,
				image.linked,
				image.sources,
				image.sourceCorrespondence,
			),
		};
	}

	return {
		// Linker closure can rebuild an unchanged cart after a BIOS edit. Only
		// the explicitly edited source domains request another init call.
		sourceEditDomains: (request.system === 'workspace' ? executionDomainBit(SYSTEM_EXECUTION_DOMAIN_ID) : 0)
			| (request.cartridgeSlots[0] === 'workspace' ? executionDomainBit(0) : 0)
			| (request.cartridgeSlots[1] === 'workspace' ? executionDomainBit(1) : 0),
		mediaInstallation: layoutBlua32MediaInstallation(sources, rebuilt),
		revisions,
	};
}

export function prepareBlua32RevisionInstallation(
	sources: RuntimeSourceState,
	runtime: Runtime,
	built: BuiltBlua32Revision,
	retainedFrameCount: number,
	bindingChanges?: ExecutionDomainId[],
): HotResumeRelocation {
	const cpu = runtime.machine.cpu;
	for (let i = 0; i < built.revisions.length; ++i) {
		const revision = built.revisions[i], domain = (i - 1) as ExecutionDomainId;
		if (revision === null) continue;
		if (blua32ToolingImageForDomain(sources.currentBlua32Media, domain)?.layout !== revision.previousImage) {
			throw new Error('The installed ROM changed while preparing Hot Resume.');
		}
		const staticStorageChanged = revision.previousImage.header.bssByteCount !== revision.nextImage.header.bssByteCount;
		if ((staticStorageChanged || cpu.isExecutionDomainResident(domain))
			&& verifyHotResumeBinding(cpu, domain, revision.previousImage, revision.nextImage)) {
			if (bindingChanges === undefined) throw new Error('Publishing this image requires firmware preparation.');
			bindingChanges.push(domain);
		}
	}
	return buildHotResumeRelocation(cpu, built.revisions, retainedFrameCount);
}

export function publishBlua32Revision(
	sources: RuntimeSourceState,
	runtime: Runtime,
	built: BuiltBlua32Revision,
	relocation: HotResumeRelocation,
): void {
	const rebuilt = built.mediaInstallation.rebuilt;
	const cpu = runtime.machine.cpu;
	const executionAddressSpace = runtime.machine.executionAddressSpace;
	installBlua32Media(sources, runtime, built.mediaInstallation);
	const replacements: Blua32ExecutionBoot[] = [];
	if (rebuilt.system !== null) replacements.push(executionAddressSpace.resolveSystemDomain());
	for (const slot of CARTRIDGE_RESOURCE_DOMAINS) {
		if (rebuilt.cartridgeSlots[slot] !== null
			&& cpu.isExecutionDomainResident(slot)) {
			const image = executionAddressSpace.resolveDomain(slot);
			if (!image) {
				throw new Error('Active execution domain has no BLua32 executable image.');
			}
			replacements.push(image);
		}
	}
	cpu.replaceExecutionImages(replacements);
	applyHotResumeRelocation(cpu, relocation);
}
