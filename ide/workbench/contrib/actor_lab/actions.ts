import { ValueTag } from '../../../../machine/ts/spec/blua32/value';
import { isNil } from '../../../../machine/ts/machine/cpu/values/value';
import { readActionEffectInstances } from '../behavior_lens/action_effect_runtime';
import type { ResourceDomain } from '../../../common/resource';
import { showEditorMessage } from '../../../common/feedback_state';
import type { InputFocusTarget } from '../../../input/focus';
import { readRuntimeLuaModuleCapture, readRuntimeLuaModuleExport } from '../../../runtime/lua_inspection';
import { prepareLuaArguments, prepareLuaLiteral } from '../../../runtime/lua_literal';
import type { SuspendedValueIdentity } from '../../../runtime/suspended_guest';
import type { EditorGroupView } from '../../services/editor/editor_group';
import type { QuickInputController } from '../../services/quick_input/controller';
import { TextQuickPickProvider } from '../../services/quick_input/text_provider';
import type { QuickPickItem } from '../../services/quick_input/provider';
import type { WorkbenchPropertyInspector } from '../../ui/property_inspector/control';
import { canOpenBehaviorInspectionSource } from '../behavior_lens/inspection_source';
import { actorDetailsPropertyMatchesSelection, captureActorDetailsSelection, type ActorDetailsProperty } from './details';
import { readActorMethods } from './methods';
import type { ActorLabInput } from './editor_input';
import { runtimeWorld, type ActorNode } from './runtime';
import { readActorChoices } from './projection';
import { actorActions } from './operations';
import { captureActorTarget } from './target';
import type { ActorExecutionOperation, ActorExecutionResult, ActorInvocation } from './execution';
import { createActorMemberChoices } from './member_choices';

/** Prompt chains and pending invocations belong to one actual editor pane's group. */
export class ActorLabEditorActions {
	public constructor(private readonly group: EditorGroupView, private readonly quickInput: QuickInputController,
		private readonly origin: InputFocusTarget) {}
	public testEffect(input: ActorLabInput, domain: ResourceDomain): void {
		const controller = input.controller;
		this.quickInput.pick('TEST GRANTED EFFECT', 'Trigger gates, payload, cooldown and activation use the real instance', (_origin, lifetime) => {
			lifetime.add({ dispose: controller.guest.onDidInvalidate(() => this.quickInput.hide()) });
			return new TextQuickPickProvider(readActionEffectInstances(controller.sources, controller.guest, domain).items);
		}, choice => {
			const actorHashId = controller.guest.identityScalar(controller.guest.readStringMember(choice.component, 'owner'), ValueTag.Table);
			const effectHashId = controller.guest.identityScalar(choice.effect, ValueTag.Table), componentHashId = controller.guest.identityScalar(choice.component, ValueTag.Table), key = controller.guest.identity(choice.key);
			input.domain = domain;
			input.follow.stop(); input.stateGraph = undefined; input.navigation = 'actor'; input.inspection = 'outline'; input.historical = false;
			input.actorHashId = actorHashId;
			input.selectionPath = undefined;
			input.interaction.running = false; input.dirty = true;
			controller.refresh(input);
			const effect = input.runtime.roots[0]?.children.find(node => node.hashId === componentHashId)?.children
				.find(node => node.hashId === effectHashId && node.keyIdentity.tag === key.tag && node.keyIdentity.scalar === key.scalar);
			if (effect === undefined) { showEditorMessage('Effect owner is not a mounted world actor.', 'info', 4); return; }
			controller.projection.reveal(effect);
			this.actions(input, effect);
		});
	}

	public selectActor(input: ActorLabInput, accepted?: () => void, domain = input.controller.cpu.activeExecutionDomain()): void {
		const controller = input.controller;
		this.quickInput.pick('RUNNING ACTORS', 'Choose the actual instance to experiment with',
			(_origin, lifetime) => {
				// Choices retain scalar identities, not guest handles. Acceptance
				// reacquires the actual actor; ordinary simulation need not stop.
				lifetime.add({ dispose: controller.guest.onDidInvalidate(reason => { if (reason !== 'execution') this.quickInput.hide(); }) });
				return new TextQuickPickProvider(readActorChoices(controller.sources, controller.guest, domain));
			}, choice => {
				controller.inspectActor(input, choice.domain, choice.hashId);
				accepted?.();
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
	private run(input: ActorLabInput, request: ActorInvocation, observer?: (result: ActorExecutionResult) => void, current: () => boolean = () => true): ActorExecutionOperation {
		const controller = input.controller;
		const domain = input.domain, actor = input.actorHashId;
		let attached = true;
		const isCurrent = () => attached
			&& input.domain === domain && input.actorHashId === actor && current();
		const operation = controller.execution.start(request, { isCurrent });
		const unbind = this.origin.scope.onDidRetireContext(() => { attached = false; });
		void operation.completion.then(result => {
			unbind();
			if (!isCurrent()) return;
			if (observer !== undefined) observer(result);
			else showEditorMessage(result.status === 'completed' ? result.values.length === 0 ? 'Actor call completed.'
				: `Result: ${result.values.join(', ')}` : result.reason!, 'info', 4);
		});
		return operation;
	}
	/** Start a discovered behavior on its real owner, then run the whole game. This
	 * is not timeline sampling: physics, controllers and other actors keep updating. */
	public play(input: ActorLabInput): void {
		const controller = input.controller, transport = controller.viewport.transport;
		const node = controller.selected(input)!, action = actorActions(node).find(action => action.playback)!;
		const target = captureActorTarget(input.domain, input.worldHashId!, input.runtime.roots, node);
		const presentation = input.presentation, path = input.selectionPath, graph = input.stateGraph, graphSelection = graph?.selectedTarget;
		const revision = transport.execution.revision, context = this.origin.scope.contextGeneration;
		let operation: ActorExecutionOperation | undefined;
		const current = () => this.origin.scope.contextGeneration === context && input.presentation === presentation && input.selectionPath === path
			&& input.stateGraph === graph && graph?.selectedTarget === graphSelection
			&& transport.execution.revision === (operation === undefined ? revision : operation.executionRevision);
		const follow = controller.activityScope(input)!;
		input.interaction.running = false;
		operation = this.run(input, { kind: 'action', target, method: action.method, args: [] }, result => {
			if (result.status !== 'completed') { showEditorMessage(result.reason!, 'info', 4); return; }
			// A pause, debugger intervention, changed selection or retired pane wins
			// over the earlier Play request. Never resume from a late completion.
			if (operation!.controlVersion !== 0 || !transport.playbackEnabled) return;
			input.follow.start(follow);
			input.interaction.running = true;
			// Publishing live-follow can itself retire this pane or request Pause.
			if (current()) transport.resumeHere();
		}, current);
	}
	public scrub(input: ActorLabInput, node: ActorNode, time: number, programHashId: number, current: () => boolean, finished: (completed: boolean) => void): void {
		const controller = input.controller;
		const target = captureActorTarget(input.domain, controller.guest.identityScalar(runtimeWorld(controller.sources, controller.guest, input.domain)!, ValueTag.Table), input.runtime.roots, node);
		this.run(input, { kind: 'scrub', target, time, programHashId }, result => finished(result.status === 'completed'), current);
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

	public actions(input: ActorLabInput, node: ActorNode): void {
		const controller = input.controller;
		input.interaction.running = false;
		const target = captureActorTarget(input.domain, controller.guest.identityScalar(runtimeWorld(controller.sources, controller.guest, input.domain)!, ValueTag.Table), input.runtime.roots, node);
		const items = actorActions(node).map(action => ({ ...action, detail: '' }));
		this.quickInput.pick(`ACTIONS / ${node.label}`, 'Changes the running instance, not its Lua source',
			(_origin, lifetime) => {
				lifetime.add({ dispose: controller.guest.onDidInvalidate(() => this.quickInput.hide()) });
				return new TextQuickPickProvider(items);
			}, operation => {
				if (operation.payload !== undefined) {
					this.quickInput.input(operation.label, 'Lua arguments', operation.payload,
						async text => prepareLuaArguments(text), args => this.run(input, { kind: 'action', target, method: operation.method, args }), lifetime => {
							lifetime.add({ dispose: controller.guest.onDidInvalidate(() => this.quickInput.hide()) });
						});
				} else this.run(input, { kind: 'action', target, method: operation.method, args: [] });
			});
	}

	public callMethod(input: ActorLabInput, node: ActorNode): void {
		const controller = input.controller;
		input.interaction.running = false;
		const target = captureActorTarget(input.domain, controller.guest.identityScalar(runtimeWorld(controller.sources, controller.guest, input.domain)!, ValueTag.Table), input.runtime.roots, node);
		this.quickInput.pick(`CALL / ${node.label}`, 'Stored Lua functions; selected instance is passed as self',
			(_origin, lifetime) => {
				lifetime.add({ dispose: controller.guest.onDidInvalidate(() => this.quickInput.hide()) });
				return new TextQuickPickProvider(readActorMethods(controller.sources, controller.guest, node.value!).map(method => ({
					label: method.name, description: '', detail: method.source === undefined ? '' : `${method.source.resource.path}:${method.source.range.start.line}`,
				})));
			}, method => {
				const identity = controller.guest.identity(controller.guest.readStringMember(node.value, method.label));
				this.quickInput.input(`${node.label}:${method.label}(...)`, 'Lua arguments, excluding self; empty means no arguments', '',
					async text => prepareLuaArguments(text), args => this.run(input, { kind: 'method', target, method: method.label, identity, args }), lifetime => {
						lifetime.add({ dispose: controller.guest.onDidInvalidate(() => this.quickInput.hide()) });
					});
			});
	}

	public emitEvent(input: ActorLabInput, eventName = ''): void {
		const controller = input.controller;
		input.interaction.running = false;
		const target = captureActorTarget(input.domain, controller.guest.identityScalar(runtimeWorld(controller.sources, controller.guest, input.domain)!, ValueTag.Table), input.runtime.roots, input.runtime.roots[0]);
		this.quickInput.input('EMIT FROM ACTOR', 'Event name', eventName, async text => text, name => {
			this.quickInput.input(`PAYLOAD / ${name}`, 'Lua literal', '{}', async text => prepareLuaLiteral(text), payload => {
				this.run(input, { kind: 'event', target, name, payload });
			}, lifetime => {
				lifetime.add({ dispose: controller.guest.onDidInvalidate(() => this.quickInput.hide()) });
			});
		}, lifetime => {
			lifetime.add({ dispose: controller.guest.onDidInvalidate(() => this.quickInput.hide()) });
		});
	}

	public spawn(input: ActorLabInput): void {
		const controller = input.controller;
		input.interaction.running = false;
		const world = readRuntimeLuaModuleExport(controller.sources, controller.guest, input.domain, 'cartlib/world/world');
		const choices: (QuickPickItem & { id: SuspendedValueIdentity; definition: SuspendedValueIdentity })[] = [];
		if (world.kind === 'value' && !isNil(world.value)) {
			const definitions = readRuntimeLuaModuleCapture(controller.sources, controller.guest, input.domain, 'cartlib/world/world',
				controller.guest.readStringMember(world.value, 'definition'), 'definitions');
			if (definitions.kind === 'value') controller.guest.visitTableEntries(definitions.value, (id, definition) => {
				choices.push({ label: controller.guest.formatValue(id), description: '', detail: '', id: controller.guest.identity(id), definition: controller.guest.identity(definition) });
			});
		}
		this.quickInput.pick('SPAWN REGISTERED PREFAB', `Current world / cart ${input.domain}`,
			(_origin, lifetime) => {
				lifetime.add({ dispose: controller.guest.onDidInvalidate(() => this.quickInput.hide()) });
				return new TextQuickPickProvider(choices);
			}, choice => {
				this.quickInput.input('SPAWN ARGUMENTS', 'World.spawn: object options and optional placement', '{}',
					async text => prepareLuaArguments(text), args => this.run(input, { kind: 'spawn', domain: input.domain,
						worldHashId: controller.guest.identityScalar(runtimeWorld(controller.sources, controller.guest, input.domain)!, ValueTag.Table),
						definitionId: choice.id, definition: choice.definition, args }, result => {
					if (result.status !== 'completed') return;
					input.stateGraph = undefined; input.navigation = 'actor'; input.inspection = 'outline'; input.follow.stop(); input.historical = false;
					input.actorHashId = result.spawnedActorHashId!;
					input.selectionPath = undefined;
					input.dirty = true;
					controller.refresh(input); controller.projection.reveal(input.runtime.roots[0]);
				}), lifetime => {
					lifetime.add({ dispose: controller.guest.onDidInvalidate(() => this.quickInput.hide()) });
				});
			});
	}
}
