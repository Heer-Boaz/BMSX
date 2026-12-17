import { EMPTY_DIAGNOSTICS_BY_ROW, type EditorDiagnosticsByRow } from '../../../editor/contrib/diagnostics/model';
import type { HostClock, TimerHandle } from '../../../../hosts/common/clock';
import type { EditorDiagnostic } from '../../../common/models';
import type { EditorTextModelService } from '../../../editor/model/model_service';
import type { EditorTextModel } from '../../../editor/model/text_model';
import { getTextSnapshot } from '../../../editor/text/source_text';
import type { LuaDiagnostic } from '../../../../toolchain/ts/lua/errors';
import type { RuntimeSourceState } from '../../../runtime/sources';
import type { LuaSourceRecord } from '../../../runtime/source_registry';
import { describeProgramCheck } from '../../../runtime/lua_pipeline';
import { readWorkspaceLuaSourceText } from '../../../workspace/files';
import type { IDisposable } from '../../../common/lifecycle';
import type { ProgramCheckEngine, ProgramCheckEngineFactory } from './program_check_engine';

export type ResourceDiagnostics = { readonly model: EditorTextModel; readonly version: number } & (
	| { readonly status: 'pending' | 'unsupported' }
	| { readonly status: 'ready'; readonly diagnostics: readonly EditorDiagnostic[]; readonly byRow: EditorDiagnosticsByRow }
	| { readonly status: 'failed'; readonly error: unknown }
);

export type DiagnosticsCoverage = {
	readonly ready: number;
	readonly pending: number;
	readonly unsupported: number;
	readonly failed: number;
};

const EMPTY_DIAGNOSTICS: readonly EditorDiagnostic[] = [];
const DEBOUNCE_MS = 200;
const MIN_INTERVAL_MS = 600;

/**
 * Session-owned resource results. A missing entry means unrequested coverage, never a clean file.
 * A document's problems are what the compiler refuses in its context's program, compiled off the
 * UI thread; a document outside the program has its syntax checked.
 */
export class ResourceDiagnosticsService {
	private readonly entries = new Map<EditorTextModel, ResourceDiagnostics>();
	private readonly dirty = new Set<EditorTextModel>();
	private readonly listeners = new Set<() => void>();
	private readonly subscriptions: (() => void)[];
	/** Started at the first check. */
	private engine: (ProgramCheckEngine & IDisposable) | undefined;
	private timer: TimerHandle | null = null;
	private running: Promise<void> | null = null;
	private enabled = false;
	private disposed = false;
	private lastRun = -MIN_INTERVAL_MS;
	private diagnosticsValue: readonly EditorDiagnostic[] = EMPTY_DIAGNOSTICS;
	private coverageValue: DiagnosticsCoverage = { ready: 0, pending: 0, unsupported: 0, failed: 0 };

	public constructor(
		private readonly models: EditorTextModelService,
		private readonly sources: RuntimeSourceState,
		private readonly clock: HostClock,
		private readonly ramByteCount: number,
		private readonly createEngine: ProgramCheckEngineFactory,
	) {
		const catalog = sources.catalog;
		this.subscriptions = [
			models.onDidAddModel(model => { this.add(model); this.publish(); this.schedule(); }),
			models.onDidApplyChanges(model => {
				if (model.mode === 'lua') this.invalidateContext(model.identity.contextId);
				else this.entries.set(model, { model, version: model.version, status: 'unsupported' });
			}),
			models.onDidChangeContent(() => { this.publish(); this.schedule(); }),
			models.onDidRemoveModel(model => {
				this.entries.delete(model); this.dirty.delete(model);
				if (model.mode === 'lua') this.invalidateContext(model.identity.contextId);
				this.publish(); this.schedule();
			}),
		];
		this.subscriptions.push(catalog.onDidChange((contextId, path) => {
			if (path !== undefined && models.get({ contextId, path }) !== undefined) return;
			this.invalidateContext(contextId);
			this.publish(); this.schedule();
		}));
		for (const model of models.models) {
			this.entries.set(model, { model, version: model.version, status: model.mode === 'lua' ? 'pending' : 'unsupported' });
			if (model.mode === 'lua') this.dirty.add(model);
		}
		this.publish();
	}

	public get diagnostics(): readonly EditorDiagnostic[] { return this.diagnosticsValue; }
	public get coverage(): DiagnosticsCoverage { return this.coverageValue; }

	public get(model: EditorTextModel): ResourceDiagnostics | undefined { return this.entries.get(model); }

	public onDidChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private add(model: EditorTextModel): void {
		this.entries.set(model, { model, version: model.version, status: model.mode === 'lua' ? 'pending' : 'unsupported' });
		if (model.mode === 'lua') this.invalidateContext(model.identity.contextId);
	}

	private invalidateContext(contextId: string): void {
		// Lua files may publish globals, not just imports. Revalidate retained
		// consumers in the affected project; the semantic owner reuses syntax.
		for (const [model, entry] of this.entries) {
			if (model.mode !== 'lua' || !this.sources.catalog.getSourceContexts(model.identity.contextId).some(context => context.id === contextId)) continue;
			if (entry.status !== 'pending' || entry.version !== model.version) {
				this.entries.set(model, { model, version: model.version, status: 'pending' });
			}
			this.dirty.add(model);
		}
	}

	/** Workbench visibility controls automatic background work, not result lifetime. */
	public setEnabled(enabled: boolean): void {
		this.enabled = enabled;
		this.timer?.cancel(); this.timer = null;
		if (enabled) this.schedule();
	}

	private schedule(): void {
		if (!this.enabled || this.disposed || this.dirty.size === 0 || this.running !== null) return;
		this.timer?.cancel();
		const delay = Math.max(DEBOUNCE_MS, this.lastRun + MIN_INTERVAL_MS - this.clock.now());
		this.timer = this.clock.scheduleOnce(delay, () => {
			this.timer = null;
			void this.computePending();
		});
	}

	/** Explicit context/diagnostic requests use the same retained resource results, without a code tab. */
	public async computePending(): Promise<void> {
		if (this.disposed) throw new Error('Cannot compute diagnostics after workbench disposal.');
		this.timer?.cancel(); this.timer = null;
		// Edits made during a check make their documents dirty again: they are checked next.
		while (this.running !== null || this.dirty.size > 0) {
			this.running ??= this.run().finally(() => { this.running = null; });
			await this.running;
		}
	}

	private async run(): Promise<void> {
		const batch = [...this.dirty];
		this.dirty.clear();
		const versions = new Map(batch.map(model => [model, model.version]));
		const results = new Map<EditorTextModel, ResourceDiagnostics>();
		const contexts = new Map<string, EditorTextModel[]>();
		for (const model of batch) {
			let context = contexts.get(model.identity.contextId);
			if (context === undefined) contexts.set(model.identity.contextId, context = []);
			context.push(model);
		}
		for (const [contextId, models] of contexts) {
			const byModule = new Map<string, EditorTextModel>();
			const records: LuaSourceRecord[] = [];
			for (const model of models) {
				const record = this.sources.catalog.resolveLuaSource(model.identity)?.record;
				if (record === undefined) results.set(model, { model, version: model.version, status: 'unsupported' });
				else { records.push(record); byModule.set(record.module_path, model); }
			}
			const registry = this.sources.catalog.getContext(contextId).luaSources;
			const text = (record: LuaSourceRecord): string => {
				const open = this.models.get({ contextId, path: record.source_path });
				return open === undefined ? readWorkspaceLuaSourceText(registry, record) : getTextSnapshot(open.buffer);
			};
			const check = describeProgramCheck(this.sources, contextId, this.ramByteCount, records, text);
			if (check === null) {
				for (const model of byModule.values()) results.set(model, { model, version: model.version, status: 'unsupported' });
				continue;
			}
			// disable-next-line silent_catch_fallback_pattern -- a failed check is reported as the documents' status.
			try {
				const diagnostics = await (this.engine ??= this.createEngine()).check(check, check.domain === 'cart' ? this.sources.systemRom.bytes : null);
				const byModel = new Map<EditorTextModel, EditorDiagnostic[]>();
				for (const diagnostic of diagnostics) {
					const model = byModule.get(diagnostic.range.path);
					if (model === undefined) continue;
					let list = byModel.get(model);
					if (list === undefined) byModel.set(model, list = []);
					list.push(toEditorDiagnostic(diagnostic, model));
				}
				for (const model of byModule.values()) {
					const list = byModel.get(model);
					results.set(model, list === undefined
						? { model, version: model.version, status: 'ready', diagnostics: EMPTY_DIAGNOSTICS, byRow: EMPTY_DIAGNOSTICS_BY_ROW }
						: { model, version: model.version, status: 'ready', diagnostics: list, byRow: diagnosticsByRow(list) });
				}
			} catch (error) {
				for (const model of byModule.values()) results.set(model, { model, version: model.version, status: 'failed', error });
			}
		}
		if (this.disposed) return;
		// A document edited during the check is pending again; its result is not published.
		for (const [model, result] of results) if (model.version === versions.get(model) && !this.dirty.has(model)) this.entries.set(model, result);
		this.lastRun = this.clock.now();
		this.publish();
	}

	private publish(): void {
		const diagnostics: EditorDiagnostic[] = [];
		let ready = 0, pending = 0, unsupported = 0, failed = 0;
		for (const entry of this.entries.values()) {
			switch (entry.status) {
				case 'ready': ready++; for (const diagnostic of entry.diagnostics) diagnostics.push(diagnostic); break;
				case 'pending': pending++; break;
				case 'unsupported': unsupported++; break;
				case 'failed': failed++; break;
			}
		}
		this.diagnosticsValue = diagnostics;
		this.coverageValue = { ready, pending, unsupported, failed };
		for (const listener of this.listeners) listener();
	}

	public dispose(): void {
		this.disposed = true;
		this.setEnabled(false);
		this.engine?.dispose();
		for (const unsubscribe of this.subscriptions) unsubscribe();
		this.dirty.clear(); this.entries.clear();
		this.publish();
		this.listeners.clear();
	}
}

function diagnosticsByRow(diagnostics: readonly EditorDiagnostic[]): Map<number, EditorDiagnostic[]> {
	const byRow = new Map<number, EditorDiagnostic[]>();
	for (const diagnostic of diagnostics) {
		let row = byRow.get(diagnostic.row);
		if (row === undefined) byRow.set(diagnostic.row, row = []);
		row.push(diagnostic);
	}
	return byRow;
}

/** The editor underlines one row: a range that crosses rows marks its first column. */
function toEditorDiagnostic(diagnostic: LuaDiagnostic, model: EditorTextModel): EditorDiagnostic {
	const { start, end } = diagnostic.range;
	const startColumn = start.column - 1;
	return { model, version: model.version, row: start.line - 1, startColumn,
		endColumn: end.line === start.line && end.column > startColumn ? end.column : startColumn + 1,
		message: diagnostic.message, severity: 'error' };
}
