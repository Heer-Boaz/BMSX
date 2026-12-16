# World 2.2O → 2026 | portmatrix

| Controle | Bereik | Uitkomst |
|---|---|---|
| CPU-index | main 844, sound 83 ingangen | Index ≠ gecontroleerde functies |
| Taak 7 | 37 aanmeldingen via 009F0, 009E6 en 00A60 | 33 unieke stackdoelen; daarnaast twee indirecte invoerhandlers via 089B4 |
| Landen-AI | 40 dispatchposities | 10 × 2F7BE, 30 × 305A4 |
| Zonder bal | 2FC14–3009F ↔ 30A20–30EAB | 315/315 gedecodeerde instructies gelijk na herleiding van sprongdoelen; geen tweede Lua-routine nodig |
| Veldtaken | 23FB4–2400B | 22 posities, 19 verschillende ingangen |
| Geluid | C00000–C3FFFF | Bank, aanroepen en EN-uitvoering hieronder; geen volledige scène- of mixpariteit |

## Ontbrekend of afwijkend

| Prio | ROM | Voorwaarde | Verschil met de cart | Eigenaar |
|---|---|---|---|---|
| P1 | 2F936 / 3071C | Pass zonder directe druk | Grens rol 3 versus 2; cart gebruikt altijd 3 | attack_ai.lua · decide |
| P1 | 2F978 / 3075E | Dribbel richting ontvanger binnen E00 | Zelfde verschil; rol 3 van de tweede groep loopt niet richting ontvanger | attack_ai.lua · start_carry |
| P1 | 2F834–2F8AC / 3061A–30692 | Eerste balcontact op middenveld | Cart sluit passen altijd uit. ROM laat de beslisroute toe bij ronde-index 2: klok & 3 = 0; 3: klok & 3 ≠ 0; 4–5: klok & 7 ≠ 0; 6: klok & F ≠ 0; 7: altijd | attack_ai.lua · decide |
| P1 | 2F994–2FA16 / 30780–30802 | Ronde ≥ 2, afstand ≤ 240 + 8 × (niveau + tegendoelpunten), hex basis | Alleen 2EC14 aanwezig; selectie 2ED32 ontbreekt | attack_ai.lua · start_carry |
| P1 | 2ED32–2EDC2 | Korte dribbel onder druk | Tweede verdediger binnen 300 + 8 × (niveau + tegendoelpunten), hex basis; 49/64 stuurwaarden van 2EDC4 verschillen van 2ECB2; +2 per loopstap ontbreekt | prepare_cart.py · geometry.lua · positioning.lua |
| P1 | 2F926–2F932 → 2E954 | Ronde ≥ 4, druk, ontvanger en eerste verdediger in dezelfde richting | Geen zoekslag door drie alternatieven op afstand 300–800 buiten beide gedekte richtingen | attack_ai.lua · decide |
| P1 | 2EA24–2EA50 | Alternatief gevonden | Teamcursor +1 en pass zonder normale lange-passkeuze ontbreken | attack_ai.lua · pass |
| P1 | 2E9D4–2EA20 | Geen alternatief | Geen gerichte pass naar het doel met bereik 1500 en snelheid 34 + ronde (decimaal) | attack_ai.lua · attack.lua |
| P1 | 1B14A–1B178 | Na rode kaart | Tweede oproep 17554 vóór de vertrekpauze ontbreekt; alleen geel activeert regroup_defence | restart_sequence.lua · departure/disperse |
| P2 | 9D9E → 9E9E / BC4A | Na duel of vrijgave kaart | Flank-shot: kijkrichting wijkt af bij speler 1 vanaf 2783 en speler 12 vanaf 2998 | footballer.lua · discipline.lua |
| P2 | 20948 / 20A3C | Scheidsrechter | X wijkt 2 veldeenheden af bij de kaart, 1 na uitwijken | referee/movement.lua |
| P2 | 23334 | Bank, flank-shot | RNG-wijziging op 3055 in plaats van 3059; oorzaak open | touchline.lua |
| P2 | 86AA–86FA / 870E | Titel zonder munt | Landenloting aanwezig, geen overgang naar demonstratiewedstrijd | cabinet.lua · cup.lua |
| P2 | 3077A / 309B2 / 309EA / 30A04 | Tweede AI, 1B11 ≠ 0 in attract | Omzeilt korte dribbel en selecteert AEA6 bij bepaalde schoten; niet als betaalde spelregel invoeren | cabinet.lua · attack_ai.lua |

## Bereikbaarheid eerst vaststellen

| ROM | Selectie | Cart | Bewijsgrens |
|---|---|---|---|
| 2F8C0 / 306A6 | Spelersbyte +1A = 0 of 3 | Geen uitsluiting van drukberekening | +1A was FF in alle 22 slots van drie flank-shot RAM-opnamen |
| 30000 / 30E0C | +1A = 1 | Rechtstreeks BE58 → B352 ontbreekt; sliding zelf bestaat | Attract 08924; betaalde route nog toetsen |
| 2F312–2F324 | +1A = 2, open spel | Tweede X-tabel 2F35A wel ingepakt, niet geselecteerd; 11/12 waarden verschillen | D48A → D4AC schrijft 2 na selectie; uitvoering World nog toetsen |
| A8D6–A900 | +1A = 5 | Afzonderlijke passvariant niet aangetoond | Attract 08924; betaalde route nog toetsen |
| 18032–18040 | 2914 ≠ 0 | Afwijkende wachtteller niet teruggevonden | 2D9BE start op 21; 2D648–2D65A telt af |

## Veldtaken | 24016

| Slot (decimaal) | ROM | Cart | Status |
|---|---|---|---|
| 0 | 9D9E | footballer.lua | Deels · terugkeer na contact |
| 1–2 | 24448 | discipline.lua · card_reactions.lua | Aanwezig · kaartreactie |
| 3–5 | 24542 | discipline.lua · card_reactions.lua | Deels · Y-teken bij protest wijkt af |
| 6 | 245F4 | card_exit.lua | Aanwezig · vertrek |
| 7 | 247A0 | discipline.lua · release | Deels · kijkrichting |
| 8 | 1780A | formation.lua · restart_sequence.lua | Deels · oproep na rood |
| 9 | 17840 | field_restart.lua | Aanwezig · ingooi |
| 10 | 17AE8 | field_restart.lua | Aanwezig · hoekschop |
| 11 | 17E9E | footballer/free_kick.lua | Deels · teller 18032 |
| 12 | 1810C | footballer/free_kick.lua | Aanwezig · muur |
| 13 | 173D4 | celebration/defeated.lua | Aanwezig · verliezende partij |
| 14 | 24AC6 | rules/celebration.lua · celebration/lead.lua | Aanwezig · vieringskeuze |
| 15 | 25426 | celebration/support.lua | Aanwezig · groepsloop |
| 16 | 251C6 | celebration/ | Varianten afzonderlijk controleren |
| 17 | 174DC | Wachten op 27D1 | Toewijzing open |
| 18 | D174 | footballer/assistance.lua | Aanwezig · ploeggenoot helpt |
| 19 | 19444 | game/discipline.lua | Aanwezig · hervatting na strafschop |
| 20 | 25044 | celebration_motion.lua | Deels · Y-begrenzing aanwezig, overige takken open |
| 21 | 2548A | Loopdoel 1100,1500 | Toewijzing open |

## Rendering | World 2.2O

| Onderdeel | ROM | Status | Verschil of controle |
|---|---|---|---|
| Herhaling · spritehistorie | 30F0–3124 / 3184–31C2 | 🔴 | Directe én gesorteerde sprites ontbreken in de opname. ROM schrijft records van 8 bytes op 418000 met een 16-bits ringpositie. |
| Herhaling · camera | 31C2–31FA | 🔴 | Twee records per beeld voor scroll, camera en actiemarkering ontbreken. |
| Herhaling · opname stoppen | 17062–1706C / 30F6 / 317C | 🔴 | Na de goal nog tien ticks opnemen. MAME World 2.2O, flank-shot: goal op tick 3704, opname uit op 3714; ringpositie blijft 0x7448 tot tick 4414. |
| Herhaling · actiemarkering | 7D8E / A91E / A606–B2A6 / C6C6 / 209F2 → 31DE–31E6 | 🔴 | Eén woord per beeld: 0xFF, 0x20, 0x40 of 0x80. De laatste schrijfopdracht bepaalt de waarde; na overname wordt 1B2C gewist. |
| Herhaling · toelating | 17148–17156 / 10204–10208 | 🔴 | Ploegbyte +3 van de doelpuntenmaker moet ongelijk nul zijn en 40F557 negatief. MAME flank-shot, frame 3955: ploegbyte 410E73 = 0. De ring bevat 207 beelden met samen 0x40 + 0x40 + 0x20 = 0xA0, maar geen replaystart waargenomen. |
| Herhaling · selectie | 17156 → 10204–10274 | 🔴 | Som over maximaal 210 beeldgrenzen, niet over 210 sprites. Stop bij de nulmarkering. Vereist som ≥ 0xA0 en 1B38 = 0; afwijzing op deze controle wist 1B38. |
| Herhaling · start en einde | 10242–10268 / 3C52–3C58 / 10508 | 🔴 | Na selectie wachten tot 27C8 nul is. Daarna vraagt 1B37 de herhaling aan en wacht de doelpuntroutine tot de afspeeltaak die vlag wist. |
| Herhaling · afspeelrichting | FFB0 / 1036A–1039E | 🔴 | Exact 0x40 zet 1B33 en 1B34; exact 0x80 activeert de terugspoelroute na de eindpauze. Geen bitmaskers: 0xFF doet geen van beide. |
| Herhaling · afspelen | 3C58 → 10276 / FED0–FF48 | 🔴 | Geen lezer van de ring, pauze of dubbele stap in de cart. |
| Herhaling · bediening | 1033C → 10512–10550 | 🔴 | Geen afbreken via bit 4 van de geselecteerde speler. |
| Attract · invoer | 87F0 → 895E–89B4 | 🔴 | Geen herkenning van de twee reeksen op 8A9E en 8AAE. |
| Attract · verborgen beelden | 89B6 / 89DE | 🔴 | Inschuivende sprite 1639 en afzonderlijk scherm met 300 ticks wachttijd ontbreken. |
| Titel · stroken, speler en jaartal | 39F46 / 3A078 / 3A51A / 3A572 | 🟢 | video/title.lua · MAME 1811, 1931, 1986 en 2070: per beeld 71680/71680 actieve pixels gelijk in RGB555. |
| Titel · bal en logo | 3A23A / 3A288 | 🟡 | MAME 1871: 70900/71680 gelijk; rechterdeel vanaf x=150 volledig gelijk. |
| Titel · sterren | 3A214 → taak 3E → 3A8A4–3A9CE | 🔴 | 64 slots, vier animatiereeksen, eigen startvertraging, kleurwisseling en sprites vanaf 14C6 ontbreken. |

## Actiekeuze | in flank-shot uitgeschakeld | taak 7 → 2D8F2 → 9E2E

| ROM | Onderdeel | Status | Verschil of controle |
|---|---|---|---|
| 2E002 / 2E018 → 2E0D6–2E11A | Start per deelnemer | 🔴 | Initialisatie van keuzerecords, 6 punten en aanroep van 2D8F2 ontbreken. |
| 2D8F2 / 2D97C–2D990 | Beschikbaarheid | ⚪ | World flank-shot: 4114A1 = 8D in RAM-opnamen 2800, 2955 en 3853. Bit 3 blokkeert 2D8F2 en 088F2. Andere instellingen nog open. |
| 2D9BA–2DA02 / 2D648–2D686 | Tijd en weergave | 🔴 | Teller 2914, spelergebonden sprite vanaf 162A en koppeling aan wachttijden ontbreken. |
| 2DB0A–2DB18 / 2E1D2 / D4BA | Keuzewaarden en kosten | 🔴 | Zeven acties met kosten 1, 1, 2, 2, 3, 4, 6. Geen overeenkomstige puntenafschrijving in de cart. |
| 08818 → 088F2–08932 | Demonstratie | 🔴 | Na de teller kopieert 08924 de keuze naar +1A van tien spelers; waarde 3 opent de tak naar 30280. |
| 09E26–09E2E / D31A | Spelersbesturing | 🔴 | Dispatcher op +21 ontbreekt. Losse basisacties zijn geen vervanging van de selectie. |
| D336 / D3A2 | Keuze 0 / 1 | 🔴 | Tijdelijke versnelling respectievelijk directe sliding via actieknop. |
| D48A–D4B6 | Keuze 2 | 🔴 | Installatie op alle tien veldspelers; 0708 als teller, +1A = 2. |
| D46E / D43E / D3D4 | Keuze 3 / 4 / 5–6 | ⚪ | Schrijfacties op +A4, schot via A66A en twee routes naar D262 afzonderlijk vergelijken. |

## Rendering | aanvullende controle taak 7 en herhaling

| Onderdeel | ROM | Status | Verschil of controle |
|---|---|---|---|
| Startscherm · regelkleuren | 1B56E → 1CF6C / 1CFDA | 🟡 | 383B 4320 FF28: PC 1CFDC − D8 = 1CF04. title_art.py begint op 1CF02 (RTS). Bij dezelfde rij-index en CLUT-begrenzing wijken 62/224 bankkeuzes af vóór groepering door de renderer. |
| Landenkeuze · uitzoom | 1B8D4 → 1BBE8–1BC32 | 🔴 | Zes profielen vanaf 1B978, stap 68 hex, elk 10 ticks. video/selection.lua schaalt de voorgrond; illustrations.background gebruikt steeds de vaste starttabel. |
| Herhaling · achteruit | FFB6–FFFA / 1039A–10410 | 🔴 | Terugstappen via beeldgrenzen en wisselen van afspeelrichting ontbreken ook in de automatische route. |
| Herhaling · terugkeer | 1043A–1050E | 🔴 | Einde en afbreken komen samen op 1043A. Cameraterugkeer, herstart van taken 1F/25 en vrijgave van de ploeg ontbreken als replayfase. |
| Herhaling · handmenu | 10010–10202 | ⚪ | STOP, RECORD, PLAY, PAUSE, FF, REW. Geen externe ingang aangetoond; niet verwarren met automatische taak 48 op FEC8. |

## Geluid | World 2.2O → cartbank

| ROM | Controle | Aanwezig | Verschil / grens |
|---|---|---|---|
| 18A8–18B0 / 7F948–7FBCF | 162 descriptoren, maximum A1 inclusief | 92 expliciete mappings | 70 zonder eigen mapping; niet hetzelfde als 70 ontbrekende geluiden. Besturingsberichten, alternatieve volumes en ongebruikte ingangen meetellen als muziek zou onjuist zijn. |
| Type 02 | 89 effecten | 46 via effects.csv → sound_bank.py | 43 zonder eigen effect. |
| Type 00 | 51 starts, 45 unieke sequence-ID's | 32 starts: 13 en_music.py, 12 sound_bank.py, 7 stadium_sound.py; 29 unieke sequences | Niet geselecteerde sequences: 07, 08, 0C, 0D, 11, 15–1C, 24, 28, 29. |
| Type 03 | 22 berichten | 10 tribunevolumes (6D–76), 4 fades (97, 98, 9D, 9E) | 00, 51, 52, 78 zijn bordcommando's; 99–9C zijn fades. Geen acht extra samples. |
| 1884 / 1898 | 187 statisch gevolgde directe aanroepen naar deze twee ingangen | 171 met onmiddellijk argument, 75 verschillende nummers, daarvan 53 gemapt | 16 andere aanroepen met variabele invoer. Dit is geen telling van gebeurtenissen in één wedstrijd. |
| 1862–1877 / 18BE–18CE | CHEERS WITHOUT | 22 bytes gelijk aan ic_sound_mask.bin | Geen van de 22 hieronder genoemde constante nummers zonder mapping wordt door dat masker onderdrukt. |
| 23882 / 239EC / 23CD2 / 23DD2 | Meldingen | 30 woorden vanaf 237FA; alle 23 unieke niet-nulwaarden hebben een score | 0B neemt ingang 1898 in plaats van 1884. Assetbeschikbaarheid bewijst geen scenetiming. |
| 7FA4 / 7FAE / C7BA / 16FF2 / 1701E / 171BC | Variabele oproepen | 6D–76, 16/17, 3F/3D/38, 7D/7E en 54/79 in bank | 27CC kan ook negatief zijn; 18A6 weigert die waarde. |
| 9E64 / D352 | Variabele oproepen | Keuze via bit 0 van spelerbyte | 46 én 47 ontbreken in effects.json. |
| 24A4E / 24A64 / 24A82 | Taak via 0D8C | Leest cue, herhaalt na wachttijden, optioneel slotgeluid | Drie reeksen hieronder. 37 en 77 ontbreken; 6C is wel verpakt. |

| Prio | Niet gemapt nummer → oproeplocaties (hex) | Betekenis voor de vergelijking |
|---|---|---|
| P1 | 21 → 7D88; 29 → 1292A, 179E8, 28852; 2C → 121BC; 2D → 1291A; 2F → 125D6 | Effecten, geen overeenkomstige bankingang |
| P1 | 31 → 212D4, 21414; 37 → 28788; 45 → 1AD18; 58 → BFA0; 5A → BFC2 | Effecten, geen overeenkomstige bankingang |
| P2 | 01 → 39EEC; 64 → 283FE; 68 → E5EC; 69 → 2840A | Starts van sequences 11, 08, 0C, 0D |
| P2 | 99 → 29316; 9A → 1AD78; 9B → E73A, E79C; 9C → 29322 | Fades voor 08, **0B**, 0C, 0D. 0B is verpakt als treatment. 9A hoort bij taak 32, niet automatisch bij de brancard. |
| Bord | 00 → 034E, 39E6, 3FF6; 51 → 0334, 39C8; 52 → 0344, 39DC; 78 → 3FE2 | Vergelijk effect op de mix, niet de aanwezigheid van een scorebestand. |

| EN-programma | BMSX-eigenaar | Controle |
|---|---|---|
| C1089E / C10Axx–C10Dxx / C10E22 / C110C2 / C11322 | Bordstart, taken, DUART en dual-port RAM vervangen door cart en AEM | Geen 68000-besturingssysteem nodig. De drie niet-gedecodeerde A000's op C10F66/C19D56/C19D5E zijn vector C00028 → C10D8C: SR uit D0, PC +2, RTE. Geen drie onbekende muziekfuncties. |
| C128C6 / C12942 / C1475E / C14884 / C158A6–C158B4 | en_score.py, en_music.py | Acht sporen per directory, aparte dirigent. Bij 13/13 scores luskeuze, eventuele lusperiode inclusief rest en aanwezigheid van de gekozen fade gecontroleerd tegen ROM en MASTER_FADES. |
| C17410–C1781A / C179DA / C196A8 | cartlib/audio/voices.lua | Gedeelde stemmen en prioriteit aanwezig, niet dezelfde herhaal- en verdringingslijsten. Zie apu-stemkeuze.md. |
| C17AF4 / C198AA / C19D92 / C1B452 | Instruments, sound_bank.py, en_music.py, cartlib/audio/player.lua | Samplevensters en instrumentlagen aanwezig; droge mix met gemeten piekniveaus, geen volledige ES5510-retour of continue EN-filterautomatisering. |
| Bankcontrole bij edb8491b9 | prepare_cart.py: pack_effects en pack_stands met één Instruments-register opnieuw uitgevoerd | 58 effect- en 4 tribunescores plus effects.json en stands.json bytegelijk aan lokale build. Totaal met muziek 75 scores, 11.147 noten. Geen vergelijking van het uiteindelijke audiosignaal. |

## Hoofdprogramma | alle 81 taakposities (0C70–0DB3)

81 posities, 53 unieke ingangen. Taak en ingang in hex. De kolom geeft de cartfunctie aan, niet bewezen gelijkheid van alle uitvoeringspaden. 009F0 en 00A56 gebruiken beide 00A12 → 00A30. Een RTS kan via de meegegeven stackwaarde alsnog een andere routine starten.

| Taak | Ingang | Gedrag → vergelijking |
|---|---|---|
| 00 | 0398C | Hoofdloop → cabinet, session, match_flow en cup; geen gelijkheid van alle overgangen. |
| 01 | 04D5E | Servicemenu met monitor-, schakelaar-, geluids- en instellingentests. Niet de wedstrijd; geen F3-servicemenu in cabinet. |
| 02 | 086AA | Attract → cabinet en opponent_draw; demonstratiewedstrijd ontbreekt. |
| 03 / 50 | 0462E / 0478E | Twee bewerkingen vanuit 45C2/4618 met kleurindex uit descriptor +4. Vergelijk paletresultaat, niet een taak per transfer. |
| 04 / 06 | 04920 / 06644 | Nibbles in lijngeheugen en verticale beeldgrenzen. Nog geen bewezen dekking door de BMSX-overgangen. |
| 05 | 03132 | Start spritehistorie → ontbreekt, inclusief registratie buiten de wedstrijd. |
| 07,08,2D,37,49,4B,4C,4E,4F | 00DB4 | RTS. Geen negen zelfstandige spelfuncties. Voor 07 zie taak-7-matrix; 08 ontvangt ook stackdoelen bij 260BE–260F4. |
| 09–12,14–1D | 09D00 | Twintig veldspelers → actors/footballer, controls en possession; zie veldtaken en P1-afwijkingen. |
| 13,1E | 110D8 | Twee keepers → actors/goalkeeper; zie onder meer uitworp.md en superschot.md. |
| 1F | 16B78 | Wedstrijdcamera → video/camera en goal_camera; replayoverdracht ontbreekt. |
| 20 / 26 | 1FDBA / 1FF9E | Uitslag per deelnemer → result_card, zie winstkaart.md. |
| 21 | 0D680 | Spelerbesturing → controls, zie twee-spelers.md. |
| 22 | 07A08 | Bal op 410B68 → actors/ball, kick, goal_net en stands. Geluid 21 ontbreekt. |
| 23 / 24 | 1DC46 / 1F57E | Wedstrijd-HUD en klok → scoreboard en score. Attract is niet afgedekt door de betaalde wedstrijd. |
| 25 / 36 / 39 | 00DB6 / 0E9CE / 1B49C | Beginnen met 00A82: taak wordt direct vrijgegeven via 008F4. Niet doorlezen als checksum, scherm of selectiemuziek. 1B4A2 is een aparte ingang. |
| 27 | 1CA42 | 39 iteraties met 1CA1B/1C9F4 → selectiebeelden; bewegingspariteit niet aangetoond. |
| 28 | 20874 | Arbiter op 410C68 volgt bal → referee; afwijkende positie bij kaart, zie P2. |
| 29 / 44 | 21BAC / 21BA4 | Verschillende instap in 21BB2 → touchline en goal_line; zie hervatting.md. |
| 2A / 2B / 2C | 22DB2 / 22DA8 / 22F24 | Twee begeleiders en gedragen speler → treatment en attendant. |
| 2E / 2F | 2320E / 2322E | 32 beurten met +6/+2 of −6/−2 op 191A/1916. Gebruik in wedstrijd nog vaststellen. |
| 30 | 1AC88 | Kaartprocedure → discipline, restart_sequence; tweede hergroepering bij rood ontbreekt. |
| 31 | 23864 | Meldingen → announcements, restart_presentation en AEM. Zie geluidsmatrix. |
| 32 | 256F0 | Optionele onderbreking 1ACD0, niet de brancard van 1AD98. Zie hieronder. |
| 33 | 2263C | Reacties uit 273C/273D, kleuren 22436 → coach_panels, coach_reactions en team_colors.py. |
| 34 | 07022 | Laagovergang via 62A000/62B000, o.a. bij veld en strafschop. Lijnverloop niet bevestigd. |
| 35 | 2C5CE | Tribunes → components/crowd en terrace, zie stadion.md. |
| 38 | 0EA62 | Einde wedstrijd → full_time, zie eindsignaal.md. |
| 3A / 3F | 2C938 / 2CA6E | Strafschop tijdens wedstrijd / serie → penalties en shootout. |
| 3B / 3C / 3D | 18612 / 18824 / 18E4C | Nemer, keeper en bal → penalty_kick, goalkeeper/penalties en video/penalties; hervatting 1914A apart toetsen. |
| 3E | 3A8A4 | Titelsterren ontbreken. |
| 40 | 0775A | Effectrecords vanaf 1954 → field_effects. |
| 41 | 2CCDE | Tien strafschopindicatoren vanaf 15E9 → score_art.py en video/penalties. |
| 42 / 43 | 02C7E / 05CDE | Uitgestelde 2C62 en cyclische kleurverwerking 440104. Geen afzonderlijke visuele vergelijking. |
| 45 / 46 | 2671A / 26C60 | Drie eindfilms via 2864 → finale, ending_camera en medal_presenter; zie eindfilms.md. |
| 47 | 24A2C | Vieringsgeluiden ontbreken in goal_presentation en goal_sequence. 24C52 → 24984: 77 na 65, 80, 80 ticks. 24E8C → 24946: 37 na 25, viermaal 24, viermaal 12, 24 en dan 77 na 24. 24FC4 → 249CC: 37 na 10 en 30, dan 77 na 30. Intervallen, geen absolute tijden. |
| 48 | 0FEC8 | Automatische herhaling ontbreekt; handmenu apart houden. |
| 4A / 4D | 10C2C / 10E7C | Speciale schoten → special_shot en goal_restart. 4D onderbreekt 1F en wisselt scroll om de twee ticks; exacte duur niet bevestigd. |

## Verschillen na controle van indirecte routes

| Prio | ROM | Cart | Vastgesteld |
|---|---|---|---|
| P1 | 24542–24582 | actors/footballer/discipline.lua · approach | X en Y worden onafhankelijk gespiegeld. 24568 springt **naar** de vergelijking op 2456C, niet eroverheen. Staat de speler rechts van de arbiter en kijkt die in richting 80–FF, dan loopt de cart naar +Y in plaats van −Y. Voor protestposities 0/1/2 scheelt dit 224/448/544 veldeenheden. |
| P2 | 21C10 → 25A3C–25AB6 | prepare_cart.py, video/stadium.lua | Zes veldvlaggen ontbreken: X = −1A80, 0, +1A80; Y = 0080 of 1980. Zichtbare vlaggen doorlopen 12 poses, 4 beurten per pose. Twee beeldgroottes vanaf 14D6 en 14FF. |
| P2 | 25A50–25B60 | Geen botsing of cue 27 in de cartbank | Vrije bal, X/Y elk in [−96,96), hoogte onder 144 en snelheid niet nul. Gewone treffer: animatie via 25AC6. Vanaf snelheid 42 of bij de vijfde geldige treffer: voet blijft staan op pose 40, los deel vliegt weg. |
| P2 | 25B6E–25C2C | Geen gedeeld los onderdeel | Eén plaats voor alle zes vlaggen. Horizontale stap +2/0/−2 volgens kolom, Y +4, verticale teller start op 64. Vijf vliegende poses vanaf 14F7 of 1520. |
| Optie | 1759E / 1B194 → 1ACD0 | Geen afzonderlijke teller in de hervattingen | Betaald spel: bits 6–5 van 4114A1 kiezen een woord op 1ACCA. Bij spelerbyte +31 ≥ 5 telt dit viervoudig. Drempel 120 op 40F560. In de gemeten World-instelling 8D is de bijdrage **nul**. Niet als standaard ontbrekende blessure tellen. |
| Optie | 1AD04–1AD96 → taak 32 | Niet game/treatment.lua | Na drempel: 60 ticks, 45/67/3C/6B, melding 15, nog 40 ticks, apart cameradoel en acteur. 20FCE wist bit 0 van 27E8, 25660 de hele byte. Daarna 9A en 130 ticks. De brancard loopt via 1AD98 en taken 2A–2C. |
| Optie | 256F0–259D0 | Geen equivalent in cartridge_art.py | Basis 1474, voor World +28 hex = 149C; 25948 vraagt ook effect 62 aan. Niet bewezen in de fabrieksinstelling. |
| Attract | ACCE–ACFC | Geen demonstratieroute | Bij 1B11 ≠ 0 en spelerwoord +62 ≠ 0: teller 1B16 loopt vanaf nul modulo vier en kiest AB9A, AAEE, AB9A, AAEE. Niet toevoegen aan de betaalde invoer. |
| Attract | 1AB42 → 1AC1A | cabinet.lua / title.lua | Afzonderlijk voorblad vóór attract: afhankelijk van configuratie en eenmalige 1D58-vlag. 584 ticks, afwisselende paletbewerking om de 40 ticks. Niet de 64 titelsterren. |

## Scèneobjecten | 21CA4 → 21C10

| Slot (decimaal) | Ingang | Dekking |
|---|---|---|
| 0–17 | 21B30 | Reclameborden in stadium.lua, twee formaten. |
| 18–19 | E2C8 | Doelen, palen en net in stadium.lua en goal_net.lua. |
| 20 | 72BE | Zichtbaarheidsafhankelijke publieksteller in components/crowd.lua. |
| 21 | 10F2E | Vereist woord 1 op 7FFFE. World heeft 3, dus 10F58 deactiveert het object. Geen World-tekort. |
| 22 | 25B6E | Reserveert de vliegende vlag via 27EA; niet aanwezig. |
| 23–28 | 25A3C | Zes actieve vlaggen; niet aanwezig. |
| 29–34 | 221E0 × 2, 2326E × 4 | Coaches en reserves in touchline.lua. |
| 35–50 | 22AEA | Zestien objecten achter de doellijn, goal_line.lua. |

Taak 29 leest alle 51 records. Taak 44 start met D7 = 15 hex en verwerkt alleen 0–21.
MAME World flank-shot, frames 3940, 3955 en 4000: in RAM vanaf 411FA0 alle zes vlaggen actief op 25A4C, slot 21 en 22 uitgeschakeld. Geen botsing gemeten.

## Stackdoelen buiten de oorspronkelijke taak-7-index

| Taak | Start | Doelen en vergelijking |
|---|---|---|
| 07 | 009F0 | 27 registraties, 25 verschillende doelen in main.entries.csv. |
| 07 | 009E6 | 08B66 → 1CF6C (ook via 009F0); 1ABD2 → 1AC1A, voorblad. |
| 07 | 00A60 | 1D558 ruimt oude spriterecords op, 1D450/1D46E zijn selectiesterren, 20536 is de loting, 254F6 en tweemaal 25554 de doelpuntcamera, 273A6 confetti. Zie selection, cup, goal_camera en ending_film. |
| 08 | 00A60 | 1D832/1D8B2 betaalstatus en prompts; 1D558 ook op het uitslagscherm. Geen F3-spriteopschoning nodig bij opnieuw tekenen. |
| 08 | 009E6 / 009F0 | Driemaal 27220 voor de aftiteling. Viermaal 2617A (RTS) vóór het maken van de twee elftallen; 26128 verwijdert deze reserveringen. |
| 4E | 00A60 | Driemaal het paar 27494 / 27C46; aftiteling, zie wereldbeker.md. |
| Variabel | D08E / 26152 | D070–D09A: elf opeenvolgende spelerstaken per ploeg. 26118/26120: elf keer 45 en elf keer 46 in de eindfilms. Geen extra taaktypen. |

## Indirecte ingangen en decoderstops | indexcontrole

Eerste kolom: locaties uit de twee open.csv-bestanden, geen aaneengesloten codebereiken. Groepering per bron van het doeladres. Een bekende tabel bewijst niet dat alle takken in het spel zijn waargenomen.

| Main PC | Bron van sprong of decoderstop | Vergelijking |
|---|---|---|
| 003E8,004CE | 003CA/003CE nemen terugkeeradres van stack; 00470/478/480/488 zetten A4 op 476/47E/486/48E | F3-beeldinitialisatie en lijnvulling. Geen speltoestanden. |
| 00E70,00FBE | RAM-patronen met vervolg in A6; A000 via vector 28 → 23D8 | Zelftest en foutpad van het bord. Anders dan de EN-handler voor hetzelfde opcode. |
| 0100C | 00F2C → 1020: 1030/1080/110A/11A8 | Vier kabinetvarianten bij het verwerken van de invoer. credit en join_station vervangen de kast, niet alle muntinstellingen. |
| 018E0,01A7C | Type 0/1/2/3: 1878 → 18F0/1962/19A6/1A36, 1A4E → 1A8C/1A8C/1AC4/1B00 | Start en stop apart. Type 1 komt niet voor in de 162 World-descriptoren. |
| 0326E,03298 | Record +2, adressen 32AC/B4/BC/C8/D4/E0/F0, 3302/12/1E via 3430–34D2 | F3-overdracht; cart pakt en uploadt eigen textures en paletten. |
| 05D84,05E24 | Dienstmenu: 24-bits adres uit menu-item of A1 na invoercontrole | Geen service-interface in de cart. |
| 0738A | 73B4: acht takken op 1952 | Richtingsberekening 733C, vergelijk game/geometry. |
| 07776 | Functieadres in effectrecord vanaf 1954 | components/field_effects; niet alle effecten afgedekt door de netanimatie. |
| 089B4 | 8988/8994 → 89DE/89B6 | Verborgen beelden ontbreken. |
| 09A58,09A66,09A70,09A78,09A7C,09A98,09AA0,09B8C,09B9A,09BA2,09BAA,09C04,09C0C,09C3E,09C4A,09C52 | A5 = 9C60, 16 aanroepen naar dezelfde bitlezer | PIC-decodering bij extractie in finish_art.py, geen 16 ontbrekende beeldroutines. |
| 09E2E | D31A, zeven acties waarvan laatste twee naar D3D4 | Zie actiekeuze. |
| 0ACF4 | ACF8, vier getekende verplaatsingen t.o.v. dezelfde basis | Zie attract hierboven. |
| 0BD04,0BD12,0BED8 | BD18, zestien richtingsposities; BED0 zet A3 op BE58 | Beweging met en zonder bal, bijwerken van looprichting. |
| 0BF50 | BF0C, zestien reacties van 2400C t/m slot 15 → 106D2 | hit_reactions en special_shot. 1BF0C in de tekstlisting is geen tweede tabel. |
| 0CA64,0CAB6,0CB3E,0CBCC | A4 van de actie; o.a. A884, AD64, AE34, B0B6 en B18C | Speler en bal tijdens de sprong, niet alleen spriteweergave. Zie aerial en attack. |
| 106EC | 106F2 → 108CC/1099A/106FE | Drie routes bij speciale actie; zie superschot.md. |
| 110C0 | 110D2 + 2 × opdracht, getekende offset t.o.v. gekozen woord: 11110/1303C/1324C | Gewone keeper, doeltrap, reactie op tegendoelpunt. |
| 11C02 | 11AF0 slaat 11C08/11D6C/11E02/11E64/11EE0/11F40 op | saves.lua kiest zes stijlen met richting, klokpariteit, duik en hoogte. Geen bewijs voor identieke landingstiming. |
| 1217C | 12172–1217C haalt terugkeeradres van stack | Uitgang, geen zevende reddingsstijl. |
| 16B6E,16BAE | 169F2: 16A12/16A22/0/0/0/16B66/16A6C/16AB4 | Vijf niet-nulle cameradoelen, geen acht aparte camera's. |
| 1AC92 | 1AC70: 1AC94/1AEC0/17578/16E28/173AC/193AA/1AC94/17C9A en viermaal 1AC94 | Zes posities stoppen direct. De andere zes leiden naar wedstrijdonderbrekingen, niet alleen kaarten. |
| 1BE22 | 1B234 + toestand uit de selectierecords op 1D84 | game/selection, zie landkeuze.md. |
| 1FDFE | 1FD98 levert 146 en 192 t.o.v. 1FDBA → 1FF00/1FF4C | Uitslagkaart, zie winstkaart.md. |
| 208CE | 206FA + D7, start 4B2 → 20BAC | Arbiterbeweging en beslissingen; aparte interactie met taak 32. |
| 21C10 | Scènerecord +4, aanvankelijk 21CA6 + 16 × slot + 12 | Zie alle 51 objecten hierboven. |
| 22E42,22FBE | Beide 22D88 + D7; startwaarden F8 en 3A4 | Verzorgers en brancard, game/treatment.lua. |
| 23CA8,23CAE,23CCC,23D12,23D20,23D26,23D40,23DA6,23DAC,23DCC,23E12,23E20,23E26,23E42 | 23C48–23C7A kiezen 23B22/23AD2/23B00/23AB0 | 14 aanroepen bij bewegende meldingen. announcements.slide beschrijft één traject; vier tekenroutes zijn niet vier meldingen. |
| 2401A | 23FB4 + taakoffset | Zie 22 veldtaken. |
| 2422E,24344 | +78 van de speler: 2417E/24168/2512A | Drie bewegingsvarianten in celebration_motion.lua. |
| 24514 | Data: 245AC leest vier posebasissen vanaf 24512. De lineaire doorval na 244F8 negeert de laatste rode pose (7FFF op 24446) en taakvervanging op 1B124–1B134 | 04E7/04EB/04E3/04DF en de vier reeksen op 2451A staan in card_reactions.lua. Geen onbekende opcode nodig voor deze data. |
| 257CA | 2560A + D7, start 25E → 25868 | Apart optioneel programma, zie taak 32. |
| 267D8 | 267B2 zet A0 op 241FA | Ereronde, zie eindfilms.md. |
| 2E28A | 2E292 | Twee groepen, 40 landenposities. |
| 2F0F2,2F12A | 2F0FA (9) en 2F132 (4) | Hergroepering, zie assembly.md en verschil na rood. |
| 2F842,30628 | 2F84A/30630, elk acht posities | Eerste balcontact per ronde. Zie P1. |
| 2FA6A,30856 | 2FA72/3085E, elk vier posities, tweede en vierde gedeeld | Keuze met bal per landengroep. |
| 30418 | 30420 → 30428/304CE | Twee takken zonder bal; vergelijking met off_ball_ai apart van gelijkheid tussen ROM-groepen. |
| 3A244,3A292,3A2C4,3A2DA | 3A1F2 zet A3 op 3A2E6 | Titelbal en logo, zie pixelverschil hierboven. |

| Sound PC | Bron van sprong of decoderstop | Vergelijking |
|---|---|---|
| C1045A | D518, geïnitialiseerd met C105B8; C105D8 schrijft A0 | DUART-vervolg, geen aparte muziektrack. |
| C10DF6 | Timerrecord FB96 +16, initialisatie uit C06FCE via C10938 | Aanroep bij aftellen naar nul, initieel is de callback nul. Geen bewijs dat die wordt aangeroepen. |
| C10F66,C19D56,C19D5E | A000 | Zie SR en RTE hierboven. |
| C1135E | D900, vervolgstap per byte, o.a. acht adressen vanaf C11820 | Seriële parser op het bord; niet de ROM-scoredecoder. |
| C11410 | C11840 + 4 × laag nibble, zestien posities waarvan zeven C112FE | Bordprotocol, geen zestien ontbrekende nummers. |
