import type { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { valueInteger } from 'bmsx-machine/machine/cpu/values/value';
import { buildModuleSlotName } from 'bmsx-sdk/toolchain/ts/lua/module_path';
import type { UpvalueLocation } from 'bmsx-spec/blua32/image_format';
import { blua32FunctionIndexAtAddress } from 'bmsx-sdk/toolchain/ts/rompack/blua32_image';
import { blua32ToolingImageForDomain } from 'bmsx-sdk/toolchain/ts/rompack/blua32_media';
import {
	blua32CaptureLocation, blua32InlineCallSitesAtPc, blua32OuterDeclarationInScope, blua32SourceRangeAtPc, blua32SlotLiveAtPc,
	type Blua32LocalSlotDebug, type Blua32StaticDeclarationDebug,
} from 'bmsx-sdk/toolchain/ts/rompack/blua32_symbols';
import { inlineCallSiteChainStartsWith, resolveInlineLocalContextRange } from 'bmsx-sdk/toolchain/ts/lua/compiler/inline_debug';
import { StaticDeclarationKind } from 'bmsx-sdk/toolchain/ts/lua/compiler/declaration_kind';
import type { FileSemanticData } from 'bmsx-sdk/toolchain/ts/lua/semantic/model';
import { findLuaSemanticOccurrenceAt } from 'bmsx-sdk/toolchain/ts/lua/semantic/position_query';
import { findLuaLexicalBindingAt } from 'bmsx-sdk/toolchain/ts/lua/semantic/scope_query';
import { isLuaStaticDeclaration } from 'bmsx-sdk/toolchain/ts/lua/semantic/static_declarations';
import { compareSourcePosition, sourcePositionInRange } from 'bmsx-sdk/toolchain/ts/lua/semantic/source_range';
import { sourceRangesEqual, type SourcePosition, type SourceRange } from 'bmsx-sdk/toolchain/ts/lua/source_range';
import { SYSTEM_RESOURCE_DOMAIN, type ResourceDomain, type ResourceIdentity } from '../common/resource';
import type { ValueSnapshot } from './value_snapshot';
import type { RuntimeCpuFaultFrame, RuntimeFaultState } from './fault_state';
import { Blua32GlobalRegisterFile, type Blua32Image, type Blua32SourceImage, type RuntimeSourceState, type RuntimeInstalledSourceState } from './sources';
import { readBlua32CompiledSource } from 'bmsx-sdk/toolchain/ts/rompack/blua32_sources';
import type { SuspendedGuestRead, SuspendedGuestSession, SuspendedGuestValue, RuntimeFunctionLocationBuffer } from './suspended_guest';
import type { RuntimeStackFrame } from './stack_trace';

export type RuntimeLuaFrameBinding = {
	readonly pointerType?: string;
	readonly readOnly?: boolean;
	readonly name: string;
	readonly isConst: boolean;
	readonly definition: SourceRange | null;
} & (
	| { readonly kind: 'slot'; readonly location: UpvalueLocation | null }
	| { readonly kind: 'address'; readonly address: number }
	| { readonly kind: 'type' }
);
export type RuntimeLuaFrameScope = {
	readonly kind: 'locals' | 'upvalues' | 'statics';
} & (
	| { readonly status: 'available'; readonly bindings: readonly RuntimeLuaFrameBinding[] }
	| { readonly status: 'symbols-unavailable' | 'function-unmapped' | 'source-unmapped' }
);

// A global static loses to every declaration in scope.
const GLOBAL_SCOPE_START: SourcePosition = { line: -1, column: -1 };

/** Installed locations for one logical frame, not a name lookup across recursive invocations. */
export function runtimeLuaFrameScopes(frame: RuntimeStackFrame, inlineDepth: number, visible?: Map<string, RuntimeLuaFrameBinding>): RuntimeLuaFrameScope[] {
	if (frame.functionAddress === 0) return []; // A builtin has no locals, captures or statics.
	const image = frame.toolingImage, symbols = image.symbols, functionIndex = frame.functionIndex;
	if (symbols === null || functionIndex < 0) {
		const status = symbols === null ? 'symbols-unavailable' : 'function-unmapped';
		return [{ kind: 'locals', status }, { kind: 'upvalues', status }, { kind: 'statics', status }];
	}
	const metadata = symbols.metadata;
	const codeAddress = image.layout.functions[functionIndex].address;
	const scopes: RuntimeLuaFrameScope[] = [];
	const range = blua32SourceRangeAtPc(symbols, image.layout.header.textAddress, frame.tracePc);
	const inlineSites = blua32InlineCallSitesAtPc(symbols, image.layout.header.textAddress, frame.tracePc);
	const functionId = inlineDepth === 0 ? metadata.functionIds[functionIndex] : inlineSites[inlineDepth - 1].calleeFunctionId;
	const context = range === null ? null : inlineDepth === inlineSites.length ? range : inlineSites[inlineDepth].callRange;
	const locals: Blua32LocalSlotDebug[] = [];
	const localBindings: RuntimeLuaFrameBinding[] = [];
	if (context === null) scopes.push({ kind: 'locals', status: 'source-unmapped' });
	else {
		for (const slot of metadata.localSlotsByFunction[functionIndex]) {
			if (slot.inlineCallSites.length !== inlineDepth || !inlineCallSiteChainStartsWith(inlineSites, slot.inlineCallSites)
				|| context.path !== slot.scope.path || !sourcePositionInRange(context.start.line, context.start.column, slot.scope)) continue;
			locals.push(slot);
			localBindings.push({ kind: 'slot', name: slot.name, pointerType: slot.pointerType, isConst: slot.isConst, definition: slot.definition,
				location: blua32SlotLiveAtPc(slot.liveWordRanges, codeAddress, frame.tracePc)
					? { inStack: true, index: slot.registerIndex } : null });
		}
		scopes.push({ kind: 'locals', status: 'available', bindings: localBindings });
	}
	const captures = metadata.upvalueBindingsByFunction[inlineDepth === 0 ? functionIndex : metadata.functionIds.indexOf(functionId)];
	const upvalues: RuntimeLuaFrameBinding[] = [];
	if (context === null && inlineDepth !== 0) scopes.push({ kind: 'upvalues', status: 'source-unmapped' });
	else {
		for (const declarationIndex of captures) {
			const local = metadata.lexicalDeclarations[declarationIndex];
			const capture = blua32CaptureLocation(metadata, functionIndex, declarationIndex, inlineSites, inlineDepth);
			upvalues.push({ kind: 'slot', name: local.name, pointerType: local.pointerType, isConst: local.isConst, definition: local.definition,
				location: capture === null ? null : capture.kind === 'upvalue' ? { inStack: false, index: capture.index }
					: blua32SlotLiveAtPc(capture.slot.liveWordRanges, codeAddress, frame.tracePc)
						? { inStack: true, index: capture.slot.registerIndex } : null });
		}
		scopes.push({ kind: 'upvalues', status: 'available', bindings: upvalues });
	}
	if (context === null) scopes.push({ kind: 'statics', status: 'source-unmapped' });
	else {
		// A name resolves to the declaration in scope that became visible last.
		const statics = metadata.staticScopes;
		const winners = new Map<string, { start: SourcePosition; binding: RuntimeLuaFrameBinding }>();
		const consider = (start: SourcePosition, binding: RuntimeLuaFrameBinding): void => {
			const name = binding.name;
			const current = winners.get(name);
			if (current === undefined || compareSourcePosition(start.line, start.column, current.start.line, current.start.column) >= 0) {
				winners.set(name, { start, binding });
			}
		};
		const considerStatic = (declaration: Blua32StaticDeclarationDebug, start: SourcePosition) => {
			const common = { name: declaration.name, definition: declaration.definition, isConst: true };
			consider(start, declaration.kind === StaticDeclarationKind.Type ? { ...common, kind: 'type' }
				: { ...common, kind: 'address', address: declaration.address!, pointerType: declaration.pointerType,
					readOnly: declaration.kind === StaticDeclarationKind.Rodata });
		};
		for (const index of statics.globals) considerStatic(statics.declarations[index], GLOBAL_SCOPE_START);
		for (const declaration of statics.declarations) {
			if (declaration.scope.path === context.path
				&& sourcePositionInRange(context.start.line, context.start.column, declaration.scope)) considerStatic(declaration, declaration.scope.start);
		}
		// An uncaptured declaration still shadows globals during evaluation.
		for (let i = 0; i < metadata.lexicalDeclarations.length; i++) {
			const local = metadata.lexicalDeclarations[i];
			if (!blua32OuterDeclarationInScope(local, functionId, context)) continue;
			const captured = captures.indexOf(i);
			consider(local.scope.start, captured >= 0 ? upvalues[captured] : local.address !== undefined ? {
				kind: 'address', name: local.name, definition: local.definition, isConst: true, address: local.address, pointerType: local.pointerType,
			} : {
				kind: 'slot', name: local.name, definition: local.definition, isConst: local.isConst, location: null,
			});
		}
		for (let i = 0; i < locals.length; i++) consider(locals[i].scope.start, localBindings[i]);
		const bindings: RuntimeLuaFrameBinding[] = [];
		for (const { binding } of winners.values()) {
			visible?.set(binding.name, binding);
			if (binding.kind !== 'slot') bindings.push(binding);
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
	const image = domain === SYSTEM_RESOURCE_DOMAIN ? sources.currentBlua32Media.system : sources.currentBlua32Media.cartridge;
	if (image === null) return NOT_LOADED;
	const name = buildModuleSlotName(modulePath);
	const registerFile = image.globalRegisterFileByName.get(name);
	if (registerFile === undefined) return NOT_LOADED;
	return { kind: 'value', value: registerFile === Blua32GlobalRegisterFile.System ? guest.systemGlobal(name) : guest.global(name) };
}

// Module statics and module-local capture slots are fixed for an installed
// image. Studio reads them on every visible frame, so each image resolves a
// binding once instead of scanning its symbol tables per read.
const CAPTURE_NOT_IN_SCOPE = -1, CAPTURE_NOT_LOADED = -2;
type ModuleBindings = {
	statics: ReadonlyMap<string, ReadonlyMap<string, number>> | undefined;
	readonly captures: Map<string, Map<number, Map<string, number>>>;
};
const moduleBindings = new WeakMap<Blua32Image, ModuleBindings>();
const captureLocation: RuntimeFunctionLocationBuffer = { domain: null, address: 0 };

function moduleBindingsOf(image: Blua32Image): ModuleBindings {
	let bindings = moduleBindings.get(image);
	if (bindings === undefined) moduleBindings.set(image, bindings = { statics: undefined, captures: new Map() });
	return bindings;
}

/** A module's storage word by its static declaration in the installed image; type declarations have no word. */
export function readRuntimeLuaModuleStaticWord(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, domain: ResourceDomain, modulePath: string, name: string,
): number | undefined {
	const image = domain === SYSTEM_RESOURCE_DOMAIN ? sources.currentBlua32Media.system : sources.currentBlua32Media.cartridge;
	if (image === null || image.symbols === null) return undefined;
	const bindings = moduleBindingsOf(image);
	if (bindings.statics === undefined) {
		const statics = new Map<string, Map<string, number>>();
		for (const declaration of image.symbols.metadata.staticScopes.declarations) {
			if (declaration.address === undefined) continue;
			const path = declaration.definition.path;
			let names = statics.get(path);
			if (names === undefined) statics.set(path, names = new Map());
			names.set(declaration.name, declaration.address);
		}
		bindings.statics = statics;
	}
	const address = bindings.statics.get(modulePath)?.get(name);
	return address === undefined ? undefined : guest.cpu.memory.readMappedU32LE(address);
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
	const source = image.sources.get(range.path);
	if (source === undefined) return undefined;
	return { resource: { contextId: image.sourceContextId, path: source.displayPath },
		range: { path: source.displayPath, start: range.start, end: range.end }, installedSource: readBlua32CompiledSource(source) };
}

function resolveModuleCaptureSlot(image: Blua32Image, modulePath: string, functionAddress: number, name: string): number {
	const symbols = image.symbols!;
	const module = symbols.moduleFunctions.find(entry => entry.path === modulePath);
	if (module === undefined) return CAPTURE_NOT_LOADED;
	const functionIndex = blua32FunctionIndexAtAddress(image.layout, functionAddress);
	if (functionIndex < 0) return CAPTURE_NOT_IN_SCOPE;
	const moduleId = symbols.metadata.functionIds[blua32FunctionIndexAtAddress(image.layout, module.address)];
	const bindings = symbols.metadata.upvalueBindingsByFunction[functionIndex];
	let upvalueIndex = CAPTURE_NOT_IN_SCOPE;
	for (let index = 0; index < bindings.length; index += 1) {
		const local = symbols.metadata.lexicalDeclarations[bindings[index]];
		if (local.functionId !== moduleId || local.name !== name) continue;
		// A name query cannot choose between distinct same-name bindings of the
		// defining function.
		if (upvalueIndex !== CAPTURE_NOT_IN_SCOPE) return CAPTURE_NOT_IN_SCOPE;
		upvalueIndex = index;
	}
	return upvalueIndex;
}

/** Read a module-scoped local retained by this closure, not a same-name local in a factory. */
export function readRuntimeLuaModuleCapture(
	sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, domain: ResourceDomain,
	modulePath: string, closure: SuspendedGuestValue, name: string,
): RuntimeLuaInspectionValue {
	const location = guest.functionLocation(closure, captureLocation);
	if (location === undefined || location.domain === null || location.domain !== domain) return NOT_IN_SCOPE;
	const image = domain === SYSTEM_RESOURCE_DOMAIN ? sources.currentBlua32Media.system : sources.currentBlua32Media.cartridge;
	if (image === null || image.symbols === null) return NOT_LOADED;
	const captures = moduleBindingsOf(image).captures;
	let functions = captures.get(modulePath);
	if (functions === undefined) captures.set(modulePath, functions = new Map());
	let names = functions.get(location.address);
	if (names === undefined) functions.set(location.address, names = new Map());
	let upvalueIndex = names.get(name);
	if (upvalueIndex === undefined) names.set(name, upvalueIndex = resolveModuleCaptureSlot(image, modulePath, location.address, name));
	if (upvalueIndex === CAPTURE_NOT_LOADED) return NOT_LOADED;
	return upvalueIndex === CAPTURE_NOT_IN_SCOPE ? NOT_IN_SCOPE : {
		kind: 'value', value: guest.cpu.readClosureUpvalue(closure, upvalueIndex),
	};
}

/** A closure's current mapped call target, never its presumed allocation/registration site. */
export function runtimeLuaFunctionSource(sources: RuntimeInstalledSourceState, guest: SuspendedGuestSession, value: SuspendedGuestValue): RuntimeLuaFunctionSource | undefined {
	const location = guest.linkedFunctionLocation(value);
	if (location === undefined) return undefined;
	const { domain, address } = location;
	// Only cart code has sources.
	const image = domain === SYSTEM_RESOURCE_DOMAIN ? null : sources.currentBlua32Media.cartridge;
	if (image === null || image.symbols === null) return undefined;
	const index = blua32FunctionIndexAtAddress(image.layout, address);
	if (index < 0) return undefined;
	const definition = image.symbols.metadata.functionDefinitions[index];
	if (definition === null) return undefined;
	const record = image.sources.get(definition.path)!;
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
function readCapturedPath(frame: RuntimeCpuFaultFrame, value: ValueSnapshot, parts: readonly string[]): CapturedRead {
	for (let i = 1; ; i++) {
		if (value.kind === 'reference') value = frame.tables.get(value.id)!;
		if (i === parts.length) return { kind: 'snapshot', value };
		if (value.kind !== 'table') return { kind: 'unavailable', reason: 'not_a_table' };
		const entry = value.entries.find(({ key }) => key.kind === 'string' && !key.omitted && key.value === parts[i]);
		// Fault previews capture stored fields, not every slot or inherited member.
		if (!entry) return { kind: 'unavailable', reason: 'not_captured' };
		value = entry.value;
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
	// Studio's sources are cart sources.
	const image = domain === SYSTEM_RESOURCE_DOMAIN ? null : sources.currentBlua32Media.cartridge;
	if (image === null || image.sourceContextId !== identity.contextId) return NOT_LOADED;
	const record = sources.catalog.resolveLuaSource(identity)!.record;
	const installedSource = sources.cartridge!.installedBlua32Sources.get(record.module_path);
	if (installedSource === undefined) return NOT_LOADED;
	if (analysis.source !== installedSource) return SOURCE_CHANGED;

	const name = parts[0];
	const occurrence = findLuaSemanticOccurrenceAt(analysis, line, column);
	const binding = occurrence?.kind === 'declaration' && occurrence.declaration.namePath.length === 1
		&& occurrence.declaration.name === name
		? { kind: 'declaration' as const, declaration: occurrence.declaration }
		: findLuaLexicalBindingAt(analysis, name, line, column);
	if (binding.kind === 'declaration' && isLuaStaticDeclaration(binding.declaration)) {
		if (binding.declaration.kind === 'type') return NOT_RUNTIME_VALUE;
		if (image === null || image.symbols === null) return NOT_LOADED;
		const definition = { ...analysis.chunk.locations.range(binding.declaration.span), path: record.module_path };
		const declaration = image.symbols.metadata.staticScopes.declarations.find(entry => sourceRangesEqual(entry.definition, definition));
		if (declaration === undefined) return NOT_LOADED;
		return declaration.kind === StaticDeclarationKind.Type ? NOT_RUNTIME_VALUE : guest.readStringPath(valueInteger(declaration.address!), parts, 1);
	}
	if (binding.kind === 'global' || binding.kind === 'declaration' && binding.declaration.isGlobal) {
		if (image === null) return NOT_LOADED;
		const statics = image.symbols?.metadata.staticScopes;
		if (statics !== undefined) {
			const index = statics.globals.find(index => statics.declarations[index].name === name);
			if (index !== undefined) {
				const declaration = statics.declarations[index];
				return declaration.kind === StaticDeclarationKind.Type ? NOT_RUNTIME_VALUE : guest.readStringPath(valueInteger(declaration.address!), parts, 1);
			}
		}
		const registerFile = image.globalRegisterFileByName.get(name);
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
	const faultFrames = fault.faultSnapshot === null ? undefined : fault.lastCpuFaultSnapshot;
	const depth = faultFrames === undefined ? cpu.getFrameDepth() : faultFrames.length;
	for (let frameIndex = depth - 1; frameIndex >= 0; frameIndex -= 1) {
		const captured = faultFrames?.[frameIndex];
		const frameDomain = captured === undefined ? cpu.readFrameExecutionDomain(frameIndex) : captured.executionDomainId;
		if (frameDomain !== domain) continue;
		const image = captured === undefined ? blua32ToolingImageForDomain(sources.currentBlua32Media, frameDomain) : captured.toolingImage;
		if (image === null || image.symbols === null) continue;
		const functionIndex = captured === undefined
			? blua32FunctionIndexAtAddress(image.layout, cpu.readFrameFunctionAddress(frameIndex)) : captured.functionIndex;
		if (functionIndex < 0) continue;
		const pc = captured !== undefined ? captured.tracePc
			: frameIndex + 1 < depth && !cpu.readFrameReturnsToCompletionLatch(frameIndex + 1)
				? cpu.readFrameCallSitePc(frameIndex + 1) : cpu.readFramePc(frameIndex);
		const symbols = image.symbols;
		const range = blua32SourceRangeAtPc(symbols, image.layout.header.textAddress, pc);
		const inlineSites = blua32InlineCallSitesAtPc(symbols, image.layout.header.textAddress, pc);
		for (const slot of symbols.metadata.localSlotsByFunction[functionIndex]) {
			if (!sourceRangesEqual(slot.definition, definition)) continue;
			const context = range === null ? null : resolveInlineLocalContextRange(slot, range, inlineSites);
			if (context === null && slot.inlineCallSites.length !== 0) continue;
			// This invocation owns the binding. An unavailable location must not
			// redirect the read to an older recursive call with the same declaration.
			if (context === null || context.path !== definition.path
				|| !sourcePositionInRange(context.start.line, context.start.column, slot.scope)
				|| !blua32SlotLiveAtPc(slot.liveWordRanges, image.layout.functions[functionIndex].address, pc)) return NOT_IN_SCOPE;
			if (captured !== undefined) return readCapturedPath(captured, captured.registers[slot.registerIndex], parts);
			return guest.readStringPath(cpu.readFrameRegister(frameIndex, slot.registerIndex), parts, 1);
		}
		// An enclosing function's declaration in scope here belongs to this invocation:
		// read its capture or nothing, never an older recursive call's register.
		if (range === null) continue;
		const outer = symbols.metadata.lexicalDeclarations.findIndex(local => sourceRangesEqual(local.definition, definition));
		if (outer < 0) continue;
		const { scope, address } = symbols.metadata.lexicalDeclarations[outer];
		let inScope = false;
		for (let depth = 0; depth <= inlineSites.length && !inScope; depth += 1) {
			const context = depth === inlineSites.length ? range : inlineSites[depth].callRange;
			inScope = context.path === scope.path && sourcePositionInRange(context.start.line, context.start.column, scope);
		}
		if (!inScope) continue;
		if (address !== undefined) return guest.readStringPath(valueInteger(address), parts, 1);
		const upvalue = symbols.metadata.upvalueBindingsByFunction[functionIndex].indexOf(outer);
		if (upvalue < 0) return NOT_IN_SCOPE;
		if (captured !== undefined) return readCapturedPath(captured, captured.upvalues[upvalue], parts);
		return guest.readStringPath(cpu.readFrameUpvalue(frameIndex, upvalue), parts, 1);
	}
	return NOT_IN_SCOPE;
}
