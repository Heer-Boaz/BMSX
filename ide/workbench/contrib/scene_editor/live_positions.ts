import { ValueTag } from '../../../../machine/ts/machine/cpu/value';
import { observedNil, observedNumber } from '../../../../toolchain/ts/firmware/observed_value';
import type { LuaTableConstructorExpression } from '../../../../toolchain/ts/lua/syntax/ast';
import { staticLuaTableFieldName } from '../../../../toolchain/ts/lua/syntax/table_fields';
import type { ResourceDomain } from '../../../common/resource';
import { readLuaSourceRange } from '../../../language/lua/source_edits';
import type { RuntimeInstalledSourceState } from '../../../runtime/sources';
import type { SuspendedGuestSession } from '../../../runtime/suspended_guest';
import { findRuntimeActor } from '../actor_lab/runtime';
import { SceneAuthoringContext } from './authoring_context';
import type { SceneLiveIdentity, SceneLiveService, SceneLiveSource } from './live';
import type { SceneSourceDocuments } from './source_documents';

/** One retained source occurrence and its last acknowledged local position.
 * This is correspondence, not another editable Scene or a runtime-to-source decoder. */
export class SceneLivePosition {
	public attached = true;
	public readonly fields: string;
	public readonly release: () => void;
	public constructor(public readonly member: SceneLiveIdentity, public readonly authoring: SceneAuthoringContext,
		public readonly parentHashId: number, disposed: (binding: SceneLivePosition) => void) {
		this.fields = this.memberFields()!;
		this.release = authoring.workingCopy.onWillDispose(() => { this.dispose(); disposed(this); });
	}
	/** A rename, reparent, definition/options change or member move ends this
	 * position-only link. Other Lua remains authored code, not live-patched state. */
	public memberFields(): string | undefined {
		const selection = this.authoring.selection;
		if (selection?.kind !== 'member' || selection.entry.kind !== 'object' || selection.index !== this.member.memberIndex - 1) return;
		const fields = (selection.entry.field.value as LuaTableConstructorExpression).fields;
		const locations = this.authoring.document!.analysis.chunk.locations, buffer = this.authoring.workingCopy.buffer;
		return fields.filter(field => staticLuaTableFieldName(field) !== 'position')
			.map(field => readLuaSourceRange(buffer, locations.range(field.span))).join('\n');
	}
	public dispose(): void {
		if (!this.attached) return;
		this.attached = false; this.release(); this.authoring.dispose();
	}
}

/** Bind a displayed actor to authored source. Editing the source never runs the cartridge. */
export class SceneLivePositions {
	private readonly bindings = new Set<SceneLivePosition>();
	public constructor(private readonly live: SceneLiveService, private readonly documents: SceneSourceDocuments,
		private readonly sources: RuntimeInstalledSourceState, private readonly guest: SuspendedGuestSession) {}
	public find(domain: ResourceDomain, actorHashId: number): SceneLivePosition | undefined {
		for (const binding of this.bindings) if (binding.attached && binding.member.generation === this.live.executionGeneration
			&& binding.member.domain === domain && binding.member.actorHashId === actorHashId) return binding;
	}
	public source(domain: ResourceDomain, actorHashId: number): SceneLiveSource | undefined {
		const binding = this.find(domain, actorHashId);
		if (binding === undefined) return this.live.source(domain, actorHashId, this.documents);
		const context = binding.authoring;
		context.refresh();
		if (context.subject === undefined || binding.memberFields() !== binding.fields || !this.live.isCurrent(binding.member)) return;
		return { member: binding.member, model: context.workingCopy, version: context.workingCopy.version,
			document: context.document!, scene: context.subject };
	}
	public bind(source: SceneLiveSource): SceneLivePosition | undefined {
		const retained = this.find(source.member.domain, source.member.actorHashId);
		if (retained !== undefined) return retained;
		if (source.model.version !== source.version || !this.live.isCurrent(source.member)) return;
		const context = new SceneAuthoringContext(source.model, this.documents,
			{ document: source.document, sourceVersion: source.version, scene: source.scene });
		const index = source.member.memberIndex - 1;
		context.select(source.document, source.version, { kind: 'member', scene: source.scene, entry: source.scene.objects[index], index });
		const local = context.selectedLocalTransform;
		const actor = findRuntimeActor(this.sources, this.guest, source.member.domain, source.member.actorHashId)!;
		if (local?.family !== '2d' || observedNumber(this.guest.readStringMember(actor, 'ox')) !== local.ox || observedNumber(this.guest.readStringMember(actor, 'oy')) !== local.oy) {
			context.dispose(); return;
		}
		const parent = this.guest.readStringMember(actor, 'parent');
		const binding = new SceneLivePosition(source.member, context, observedNil(parent) ? 0 : this.guest.identityScalar(parent, ValueTag.Table), binding => this.bindings.delete(binding));
		this.bindings.add(binding); return binding;
	}
	public clear(): void {
		for (const binding of this.bindings) binding.dispose();
		this.bindings.clear();
	}
}
