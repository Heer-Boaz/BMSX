"""Reviewed entry/contract catalogue for the reconstructed Power Goal code.

This is deliberately not automatic function discovery. A C coroutine can have
several original entries, and a host adapter need not have an original body.
``flow`` scopes permit only direct intraprocedural control-flow discovery;
calls stay explicit and are linked to other records when those are available.
All upper bounds are exclusive. Newer modules supply their own reviewed maps.
"""

PROGRAM_SHA256 = '3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d'


def legacy_catalog():
    records = []

    def add(module, function, title, flows=(), ranges=(), tables=(), report=None,
            groups=(), notes='', role='reconstructed', boundaries=(), aliases=()):
        records.append(dict(id=function, module=module, title=title,
            c_source=f'logic/recovered_{module}.c', c_function=function,
            aliases=list(aliases), flows=list(flows), ranges=list(ranges),
            tables=list(tables), validation_report=report,
            validation_groups=list(groups), notes=notes, role=role,
            boundaries=list(boundaries)))

    # Each tuple is (entry, lower code bound, upper code bound, optional stops).
    def f(entry, low, high, *stops):
        return dict(entry=entry, low=low, high=high, stops=list(stops))

    def t(start, length, meaning, width=2):
        return dict(start=start, end_exclusive=start+length, meaning=meaning, width=width)

    q15=t(0x208a,512,'256 gesigneerde Q15-cosinuswoorden')
    q14=t(0x228a,512,'256 gesigneerde Q14-cosinuswoorden')
    atan=t(0x2bcc2,513,'513 bytes van de originele octant-/hoeklookup',1)
    oldatan=t(0x4e66,65,'Oudere hoeklookup voor keepergeometrie',1)
    movement='build/pwrgoal/gameplay/validation.json'
    player='build/pwrgoal/player-control/validation.json'
    control='build/pwrgoal/ball-control/validation.json'
    contact='build/pwrgoal/contact/validation.json'
    keeper='build/pwrgoal/keeper/validation.json'
    release='build/pwrgoal/keeper/release-validation.json'
    match='build/pwrgoal/match/validation.json'
    announce='build/pwrgoal/announcement/validation.json'

    add('input','powergoal_sample_inputs','Inputpoorten en flankdetectie',
        [f(0x7ae,0x7a4,0x900)],report='build/pwrgoal/logic/recovered-input-validation.json',
        notes='De C-argumenten bevatten de vijf stabiele hardwarebytes. De lus die een stabiele hardwarelezing verkrijgt ligt buiten dit contract.')
    add('movement','powergoal_move_actor','Actorverplaatsing met Q15',
        [f(0x23448,0x23448,0x23500)],tables=[q15],report=movement,groups=['actor_move'])
    add('movement','powergoal_step_ball','Eén balstap: snelheid, hoogte, zwaartekracht en curve',
        [f(0x2ad4e,0x2ad4e,0x2adcc)],tables=[q14],report=movement,groups=['ball_step'])
    add('movement','powergoal_update_ball','Werkelijke balstap en elf voorspelde posities',
        [f(0x2ace4,0x2ace4,0x2ad4e)],tables=[q14],report=movement,groups=['ball_update'])
    add('animation','powergoal_run_animation_tick','Vaste loopreeks: fase, countdown en graphic-ID',
        ranges=[(0x1660c,0x1664a)],report='build/pwrgoal/animations/original-instruction-validation.json',
        boundaries=[dict(entry='0x1664a',meaning='Stop vóór de sprite-renderaanroep.')])
    add('geometry','powergoal_direction','Richtingshoek met oorspronkelijke octantlookup',
        [f(0x2bc3a,0x2bc3a,0x2bcc2)],tables=[atan],report='build/pwrgoal/ball-control/geometry-validation.json')
    add('geometry','powergoal_distance_direction','Afstand en richting',
        [f(0x2bc1c,0x2bc1c,0x2bc3a),f(0x200e,0x200e,0x208a)],tables=[atan,q15],report='build/pwrgoal/ball-control/geometry-validation.json')
    add('walk_animation','powergoal_walk_animation_tick','Loopsnelheid naar animatiefase en bezitsgeluid',
        ranges=[(0x17116,0x1716e)],report='build/pwrgoal/walk-animations/original-instruction-validation.json',
        notes='Interval na projectie/zichtbaarheid en vóór sprite submission; D5 is graphic-base en D6 de faselimiet.')

    add('player','powergoal_latch_player_inputs','Invoer naar geselecteerde actor kopiëren',ranges=[(0x2c1bc,0x2c1c0)],report=player,groups=['input_latch'])
    add('player','powergoal_decode_player_direction','Actieve lage richtingsbits naar hoek',
        ranges=[(0x14d14,0x14d2e)],tables=[t(0x14cf4,32,'16 oorspronkelijke richtingswoorden')],report=player,groups=['direction'],
        notes='MOVE.W ($28,A2),D0 leest vorige/huidige bytes als big-endian woord; ANDI.W #$f selecteert de huidige richtingsbits. Index D0.w*2 is essentieel.')
    add('player','powergoal_player_facing','Kijkrichting in stappen van acht bijstellen',
        [f(0x170b0,0x170b0,0x170dc)],report=player,groups=['facing'])
    add('player','powergoal_bound_field_player','Projectiepoort en veld-/doelgrenzen',
        [f(0x16f6e,0x16f6e,0x170ac)],report=player,groups=['field_movement'],
        notes='Gedeelde staart; aanroep4580 hoort bij de originele zichtbaarheidstest. De C-code behoudt diens benodigde berekeningen.')
    add('player','powergoal_move_field_player','Veldspeler verplaatsen en begrenzen',
        [f(0x16f38,0x16f38,0x170ac)],tables=[q14],report=player,groups=['field_movement'])
    add('player','powergoal_move_and_turn_player','Verplaatsen gevolgd door kijkrichting',
        ranges=[(0x16f30,0x16f38)],report=player,groups=['field_movement'],notes='Gedeelde subroutine16f38 en staart170b0 zijn afzonderlijk gekoppeld.')
    add('player','powergoal_update_player_speed','Versnellen, afremmen en Button3-snelheid',
        [f(0x14c4c,0x14c4c,0x14ca2),f(0x14ff8,0x14ff8,0x150a8)],report=player,groups=['speed'],
        boundaries=[dict(entry='0x14ca2',meaning='Bewegingspad'),dict(entry='0x14cd4',meaning='Stilstandpad'),dict(entry='0x52be',meaning='Effectallocatie wordt event.')])
    add('player','powergoal_player_shot_angle','Oorspronkelijke doelhoekcorrectie',
        [f(0x303ba,0x303ba,0x30460)],tables=[atan],report=player,groups=['shot_angle'])
    add('player','powergoal_player_launch_ground_shot','Bal plaatsen, schothoek en curve vrijgeven',
        [f(0x15a54,0x15a54,0x15af8)],report=player,groups=['controller_yield'],
        notes='Uitgefactorde oorspronkelijke15a54-body; voorbereiding en uitzwaaien behoren aan de caller.')
    add('player','powergoal_player_idle','Stilstandpose en oorspronkelijke idle-tellers',
        [f(0x14cd4,0x14cd4,0x14cf4),f(0x15510,0x15510,0x1561c),f(0x1556c,0x15510,0x1561c),f(0x155cc,0x15510,0x1561c)],
        report=player,groups=['idle_selection'],notes='Sprite- en yield-aanroepen zijn expliciete C-events/voortzettingen.')
    add('player','powergoal_player_tick','Menselijke speler: lopen, schot, omkeren en idle',
        [f(0x14bf0,0x14ba8,0x14cf4),f(0x14c44,0x14c44,0x14cf4),
         f(0x14d2e,0x14d2e,0x14f48),f(0x14e14,0x14d2e,0x14f48),
         f(0x15338,0x15338,0x15442),f(0x159d4,0x159d4,0x15af8),
         f(0x159ea,0x159d4,0x15af8),f(0x159f4,0x159d4,0x15af8),f(0x17322,0x17322,0x17368)],
        tables=[t(0x14c3e,6,'Drie relatieve actiedoelen'),t(0x14cf4,32,'Richtingstabel'),t(0x15af8,10,'Voorbereidingsduur, inclusief terminator'),t(0x15b02,14,'Uitzwaaiduur, inclusief terminator')],
        report=player,groups=['controller_yield'],role='coroutine',aliases=['powergoal_player_tick_to_dispatch'],
        notes='C bewaart een expliciete fase in plaats van de oorspronkelijke coroutine-stack. De variant_to_dispatch stopt bij14ba8/14bf0 om de selectie opnieuw te respecteren. Externe actiebranches worden als originele adressen teruggegeven, niet uitgevoerd.')

    add('ball_control','powergoal_claim_ball','Balbezit en bezitsgeschiedenis',
        [f(0x2b22a,0x2b22a,0x2b288),f(0x68c8,0x68c8,0x6910)],report=control,groups=['claim'])
    add('ball_control','powergoal_release_ball','Bezit vrijgeven wanneer actor eigenaar is',
        [f(0x2b288,0x2b288,0x2b2aa)],report=control,groups=['release'])
    add('ball_control','powergoal_ground_kick','Grondtrap met linker-/rechtercurve of recht',
        [f(0x2af96,0x2af96,0x2b004),f(0x2af9e,0x2af96,0x2b004),f(0x2afa6,0x2af96,0x2b004)],tables=[q14],report=control,groups=['ground_kick'])
    add('ball_control','powergoal_apply_ground_kick','Gedeelde grondtrapkern',
        [f(0x2afb4,0x2afb4,0x2b004)],tables=[q14],report=control,groups=['ground_kick_common'],notes='Deze ingang behoudt de curve en vraagt zelf geen geluid aan.')
    add('ball_control','powergoal_dribble_follow','Bal aan eigenaar laten volgen',
        [f(0x2ae20,0x2ae20,0x2af96)],tables=[q14],report=control,groups=['dribble_follow'],boundaries=[dict(entry='0x52be',meaning='Effectallocatie als event.')])
    add('ball_control','powergoal_collect_slow_ball','Balcontact onder het lage-snelheidscontract',
        [f(0x2aa74,0x2aa74,0x2ac0e)],report=control,groups=['slow_contact'],role='partial',
        notes='De getoonde oorspronkelijke contactroutine bevat ook snelle reacties. Deze C-functie heeft uitsluitend het expliciete contract ball.speed<=16. De volledige fielder-contactport staat in recovered_contact.c.')
    add('ball_control','powergoal_tick_ball_core','Baltaak: leeftijd, timers, dribbelen en integratie',
        [f(0x2a410,0x2a410,0x2a478)],tables=[q14],report=control,groups=['ball_frame_prefix'],role='partial',
        boundaries=[dict(entry='0x2a478',meaning='Vervolg na integratie'),dict(entry='0x2a4ec',meaning='Vroege uitgang naar relaties')])

    for fn,title,entry,end,groups in [
        ('powergoal_contact_fielder_ball','Balcontact met beide tien-spelerpools',0x2aa74,0x2ac0e,['entry_guards','ordinary_boundaries','special_ball_caller_byte','mixed_pool_state']),
        ('powergoal_contact_object_413ac8','Balcontact met apart object413ac8',0x2ac0e,0x2ace4,['object_413ac8_guards','object_413ac8_geometry','object_413ac8_callback_and_rebound']),
        ('powergoal_deflect_ball','Afbuiging: reistijd en verticale impuls',0x2b1b8,0x2b22a,['rebound_arithmetic']),
        ('powergoal_receive_ball_step','Ontvangst: stap en elf gelijke XYZ-samples',0x2adcc,0x2ae20,['receive_ball_step'])]:
        add('contact',fn,title,[f(entry,entry,end)],tables=[q14],report=contact,groups=groups,
            notes='Oorspronkelijke callback- en geluidsgrenzen blijven expliciete events. DIVU-foutadressen blijven zichtbaar waar het callercontract dat toelaat.')
    add('contact','powergoal_receive_player_tick','Snelle bal ontvangen en terug naar normale speler',
        [f(0x168d6,0x168d6,0x16994),f(0x16994,0x16994,0x16ac8)],report=contact,groups=['receive_continuation','external_reaction_priority'],role='coroutine',
        notes='Volgorde en tien updates van de gewone ontvangst zijn behouden. Andere pending reacties stoppen bij hun oorspronkelijke handler.')

    launch='build/pwrgoal/ball-launch/validation.json'
    add('ball_launch','powergoal_kick_to_distance','Afstandsgebonden balboog', [f(0x2b01e,0x2b01e,0x2b0f0)],tables=[q14],report=launch)
    add('ball_launch','powergoal_curved_kick_to_distance','Afstandsgebonden trap met curve',
        [f(0x2b004,0x2b004,0x2b0f0),f(0x2b00c,0x2b004,0x2b0f0)],tables=[q14],report='build/pwrgoal/ai-actions/validation.json',
        notes='De curve-ingangen springen voorbij het wissen van de curve in2b01e.')
    add('ball_launch','powergoal_throw_to_distance','Keeperworp met hoogtecorrectie', [f(0x2b0f0,0x2b0f0,0x2b1b8)],tables=[q14],report=launch)
    add('ball_launch','powergoal_release_target','Doelhoek en afstand voor hervatting/release',
        [f(0x30460,0x30460,0x30680)],tables=[q15,atan],report=launch)
    field='build/pwrgoal/field/validation.json'
    add('field','powergoal_field_boundaries','Doel, uitbal en veldgrenzen',
        [f(0x2b2aa,0x2b2aa,0x2b8ec),f(0x5514,0x5514,0x557c)],
        tables=[t(0x2b8ec,32,'Zestien netdieptes')],report=field,groups=['boundaries'],
        notes='Renderer, taakstart en match-wake verschijnen als geordende events. De caller moet40fc4a volgens het oorspronkelijke contract aanleveren.')
    add('field','powergoal_update_ball_relations','Actuele/voorspelde balgeometrie voor alle22 actors',
        [f(0x2b924,0x2b924,0x2bc1c)],tables=[q14,q15,atan],report=field,groups=['ball_relations'])
    add('field','powergoal_begin_goal_award','Score en persoonlijke doelpunten bijwerken',
        [f(0xc9ca,0xc9ca,0xca22),f(0xcc14,0xcc14,0xcc30)],report=field,groups=['goal_award_prefix'],role='partial',
        boundaries=[dict(entry='0xca22',meaning='Gewoon doelpuntvervolg'),dict(entry='0xcc30',meaning='Eigen-doelpuntvervolg')])

    add('keeper','powergoal_keeper_geometry','Oudere keepergeometrie met scratchbyte',
        [f(0x4ea8,0x4ea8,0x4ef4),f(0x4dce,0x4dce,0x4e66)],tables=[oldatan,q15],report=keeper,groups=['older_polar_geometry'])
    add('keeper','powergoal_keeper_target','Keeperpositie rond eigen doel',
        [f(0x22a86,0x22a86,0x22c1c)],tables=[q15,oldatan],report=keeper,groups=['goal_position_target'])
    add('keeper','powergoal_keeper_plan','Schot voorspellen en keeperreactie plannen',
        [f(0x22eea,0x22eea,0x23200),f(0x4ef4,0x4ef4,0x4f84),f(0x4f84,0x4f84,0x5000),f(0x23406,0x23406,0x23448)],
        tables=[q15,oldatan],report=keeper,groups=['planner_captured_input','planner_angles_height_curve','planner_jump_coverage','planner_seeded_states'],
        notes='Alle plannermodi blijven behouden; de volledige reactie is niet voor elke gekozen mode gereconstrueerd.')
    add('keeper','powergoal_keeper_lofted_plan','Hoge bal en terugberekende vlucht',
        [f(0x22c1c,0x22c1c,0x22eea),f(0x22de4,0x22c1c,0x22eea),f(0x22e5a,0x22c1c,0x22eea)],tables=[q15],report=release)
    add('keeper','powergoal_keeper_contact','Keepercontact en clearancegrenzen',
        [f(0x213aa,0x213aa,0x21530)],report=keeper,groups=['opponent_contact_rectangles','contact_guards_and_clearance_boundaries'])
    add('keeper','powergoal_keeper_release','Keeperworp en keepertrap vrijgeven',
        [f(0x1f978,0x1f978,0x1f9cc),f(0x1f9cc,0x1f9cc,0x1fa98)],report=release,
        notes='De oorspronkelijke callsites leveren geluid-stop/start, baltaak-resume en afstandsgebonden launch aan.')
    # Every explicitly supported continuation, including labels reached only
    # through an actor+de continuation write. Do not truncate a recovered
    # branch at an arbitrary neighbourhood border. The aerial draw body at
    #1c7e6 remains a real external boundary and is deliberately excluded.
    normal_entries=[0x1bf5c,0x1bf86,0x1bfa8,0x1c04c,0x1c06c,0x1c07c,
        0x1c09a,0x1c0c2,0x1c120,0x1c130,0x1c1ae,0x1c1be,0x1c23a,0x1c29c,
        0x1c2e6,0x1c366,0x1c370,0x1c3d4,0x1c43a,0x1c45a,0x1c4d8,
        0x1c54e,0x1c582,0x1c598,0x1c652,0x1c6ce,0x1c706,0x1c714,
        0x1c7ae,0x1c814,0x1c82a,0x1c89e,0x1c8ba,0x1c956,0x1c964,0x1ca34]
    return_entries=[0x1e18e,0x1e1a0,0x1e234,0x1e266,0x1e296,0x1e2d0,0x1e312]
    approach_entries=[0x1e364,0x1e384,0x1e3f6,0x1e40c,0x1e42a,
        0x1e48c,0x1e4a8,0x1e4c0,0x1e516,0x1e520,0x1e5ac,0x1e5f6]
    held_entries=[0x1e600,0x1e60a,0x1e66c,0x1e674,0x1e74c,0x1e760,
        0x1e7e0,0x1e7ea,0x1e86a,0x1e878,0x1e93c,0x1e9e8,0x1ea2a,
        0x1eab0,0x1eac2,0x1eb16,0x1eb5c,0x1ec00,0x1ec0e]
    kflows=([f(e,0x1bf5c,0x1cace,0x1c7e6) for e in normal_entries]
        +[f(e,0x1e18e,0x1e364) for e in return_entries]
        +[f(e,0x1e364,0x1e600) for e in approach_entries]
        +[f(e,0x1e600,0x1ec66) for e in held_entries]
        +[f(e,0x1cbd0,0x1cc36) for e in (0x1cbd0,0x1cbea)]
        +[f(e,0x1cd94,0x1cddc) for e in (0x1cd94,0x1cdb4,0x1cdc8)]
        +[f(e,0x1cace,0x1cbd0) for e in (0x1cace,0x1cb66,0x1cbbc)]
        +[f(e,0x1cc36,0x1ce90) for e in (0x1cc36,0x1cc52,0x1cc6e,0x1cc90,0x1cce6,0x1cddc,0x1ce02,0x1ce38,0x1ce72)]
        +[f(e,0x1ceb0,0x1cfc6) for e in (0x1ceb0,0x1cecc,0x1cee4,0x1cf08,0x1cf1a)]
        +[f(e,0x1cfc6,0x1d062) for e in (0x1cfc6,0x1cfd4,0x1d018,0x1d02a,0x1d032,0x1d04c,0x1d050)]
        +[f(e,0x1de34,0x1e006) for e in (0x1de34,0x1de46,0x1deaa,0x1deda,0x1df32,0x1df4a,0x1df94,0x1dfcc,0x1dfe4)])
    add('keeper','powergoal_keeper_continue','Ondersteunde keepervoortzettingen per yield',kflows,
        tables=[t(0x1e72c,32,'Acht paren hand-/baloffsets tijdens vasthouden'),t(0x1ce90,32,'Acht paren hand-/baloffsets tijdens duikvangst')],report=release,role='coroutine',
        boundaries=[dict(entry='0x1c7e6',meaning='Aerial projection/draw continuation is external.'),
                    dict(entry='0x1e006',meaning='State10 action body is external.'),
                    dict(entry='0x1ec66',meaning='Separate contextmode2 branch of the high-ball approach remains external.'),
                    dict(entry='0x1d062',meaning='Separate action following the recovered jump is external.')],
        notes='Alle expliciet ondersteunde ingangen en gedeelde staarten staan in de kaart; overige reactiegrenzen blijven extern. Dit overkoepelende record verwijst primair naar de vrijgavesuite; aanvullende scopes hebben hun eigen bewijsrecord. De lofted-caller heeft aanvullend bewijs in keeper/lofted-caller-validation.json. Caller-/afweer-/opstaan-/state9 heeft het gekoppelde record keeper_deflect.powergoal_keeper_continue en keeper-deflect/validation.json. Duikvangst/afweer1cc36, opstaan met bal en dragend teruglopen1cace hebben keeper_reaction.powergoal_keeper_continue en keeper-reaction/validation.json. Sprongafweer1cfc6, selector21514 en beide eindtakken hebben keeper_jump.powergoal_keeper_continue en keeper-jump/validation.json. Hoge-balbenadering1e364, normale claim,29 opvangtekeningen en echte RTS1e5fe naar de volgende held-dispatch hebben keeper_approach.powergoal_keeper_continue en keeper-approach/validation.json. De offsettabel1ce90..1ceb0 is DATA. De aangrenzende opcode-read op2285c bij duikteller30 staat in de keeper-reactionkaart afzonderlijk beschreven. Een losse resume op1dff4 wordt niet aangeboden: de interne staart gebruikt levendeD0 uit de voorafgaande geometriecall.')
    add('keeper','powergoal_keeper_tick','Keeperdispatch naar oorspronkelijke continuation',
        [f(0x1be9a,0x1be9a,0x1bece)],report=keeper,groups=['bounded_keeper_continuations','continuous_ground_shot'],role='partial',
        notes='De indirecte dispatcher kiest actor+de/e2/e4. Ondersteunde voortzettingen zijn afzonderlijk gekoppeld; buitenste projectie/scheduler hoort bij de host.')

    ka='build/pwrgoal/keeper-animations/original-instruction-validation.json'
    for fn,title,a,b in [
        ('powergoal_keeper_animation_tick','Keeperreeks met richtingsvariant',0x228e2,0x22996),
        ('powergoal_keeper_animation_plain_tick','Keeperreeks met expliciete pose',0x22996,0x22a2e),
        ('powergoal_keeper_ball_overlay','Baloverlay met richtingsvariant',0x22a2e,0x22a5c),
        ('powergoal_keeper_ball_plain_overlay','Baloverlay bij expliciete pose',0x22a5c,0x22a86)]:
        add('keeper_animation',fn,title,ranges=[(a,b)],report=ka,notes='Aanroep31a0 wordt een render-event. Tekenen gebruikt de oude frame-index vóór het aftellen.')
    add('keeper_animation','powergoal_keeper_select_animation','Keeperbody- en balreeksen kiezen',
        [f(0x20ab8,0x20ab8,0x20b6a),f(0x20b6a,0x20b6a,0x20c1c),f(0x20c1c,0x20c1c,0x20cce),f(0x20cce,0x20cce,0x20d80),f(0x1fd42,0x1fd42,0x2002a),f(0x2002a,0x2002a,0x20300),f(0x20800,0x20800,0x20a78),f(0x20ec8,0x20ec8,0x20fbc),f(0x20312,0x20312,0x207c0),f(0x20d2c,0x20d2c,0x20ec8),f(0x21098,0x21098,0x21360)],
        ranges=[(0x1fd54,0x2000a),(0x2003c,0x202f2),(0x20828,0x20a78),(0x2032a,0x207c0),(0x21098,0x21360)],
        tables=[t(0x2000a,32,'Acht worpselectordoelen',4),t(0x202f2,32,'Acht trapselectordoelen',4),
                t(0x21b04,0x390,'Worp-/trapbodyreeksen: countdown/graphic-paren'),t(0x2235c,0xe0,'Lage reactie- en vasthoudreeksen'),t(0x225d0,0x120,'Losse baloverlayreeksen'),
                t(0x20a78,32,'Afweerselectordoelen voor de eerste richtingsgroep',4),t(0x20a98,32,'Afweerselectordoelen voor de tweede richtingsgroep',4),
                t(0x21fcc,0x258,'Duikvangst- en afweerbodyreeksen: countdown/graphic-paren'),t(0x22284,0x40,'Vier oorspronkelijke herstelreeksen'),
                t(0x207c0,32,'Duikvangstselectordoelen voor eerste richtingsgroep',4),t(0x207e0,32,'Duikvangstselectordoelen voor tweede richtingsgroep',4),
                t(0x22224,0x60,'Vier oorspronkelijke opstaanreeksen met bal'),t(0x226f8,0x88,'Opstaan- en duikvangstbaloverlays'),
                t(0x219b4,0x84,'Drie oorspronkelijke terugloopreeksen met bal'),t(0x22780,20,'Baloverlay tijdens dragen en teruglopen'),
                t(0x21360,32,'Acht state6-contactselectordoelen',4),t(0x22528,0xa8,'Zes state6-contactbodyreeksen'),t(0x22794,0x48,'Zes state6-baloverlayreeksen')],report=ka,
        notes='De indirecte richtingsdoelen zijn handmatig geverifieerd en de bodies staan expliciet in de kaart. Afweerselector20800 schrijft+ec met ADD.B/LSR.W, gebruikt de lage drie indexbits en behoudt de oorspronkelijke f1-signbranch. Herstelselector20ec8 schrijft alleen+e6; de bestaande baloverlaypointer+f6 blijft ongewijzigd. Duikvangstselector20312 gebruikt het bestaande+ec-indexwoord en f1-teken, schrijft de daadwerkelijke richtingliteral naar+ec en kiest beide+e6/+f6-reeksen. Opstaanselector20d2c kiest eveneens body en baloverlay; de tests controleren hun geordende writes en complete geïnitialiseerde reeksen.')

    add('match','powergoal_match_score_draw','Scorecijfers naar oorspronkelijke tilemaprecords',
        [f(0x2c6fe,0x2c6fe,0x2c7a0)],tables=[t(0x2ca38,40,'Tien cijferrecordpointers',4),t(0x2ca60,200,'Score0..99 naar twee cijferbytes',1)],report=match,groups=['score_vram_preparation'])
    add('match','powergoal_match_formation_position','Aftrapformatie en eerste balbezitter',
        [f(0x2d662,0x2d662,0x2d760)],tables=[t(0x2f340,43*8,'Twee formatiepointers per team',4)],report=match,groups=['formation_position_and_ball_claim'])
    add('match','powergoal_match_inspect_replay','Replaymarkeringen inspecteren',
        [f(0x14604,0x14604,0x14664),f(0x14690,0x14690,0x1469a)],report=match,groups=['replay_marker_inspection','replay_marker_original_capture'],role='partial',
        notes='Het replayafspelen blijft extern; alleen inspectie, markerwijzigingen en de wait-keuze zijn vertaald.')
    add('match','powergoal_match_resume','Doelpunt, eigen doelpunt en originele skiproute',
        [f(0xca22,0xca22,0xcc02),f(0xcc30,0xcc30,0xcd60),f(0xc904,0xc904,0xc9ca),
         f(0xc636,0xc636,0xc818),f(0xc5fc,0xc5fc,0xc636),f(0xcdc4,0xcdc4,0xce30),f(0x8256,0x8256,0x829a)],
        report=match,groups=['goal_coroutine','own_goal_coroutine','registered_goal_skip','replay_wait_to_restart'],role='coroutine',
        notes='Readinessvelden, callbackacceptatie, taakstarts en presentatiewerk zijn expliciete grenzen. Een event betekent niet dat de ontvangende taak al voltooid is.')
    add('match','powergoal_match_goal_begin','Native voortzetting initialiseren na scoretoekenning',
        report=match,role='host-adapter',notes='Host-state initializer met oorspronkelijke ingangen ca22/cc30; geen één-op-één originele subroutinebody.')
    add('match','powergoal_match_request_goal_skip','Geregistreerde skipcallback accepteren',
        report=match,groups=['registered_goal_skip'],role='host-adapter',
        notes='De host bewaart callbackregistratie. Bij acceptatie wordt de originele continuation c636 gekozen; de body staat bij match_resume.')
    add('match','powergoal_match_kickoff_prepare','Aftrapontvanger en geometrie voorbereiden',
        ranges=[(0x10754,0x107a4)],report=match,groups=['kickoff_target_geometry'])
    add('match','powergoal_match_kickoff_register','Action14 registreert echte aftrapcallback',
        ranges=[(0x106be,0x106f8)],report=match,groups=['kickoff_callback_registration'],role='partial')
    add('match','powergoal_match_dispatch_reaction','Hoogste pending reactie kiezen',
        [f(0x168d6,0x168d6,0x1696c),f(0x55e0,0x55e0,0x5640)],report=match,groups=['reaction_dispatch_to_real_handler'],role='partial',
        notes='Stopt vóór de daadwerkelijk gekozen handler. De actiontabel is een apart ROM-datablok.',tables=[t(0x5590,0x50,'Oorspronkelijke actionhandlerpointers',4)])
    add('match','powergoal_match_player_reset','Spelerreset en reactiecallbackregistratie',
        [f(0x14ba8,0x14ba8,0x14bf4)],report=match,groups=['player_reset_after_restart'],role='partial')
    add('match','powergoal_match_kickoff_begin','Native aftrapcontinuation initialiseren',
        report=match,role='host-adapter',notes='Native state voor reeds bereikte callback10748; daadwerkelijke ROM-code staat bij kickoff_tick.')
    add('match','powergoal_match_kickoff_tick','Aftrapposes, geluid52 en balrelease',
        [f(0x10748,0x10748,0x10824)],report=match,groups=['kickoff_pose_release_sequence'],role='coroutine',
        notes='39 draw-updates en een veertigste resetgrens. Camera/spritequeue worden als oorspronkelijke render-events doorgegeven.')
    add('match','powergoal_match_keeper_possession','Matchstate5 eindigt de matchtaak',
        ranges=[(0xd3f2,0xd3f6)],report=match,groups=['keeper_matchstate5'],notes='Dispatcher557c kiest state5; de keeper verzorgt het vervolg.')

    sound='build/pwrgoal/sound-commands/validation.json'
    for fn,title,a,b in [
        ('powergoal_sound_reset_link','Soundlink resetten',0x17b0,0x17d8),
        ('powergoal_sound_start','Sound-ID starten met alle guards',0x1886,0x189c),
        ('powergoal_sound_start_inner','Sounddispatch na eerste guards',0x189c,0x1a4e),
        ('powergoal_sound_stop','Gevolgde sequence/noot stoppen',0x1a4e,0x1b18),
        ('powergoal_sound_tick','Positieve nootcountdowns bijwerken',0x1818,0x1886),
        ('powergoal_sound_stop_all','Gevolgde sequences en noten stoppen',0x1b18,0x1be2)]:
        add('sound_commands',fn,title,[f(a,a,b)],report=sound,notes='Main-CPU commandlogica. Audio-CPU interpreter, synthesizer en uiteindelijke mix zijn afzonderlijke onderdelen.')
    add('sound_commands','emit_scratch','Lengtepacket naar gedeelde ringbuffer schrijven',
        [f(0x17d8,0x17d8,0x1818)],report=sound,notes='Interne helper; elk bufferindexincrement wrapt op1024bytes.')
    for fn,title in [('powergoal_sound_init','Nieuwe host-soundcontext initialiseren'),('powergoal_sound_pop_packet','Host leest één soundpacket'),('powergoal_sound_pending_bytes','Host berekent wachtende packetbytes')]:
        add('sound_commands',fn,title,report=sound,role='host-adapter',notes='Ondersteunende hostfunctie; geen oorspronkelijke ROM-subroutine en geen audio-CPU-reconstructie.')

    add('announcement','powergoal_announcement_draw_record','Gecomprimeerd tilemaprecord uitpakken',
        [f(0x3664,0x3664,0x3790)],report=announce,groups=['compressed_tilemap'])
    add('announcement','powergoal_announcement_resume','Aankondigingstaak: tekst, score en GOAL',
        [f(0x829a,0x8296,0x8858),f(0x8488,0x8296,0x8858),f(0x8498,0x8296,0x8858),f(0x86b2,0x8296,0x8858),
         f(0x5d5e,0x5d5e,0x5d82),f(0x5daa,0x5daa,0x5e26),f(0x38f8,0x38dc,0x394c)],
        report=announce,role='coroutine',notes='Niet elk adres tussen829a en8858 is een ingang. Alleen bereikbaar code binnen de aangegeven scopes wordt opgenomen; indirecte doelen zijn expliciet geregistreerd waar bekend. Queueacceptatie en taakcompletion blijven callerinputs.')
    add('announcement','powergoal_announcement_effect_resume','Afzonderlijke GOAL-effecttaken',
        [f(0x8858,0x8858,0x893e),f(0x8878,0x8858,0x893e),f(0x88da,0x8858,0x893e)],report=announce,groups=['goal_scaling_effect','goal_storage_effect'],role='coroutine')
    for fn,title in [('powergoal_announcement_begin','Native aankondigingsstate initialiseren'),('powergoal_announcement_effect_begin','Native effectstate initialiseren'),('powergoal_announcement_effect_signal','Geregistreerde effectcallback ontvangen')]:
        add('announcement',fn,title,report=announce,role='host-adapter',notes='Hostvertegenwoordiging van coroutine/callbackstatus. De oorspronkelijke taakbody is apart gekoppeld aan resume.')

    fade='build/pwrgoal/presentation/original-instruction-validation.json'
    pal='build/pwrgoal/presentation/palette-instruction-validation.json'
    add('presentation','powergoal_fade_request','Fadeparameter en busycounter',ranges=[(0x3ac0,0x3ad6)],report=fade)
    add('presentation','powergoal_fade_begin','Originele fadetaak initialiseren',ranges=[(0x3ad6,0x3ae4)],report=fade,role='coroutine')
    add('presentation','powergoal_fade_tick','Fade met oorspronkelijke queue-retry en timing',
        [f(0x3ae4,0x3ae4,0x3b74)],report=fade,role='coroutine')
    add('presentation','powergoal_palette_expand_word','Packed16 naar00RRGGBB met ROM-lookup',
        [f(0x34a8,0x34a8,0x34f8)],tables=[t(0x34f8,32,'32 originele kleurintensiteiten',1)],report=announce,groups=['palette_queue34a8'],role='factored-helper',
        notes='De C-helper factoriseert één kleur uit de originele transferlus; de ROM-lus heeft extra pointer- en DBRA-effecten.')
    add('presentation','powergoal_palette_begin','Palettargets uit descriptor initialiseren',
        [f(0x394c,0x394c,0x39d6)],tables=[t(0x34f8,32,'Kleurintensiteitslookup',1)],report=pal,role='coroutine',
        notes='Native begin/tick-splitsing van één oorspronkelijke taak. De bounds1..4groepen horen bij het geteste callercontract.')
    add('presentation','powergoal_palette_tick','Paletteffect met echte queuegrenzen',
        [f(0x39d6,0x39d6,0x3ac0)],report=pal,role='coroutine')

    # Reviewed helper coverage. Calls are not followed automatically by the
    # bounded-flow walker: explicitly register translated callees and expose
    # nontrivial C helpers when a public function is only a thin wrapper.
    by_function={r['c_function']:r for r in records}
    aliases={
        'powergoal_move_actor':['scaled_delta','floor_half'],
        'powergoal_step_ball':['scaled_delta','arithmetic_half32'],
        'powergoal_direction':['octant_angle','quadrant'],
        'powergoal_distance_direction':['octant_angle','quadrant'],
        'powergoal_bound_field_player':['visible_for_bounds'],
        'powergoal_move_field_player':['delta'],
        'powergoal_update_player_speed':['speed_limit'],
        'powergoal_player_launch_ground_shot':['apply_ground_shot'],
        'powergoal_player_idle':['idle_render','render_event'],
        'powergoal_player_tick':['player_tick','ground_action','charge_tick',
            'ground_release','reset_after_ground','turn_tick','move_render',
            'apply_ground_shot','idle_render','external_state','render_event'],
        'powergoal_kick_to_distance':['launch','vector','component'],
        'powergoal_curved_kick_to_distance':['launch','vector','component'],
        'powergoal_throw_to_distance':['launch','vector','component'],
        'powergoal_deflect_ball':['vector','component'],
        'powergoal_field_boundaries':['post_bounce','match'],
        'powergoal_update_ball_relations':['eligible','insert_candidate'],
        'powergoal_keeper_geometry':['direction'],
        'powergoal_keeper_target':['delta'],
        'powergoal_keeper_plan':['fallback_intercept_plan'],
        'powergoal_keeper_lofted_plan':['reverse_curve','delta'],
        'powergoal_keeper_continue':['reset_animation','sequence','standing',
            'publish_match5','match5','select_animation','plain_animation',
            'contact','claim','clear_ownership','continuation','change',
            'extended_inside','release_call'],
        'powergoal_keeper_animation_tick':['advance'],
        'powergoal_keeper_animation_plain_tick':['advance'],
        'powergoal_match_inspect_replay':['inspect_replay'],
        'powergoal_match_resume':['start_announcement','actor_batch','parity',
            'reset_fade','fade','place_team','inspect_replay'],
        'powergoal_announcement_draw_record':['draw_record'],
        'powergoal_announcement_resume':['incoming','erase_text','scroll',
            'glyph','number','palette_start','palette_flags','finish'],
        'powergoal_announcement_effect_resume':['effect_scroll'],
        'powergoal_palette_begin':['source_word','decode_colors'],
        'powergoal_palette_tick':['palette_finished'],
        'powergoal_sound_start_inner':['record','packet3','packet4','note_off','publish'],
        'powergoal_sound_stop':['record','packet3','packet4','note_off','publish'],
        'powergoal_sound_tick':['note_off','publish'],
        'powergoal_sound_stop_all':['packet3','packet4','note_off','publish'],
    }
    for fn,names in aliases.items():
        by_function[fn]['aliases']+=names

    # Lookup/vector code is part of the caller's translated arithmetic. It is
    # shown here instead of inventing an additional original C function.
    by_function['powergoal_move_actor']['flows']+=[f(0x201a,0x201a,0x2032)]
    by_function['powergoal_step_ball']['flows']+=[f(0x2062,0x2062,0x208a)]
    by_function['powergoal_keeper_geometry']['flows']+=[f(0x200a,0x200a,0x201a)]
    by_function['powergoal_release_target']['tables']+=[t(0x304fa,4,'Vier herstartrichtingen',1)]
    by_function['powergoal_keeper_contact']['tables']+=[t(0x214f4,24,'Drie originele contactrechthoeken: X-offset/breedte/Y-offset/hoogte')]
    jump_tables=[t(0x227dc,10,'Eerste sprongrecordheader'),t(0x227e6,48,'Eerste reeks van24 oorspronkelijke hoogtewoorden'),
                 t(0x22816,10,'Tweede sprongrecordheader'),t(0x22820,60,'Tweede reeks van30 oorspronkelijke hoogtewoorden')]
    by_function['powergoal_keeper_plan']['tables']+=jump_tables
    by_function['powergoal_player_tick']['ranges']+=[(0x14c18,0x14c3e),(0x1fbe,0x1fd2)]
    by_function['powergoal_player_tick']['boundaries']+=[dict(entry=address,meaning=meaning) for address,meaning in [
        ('0x172e2','Fixed turn-pose projection and sprite submission; render arguments are events.'),
        ('0x17368','Fixed-pose projection and sprite submission; render arguments are events.'),
        ('0x179d0','Idle-pose projection and sprite submission; render arguments are events.')]]
    by_function['powergoal_latch_player_inputs']['notes']='De getoonde MOVE.L kopieert vier inputbytes. C verkrijgt de al geselecteerde A3-pointer via controller+8; selectie zelf staat in recovered_selection.c.'

    def helper(module,fn,title,a,b,report,groups=(),tables=(),flows=(),notes='',aliases=()):
        add(module,fn,title,[f(a,a,b),*flows],tables=tables,report=report,
            groups=groups,notes=notes,aliases=aliases,role='internal-helper')
        records[-1]['id']=module+'.'+fn

    helper('keeper','human_team','Keeper: menselijke teamvlag testen',0x1fa98,0x1faac,release,
        ['held_decisions_and_timers','release_caller'])
    helper('keeper','keeper_stats','Keeper: oorspronkelijke statistiekselectie',0x1fac6,0x1fb1e,keeper,
        ['bounded_keeper_continuations'],
        tables=[t(0x1fb1e,32*8,'32 statrecords met vier woorden')],
        flows=[f(0x1faac,0x1faac,0x1fac6)])
    helper('keeper','intercept','Keeper: loodrecht snijpunt met balbaan',0x4ef4,0x4f84,keeper,
        ['planner_angles_height_curve','planner_seeded_states'])
    helper('keeper','extend_goal','Keeper: discrete verlenging tot doellijn',0x23406,0x23448,keeper,
        ['planner_captured_input','planner_seeded_states'])
    helper('keeper','predict_height','Keeper: oorspronkelijke hoogtevoorspelling',0x4f84,0x4fb8,keeper,
        ['planner_angles_height_curve','planner_jump_coverage'])
    helper('keeper','near_goal','Keeper: oorspronkelijke rechthoek bij het doel',0x22bde,0x22c06,release,
        ['lofted_prediction','continuous_throw','continuous_kick'])
    helper('keeper','curve_target','Keeper: stapsgewijze voorspelling met curve',0x2313a,0x231ce,keeper,
        ['planner_angles_height_curve'],aliases=['delta'])
    add('keeper','powergoal_keeper_lofted_intercept_plan','Keeper: aankomst en reactie op hoge bal',
        [f(0x231ce,0x231ce,0x2327c),f(0x23056,0x23056,0x2313a)],
        report='build/pwrgoal/keeper/lofted-caller-validation.json',groups=['lofted_intercept_plan'],
        aliases=['fallback_intercept_plan'],tables=jump_tables,
        notes='De gedeelde23056-staart ontvangt hier het signed tijdstekort uit D0; de grondschotplanner levert juist voorspelde hoogte. C bewaart dit verschil expliciet.')
    helper('keeper','held_control','Keeper: richten, begrenzen en releaseknoppen',0x1fc26,0x1fc80,release,
        ['held_decisions_and_timers'],flows=[f(0x1fc80,0x1fc80,0x1fcda),
            f(0x1fa78,0x1fa78,0x1fa98),f(0x1fd1e,0x1fd1e,0x1fd42)],
        notes='C combineert vier originele helpers en de bijbehorende callerwrite naar41077a.')
    helper('keeper','ball_offset','Keeper: handpositie en asymmetrische X-grens',0x1fcda,0x1fd1e,release,
        ['held_decisions_and_timers','release_animation_gates'],
        tables=[t(0x1e72c,32,'Acht originele X/Y-offsetparen')],
        notes='De caller kiest A0; dit C-contract gebruikt de vastgestelde tabel1e72c.')
    helper('keeper','aim_ui','Keeper: parameters voor de richtindicator',0x108e4,0x1091a,release,
        ['held_decisions_and_timers'],notes='C omvat ook de vier callerwaarden die vóór108e4 in410778/77a/78e/790 worden gezet. Taak7 wordt alleen aangevraagd; zijn renderer is extern.')
    by_function['powergoal_keeper_continue']['flows']+=[f(0x22b32,0x22b32,0x22bb6),f(0x22c06,0x22c06,0x22c1c),f(0xd438,0xd438,0xd44c)]
    by_function['powergoal_keeper_lofted_plan']['flows']+=[f(0x22c06,0x22c06,0x22c1c)]
    by_function['powergoal_keeper_release']['flows']+=[f(0xd44c,0xd44c,0xd458)]

    helper('announcement','incoming','Binnenkomende tekst en smalle tekens',0x8578,0x85ec,announce,
        ['announcement_9','announcement_19','announcement_28','announcement_31'])
    helper('announcement','erase_text','Uitgaande tekstkolommen wissen',0x85ec,0x861a,announce,
        ['announcement_9','announcement_19','announcement_31'])
    helper('announcement','scroll','Scrollwoord en queueacceptatie',0x861a,0x8640,announce,
        ['scroll_failure'],notes='8640 is de expliciete foutgrens. De fouttekst en debugloop worden niet als gereconstrueerde gameflow opgenomen.')
    records[-1]['boundaries']=[dict(entry='0x8640',meaning='Unaccepted scroll transfer: original diagnostic path remains external.')]
    helper('announcement','glyph','Letter naar oorspronkelijk tilemaprecord',0x5d5e,0x5d82,announce,
        ['announcement_9','announcement_31'],tables=[t(0x5c7e,40*4,'40 originele glyphrecordpointers',4),t(0x5d1e,64,'64 tekenindices vanaf ASCII32',1)])
    helper('announcement','number','Eén-/tweecijferig nummer of minteken',0x5daa,0x5de6,announce,
        ['goal_announcement'],tables=[t(0x5d82,40,'Tien oorspronkelijke cijferrecordpointers',4)])
    helper('announcement','palette_flags','Paletgroepen markeren of vrijgeven',0x38dc,0x38ea,announce,
        ['goal_announcement'],flows=[f(0x38ea,0x38ea,0x38f8)])
    helper('announcement','palette_start','Palettaakslot kiezen en aanvragen',0x38f8,0x394c,announce,
        ['goal_announcement'],notes='De native helper bundelt de callerparameters met de originele slotselectie. Taakuitvoering blijft afzonderlijk.')
    by_function['powergoal_announcement_resume']['ranges']+=[(0x1fbe,0x1fd2)]
    helper('match','start_announcement','Aankondiging publiceren en op vrije taak wachten',0x8252,0x827e,match,
        ['goal_coroutine','own_goal_coroutine'])
    helper('match','actor_batch','Reactie aanvragen voor tien of elf spelers',0x108a4,0x108e4,match,
        ['goal_coroutine','own_goal_coroutine'],notes='Callbackacceptatie is een expliciet callerinput; geweigerde actor/actionparen worden in de oorspronkelijke retrylijst geschreven.')
    by_function['powergoal_match_resume']['flows']+=[f(0xd400,0xd3f6,0xd40c),f(0xd40c,0xd40c,0xd422),f(0xd422,0xd422,0xd438)]
    by_function['powergoal_match_resume']['tables']+=[t(0xcc02,6,'Drie persoonlijke-doelpunt-aankondigingen'),t(0xcc08,12,'Reactiewoorden per scoreverschil'),t(0xcd60,4,'Eigen-doelpuntreacties per scorepariteit')]
    add('ai_actions','powergoal_ai_actions_begin','Native AI-actiecontinuation initialiseren',
        report='build/pwrgoal/ai-actions/validation.json',role='host-adapter',
        notes='Host-state initializer voor de reeds gekozen originele actie; geen zelfstandige ROM-subroutinebody.')
    return records
