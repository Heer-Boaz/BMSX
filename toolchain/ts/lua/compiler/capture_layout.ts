import type { LexicalDeclarationDebug } from './program';
import { LexicalDeclarationKind } from './declaration_kind';
import { LuaSourceCorrespondence } from '../semantic/source_correspondence';
import { sourceRangeKey } from '../semantic/source_range';
import type { SourceRange } from '../source_range';

export type LuaCaptureBaseline = {
	functionIds: readonly string[];
	functionDefinitions: ReadonlyArray<SourceRange | null>;
	lexicalDeclarations: readonly (Omit<LexicalDeclarationDebug, 'definition'> & { definition: SourceRange | null })[];
	upvalueBindingsByFunction: ReadonlyArray<ReadonlyArray<number>>;
};

/** Previous live cell slots, not a recipe for reading registers from old frames. */
export class LuaCaptureLayout {
	private readonly functions = new Map<string, readonly number[]>();
	private readonly functionIdsByDefinition = new Map<string, Map<string, string>>();
	private readonly definitions = new Map<number, SourceRange | undefined>();
	private readonly capturedLocals = new Map<string, Set<string>>();

	constructor(
		public readonly baseline: LuaCaptureBaseline,
		public readonly sources: LuaSourceCorrespondence,
	) {
		for (let index = 0; index < baseline.functionIds.length; index += 1) {
			const slots = baseline.upvalueBindingsByFunction[index];
			this.functions.set(baseline.functionIds[index], slots);
			for (const slot of slots) {
				if (this.definitions.has(slot)) continue;
				const local = baseline.lexicalDeclarations[slot];
				const range = local.definition === null ? undefined : local.kind === LexicalDeclarationKind.Receiver
					? sources.functionRange(local.definition) : sources.declaration(local.definition);
				this.definitions.set(slot, range);
				if (range === undefined) continue;
				let locals = this.capturedLocals.get(local.functionId);
				if (!locals) this.capturedLocals.set(local.functionId, locals = new Set());
				locals.add(sourceRangeKey(range));
			}
			const definition = baseline.functionDefinitions[index];
			if (definition !== null) {
				let functions = this.functionIdsByDefinition.get(definition.path);
				if (functions === undefined) {
					functions = new Map();
					this.functionIdsByDefinition.set(definition.path, functions);
				}
				functions.set(sourceRangeKey(definition), baseline.functionIds[index]);
			}
		}
	}

	public functionId(range: SourceRange): string | undefined {
		const previous = this.sources.previousFunctionRange(range);
		return previous === undefined ? undefined : this.functionIdsByDefinition.get(previous.path)?.get(sourceRangeKey(previous));
	}

	public hasFunction(id: string): boolean { return this.functions.has(id); }

	public slots(id: string): readonly number[] | undefined { return this.functions.get(id); }

	/** A removed reader can still have an open cell in this activation. */
	public capturesLocal(id: string, range: SourceRange): boolean {
		return this.capturedLocals.get(id)?.has(sourceRangeKey(range)) === true;
	}

	public definition(index: number): SourceRange {
		const definition = this.definitions.get(index);
		if (definition !== undefined) return definition;
		const local = this.baseline.lexicalDeclarations[index];
		if (local.definition === null) {
			throw new Error(`Hot resume cannot retain capture '${local.name}': its defining declaration was removed.`);
		}
		throw new Error(`Hot resume cannot map captured declaration '${local.name}' in '${local.functionId}'.`);
	}
}
