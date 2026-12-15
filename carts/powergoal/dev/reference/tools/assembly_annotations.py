"""Small reviewed block-to-source links; never inferred from similar text.

Every block has exact original instruction boundaries and an exact C statement
anchor. Generation fails if either side changes. Remaining mappings stay at
routine level and are explicitly described as such in the viewer.
"""


def annotate(records):
    definitions={
      'powergoal_decode_player_direction':[
        ('Invoerwoord en masker',[(0x14d14,0x14d1c)],'uint8_t *a=actor_at','uint8_t *a=actor_at',
         'MOVE.W leest actor+28 als big-endian woord; ANDI.W #$f behoudt de lage vier huidige richtingsbits. C bewaart hetzelfde indexgetal.'),
        ('Neutrale richting behouden',[(0x14d1e,0x14d24)],'if(index!=15u)','if(index!=15u)',
         'Index15 springt naar RTS zonder actor+5c te schrijven. De C-voorwaarde behoudt de oude richting.'),
        ('ROM-tabel met index ×2',[(0x14d24,0x14d2c)],'if(index!=15u)','if(index!=15u)',
         'MOVE.W gebruikt de oorspronkelijke zestien woorden op14cf4 met D0.w*2; MOVE.W bewaart de uitkomst op actor+5c. De C-array input_angles staat in de volledige module.')],
      'powergoal_run_animation_tick':[
        ('Reload en fase modulo10',[(0x1660c,0x16628)],'if (state->countdown == 0)','state->phase = 0;',
         'De originele bytecounter wordt naar2 herladen; de bytefase wordt verhoogd en met de originele signed vergelijking op10 teruggezet. Dit is geen vrije host-animatiesnelheid.'),
        ('Aftellen in dezelfde update',[(0x16628,0x1662c)],'state->countdown = (uint8_t)(state->countdown - 1);','state->countdown = (uint8_t)(state->countdown - 1);',
         'SUBQ.B vindt ook direct na de reload plaats. Daardoor toont een pose precies twee uitgevoerde updates binnen het geteste contract.'),
        ('Richtinggroep en graphic-ID',[(0x1662c,0x1664a)],'const uint8_t rounded_angle','return (uint16_t)',
         'ADDI.B wrapt eerst de lage hoekbyte. Vervolgens kiest de originele reeks één van acht groepen van tien beelden en telt de fase erbij op.')],
      'powergoal_player_facing':[
        ('Doelhoek en verschil',[(0x170b0,0x170bc)],'const uint16_t target','if(difference==0)',
         'ANDI.W #$f8 bepaalt de doelrichting. SUB.W vergelijkt die met actor+5e; een gelijk resultaat verandert niets.'),
        ('Draairichting met woordgrenzen',[(0x170bc,0x170cc)],'const int increase','const int increase',
         'Carry en de signed vergelijking met -128 kiezen de korte draaiweg. De expliciete C-casts bewaren de woord-wrap en de verschillende signed/unsigned takken.'),
        ('Kijkrichting ±8',[(0x170cc,0x170da)],'w16(a+0x5e','w16(a+0x5e',
         'ADDQ/SUBQ bewegen acht hoekeenheden; het masker bewaart de oorspronkelijke uitlijning vóór de write naar actor+5e.')],
      'powergoal_ai_defend':[
        ('D2 komt uit de formatieroutine',[(0x315fe,0x31618)],'d1=(uint16_t)(((uint16_t)(formation_d2','if(d1>d0)',
         'De ROM laadt D2 hier niet opnieuw uit de actor. ADDI.W #$1400 en CMP.W #$2800 gebruiken de registerwaarde na33002. C maakt die afhankelijkheid expliciet als formation_d2; de resulterende drempel is60 of63.')],
      'powergoal_aerial_attack_return':[
        ('Aanvallende terugkeer bewaart de overige AI-keuzes',[(0x3110e,0x3111c),(0x3125e,0x3126c)],
         'w32(a+0x28,0xffffff00u)','w16(a+0xc2,0xffffu)',
         'Beide oorspronkelijke aanvallende callerstaarten schrijven exact twee velden: actor+28 krijgt ffffff00 en actor+c2 krijgt ffff. Zij roepen reset2f98a niet aan. De host bewaart daarom de oorspronkelijke soort caller over alle yields; de buitenste selector heeft een ander terugkeercontract.')],
      'powergoal_ground_action_tick':[
        ('Grondduel eindigt via reset of de echte RTS',[(0x15b8c,0x15b96)],
         's->continuation=a[0x9e]?','out.finished=1;out.continuation=s->continuation;return out;',
         'TST.B leest uitsluitend actor+9e. Niet-nul springt naar reset14ba8; nul voert RTS15b94 uit. De C-coroutine meldt die precieze grens. De defensieve caller316fa kwam met JMP en keert daardoor via2f7b8 terug naar2f77e zonder choice-reset of extra yield.')],
      'powergoal_player_reaction_tick':[
        ('Valhoogte blijft bewaard over yields',[(0x16b9c,0x16bbe)],
         'if(r16(a+0x58) && s->height){','else w16(a+0x9a,',
         'D4 bewaart de valhoogte over de oorspronkelijke yields. Alleen na pose0 en zolang D4 niet nul is, telt ADD.W de impuls op. Een negatief resultaat landt, zet D4 op nul en vraagt geluid6d aan; anders daalt de impuls met4. De native state bewaart D4 afzonderlijk, ook wanneer een andere taak actor+0a heeft gewijzigd.'),
        ('Ligduur telt de lage byte inclusief nul',[(0x16c16,0x16c2e),(0x16c3a,0x16c48)],
         'w16(a+0x88,0);s->remaining=','s->phase=LYING_AFTER_YIELD;',
         'MOVEQ0 en MOVE.B laden uitsluitend actor+46, zonder tekenuitbreiding. Matchwoord3 kiest letterlijk120. De draw/yield staat vóór DBRA, zodat het aantal updates byte+1 of121 is. De C-teller bewaart dezelfde nul- enffff-grens.'),
        ('Slachtofferreactie eindigt met een echte reset-sprong',[(0x16c5a,0x16c6a)],
         'w16(a+0x88,0);w16(a+0x3c,0);a[0]&=0x3fu;',
         'out.finished=1;out.continuation=s->continuation;return out;',
         'Na de opstaart wist de ROM alle pendingreacties op+3c en actorflags7/6. De laatste JMP gaat rechtstreeks naar14ba8; de oude dispatcherreturn16948 wordt niet uitgevoerd. De C-coroutine meldt deze resetgrens en de host vervolgt reset en dispatch in dezelfde actorupdate.')],
      'powergoal_keeper_deflect':[
        ('Afweerhoek behoudt de hoge byte',[(0x2164c,0x21672)],
         'angle=addbyte(addbyte(r16(a+0xf0)','distance=0xa00;speed=',
         'MOVE.W neemt het oorspronkelijke schothoekwoord over. SUBI.B en ADD.B veranderen alleen de lage byte; het hoge byte blijft behouden. Dezelfde randombyte408115 levert afstand0a00 en snelheid24..39. Een gewone woordoptelling zou bij de bytegrens een ander traject kiezen.')],
      'keeper_deflect.powergoal_keeper_continue':[
        ('Caller bepaalt dezelfde of volgende update',[(0x1c478,0x1c482),(0x1c5fe,0x1c602)],
         'if(!deflect_immediate){continuation(a,0x1cbd0);goto done;}',
         'if(!deflect_immediate){continuation(a,0x1cbd0);goto done;}',
         'De bewegende caller schrijft1cbd0 en voert RTS uit; de wachtende caller springt direct naar1cbd0. De expliciete deflect_immediate-keuze bewaart dit verschil: alleen de eerste route eindigt de huidige update vóór herstel.')],
      'keeper_reaction.dive_position_allowed':[
        ('Voorspelling telt precies33 woordstappen',[(0x1fa66,0x1fa72)],
         'uint16_t x=(uint16_t)(r16(a+6)+33u*delta',
         'uint16_t y=(uint16_t)(r16(a+8)+33u*delta',
         'De originele lus begint met teller20 hex en voert ADD.W voor X en Y uit vóór DBRA. Dat levert33 stappen, inclusief teller0. C gebruikt hetzelfde Q15-deltawoord en vermenigvuldigt modulo65536; de werkelijke actorpositie wordt hier niet geschreven.')],
      'keeper_reaction.powergoal_keeper_continue':[
        ('Vangst bepaalt dezelfde of volgende opstaanupdate',[(0x1cd6c,0x1cd94)],
         'if(r16(c+0x12)<30)goto dive_held;',
         'a[0]&=0x7f;goto dive_held_getup_init;',
         'CMP.W/BCS behandelt de duikteller als unsigned. Onder30 loopt de duik door. Vanaf30 eindigt een gemiste vangst met hoogte0, continuation1cd94 en RTS; met balbezit wist de code actorflag7 en springt rechtstreeks naar1ceb0. Daardoor vraagt de vangstovergang in dezelfde interval een tweede body-/balpaar aan, naast de eerder gevraagde duikbeelden en grondschaduw.')],
      'keeper_reaction.ball_offset_table':[
        ('Oorspronkelijke X-clamp is asymmetrisch',[(0x1fcfe,0x1fd1c)],
         'if(s16(x)<0){uint16_t mag=abs16(x);',
         'if(s16(x)<0){uint16_t mag=abs16(x);',
         'De ROM begrenst de berekende magnitude op1c00 maar schrijft die alleen terug wanneer de oorspronkelijke X negatief was. Positieve X boven1c00 blijft staan. C behoudt deze asymmetrie; een gebruikelijke symmetrische clamp zou een ander spelresultaat geven.')],
      'contact_action.move':[
        ('Hoogte ontstaat uit een gewrapt woord en ASR.W',[(0x32cee,0x32cfc)],
         'uint16_t accumulator=',
         'w16(a+0x9a,accumulator);w16(a+10,',
         'ADD.W telt de levende D7 bij actor+9a op modulo65536. ASR.W deelt het resulterende gesigneerde woord door twee met behoud van het tekenbit. De C-code schrijft zowel het accumulatorwoord als de werkelijke actorhoogte; dit is geen host-parabool.'),
        ('D6 en D7 blijven levend over tekenupdates',[(0x32cfc,0x32d00)],
         's->velocity=(uint16_t)(s->velocity-2u);',
         's->velocity=(uint16_t)(s->velocity-2u);',
         'Na iedere beweging verminderen SUBQ.W de horizontale snelheid met2 en de verticale impuls met3. De oorspronkelijke registers overleven de yield974; de C-coroutine bewaart hun volledige16-bitwaarden in afzonderlijke statevelden.')],
      'contact_action.powergoal_contact_action_tick':[
        ('Landing begint het herstel in dezelfde interval',[(0x32c80,0x32cc8)],
         'if(s->phase==AIRBORNE){',
         'if(!decrement(a)){render(&out,a);return out;}',
         'De originele beweging32cd8 vindt vóór TST.W/BMI van de actorhoogte plaats. Bij negatieve hoogte wist de code snelheid, hoogte en flag5, zet herstelcountdown6 en tekent onmiddellijk de eerste herstelpose. Er is geen yield tussen de landing en dat eerste herstelbeeld.'),
        ('De echte RTS bewaart de oorspronkelijke caller',[(0x32cc8,0x32cd8)],
         'if(a[1]&0x40u)ram[0x13b48]&=0xf7u;',
         'out.finished=1;out.continuation=s->continuation;return out;',
         'Alleen bij huidig balbezit wist de ROM ballflag3. RTS32cd6 voert daarna de bewaarde stackreturn uit, zonder14ba8-reset. De host bewaart daarom de AI-/menselijke caller; de gekoppelde callercontracten tonen respectievelijk2f7b8→2f77e en14c10→14bf0.')],
      'contact_action.powergoal_player_reaction_tick':[
        ('Voorwaartse val kopieert de volledige kijkrichting',[(0x16ab2,0x16ab8)],
         'if(s->entry==0x16ab2u)w16(a+0x5c,facing);',
         'if(s->entry==0x16ab2u)w16(a+0x5c,facing);',
         'MOVE.W kopieert actor+5e rechtstreeks naar+5c. De eerder gereconstrueerde16b66-reactie wijzigt juist de lage hoekbyte met128; beide ingangen houden hun eigen richtingcontract in dezelfde native coroutine.'),
        ('Elke voorwaartse valupdate herstelt snelheid16',[(0x16afe,0x16b08)],
         'if(s->entry==0x16ab2u){w16(a+0x88,16);',
         'if(s->entry==0x16ab2u){w16(a+0x88,16);',
         'MOVE.W schrijft letterlijk16 naar actor+88 vóór elke16f30-aanroep. Die helper voert beweging én richtingsaanpassing uit. De achterwaartse variant gebruikt16f38 zonder deze herhaalde snelheidswrite; de forward-capture controleert de resulterende positie en facing per interval.')],
      'keeper_jump.jump_select':[
        ('Teamafhankelijke vergelijking gebruikt een gewrapte byte',[(0x21518,0x2152c),(0x2158c,0x21596)],
         'const uint8_t angle=',
         'int directed=',
         'De actuele balhoek komt uit de lage byte413b69. Team0 test unsigned (hoek+32) modulo256<64; team1 test signed (hoek-32) modulo256>=64. De hoge hoekbyte doet niet mee. De expliciete bytecasts bewaren deze verschillende carry- en signed branches.'),
        ('Bestaande randombyte kiest de gerichte animatie',[(0x215f4,0x2162c)],
         'if(ram[0x8115]&7u)directed=0;',
         'else sequence(ram,a,0x21f74,0x21f80,0x21f80);',
         'Alleen seed&7==0 behoudt de gerichte keuze. De helper schrijft context32 en selecteert de oorspronkelijke animatietabel volgens LOD. Zij vraagt geen nieuwe randomwaarde op; dezelfde byte beïnvloedt later de afweerhoek en snelheid.')],
      'keeper_jump.powergoal_keeper_continue':[
        ('Matchstate kiest tussen onmiddellijk opstaan en echte return',[(0x1d02a,0x1d050)],
         'if(r16(c+0x12)<24)goto jump_draw;',
         'goto deflect_getup_init;',
         'CMP.W/BCS vergelijkt de teller unsigned met24. Vanaf24 wordt hoogte0 geschreven. Matchstate0 springt in dezelfde interval naar1cd94; een andere matchstate schrijft state1 en continuation1d04c en voert RTS1d04a uit. De volgende echte dispatcher initialiseert dan state1. Beide eindtakken hebben eigen natuurlijke MAME-opnames.')],
      'keeper_approach.approach_turn':[
        ('De opvangdraai verandert alleen de lage facingbyte',[(0x1fa78,0x1fa98)],
         'uint8_t current=a[0x5f];',
         'a[0x5f]=(uint8_t)',
         'CMP.B en SUB.B kiezen de korte draaiweg inclusief de exacte128-grens. ADDI.B of SUBI.B schrijft uitsluitend actor+5f; de hoge facingbyte+5e blijft behouden. Deze draai gebeurt na de balplaatsing en vóór overlay en keeperbody.')],
      'keeper_approach.powergoal_keeper_continue':[
        ('Naderen tekent vóór contact en beweging',[(0x1e384,0x1e3f6)],
         'approaching:',
         'hit=contact(ram,actor_address,context_address,rom,&out);if(hit<0)goto done;if(hit)claim',
         'De originele contextbyte2 kiest eerst ready of de loopreeks op de actuele LOD.228e2 vraagt de body aan vóór213aa-contact en de latere23448-beweging. De host bewaart daarom de positie van het tekenmoment apart van de bijgewerkte actorpositie; de native1656-check controleert beide.'),
        ('Negenentwintig opvangbeelden en daarna een echte RTS',[(0x1e5ac,0x1e600)],
         'approach_catching:',
         'render(&out,powergoal_keeper_ball_overlay(a,rom));animation(&out,a,rom);continuation(a,0x1e5ac);goto done;',
         'De initwaarde30 wordt vóór iedere body-/overlayaanvraag verlaagd. Nul springt direct naar1e5f6, schrijft continuation1e60a en retourneert op1e5fe zonder een nieuw beeld. De29 overige intervallen plaatsen de bal, draaien één byte-eenheid en vragen eerst overlay22a2e en daarna body228e2 aan. Held-init1e60a begint pas bij de volgende keeperdispatch.')],
      'restart.powergoal_restart_match_tick':[
        ('Echte wachttijd en callbacks zonder verzonnen retry',[(0xd306,0xd356)],
         'w32(r+0x106d8,s->actor);sound(&out,0x71);',
         'r[0x13ac8]|=2;cb(&out,0x413ac8,0x24,mask);s->entry=0xb18;break;',
         'De ROM vraagt geluid71 en wait30 aan, controleert daarna actorbusy en hoogte via d400 en zet pendingbit0 voor action5. De carry na b8a wordt niet getest: de matchtaak eindigt via b18, zonder callbackretry of aanvullende officialgate. De host accepteert alleen werkelijk geregistreerde168d6-callbacks.')],
      'restart.powergoal_corner_tick':[
        ('De trapreeks verlaagt D7 vóór het eerste beeld',[(0xea7c,0xea7e),(0xeaa2,0xeab4)],
         's->remaining=r16(p+s->sequence);s->sequence+=2;s->entry=0xea7e;break;',
         'if(!keep){s->sequence+=2;s->remaining=r16(p+s->sequence);s->sequence+=2;',
         'De eerste D7=6 wordt vóór de eerste draw verlaagd. De oorspronkelijke tabellen leveren65 of59 beelden, met release op beeld30 of24. SUBQ.W/BGT bewaart N xor V:8000→7fff kiest toch de volgende pose. De C-code test daarom de gesigneerde waarde vóór decrement.'),
        ('Vrijgave herregistreert de callback en behoudt de uitzwaai',[(0xeab4,0xeaec)],
         'if(s16(s->remaining)<0){s->remaining=(uint16_t)s8((uint8_t)s->remaining);',
         'task(&out,POWERGOAL_MATCH_REGISTER,0,0xb7e,0x168d6);',
         'EXT.W maakt de release-marker8006 tot6. Balstate, actorpending, matchstate en cameradoel veranderen in dezelfde interval en168d6 wordt opnieuw geregistreerd. De actor tekent daarna verder tot de echte JMP14ba8; het vrijgeven van de bal beëindigt zijn coroutine niet.')],
      'restart.powergoal_restart_worker_tick':[
        ('Richtpunten worden pas na overschrijden van radius128 gereed',[(0x10996,0x109b2)],
         'if(r[0x1079c]){w16(r+0x10794,(uint16_t)(r16(r+0x10794)+4u));',
         'if(r[0x1079c]){w16(r+0x10794,(uint16_t)(r16(r+0x10794)+4u));',
         'ADDQ.W verhoogt radius met4. Ready79d wordt pas gewist bij een waarde groter dan128: de32e groei bereikt128, de33e bereikt132 en wordt teruggeklemd. Dit is de oorspronkelijke workertoestand; de host verzint geen wachttimer.'),
        ('Controllerbyte en gesigneerde puntenteller bepalen het beeld',[(0x1096a,0x1098e)],
         'uint16_t id=(uint16_t)((controller&0xff00u)|(uint8_t)(controller*2u));',
         'id=(uint16_t)(id+((int32_t)i<=s16(r16(r+0x10798))?0x223u:0x224u));',
         'A2 is hier een controllerwoord, geen actorpointer. MOVEQ0/MOVE.W bewaart dat woord; ADD.B verdubbelt uitsluitend de lage byte, waarna ADD.W de lichte of donkere beeldbasis toevoegt. Puntindex versus remaining gebruikt een signed WORD-vergelijking. De resulterende tien graphic-ID’s zijn ronde richtmarkeringen.')],
      'high_ball.integrate':[
        ('Levende D7 en gewrapte accumulator bepalen de hoogte',[(0x31e70,0x31e80)],
         'uint16_t h=(uint16_t)(r16(a+0x9a)+s->impulse);',
         'w16(a+10,(uint16_t)((h>>1)|(h&0x8000u)));s->impulse=(uint16_t)(s->impulse-3u);',
         'ADD.W wrapt de som van actor+9a en D7 vóór ASR.W de hoogte bepaalt. SUBQ.W vermindert dezelfde levende impuls met drie; de oorspronkelijke yields bewaren D7. De C-state doet dat expliciet met een woord en schrijft geen actor-X/Y. Beginimpuls42 geeft29 niet-negatieve hoogtebeelden en maximum157.')],
      'high_ball.hold_position':[
        ('Een byteshift behoudt de hoge indexbyte',[(0x31d00,0x31d28)],
         'angle=addbyte(angle,0x90);angle=(uint16_t)((angle&0xff00u)|((uint8_t)angle>>5));',
         't=p+0x31e22+sw(angle)*4;',
         'ADDI.B90 en LSR.B5 wijzigen uitsluitend de lage byte van het facingwoord. De MOVEM.W-index gebruikt vervolgens gesigneerde D0.w maal vier. C bewaart de hoge byte en gebruikt sw(angle); de XY-offsets en hoogte+180 blijven woordoptellingen. Een voorafgaande maskering tot acht richtingen zou deze originele randgevallen veranderen.')],
      'high_ball.launch':[
        ('Variantwoord en inputbits kiezen de echte launchparameters',[(0x31d44,0x31d92),(0x32090,0x320de)],
         'if(r16(a+0x8a)){',
         'release=powergoal_aerial_pass(r,actor,angle,short_pass?0x500u:0x900u,short_pass?34u:42u,p,q);clear=0x2b0f0;',
         'TST.W op actor+8a kiest schot32f92 of pass32f42. Schotbit4 kiest snelheid64 en verticale longwordffe60000, anders66 en000c0000; passbit5 kiest afstand0500/snelheid34, anders0900/42. C roept de bestaande oorspronkelijke curve-/launchhelpers met precies deze argumenten aan. Hun één of twee sound68/69-requests blijven vóór de echte bezitclear2b0f0/2afb4 staan.')],
      'high_ball.powergoal_high_ball_tick':[
        ('Body en voorwaardelijke schaduw gaan vóór de claim',[(0x31cc6,0x31cd2),(0x31f88,0x31f94),(0x31fb8,0x31fc4)],
         'integrate(a,s);render(&out,a,helper,0,r16(a+0x5a));contact(r,a,actor,second,&out);goto yielded;',
         'integrate(a,s);render(&out,a,helper,0,r16(a+0x5a));contact(r,a,actor,second,&out);goto yielded;',
         'Alle drie oorspronkelijke contactlussen doen eerst31e70, daarna hun bodyhelper31e82/321d0 en pas dan31e42/3219e. De body gebruikt de nieuwe hoogte en vraagt bij geslaagde customclip ook177fa-schaduw aan. Pas vervolgens kan2b22a het bezit veranderen. Het geordende C-eventarray behoudt die volgorde; player is slechts de samenvatting ervan.'),
        ('Hoogte nul tekent nog vóór de echte landing',[(0x31db2,0x31de6),(0x3212e,0x32166)],
         'case 0x31db2:case 0x3212e:',
         'else{w16(a+0x58,0);s->sequence=0x31e08;s->continuation=0x31de6;}break;',
         'Na de integrator neemt alleen een negatieve TST.W-uitkomst de BMI-landingsbranch. Hoogte0 tekent nog een gewoon valbeeld. De volgende negatieve stap vraagt sound74 aan, wist de hoogte, zet actorbyte0-bit7 en begint het eerste herstelbeeld in dezelfde interval. Met beginimpuls42 is interval33 hoogte0 en interval34 de echte landing.'),
        ('Herstelpose blijft in D5 en de reload tekent onmiddellijk',[(0x32ea4,0x32ed6),(0x32ef2,0x32f30)],
         'case 0x32ea4:case 0x32ef2:',
         '{uint16_t base=(uint16_t)(s->pose<<3);',
         'SUBQ.W/BPL verlaagt de actorcounter vóór de reload. Een nieuw paar uit A3 tekent direct, zodat tabelwaarden19/7/5/9 respectievelijk20/8/6/10 beelden geven; de tweede tabel heeft20/10/6/10. De pose staat in levende D5, niet in actor+5a. De tweede familie gebruikt basis1044 voor D5<2 en daarna0f7c; beide helpers tekenen via1796e zonder schaduwaanvraag.'),
        ('De sentinel voert RTS uit naar de bewaarde caller',[(0x32ecc,0x32ed6),(0x32f26,0x32f30)],
         'if(count&0x8000u){a[0]&=0x5f;',
         'if(count&0x8000u){a[0]&=0x5f;',
         'BCLR wist uitsluitend bits7 en5 van actorbyte0; daarna voert de ROM de echte RTS32ed4 of32f2e uit. C meldt die precieze voltooiing zonder14ba8-reset of extra yield. De vier selectorreturns bereiken2fe7e en D0=-1; de bewaarde buitenste caller kan resetten, terwijl de werkelijk vastgelegde geneste aanval via3125c/3125e slechts inputffffff00 en+c2=ffff schrijft en dezelfde update naar de AI terugkeert.')],
    }
    definitions.update({
      'scorer_variants.powergoal_goal_actor_tick':[
        ('10296 begint met de echte geneste benadering',[(0x10296,0x102a0)],
         'case 0x10296:', 'case 0x10296:',
         'De ROM schrijft b8 naar het gedeelde geluidswoord en voert JSR 10c06 uit. C bewaart return 102a0 in dezelfde coroutine; het bereiken van de benadering telt niet als voltooiing van de scorer.'),
        ('Drie woordprogramma-rondes met aftelling vóór het eerste beeld',[(0x102a0,0x102ce)],
         'case 0x102a0:', 'case 0x1031a:case 0x102ba:',
         'SUBQ.W/BGT verlaagt de eerste duur vóór de eerste draw. Latere positieve duurwoorden tekenen direct. De negatieve marker is een gesigneerde A3-terugsprong; de aparte teller op 410778 geeft exact drie rondes van 95 beelden. D5 behoudt zijn hoge helft bij MOVE.W.'),
        ('Hoge fasebyte en BYTE-richting vóór twee geordende beelden',[(0x102ce,0x1031a)],
         'case 0x102ce:', 'draw_pose(r,a,p,0x31a0,0x1025c',
         'MOVE.B leest de hoge byte van 41077a vóór ADDI.W 02aa. De gesigneerde sinus wordt verschoven, waarna ADD.B of SUB.B uitsluitend de lage richtingbyte wijzigt. Beweging en looponderbeeld komen vóór de aparte overlay; één echte yield volgt beide verzoeken.'),
        ('10296 herstelt richting en gaat naar de bestaande veertig updates',[(0x1031e,0x1032c)],
         'case 0x1031e:', 'case 0x1031e:',
         'MOVE.W herstelt de oorspronkelijke richting uit D5 en zet snelheid 32. BRA f5d8 begint direct de bestaande veertig-update-staart; dit is geen terugkeer of nieuwe willekeurige animatiepauze.'),
        ('10118 verschuift twee afzonderlijke doelwoorden',[(0x10118,0x10148)],
         'case 0x10118:', 'case 0x10118:',
         '4dce bepaalt de doelrichting. ADDI.B 80 kiest de tegenovergestelde lage hoekbyte. 2062 levert de Q14-vector met lengte 0200; twee ADD.W en SWAP tellen de componenten afzonderlijk modulo 65536 bij de gepakte D7-coördinaten. Daarna volgt de echte 10b7a-benadering.'),
        ('Lage richtingbyte kan rechtstreeks terugvallen op ff0e',[(0x10148,0x1017a)],
         'case 0x10148:', 'case 0x10148:',
         'De test leest actorbyte 5d, niet 5f. De nuluitkomst springt direct naar ff0e zonder een tweede benadering of D6-initialisatie. De overige takken wijzigen D5-bit31, eventueel D5.w, en laden daarna het LONG-programma op 100b4 met D6=0.'),
        ('LONG-programma roept gemarkeerde adressen echt aan',[(0x1017a,0x10192)],
         'case 0x101ec:case 0x1017a:', 'case 0x1018c:case 0x1017e:',
         'MOVE.L leest duur en pose samen. Een negatief longwoord wist eerst bit31 en voert JSR via het overblijvende adres uit. De callbackreturn gaat zonder yield naar de volgende LONG-load. Positieve records kopiëren de pose naar D5.w en verwisselen D7 voor de aflopende duur.'),
        ('10118 scheidt D4-beeldhoogte van actorhoogte en grondschaduw',[(0x10192,0x101ec)],
         'case 0x10192:', 'render_record(&out,a,0x3220,0x3d5',
         'ADD.B verandert uitsluitend de lage fasebyte op 41077b. Bij fase nul blijft actor+0a ongemoeid maar D4 voor het bodybeeld is nul. Anders gebruikt LSR.W de ongetekende sinusbits. Na de body volgt een afzonderlijke grondprojectie en schaduw 03d5 vóór de scheduler-yield.'),
        ('Een nul-LONG gaat direct naar de gedeelde doelpuntafsluiting',[(0x101f0,0x101f4)],
         'case 0x101f0:', 'case 0x101f0:',
         'BRA f5f0 slaat de veertig-update f5d8-staart over. De bestaande afsluiting stopt geluiden, hervat taken en brengt de actor werkelijk naar de formatie; aankomst is een latere vastgestelde toestand.'),
        ('Snelheidscallbacks keren terug naar dezelfde LONG-loader',[(0x101f4,0x10202)],
         'case 0x101f4:', 'case 0x101fc:',
         '101f4 schrijft snelheid 16 en 101fc schrijft snelheid nul. Beide voeren een echte RTS uit; zij tekenen niets en wachten niet op de scheduler.'),
        ('Fasecallbacks definiëren D6 en de geordende geluidsaanvraag',[(0x1023a,0x1025c)],
         'case 0x1023a:', 'case 0x10246:',
         '1023a wist actorhoogte en het fasewoord en zet D6 met MOVEQ op 4. 10246 vraagt eerst geluid 74 aan, wist dezelfde woorden en zet D6 op nul. Beide keren via de bewaarde callbackreturn terug; de naburige niet gebruikte callbacks 10202 en 1021a blijven buiten deze mapping.'),
        ('fd40 wijzigt alleen het lage D7-woord vóór geluid 89',[(0xfd40,0xfd4e)],
         'case 0xfd40:', 'case 0xfd40:',
         'EXT.W tekenbreidt uitsluitend D7.b naar D7.w uit en bewaart de hoge registerhelft. Het geluidsverzoek 89 komt vóór RTS naar 1018c. De volgende LONG-load kan in dezelfde interval al een bodybeeld opleveren.'),
        ('A3 bevat na ADDA.W werkelijk de gekozen ingang',[(0xf5c4,0xf5cc)],
         's->variant=(uint32_t)(s->sequence+sw(r16(p+s->sequence)))',
         's->variant=(uint32_t)(s->sequence+sw(r16(p+s->sequence)))',
         'LEA kiest het selectorwoord, ADDA.W telt de gesigneerde offset bij dat adres op en JMP gebruikt de gewijzigde A3. Huidige C bewaart de resulterende ingang in sequence; de historische M16-adapterwaarden f470/f474 worden alleen bij expliciete oracle-import naar 10118/10296 omgezet.')],
      'goal_actor.powergoal_goal_actor_tick':[
        ('De scorer wacht op de echte projectiepoort',[(0xf570,0xf586),(0xf5cc,0xf5d8)],
         'if((uint16_t)(projected_x+0x120u)>=0x240u)',
         'if((uint16_t)(projected_x+0x120u)>=0x240u)',
         'MOVE.W/ADDI.W/CMP.W testen het gewrapte geprojecteerde X-woord: unsigned(X+288)<576. Buiten die poort wordt precies1 update gewacht zonder RNG of variantkeuze. De native camera loopt vanaf het eerste doelpunt met de echte opgeslagen task8/6-context; op update2619 passeert deze poort en kiest de oorspronkelijke RNG ff04.'),
        ('Actie10 leest het werkelijk levende D6',[(0x10386,0x103be),(0x103e4,0x103f8)],
         'if(!((owner[0]^a[0])&1u)',
         'w16(a+0x5e,facing);',
         'Alleen de eigen-partijroute met signed ordinal<5 schrijft via SCC.B de lage D6-byte. De andere tak bewaart de onderbroken registerwaarde. TST.B D6 beslist daarna of de BYTE-draai met8 wordt vermenigvuldigd. Na de draw laat10d52/10d7c D6=maskedphase>>2 achter; de host mag de eerste waarde niet gokken.'),
        ('f7a0 telt de originele volledige posecyclus',[(0xf7c6,0xf7ec),(0xf820,0xf832)],
         'case 0xf718:case 0xf7c6:',
         'case 0xf820:',
         'De normale route verdubbelt de oorspronkelijke120 naar240 omdat4107a1 nul is. Na elke afzonderlijke body/overlay-draw en wait1 verlaagt SUBQ.W het globale duurwoord; BGT beslist over de volgende update. De onafhankelijke opname toont precies240 van deze dubbele tekenupdates, gevolgd door de echte40-updatebewegingsstaart.'),
        ('Alleen echte formatieaankomst telt mee',[(0x10698,0x106be)],
         'case 0x10698:',
         'case 0x106b0:',
         'De richtingtest gebruikt een unsigned gewrapt woord. Pas na de volledige10ace-benadering en diens echte RTS verhoogt ADDQ.W4106de met1. De eigenaar valt door naar106be; andere veldspelers springen naar14ba8. Er wordt geen aankomst toegevoegd bij het versturen of accepteren van een callback.'),
        ('ff04 bewaart de BYTE-richting en de levende D5-renderword',[(0xff0e,0xff4a)],
         'case 0xff0e:', 's->entry=0xff4c;break;}',
         'ADD.B/LSR.B/SUBQ.B gebruiken alleen facingbyte5f. De nulroute schrijft D5.w=6; de andere routes wijzigen uitsluitend bit31. D5 hoog levert later de renderword en D5 laag de directe poseverschuiving. De oorspronkelijke snelheidbyte89 wordt naar het hoge byte van41077a gekopieerd, met laagbyte0.'),
        ('De negatieve glijmarker roept de levende A4-callback aan',[(0xff4a,0xff6e),(0xffa6,0xffbc)],
         'case 0xff4c:', 'a[0x89]=r[0x1077a];',
         'JSR(A4) bereikt eerstffa6. De echte30-counter bepaalt of A3 met het signed markerwoord wordt teruggezet en de return wordt verwijderd, of A4 naarffbc wisselt. De volgende marker roept die nieuwe callback aan. Na beweging verlaagt SUBI.W de aparte8.8-snelheid metc0; BPL test het gewrapte teken en MOVE.B schrijft alleen actor89.'),
        ('De glijfinale gaat rechtstreeks naar f5f0',[(0xffbc,0xfff8)],
         'case 0xffc2:', 'goto done;}',
         'De twee poses uitff9c tekenen via10dd6 met de bases opff96. De eerste8-counter verliest de initiële aftelling; de volgende positieve8-entry tekent direct. Het nulwoord springt naarf5f0 zonder de andere40-updatef5d8-staart. De originele geneste callbackreturns worden niet als gewone RTS-afsluiting gebruikt.'),
        ('De officiële aankomst volgt na de laatste draairetour',[(0x7162,0x717a)],
         'case 0x7162:',
         'case 0x7162:',
         'De official tekent en wacht eerst; daarna draait7c24 met vier lage-bytehoekeenheden. Alleen de nulretour verhoogt4106de op7172, wist snelheid en springt naar6fa8. Dit is de eenentwintigste oorspronkelijke aankomst naast de twintig veldspelers.'),
        ('Aftrap-idle hervat de draai pas na de interne yield',[(0x106f8,0x10700),(0x10a8c,0x10aac)],
         'case 0x106f8:',
         'case 0x106fa:',
         'JSR(A4) roept15510 aan, dat zelf een originele wait1 bevat. De vier-eenhedendraai10a8c volgt pas bij hervatting. Bij uitlijning gaat dezelfde update verder naar10700 en het vastebeeld11b8. De registratie10748 bestaat al vanaf106be; een callback kan de idle dus werkelijk onderbreken.')],
      'goal_actor.powergoal_goal_worker_tick':[
        ('De originele PEA bewaart een ongebruikelijk RTS-doel',[(0xcd64,0xcd68),(0xcd76,0xcd7a),(0xcdc0,0xcdc4)],
         'case 0xcd64:case 0xcd76:',
         'out.wait_ticks=1;return out;}',
         'PEA0(PC) pusht letterlijkcd66 ofcd78, het adres van zijn eigen extensiewoord. Een gerichte MAME-instructieproef bevestigt beide stackwaarden. Na de echte yield/RTS geeft C dat adres expliciet terug; het vervangt deze onverwachte ROM-staart niet door een aangenomen retrylus. In de volledige natuurlijke doelpuntopname verlaten beide lijstwerkers hun negatieve count onmiddellijk.')],
      'goal_actor.powergoal_goal_official_dispatch':[
        ('Officialcallbacks bewaren de oorspronkelijke prioriteit',[(0x70e0,0x7108)],
         'uint16_t flags=r16(a);unsigned index=0;',
         'registration(&out,0x70e0);out.finished=1;return out;',
         'BFFFO kiest de eerste gezette bit in het16-bitflagwoord. Een nieuwe index schrijft actor+3c en springt via70a0; dezelfde index of geen flags registreert70e0 opnieuw en keert terug naar de onderbroken taak. Daardoor wordt niet elke geaccepteerde callback24 automatisch een formatieactie.')],
      'goal_actor.stopping_distance':[
        ('De remdrempel heeft een opzettelijke BYTE-optelling',[(0x10b18,0x10b30),(0x7c80,0x7c98)],
         'uint16_t n=(uint16_t)(speed+1u)',
         'return (uint16_t)',
         'Eerst verhoogt ADDQ.W het snelheidswoord; daarna verhoogt ADDQ.B alleen de lage byte van dezelfde D2. LSR.W/ADDX.W bewaart de oneven correctie, vervolgens MULU.W en ADD.W de gewrapte drempel. Deze breedtes zijn afzonderlijk getest rondff/100,7fff/8000 enffff, voor speler en official.')],
      'keeper_state6.powergoal_keeper_state6_continue':[
        ('State6 behoudt de echte slachtofferpointer in A3',[(0x1dcee,0x1dd1c)],
         'v=ptr(ram,state->a3);v[0x3d]|=4;',
         'emit(&out,POWERGOAL_KEEPER_SOUND,0x6c);c[0x34]++;',
         'A3 blijft de oorspronkelijke andere actor na de claim en de yields. De ROM schrijft pendingbit2 en+82, hervat diens taak, vraagt de geregistreerde callback aan en speelt pas daarna6c. Het callbackmask beschrijft alleen echte acceptatie; het wijzigt de volgorde of de slachtofferpointer niet.'),
        ('Herstel wordt als packed5 aangevraagd voor de volgende dispatch',[(0x1dd26,0x1dd62)],
         'contact_finished:',
         'continuation(a,0x0501d914);goto done;',
         'De eindtak schrijft de volledige packedcontinuation0501d914 en voert de oorspronkelijke RTS uit. De zichtbare statewoorden+e2/+e4 blijven nog6 tot de volgende dispatcher het verzoek leest. C voert herstel1d914 niet voortijdig in dezelfde interval uit.')],
      'keeper_state6.opponent_render':[
        ('De slachtoffer-cache bewaart hoogte in plaats van schaal',[(0x21380,0x213aa)],
         'uint8_t *v=ptr(ram,address);uint16_t x=',
         'render(out,v,address,image);',
         '45fa ontvangt de eigen XYZ van de actor in A3 en laat D4 met diens hoogte staan. MOVE.L D4 naar+54 bewaart dus de tekenuitgebreide hoogte, niet de projectieschaal uitD0. Het beeld is146e+(volledig facingwoord>>5), met de eigen actor-renderword. Deze ongebruikelijke cachewrite blijft apart van de normale keepercache.')],
    })
    definitions.update({
      'camera.powergoal_camera_follow_tick':[
        ('Opdrachten behouden hun voorrang en levende A6-toestand',[(0x6b46,0x6b54),(0x6988,0x6996),(0x6996,0x6a40),(0x6936,0x6942)],
         'while(r[0x1013e]){',
         'break; /* Original6936 clears one other command and enters6b54. */',
         'BFFFO kiest de hoogste aangevraagde bit. Bit7 wisselt het levende A2-doelwit; bit6 schrijft de breukdelen, stappen en timer op A6+20..28; bit5 gebruikt A6+2a..32 voor verschuiving. Deze handlers keren in dezelfde oorspronkelijke interval terug naar6b3e. Een lagere bit volgt6936 en verlaat juist die opdrachtlus. De lokale bytes blijven over de echte974-yields bewaard.')],
      'camera.follow_acceleration':[
        ('Inhaalversnelling behoudt BYTE-optelling en signed WORD-overflow',[(0x6e10,0x6e5a)],
         'uint16_t v=r16(speed);',
         'return v;',
         'De stopdrempel gebruikt eerst ADDQ.W en daarna ADDQ.B: de tweede optelling mag de hoge byte niet veranderen. LSR.W levert zijn oorspronkelijke carrycorrectie. In de afremtak gebruiken SUBQ.W/BLE/BGT N xor V; een gewrapte8000→7ffe is daardoor geen positieve afstand. C vergelijkt de gesigneerde waarde vóór aftrekken, naast de daadwerkelijke gewrapte RAM-write.')],
      'camera.powergoal_camera_projection_tick':[
        ('Gedeeltelijke herbouw begint bij de kleinste geldige horizonrij',[(0x4520,0x456a)],
         'uint16_t candidate=(uint16_t)(product/d0),old=r16(r+0xfc3e);',
         'w16(r+0xfc32,0);w16(r+0xfc38,224);',
         'DIVU.L levert de nieuwe kandidaat. De unsigned vergelijkingen met223 behandelen de oude en nieuwe rij afzonderlijk; zijn beide geldig, dan kiest CMP.W/BCC op4562 de kleinste. Alleen die benodigde rijstaart wordt via47d0 vernieuwd. Daarna worden de tijdelijke start en lengte weer0 en224, zonder de gecachte verticale posities voortijdig gelijk te trekken.')],
      'camera.powergoal_camera_settle_tick':[
        ('Taak36 telt alleen werkelijk passende camerastanden',[(0x6e78,0x6ea0)],
         'if(r16(r+0xfc2a)==0x68&&r16(r+0xfc2c)==0x58)',
         'out.wait_ticks=1;return out;',
         'De beide CMP.W-tests moeten tegelijk slagen voordat SUBQ.W de levende D0-teller vermindert. Een afwijkende stand wacht één update en behoudt de teller. De signed BGT bewaart ook de overflowgrens; de laatste echte vermindering schrijft033e=ff en eindigt viaJMPb18. De host mag deze voltooiing niet vervangen door dertig verstreken frames.')],
    })
    definitions.update({
      'keeper_route.powergoal_keeper_route_continue':[
        ('De balrichting verandert eerst een byte en daarna een woord',[(0x1d870,0x1d894)],
         'powergoal_keeper_polar p=powergoal_keeper_geometry(',
         'w16(c+10,p.angle);w16(a+0x5e,p.angle);w16(a+0xec,quantize(p.angle));',
         'MOVEM.W leest de actuele balpositie. SUB.W vormt beide relatieve coördinaten en 4dce levert het hoekwoord. De ROM schrijft dat volledige woord naar A6+0a en actor+5e. Daarna verhoogt ADDI.B uitsluitend de lage byte met 16; LSR.W deelt het volledige resultaat door 32 voor de richtinggroep op +ec. De C-helper quantize bewaart precies deze verschillende breedtes.'),
        ('Een contactreactie vraagt een volgende state aan en retourneert',[(0x1d8d8,0x1d914)],
         'powergoal_keeper_result hit=powergoal_keeper_contact(',
         'if(a[1]&0x40u){continuation(a,0x1d914);goto done;}',
         '213aa kan een claim of afweer opleveren. Na een geslaagde claim zet 2b22a het echte balbezit. Contextbyte +35 vraagt vervolgens state 7 met continuation 1d900 aan en voert RTS uit; die nieuwe state wordt pas door de volgende dispatcher geïnitialiseerd. Zonder die reactie en met bezit schrijft de routine 1d914 en retourneert eveneens, zodat de bestaande herstelstaart pas in de volgende interval loopt.')],
      'keeper_route.chase_area':[
        ('De benaderingszone heeft signed moeilijkheid en unsigned X-grenzen',[(0x22b32,0x22bb6)],
         'uint16_t minimum=0x1800;',
         'return abs16(x)>=minimum',
         'NEG.W vormt de gewrapte X-magnitude; de twee X-grenzen gebruiken unsigned carryvergelijkingen. De moeilijkheid wordt signed met 10 vergeleken. Voor een AI-team vanaf die grens of bij globale bit 6 verschuift de minimum-magnitude van 0x1800 naar 0x1700. De Y-grenzen 0x0700 en 0x1900 zijn signed en inclusief. De C-voorwaarde behoudt deze verschillende interpretaties.')],
      'field_action.move':[
        ('De levende D6-snelheid blijft over alle echte yields behouden',[(0x32906,0x32924)],
         'if(slow){s->speed=',
         'w16(a+4,s->speed);w16(a+6,',
         '32906 verlaagt D6.w en klemt uitsluitend bij een negatief resultaat op nul; de ingang 3290c slaat die vertraging over. Dezelfde D6 wordt naar actor+4 geschreven en aan 2062 doorgegeven. Die helper gebruikt MULS.W, twee verdubbelingen en SWAP; beide resulterende delta’s worden met ADD.W in de actorpositie verwerkt. De native coroutine bewaart D6 als 16-bit speed tussen de yields op 974.')],
      'field_action.contact':[
        ('De contactindex behoudt de oorspronkelijke hoge hoekbyte',[(0x328c6,0x328de)],
         'uint16_t index=r16(a+0x70);',
         'if(distance<r16(a+0x72)||r16(r+0x10090))return;',
         'SUB.B, ADDI.B en LSR.B veranderen alleen de lage byte van het geladen hoekwoord. Het daaropvolgende PC-indexadres gebruikt het volledige gesigneerde D0.w, vermenigvuldigd met 2, vanaf 328e6. De tabelwaarde wordt unsigned vergeleken met actor+72. De C-code bewaart de hoge byte en leest dezelfde oorspronkelijke ROM-bytes, ook buiten de gebruikelijke lage-byte-index 0..15.')],
      'field_action.hold_position':[
        ('De bal gebruikt echte richtingoffsets en de actorhoogte',[(0x327c2,0x327ea)],
         'uint16_t direction=r16(a+0x5e);',
         'w16(r+0x13b52,(uint16_t)(r16(a+10)+0x120u));',
         'De byteafronding en LSR.B behouden de hoge richtingbyte. MOVEM.W leest vervolgens het oorspronkelijke paar X/Y-offsets op 32894 met een gesigneerde woordindex maal 4. De ROM telt die offsets bij de actuele actorpositie en telt 0x0120 bij de eigen actorhoogte. Alle drie balcoördinaten worden in dezelfde interval geschreven, na het body- en schaduwverzoek.')],
      'field_action.launch':[
        ('Vrijgave gebruikt de oorspronkelijke ongecurveerde ingangen',[(0x327f6,0x32848)],
         'uint16_t angle=r16(a+0x5c);int shot=r16(a+0x8a)!=0;',
         'out->player.kicked=out->fault_entry?0u:1u;',
         'Actor+8a kiest de beide echte uitgangen. Niet-nul berekent de schothoek via 303ba en roept 2afa6 aan met de oorspronkelijke lage/hoge impuls. Nul kiest 0x0500/0x0900 en 0x22/0x2a voor 2b0e2. Deze actie gebruikt de ongecurveerde ingangen rechtstreeks. De bestaande releasehelpers voeren dezelfde bezit-, bal-, geluid- en baanwrites uit; de actie vervolgt daarna haar oorspronkelijke uitzwaai.')],
      'field_action.powergoal_field_action_tick':[
        ('De gedeelde opstaart eindigt met een echte RTS',[(0x32ee8,0x32f30)],
         'case 0x32ee8:',
         'render(&out,a,0x1796e,base,s->pose);goto yielded;}',
         '32ee8 initialiseert de levende A3 naar 32f30 en D5.w naar 0. Elke interval verlaagt eerst actor+58; een negatief resultaat leest het volgende duurwoord en de volgende pose. De negatieve eindmarker wist alleen actorbits 7 en 5 en voert RTS 32f2e uit. De C-coroutine bewaart A3 en D5 als sequence en pose en meldt die exacte return, waarna de oorspronkelijke selectorcaller in dezelfde actorupdate verder kan lopen.')],
      'field_action.powergoal_field_action_images':[
        ('De eigen actiebeelden gebruiken zes bases en volledige richtingwoorden',[(0x32946,0x32986)],
         'uint16_t slot=(uint16_t)(lod+',
         'out.body_render_word=r16(a+0x20);out.body_visible=1;out.shadow_requested=1;out.shadow_graphic_id=0x3d5;',
         'Een projectieschaal onder 0x00020000 wordt verdubbeld en kiest drie extra slots bovenop de echte LOD. De richtingoffset komt uit 32996, geïndexeerd met het volledige facingwoord >> 5; daarna wordt het letterlijke posewoord opgeteld bij de base uit 329a6. Het hoge renderwoord komt ongewijzigd uit actor+20. Deze pure keuzehelper beschrijft de beeldkeuze; de projectie, cachewrites en daadwerkelijke videowachtrij zijn afzonderlijk gekoppelde grenzen.')],
    })
    definitions.update({
      'front_ball.contact':[
        ('Afstand is unsigned; beide hoogtegrenzen zijn afzonderlijk signed',[(0x31bb0,0x31bd6)],
         'if((r[0x13b48]&128u)||r16(a+0x72)>0xf0u)return;',
         'h=(uint16_t)(h+0x1e0u);if(sw(h)<sw(ball)||r16(r+0x10090))return;',
         'BMI weigert een reeds bezeten bal en BHI vergelijkt actor+72 unsigned met 0x00f0. De twee volgende ADDI.W-bewerkingen wrappen elk afzonderlijk. BGT/BLT vergelijken de resulterende woorden signed met de balhoogte. De C-code bewaart daarom twee gewrapte grenswoorden; één vergelijking met een onbegrensde hosthoogte zou bij overflow afwijken.')],
      'front_ball.move':[
        ('Levende registers sturen woordbeweging en de sprongaccumulator',[(0x31bf2,0x31c1a)],
         'uint8_t angle=(uint8_t)r16(a+0x5e);',
         'w16(a+10,(uint16_t)((z>>1)|(z&0x8000u)));s->impulse=(uint16_t)(s->impulse-3u);',
         'D6.w wordt naar actor+4 geschreven en voedt de oorspronkelijke 2062-verplaatsing. De X/Y-delta’s worden met ADD.W verwerkt. ADD.W telt daarna D7.w bij actor+9a op; ASR.W maakt daar de gesigneerde actorhoogte van en SUBQ.W verlaagt D7 met 3. speed en impulse bewaren precies die twee woorden over iedere echte yield.')],
      'front_ball.hold_position':[
        ('Vier houdposities behouden dezelfde hoge indexbyte',[(0x31882,0x318a6),(0x318c2,0x318e6),(0x31a76,0x31a9e),(0x31abe,0x31ae6)],
         'uint16_t direction=r16(a+0x5e);',
         'w16(r+0x13b52,(uint16_t)((airborne?r16(a+10):0)+(second?0x1a0u:0x200u)));',
         'ADDI.B 16 en LSR.B 5 bewerken uitsluitend de lage richtingbyte. MOVEM.W gebruikt vervolgens de volledige gesigneerde D0.w maal 4 voor de oorspronkelijke X/Y-tabellen op 3198e of 319ae. De staande route schrijft absolute hoogte 0x0200 of 0x01a0; alleen de sprongroute telt de huidige actorhoogte erbij op, met woordwrap.')],
      'front_ball.launch':[
        ('Staand en springend schot hebben verschillende originele impulsen',[(0x318f8,0x31944),(0x31af8,0x31b44)],
         'uint16_t angle=r16(a+0x5c);int shot=r16(a+0x8a)!=0;',
         'out->player.kicked=out->fault_entry?0u:1u;',
         'De schotingangen gebruiken 303ba en daarna rechtstreeks 2afa6. Zij hebben dezelfde snelheden 63/65 maar verschillende volledige verticale LONG-waarden voor staan en springen. De passingangen gebruiken rechtstreeks 2b0e2 met de oorspronkelijke afstand en snelheid. Beide directe helpers wissen de curveflag en vragen precies één geluid 69 of 68 aan; er is hier geen extra luchtbalwrapper.')],
      'front_ball.powergoal_front_ball_tick':[
        ('Staand voorbereiden verandert de levende D6/D7 niet',[(0x31810,0x31840)],
         'case 0x31810:case 0x31818:',
         'w16(a+0x5e,r16(a+0x70));w16(a+0x58,16);w16(a+0x5a,0);s->continuation=0x31840;break;',
         'De twee ingangen verschillen in actor+8a. Daarna worden actieveld 0836, flag5, actor+88, actor+4, facing+5e en de eerste teller/pose gezet. Facing komt uit actor+70. Geen instructie leest of schrijft de levende D6/D7; de native coroutine bewaart die woorden zonder ze als snelheid of impuls van deze staande actie te interpreteren.'),
        ('Landing vraagt geluid vóór het eerste grondherstelbeeld',[(0x31b5c,0x31bb0)],
         'case 0x31b5c:',
         'render(&out,a,0);goto yielded;',
         '31bf2 beweegt eerst en TST.W/BMI controleert daarna de actuele hoogte. Bij landing worden teller 16, pose 3, flag5, actorhoogte en actor+4 aangepast. Geluid 74 gaat vóór het eerste herstelbeeld uit 31c1a. De herstelcounter daalt in dezelfde interval. Alleen de echte RTS 31bae beëindigt de coroutine; er volgt geen verzonnen reset of extra yield.')],
      'front_ball.powergoal_front_ball_images':[
        ('LOD nul behoudt de oorspronkelijke basis en ruwe schaal',[(0x179da,0x17a32)],
         'out.shadow_requested=1;out.shadow_graphic_id=0x3d5;',
         'out.body_render_word=r16(a+0x20);out.body_visible=1;return out;',
         'De unsigned woordclip gebruikt (x+224)<448 en (y+128)<384. Alleen een niet-nul LOD met schaal onder 0x00020000 verdubbelt de conversieschaal en kiest het vierde basiswoord; LOD 0 behoudt de eerste basis en de ruwe schaal. ADDI.B 16 gevolgd door LSR.W 5 bewaart het volledige richtingwoord. De schaduw blijft een afzonderlijk grondverzoek, ook bij bodyclip.')],
      'official_contact.powergoal_official_contact_tick':[
        ('De contactkeuze gebruikt een gesigneerde actorbyte',[(0x738a,0x73a6)],
         'case 0x738a:{',
         'if(sb(owner[0x4a])>32||(r[0x13b48]&1u)){s->entry=0x74c4;break;}',
         'De memory-indirecte CMP.B leest byte +4a van de actor via A5+1b8a. BGT is signed: waarden 80..ff gelden hier niet als groter dan 32. Daarnaast kiest ballflag0 de alternatieve ingang 74c4. C volgt beide oorspronkelijke takken voordat geluid 80 of 94 wordt aangevraagd.'),
        ('De impulsgrens gebruikt BPL na CMP, geen signed maximum',[(0x73b0,0x73c6)],
         'sound(&o.match,0x80);word(&s->d7,r16(a+0x26));',
         'word(&s->d7,(uint16_t)(s->d7*2u));w16(a+0x38,0);w16(a+0x30,0);',
         'MOVE.W behoudt eerst de hoge registerhelft. CMP.W met 32 gevolgd door BPL test uitsluitend het tekenbit van de gewrapte aftrekking. De gevallen 8000..801f verschillen daardoor van een gewone signed max. Alleen de clamp gebruikt MOVEQ 32 en wist de hoge helft; de daaropvolgende ADD.W verdubbelt uitsluitend het lage woord.'),
        ('De fase komt uit de hoge actorbyte en telt als byte bij de beeldbasis',[(0x73d4,0x73ea)],
         'uint16_t base=r16(p+0x7384u+',
         'draw(&o,a,0x7bd6,0x7384,base,pose,graphic,0,POWERGOAL_GOAL_BODY);',
         'MOVE.B op actor+38 leest de hoge byte van het big-endian fasewoord. ANDI.B 7 vormt de pose. ADD.B verandert daarna uitsluitend de lage byte van de gekozen LOD-basis, zodat de hoge basisbyte bij carry behouden blijft. Een normale woordoptelling of de lage fasebyte zou andere graphics opleveren.'),
        ('De landingssprong bewaart ADD.W-overflowvlaggen',[(0x7286,0x7294)],
         'int32_t sum=sw(r16(a+0xa))+sw(r16(a+0x32));w16(a+0xa,(uint16_t)sum);',
         'w16(a+0x32,(uint16_t)(r16(a+0x32)-2u));',
         'De originele BLE volgt direct op ADD.W en gebruikt N xor V en Z. Alleen het teken van de gewrapte hoogte is dus onvoldoende. C bewaart de volledige gesigneerde som voor de tak, schrijft tegelijk het gewrapte woord naar actor+0a en verlaagt de impuls uitsluitend wanneer de originele landingssprong niet wordt genomen.'),
        ('De callback wordt tijdens de herstelreeks opnieuw geregistreerd',[(0x7330,0x7350)],
         'case 0x7380:case 0x7330:',
         'if((uint16_t)s->d7&0x8000u){word(&s->d7,(uint16_t)sb((uint8_t)s->d7));register_callback(&o.match);r[0x10150]=0;}',
         'Na SUBQ.W/BGT leest de ROM het volgende countwoord via de levende A3. Nul springt naar de gedeelde 6fa8-staart. Een negatief markerwoord ondergaat EXT.W van de lage byte en registreert 70e0 via b7e; vervolgens wordt A5+0150 gewist. De resterende herstelbeelden blijven deel van dezelfde coroutine terwijl een latere callback weer mogelijk is.'),
        ('De alternatieve reactie vraagt twee geordende beelden',[(0x74ec,0x7506)],
         'uint16_t base=r16(p+0x7438u+',
         'draw(&o,a,0x7bd6,0x7438,base,(uint16_t)(pose+15u),(uint16_t)(graphic+15u),0,POWERGOAL_GOAL_OVERLAY);',
         'De LOD-basis op 7438 en het posewoord onder A3 vormen de eerste graphic. Daarna verhoogt ADDI.W D0 met exact 15 en volgt een tweede 7bd6-verzoek vóór de yield. C bewaart body en overlay afzonderlijk en in dezelfde volgorde; de tweede afbeelding is geen vervanging van de eerste.')],
      'official_contact.draw_sequence':[
        ('Twee D5-helften kiezen basisfamilie en richtingoffset',[(0x71d0,0x71ea),(0x735c,0x7378)],
         'uint16_t index=(uint16_t)(r16(r+0xfc48)*2u+(s->d5>>16));',
         'uint16_t graphic=(uint16_t)(base+pose+(uint16_t)s->d5);',
         'D5 is een volledig 32-bit register: de hoge helft wordt na SWAP bij tweemaal de LOD geteld voor de gesigneerde ROM-index, de lage helft wordt later bij de beeldbasis en het posewoord opgeteld. De native state bewaart beide helften over alle yields en hergebruikt de letterlijke tabellen op 717a en 7186.')],
      'official_contact.powergoal_official_contact_project':[
        ('Afgeclipte body laat de projectiecache ongemoeid',[(0x7bd6,0x7bea),(0x7c08,0x7c24)],
         'if((uint16_t)(x+224u)>=448u||(uint16_t)(y+112u)>=368u)return 0;',
         'w16(a+0x28,x);w16(a+0x2a,y);return 1;',
         '7c08 vergelijkt beide gewrapte coördinaten unsigned. Bij afwijzing slaat ADDQ.W op A7 de callerreturn over, zodat 7be0 zijn MOVEM.W-cachewrite niet uitvoert. Bij zichtbaarheid worden exact actor+28/+2a geschreven. Deze pure helper reconstrueert de clip/cachegrens; de projectiematrix, schaalconversie en oorspronkelijke videowachtrij blijven afzonderlijke grenzen.')],
    })
    count=0
    for r in records:
        specs=definitions.get(r['id'],definitions.get(r['c_function'],[]))
        r['block_links']=[]
        definition=r['c_definition'];lines=definition['text'].splitlines()
        starts=set(r['instruction_addresses'])
        ends={q['end_exclusive'] for q in r['ranges']}
        for title,ranges,start,end,explanation in specs:
            a=next((i for i,line in enumerate(lines) if start in line),None)
            if a is None:raise AssertionError((r['id'],'missing C block anchor',start))
            b=next((i for i in range(a,len(lines)) if end in lines[i]),None)
            if b is None:raise AssertionError((r['id'],'missing C end anchor',end))
            for lo,hi in ranges:
                assert lo in starts and (hi in starts or hi in ends),(r['id'],hex(lo),hex(hi))
            r['block_links'].append(dict(title=title,ranges=ranges,
                c_start_line=definition['start_line']+a,c_end_line=definition['start_line']+b,
                explanation=explanation))
            count+=1
        # New subsystem maps can own reviewed links, including exact aliases.
        # Unlike a text-search heuristic, both the C symbol and its statement
        # anchor are explicit; every opcode endpoint is checked above/below.
        for block in r.get('explicit_asm_c_blocks',[]):
            symbol=block.get('c_function',r['c_function'])
            definitions_by_symbol={r['c_function']:r['c_definition'],**r['alias_definitions']}
            if symbol not in definitions_by_symbol:
                raise AssertionError((r['id'],'unknown explicit block C symbol',symbol))
            target=definitions_by_symbol[symbol];target_lines=target['text'].splitlines()
            start=block['c_anchor'];end=block.get('c_end_anchor',start)
            a=next((i for i,line in enumerate(target_lines) if start in line),None)
            if a is None:raise AssertionError((r['id'],symbol,'missing explicit C anchor',start))
            b=next((i for i in range(a,len(target_lines)) if end in target_lines[i]),None)
            if b is None:raise AssertionError((r['id'],symbol,'missing explicit C end anchor',end))
            lo,hi=block['start'],block['end_exclusive']
            assert lo in starts and (hi in starts or hi in ends),(r['id'],'explicit block',hex(lo),hex(hi))
            explanation=block['meaning']
            r['block_links'].append(dict(title=block.get('title',explanation.split(';')[0]),
                ranges=[(lo,hi)],c_start_line=target['start_line']+a,c_end_line=target['start_line']+b,
                c_function=symbol,explanation=explanation,origin='explicit_reviewed_subsystem_map'))
            count+=1
    return count
