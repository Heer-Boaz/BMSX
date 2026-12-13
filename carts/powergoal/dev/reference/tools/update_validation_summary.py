#!/usr/bin/env python3
"""Refresh the existing consolidated evidence with the current milestone reports.

Earlier ROM/decoder/scenario evidence is preserved from the existing summary.
This command aggregates saved results; it does not rerun their tests.
"""
import hashlib
import json
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit
from installation_evidence import verified_installation_sources

ROOT=Path(__file__).resolve().parents[1]

def read(name):
    return json.loads((ROOT/name).read_text())

class Links(HTMLParser):
    def __init__(self):
        super().__init__();self.urls=[]
    def handle_starttag(self,tag,attrs):
        for key,value in attrs:
            if key in ('href','src') and value:self.urls.append(value)

def main():
    data=read('build/validation-summary.json')
    data['date']='2026-12-05'
    data['unit_tests']=read('build/unit-test-validation.json')
    assert data['unit_tests']['successful']
    installation=read('build/installation-validation.json')
    assert installation['passed'] is True
    verified_installation_sources(ROOT, installation)
    data['dependency_installation']={
        'entrypoint':'scripts/install_requirements.sh',
        'implementation':'scripts/install_requirements.py',
        'documentation':'docs/installation.md',
        'full_profile_platform':'Debian 13 x86_64, including Debian 13 under WSL',
        'tool_installation_outside_project':True,
        'github_cli_or_account_required':False,
        'download_manifests':['reference/tools/requirements-tools.json','reference/tools/requirements-mame.json'],
        'python_hash_lock':'requirements-analysis.lock.txt',
        'report':'build/installation-validation.json',
        'validation':installation,
        'validation_scope':'Retained M14 installation experiment, verified against its exact archived native smoke inputs. Installer/manifests remain unchanged. M16 recovered the lost workspace from the saved M15 ZIP and restored only the needed pinned analysis tools. No clean full installation or fresh restore of the final M16 package was performed.',
        'tool_source_verification':read('reference/tools/tool-download-validation.json'),
        'MAME_source_verification':read('reference/tools/mame-source-verification.json'),
        'original_instruction_cases_added':0}
    suites={
      'input_logic_validation':('build/pwrgoal/logic/recovered-input-validation.json','cases_passed'),
      'gameplay_logic_validation':('build/pwrgoal/gameplay/validation.json','total_cases_passed'),
      'animation_logic_validation':('build/pwrgoal/animations/original-instruction-validation.json','cases_passed'),
      'player_logic_validation':('build/pwrgoal/player-control/validation.json','total_cases_passed'),
      'ball_control_logic_validation':('build/pwrgoal/ball-control/validation.json','total_cases_passed'),
      'geometry_logic_validation':('build/pwrgoal/ball-control/geometry-validation.json','cases_passed'),
      'walk_animation_logic_validation':('build/pwrgoal/walk-animations/original-instruction-validation.json','cases_passed'),
      'sound_command_logic_validation':('build/pwrgoal/sound-commands/validation.json','total_original_routine_calls'),
      'contact_logic_validation':('build/pwrgoal/contact/validation.json','total_cases_passed'),
      'field_logic_validation':('build/pwrgoal/field/validation.json','total_cases_passed'),
      'keeper_logic_validation':('build/pwrgoal/keeper/validation.json','total_cases_passed'),
      'keeper_animation_logic_validation':('build/pwrgoal/keeper-animations/original-instruction-validation.json','cases_passed'),
      'ball_launch_logic_validation':('build/pwrgoal/ball-launch/validation.json','total_cases_passed'),
      'keeper_release_logic_validation':('build/pwrgoal/keeper/release-validation.json','total_cases_passed'),
      'match_logic_validation':('build/pwrgoal/match/validation.json','total_cases_passed'),
      'announcement_logic_validation':('build/pwrgoal/announcement/validation.json','total_cases_passed'),
      'presentation_fade_logic_validation':('build/pwrgoal/presentation/original-instruction-validation.json','cases_passed'),
      'presentation_palette_logic_validation':('build/pwrgoal/presentation/palette-instruction-validation.json','cases_passed'),
      'selection_logic_validation':('build/pwrgoal/selection/validation.json','total_cases_passed'),
      'ai_logic_validation':('build/pwrgoal/ai/validation.json','total_cases_passed'),
      'ai_support_logic_validation':('build/pwrgoal/ai-support/validation.json','total_cases_passed'),
      'ai_actions_logic_validation':('build/pwrgoal/ai-actions/validation.json','total_cases_passed'),
      'ai_animation_logic_validation':('build/pwrgoal/ai-animations/original-instruction-validation.json','cases_passed'),
      'aerial_logic_validation':('build/pwrgoal/aerial/validation.json','total_cases_passed'),
      'ground_action_logic_validation':('build/pwrgoal/ground-action/validation.json','total_cases_passed'),
      'keeper_deflect_logic_validation':('build/pwrgoal/keeper-deflect/validation.json','total_cases_passed'),
      'player_reaction_logic_validation':('build/pwrgoal/player-reaction/validation.json','total_cases_passed'),
      'keeper_reaction_logic_validation':('build/pwrgoal/keeper-reaction/validation.json','total_cases_passed'),
      'contact_action_logic_validation':('build/pwrgoal/contact-action/validation.json','total_cases_passed'),
      'keeper_jump_logic_validation':('build/pwrgoal/keeper-jump/validation.json','total_cases_passed'),
      'keeper_approach_logic_validation':('build/pwrgoal/keeper-approach/validation.json','total_cases_passed'),
      'restart_logic_validation':('build/pwrgoal/restart/validation.json','total_cases'),
      'high_ball_logic_validation':('build/pwrgoal/high-ball/validation.json','total_cases_passed'),
      'goal_actor_logic_validation':('build/pwrgoal/goal-actor/validation.json','total_cases_passed'),
      'goal_result_logic_validation':('build/pwrgoal/goal-result/validation.json','total_cases_passed'),
      'camera_logic_validation':('build/pwrgoal/camera/validation.json','total_cases_passed'),
      'keeper_state6_logic_validation':('build/pwrgoal/keeper-state6/validation.json','total_cases_passed'),
      'keeper_route_logic_validation':('build/pwrgoal/keeper-route/validation.json','cases'),
      'field_action_logic_validation':('build/pwrgoal/field-action/validation.json','total_cases_passed'),
      'front_ball_logic_validation':('build/pwrgoal/front-ball/validation.json','total_cases_passed'),
      'official_contact_logic_validation':('build/pwrgoal/official-contact/validation.json','total_cases_passed'),
      'keeper_lofted_caller_logic_validation':('build/pwrgoal/keeper/lofted-caller-validation.json','original_instruction_cases'),
      'team_host_original_arithmetic_validation':('build/pwrgoal/team-host/validation.json','original_instruction_cases'),
    }
    total=0
    for key,(filename,countkey) in suites.items():
        report=read(filename)
        # Older suites expose their checks individually instead of a top flag.
        if 'passed' in report:assert report['passed'] is True,filename
        if 'all_checks_passed' in report:assert report['all_checks_passed'] is True,filename
        if 'status' in report:assert report['status']=='passed',filename
        total+=report[countkey];data[key]={**report,'report':filename}
    data['total_original_instruction_comparison_cases']=total
    data['original_instruction_suite_count']=len(suites)
    host=read('build/pwrgoal/native-preview/validation.json')
    client=read('build/pwrgoal/native-preview/client-validation.json')
    assert host['passed'] and client['passed']
    canvas_review=read('build/pwrgoal/native-preview/canvas-review.json')
    assert canvas_review['reviewed']
    assert canvas_review['image_count']==len(client['images'])
    assert len(canvas_review['images'])==canvas_review['image_count']
    for reviewed in canvas_review['images']:
        current=client['images'][reviewed['scene']]
        assert reviewed['file']==current['file']
        assert reviewed['sha256']==current['sha256']==hashlib.sha256((ROOT/current['file']).read_bytes()).hexdigest()
        assert reviewed['visually_inspected']
    legacy=data['native_integration']
    if 'previous_ball_replay' in legacy:legacy=legacy['previous_ball_replay']
    data['native_integration']={
      'compiled_core':sorted(p.stem for p in (ROOT/'logic').glob('recovered_*.c')),
      'command':'python3 scripts/play_pilot.py','host':'preview/native_demo.c',
      'match_host':'preview/match_host.inc',
      'team_host':'preview/team_host.inc',
      'team_goal_host':'preview/team_goal_host.inc',
      'team_camera_host':'preview/team_camera_host.inc',
      'original_cpu_emulation_used':False,
      'scope':'Five native exercises and35 recovered C modules. M16 retains complete M15 RAM prefixes at4277/5088. Neutral official738a starts4278, spins through4318, flies4319..4334 (height72), lands4335, registers70e0 at4546 and resumes6fa8/normal4552 in the same slot. A second actual goal5483 reaches scorer10296 at412ec8 after5526 complete updates. Held8 front action31810 starts5089, claims5103, holds5104, shoots5108 with sound69 and speed65, and resumes its actual nested AI caller at5126. Later official71ea runs7549..7807 (peakheight462) and returns7808; goal8659 reaches scorer10118 at412ec8 after8741 complete updates. Original keeper/goal/result/camera/second-kickoff prefixes and skips remain supported. Standing front actions preserve the known/unknown D6 contract; untracked incoming D7 is semantically unused, whereas jumping defines D6/D7 itself. Unknown attempts may retain earlier-slot RAM writes without incrementing the complete-update counter; further requests freeze persistent state. Original projection/cache and height changes drive logic; the full-field fixedLOD2 display and waveform auditions remain presentation boundaries. Other rules/actions, supershots, cold camera startup, complete scheduler/F3 rendering and the full audio engine remain open.',
      'previous_ball_replay':legacy,
      'host_integration_validation':{
        'report':'build/pwrgoal/native-preview/validation.json',
        **{key:host[key] for key in ['passed','host_scenarios','passed_host_scenarios','original_68020_equivalence_cases_added','advanced_ticks','observed_states','observed_sound_ids','scope','not_verified','sources_and_inputs_unchanged_during_run']},
        'observed_player_graphic_ids_count':len(host['observed_player_graphic_ids']),
        'cases':host['cases']},
      'client_validation':{'report':'build/pwrgoal/native-preview/client-validation.json',
        **{key:client[key] for key in ['passed','method','browser_engine_executed','audio_playback_verified','checks','api_requests','audio_preview_requests','image_assets_loaded','limitations']},
        'canvas_review':canvas_review}
    }
    data['native_integration']['team_scenarios']={
        'report':'build/pwrgoal/team-host/validation.json',
        'integration_timelines':read('build/pwrgoal/team-host/validation.json')['integration_timelines'],
        'integration_checks':read('build/pwrgoal/team-host/validation.json')['integration_checks']}
    m16_host=read('build/pwrgoal/m16-host/validation.json')
    assert m16_host['passed'] and m16_host['original_instruction_cases_added']==0
    data['native_integration']['M16_targeted_integration']={
        'report':'build/pwrgoal/m16-host/validation.json', 'validation':m16_host,
        'scope':'Targeted public-API front-ball/official integration, preserved RAM prefixes, exact callback and release timing, real caller returns, batch/step equivalence, active-action resets and persistent terminal freeze. No added original-instruction cases.'}
    data['native_integration']['historical_M15_targeted_integration']={
        'report':'reference/native-m15-boundaries/original-reports/build/pwrgoal/m15-host/validation.json',
        'source_inventory':'reference/native-m15-boundaries/source-inventory.json',
        'scope':'Exact M15 reports, tested sources, atlas inputs and captures are retained; they are not current-source tests of M16.'}
    atlas=read('build/pwrgoal/walk-animations/atlases/atlases.json')
    data['ordinary_player_animation_assets']={
      'pose_entries':atlas['pose_entries'],'distinct_graphic_ids':atlas['distinct_graphic_ids'],
      'families':list(atlas['families']),
      'manifest':'build/pwrgoal/walk-animations/atlases/atlases.json',
      'packing_validation':read('build/pwrgoal/walk-animations/atlases/packing-validation.json'),
      'runtime_validation':read('build/pwrgoal/walk-animations/runtime-validation/validation.json'),
      'limits':'Visible ordinary walking checked in one actual controlled sequence. Other atlas families have original record/timing evidence and player yield tests, not complete visible MAME-cycle verification. Fixed export palette. One ball image, not its complete animation.'}
    keeper_atlas=read('build/pwrgoal/keeper-animations/atlases/atlases.json')
    data['keeper_and_receive_animation_assets']={
      'distinct_graphic_ids':keeper_atlas['distinct_graphic_ids'],
      'rendered_images':keeper_atlas['rendered_images'],
      'render_words':list(keeper_atlas['render_variants']),
      'manifest':'build/pwrgoal/keeper-animations/atlases/atlases.json',
      'packing_validation':read('build/pwrgoal/keeper-animations/atlases/packing-validation.json'),
      'runtime_validation':read('build/pwrgoal/keeper-animations/runtime-validation/validation.json'),
      'release_runtime_validation':read('build/pwrgoal/keeper-animations/release-runtime-validation/validation.json'),
      'catch_queue_validation':read('build/pwrgoal/keeper-animations/queue-capture-validation.json'),
      'gallery_validation':read('build/pwrgoal/keeper-animations/gallery-validation.json'),
      'state6_sequence_validation':read('build/pwrgoal/keeper-animations/state6-sequence-validation.json'),
      'scope':'Original keeper sequence interpreters, held-ball overlay, throw/kick poses, player receive poses, deflect20800/getup20ec8, dive-catch20312/getup-with-ball20d2c and carry families. The selectors preserve original byte/word arithmetic, actual EC literals, team-dependent words and E6/F6 sequence writes. Ground-shadow3d5 has an independent channel from the held ball. Full visible40-update throw checked against original queues and23884 RGB pixels with the complete named HUD rectangle excluded; earlier29-update airborne action has13144 exact RGB pixels. M9 keeper-reaction core has separate complete dive/catch/deflect/getup/carry proof and239 natural MAME intervals, including all original graphic requests. M10 adds ordinary/directed21514 jump tables21f74/21f80/21f8c/21fac and private selectorbindings;32,369 original-instruction cases and79 natural MAME intervals cover both jump endings. M11 links the approach1e364 families to32 selector/40 render-call gallery checks and two98-interval natural replays, including29 overlay-before-body intervals and the draw-free held handoff; these reuse existing atlas pixels. M13 adds state6 selector21098, state10 goal-reaction poses2232..2249 and liveA3 opponent requests, with complete84/639-interval natural sequences and retained raw request order. Gallery and canvas checks do not claim new visible F3 pixel equality. Fixed export palette.'}

    match_atlas=read('build/pwrgoal/match-animations/atlases/atlases.json')
    data['match_animation_assets']={
      'kickoff_distinct_graphic_ids':match_atlas['kickoff_distinct_graphic_ids'],
      'ordinary_support_graphic_ids':match_atlas['ordinary_support_graphic_ids'],
      'rendered_images':match_atlas['rendered_images'],
      'render_words':list(match_atlas['render_variants']),
      'manifest':'build/pwrgoal/match-animations/atlases/atlases.json',
      'packing_validation':read('build/pwrgoal/match-animations/atlases/packing-validation.json'),
      'scope':match_atlas['scope']}
    ai_atlas=read('build/pwrgoal/ai-animations/atlases/atlases.json')
    data['ai_animation_assets']={
      'distinct_graphic_ids':ai_atlas['distinct_graphic_ids'],
      'rendered_images':ai_atlas['rendered_images'],
      'render_words':list(ai_atlas['render_variants']),
      'manifest':'build/pwrgoal/ai-animations/atlases/atlases.json',
      'packing_validation':read('build/pwrgoal/ai-animations/atlases/packing-validation.json'),
      'gallery_validation':read('build/pwrgoal/ai-animations/gallery-validation.json'),
      'sequence_validation':read('build/pwrgoal/ai-animations/sequence-validation.json'),
      'restart_sequence_validation':read('build/pwrgoal/ai-animations/restart-sequence-validation.json'),
      'high_ball_sequence_validation':read('build/pwrgoal/ai-animations/high-ball-sequence-validation.json'),
      'goal_sequence_validation':read('build/pwrgoal/ai-animations/goal-sequence-validation.json'),
      'gallery_visual_review_report':'build/pwrgoal/ai-animations/m16-gallery-review.json',
      'packing_receipt_scope':'Original six atlas pages and22750 crops; separate M15 field-action and M16 front-ball/official receipts prove their extensions and preservation of the old records. Historical packing receipts are not relabelled as covering new crops.',
      'field_action_extension':{
        'metadata':'build/pwrgoal/field-action/animations.json',
        'gallery':'build/pwrgoal/field-action/gallery.html',
        'packing_validation':read('build/pwrgoal/field-action/animation-validation.json'),
        'visual_review':read('build/pwrgoal/field-action/visual-review.json'),
        'new_graphic_ids':54, 'new_render_variants':324,
        'tested_manifest':'reference/native-m15-boundaries/original-inputs/build/pwrgoal/ai-animations/atlases/atlases.json',
        'scope':'Original32924 selector with literal six LOD bases, eight direction words, three poses, six renderwords and independent shadow. Static gallery inventory; runtime timing is proven by core and capture evidence.'},
      'goal_slide_images':'build/pwrgoal/ai-animations/goal-slide-images.json',
      'scope':ai_atlas['scope']}
    data['ai_animation_assets']['M16_extensions']={}
    for family in ('front-ball','official-contact'):
        prefix='build/pwrgoal/'+family+'/'
        data['ai_animation_assets']['M16_extensions'][family]={
            'metadata':prefix+'animations.json', 'gallery':prefix+'gallery.html',
            'packing_validation':read(prefix+'animation-validation.json'),
            'asset_checks':read(prefix+'asset-review-validation.json'),
            'visual_review':read(prefix+'visual-review.json')}
    data['assembly_source_map']={
      'viewer':'build/pwrgoal/assembly/index.html',
      'map':'build/pwrgoal/assembly/routine-map.json',
      'listings':'build/pwrgoal/assembly/powergoal-recovered.asm',
      'validation':read('build/pwrgoal/assembly/validation.json'),
      'independent_catalog_audit':read('build/pwrgoal/assembly/catalog-audit.json'),
      'viewer_validation':read('build/pwrgoal/assembly/viewer-validation.json'),
      'source_hash_audit':read('build/pwrgoal/assembly/source-hash-audit.json')}
    assert data['assembly_source_map']['validation']['passed']
    assert not data['assembly_source_map']['validation']['unmapped_public_functions']
    assert data['assembly_source_map']['independent_catalog_audit']['passed']
    assert data['assembly_source_map']['independent_catalog_audit']['current_mame_byte_receipt']
    viewer=data['assembly_source_map']['viewer_validation']
    assert viewer['passed']
    assert viewer['generated_html_sha256']==hashlib.sha256((ROOT/viewer['generated_html']).read_bytes()).hexdigest()
    assert viewer['viewer_template_sha256']==hashlib.sha256((ROOT/'tools/assembly_viewer.html').read_bytes()).hexdigest()
    freshness=data['assembly_source_map']['source_hash_audit']
    assert freshness['audit_completed'] and freshness['all_recorded_source_hashes_current']
    assert freshness['all_reports_have_source_hashes']
    data['field_mame_validation']=read('build/pwrgoal/field/mame-validation.json')
    data['keeper_ball_task_pause_validation']=read('build/pwrgoal/contact/scheduler-pause.json')
    assert data['keeper_ball_task_pause_validation']['passed']
    match=read('build/pwrgoal/match/validation.json')
    data['keeper_ball_task_resume_validation']=match['scheduler_resume_evidence']
    data['keeper_reminder_sound_evidence']=match['keeper_reminder_sound_evidence']
    assert data['keeper_ball_task_resume_validation']['passed']
    assert data['keeper_reminder_sound_evidence']['passed']
    data['goal_original_task_order']=read('build/pwrgoal/goal-order/validation.json')
    data['historical_M12_native_boundary_reproduction']=read('reference/native-m12-boundaries/reproduction-validation.json')
    assert data['goal_original_task_order']['passed'] and data['historical_M12_native_boundary_reproduction']['passed']
    data['status']='Partial native game reconstruction with 35 C modules and a byte-verified original assembly/C/evidence map. M16 adds standing/jumping front-ball entries 31810/31818/319ce/319d6 and official contact 71ea/738a with complete timed spin/flight/landing/getup/paired-image branches, live-register semantics, sound requests, genuine callbacks and same-update returns. Three complete natural front-ball captures cover 130 intervals and a natural official 71ea capture covers 266 intervals/115 actual queue requests. Neutral native execution now reaches scorer 10296 after 5526 complete updates with score 0-2; held input 8 reaches scorer 10118 after 8741 with score 0-1. Earlier exact prefixes, automatic goal/result/camera/second kickoff and registered skips remain verified. Counts describe tested contracts, not game completion. Other rules/actions, supershots, complete F3 rendering and the audio engine remain open. The compact package retains the ROM, assets, all captures/dumps, code, original assembly, proof/history, installer and self-contained continuation information. Necessary M15 workspace recovery is recorded separately from targeted M16 validation; no clean full installation or fresh restore of the final M16 archive is claimed.'
    data['milestone']='M16: front-ball standing/jumping actions, official contact/recovery, precise original assembly/caller/register links, extended native play and complete resumable package'
    data['transfer']={
      'format':'Lossless compact ZIP with direct readable sources and stdlib restore bootstrap',
      'documentation':'docs/compact-transfer.md',
      'packager':'tools/package_compact.py',
      'restore_source':'tools/restore_compact.py',
      'validator':'scripts/validate_compact_transfer.py',
      'original_capture_files_omitted':0,
      'fresh_final_archive_restore_performed_this_milestone':False,
      'full_installation_rerun_this_milestone':False,
      'necessary_startup_M15_recovery':'reference/transfer-m15/workspace-restoration.json',
      'minimal_analysis_tool_recovery':'reference/tools/m16-tool-recovery.json',
      'validation_scope':'The saved M15 package was necessarily restored when scratch was empty. M16 checks current source/capture/asset manifests and packaging integrity; unchanged lossless restoration machinery is not subjected to another final-archive clean-restore experiment.',
      'historical_full_restore_receipt':'reference/transfer-m14/restore-validation.json',
      'final_archive_receipt':'Delivered separately as powergoal-pakketcontrole.json; final archive size/hash cannot be embedded recursively in the archived summary'}
    # Source HTML templates are rendered by generators; their relative URLs
    # belong to the generated location, so only delivered entry/output pages run.
    pages=[ROOT/'START-HIER.html',ROOT/'preview/index.html',*sorted((ROOT/'build').rglob('*.html'))]
    count=0;missing=[]
    for page in pages:
        parser=Links();parser.feed(page.read_text(errors='replace'))
        for value in parser.urls:
            url=urlsplit(value)
            if url.scheme or url.netloc or not url.path:continue
            filename=unquote(url.path)
            target=(ROOT/filename.lstrip('/') if filename.startswith('/') else page.parent/filename).resolve()
            count+=1
            if not target.exists():missing.append({'page':str(page.relative_to(ROOT)),'href':value})
    data['offline_html_links']={'html_pages':len(pages),'local_links_checked':count,'missing':missing,'passed':not missing,
      'root_relative_links_resolved_as_http_project_root':True,'source_templates_excluded':['powergoal/walk_gallery.html','powergoal/keeper_gallery.html']}
    assert not missing,missing
    (ROOT/'build/validation-summary.json').write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n')
    print(json.dumps({'total_original_instruction_cases':total,'unit_tests_passed':data['unit_tests']['passed'],
      'host_scenarios_passed':host['passed_host_scenarios'],'client_checks':len(client['checks']),'html':data['offline_html_links']},indent=2))

if __name__=='__main__':main()
