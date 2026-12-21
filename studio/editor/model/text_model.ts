import { textLanguageConfiguration, type EditorDocumentMode, type TextLanguageConfiguration } from '../../language/configuration';
import * as constants from '../../common/constants';
import type { EditContext, Position } from '../../common/models';
import { clamp } from 'bmsx-common/clamp';
import type { ResourceIdentity, RuntimeResource } from '../../common/resource';
import { PieceTreeBuffer } from '../text/piece_tree_buffer';
import { getTextSnapshot } from '../text/source_text';
import type { TextBuffer } from '../text/text_buffer';
import { EditorUndoRecord, TextUndoOp } from '../text/undo';
import { mapTrackedTextRange, textChangesEndOffset, type EditorTextChange, type TrackedTextRange } from '../text/text_change';
import type { EditorEditSource, EditorEditState } from './edit_state';
import { EditorUndoRedoService, type EditorHistoryDirection } from './undo_redo_service';

export type { EditorDocumentMode } from '../../language/configuration';

export type EditorTextEdit = {
	offset: number;
	deleteLength: number;
	text: string;
};

export type EditorModelEdit = {
	readonly version: number;
	readonly edits: readonly EditorTextEdit[];
	readonly beforeEditState?: EditorEditState;
	readonly computeAfterEditState?: (changes: readonly EditorTextChange[]) => EditorEditState;
};

export type EditorTextModelChangeKind = 'edit' | 'undo' | 'redo' | 'revert';

/** Post-apply delta. Internal owners track/invalidate here; never query semantic projects or mutate models. */
export type EditorTextModelAppliedChanges = {
	readonly version: number;
	readonly startRow: number;
	readonly endRow: number;
	readonly lineCount: number;
	readonly changes: readonly EditorTextChange[];
};

export type EditorTextModelContentChangeEvent = {
	kind: EditorTextModelChangeKind;
	version: number;
	startRow: number;
	editContext: EditContext | null;
	readonly changes: readonly EditorTextChange[];
	/** Result state for this edit/Undo/Redo; interpreted only by its originating editor kind. */
	readonly editState: EditorEditState | null;
	/** Receiver for this edit or explicit history command; programmatic replay has none. */
	readonly editSource: EditorEditSource | undefined;
};

export type EditorTextModelSnapshot = {
	readonly source: string;
	readonly version: number;
	readonly stateId: number;
};

type AppliedChangesListener = (event: EditorTextModelAppliedChanges) => void;
type ContentChangeListener = (event: EditorTextModelContentChangeEvent) => void;
type WorkingCopyListener = () => void;

const editStartPosition = { row: 0, column: 0 };

/**
 * Resource-owned editable text and working-copy state. Editor inputs attach
 * their own cursor, selection, scroll and contribution state to this model.
 */
export class EditorTextModel {
	private readonly pieceTree: PieceTreeBuffer;
	private readonly appliedChangesListeners = new Set<AppliedChangesListener>();
	private readonly contentChangeListeners = new Set<ContentChangeListener>();
	private readonly beforeContentChangeListeners = new Set<WorkingCopyListener>();
	private readonly dirtyChangeListeners = new Set<WorkingCopyListener>();
	private readonly readOnlyChangeListeners = new Set<WorkingCopyListener>();
	private readonly saveListeners = new Set<WorkingCopyListener>();
	private readonly revertListeners = new Set<WorkingCopyListener>();
	private readonly disposeListeners = new Set<WorkingCopyListener>();
	private readonly trackedRangeSets = new Set<ReadonlyMap<unknown, TrackedTextRange>>();
	private versionValue = 1;
	private nextStateId = 1;
	private currentStateId = 0;
	private savedStateId = 0;
	private resourceValue: RuntimeResource;
	private lastSavedSourceValue: string;
	private persistedBaselineValue: string | null;
	private lastContentEditAtMsValue = -1;
	private lastHistoryKey: string | null = null;
	private lastHistoryTimestamp = 0;
	private pendingRecord: EditorUndoRecord | null = null;
	private pendingRecordIsNew = false;
	private pendingOpStart = 0;
	private pendingHistoryKey: string | null = null;
	private pendingHistoryTimestamp = 0;
	private pendingHistoryMerge = false;
	private pendingStartRow = 0;

	public readonly mode: EditorDocumentMode;
	public readonly language: TextLanguageConfiguration;
	/** Stable source identity for markers/history, without ROM asset metadata. */
	public readonly identity: ResourceIdentity;

	public constructor(resource: RuntimeResource, mode: EditorDocumentMode, source: string, public readonly history = new EditorUndoRedoService(),
		savedSource = source, persistedBaseline: string | null = savedSource, dirty = source !== savedSource) {
		this.history.register(this);
		this.resourceValue = resource;
		this.identity = { contextId: resource.contextId, path: resource.path };
		this.mode = mode;
		this.language = textLanguageConfiguration(mode, resource.path);
		this.pieceTree = new PieceTreeBuffer(source);
		this.lastSavedSourceValue = savedSource;
		this.persistedBaselineValue = persistedBaseline;
		if (dirty) {
			this.currentStateId = this.nextStateId;
			this.nextStateId += 1;
		}
	}

	public get resource(): RuntimeResource {
		return this.resourceValue;
	}

	public get buffer(): TextBuffer {
		return this.pieceTree;
	}

	public clampRow(row: number): number {
		return clamp(row, 0, this.pieceTree.getLineCount() - 1);
	}

	public clampColumn(row: number, column: number): number {
		const sourceRow = this.clampRow(row);
		return clamp(column, 0, this.pieceTree.getLineEndOffset(sourceRow) - this.pieceTree.getLineStartOffset(sourceRow));
	}

	/** Source positions survive edits independently of any control's font or wrapping. */
	public clampPosition(position: Position): Position {
		const row = this.clampRow(position.row);
		const column = this.clampColumn(row, position.column);
		return row === position.row && column === position.column ? position : { row, column };
	}

	public clampOffset(offset: number): number {
		return clamp(offset, 0, this.pieceTree.length);
	}

	public get version(): number {
		return this.versionValue;
	}

	public get dirty(): boolean {
		return this.currentStateId !== this.savedStateId;
	}

	public get readOnly(): boolean {
		return this.resourceValue.source.generated === true;
	}

	public get canUndo(): boolean {
		return this.history.canUndo(this);
	}

	public get canRedo(): boolean {
		return this.history.canRedo(this);
	}

	public get lastSavedSource(): string {
		return this.lastSavedSourceValue;
	}

	/** The acknowledged canonical file contents, or an absent file. Recovery preserves this independently of current disk bytes. */
	public get persistedBaseline(): string | null { return this.persistedBaselineValue; }

	public get lastContentEditAtMs(): number {
		return this.lastContentEditAtMsValue;
	}

	public refreshResource(resource: RuntimeResource): void {
		const readOnly = this.readOnly;
		this.resourceValue = resource;
		if (readOnly !== this.readOnly) for (const listener of this.readOnlyChangeListeners) listener();
	}

	public onDidChangeReadOnly(listener: WorkingCopyListener): () => void {
		this.readOnlyChangeListeners.add(listener);
		return () => this.readOnlyChangeListeners.delete(listener);
	}

	/** One pre-edit boundary for model observers that track positions in the old buffer. */
	public onWillChangeContent(listener: WorkingCopyListener): () => void {
		this.beforeContentChangeListeners.add(listener);
		return () => this.beforeContentChangeListeners.delete(listener);
	}

	private emitBeforeContentChange(): void {
		for (const listener of this.beforeContentChangeListeners) listener();
	}

	/** Runs during apply, before any public callback, also across compound workspace edits. */
	public onDidApplyChanges(listener: AppliedChangesListener): () => void {
		this.appliedChangesListeners.add(listener);
		return () => this.appliedChangesListeners.delete(listener);
	}

	public onDidChangeContent(listener: ContentChangeListener): () => void {
		this.contentChangeListeners.add(listener);
		return () => this.contentChangeListeners.delete(listener);
	}

	/** The collection owner releases tracking when its source generation is no longer used. */
	public trackRanges<Key>(ranges: ReadonlyMap<Key, TrackedTextRange>): () => void {
		this.trackedRangeSets.add(ranges);
		return () => this.trackedRangeSets.delete(ranges);
	}

	public onDidChangeDirty(listener: WorkingCopyListener): () => void {
		this.dirtyChangeListeners.add(listener);
		return () => this.dirtyChangeListeners.delete(listener);
	}

	public onDidSave(listener: WorkingCopyListener): () => void {
		this.saveListeners.add(listener);
		return () => this.saveListeners.delete(listener);
	}

	public onDidRevert(listener: WorkingCopyListener): () => void {
		this.revertListeners.add(listener);
		return () => this.revertListeners.delete(listener);
	}

	public prepareUndo(
		key: string,
		allowMerge: boolean,
		timestamp: number,
		beforeEditState: EditorEditState,
	): void {
		this.clearPreparedEdit();
		const lastRecord = this.history.lastRecord(this);
		const shouldMerge = allowMerge
			&& lastRecord !== undefined
			&& this.lastHistoryKey === key
			&& timestamp - this.lastHistoryTimestamp <= constants.UNDO_COALESCE_INTERVAL_MS
			&& lastRecord.afterEditState!.type === beforeEditState.type
			&& lastRecord.afterEditState!.source === beforeEditState.source;
		if (shouldMerge) {
			this.pendingRecord = lastRecord;
			this.pendingRecordIsNew = false;
		} else {
			const record = new EditorUndoRecord(this);
			record.beforeEditState = beforeEditState;
			record.afterEditState = beforeEditState;
			record.beforeStateId = this.currentStateId;
			this.pendingRecord = record;
			this.pendingRecordIsNew = true;
		}
		this.pendingOpStart = this.pendingRecord.ops.length;
		this.pendingHistoryKey = key;
		this.pendingHistoryTimestamp = timestamp;
		this.pendingHistoryMerge = allowMerge;
		this.pendingStartRow = this.pieceTree.getLineCount() - 1;
	}

	public applyUndoableReplace(offset: number, deleteLength: number, insertText: string): void {
		if (deleteLength === 0 && insertText.length === 0) {
			return;
		}
		const record = this.pendingRecord;
		if (record.ops.length === this.pendingOpStart) this.emitBeforeContentChange();
		const op = new TextUndoOp();
		this.pieceTree.positionAt(offset, editStartPosition);
		const startRow = editStartPosition.row;
		if (startRow < this.pendingStartRow) {
			this.pendingStartRow = startRow;
		}

		if (deleteLength === 0) {
			this.pieceTree.insert(offset, insertText);
			op.setInsert(offset, insertText.length);
		} else if (insertText.length === 0) {
			const deletedRoot = this.pieceTree.deleteToSubtree(offset, deleteLength);
			op.setDelete(offset, deleteLength, deletedRoot);
		} else {
			const deletedRoot = this.pieceTree.replaceToSubtree(offset, deleteLength, insertText);
			op.setReplace(offset, deleteLength, deletedRoot, insertText.length);
		}
		record.ops.push(op);
	}

	public commitEdit(afterEditState: EditorEditState, editContext: EditContext | null): boolean {
		const record = this.pendingRecord;
		if (record.ops.length === this.pendingOpStart) {
			this.clearPreparedEdit();
			return false;
		}
		const wasDirty = this.dirty;
		if (this.pendingRecordIsNew) {
			this.history.push(record);
			this.pendingRecordIsNew = false;
		}
		record.afterEditState = afterEditState;
		this.currentStateId = this.nextStateId;
		this.nextStateId += 1;
		record.afterStateId = this.currentStateId;
		const changes = record.getTextChanges(this.pendingOpStart);
		this.pendingOpStart = record.ops.length;
		this.lastHistoryTimestamp = this.pendingHistoryTimestamp;
		this.lastHistoryKey = this.pendingHistoryMerge ? this.pendingHistoryKey : null;
		this.versionValue += 1;
		const startRow = this.pendingStartRow;
		this.clearPreparedEdit();
		const applied = this.emitAppliedChanges(startRow, changes);
		this.emitContentChange('edit', applied, editContext, record.afterEditState, record.afterEditState.source);
		this.emitDirtyChange(wasDirty);
		return true;
	}

	/**
	 * Applies non-overlapping edits supplied in ascending offset order as one
	 * document undo element and one content-change event.
	 */
	public pushEditOperations(
		edits: readonly EditorTextEdit[],
		beforeEditState: EditorEditState | null = null,
		computeAfterEditState: ((changes: readonly EditorTextChange[]) => EditorEditState) | null = null,
	): void {
		if (edits.length === 0) return;
		const record = this.beginEditOperations(beforeEditState);
		const wasDirty = this.dirty;
		this.history.push(record);
		const applied = this.applyEditOperations(record, edits);
		this.endEditOperations(record, applied, wasDirty, computeAfterEditState);
	}

	/** History-owner phases also let a workspace edit publish only complete buffers. */
	public beginEditOperations(beforeEditState: EditorEditState | null = null): EditorUndoRecord {
		this.emitBeforeContentChange();
		this.breakUndoSequence();
		const record = new EditorUndoRecord(this);
		record.beforeEditState = beforeEditState;
		record.beforeStateId = this.currentStateId;
		return record;
	}

	public applyEditOperations(record: EditorUndoRecord, edits: readonly EditorTextEdit[]): EditorTextModelAppliedChanges {
		let startRow = this.pieceTree.getLineCount() - 1;
		for (let index = edits.length - 1; index >= 0; index -= 1) {
			const edit = edits[index];
			this.pieceTree.positionAt(edit.offset, editStartPosition);
			if (editStartPosition.row < startRow) startRow = editStartPosition.row;
			this.applyEditToRecord(record, edit.offset, edit.deleteLength, edit.text);
		}
		this.currentStateId = this.nextStateId++;
		record.afterStateId = this.currentStateId;
		this.versionValue += 1;
		return this.emitAppliedChanges(startRow, record.getTextChanges());
	}

	public endEditOperations(record: EditorUndoRecord, applied: EditorTextModelAppliedChanges, wasDirty: boolean,
		computeAfterEditState: ((changes: readonly EditorTextChange[]) => EditorEditState) | null = null): void {
		if (computeAfterEditState !== null) record.afterEditState = computeAfterEditState(applied.changes);
		this.emitContentChange('edit', applied, null, record.afterEditState, record.afterEditState?.source);
		this.emitDirtyChange(wasDirty);
	}

	public undo(source?: EditorEditSource): EditorUndoRecord | null { return this.history.undo(this, source); }
	public redo(source?: EditorEditSource): EditorUndoRecord | null { return this.history.redo(this, source); }

	public beginHistoryReplay(): void {
		this.breakUndoSequence();
		this.emitBeforeContentChange();
	}

	public applyHistoryRecord(record: EditorUndoRecord, direction: EditorHistoryDirection): EditorTextModelAppliedChanges {
		const ops = record.ops;
		if (direction === 'undo') {
			for (let index = ops.length - 1; index >= 0; index -= 1) {
				const op = ops[index];
				switch (op.kind) {
					case 'insert':
						op.insertedRoot = this.pieceTree.deleteToSubtree(op.offset, op.insertedLen);
						break;
					case 'delete':
						this.pieceTree.insertSubtree(op.offset, op.deletedRoot);
						op.deletedRoot = null;
						break;
					case 'replace':
						op.insertedRoot = this.pieceTree.deleteToSubtree(op.offset, op.insertedLen);
						this.pieceTree.insertSubtree(op.offset, op.deletedRoot);
						op.deletedRoot = null;
						break;
				}
			}
			this.currentStateId = record.beforeStateId;
		} else {
			for (const op of ops) {
				switch (op.kind) {
					case 'insert':
						this.pieceTree.insertSubtree(op.offset, op.insertedRoot);
						op.insertedRoot = null;
						break;
					case 'delete':
						op.deletedRoot = this.pieceTree.deleteToSubtree(op.offset, op.deletedLen);
						break;
					case 'replace':
						op.deletedRoot = this.pieceTree.deleteToSubtree(op.offset, op.deletedLen);
						this.pieceTree.insertSubtree(op.offset, op.insertedRoot);
						op.insertedRoot = null;
						break;
				}
			}
			this.currentStateId = record.afterStateId;
		}
		this.versionValue += 1;
		return this.emitAppliedChanges(0, record.getTextChanges(0, direction === 'undo'));
	}

	public endHistoryReplay(record: EditorUndoRecord, direction: EditorHistoryDirection, applied: EditorTextModelAppliedChanges, wasDirty: boolean, source: EditorEditSource | undefined): void {
		const undo = direction === 'undo';
		this.emitContentChange(direction, applied, null, undo ? record.beforeEditState : record.afterEditState, source);
		this.emitDirtyChange(wasDirty);
	}

	public breakUndoSequence(): void {
		this.clearPreparedEdit();
		this.lastHistoryKey = null;
		this.lastHistoryTimestamp = 0;
	}

	public createSnapshot(): EditorTextModelSnapshot {
		// Keep the state being written as an undo boundary. Edits made while the
		// asynchronous write is in flight must not coalesce across that state.
		this.breakUndoSequence();
		return {
			source: getTextSnapshot(this.pieceTree),
			version: this.versionValue,
			stateId: this.currentStateId,
		};
	}

	public completeSave(snapshot: EditorTextModelSnapshot): void {
		const wasDirty = this.dirty;
		this.savedStateId = snapshot.stateId;
		this.lastSavedSourceValue = snapshot.source;
		this.persistedBaselineValue = snapshot.source;
		this.emitDirtyChange(wasDirty);
		for (const listener of this.saveListeners) {
			listener();
		}
	}

	/** A change on disk is an undo boundary, not a local Save. */
	public reload(source: string): void {
		if (this.dirty || this.lastSavedSourceValue === source) return;
		const record = this.beginEditOperations();
		this.history.push(record);
		const applied = this.applyEditOperations(record, [{ offset: 0, deleteLength: this.pieceTree.length, text: source }]);
		this.savedStateId = this.currentStateId;
		this.lastSavedSourceValue = source;
		this.persistedBaselineValue = source;
		this.endEditOperations(record, applied, false);
	}

	public recordContentEdit(timestamp: number): void {
		this.lastContentEditAtMsValue = timestamp;
	}

	public revert(): void {
		this.emitBeforeContentChange();
		const wasDirty = this.dirty;
		const deletedLength = this.pieceTree.length;
		this.replaceContents(this.lastSavedSourceValue);
		this.currentStateId = this.savedStateId;
		const applied = this.emitAppliedChanges(0, [{ offset: 0, deletedLength, insertedLength: this.lastSavedSourceValue.length }]);
		this.emitContentChange('revert', applied, null);
		this.emitDirtyChange(wasDirty);
		for (const listener of this.revertListeners) {
			listener();
		}
	}

	public onWillDispose(listener: WorkingCopyListener): () => void {
		this.disposeListeners.add(listener);
		return () => this.disposeListeners.delete(listener);
	}

	public dispose(): void {
		for (const listener of this.disposeListeners) listener();
		this.disposeListeners.clear();
		this.history.remove(this);
		this.appliedChangesListeners.clear();
		this.contentChangeListeners.clear();
		this.beforeContentChangeListeners.clear();
		this.dirtyChangeListeners.clear();
		this.readOnlyChangeListeners.clear();
		this.saveListeners.clear();
		this.revertListeners.clear();
		this.trackedRangeSets.clear();
	}

	private applyEditToRecord(record: EditorUndoRecord, offset: number, deleteLength: number, text: string): void {
		const op = new TextUndoOp();
		if (deleteLength === 0) {
			this.pieceTree.insert(offset, text);
			op.setInsert(offset, text.length);
		} else if (text.length === 0) {
			const deletedRoot = this.pieceTree.deleteToSubtree(offset, deleteLength);
			op.setDelete(offset, deleteLength, deletedRoot);
		} else {
			const deletedRoot = this.pieceTree.replaceToSubtree(offset, deleteLength, text);
			op.setReplace(offset, deleteLength, deletedRoot, text.length);
		}
		record.ops.push(op);
	}

	private replaceContents(source: string): void {
		this.history.clear(this);
		this.pieceTree.replace(0, this.pieceTree.length, source);
		this.versionValue += 1;
		this.breakUndoSequence();
	}

	public releaseUndoRecord(record: EditorUndoRecord): void {
		const ops = record.ops;
		for (let index = 0; index < ops.length; index += 1) {
			const op = ops[index];
			if (op.deletedRoot) {
				this.pieceTree.releaseDetachedSubtree(op.deletedRoot);
				op.deletedRoot = null;
			}
			if (op.insertedRoot) {
				this.pieceTree.releaseDetachedSubtree(op.insertedRoot);
				op.insertedRoot = null;
			}
		}
	}

	private clearPreparedEdit(): void {
		this.pendingRecord = null;
		this.pendingRecordIsNew = false;
		this.pendingOpStart = 0;
		this.pendingHistoryKey = null;
		this.pendingHistoryTimestamp = 0;
		this.pendingHistoryMerge = false;
	}

	private emitAppliedChanges(startRow: number, changes: readonly EditorTextChange[]): EditorTextModelAppliedChanges {
		for (const ranges of this.trackedRangeSets) {
			for (const range of ranges.values()) mapTrackedTextRange(range, changes);
		}
		this.pieceTree.positionAt(textChangesEndOffset(changes), editStartPosition);
		const applied = { version: this.versionValue, startRow, endRow: editStartPosition.row,
			lineCount: this.pieceTree.getLineCount(), changes };
		for (const listener of this.appliedChangesListeners) listener(applied);
		return applied;
	}

	private emitContentChange(kind: EditorTextModelChangeKind, applied: EditorTextModelAppliedChanges, editContext: EditContext | null, editState: EditorEditState | null = null, editSource?: EditorEditSource): void {
		const event: EditorTextModelContentChangeEvent = {
			kind,
			version: applied.version,
			startRow: applied.startRow,
			editContext,
			changes: applied.changes,
			editState,
			editSource,
		};
		for (const listener of this.contentChangeListeners) {
			listener(event);
		}
	}

	private emitDirtyChange(wasDirty: boolean): void {
		if (wasDirty === this.dirty) {
			return;
		}
		for (const listener of this.dirtyChangeListeners) {
			listener();
		}
	}
}
