# Shared runtime timeline

The host rewind timeline is the runtime transport, not a collection of
per-module playback buttons. Studio docks the same retained view above its
status bar when explicitly requested or required by an active history review.
An ordinary pause or available history does not reserve a row. Authoring/test
actions remain in the editor. Actor/ActionEffect program timelines are guest timelines,
not substitutes for the machine history.

In a live inspector this is navigation through recorded machine state, not a
claim that the game image is visible. Game View shows that image; Actor Lab
already pairs its inspection with a game preview. The optional Game panel pairs
any other editor with that same completed scanout. Source-only editors and chat
do not reserve space for the runtime transport.

**View: Show Runtime Timeline** reveals and focuses the controls for the
current physical inspection target. **Hide Runtime Timeline** removes an
explicitly requested row when no review or owned seek requires it. Hiding is
not Present, Resume Here or a cancellation of physical navigation. Review
decisions remain available while that operation is active. Returning to Present
removes an automatically revealed row; an explicitly requested row stays until
hidden. Switching concrete clients of the same transport, such as an Actor
outline and graph, does not replace or cancel the physical seek.

## Game panel and live behavior inspection

The workbench owns the right-hand Game panel and its resizable content inset.
Tabs, menus, status and the single runtime timeline remain full width. Physical
viewport dimensions and pointer coordinates do not change. The workbench
publishes content bounds through the editor group to its active pane; child
layouts and Find result details consume those bounds, not physical canvas width.
Painting consumes prepared layout. The panel does not open a second editor group,
execute the guest, capture an image or own a playback clock. Game View and Actor
Lab already display scanout, so the workbench suppresses the extra panel there
without discarding the user's layout choice. View / Toggle Game Panel is the
workbench action, not a permanent button in each module editor.

Game View, the Game panel and Actor Lab support explicit game input focus. Clicking the
scanout forwards physical keys, controller and pointer input to the game, with
a thin focus border instead of another toolbar button. Tab can enter the game
from its surrounding workbench controls; once focused, Tab, Escape and ordinary
function keys belong to the game. Click outside or Shift+F1 to return to Studio.
Game focus releases the source editor's automatic Workbench hold;
explicit pause and debugger stops remain intact. Viewport hiding, editor changes
and shutdown release this input lifetime, rather than keeping another capture
flag in each editor. The focus owns the existing frame rectangle, not a new
coordinate system or guest input ABI.

References examined before this input change:
[Godot embedded-process focus and focus-border ownership](https://github.com/godotengine/godot/blob/master/editor/run/embedded_process.cpp),
[VS Code embedded webview focus](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/webview/browser/webviewElement.ts),
[Unreal viewport input and Shift+F1 release](https://dev.epicgames.com/documentation/en-us/unreal-engine/playing-and-simulating-in-unreal-engine),
and [VS Code's semantic focus border](https://github.com/microsoft/vscode/blob/main/src/vs/platform/theme/common/colors/baseColors.ts).
The focus outline has its own central theme role, not a menu background color.

This follows the content-only right inset in
[VS Code EditorPart](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/browser/parts/editor/editorPart.ts)
and the separate display/execution ownership of
[Godot GameView](https://github.com/godotengine/godot/blob/4.4/editor/plugins/game_view_plugin.cpp).
The split uses the existing workbench sash and common aspect-correct game-frame
layout. Minimum sizes keep its sash from crushing either view. When the canvas
cannot accommodate both, the editor keeps the space; widening restores the
retained panel choice. It is session layout, not part of the authored cart or
guest save state. Behavior source editors keep Source, Live and More as primary
actions; secondary commands use their existing context-menu owner, following
[VS Code WorkbenchToolBar](https://github.com/microsoft/vscode/blob/main/src/vs/platform/actions/browser/toolbar.ts).

A live FSM, BT or ActionEffect inspector retains only selected table hash ids
and its resource domain. Each suspended update reacquires that instance through
the installed cartlib type index and selected hierarchy. Its retained property
document rereads mutable fields after execution/history invalidation, never on
stationary paint. Value presentation retains typed scalar inputs and the actual
visible stored-entry sequence, not borrowed tables or an assumption that equal
table ids imply equal contents. Unchanged values reuse their text and rows;
definition/topology changes update the same document. Callback correspondence
is keyed by the current address/bus and installed source metadata, not closure
allocation identity. Empty cartridge sockets remain unmapped. The property
widget receives changed documents without stealing focus, resetting selection
or scroll, or remeasuring unchanged text. No guest tables or closures survive in
the retained selection. Registered-definition/source inspection remains a
snapshot, not a pretend live instance.

Live FSM, BT and ActionEffect inspectors use the same changed-value decoration as
[Actor Details](studio_actor_tools.md#observed-value-changes): the observation
owner compares each displayed property with its preceding completed observation;
the renderer only draws its accent/stroke. Opening an instance establishes a
neutral baseline. Execution and completed frame navigation may mark changes;
paused paint, selection, scrolling and theme changes do not clear them. The next
completed unchanged observation clears the mark. Seeking does not publish an
intermediate comparison. Each inspector lifetime owns its baseline; choosing
another instance or reopening an inspector does not borrow the previous one's
values. Registered-definition snapshots and authored properties are unchanged.
This follows the value/model versus renderer split in
[VS Code's debug model](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/debug/common/debugModel.ts),
without adding another change detector, timer, polling loop or guest read path.

An instance missing from a completed historical inspection is temporarily
unavailable: the typed selection survives, but its borrowed values and changed-value
baseline do not. Returning to a retained frame reacquires the same instance without
reopening. Missing live membership and heap replacement retire the selection.
Live-branch admission checks membership even for hidden inspectors before discarded
identities can be reused; replay execution and seeking do not admit a live branch.
The inspector distinguishes historical absence from retirement rather
than silently selecting another actor. Closing or switching away disposes the
live session and restores the ordinary authoring pause hold. Transport commands
are available only within live inspection, and use existing finite frame
navigation and host rewind.

This follows the independent retained identity and observation availability in
[VS Code's debug expressions](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/debug/common/debugModel.ts).
Compiled-guest lifecycle checks cover pre-birth/retained-future navigation,
replay invalidation, hidden and observed absence at live admission, actual table-id
reuse on a new branch, live membership removal and heap replacement. These are
runtime-model checks, not visible timeline interaction evidence.

References: [Blender timeline controls](https://github.com/blender/blender/blob/main/scripts/startup/bl_ui/space_time.py),
[VS Code debug toolbar](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/debug/browser/debugToolBar.ts),
[VS Code tab strip](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/browser/parts/editor/multiEditorTabsControl.ts).
Timeline track/position colors belong to the central theme definition, following
the semantic component-color ownership in the
[VS Code color registry](https://github.com/microsoft/vscode/blob/main/src/vs/platform/theme/common/colors/baseColors.ts),
not a borrowed tab foreground that can equal the timeline background.

## Live FSM instance graph

Actor Lab's **Show Live FSM Graph** command opens the selected physical machine,
or the machine owning a selected state. It is a hierarchy of actual instances,
not the authored transition diagram. The existing Actor tree supplies class
membership, child order and activity. Green side stripes mark its stored active
path, including concurrent children and ancestor/owner admission; keyboard and
pointer selection have a separate border/background. Neither indicator proves
that a callback has completed or a future transition guard will pass.

The graph bookmark uses the existing typed Actor target path. After execution
or history restore, Actor Lab reacquires membership before copying scalar
identities, labels and activity. No table, closure or borrowed Actor node enters
the retained graph. Missing historical membership disables actions/activity but
keeps its typed bookmark and display geometry. Live-branch admission retires
unavailable bookmarks before identities can be reused; heap replacement retires
them outright. Hidden-pane branch reconciliation uses the suspended guest's
explicit history-resume boundary.

Geometry, edge routes, viewport, pan and zoom use the shared workbench graph
controls, including Ctrl-wheel anchored zoom and Shift-wheel horizontal pan.
Activity-only updates change booleans, not measurements or layout.
Topology/font changes relayout and rematch the selected node or relationship by
physical identity. Details and method/action commands resolve through the same
fresh Actor tree, without adding a second inspector or execution service. Back,
Follow and More are the primary actions; Details, graph opening and zoom remain
available through menus and the command palette. Follow reveals active endpoints
without changing inspection selection or zoom. The retained viewport survives
tree/graph switching; explicit new selection reveals its own target when follow
is off. See [Actor navigation](studio_actor_tools.md#debug-navigation).
The graph, title actions, sash and guest timeline slider
use an explicit command context without replacing their keyboard handlers.
Toolbar enablement and invocation both carry that context independently of
keyboard focus, as in the
[VS Code toolbar](https://github.com/microsoft/vscode/blob/main/src/vs/base/browser/ui/toolbar/toolbar.ts).
Clicking a runtime action does not first blur a field to manufacture the correct
target. Normal draft admission remains with the focused editor. The action
control publishes retained enablement; painting does not resolve commands again.
The existing game preview and the one machine-history transport remain beside
and below the graph.

Reference implementations separate runtime instance identities from source
graphs: [LimboAI's debugger](https://github.com/limbonaut/limboai/blob/master/editor/debugger/limbo_debugger_plugin.cpp)
and [retained runtime tree viewer](https://github.com/limbonaut/limboai/blob/master/editor/debugger/behavior_tree_view.cpp),
and [BehaviorTree.CPP's Groot2 publisher](https://github.com/BehaviorTree/BehaviorTree.CPP/blob/master/src/loggers/groot2_publisher.cpp).
Here, ordinary BT compilation lowers authored nodes into evaluator closures and
compiler-owned execution slots. The optional test compilation recorder records
lowering occurrences, not runtime status or proven authored-source provenance.
BT source-node highlights therefore need explicit compilation metadata; source
names, closures or slot indices are not a substitute. This slice does not change
BT compilation or claim that mapping exists.

## Representation and callers (before mirrored edits)

| Representation | TypeScript | C++ | Owner |
| --- | --- | --- | --- |
| Earliest/latest/position, CPU rate | integer-valued cycles, number | i64 | runtime history/scheduler |
| Playback state | status union | TimelineStatus enum | host execution/rewind |
| Action admission | bit mask | u32 bit mask | host menu or Studio commands |
| Recorded frame boundaries | InputJournal sequence/cycles | i64 sequence/cycles | runtime input journal |
| Finite forward replay | Step request + target video tick | Step request + i64 target video tick | HostRewind |
| Labels, rectangles, hit regions | retained submissions/rectangles | fixed arrays/submissions | passive timeline view |
| Glyph metrics | BFont reference | BitmapFont pointer | host font |
| Before recording resumes | optional (branched: boolean) => void | optional std::function<void(bool)> | RuntimeHistory, timeline observer |
| Before review ends | optional () => void | optional std::function<void()> | RuntimeHistory, bookmark observers |

Steady-state callers: TS/C++ HostOverlayMenu input/render; TS Studio chrome
update/input/render; TS/C++ HostRewind.service replay loop and frame-boundary
lookups. No guest values, machine save format or second playback clock are
introduced. Labels are remeasured only on text/font changes. Native stepping
must consume recorded video boundaries, not seconds or nominal frame time.

The recording-admission observer runs once in `resumeRecording`, reporting
whether this admission branches. The independent review-end observer runs before
both `resumeRecording` truncation and `stop` discarding a Replaying/Reviewing
timeline, not in instruction, render or input-sampling hot paths.
Production callers are `hosts/common/rewind.ts` and `hosts/libretro/rewind.cpp`'s
Resume service. Matching callers in TS/C++ frame-scheduler tests and the two
runtime-replay conformance runners exercise pressure, rejoin and takeover.
No save-state field or VM identity changes. Studio composition forwards review
end to `SuspendedGuestSession`; hidden domain views reconcile
their own bookmarks before discarded identities can be reused. Replay/seek
invalidations alone do not admit a branch. Listeners on retained program inputs
end at input disposal; branch admission does not scan the tab group.

## Boundaries

The timeline view consumes published cycles and admission state. It does not
import Runtime, HostRewind, host-menu composition or a frame loop. Studio retains
its existing focus, captured slider/action input and RuntimeFrameNavigation
completion/arbitration. A scrub retains one latest target, not a queue of pointer
samples. Leaving the inspection scope revokes its gesture and owned operation.

Native uses its existing gamepad/pointer owner. Play preserves recorded future;
resume-from-here is an explicit branch, and returning to the present is separate.
The paused/read-only views do not imply permission to execute. History remains
usable without Studio or a server. Hot Resume relocation is out of scope.
