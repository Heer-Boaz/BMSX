# Studio test selection for contracts 12 to 16

Status: proposal, 2026-12-10. Nothing has been removed or rewritten.

This is step 2 of the test clean-up: which Studio tests stay, which merge and
which disappear under [tests/CONTRACTS.md](../tests/CONTRACTS.md).

## Status 2026-12-11: Studio swap done on the branch

Uncommitted on `feature/studio-test-rebuild-20261210`.

- New, 13 files in `tests/studio/`: `lost_work`, `edit_build_restart`,
  `debugger`, `commands_navigation`, `visual_editor_scene`,
  `visual_editor_behavior`, `visual_editor_data` and six `assistant_tools_*`.
  They call all 72 tools the Studio itself serves.
- Removed, 540 old files: everything except the two buckets that wait for
  their own area, language help (62 files, contract 9) and machine and host
  behaviour (30 files, contracts 1 to 7 and 17).
- `npm test -- studio`: 105 files, 1,217 tests, 11.8 s wall including the
  build; 44.7 s summed over the eight shards. The 13 flow files take about
  21 s of that when run one at a time; the split inside the shards is not
  measured.
- 22 files in `tests/helpers/` have no user left. They stay until decided.
- Not covered by a flow: state machine retarget and behaviour tree reparent
  by dragging, the cart map editor, an Audio Event Map event (the test cart
  has no audio asset), the 16 tools the Node host serves (hosts area).

## Method and limits

- Input: the bundled `studio` area run of 2026-12-10: 637 files, 8,080 tests,
  295.2 s summed over 8 shards.
- Every file is placed in one bucket by its name and a sample of its test
  titles. The tests that stay are named by exact title. I did not read the
  body of every test. Before a file is removed it is read, and a test that
  states a contract case moves to "stays".
- Times are summed test time from that run. Flow times marked "alone" were
  measured one file at a time, bundled, with no other load.
- "Merge N → M" means: N existing tests cover the same case in variants; M
  tests remain.

## Result

| Bucket | Files | Tests | Time |
| --- | ---: | ---: | ---: |
| Sources for contracts 12 to 16 | 105 | 1,134 | 85.7 s |
| Assistant conversations and account | 4 | 4 | 12.5 s |
| Language help, decided with contract 9 | 62 | 873 | 3.9 s |
| Visual editors reading source, no contract yet | 33 | 490 | 18.3 s |
| Machine and host behaviour, decided with contracts 1 to 7 and 17 | 30 | 268 | 8.8 s |
| Hot Resume files, see below | 4 | 31 | 24.1 s |
| Not protected | 399 | 5,280 | 142.0 s |
| Total | 637 | 8,080 | 295.2 s |

Selection inside the 105 contract files:

| Contract | Now | Stay | Merge | Disappear | Remaining | Expected time |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 12 No lost work | 585 tests, 12.3 s | 20 | 323 → 23 | 242 | 43 | 1.5 s |
| 13 Edit, build, restart | 9 tests, 14.6 s | 0 | 3 → 1 | 6 | 1 | 2 s |
| 14 Debugger | 85 tests, 6.5 s | 7 | 12 → 4 | 66 | 11 | 1.6 s |
| 15 Commands and navigation | 299 tests, 11.7 s | 11 | 85 → 8 | 203 | 19 | 0.7 s |
| 16 Assistant tools | 156 tests, 40.6 s | about 20 | about 50 → 10 | about 85 | about 30 | 6 to 8 s |
| Total | 1,134 tests, 85.7 s | about 58 | about 473 → 46 | about 602 | about 104 | 12 to 14 s |

Expected Studio test time with today's fixtures: 12 to 14 s summed, about
104 tests, plus Hot Resume (under 0.5 s) and the selection still to be made
for the 33 "reading source" files. The next section shows why that is far
more than these tests need.

### Where the time goes

Measured one file at a time, bundled, with no other load. The test fixture
runs on a virtual clock and never waits for real time; every figure is host
work. An earlier note in this file gave 20 ms per Studio frame. That was the
average of the first 20 frames after opening a source file, which include a
one-off analysis of that file.

| Cost | Measured | Cause |
| --- | ---: | --- |
| Frame with the Studio closed | 0.6 ms | |
| Frame with a source pane open | 6.2 ms | 4.5 ms draws the Studio picture at 768x576: text glyphs 3.3 ms, game blit 0.8 ms |
| Opening a source file | 0.34 s once | analysis of that file |
| Starting the Studio fixture | 0.31 s | 0.2 s copies 696 source entries to a temp directory |
| First cart frame after the start | 0.05 s | |
| `fsm_hot_resume` | 10.0 s | 80% builds a whole cartlib cart from source: 15 builds in 13 tests; no Hot Resume in it |
| `hot_resume_ram` | 1.9 s | 73% compiles Lua from source in each test |
| `progression_runtime_projection` | 1.8 s | 72% compiles the cartlib from source |
| Save and install scenario | 1.6 s | not yet profiled |
| Build, install, run and retest scenario | 8.0 s | not yet profiled |
| Discover, run, rerun and cancel test runs | 6.1 s | not yet profiled |

Three causes carry almost all of the remaining time, and none of them is the
behaviour under test:

1. Compiling Lua from source inside a test. One compile of the cartlib
   closure for FSM and behaviour trees at O3 costs about 0.5 s. A Hot Resume
   itself takes milliseconds.
2. Drawing the Studio picture on every frame, in tests that never read it.
   14 of the Studio test files read a picture.
3. Copying the source workspace for every started Studio.

With those three removed, the selection for contracts 12 to 16 should cost a
few seconds instead of 12 to 14 s. The build and test-run scenarios must be
profiled before that figure is firm.

### Hot Resume

Decided later on 2026-12-10: Hot Resume is removed from the product (plan in
`plans/remove-hot-resume-20261210.md` on branch `feature/remove-hot-resume-20261210`).
Contract 13 is edit, build, restart only, and no Hot Resume test is written. The
measurements below are kept as the record of what was found.

`fsm_hot_resume` performs no Hot Resume. No test in it replaces a running
program. Each test builds a complete cart from source at O3 (world, FSM,
behaviour tree and timeline parts of the cartlib) and runs it once; the
"rebind" in its titles is the cartlib registering a definition a second time
inside that one program. Its 10.0 s is 15 such builds at about 0.5 s each
(0.42 s compile, 0.09 s link and symbols) plus garbage collection. Its tests
belong to contract 12 (a visual editor's edit compiles and runs as intended)
and to the cartlib contract (a re-registered definition keeps live state).

`progression_runtime_projection` is a panel test file with one rebind test.

The tests that do replace a running program:

| File | Tests | Time alone | Note |
| --- | ---: | ---: | --- |
| capture_retention | 25 | 0.4 s | was filed under "not protected" by its name; it belongs here |
| hot_resume_live_link | 2 | 0.03 s | |
| hot_resume_ram | 6 | 1.9 s | 1.5 s is compiling a system program again in each test |
| cpu_interrupt_state, rom_directory_reload | a few each | ms | |

A Hot Resume in these tests takes milliseconds. Selection: both tests of
`hot_resume_live_link`; from `hot_resume_ram` the three return-word variants
as one test, plus the coroutine, `xpcall` and record-count tests; a few
representative cases from `capture_retention`. Expected time: under 0.5 s
once `hot_resume_ram` compiles its system program once.

## Contract 12: no lost work

Sources: 41 files, 585 tests, 12.3 s.

Stays, by exact title:

| File | Test |
| --- | --- |
| text_file_save | a failed write keeps source dirty and cannot be replayed by reading; only a new Save commits it |
| text_file_save | Save captures and coalesces one revision, while newer edits remain dirty |
| text_file_save | shutdown joins every accepted source save before its callers may tear down the workspace |
| text_file_save | read-only resources are rejected at save admission, before writes or snapshot completion |
| workspace_save_all | Save All persists canonical Main, floating, composite and unpresented models once without changing the running workspace |
| workspace_save_all | a failed Save All member retains its own dirty source without rolling back a saved sibling |
| workspace_text_history | workspace edit, Undo and Redo publish complete buffers and one shared element from either source |
| workspace_text_history | intervening edits block the whole operation without changing history, versions or source notifications |
| workspace_text_history | branching discards dependent redo tails but preserves earlier redo and unrelated source history |
| editor_close_admission | Save on the last dirty view persists through the actual Save service before retiring its input |
| editor_close_admission | failed Save leaves the dirty view open and an ordinary later close can save it |
| editor_close_admission | Discard on the last dirty view reverts the canonical model without writing a file |
| editor_close_admission | Cancel on the last dirty Source view retains its source, history and invoking focus |
| editor_close_admission | an edit while Save is pending requires another dirty decision instead of retiring newer source |
| editor_close_admission | closing one shared dirty Source view preserves the surviving model, focus and Undo history |
| editor_close_admission | an invalid draft in the closing Source control vetoes close without losing the draft or focus |
| workbench_session | group round-trip restores ordered clean/dirty views, preview and distinct definitions sharing one hydrated model |
| workspace_storage | workspace restore preserves explicit tab order and an active dirty system view |
| workspace_storage | browser workspace restores its local editor recovery without a server |
| primary_workspace_session | final shutdown persists primary state and its canonical dirty source before controls are retired |

Merge:

| Case | Existing tests | Result |
| --- | --- | ---: |
| A failed write stays dirty | 4 more variants in text_file_save | into the kept test |
| Save writes each document type to its own file | Lua, YAML and AEM address and malformed-text tests, 5 | 1 |
| Typing during a save | 2 in text_file_save and workspace_save_all | into the kept test |
| Undo conflict across files | 2 in workspace_text_history | into the kept test |
| A recovered draft after a restart | source_recovery 2, working_copy_recovery_admission 4 | 2 |
| Shutdown keeps unsaved source | workbench_shutdown_admission 2 | 1 |
| Scene editor writes source: add, move or reparent, position, option | 147 in 8 files | 4 |
| State machine editor: initial state, retarget, transition | 25 in 3 files | 3 |
| Behaviour tree editor: move, remove, duplicate, reparent | 40 in 5 files | 4 |
| Lua table edits under all editors: insert, move, remove, value | 52 in 6 files | 4 |
| YAML and AEM property edits | 27 in 3 files | 3 |
| Animation key edit | 11 in 2 files | 1 |

Each remaining editor test checks the written source text, including that
comments and unrelated text survive. An editor that drops a comment loses
work.

Disappears, 242 tests: the rest of the same files. Examples: Save All through
the menu, the palette and two key chords (4 tests of one command);
`workspace_storage` legacy migration and storage ordering (90);
`main_save_command_admission` (17); `workspace_restore_admission` (16);
`primary_workspace_session` races between a restore and a newer opening (21).

Missing: no existing test opens a document, saves it unchanged, opens it
again and compares the meaning, per document type. That needs one new test.
A new test file needs no separate permission (user, 2026-12-10).

## Contract 13: edit, build, restart

Sources: 6 files, 9 tests, 14.6 s.

Merge into one flow, driven as a user and without a conversation: edit the
source, save, reboot, and see the new code run.

- `studio_assistant_source_save` (1.6 s alone)
- `studio_assistant_program` (8.0 s alone): only its edit, save and install
  part. Its retest part is a test-run tool and belongs to contract 16.
- `runtime_source_status`: "actual installed Lua/YAML/AEM input remains
  independent of edit, source Save and Undo"

Disappears: `aem_source_commands`, `lua_program_source_commands`,
`workspace_run_command_invocation` (three tests with 43 to 68 checks each,
mostly command capture and lifetime), and 3 tests of `runtime_source_status`.

## Contract 14: debugger

Sources: 10 files, 85 tests, 6.5 s.

Stays:

| File | Test |
| --- | --- |
| debugger_execution | O3: shared source operations await actual into/out/over stops and expire borrows |
| debugger_execution | breakpoints have real bindings, deterministic persistence and shared change events, never a nearest-line fallback |
| runtime_stack_inspection | O3: scopes distinguish recursive frames, live locals and shared upvalues without execution |
| runtime_stack_inspection | nil and false locals are real values, not missing bindings |
| runtime_stack_inspection | O3: lexical scopes retain shadowed declarations without reading dead/folded locations |
| runtime_stack_inspection | eliminated captures stay explicitly unavailable instead of using a same-name global or reading a stale cell |
| runtime_fault_state | fault snapshots retain mapped runtime functions as instruction frames |

Merge:

| Case | Existing tests | Result |
| --- | --- | ---: |
| Stepping with coroutines | 7 in debugger_execution | 2 |
| Locals in inlined functions | 3 in runtime_stack_inspection | 1 |
| One flow on a running Studio: breakpoint hit, step, stack, locals, continue | studio_assistant_debugger, studio_assistant_stack | 1 |

Disappears, 66 tests: `ide_debugger_state` (27, admission of an evaluation
while stopped), `suspended_value_identity` (5), `function_probe` (4),
`runtime_frame_scopes` (2), `debugger_plans` (1) and the cancellation and
retirement tests in the two kept files.

## Contract 15: commands and navigation

Sources: 23 files, 299 tests, 11.7 s.

Stays:

| File | Test |
| --- | --- |
| source_navigation | Source navigation produces its location before opening and preserves canonical text and departure history |
| resource_quick_access | Go to File foreground acceptance focuses the canonical pinned Source in the captured invoking group |
| rename_cross_file | cross file rename updates a retained background model without opening an editor input |
| workspace_text_search | workspace search observes canonical dirty Lua/YAML/AEM without acquiring models for unopened files |
| workspace_text_search | results retain exact original UTF-16 coordinates and all matches beyond inline widget capacity |
| text_search | literal search matches the full-source oracle across windows and surrogate boundaries (2 variants) |
| symbol_quick_pick_provider | workspace symbols accept all source-path qualifiers and keep original same-name declarations |
| source_quick_access | definition choices keep module and declaration targets, including unqualified names |
| workspace_files_workflow | actual Files New Folder creates a real nested directory and New Source uses that captured folder |
| source_format_document | msx Format Document retains forward selection and token markers in both shared views as one Undo |

Merge:

| Case | Existing tests | Result |
| --- | --- | ---: |
| Back and Forward return to the previous place | navigation_history, primary_navigation_history (2 tests, 161 checks) | 1 |
| Call Hierarchy opens the callers of a function | call_hierarchy_workspace 18 | 1 |
| Opening a search result goes to the match | workspace_search_workspace 23 | 1 |
| The palette runs the chosen command | resource_command_palette 16 | 1 |
| The formatter does not change strings or comments | formatter 13 | 3 |
| Format Document in both fonts and directions | source_format_document 13 more | 1 |

Disappears, 203 tests: `main_document_commands` (44, "has no implicit
document subject" for each tab command), `main_source_navigation` (36),
`source_navigation` (28 more), `source_navigation_async` (18),
`resource_quick_access` (22 more), `workspace_command_invocation` (15), and
the three flow tests `animation_source_navigation`,
`behavior_source_navigation` and `source_presentation_commands`.

## Contract 16: assistant tools

Sources: 25 files, 156 tests, 40.6 s. The Studio offers 89 tools;
`studio_hot_resume` is frozen, so 88 need a direct call.

Where the tools are tested today:

| Tested | Tools |
| --- | ---: |
| By a direct call in a Studio test | 48 |
| Only inside a scripted conversation | 18 |
| Only in `tests/platform` (hosts area) | 14 |
| Not at all | 8 |

The 8 without a test: `studio_build_targets`, `studio_cancel_build`,
`studio_create_cartridge`, `studio_finish_history_review`,
`studio_list_builds`, `studio_open_build`, `studio_reveal_test_run`, and the
frozen `studio_hot_resume`.

Selection: one test per tool family, each calling its tools directly on one
running machine and checking the result and the stated effect.

| Family | Tools | Existing direct tests | Scenarios that fold in |
| --- | --- | --- | --- |
| Runtime and Terminal | status, pause, inspect, values, stack, frame scopes, breakpoints, resume, step, seek, evaluate, capture, reboot | runtime_inspection_tools 12, terminal_session 12, frame_navigation 22 | runtime, frame, navigation, terminal |
| Source and review | list, read, propose, review, save, status, diagnostics | workspace_source_tools 35, source_save_tools 6, workspace_edit_review 19 | (part of program) |
| Behaviours | list, read, three proposals | workspace_behavior_tools 10 | behavior |
| Actors | list, tree, node, operations, action, control | actor_runtime_tools 1 (407 checks, 2.4 s) | actors, actor_execution |
| Tests | list, start, wait, cancel, read, debug | workspace_test_tools 7, workspace_test_discovery_tools 5, workspace_test_service 4 | test_execution, test_evidence, test_inspection, test_debugger |
| GPU, GTE and events | history, read, seek | gpu_tools 3, gte_tools 6, event_tools 3 | none |
| Builds, headless sessions, UI input | 14 tools | in `tests/platform` | none |

About 20 existing direct tests stay: the ones that state a tool's result, for
example "installed global values, typed table keys, aliases and cycles are
inspected without evaluating Lua", "GTE tools return detached actual raw words
and source descriptors without serializing media or executing", "source Save
uses the ordinary owner and reports local persistence separately from
installation", "tools read unsaved working copies and propose exact multi-file
review without applying, saving or breaking typing history". One test for an
expired handle stays: "execution retires every borrowed table, never refreshes
an old handle".

About 50 merge into about 10: the 11 tool scenarios lose their conversation
and become direct calls; lease, lifetime and foreign-handle variants per
family become one case.

The 4 conversation scenarios disappear (12.5 s): account, login, history and
presentation.

## Decisions needed

1. Decided 2026-12-10: visual editors reading source is part of contract 12.
   The 33 files (490 tests, 18.3 s) still need their own selection: one
   corpus of documents per editor.
2. Features without a contract. Their tests fall under "not protected":
   Actor Lab (12 files, 34.1 s), animation editor preview (4, 11.0 s), GPU and
   GTE debugger panels (7, 8.9 s), ROM inspector (5), event view (2), Scenario
   Lab panels (6), cart map view (6), assistant pane (8), progression panel.
   Their data is covered where a tool of contract 16 returns it. What the
   panels show is not.
3. Decided 2026-12-10: Hot Resume is protected and no longer frozen.
4. The round-trip test of contract 12 does not exist; it needs a new test.
5. Seven tools have no test at all (list above).

## Appendix: every file

Format: file (tests; summed ms).

### Contract 12 sources: 41 files, 585 tests, 12.3 s

actioneffect_properties (15; 185), animation_key_control (4; 3077), animation_source_authoring (7; 1515), behavior_tree_duplicate (5; 152), behavior_tree_edit (7; 39), behavior_tree_removal (8; 87), behavior_tree_reparent (6; 85), behavior_tree_transfer (14; 35), document_save_command_admission (5; 232), editor_close_admission (38; 1323), field_value_edit (1; 4), lua_source_edits (19; 843), lua_string_edits (3; 3), lua_table_insertion (10; 128), lua_table_moves (6; 38), lua_table_removal (6; 22), lua_table_transfer (8; 89), main_save_command_admission (17; 731), primary_workspace_session (22; 755), scene_add_member (26; 170), scene_boolean_option (17; 69), scene_local_position_inspector (30; 207), scene_member_move (26; 90), scene_option_editor (14; 72), scene_spatial_reparent (8; 182), scene_spatial_source (19; 99), scene_translation_proposal (7; 59), source_recovery (4; 40), state_machine_edit (10; 251), state_machine_initial (7; 37), state_machine_retarget (8; 12), structured_source_edits (11; 94), text_file_model (6; 4), text_file_save (24; 11), workbench_session (11; 142), workbench_shutdown_admission (9; 168), working_copy_recovery_admission (12; 54), workspace_restore_admission (16; 229), workspace_save_all (15; 291), workspace_storage (92; 677), workspace_text_history (12; 13)

### Contract 13 sources: 6 files, 9 tests, 14.6 s

aem_source_commands (1; 1466), lua_program_source_commands (1; 715), runtime_source_status (4; 156), studio_assistant_program (1; 9869), studio_assistant_source_save (1; 2181), workspace_run_command_invocation (1; 225)

### Contract 14 sources: 10 files, 85 tests, 6.5 s

debugger_execution (24; 590), debugger_plans (1; 32), function_probe (4; 31), ide_debugger_state (27; 674), runtime_fault_state (1; 13), runtime_frame_scopes (2; 829), runtime_stack_inspection (19; 214), studio_assistant_debugger (1; 1843), studio_assistant_stack (1; 2237), suspended_value_identity (5; 34)

### Contract 15 sources: 23 files, 299 tests, 11.7 s

animation_source_navigation (1; 1374), behavior_source_navigation (1; 1012), call_hierarchy_workspace (18; 1201), file_quick_pick_provider (5; 7), formatter (13; 35), main_document_commands (44; 2016), main_source_navigation (36; 1268), navigation_history (1; 51), primary_navigation_history (1; 89), rename_cross_file (1; 5), resource_command_palette (16; 493), resource_quick_access (23; 513), source_format_document (14; 437), source_navigation (29; 694), source_navigation_async (18; 330), source_presentation_commands (1; 913), source_quick_access (6; 15), symbol_quick_pick_provider (5; 6), text_search (6; 31), workspace_command_invocation (15; 337), workspace_files_workflow (11; 211), workspace_search_workspace (23; 631), workspace_text_search (11; 8)

### Contract 16 sources: 25 files, 156 tests, 40.6 s

actor_runtime_tools (1; 2367), event_tools (3; 1178), frame_navigation (22; 757), gpu_tools (3; 170), gte_tools (6; 266), runtime_inspection_tools (12; 255), source_save_tools (6; 107), studio_assistant_actor_execution (1; 4922), studio_assistant_actors (1; 5492), studio_assistant_behavior (1; 2334), studio_assistant_frame (1; 2050), studio_assistant_navigation (1; 1725), studio_assistant_runtime (1; 974), studio_assistant_terminal (1; 5142), studio_assistant_test_debugger (1; 2792), studio_assistant_test_evidence (1; 1592), studio_assistant_test_execution (1; 6215), studio_assistant_test_inspection (1; 1574), terminal_session (12; 124), workspace_behavior_tools (10; 190), workspace_edit_review (19; 6), workspace_source_tools (35; 316), workspace_test_discovery_tools (5; 6), workspace_test_service (4; 3), workspace_test_tools (7; 10)

### Assistant conversations and account: 4 files, 4 tests, 12.5 s

studio_assistant_account (1; 2072), studio_assistant_history (1; 4800), studio_assistant_login (1; 2063), studio_assistant_presentation (1; 3524)

### Language help (contract 9): 62 files, 873 tests, 3.9 s

boot_global_scope (3; 154), call_hierarchy_model (3; 25), call_hierarchy_result (6; 19), captured_lua_source (9; 17), completion_modules (5; 12), editor_semantic_project (30; 104), fuzzy_scorer (3; 62), fuzzy_symbol_scorer (3; 24), intellisense (36; 628), lua_literal (2; 7), lua_relocation (11; 49), lua_source_reference (10; 2), lua_sources (13; 28), problems_panel_diagnostics (21; 142), resource_diagnostics (11; 19), semantic_assignment_contributions (15; 86), semantic_body_reuse (15; 129), semantic_bound_value_origins (7; 7), semantic_builtin_composition (6; 3), semantic_call_contexts (47; 172), semantic_call_ownership (3; 6), semantic_completion_values (5; 19), semantic_contextual_sources (24; 170), semantic_definition_aliases (16; 51), semantic_definition_types (10; 26), semantic_edit_equivalence (16; 133), semantic_frontend (60; 37), semantic_function_sources (12; 16), semantic_function_summary (1; 1), semantic_global_contributions (4; 1), semantic_keyed_shapes (19; 69), semantic_lexical_locations (7; 2), semantic_link_exports (3; 1), semantic_member_contributions (13; 18), semantic_model_require_alias (31; 163), semantic_module_imports (6; 295), semantic_occurrence_identity (8; 29), semantic_parameter_context (14; 32), semantic_projection_ownership (14; 57), semantic_publication (6; 21), semantic_query_dependencies (18; 10), semantic_query_selection (18; 27), semantic_receiver_binding (12; 75), semantic_recursive_parameters (21; 182), semantic_runtime_value_flow (4; 39), semantic_signature_queries (2; 2), semantic_static_declarations (6; 4), semantic_term_dependencies (9; 2), semantic_value_graph (43; 82), semantic_write_owners (8; 13), semantic_written_declarations (11; 3), semantic_written_sources (28; 28), source_contribution_locations (12; 316), source_evaluation (2; 6), source_member_proof (14; 11), source_navigation_reference (3; 65), source_strings (24; 10), static_layout_constants (21; 20), static_source_reads (24; 91), structured_string_source (8; 14), syntax_highlight (11; 5), type_value_diagnostics (46; 26)

### Visual editors reading source (contract 12): 33 files, 490 tests, 18.3 s

actioneffect_source (7; 68), aem_source (10; 91), affine_semantic_channels (4; 2367), animation_composition (30; 6972), animation_definitions (6; 3956), authored_member_provenance (10; 7), authored_scene_model_source (9; 76), authored_scene_read_model (7; 1233), authored_scene_rectangle_source (13; 140), authored_scene_visual_source (19; 272), behavior_imports (7; 17), behavior_registration_index (7; 35), behavior_semantic_captions (9; 347), behavior_source_graph (12; 83), behavior_tree_membership (6; 46), cart_map_projection (9; 29), cart_map_source (7; 14), markdown_source (4; 68), program_source_authoring (23; 158), scene_animation_source (84; 225), scene_constructor_inputs (4; 2), scene_details_projection (10; 53), scene_font_sources (17; 37), scene_identity (8; 29), scene_primary_location (13; 26), scene_primary_viewport_content (48; 240), scene_prototype_authority (1; 4), scene_registration_provenance (2; 1436), scene_source_adapter (8; 6), scene_source_documents (9; 27), scene_sprite_initialization (36; 37), scene_text_source (40; 206), state_machine_source (11; 12)

### Machine and host behaviour (contracts 1-7, 17): 30 files, 268 tests, 8.8 s

actor32 (3; 2499), behavior32 (1; 1419), blua32_media (7; 2), cpu_interrupt_state (35; 253), cpu_local_roots (3; 38), frame_scheduler (38; 2741), headless_ide_input (1; 108), host_audio_device (3; 60), host_bitmap_affine (3; 4), host_control (11; 38), host_font_atlas (5; 11), host_font_sampling (3; 7), host_frame_step (10; 178), host_input_routing (24; 211), host_keyboard_shortcut_release (6; 147), host_mesh_software (21; 110), host_on_screen_keyboard_lifetime (12; 110), host_overlay_clip (28; 59), host_overlay_frame (3; 21), host_overlay_quad_stream (15; 69), host_solid_quad (4; 6), host_visible_viewport (10; 83), input_channel (2; 11), model_asset_runtime (1; 119), offscreen_execution (3; 70), offscreen_machine (3; 85), recorder32 (3; 69), rom_directory_reload (2; 178), studio_host_input (1; 19), system_controller (7; 92)

### Hot Resume files: 4 files, 31 tests, 24.1 s

fsm_hot_resume (13; 18784), hot_resume_live_link (2; 30), hot_resume_ram (6; 2581), progression_runtime_projection (10; 2701)

### Not protected, Actor Lab: 12 files, 133 tests, 34.1 s

actor_details (32; 2540), actor_execution (12; 331), actor_lab_layout (15; 61), actor_lab_move (7; 668), actor_live_play (7; 3840), actor_render_frames (3; 13151), actor_state_graph_navigation (6; 593), actor_viewport_context (25; 5273), actor_viewport_pick (2; 1), actor_viewport_selection (1; 1), actor_workspace_controls (21; 6197), actor_world_outliner (2; 1426)

### Not protected, Animation editor: 4 files, 26 tests, 11.0 s

animation_curve (12; 10738), animation_frame_preview (1; 5), animation_key_index (5; 37), animation_layout (8; 174)

### Not protected, GPU/GTE debugger panels: 7 files, 110 tests, 8.9 s

gpu_debugger (24; 1451), gpu_details_window (23; 3520), gpu_history (4; 202), gte_debugger (23; 1019), gte_details_window (24; 1837), gte_history (4; 283), gte_plus_history (8; 617)

### Not protected, ROM inspector: 5 files, 78 tests, 0.6 s

rom_command_subject (25; 374), rom_inspector_colors (17; 33), rom_inspector_key_window (10; 50), rom_inspector_model (10; 12), rom_inspector_reader (16; 135)

### Not protected, Event view: 2 files, 28 tests, 2.3 s

event_history (11; 1546), event_view_layout (17; 744)

### Not protected, Scenario Lab: 6 files, 48 tests, 2.0 s

scenario_control_command_subject (6; 288), scenario_editor_move (1; 1555), scenario_failure (2; 2), scenario_lab_services (8; 10), scenario_lab_title (3; 3), scenario_lab_view (28; 95)

### Not protected, Cart map: 6 files, 68 tests, 0.8 s

cart_map_context_menu (13; 530), cart_map_controller (1; 40), cart_map_grid_viewport (12; 9), cart_map_orientation (9; 22), cart_map_responsive (25; 102), cart_map_serializer (8; 96)

### Not protected, Assistant pane: 8 files, 132 tests, 2.9 s

assistant_attachment_scroll (1; 1), assistant_conversation (49; 1240), assistant_images (4; 3), assistant_projection (4; 471), assistant_toolbar (26; 693), assistant_transcript_control (27; 406), assistant_transcript_selection (18; 65), assistant_transport (3; 42)

### Not protected, Scene editor: 47 files, 571 tests, 14.6 s

authored_contribution_group_ownership (14; 289), authored_editor_move_state (5; 287), main_authored_model_viewport (12; 454), main_authored_rectangle_viewport (6; 344), main_authored_sprite_viewport (4; 119), main_authored_viewport (22; 833), main_scene_authoring (31; 1213), main_scene_binding (4; 7), main_scene_picker (19; 548), scene_add_3d_viewport (10; 47), scene_add_commands (35; 1172), scene_add_viewport (19; 90), scene_authoring_context (15; 40), scene_bookmark_incomplete (8; 172), scene_camera_autoframe (14; 448), scene_construction_plane (5; 1), scene_context_menu (65; 1870), scene_control_lifetime (4; 147), scene_details_control (12; 52), scene_details_identity (3; 6), scene_details_pointer_lifetime (2; 64), scene_document_input (9; 20), scene_document_viewport (22; 907), scene_editor_control (7; 209), scene_editor_controller (1; 318), scene_editor_viewport (6; 58), scene_hierarchy_drag (21; 673), scene_inactive_label (7; 314), scene_live_drag (7; 15), scene_member_placement_preview (11; 74), scene_missing_workspace_restore (2; 110), scene_mixed_viewport (7; 129), scene_name_presentation (3; 128), scene_option_retirement (2; 49), scene_primary_navigation (5; 110), scene_region_interaction (14; 398), scene_region_lifetimes (3; 6), scene_selection_lifetime (16; 26), scene_spatial_commands (55; 2126), scene_spatial_outline (7; 351), scene_surface_viewport (1; 23), scene_suspended_workspace (3; 94), scene_text_layout (10; 3), scene_text_viewport (12; 44), scene_translate_gizmo (7; 2), scene_translation_viewport (18; 157), scene_visual_placement_preview (6; 35)

### Not protected, Behavior/FSM editors: 16 files, 183 tests, 9.4 s

behavior_graph_camera (8; 646), behavior_graph_context_menu (10; 1767), behavior_inspection (2; 28), behavior_lens (18; 31), behavior_lens_command_invocation (44; 2134), behavior_lens_controller (12; 100), behavior_runtime_inspection (15; 1136), behavior_source_bookmark (11; 93), behavior_source_index_lifetime (4; 15), behavior_source_resources (6; 109), behavior_source_selection (10; 1), behavior_tree_drag (5; 130), behavior_tree_graph_view (12; 25), state_graph_view (9; 3103), state_machine_drag (4; 20), state_machine_selection (13; 76)

### Not protected, Code editor: 100 files, 1153 tests, 16.1 s

code_document_projection (6; 18), code_editor_view_binding (10; 7), code_horizontal_view (8; 16), code_inline_layout (14; 261), code_inline_view (16; 35), code_layout_lifetime (6; 4), code_line_projection (11; 7), code_text_decorations (27; 95), code_unicode (12; 10), code_wrapped_indent (20; 28), completion_controller (4; 1), completion_scroll (1; 5), composite_text_editor_input (4; 2), editor_action_registry (7; 1), editor_batch_close (27; 914), editor_caret (4; 7), editor_command_lifetime (4; 104), editor_context_menu (1; 0), editor_copy (9; 513), editor_drop_target (11; 367), editor_drop_transfer (8; 374), editor_edit_state (3; 1), editor_empty_group_context_menu (3; 66), editor_focus (43; 6), editor_focus_retirement (5; 108), editor_group_arrangement (85; 21), editor_group_close (11; 365), editor_group_close_interference (4; 129), editor_group_docking (9; 354), editor_group_hosts (10; 287), editor_group_minimum_layout (2; 9), editor_group_navigation (6; 228), editor_group_navigation_metadata (6; 163), editor_group_preview (15; 17), editor_group_removal (8; 27), editor_group_restore_lifetime (16; 44), editor_group_routing (9; 482), editor_group_tab_presentation (4; 46), editor_group_transfer_lifetime (16; 536), editor_group_transfer_model (12; 4), editor_group_watermark (1; 15), editor_gutter_metrics (2; 2), editor_home_transfer (3; 147), editor_hover_theme (67; 4), editor_inactive_transfer (10; 387), editor_input_create_view (6; 9), editor_input_matching (1; 246), editor_input_transfer_core (6; 92), editor_language_configuration (1; 0), editor_layout_reset (15; 627), editor_model_ownership (17; 21), editor_move_admission (5; 147), editor_move_contributions (8; 403), editor_move_history (3; 72), editor_move_steps (10; 429), editor_move_workflow (19; 754), editor_open_placement (39; 995), editor_panes (10; 10), editor_parts (17; 642), editor_parts_minimize (9; 327), editor_pointer_edges (3; 2), editor_produced_opening (11; 291), editor_search_lifecycle (14; 89), editor_semantic_project_ownership (7; 6), editor_side_group (13; 382), editor_tab_context_menu (14; 404), editor_tab_focus_layout (11; 35), editor_tab_keyboard (22; 915), editor_tab_labels (17; 90), editor_tabs (43; 459), editor_text_input (7; 9), editor_tracked_ranges (5; 1), editor_transfer_lifetime (15; 540), inline_bar_field (14; 39), inline_bar_layout (10; 28), inline_bar_theme (2; 0), inline_completion_caret (23; 63), inline_completion_controller (26; 46), inline_widget_capture (8; 5), markdown (24; 205), markdown_render (1; 2), multiline_field (6; 6), single_line_render (6; 4), source_candidate_ownership (4; 7), source_catalog (5; 50), source_control_admission (6; 150), source_editor_constraints (2; 3), source_editor_create_view (1; 64), source_media (5; 2), source_pane_independence (11; 169), source_presented_viewport (7; 36), source_view_command_subject (22; 532), source_wrap_keybinding (9; 129), source_wrap_state (15; 371), syntax_ownership (6; 7), text_change (6; 1), text_field_annotations (2; 1), text_file_source_capture (6; 4), text_model_resolution (9; 4), text_truncation (9; 2)

### Not protected, Workbench shell: 151 files, 2506 tests, 33.4 s

async_quick_pick (48; 24), authoring_picker_lifetime (35; 1324), build_chooser_lifetime (60; 1814), build_log_header_layout (4; 6), contribution_pointer_admission (16; 696), disposable_store (1; 0), focus_command_application (13; 522), focus_command_invocation (35; 4), home_authoring_navigation (28; 1202), home_layout_constraints (5; 58), image_control (16; 8), image_preview_overlay (21; 123), image_viewport (7; 2), main_activity_placement (10; 432), main_activity_selection (16; 736), main_activity_window_integration (13; 458), main_activity_workspace (24; 887), main_document_reveal (4; 282), main_home_stage_priority (8; 348), main_primary_navigation (9; 382), main_project_run_lifetime (2; 66), main_region_commands (14; 475), main_region_header_pointer (4; 83), main_region_placement (17; 626), main_region_workspace (23; 890), main_window_entry (18; 369), main_working_copy_admission (1; 58), main_workspace (8; 234), main_workspace_activity_layout (10; 16), main_workspace_layout (17; 4), opener_command_state (15; 501), panel_resize (6; 9), part_modal_sessions (15; 22), pointer_capture (12; 1), pointer_click_sequence (2; 0), pointer_hover (5; 1), problems_activity_control (15; 27), problems_panel_header (5; 32), problems_panel_render (8; 69), project_content_admission (19; 381), project_content_index (26; 51), project_content_navigation (6; 529), project_content_open_actions (19; 540), quick_input_steps (26; 107), quick_pick_highlights (6; 6), quick_pick_interaction (15; 15), quick_pick_provider (3; 68), quick_pick_toggle (25; 313), quick_pick_validation (22; 10), resource_creation_context (30; 538), resource_editor_resolver (9; 3), resource_files_model (19; 15), resource_files_namespace (1; 3), resource_navigation_source (3; 122), resource_panel_context_menu (18; 582), resource_panel_drag (41; 1063), resource_panel_drag_capture (2; 1), resource_panel_metrics (8; 17), resource_panel_navigation (1; 0), resource_panel_open_intent (33; 804), resource_panel_session (14; 826), resource_panel_side_menu (14; 470), resource_panel_tree (15; 119), resource_viewer_image (6; 22), resource_viewer_unbuilt (1; 2), transient_command_lifetime (6; 5), transient_native_lease (2; 1), viewport_camera_flight (2; 1), viewport_click (14; 2), viewport_flight_input (3; 0), viewport_navigation (13; 2), workbench_action_bar (42; 23), workbench_action_bar_overflow (18; 11), workbench_build_log (11; 8), workbench_build_log_pane (11; 74), workbench_build_output (4; 1), workbench_checkbox (28; 5), workbench_chrome_layout (11; 21), workbench_compound_layout (6; 187), workbench_conditional_menu (26; 5), workbench_context_menu (32; 14), workbench_control_colors (16; 4), workbench_control_keybindings (33; 246), workbench_disabled_style (26; 38), workbench_display (9; 1894), workbench_fixed_edge_split (11; 1), workbench_game_panel_layout (26; 390), workbench_graph (54; 296), workbench_graph_camera (13; 96), workbench_graph_commands (27; 8), workbench_graph_connection (14; 83), workbench_graph_connection_render (1; 11), workbench_graph_navigation (10; 79), workbench_graph_reveal (2; 0), workbench_group_resize_publication (3; 35), workbench_interaction (11; 202), workbench_key_chords (18; 85), workbench_layout_reset (16; 421), workbench_local_modal_pointer (2; 1), workbench_main_area_layout (15; 7), workbench_parts_lifetime (52; 986), workbench_picker_foreground (13; 206), workbench_preferences (6; 1), workbench_prepared_surfaces (9; 2), workbench_property_edit (11; 7), workbench_property_inspector (49; 56), workbench_property_tree (21; 27), workbench_property_tree_style (8; 14), workbench_quick_pick (73; 32), workbench_region_navigation_integration (17; 346), workbench_sash_commands (26; 504), workbench_scroll_viewport (10; 4), workbench_scrollbar (13; 2), workbench_semantic_theme (14; 170), workbench_settings (8; 174), workbench_slider (6; 1), workbench_split (18; 2), workbench_split_control (23; 11), workbench_status_context (26; 564), workbench_status_layout (20; 4), workbench_status_precedence (13; 230), workbench_surface_routing (200; 4240), workbench_surfaces (20; 3), workbench_text_view (19; 229), workbench_text_view_control (11; 5), workbench_text_view_retirement (1; 1), workbench_tree (9; 3), workbench_tree_control (3; 1), workbench_tree_drag (22; 7), workbench_tree_layout (3; 49), workbench_tree_scroll (4; 1), workbench_view_panel (16; 21), workbench_view_resize_integration (13; 264), workbench_window (66; 29), workbench_window_context_menu (30; 530), workbench_window_keyboard (39; 15), workbench_window_navigation_lifetime (2; 32), workbench_window_placement (18; 2), workbench_window_reentrance (10; 156), workbench_window_snap (12; 20), workbench_window_status (8; 100), working_copy_sources (4; 2), workspace_context_lifetime (3; 2), workspace_directories (13; 16), workspace_document_delivery (3; 55), workspace_edit_review_layout (9; 131), workspace_edit_review_pane (15; 269), workspace_edit_review_reading (16; 66), workspace_http_provider (5; 31), workspace_image_assets (4; 5), workspace_storage_lifetime (4; 87)

### Not protected, Runtime panels: 18 files, 154 tests, 5.0 s

capture_retention (25; 382), frame_bitmap (5; 114), game_capture (11; 288), game_editor_move (4; 138), graph_layout_lifetime (8; 2), graph_layout_node (3; 311), guest_frame_layout (2; 95), guest_pointer_projection (3; 3), on_screen_keyboard_model (26; 270), play_editor_move (22; 2460), presentation_state (6; 89), render_graph_lifetime (3; 39), runtime_error_pointer_lifetime (1; 1), runtime_inspector_move (4; 347), runtime_properties (9; 96), runtime_resource_owner (9; 4), runtime_timeline (3; 3), runtime_timeline_control (10; 390)

### Not protected, other: 17 files, 90 tests, 0.9 s

action_prompt (19; 87), artifact_stroke (14; 40), artwork_theme (3; 1), canvas_caption (7; 13), fenwick (1; 2), fixture_operations (2; 43), indexed_scroll (6; 28), integer_input (4; 3), lua_program_layout (1; 20), lua_program_presentation (1; 367), non_source_body_render (4; 28), ordered_wheel_input (4; 4), run_project_command_subject (9; 230), run_target_selection (4; 0), scalable_font (9; 9), test_input (1; 0), value_input_pointer (1; 2)
