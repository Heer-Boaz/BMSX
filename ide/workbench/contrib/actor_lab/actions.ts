import { showEditorMessage } from '../../../common/feedback_state';
import type { InputFocusTarget } from '../../../input/focus';
import type { EditorGroupView } from '../../services/editor/editor_group';
import type { QuickInputController } from '../../services/quick_input/controller';
import { TextQuickPickProvider } from '../../services/quick_input/text_provider';
import type { WorkbenchPropertyInspector } from '../../ui/property_inspector/control';
import { canOpenBehaviorInspectionSource } from '../behavior_lens/inspection_source';
import { actorDetailsPropertyMatchesSelection, captureActorDetailsSelection, type ActorDetailsProperty } from './details';
import type { ActorLabInput } from './editor_input';
import { readActorChoices } from './projection';
import { createActorMemberChoices } from './member_choices';

/** Selection and source navigation belong to the invoking editor group. */
export class ActorLabEditorActions {
	public constructor(private readonly group: EditorGroupView, private readonly quickInput: QuickInputController,
		private readonly origin: InputFocusTarget) {}
	public selectActor(input: ActorLabInput): void {
		const controller = input.controller, domain = controller.cpu.activeCartridgeSlot();
		this.quickInput.pick('RUNNING ACTORS', 'Choose the actual instance to inspect',
			(_origin, lifetime) => {
				// Choices retain scalar identities, not guest handles. Acceptance
				// reacquires the actual actor; ordinary simulation need not stop.
				lifetime.add({ dispose: controller.guest.onDidInvalidate(reason => { if (reason !== 'execution') this.quickInput.hide(); }) });
				return new TextQuickPickProvider(readActorChoices(controller.sources, controller.guest, domain));
			}, choice => {
				controller.inspectActor(input, choice.domain, choice.hashId);
			});
	}

	public editScene(input: ActorLabInput): void {
		const controller = input.controller, authoring = controller.sceneAuthoring!;
		const domain = input.domain, actor = input.actorHashId, context = this.origin.scope.contextGeneration;
		controller.viewport.transport.pause(); input.interaction.running = false;
		const source = authoring.positions.source(domain, actor);
		if (source === undefined) {
			showEditorMessage('No matching authored Scene member in the current source. Procedural actors remain runtime-only; run changed source before linking it.', 'info', 5); return;
		}
		const current = () => this.origin.scope.contextGeneration === context && input.domain === domain && input.actorHashId === actor
			&& !controller.rewind.active && authoring.live.isCurrent(source.member);
		authoring.positions.bind(source);
		authoring.editor.openMember(this.group, source.model,
			{ document: source.document, sourceVersion: source.version, scene: source.scene }, source.member.memberIndex - 1, current);
	}

	public findMember(input: ActorLabInput, accepted: () => void): void {
		const controller = input.controller;
		input.interaction.running = false;
		this.quickInput.pick('FIND IN ACTOR', 'Find a member by name, kind or owner path', (_origin, lifetime) => {
			lifetime.add({ dispose: controller.guest.onDidInvalidate(() => this.quickInput.hide()) });
			return createActorMemberChoices(input.runtime.roots, controller.selected(input));
		}, choice => {
			input.follow.stop();
			controller.projection.reveal(choice.node);
			accepted();
		});
	}
	public inspect(input: ActorLabInput, inspector: WorkbenchPropertyInspector<ActorDetailsProperty>, focus = true, focusReturn?: InputFocusTarget): void {
		const controller = input.controller;
		controller.refreshDetails(input);
		input.detailsWindow.open = true;
		const lifetime = inspector.show({ title: 'DETAILS', items: input.details!.items, focusReturn, dismissible: false,
			canOpenSource: item => !input.dirty && !controller.rewind.seeking
				&& (item.watch === undefined ? input.details!.available : item.watch.available && !item.watch.retired)
				&& canOpenBehaviorInspectionSource(controller.authoringSources.catalog, item),
			openSource: item => {
				const source = item.source!;
				controller.navigation.focusChunkSourceForContext(this.group, source.resource.contextId, source.resource.path, {
					row: source.range.start.line - 1, startColumn: source.range.start.column - 1, endColumn: source.range.start.column - 1,
				});
			},
			onDidClose: () => { input.detailsWindow.open = false; },
		}, focus);
		const selection = inspector.model.rows.findIndex(row => actorDetailsPropertyMatchesSelection(row.element, input.detailsSelection));
		if (selection >= 0) inspector.model.selectionIndex = selection;
		lifetime.add({ dispose: () => {
			const selected = inspector.model.rows[inspector.model.selectionIndex]?.element;
			input.detailsSelection = selected === undefined ? undefined : captureActorDetailsSelection(selected);
			input.detailsScroll = inspector.model.viewport.scrollTop;
		} });
	}
}
