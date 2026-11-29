import { encodeBinary } from '../../machine/ts/common/serializer/binencoder';
import { aemDocumentFormat, assertValidAemDocument, buildAemEventMap, buildAemValidationLookup, parseStructuredTextDocument } from '../../toolchain/ts/rompack/aem';
import type { RomAssetEdit } from '../../toolchain/ts/rompack/blua32_tail';
import { SYSTEM_RESOURCE_DOMAIN, resourceIdentityKey, type ResourceDomain, type RuntimeResource } from '../common/resource';
import type { RuntimeSourceState } from './sources';
import { buildBlua32Media, layoutBlua32MediaInstallation } from './lua_pipeline';

function buildRuntimeAemValidationLookup(sources: RuntimeSourceState, domain: ResourceDomain) {
	const resourcePackage = domain === SYSTEM_RESOURCE_DOMAIN ? sources.systemPackage : sources.cartridgeSlots[domain]!.package;
	const dataRecordNames = Object.keys(resourcePackage.data);
	const dataRecords: Array<{ name: string; value: unknown }> = new Array(dataRecordNames.length);
	for (let index = 0; index < dataRecordNames.length; index += 1) {
		const name = dataRecordNames[index]!;
		dataRecords[index] = { name, value: resourcePackage.data[name] };
	}
	return buildAemValidationLookup({
		audioIds: Object.keys(resourcePackage.audio),
		dataRecords,
	});
}

export function buildAemSourceRevision(
	sources: RuntimeSourceState,
	ramBytes: number,
	resource: RuntimeResource,
	domain: ResourceDomain,
	source: string,
) {
	const assetId = resource.source.resid;
	const doc = parseStructuredTextDocument(source, aemDocumentFormat(resource.path), `AEM file '${resource.path}'`);
	const lookup = buildRuntimeAemValidationLookup(sources, domain);
	assertValidAemDocument(doc, lookup, resource.path);
	const eventMap = buildAemEventMap(doc, lookup);
	const assetEdits: [RomAssetEdit[], RomAssetEdit[], RomAssetEdit[]] = [[], [], []];
	assetEdits[domain + 1].push(['aem', assetId, encodeBinary(eventMap)]);
	const rebuilt = buildBlua32Media(sources, ramBytes, {
		system: domain === SYSTEM_RESOURCE_DOMAIN ? 'installed' : null,
		cartridgeSlots: [domain === 0 ? 'installed' : null, domain === 1 ? 'installed' : null],
	}, 'boot', assetEdits);
	return { resource, domain, source, eventMap, installation: layoutBlua32MediaInstallation(sources, rebuilt) };
}

export function installAemPackage(sources: RuntimeSourceState, built: ReturnType<typeof buildAemSourceRevision>): void {
	const { resource, domain, eventMap } = built;
	const assetId = resource.source.resid;
	const runtimePackage = domain === SYSTEM_RESOURCE_DOMAIN
		? sources.systemPackage
		: sources.cartridgeSlots[domain]!.package;
	const installedPackage = { ...runtimePackage, audioevents: { ...runtimePackage.audioevents, [assetId]: eventMap } };
	if (domain === SYSTEM_RESOURCE_DOMAIN) {
		sources.systemPackage = installedPackage;
		sources.systemRom.package = installedPackage;
	} else {
		const installed = sources.cartridgeSlots[domain]!;
		installed.package = installedPackage;
		installed.rom.package = installedPackage;
	}
	if (sources.activeCartridgeSlot === domain) sources.activePackage = installedPackage;
	const image = domain === SYSTEM_RESOURCE_DOMAIN ? sources.currentBlua32Media.system : sources.currentBlua32Media.cartridgeSlots[domain]!;
	const rom = domain === SYSTEM_RESOURCE_DOMAIN ? sources.systemRom.bytes : sources.cartridgeSlots[domain]!.rom.bytes;
	sources.aemSourceApplications.set(`${domain}\0${resourceIdentityKey(resource)}`, { image, rom, installedSource: built.source, failed: false });
}

export function recordAemSourceApplyFailure(sources: RuntimeSourceState, resource: RuntimeResource, domain: ResourceDomain): void {
	const key = `${domain}\0${resourceIdentityKey(resource)}`;
	const image = (domain === -1 ? sources.currentBlua32Media.system : sources.currentBlua32Media.cartridgeSlots[domain])!;
	const rom = domain === -1 ? sources.systemRom.bytes : sources.cartridgeSlots[domain]!.rom.bytes;
	const application = sources.aemSourceApplications.get(key);
	if (application === undefined || application.image !== image || application.rom !== rom) {
		sources.aemSourceApplications.set(key, { image, rom, installedSource: undefined, failed: true });
	} else {
		application.failed = true;
	}
}
