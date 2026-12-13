#!/usr/bin/env python3
"""Make an explicitly archival, small M16 evidence ledger from the full workspace.

No emulator, native game, image test or old validation suite is executed here.
The original reports keep their identities; this tool does not write substitutes
at their paths.  On the small distribution, use --verify to check the retained
ledger, source bindings and selected input bytes, without the omitted history.
"""
from __future__ import annotations

import argparse
import ast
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
                                           "build/pwrgoal/m16-host/next-scorer-assembly/")))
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


def function_links(assembly_map, report_hashes):
    records = []
    for record in assembly_map["records"]:
        keep = {k: v for k, v in record.items() if k not in
                ("instruction_addresses", "edges", "flow_notes", "assembly_file", "assembly_sha256")}
        keep["original_validation_report_sha256"] = report_hashes[record["validation_report"]]
        keep["original_assembly_listing"] = {
            "path": "build/pwrgoal/assembly/" + record["assembly_file"],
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
    return {"kind": "compact_original_ROM_to_C_evidence_links",
            "original_global_map": identity(ASSEMBLY_MAP, True),
            "program_sha256": assembly_map["program_sha256"],
            "scope": "All original records, opcode ranges/hashes, tables, C source hashes, external boundaries and reviewed block links are retained. Redundant decoded instruction-address and edge arrays are omitted. An address or disassembly alone is not an execution proof.",
            "records": records, "public_function_links": links,
            "public_function_count": len(public), "unmapped_public_functions": unmapped,
            "loaded_map_sources": [identity(p, True) for p in assembly_map["loaded_maps"]],
            "original_caveat": assembly_map["caveat"]}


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


def verify(out):
    """Read-only ledger/source/input verification; deliberately no full proof pass."""
    index = json.loads((out / "index.json").read_text())
    errors = []
    if index["generation"]["tool_sha256"] != sha(Path(__file__)):
        errors.append("Evidence generator differs from recorded generation source")
    for companion in index["companions"]:
        p = out / companion["path"]
        if not p.is_file() or sha(p) != companion["sha256"]:
            errors.append("Changed/missing ledger companion: " + companion["path"])
    bindings = {}
    for report in index["reports"]:
        for path, value in report["source_sha256"].items():
            if path in bindings and bindings[path] != value:
                errors.append("Conflicting historical source binding: " + path)
            bindings[path] = value
    checked = check_bindings(bindings)
    errors.extend(x["status"] + " source: " + x["source"] for x in checked["details"] if x["status"] != "match")
    inputs = json.loads((out / "inputs.json").read_text())
    for entry in inputs["inputs"]:
        p = ROOT / entry["path"]
        if not p.is_file() or p.stat().st_size != entry["bytes"] or sha(p) != entry["sha256"]:
            errors.append("Changed/missing selected input: " + entry["path"])
    contexts = json.loads((out / "contexts.json").read_text())
    if any(x["actor_context"]["live_d6_known"] is not False for x in contexts["terminal_boundaries"]):
        errors.append("Unknown incoming D6 was incorrectly reclassified")
    rom = ROOT / PROGRAM
    rom_status = "not present; supply separately" if not rom.is_file() else "match" if sha(rom) == index["program"]["sha256"] else "changed"
    if rom_status == "changed":
        errors.append("Present program ROM has the wrong identity")
    result = {"check": "read_only_compact_ledger_integrity", "passed": not errors,
              "source_files_checked": len(bindings), "selected_input_files_checked": len(inputs["inputs"]),
              "program_identity": rom_status, "errors": errors,
              "original_execution_suites_rerun": False, "historical_proof_revalidated": False}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "evidence")
    parser.add_argument("--verify", action="store_true", help="Verify only the existing small ledger, source and selected input hashes")
    args = parser.parse_args()
    result = verify(args.out) if args.verify else build(args.out)
    print(json.dumps(result, indent=2))
    return 0 if result.get("passed", True) else 1


if __name__ == "__main__":
    raise SystemExit(main())
