import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { valueInteger } from '../../machine/ts/machine/cpu/value';
import { buildModuleExportSlotName, toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import { blua32FunctionIndexAtAddress } from '../../toolchain/ts/rompack/blua32_image';
import { blua32InlineCallSitesAtPc, blua32SourceRangeAtPc, blua32SlotLiveAtPc, blua32DebugValueAtPc } from '../../toolchain/ts/rompack/blua32_symbols';
import type { Blua32DebugValueLocation } from '../../machine/ts/spec/blua32/debug_value';
import type { Blua32TypeRefKind } from '../../machine/ts/spec/blua32/type_format';
import { resolveInlineLocalContextRange } from '../../toolchain/ts/lua/compiler/inline_debug';
import { StaticDeclarationKind } from '../../toolchain/ts/lua/compiler/declaration_kind';
import type { FileSemanticData } from '../../toolchain/ts/lua/semantic/model';
import { findLuaSemanticOccurrenceAt } from '../../toolchain/ts/lua/semantic/position_query';
import { findLuaLexicalBindingAt } from '../../toolchain/ts/lua/semantic/scope_query';
import { isLuaStaticDeclaration } from '../../toolchain/ts/lua/semantic/static_declarations';
import { sourcePositionInRange } from '../../toolchain/ts/lua/semantic/source_range';
import { sourceRangesEqual, type SourceRange } from '../../toolchain/ts/lua/source_range';
import { SYSTEM_RESOURCE_DOMAIN, type ResourceDomain, type ResourceIdentity } from '../common/resource';
import type { ValueSnapshot } from './value_snapshot';
import type { RuntimeCpuFaultFrame, RuntimeFaultState } from './fault_state';
import { Blua32GlobalRegisterFile, type Blua32SourceImage, type RuntimeSourceState, type RuntimeInstalledSourceState } from './sources';
import { readBlua32CompiledSource } from '../../toolchain/ts/rompack/blua32_sources';
import type { SuspendedGuestRead, SuspendedGuestSession, SuspendedGuestValue, RuntimeFunctionLocationBuffer } from './suspended_guest';
import { readRuntimeStackFrames, type RuntimeStackLocation } from './stack_trace';

export type RuntimeLuaBindingLocation = { readonly kind: 'frame'; readonly value: Blua32DebugValueLocation; readonly scalarType?: Blua32TypeRefKind.U32 }
	| { readonly kind: 'capture'; readonly index: number; readonly scalarType?: Blua32TypeRefKind.U32 };
export type RuntimeLuaFrameBinding = {
	readonly name: string;
	readonly isConst: boolean;
	readonly definition: SourceRange | null;
} & (
	| { readonly kind: 'slot'; readonly location: RuntimeLuaBindingLocation | null }
	| { readonly kind: 'address'; readonly address: number }
	| { readonly kind: 'type' }
);
export type RuntimeLuaFrameScope = {
	readonly kind: 'locals' | 'upvalues' | 'statics';
} & (
	| { readonly status: 'available'; readonly bindings: readonly RuntimeLuaFrameBinding[] }
	| { readonly status: 'symbols-unavailable' | 'function-unmapped' | 'source-unmapped' }
);

/** Installed locations for one logical frame, not a name lookup across recursive invocations. */
export function runtimeLuaFrameScopes(frame: RuntimeStackLocation, inlineDepth: number): RuntimeLuaFrameScope[] {
	const image = frame.toolingImage, symbols = image.symbols, functionIndex = frame.functionIndex;
	if (symbols === null || functionIndex < 0) {
		const status = symbols === null ? 'symbols-unavailable' : 'function-unmapped';
		return [{ kind: 'locals', status }, { kind: 'upvalues', status }, { kind: 'statics', status }];
	}
	const scopes: RuntimeLuaFrameScope[] = [];
	const range = blua32SourceRangeAtPc(symbols, image.layout.header.textAddress, frame.tracePc);
	const inlineSites = blua32InlineCallSitesAtPc(symbols, image.layout.header.textAddress, frame.tracePc);
	if (range === null) scopes.push({ kind: 'locals', status: 'source-unmapped' });
	else {
		const bindings: RuntimeLuaFrameBinding[] = [];
		for (const slot of symbols.metadata.localSlotsByFunction[functionIndex]) {
			if (slot.inlineCallSites.length !== inlineDepth) continue;
			const context = resolveInlineLocalContextRange(slot, range, inlineSites);
			if (context === null || context.path !== slot.scope.path
				|| !sourcePositionInRange(context.start.line, context.start.column, slot.scope)) continue;
			const value = blua32DebugValueAtPc(slot.valueLocations, image.layout.functions[functionIndex].codeAddress, frame.tracePc);
			bindings.push({ kind: 'slot', name: slot.name, isConst: slot.isConst, definition: slot.definition,
				location: value === undefined ? null : { kind: 'frame', value, scalarType: slot.scalarType } });
		}
		scopes.push({ kind: 'locals', status: 'available', bindings });
	}
	if (range === null && inlineDepth !== 0) scopes.push({ kind: 'upvalues', status: 'source-unmapped' });
	else {
		const bindings: RuntimeLuaFrameBinding[] = [];
		for (const slot of symbols.metadata.outerBindingsByFunction[functionIndex]) {
			if (slot.inlineCallSites.length !== inlineDepth) continue;
			if (range !== null && resolveInlineLocalContextRange(slot, range, inlineSites) === null) continue;
			const local = symbols.metadata.lexicalDeclarations[slot.declarationIndex];
			const value = blua32DebugValueAtPc(slot.valueLocations, image.layout.functions[functionIndex].codeAddress, frame.tracePc);
			bindings.push({ kind: 'slot', name: local.name, isConst: local.isConst, definition: local.definition,
				location: slot.location === null || !blua32SlotLiveAtPc(slot.liveWordRanges, image.layout.functions[functionIndex].codeAddress, frame.tracePc) ? null
					: slot.location.inStack ? value === undefined ? null : { kind: 'frame', value, scalarType: local.scalarType } : { kind: 'capture', index: slot.location.index, scalarType: local.scalarType } });
		}
		scopes.push({ kind: 'upvalues', status: 'available', bindings });
	}
	if (range === null) scopes.push({ kind: 'statics', status: 'source-unmapped' });
	else {
		const statics = symbols.metadata.staticScopes;
		const names = new Map(statics.globals.map(index => {
			const declaration = statics.declarations[index];
			return [declaration.name, declaration];
		}));
		for (const scope of scopes) if (scope.status === 'available') {
			for (const binding of scope.bindings) names.delete(binding.name);
		}
		for (const binding of statics.bindingsByFunction[functionIndex]) {
			if (binding.inlineDepth !== inlineDepth
				|| !blua32SlotLiveAtPc(binding.visibleWordRanges, image.layout.functions[functionIndex].codeAddress, frame.tracePc)) continue;
			const declaration = statics.declarations[binding.declarationIndex];
			names.set(declaration.name, declaration);
		}
		const bindings: RuntimeLuaFrameBinding[] = [];
		for (const declaration of names.values()) {
			const common = { name: declaration.name, definition: declaration.definition, isConst: true };
			bindings.push(declaration.kind === StaticDeclarationKind.Type ? { ...common, kind: 'type' }
				: { ...common, kind: 'address', address: declaration.address! });
		}
		scopes.push({ kind: 'statics', status: 'available', bindings });
	}
	return scopes;
}

export type RuntimeLuaInspectionValue = SuspendedGuestRead | {
	readonly kind: 'unavailable';
	readonly reason: 'source_changed' | 'not_loaded' | 'not_in_scope' | 'not_runtime_value';
};

const SOURCE_CHANGED: RuntimeLuaInspectionValue = { kind: 'unavailable', reason: 'source_changed' };
const NOT_LOADED: RuntimeLuaInspectionValue = { kind: 'unavailable', reason: 'not_loaded' };
const NOT_IN_SCOPE: RuntimeLuaInspectionValue = { kind: 'unavailable', reason: 'not_in_scope' };
const NOT_RUNTIME_VALUE: RuntimeLuaInspectionValue = { kind: 'unavailable', reason: 'not_runtime_value' };

/** The compiler owns export-slot names; an installed slot is not evidence that its initializer ran. */
export function readRuntimeLuaModuleExport(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, domain: ResourceDomain, modulePath: string,
): RuntimeLuaInspectionValue {
	const image = domain === SYSTEM_RESOURCE_DOMAIN ? sources.currentBlua32Media.system : sources.currentBlua32Media.cartridgeSlots[domain];
	if (image === null) return NOT_LOADED;
	const name = buildModuleExportSlotName(modulePath, []);
	const registerFile = image.globalRegisterFileByName.get(name);
	if (registerFile === undefined) return NOT_LOADED;
	return { kind: 'value', value: registerFile === Blua32GlobalRegisterFile.System ? guest.systemGlobal(name) : guest.global(name) };
}

export type RuntimeLuaFunctionSource = {
	readonly executionDomain: ResourceDomain;
	readonly resource: ResourceIdentity;
	readonly range: SourceRange;
	readonly installedSource: string;
};

export type CapturedLuaSourceLocation = {
	readonly resource: ResourceIdentity;
	readonly range: SourceRange;
	readonly installedSource: string;
};

/** Resolve an observed PC only in its captured installation, not current media or issuing-slot aliases. */
export function capturedLuaSourceAtPc(image: Blua32SourceImage, pc: number): CapturedLuaSourceLocation | undefined {
	if (image.symbols === null) return undefined;
	const range = blua32SourceRangeAtPc(image.symbols, image.layout.header.textAddress, pc);
	if (range === null) return undefined;
	const source = image.sources.get(toLuaModulePath(range.path));
	if (source === undefined) return undefined;
	return { resource: { contextId: image.sourceContextId, path: source.displayPath },
		range: { path: source.displayPath, start: range.start, end: range.end }, installedSource: readBlua32CompiledSource(source) };
}

/** Read a module-scoped local retained by this closure, not a same-name local in a factory. */
export function readRuntimeLuaModuleCapture(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, domain: ResourceDomain,
	modulePath: string, closure: SuspendedGuestValue, name: string,
): RuntimeLuaInspectionValue {
	const location = guest.linkedFunctionLocation(closure);
	if (location === undefined || location.domain !== domain) return NOT_IN_SCOPE;
	const image = domain === SYSTEM_RESOURCE_DOMAIN ? sources.currentBlua32Media.system : sources.currentBlua32Media.cartridgeSlots[domain];
	if (image === null || image.symbols === null) return NOT_LOADED;
	const symbols = image.symbols;
	const module = symbols.moduleFunctions.find(entry => entry.path === modulePath);
	if (module === undefined) return NOT_LOADED;
	const functionIndex = blua32FunctionIndexAtAddress(image.layout, location.address);
	if (functionIndex < 0) return NOT_IN_SCOPE;
	const moduleIndex = blua32FunctionIndexAtAddress(image.layout, module.address);
	const moduleId = symbols.metadata.functionIds[moduleIndex];
	const bindings = symbols.metadata.upvalueBindingsByFunction[functionIndex];
	let upvalueIndex = -1;
	for (let index = 0; index < bindings.length; index += 1) {
		const local = symbols.metadata.lexicalDeclarations[bindings[index]];
		if (local.functionId !== moduleId || local.name !== name || local.definition === null) continue;
		// Preserved capture slots can outlive their use after Hot Resume. A name
		// query cannot choose between distinct bindings in the defining function.
		if (upvalueIndex !== -1) return NOT_IN_SCOPE;
		upvalueIndex = index;
	}
	return upvalueIndex === -1 ? NOT_IN_SCOPE : {
		kind: 'value', value: guest.readCapture(closure, upvalueIndex, symbols.metadata.lexicalDeclarations[bindings[upvalueIndex]].scalarType),
	};
}

/** A closure's current mapped call target, never its presumed allocation/registration site. */
export function runtimeLuaFunctionSource(sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, value: SuspendedGuestValue): RuntimeLuaFunctionSource | undefined {
	const location = guest.linkedFunctionLocation(value);
	if (location === undefined) return undefined;
	const { domain, address } = location;
	const image = domain === SYSTEM_RESOURCE_DOMAIN ? sources.currentBlua32Media.system : sources.currentBlua32Media.cartridgeSlots[domain];
	if (image === null || image.symbols === null) return undefined;
	const index = blua32FunctionIndexAtAddress(image.layout, address);
	if (index < 0) return undefined;
	const definition = image.symbols.metadata.functionDefinitions[index];
	if (definition === null) return undefined;
	const record = image.sources.get(toLuaModulePath(definition.path))!;
	return { executionDomain: domain, resource: { contextId: image.sourceContextId, path: record.displayPath }, range: { ...definition, path: record.displayPath },
		installedSource: readBlua32CompiledSource(record) };
}

/** Current address/bus and installed metadata own correspondence, not closure allocation identity. */
export class RuntimeLuaFunctionSourceCache {
	private readonly location: RuntimeFunctionLocationBuffer = { domain: null, address: 0 };
	private media: RuntimeInstalledSourceState['currentBlua32Media'] | undefined;
	private source: RuntimeLuaFunctionSource | undefined;

	public constructor(private readonly sources: RuntimeInstalledSourceState, private readonly guest: SuspendedGuestSession) {}
	public invalidate(): void { this.media = undefined; }
	public update(value: SuspendedGuestValue): RuntimeLuaFunctionSource | undefined {
		const previousDomain = this.location.domain, previousAddress = this.location.address;
		const location = this.guest.functionLocation(value, this.location);
		if (location === undefined || location.domain === null) return undefined;
		const { sources } = this;
		if (previousDomain !== location.domain || previousAddress !== location.address || this.media !== sources.currentBlua32Media) {
			this.media = sources.currentBlua32Media;
			this.source = runtimeLuaFunctionSource(sources, this.guest, value);
		}
		return this.source;
	}
}

type CapturedRead = { kind: 'snapshot'; value: ValueSnapshot } | { kind: 'unavailable'; reason: 'not_captured' | 'not_a_table' };
function readCapturedPath(frame: RuntimeCpuFaultFrame, captured: ValueSnapshot | null, parts: readonly string[]): CapturedRead {
	if (captured === null) return { kind: 'unavailable', reason: 'not_captured' };
	let value = captured;
	for (let i = 1; ;) {
		if (value.kind === 'reference') value = frame.objects.get(value.id)!;
		if (i === parts.length) return { kind: 'snapshot', value };
		if (value.kind === 'record' || value.kind === 'array') {
			if (value.kind === 'array' && parts[i] === 'length') { value = { kind: 'integer', value: value.length }; ++i; continue; }
			let name = '', field: typeof value.fields[number] | undefined;
			for (; i < parts.length; ++i) {
				name += (name === '' ? '' : '.') + parts[i];
				field = value.fields.find(field => field.name === name);
				if (field !== undefined) { ++i; break; }
			}
			if (field === undefined) return { kind: 'unavailable', reason: 'not_captured' };
			value = field.value; continue;
		}
		if (value.kind !== 'table') return { kind: 'unavailable', reason: 'not_a_table' };
		const entry = value.entries.find(({ key }) => key.kind === 'string' && !key.omitted && key.value === parts[i]);
		// Fault previews capture stored fields, not every slot or inherited member.
		if (!entry) return { kind: 'unavailable', reason: 'not_captured' };
		value = entry.value; ++i;
	}
}

/** Read a written binding from its installed debug location; never evaluate Lua or infer a value. */
export function readRuntimeLuaValue(
	runtime: Runtime,
	sources: RuntimeSourceState,
	fault: RuntimeFaultState,
	guest: SuspendedGuestSession,
	analysis: FileSemanticData,
	identity: ResourceIdentity,
	domain: ResourceDomain,
	parts: readonly string[],
	line: number,
	column: number,
): RuntimeLuaInspectionValue | CapturedRead {
	const image = domain === SYSTEM_RESOURCE_DOMAIN ? sources.currentBlua32Media.system : sources.currentBlua32Media.cartridgeSlots[domain];
	if (image === null || image.sourceContextId !== identity.contextId) return NOT_LOADED;
	const record = sources.catalog.resolveLuaSource(identity)!.record;
	const installed = domain === SYSTEM_RESOURCE_DOMAIN
		? sources.systemInstalledBlua32Sources : sources.cartridgeSlots[domain]!.installedBlua32Sources;
	const installedSource = installed.get(record.module_path);
	if (installedSource === undefined) return NOT_LOADED;
	if (analysis.source !== installedSource) return SOURCE_CHANGED;

	const name = parts[0];
	const occurrence = findLuaSemanticOccurrenceAt(analysis, line, column);
	const binding = occurrence?.kind === 'declaration' && occurrence.declaration.namePath.length === 1
		&& occurrence.declaration.name === name
		? { kind: 'declaration' as const, declaration: occurrence.declaration }
		: findLuaLexicalBindingAt(analysis, name, line, column);
	const installedImage = domain === SYSTEM_RESOURCE_DOMAIN ? sources.currentBlua32Media.system : sources.currentBlua32Media.cartridgeSlots[domain];
	if (binding.kind === 'declaration' && isLuaStaticDeclaration(binding.declaration)) {
		if (binding.declaration.kind === 'type') return NOT_RUNTIME_VALUE;
		if (installedImage === null || installedImage.symbols === null) return NOT_LOADED;
		const definition = { ...analysis.chunk.locations.range(binding.declaration.span), path: record.module_path };
		const declaration = installedImage.symbols.metadata.staticScopes.declarations.find(entry => sourceRangesEqual(entry.definition, definition));
		if (declaration === undefined) return NOT_LOADED;
		return declaration.kind === StaticDeclarationKind.Type ? NOT_RUNTIME_VALUE : guest.readStringPath(valueInteger(declaration.address!), parts, 1);
	}
	if (binding.kind === 'global' || binding.kind === 'declaration' && binding.declaration.isGlobal) {
		if (installedImage === null) return NOT_LOADED;
		const statics = installedImage.symbols?.metadata.staticScopes;
		if (statics !== undefined) {
			const index = statics.globals.find(index => statics.declarations[index].name === name);
			if (index !== undefined) {
				const declaration = statics.declarations[index];
				return declaration.kind === StaticDeclarationKind.Type ? NOT_RUNTIME_VALUE : guest.readStringPath(valueInteger(declaration.address!), parts, 1);
			}
		}
		const registerFile = installedImage.globalRegisterFileByName.get(name);
		if (registerFile === undefined) return NOT_LOADED;
		if (fault.faultSnapshot !== null) return { kind: 'unavailable', reason: 'not_captured' };
		const root = registerFile === Blua32GlobalRegisterFile.System ? guest.systemGlobal(name) : guest.global(name);
		return guest.readStringPath(root, parts, 1);
	}

	let declaration: SourceRange;
	if (binding.kind === 'receiver') {
		const receiver = analysis.scopesById.get(binding.scope)!.implicitSelfValue!;
		declaration = analysis.chunk.locations.range(receiver.root.syntax.span);
	} else declaration = analysis.chunk.locations.range(binding.declaration.span);
	// The binder owns opaque file addresses; installed symbols own canonical module paths.
	const definition = { ...declaration, path: record.module_path };
	const cpu = runtime.machine.cpu;
	const live = fault.faultSnapshot === null ? readRuntimeStackFrames(cpu, sources) : undefined;
	const frames = live ?? fault.lastCpuFaultSnapshot;
	for (let frameIndex = frames.length - 1; frameIndex >= 0; frameIndex--) {
		const frame = frames[frameIndex];
		if (frame.executionDomainId !== domain) continue;
		const captured = live === undefined ? fault.lastCpuFaultSnapshot[frameIndex] : undefined;
		const { toolingImage: image, tracePc: pc, functionIndex } = frame;
		if (image.symbols === null || functionIndex < 0) continue;
		const symbols = image.symbols;
		const range = blua32SourceRangeAtPc(symbols, image.layout.header.textAddress, pc);
		const inlineSites = blua32InlineCallSitesAtPc(symbols, image.layout.header.textAddress, pc);
		for (const [slotIndex, slot] of symbols.metadata.localSlotsByFunction[functionIndex].entries()) {
			if (!sourceRangesEqual(slot.definition, definition)) continue;
			const context = range === null ? null : resolveInlineLocalContextRange(slot, range, inlineSites);
			if (context === null && slot.inlineCallSites.length !== 0) continue;
			// This invocation owns the binding. An unavailable location must not
			// redirect the read to an older recursive call with the same declaration.
			if (context === null || context.path !== definition.path
				|| !sourcePositionInRange(context.start.line, context.start.column, slot.scope)
				) return NOT_IN_SCOPE;
			const location = blua32DebugValueAtPc(slot.valueLocations, image.layout.functions[functionIndex].codeAddress, pc);
			if (location === undefined) return NOT_IN_SCOPE;
			if (captured !== undefined) return readCapturedPath(captured, captured.locals[slotIndex], parts);
			return guest.readStringPath(guest.frameValue(live![frameIndex], location, slot.scalarType), parts, 1);
		}
		for (const [slotIndex, slot] of symbols.metadata.outerBindingsByFunction[functionIndex].entries()) {
			const local = symbols.metadata.lexicalDeclarations[slot.declarationIndex];
			if (local.definition === null || !sourceRangesEqual(local.definition, definition)) continue;
			if (slot.inlineCallSites.length !== 0 && (range === null || resolveInlineLocalContextRange(slot, range, inlineSites) === null)) continue;
			const location = slot.location;
			if (location === null || !blua32SlotLiveAtPc(slot.liveWordRanges, image.layout.functions[functionIndex].codeAddress, pc)) return NOT_IN_SCOPE;
			const physical = blua32DebugValueAtPc(slot.valueLocations, image.layout.functions[functionIndex].codeAddress, pc);
			if (location.inStack && physical === undefined) return NOT_IN_SCOPE;
			if (captured !== undefined) return readCapturedPath(captured, captured.outers[slotIndex], parts);
			const value = location.inStack ? guest.frameValue(live![frameIndex], physical!, local.scalarType)
				: guest.readCapture(guest.frameCallable(live![frameIndex]), location.index, local.scalarType);
			return guest.readStringPath(value, parts, 1);
		}
	}
	return NOT_IN_SCOPE;
}
