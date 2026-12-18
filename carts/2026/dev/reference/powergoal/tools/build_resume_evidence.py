#!/usr/bin/env python3
"""Maintain small, explicitly recorded evidence without needing old raw traces.

The normal update reads the existing ledger and only explicitly supplied NEW
reports. Old attestations retain their original identities and source hashes.
--bootstrap-legacy is the separate one-time import from the old full workspace.
No emulator, native game, image test or validation suite is executed here.
"""
from __future__ import annotations

import argparse
import ast
import copy
from collections import Counter
import hashlib
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
AUDIT = "build/pwrgoal/assembly/source-hash-audit.json"
ASSEMBLY_MAP = "build/pwrgoal/assembly/routine-map.json"
ASSEMBLY_VALIDATION = "build/pwrgoal/assembly/validation.json"
NATIVE_RUN = "captures/native-m16-boundaries/run.json"
PROGRAM = "build/pwrgoal/regions/maincpu.bin"
RUNTIME_INPUTS = {
    "captures/scenario-player-right-early-001/frame-002580-workram.bin":
        "Native ordinary player/team initial WorkRAM; not derived by ROM extraction.",
    "captures/keeper-native-setup-001/before-workram.bin":
        "Native keeper exercise initial WorkRAM; not derived by ROM extraction.",
    "captures/keeper-kick-001/before-workram.bin":
        "Native keeper release exercise initial WorkRAM; not derived by ROM extraction.",
    "captures/walk-controlled-001/frame-002580-palette.bin":
        "Exact captured fixed export palette used by current atlas recipes.",
}
SELECTED_CHECKPOINTS = (
    "neutral-before-next-attempt", "neutral-at-boundary",
    "held8-before-next-attempt", "held8-at-boundary",
)
HASH_FIELDS = {
    "source_sha256", "sources_sha256", "source_hashes", "sources",
    "input_sha256", "inputs_sha256", "input_artifacts_sha256",
}
TRACE_FIELDS = {
    "timeline", "trace", "traces", "interval_states", "frame_states",
    "coroutine_scenarios", "complete_action_scenarios", "complete_scenarios",
    "complete_sequences", "complete_reaction_scenarios", "complete_corner_sequences",
    "aim_selector_cases", "chains", "flows", "continuous_ground_shot",
    "continuous_flows", "outside_recovery_scenarios", "contact_action_scenarios",
    "forward_reaction_scenarios", "observed_instruction_addresses",
    "visited_original_instructions", "front_ball_single_intervals",
    "official_single_intervals", "cases", "examples", "images",
    "address_width_counts", "nonstack_write_address_width_counts",
    "measured", "integration_timelines", "checkpoints",
}
SCOPE_FIELDS = {
    "scope", "comparison", "compared", "memory_comparison", "coverage",
    "limits", "limitations", "not_verified", "not_run", "not_recovered_here",
    "boundaries", "explicit_boundaries", "external_boundaries", "external_scope",
    "host_boundaries", "event_boundary", "explicit_event_boundaries", "oracle_limits",
    "write_scope", "goal_award_scope", "original_write_scope", "contracts",
}
COUNT_FIELDS = {
    "case_counts", "counts", "original_instruction_cases", "cases_passed", "groups",
    "original_write_counts", "memory_write_events", "write_events", "write_counts",
    "event_counts", "ordered_event_counts", "event_argument_comparisons",
    "event_boundary_calls", "boundary_event_counts", "original_write_events",
    "ordered_events", "ordered_event_comparisons", "observed_guest_write_counts",
}
EXTRA_REPORTS = (
    ASSEMBLY_VALIDATION,
    "build/pwrgoal/assembly/catalog-audit.json",
    "build/pwrgoal/assembly/viewer-validation.json",
    "build/pwrgoal/assembly/disassembler-receipt.json",
    "build/pwrgoal/native-preview/client-validation.json",
    "build/pwrgoal/native-preview/canvas-review.json",
    "build/pwrgoal/front-ball/animation-validation.json",
    "build/pwrgoal/front-ball/asset-review-validation.json",
    "build/pwrgoal/front-ball/visual-review.json",
    "build/pwrgoal/official-contact/animation-validation.json",
    "build/pwrgoal/official-contact/asset-review-validation.json",
    "build/pwrgoal/official-contact/visual-review.json",
    "build/pwrgoal/m16-host/next-scorer-assembly/disassembler-receipt.json",
)
# Older asset reviewers put their generated HTML/manifests in source_sha256.
# Preserve those exact original bindings, but do not turn their reproducible
# output bytes into mandatory source-bundle inputs. This is intentionally a
# small explicit list, never a broad exception for all files under build/.
GENERATED_REVIEW_INPUTS = {
    "build/pwrgoal/ai-animations/atlases/atlases.json": "ai, field-action, m16-reactions, scorer-variants, m18-assets",
    "build/pwrgoal/front-ball/animations.json": "m16-reactions",
    "build/pwrgoal/front-ball/gallery.html": "m16-reactions",
    "build/pwrgoal/official-contact/animations.json": "m16-reactions",
    "build/pwrgoal/official-contact/gallery.html": "m16-reactions",
    "build/pwrgoal/scorer-variants/animations.json": "scorer-variants",
    "build/pwrgoal/scorer-variants/gallery.html": "scorer-variants",
}


def sha(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def read(path: str):
    return json.loads((ROOT / path).read_text())


def identity(path: str, included=False):
    p = ROOT / path
    return {"path": path, "sha256": sha(p), "size_bytes": p.stat().st_size,
            "included": included}


def output(path: Path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def suite_definitions():
    """Read the existing explicit suite/count map without importing or running it."""
    tree = ast.parse((ROOT / "tools/update_validation_summary.py").read_text())
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and any(
                isinstance(t, ast.Name) and t.id == "suites" for t in node.targets):
            return {path: {"suite": name, "count_field": field}
                    for name, (path, field) in ast.literal_eval(node.value).items()}
    raise ValueError("Explicit instruction-suite map not found")


def source_bindings(report, audited=None):
    if audited is not None:
        return {x["source"]: x["expected"] for x in audited["checked_sources"]}
    result = {}
    for key in ("sources_sha256", "source_sha256", "source_hashes", "sources"):
        value = report.get(key)
        if isinstance(value, dict):
            result.update({k: v for k, v in value.items()
                           if isinstance(v, str) and re.fullmatch(r"[0-9a-f]{64}", v)})
    return result


def check_bindings(bindings):
    details = []
    totals = Counter()
    for path, expected in sorted(bindings.items()):
        p = ROOT / path
        current = sha(p) if p.is_file() else None
        status = "match" if current == expected else "missing" if current is None else "changed"
        totals[status] += 1
        details.append({"source": path, "recorded_sha256": expected,
                        "current_sha256": current, "status": status})
    return {"matched": totals["match"], "missing": totals["missing"],
            "changed": totals["changed"], "details": details,
            "meaning": "Read-only hash comparison at ledger generation; not a new execution test."}


def compact(value, key, omitted):
    """Keep contracts/scalars/small metadata, never copy repeated execution traces."""
    if not isinstance(value, (dict, list)):
        return value
    last = key.rsplit(".", 1)[-1]
    if last in TRACE_FIELDS:
        omitted.append({"key": key, "kind": type(value).__name__, "items": len(value)})
        return {"omitted_raw_evidence": True, "items": len(value)}
    if isinstance(value, dict):
        # A complete source/input hash map is small and must not be sampled.
        if value and all(isinstance(v, str) and re.fullmatch(r"[0-9a-f]{64}", v)
                         for v in value.values()):
            return value
        return {k: compact(v, key + "." + k, omitted) for k, v in value.items()}
    if all(not isinstance(v, (dict, list)) for v in value) and len(value) <= 128:
        return value
    if len(value) > 40:
        omitted.append({"key": key, "kind": "list", "items": len(value)})
        return {"omitted_raw_evidence": True, "items": len(value)}
    return [compact(v, key + "." + str(i), omitted) for i, v in enumerate(value)]


def report_entry(path, definitions, audited=None):
    raw = read(path)
    # The source packager retains the small original assembly receipts beside
    # its prebuilt listings.  The 45 full execution reports remain omitted.
    ident = identity(path, path.startswith(("build/pwrgoal/assembly/",
                                           "build/pwrgoal/m16-host/next-scorer-assembly/",
                                           "build/pwrgoal/m17-host/next-boundary-assembly/")))
    if audited and ident["sha256"] != audited["report_sha256"]:
        raise ValueError("Source audit identifies different report bytes: " + path)
    omitted = []
    binding = source_bindings(raw, audited)
    status = {k: raw[k] for k in ("passed", "all_checks_passed", "status",
                                  "complete_suite", "quick_development_run", "development_only")
              if k in raw}
    if audited:
        status["source_audit_reported_passed"] = audited["reported_passed"]
    counts = {k: v for k, v in raw.items() if isinstance(v, (int, float)) and not isinstance(v, bool)}
    if path in definitions:
        definition = definitions[path]
        counts["original_instruction_cases"] = raw[definition["count_field"]]
        counts["count_field"] = definition["count_field"]
        counts["suite"] = definition["suite"]
    for key in sorted(COUNT_FIELDS):
        if isinstance(raw.get(key), dict):
            name = "original_instruction_case_groups" if key == "original_instruction_cases" else key
            counts[name] = compact(raw[key], key, omitted)
    # Keep one unambiguous scalar for the sum, even when a suite's own groups
    # happen to be named original_instruction_cases.
    if path in definitions:
        counts["original_instruction_cases"] = raw[definitions[path]["count_field"]]
    item = {
        "original_report": ident,
        "evidence_kind": "archival_report_attestation",
        "status_recorded": status,
        "counts": counts,
        "source_sha256": binding,
        "current_source_binding_status": check_bindings(binding),
        "recorded_metadata": {k: v for k, v in raw.items()
                              if not isinstance(v, (dict, list)) and k not in counts and k not in status},
        "comparison": {k: compact(raw[k], k, omitted)
                       for k in ("comparison", "compared", "memory_comparison") if k in raw},
        "scope": {k: compact(raw[k], k, omitted) for k in sorted(SCOPE_FIELDS) if k in raw},
        "input_and_other_hash_bindings": {
            k: v for k, v in raw.items() if k in HASH_FIELDS and k not in
            ("source_sha256", "sources_sha256", "source_hashes", "sources")},
        "recorded_details": {k: compact(v, k, omitted) for k, v in raw.items()
                             if isinstance(v, (dict, list)) and k not in HASH_FIELDS
                             and k not in SCOPE_FIELDS and k not in COUNT_FIELDS},
        "omitted_trace_keys": omitted,
        "full_original_report_and_raw_captures_present_in_ledger": False,
    }
    if path.endswith("assembly/catalog-audit.json"):
        item["historical_scope_note"] = (
            "Retained M15 preflight: this receipt reports 289 records / 166 public functions, "
            "and omits the later front_ball/official_contact maps. It is not an independent "
            "302-record M16 audit. Its own recorded metrics and hashes are preserved unchanged.")
    return item, raw


def inputs_inventory(assembly_map):
    entries = {}

    def add(path, category, purpose):
        p = ROOT / path
        if not p.is_file():
            raise FileNotFoundError("Selected small input is missing: " + path)
        entries[path] = {"path": path, "sha256": sha(p), "bytes": p.stat().st_size,
                         "purpose": purpose, "category": category}

    for path, purpose in RUNTIME_INPUTS.items():
        add(path, "runtime_initial_state", purpose)
    for stem in SELECTED_CHECKPOINTS:
        for suffix in ("workram.bin", "snapshot.json"):
            add(f"captures/native-m16-boundaries/{stem}-{suffix}", "M17_native_boundary",
                "Exact selected native before/after unknown-attempt state; not an original CPU/MAME dump.")
    add("captures/nvram-seed-001/pwrgoal/eeprom", "natural_capture_recipe",
        "128-byte known initial EEPROM for the existing --human MAME recipes.")
    add("captures/player-control-001/scenario-resolved.lua", "natural_capture_recipe",
        "Resolved existing human-input scenario consumed by front/official MAME capture scripts.")
    add("data/romsets.json", "extraction_recipe", "Pinned supplied-ROM region layout and ROM-file identities.")
    for path in ("data/rebuild/audio-assets.json", "data/rebuild/audio-preview-onsets.json"):
        add(path, "audio_rebuild_recipe", "Small original sample/window metadata; PCM/WAV is recreated from supplied ROM.")
    for pattern, category, purpose in (
        ("powergoal/*.html", "export_template", "Original HTML templates used by extracted-asset galleries."),
        ("mame/**/*", "natural_capture_recipe", "Existing original-machine scenario/capture helper."),
        ("scenarios/**/*", "natural_capture_recipe", "Existing bounded input/scenario reproduction recipe."),
        ("reference/m16-assembly-export/**/*", "historical_generator_source",
         "Exact source of the pre-compact M16 assembly generator/viewer, with inventory; not a current execution claim."),
    ):
        for p in sorted(ROOT.glob(pattern)):
            if p.is_file() and "__pycache__" not in p.parts:
                add(p.relative_to(ROOT).as_posix(), category, purpose)
    for path in assembly_map["loaded_maps"]:
        add(path, "routine_map_source", "Hand-reviewed ROM/C ranges, tables, external boundaries and function links.")
    next_dir = ROOT / "build/pwrgoal/m16-host/next-scorer-assembly"
    for p in sorted(next_dir.rglob("*")):
        if p.is_file() and (p.suffix == ".asm" or p.name in
                            ("scope.json", "tables.json", "disassembler-receipt.json")):
            add(p.relative_to(ROOT).as_posix(), "M17_original_assembly_context",
                "Byte-checked external 10118/10296 selector/body/table context; not translated or execution-proven bodies.")
    totals = Counter()
    for entry in entries.values():
        totals[entry["category"]] += entry["bytes"]
    return {
        "kind": "selected_non_ROM_resume_inputs",
        "scope": "Only selected small inputs appear in inputs. Code/docs are selected separately by the source packager. Generated PNG/WAV/ROM regions and complete old capture histories are excluded.",
        "inputs": sorted(entries.values(), key=lambda x: x["path"]),
        "totals": {"files": len(entries), "bytes": sum(totals.values()), "bytes_by_category": dict(sorted(totals.items()))},
        "excluded_dependency_groups": [
            {"group": "historical_native_M14_M15", "included": False,
             "consumers": ["scripts/validate_field_action.py", "scripts/validate_keeper_route.py", "scripts/validate_front_ball.py", "scripts/validate_official_contact.py", "scripts/validate_team_host.py", "scripts/validate_m16_host.py"],
             "inputs": ["captures/native-m14-boundaries/run.json and all 10 hashed leaves", "captures/native-m15-boundaries/run.json and all 36 hashed leaves", "reference/native-m15-boundaries/source-inventory.json and exact 83 sources / 13 inputs / 5 reports"],
             "reason": "Full old native-prefix verification needs the exact old source/input history. Running an old boundary-capture script against current M16 does not recreate the old partial attempts."},
            {"group": "complete_natural_captures", "included": False,
             "inputs": ["Original before/after RAM/shared/video/register records, run.json, logs and every hash-checked leaf for each complete capture"],
             "reason": "The ledger preserves original report/capture-run hashes, recorded counts and scopes, not replayable raw interval arrays. Retained capture scripts can produce new separately identified evidence."},
            {"group": "legacy_validator_start_seeds", "included": False,
             "inputs": ["captures/ai-attack-movement-001/before0001-workram.bin", "captures/ai-lob-action-001/before0000-workram.bin", "captures/ai-receiver-001/before0000-workram.bin", "captures/keeper-reaction-001/before-workram.bin", "captures/player-control-001/control-before-workram.bin", "captures/camera-goal-002/follow_before0000-workram.bin", "captures/goal-order-003/goal_origin-workram.bin", "captures/goal-result-2c-001/before0000-workram.bin", "build/pwrgoal/keeper/ground-shot-workram.bin"],
             "reason": "Not required by the preview or the next two scorer entries. Keeper ground-shot state is generated by validate_keeper.py, not a pure ROM extract. Other validator-specific native M8..M12 fixtures also require their historical provenance."},
        ],
    }


def native_contexts():
    run = read(NATIVE_RUN)
    checkpoints = []
    context_scopes = set()
    for checkpoint in run["checkpoints"]:
        stem = checkpoint["name"]
        snapshot_path = f"captures/native-m16-boundaries/{stem}-snapshot.json"
        ram_path = f"captures/native-m16-boundaries/{stem}-workram.bin"
        snapshot = read(snapshot_path)
        context_scopes.add(snapshot["native_context_scope"])
        selected = stem in SELECTED_CHECKPOINTS
        record = dict(checkpoint)
        record["original_inputs"] = [identity(p, selected) for p in (snapshot_path, ram_path)]
        for original_input in record["original_inputs"]:
            leaf = Path(original_input["path"]).name
            if original_input["sha256"] != run["sha256"][leaf]:
                raise ValueError("Native checkpoint differs from its original run manifest: " + leaf)
        record["active_native_goal_contexts"] = [x for x in snapshot["native_fixture_goal_context"] if x["active"]]
        record["native_official_context"] = snapshot["native_fixture_official_context"]
        checkpoints.append(record)
    terminal = []
    for stem in ("neutral-at-boundary", "held8-at-boundary"):
        s = read(f"captures/native-m16-boundaries/{stem}-snapshot.json")
        actor = next(x for x in s["native_fixture_goal_context"] if x["actor"] == "0x412ec8")
        if actor["live_d6_known"] is not False:
            raise ValueError("The retained M17 incoming-D6 status must remain unknown")
        terminal.append({"checkpoint": stem, "completed_updates": s["tick"],
                         "entry": actor["entry"], "score": s["score"], "actor_context": actor,
                         "A3_mapping": {"native_sequence": actor["sequence"],
                                        "original_after_f5c8_ADDA_W": actor["entry"],
                                        "meaning": "Proved selector address calculation; not a captured physical A3."}})
    return {"kind": "compact_native_M16_checkpoint_contexts",
            "original_run_manifest": identity(NATIVE_RUN),
            "original_MAME_evidence": False, "original_instruction_cases_added": 0,
            "scope": run["scope"], "context_contract": run["context_contract"],
            "native_context_scopes": sorted(context_scopes),
            "source_sha256": run["source_sha256"], "program_sha256": run["program_sha256"],
            "selected_binary_checkpoint_names": list(SELECTED_CHECKPOINTS),
            "checkpoints": checkpoints, "terminal_boundaries": terminal,
            "terminal_freeze_recorded": run["terminal_freeze"],
            "reproduce_new_current_native_capture": run["reproduce"],
            "generation_reran_native_game": False,
            "limitation": "26 checkpoint descriptions are retained; only four original RAM/snapshot pairs are selected. No original SP/full task stack or known incoming D6 is inferred."}


def map_projection(assembly_map):
    """Exclude the generated catalogue's own evidence-index identity.

    The index binds this structural projection, and the final assembly receipt
    binds the index. Hashing that receipt back into the index would form a cycle.
    """
    value = {k: assembly_map[k] for k in ("program_sha256", "records", "loaded_maps")}
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def function_links(assembly_map, report_hashes, map_path=ASSEMBLY_MAP, incremental=False):
    records = []
    for record in assembly_map["records"]:
        keep = {k: v for k, v in record.items() if k not in
                ("instruction_addresses", "edges", "flow_notes", "assembly_file", "assembly_sha256")}
        keep["original_validation_report_sha256"] = report_hashes[record["validation_report"]]
        keep["original_assembly_listing"] = {
            "path": (Path(map_path).parent / record["assembly_file"]).as_posix(),
            "sha256": record["assembly_sha256"],
        }
        records.append(keep)
    headers = sorted((ROOT / "logic").glob("recovered_*.h"))
    public = sorted({name for p in headers for name in re.findall(r"\b(powergoal_\w+)\s*\(", p.read_text())})
    # Keep every named public declaration and require a concrete record link;
    # do not silently discard a name because it lacks a mapping.
    links = {name: [r["id"] for r in records if r["c_function"] == name or name in r.get("aliases", [])]
             for name in public}
    unmapped = [name for name, ids in links.items() if not ids]
    result = {"kind": "compact_original_ROM_to_C_evidence_links",
            "program_sha256": assembly_map["program_sha256"],
            "scope": "All original records, opcode ranges/hashes, tables, C source hashes, external boundaries and reviewed block links are retained. Redundant decoded instruction-address and edge arrays are omitted. An address or disassembly alone is not an execution proof.",
            "records": records, "public_function_links": links,
            "public_function_count": len(public), "unmapped_public_functions": unmapped,
            "loaded_map_sources": [identity(p, True) for p in assembly_map["loaded_maps"]],
            "original_caveat": assembly_map["caveat"]}
    if incremental:
        result["mapping_source"] = {
            "path": map_path, "projection_sha256": map_projection(assembly_map),
            "projection_fields": ["program_sha256", "records", "loaded_maps"],
            "meaning": "Current ROM/C structural mapping; the generated catalogue's evidence-index and disassembler receipts are excluded to avoid circular identities."}
    else:
        result["original_global_map"] = identity(map_path, True)
    return result


def bounded_official_searches():
    records = []
    for path in sorted(ROOT.glob("captures/official-contact-00[1-5]/run.json")):
        raw = json.loads(path.read_text())
        records.append({
            "original_run_manifest": identity(path.relative_to(ROOT).as_posix()),
            "recorded_status_and_scope": {k: v for k, v in raw.items()
                                          if not isinstance(v, (dict, list))},
            "raw_probe_logs_and_frames_included": False,
        })
    return records


def build(out):
    audit = read(AUDIT)
    suites = suite_definitions()
    reports = []
    originals = {}
    for audited in audit["reports"]:
        entry, raw = report_entry(audited["report"], suites, audited)
        reports.append(entry)
        originals[audited["report"]] = raw
    if set(suites) - set(originals):
        raise ValueError("A declared instruction suite has no source-audit entry")
    assembly_map = read(ASSEMBLY_MAP)
    assembly = read(ASSEMBLY_VALIDATION)
    inputs = inputs_inventory(assembly_map)
    contexts = native_contexts()
    functions = function_links(assembly_map, {x["original_report"]["path"]: x["original_report"]["sha256"] for x in reports})
    if functions["unmapped_public_functions"] or functions["public_function_count"] != assembly["mapped_public_functions"]:
        raise ValueError("Public function link inventory differs from the original assembly receipt")
    supplements = [report_entry(p, {})[0] for p in EXTRA_REPORTS if (ROOT / p).is_file()]
    client = read("build/pwrgoal/native-preview/client-validation.json")
    natural = {family: compact(originals[f"build/pwrgoal/{family}/validation.json"]["independent_mame"], "independent_mame", [])
               for family in ("front-ball", "official-contact")}
    summary = {
        "kind": "recorded_M16_results_not_new_execution",
        "generated_from_original_reports": True,
        "tests_or_captures_rerun_by_generator": False,
        "original_instruction_cases_added_by_generator": 0,
        "instruction_suites": len(suites),
        "original_instruction_comparison_cases_recorded": sum(originals[p][s["count_field"]] for p, s in suites.items()),
        "source_audited_report_count": len(reports),
        "core_C_modules": len(list((ROOT / "logic").glob("recovered_*.c"))),
        "assembly_recorded": {k: assembly[k] for k in ("mapped_records", "public_functions", "mapped_public_functions", "unique_instructions", "unique_opcode_bytes", "table_references", "reviewed_block_to_c_links")},
        "assembly_catalog_audit_limitation": "The separately retained catalog-audit is an earlier 289-record /166-function M15 preflight, not a fresh independent 302-record M16 audit.",
        "native_host_recorded": {k: originals["build/pwrgoal/native-preview/validation.json"][k] for k in ("passed", "host_scenarios", "passed_host_scenarios", "advanced_ticks", "scope", "not_verified")},
        "M16_targeted_host_recorded": {k: originals["build/pwrgoal/m16-host/validation.json"][k] for k in ("passed", "checks", "advance_calls", "advanced_ticks", "original_instruction_cases_added", "scope", "not_run", "limits")},
        "client_recorded": {"passed": client["passed"], "checks": len(client["checks"]), "api_requests": client["api_requests"], "audio_preview_requests": client["audio_preview_requests"], "method": client["method"], "browser_engine_executed": client["browser_engine_executed"], "audio_playback_verified": client["audio_playback_verified"], "limitations": client["limitations"]},
        "M16_natural_capture_attestations": natural,
        "bounded_official_searches_recorded": bounded_official_searches(),
        "independent_official_738a_natural_capture_established": False,
        "next_boundaries": contexts["terminal_boundaries"],
        "selected_inputs": inputs["totals"],
        "full_original_reports_and_raw_captures_included": False,
        "meaning": "These are recorded scoped results whose original hashes and source bindings are retained. A fresh hash check or regenerated asset does not rerun or expand these execution results.",
    }
    for name, value in (("inputs.json", inputs), ("contexts.json", contexts),
                        ("functions.json", functions), ("summary.json", summary)):
        output(out / name, value)
    index = {
        "kind": "compact_archival_evidence_index",
        "generation": {"tool": "tools/build_resume_evidence.py", "tool_sha256": sha(Path(__file__)),
                       "tests_rerun": False, "captures_rerun": False,
                       "work_performed": "Read original JSON, retain identities/contracts/counts, compare recorded source hashes, inventory selected inputs; no game execution."},
        "original_source_audit": identity(AUDIT, True),
        "program": {"path": PROGRAM, "sha256": assembly_map["program_sha256"], "size_bytes": 1048576, "included": False,
                    "provision": "Recreate from the separately supplied matching pwrgoal ROM set."},
        "policy": {"full_original_reports_included": False, "raw_capture_series_included": False,
                   "small_original_assembly_receipts_and_map_included": True,
                   "reports_at_original_paths_replaced_with_stubs": False,
                   "historical_pass_is_not_a_new_pass": True},
        "reports": reports, "additional_evidence": supplements,
        "companions": [{"path": p.name, "sha256": sha(p), "size_bytes": p.stat().st_size}
                       for p in sorted(out.glob("*.json")) if p.name in
                       ("inputs.json", "contexts.json", "functions.json", "summary.json")],
        "limitations": [
            "A digest identifies the original full proof bytes; it cannot recreate or re-execute omitted raw evidence.",
            "Recorded source bindings are complete for all reports in the original source audit. Other input/artifact bindings are retained where recorded, without implying those old assets or captures are included.",
            "Fresh ROM/opcode/source checks by explicit compact-evidence assembly mode must be labelled separately from historical execution attestations.",
            "All 26 native checkpoint descriptions are retained, but only four exact binary/snapshot pairs. Unknown incoming D6 remains unknown; native sequence/table are not unrestricted original registers.",
        ],
    }
    output(out / "index.json", index)
    return {"generated": str(out), "source_audited_reports": len(reports), "instruction_suites": len(suites),
            "recorded_instruction_cases": summary["original_instruction_comparison_cases_recorded"],
            "public_function_links": functions["public_function_count"], "selected_input_bytes": inputs["totals"]["bytes"],
            "ledger_bytes": sum((out / name).stat().st_size for name in ("index.json", "summary.json", "inputs.json", "contexts.json", "functions.json")),
            "tests_rerun": False}


COMPANIONS = ("inputs.json", "contexts.json", "functions.json", "summary.json")


def project_path(value):
    path = Path(value)
    path = path.resolve() if path.is_absolute() else (ROOT / path).resolve()
    return path.relative_to(ROOT).as_posix()


def load_ledger(out):
    index = json.loads((out / "index.json").read_text())
    for item in index["companions"]:
        path = out / item["path"]
        if not path.is_file() or sha(path) != item["sha256"]:
            raise ValueError("Changed/missing ledger companion: " + item["path"])
    return index, {name: json.loads((out / name).read_text()) for name in COMPANIONS}


def selected_suites(index):
    if "active_instruction_suites" in index:
        return {x["suite"]: copy.deepcopy(x) for x in index["active_instruction_suites"]}
    result = {}
    for report in index["reports"]:
        counts = report["counts"]
        if "suite" not in counts:
            continue
        name = counts["suite"]
        if name in result:
            raise ValueError("Duplicate original instruction suite: " + name)
        result[name] = {"suite": name, "report": report["original_report"]["path"],
                        "report_sha256": report["original_report"]["sha256"],
                        "count_field": counts["count_field"],
                        "cases": counts["original_instruction_cases"]}
    return result


def validate_suite_selection(index):
    reports = {r["original_report"]["path"]: r for r in index["reports"]}
    result = selected_suites(index)
    for name, item in result.items():
        report = reports.get(item["report"])
        if report is None or report["original_report"]["sha256"] != item["report_sha256"]:
            raise ValueError("Suite does not select an available exact report: " + name)
        count = item["cases"]
        if isinstance(count, bool) or not isinstance(count, int) or count < 0:
            raise ValueError("Suite count must be a nonnegative integer: " + name)
        if report["counts"].get(item["count_field"]) != count:
            raise ValueError("Suite count differs from recorded report field: " + name)
    return result


def refresh_report_sources(index):
    total = Counter()
    sources = set()
    for group in ("reports", "additional_evidence", "superseded_reports"):
        for report in index.get(group, []):
            bindings = report.get("source_sha256", {})
            checked = check_bindings(bindings)
            report["current_source_binding_status"] = checked
            report["execution_evidence_status"] = (
                "recorded_attestation_sources_changed_or_missing" if checked["changed"] or checked["missing"]
                else "recorded_attestation_sources_match")
            report["original_execution_repeated_by_ledger_update"] = False
            if group == "reports":
                total.update({key: checked[key] for key in ("matched", "changed", "missing")})
                total["reports_with_changed_or_missing_sources"] += bool(checked["changed"] or checked["missing"])
                sources.update(bindings)
    return {"unique_source_paths": len(sources), **dict(total),
            "meaning": "Current file identity only. Even matching historical sources do not constitute a newly run execution test."}


def input_entry(path, category, purpose):
    path = project_path(path)
    p = ROOT / path
    if not p.is_file():
        raise FileNotFoundError("Selected small input is missing: " + path)
    return {"path": path, "sha256": sha(p), "bytes": p.stat().st_size,
            "purpose": purpose, "category": category}


def refresh_inputs(inputs, updates):
    entries = {x["path"]: x for x in inputs["inputs"]}
    requested = {x["path"]: x for x in updates}
    # Existing immutable seed/checkpoint bytes are never silently recaptured.
    mutable = {"routine_map_source", "export_template", "natural_capture_recipe", "extraction_recipe"}
    for path, entry in list(entries.items()):
        p = ROOT / path
        if not p.is_file():
            raise FileNotFoundError("Retained selected input is missing: " + path)
        if sha(p) == entry["sha256"] and p.stat().st_size == entry["bytes"]:
            continue
        explicit_current_report = (entry["category"] == "current_original_report" and
                                   requested.get(path, {}).get("category") == "current_original_report")
        if entry["category"] not in mutable and not explicit_current_report:
            raise ValueError("An immutable selected input changed: " + path)
        entries[path] = input_entry(path, entry["category"], entry["purpose"])
        entries[path]["previous_selected_sha256"] = entry["sha256"]
    entries.update(requested)
    totals = Counter()
    for entry in entries.values():
        totals[entry["category"]] += entry["bytes"]
    inputs["inputs"] = sorted(entries.values(), key=lambda x: x["path"])
    inputs["totals"] = {"files": len(entries), "bytes": sum(totals.values()),
                        "bytes_by_category": dict(sorted(totals.items()))}


def current_native_contexts(run_path, selected, historical):
    """Read a NEW native run; unknown physical registers are never inferred."""
    run_path = project_path(run_path)
    run = read(run_path)
    source_status = check_bindings(run["source_sha256"])
    if source_status["changed"] or source_status["missing"]:
        raise ValueError("New native run source bindings are no longer current: " + run_path)
    base = Path(run_path).parent
    chosen = set(selected)
    available = {x["name"] for x in run["checkpoints"]}
    if not chosen or chosen - available:
        raise ValueError("Select existing native checkpoint names explicitly")
    checkpoints, terminal, additions, scopes = [], [], [], set()
    for checkpoint in run["checkpoints"]:
        name = checkpoint["name"]
        snapshot_path = (base / (name + "-snapshot.json")).as_posix()
        ram_path = (base / (name + "-workram.bin")).as_posix()
        record = copy.deepcopy(checkpoint)
        record["original_inputs"] = []
        for path in (snapshot_path, ram_path):
            leaf = Path(path).name
            expected = run["sha256"][leaf]
            p = ROOT / path
            if p.is_file():
                if sha(p) != expected:
                    raise ValueError("Native checkpoint differs from its manifest: " + path)
                ident = identity(path, name in chosen)
            elif name in chosen or path == snapshot_path:
                raise FileNotFoundError("Native context input is missing: " + path)
            else:
                ident = {"path": path, "sha256": expected, "included": False}
            record["original_inputs"].append(ident)
            if name in chosen:
                additions.append(input_entry(path, "current_native_boundary",
                    "Exact selected native continuation state from the separately identified current run; not an original MAME CPU dump."))
        snapshot = read(snapshot_path)
        scopes.add(snapshot.get("native_context_scope", "Native host context only"))
        goals = snapshot.get("native_fixture_goal_context", [])
        record["active_native_goal_contexts"] = [x for x in goals if x.get("active")]
        near = snapshot.get("native_fixture_near_context", [])
        record["active_native_near_contexts"] = [x for x in near if x.get("active")]
        record["native_foul_context"] = snapshot.get("native_fixture_foul_context")
        record["native_official_context"] = snapshot.get("native_fixture_official_context")
        checkpoints.append(record)
        entry = snapshot.get("external_entry", 0)
        if name not in chosen or not entry:
            continue
        actor_address = snapshot.get("team", {}).get("external_actor", 0)
        actor_hex = hex(actor_address) if isinstance(actor_address, int) else actor_address
        actor = next((x for x in goals if x.get("actor") == actor_hex), None)
        terminal.append({"checkpoint": name, "completed_updates": snapshot["tick"],
                         "entry": hex(entry) if isinstance(entry, int) else entry,
                         "external_actor": actor_hex, "score": snapshot.get("score"),
                         "actor_context": actor,
                         "actor_context_is_active_goal": bool(actor and actor.get("active")),
                         "active_native_near_contexts": [x for x in near if x.get("active")],
                         "native_foul_context": snapshot.get("native_fixture_foul_context"),
                         "external_actor_public_state": next((x for x in snapshot.get("roster", [])
                             if x.get("address") == actor_address), None),
                         "external_component": snapshot.get("external_component"),
                         "register_scope": "Only recorded native adapters are retained. Inactive goal data is historical, not current input CPU state. Near D7 and foul D/A retain explicit known-bit masks. The foul stack contains only task-owned relative bytes; no physical A7 or outer scheduler stack is invented. No other task's register is inferred."})
    result = {"kind": "compact_current_native_checkpoint_contexts",
              "original_run_manifest": identity(run_path),
              "original_MAME_evidence": False, "original_instruction_cases_added": 0,
              "scope": run.get("scope"), "context_contract": run.get("context_contract"),
              "native_context_scopes": sorted(scopes), "source_sha256": run["source_sha256"],
              "current_source_binding_status": source_status,
              "program_sha256": run["program_sha256"],
              "selected_binary_checkpoint_names": list(selected),
              "checkpoints": checkpoints, "terminal_boundaries": terminal,
              "terminal_freeze_recorded": run.get("terminal_freeze"),
              "reproduce_new_current_native_capture": run.get("reproduce"),
              "historical_context_documents": historical,
              "generation_reran_native_game": False,
              "limitation": "Checkpoint metadata and explicitly selected RAM/snapshot pairs only; native execution is not an independent original-machine capture."}
    return result, additions


def update(out, args):
    """Import only explicit new reports, retaining all prior compact identities."""
    index, documents = load_ledger(out)
    initial_index = sha(out / "index.json")
    summary = documents["summary.json"]
    index.setdefault("initial_recorded_baseline", {
        "index_sha256": initial_index,
        "instruction_suites": summary["instruction_suites"],
        "original_instruction_comparison_cases_recorded": summary["original_instruction_comparison_cases_recorded"],
        "report_count": len(index["reports"])})
    suites = selected_suites(index)
    definitions = {}
    for value in args.suite:
        name, rest = value.split("=", 1)
        path, field = rest.rsplit(":", 1)
        path = project_path(path)
        if not name or not field or path in definitions:
            raise ValueError("Use one explicit NAME=PATH:COUNT_FIELD per instruction suite")
        definitions[path] = {"suite": name, "count_field": field}
    reports = {x["original_report"]["path"]: x for x in index["reports"]}
    imported, superseded = [], index.setdefault("superseded_reports", [])
    known_versions = {(x["original_report"]["path"], x["original_report"]["sha256"]) for x in superseded}
    explicit_report_paths = {project_path(x) for x in args.report} | set(definitions)
    for path in sorted(explicit_report_paths):
        previous = reports.get(path)
        definition = definitions.get(path)
        existing_suite = next((x for x in suites.values() if x["report"] == path), None)
        if definition is None and existing_suite:
            definition = {"suite": existing_suite["suite"], "count_field": existing_suite["count_field"]}
        entry, raw = report_entry(path, {path: definition} if definition else {})
        positive = any(raw.get(key) is True for key in ("passed", "all_checks_passed")) or raw.get("status") in ("pass", "passed")
        negative = any(raw.get(key) is False for key in ("passed", "all_checks_passed"))
        if not positive or negative or raw.get("quick_development_run") or raw.get("development_only"):
            raise ValueError("New report has no explicit complete passing status: " + path)
        checked = entry["current_source_binding_status"]
        if not entry["source_sha256"] or checked["changed"] or checked["missing"]:
            raise ValueError("New report must bind its actual current source bytes: " + path)
        if definition:
            count = raw[definition["count_field"]]
            if isinstance(count, bool) or not isinstance(count, int) or count < 0:
                raise ValueError("New instruction count must be a nonnegative integer: " + path)
            suites[definition["suite"]] = {"suite": definition["suite"], "report": path,
                "report_sha256": entry["original_report"]["sha256"],
                "count_field": definition["count_field"], "cases": count}
        if previous and previous["original_report"]["sha256"] != entry["original_report"]["sha256"]:
            key = (path, previous["original_report"]["sha256"])
            if key not in known_versions:
                old = copy.deepcopy(previous)
                old["selected_for_instruction_case_total"] = False
                superseded.append(old)
                known_versions.add(key)
        if previous is None or previous["original_report"]["sha256"] != entry["original_report"]["sha256"]:
            entry["imported_for_milestone"] = args.milestone
            imported.append(entry["original_report"])
            reports[path] = entry
    index["reports"] = sorted(reports.values(), key=lambda x: x["original_report"]["path"])
    index["active_instruction_suites"] = sorted(suites.values(), key=lambda x: x["suite"])
    suites = validate_suite_selection(index)
    for report in index["reports"]:
        report["selected_for_instruction_case_total"] = any(
            x["report"] == report["original_report"]["path"] and x["report_sha256"] == report["original_report"]["sha256"]
            for x in suites.values())
    binding_summary = refresh_report_sources(index)
    historical = documents["contexts.json"].get("historical_context_documents", [])
    if args.baseline:
        directory = ROOT / project_path(args.baseline)
        baseline = {"directory": directory.relative_to(ROOT).as_posix(),
                    "documents": [identity((directory / name).relative_to(ROOT).as_posix(), True)
                                  for name in ("index.json", *COMPANIONS)]}
        index["immutable_baseline"] = baseline
        context_ident = next(x for x in baseline["documents"] if x["path"].endswith("/contexts.json"))
        if context_ident not in historical:
            historical.append(context_ident)
    additions = []
    if args.native_run:
        documents["contexts.json"], additions = current_native_contexts(args.native_run, args.checkpoint, historical)
    elif historical:
        documents["contexts.json"]["historical_context_documents"] = historical
    for spec in args.input:
        category, path = spec.split("=", 1)
        additions.append(input_entry(path, category, "Explicitly selected small reproducible input for the current milestone."))
    # A selected current report can be replaced only through an explicit new
    # report/input selection. Historical seed/checkpoint bytes remain immutable.
    for previous_input in documents["inputs.json"]["inputs"]:
        if previous_input["category"] == "current_original_report" and previous_input["path"] in explicit_report_paths:
            additions.append(input_entry(previous_input["path"], "current_original_report",
                                         "Complete original bytes of the explicitly imported current report; previous report identity remains archived."))
    if args.assembly_map:
        map_path = project_path(args.assembly_map)
        assembly_map = read(map_path)
        functions = function_links(assembly_map, {p: x["original_report"]["sha256"] for p, x in reports.items()}, map_path, True)
        if functions["unmapped_public_functions"]:
            raise ValueError("Public functions are missing assembly links")
        documents["functions.json"] = functions
        additions.extend(input_entry(p, "routine_map_source", "Reviewed ROM/C range and boundary source for the current assembly catalogue.")
                         for p in assembly_map["loaded_maps"])
        if args.assembly_validation:
            receipt = read(project_path(args.assembly_validation))
            if not receipt.get("passed") or receipt.get("mapped_public_functions") != functions["public_function_count"]:
                raise ValueError("Current assembly receipt does not match the mapped public functions")
            summary["assembly_recorded"] = {k: receipt[k] for k in (
                "mapped_records", "public_functions", "mapped_public_functions", "unique_instructions",
                "unique_opcode_bytes", "table_references", "reviewed_block_to_c_links")}
            summary["assembly_check_scope"] = "ROM/C/opcode mapping checked by the assembly exporter; execution equivalence was not rerun by that export. Receipt identity is outside this index to avoid a circular evidence hash."
    refresh_inputs(documents["inputs.json"], additions)
    selected_inputs = {x["path"]: x for x in documents["inputs.json"]["inputs"]}
    omitted_generated_paths = set()
    for group in ("reports", "additional_evidence", "superseded_reports"):
        for report in index.get(group, []):
            recorded = {d["source"]: d for d in report["current_source_binding_status"]["details"]}
            omitted = []
            for path, digest in report.get("source_sha256", {}).items():
                if path in GENERATED_REVIEW_INPUTS and path not in selected_inputs:
                    observed = recorded[path]
                    omitted.append({"path": path, "original_recorded_sha256": digest,
                        "kind": "generated_asset_output_listed_as_source_by_original_reviewer",
                        "delivery": "intentionally_not_selected_in_source_bundle",
                        "observed_at_ledger_update_sha256": observed["current_sha256"],
                        "observed_at_ledger_update_status": observed["status"],
                        "rebuild_steps": GENERATED_REVIEW_INPUTS[path],
                        "meaning": "Recorded identity is preserved. Absence in the small bundle is not a current hash match or a new passing asset review. If present, its current bytes must still match the recorded current snapshot."})
                    omitted_generated_paths.add(path)
            report["intentionally_omitted_generated_bindings"] = sorted(omitted, key=lambda x: x["path"])
    for group in ("reports", "superseded_reports"):
        for report in index.get(group, []):
            if report.get("imported_for_milestone"):
                original = report["original_report"]
                selected = selected_inputs.get(original["path"], {})
                original["included"] = selected.get("sha256") == original["sha256"]
    current_original_reports = [r["original_report"] for r in index["reports"]
                                if r.get("imported_for_milestone") and r["original_report"].get("included")]
    summary.update({"kind": "incrementally_maintained_recorded_evidence", "milestone": args.milestone,
                    "generated_from_original_reports": False,
                    "instruction_suites": len(suites),
                    "original_instruction_comparison_cases_recorded": sum(x["cases"] for x in suites.values()),
                    "active_report_attestations": len(reports), "superseded_report_attestations": len(superseded),
                    "source_audited_report_count": index["initial_recorded_baseline"]["report_count"],
                    "current_source_binding_summary": binding_summary,
                    "core_C_modules": len(list((ROOT / "logic").glob("recovered_*.c"))),
                    "next_boundaries": documents["contexts.json"]["terminal_boundaries"],
                    "current_boundaries": documents["contexts.json"]["terminal_boundaries"],
                    "current_milestone_reports": [{"original_report": r["original_report"],
                        "status_recorded": r["status_recorded"],
                        "counts": {k: v for k, v in r["counts"].items() if isinstance(v, (str, int, float, bool))},
                        "scope": r.get("scope", {})}
                        for r in index["reports"] if r.get("imported_for_milestone") == args.milestone],
                    "selected_inputs": documents["inputs.json"]["totals"],
                    "small_current_original_reports_included": current_original_reports,
                    "generated_review_inputs_intentionally_not_selected": sorted(omitted_generated_paths),
                    "tests_or_captures_rerun_by_generator": False, "original_instruction_cases_added_by_generator": 0,
                    "counting_contract": "One selected exact report per named instruction suite; earlier versions and native/asset/client checks add no instruction cases. Historical cases are retained, not repeated."})
    index["kind"] = "incremental_compact_archival_evidence_index"
    index["generation"] = {"tool": "tools/build_resume_evidence.py", "tool_sha256": sha(Path(__file__)),
                           "tests_rerun": False, "captures_rerun": False,
                           "work_performed": "Refresh existing compact attestations and explicitly supplied new report identities; no historical raw reports are required and no game execution is performed."}
    if imported:
        index.setdefault("update_history", []).append({"milestone": args.milestone,
            "previous_index_sha256": initial_index, "imported_original_reports": imported,
            "instruction_suites_after": len(suites), "selected_instruction_cases_after": sum(x["cases"] for x in suites.values()),
            "tests_executed_by_update": False})
    index["policy"].update({"historical_source_hashes_rewritten": False,
        "different_historical_source_versions_allowed": True,
        "verification_checks_recorded_current_source_snapshot": True,
        "case_total_counts_one_selected_report_per_suite": True,
        "complete_historical_raw_execution_reports_included": False,
        "selected_small_current_original_reports_included": current_original_reports,
        "selected_current_reports_are_unshortened_original_bytes": True,
        "explicit_generated_review_inputs_may_be_absent": sorted(omitted_generated_paths),
        "absent_generated_artifact_is_not_a_current_hash_match": True})
    for name, value in documents.items():
        output(out / name, value)
    index["companions"] = [{"path": name, "sha256": sha(out / name), "size_bytes": (out / name).stat().st_size}
                           for name in sorted(COMPANIONS)]
    output(out / "index.json", index)
    return {"updated": str(out), "new_report_identities_imported": len(imported),
            "active_report_attestations": len(reports), "superseded_report_attestations": len(superseded),
            "instruction_suites": len(suites), "selected_instruction_cases": sum(x["cases"] for x in suites.values()),
            "current_source_binding_summary": binding_summary,
            "selected_inputs": documents["inputs.json"]["totals"],
            "tests_rerun": False, "historical_proof_revalidated": False}


def verify(out):
    """Verify integrity, including honest stale bindings, without rerunning tests."""
    errors = []
    try:
        index, documents = load_ledger(out)
    except (ValueError, FileNotFoundError) as error:
        return {"check": "read_only_compact_ledger_integrity", "passed": False, "errors": [str(error)],
                "original_execution_suites_rerun": False, "historical_proof_revalidated": False}
    if index["generation"]["tool_sha256"] != sha(Path(__file__)):
        errors.append("Evidence generator differs from recorded generation source")
    sources, stale_reports, omitted_observations = set(), 0, []
    selected_paths = {x["path"] for x in documents["inputs.json"]["inputs"]}
    for group in ("reports", "additional_evidence", "superseded_reports"):
        for report in index.get(group, []):
            checked = check_bindings(report.get("source_sha256", {}))
            recorded = report.get("current_source_binding_status", {})
            previous = {x["source"]: x for x in recorded.get("details", [])}
            omission_policy = {x["path"]: x for x in report.get("intentionally_omitted_generated_bindings", [])}
            for actual in checked["details"]:
                path = actual["source"]
                policy = omission_policy.get(path, {})
                omitted = (path in GENERATED_REVIEW_INPUTS and path not in selected_paths and
                           policy.get("delivery") == "intentionally_not_selected_in_source_bundle" and
                           policy.get("original_recorded_sha256") == actual["recorded_sha256"] and
                           path in index.get("policy", {}).get("explicit_generated_review_inputs_may_be_absent", []))
                if actual["current_sha256"] is None and omitted:
                    omitted_observations.append({"report": report["original_report"]["path"],
                        "path": path, "availability": "intentionally_omitted_generated_output",
                        "original_recorded_sha256": actual["recorded_sha256"],
                        "observed_at_ledger_update_sha256": policy.get("observed_at_ledger_update_sha256"),
                        "observed_at_ledger_update_status": policy.get("observed_at_ledger_update_status"),
                        "current_hash_checked": False, "current_hash_match": None})
                elif actual != previous.get(path):
                    errors.append("Current source snapshot changed after ledger update: " + report["original_report"]["path"] + " :: " + path)
            if group == "reports":
                sources.update(report.get("source_sha256", {}))
                stale_reports += bool(recorded.get("changed") or recorded.get("missing"))
    inputs = documents["inputs.json"]
    for item in inputs["inputs"]:
        p = ROOT / item["path"]
        if not p.is_file() or p.stat().st_size != item["bytes"] or sha(p) != item["sha256"]:
            errors.append("Changed/missing selected input: " + item["path"])
    for item in index.get("immutable_baseline", {}).get("documents", []):
        p = ROOT / item["path"]
        if not p.is_file() or sha(p) != item["sha256"]:
            errors.append("Changed/missing historical baseline: " + item["path"])
    # Only the historical M16 boundary contract requires unknown D6. New
    # checkpoints may legitimately carry a different actor/knownness status.
    contexts = documents["contexts.json"]
    if "current_source_binding_status" in contexts:
        current = check_bindings(contexts.get("source_sha256", {}))
        if current["details"] != contexts["current_source_binding_status"]["details"]:
            errors.append("Current native context source snapshot changed after capture/import")
    old_contexts = [contexts] if contexts.get("kind") == "compact_native_M16_checkpoint_contexts" else []
    for item in contexts.get("historical_context_documents", []):
        p = ROOT / item["path"]
        if p.is_file() and sha(p) == item["sha256"]:
            previous = json.loads(p.read_text())
            if previous.get("kind") == "compact_native_M16_checkpoint_contexts":
                old_contexts.append(previous)
        else:
            errors.append("Changed/missing archived native contexts: " + item["path"])
    for old in old_contexts:
        if any(x["actor_context"]["live_d6_known"] is not False for x in old["terminal_boundaries"]):
            errors.append("Historical M16 unknown incoming D6 was incorrectly reclassified")
    functions = documents["functions.json"]
    mapping = functions.get("mapping_source")
    if mapping:
        p = ROOT / mapping["path"]
        if not p.is_file() or map_projection(json.loads(p.read_text())) != mapping["projection_sha256"]:
            errors.append("Current structural assembly mapping changed after ledger update")
        for item in functions["loaded_map_sources"]:
            if not (ROOT / item["path"]).is_file() or sha(ROOT / item["path"]) != item["sha256"]:
                errors.append("Changed/missing current routine-map source: " + item["path"])
        for record in functions["records"]:
            p = ROOT / record["c_source"]
            if not p.is_file() or sha(p) != record["c_source_sha256"]:
                errors.append("Current assembly C binding changed: " + record["id"])
    try:
        suites = validate_suite_selection(index)
        if len(suites) != documents["summary.json"]["instruction_suites"] or sum(x["cases"] for x in suites.values()) != documents["summary.json"]["original_instruction_comparison_cases_recorded"]:
            errors.append("Selected instruction suites do not match the summary total")
    except ValueError as error:
        errors.append(str(error))
    rom = ROOT / PROGRAM
    rom_status = "not present; supply separately" if not rom.is_file() else "match" if sha(rom) == index["program"]["sha256"] else "changed"
    if rom_status == "changed":
        errors.append("Present program ROM has the wrong identity")
    return {"check": "read_only_compact_ledger_integrity", "passed": not errors,
            "source_files_checked": sum((ROOT / path).is_file() for path in sources),
            "source_binding_paths_known": len(sources),
            "historical_reports_with_changed_or_missing_sources": stale_reports,
            "intentionally_absent_generated_artifact_paths": sorted({x["path"] for x in omitted_observations}),
            "omitted_generated_artifact_bindings": omitted_observations,
            "selected_input_files_checked": len(inputs["inputs"]), "program_identity": rom_status,
            "errors": sorted(set(errors)), "original_execution_suites_rerun": False,
            "historical_proof_revalidated": False,
            "meaning": "Pass means ledger/input/current-source-snapshot integrity. Stale historical execution attestations remain explicitly stale."}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "evidence")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--verify", action="store_true", help="Verify ledger/input/current-source-snapshot integrity only")
    mode.add_argument("--bootstrap-legacy", action="store_true", help="One-time M16 import requiring the complete old raw workspace")
    mode.add_argument("--update", action="store_true", help="Default: update the existing ledger without historical raw reports")
    parser.add_argument("--milestone", default="M19")
    parser.add_argument("--report", action="append", default=[], help="Import one actually produced current passing report")
    parser.add_argument("--suite", action="append", default=[], metavar="NAME=PATH:FIELD", help="Import/select an actual instruction suite; replace that suite's previous case count")
    parser.add_argument("--assembly-map", help="Refresh current ROM/C links from a separately generated compact catalogue")
    parser.add_argument("--assembly-validation", help="Read current catalogue counts; does not add execution cases")
    parser.add_argument("--baseline", help="Preserved five-file evidence directory for the immutable previous milestone")
    parser.add_argument("--native-run", help="New native manifest whose checkpoint contexts are to be retained")
    parser.add_argument("--checkpoint", action="append", default=[], help="Explicit small native RAM/snapshot pair to retain")
    parser.add_argument("--input", action="append", default=[], metavar="CATEGORY=PATH", help="Explicit additional small input")
    args = parser.parse_args()
    if args.assembly_validation and not args.assembly_map:
        parser.error("--assembly-validation requires --assembly-map")
    if args.checkpoint and not args.native_run:
        parser.error("--checkpoint requires --native-run")
    result = verify(args.out) if args.verify else build(args.out) if args.bootstrap_legacy else update(args.out, args)
    print(json.dumps(result, indent=2))
    return 0 if result.get("passed", True) else 1


if __name__ == "__main__":
    raise SystemExit(main())
