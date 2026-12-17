# World 2.2O → 2026 | portmatrix

## Takken · actuele werklijst

[Elke statisch gevonden route afzonderlijk](takken.csv) · [reproductie](assembly.md).
Alleen een koppeling met concrete code en effect telt; geen overerving van een groepsstatus.
Een gekoppelde aanroep bewijst niet de inhoud van de aangeroepen functie.

| CPU | Routes | Gekoppeld | Open | Ontbreekt | Uitgesteld | Onbereikbaar¹ | Geen effect | Bord | Gekoppeld / alle routes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| main | 16.294 | 11.107 | 1.758 | 66 | 995 | 317 | 84 | 1.967 | 68,17% |
| sound | 513 | 0 | 0 | 0 | 13 | 0 | 0 | 500 | 0,00% |
| Samen | 16.807 | 11.107 | 1.758 | 66 | 1.008 | 317 | 84 | 2.467 | 66,09% |

¹ Via de bekende ingangen. Zie per route de uitsluitende voorwaarde. Ook opdrachten zonder effect tellen niet als vertaling.

Dit meet de onderbouwing per route, niet hoeveel van het spel werkt. Ook bordtaken tellen
hier nog mee. De 339 intervallen zonder statisch pad zijn geen bewezen data: bij nieuw
gevonden code groeit de lijst. Indirecte doelen blijven open tot hun varianten zijn uitgewerkt.
Geen MAME vóór de volledige statische vergelijking en publicatie van de dekking.

## Broninventaris

| Controle | Bereik | Uitkomst |
|---|---|---|
| CPU-index | 1.208/1.208 main, 83/83 sound | Alle unieke statische ingangen één keer ingedeeld; geen bewijs van volledige gedragspariteit |
| Indirect en decoderstops | 89/89 main, 7/7 sound | Afzonderlijk vermeld; niet optellen bij de 1.291 |
| Taak 7 | 38 statisch gevolgde aanmeldingen via 009F0, 009E6 en 00A60 | 34 unieke stackdoelen; daarnaast twee indirecte invoerhandlers via 089B4 |
| Landen-AI | 40 dispatchposities | 10 × 2F7BE, 30 × 305A4 |
| Zonder bal | 2FC14–3009F ↔ 30A20–30EAB | 315/315 gedecodeerde instructies gelijk na herleiding van sprongdoelen; geen tweede Lua-routine nodig |
| Veldtaken | 23FB4–2400B | 22 posities, 19 verschillende ingangen |
| Geluid | C00000–C3FFFF | Bank, aanroepen en EN-uitvoering hieronder; geen volledige scène- of mixpariteit |

## Uitvoering na de vergelijking

| ROM | Stand | Controle |
|---|---|---|
| 106D2–10D06 | Speciale schoten: drie doelen van 106EC, 158 gekoppeld, 5 zonder effect en 1 onbereikbaar. Geen open routes. | Laatste zoomstap op hoogte 30 en 122 behouden. AEM stopt 91/92 bij terugkeer HUD; Hyper vóór en Super na vervolgpose. special, special_screen, orders, goal_audio, score_audio: 55 geslaagd. Extra APU-proef voor drie varianten: PA actief tijdens tekst en stil 24 beurten na lancering. |
| 27164–28122 en 1D310 | 143 opdrachten via 27C90, twaalf doelen. 25C90–28122 samen: 754 gekoppeld, 37 bord, 57 onbereikbaar via bekende ingangen, 1 zonder effect, 1 ontbreekt (25D40), 0 open. | PRESENTED BY en uitgeverslogo gebruiken nu de afwisselende beeldlijnen van 27D64 en 27D8E. ending_film en ending_screen: 8 geslaagd. Extra cartopnamen ereronde op 4977, 5100, 5231 en 5350: beide overgangen en beide eindbeelden zichtbaar. |
| 25C90–2617A en 27220–27366 | 168 routes: 133 gekoppeld, 33 bord, 1 onbereikbaar, 1 ontbreekt (25D40, extra paletbanken). | Juichende tribune vanaf de medailleopstelling tot het veld verdwijnt. ending_film, ending_screen en penalties: 19 geslaagd. Losse proef na zes strafschoppen met directe overgang van qualified naar medaillefilm: alle acht juichbeelden. |
| 2617C–26718 | Camera van de drie eindfilms: 104 gekoppeld, 0 open. | Lensgegevens apart geïndexeerd; beweging, wachtvoorwaarden en ploegspiegeling statisch vergeleken met ending_camera en ending_lens. |
| 2671A–2715E | Eindfilms: 251 gekoppeld, 3 onbereikbaar via bekende ingangen, 0 open. 267D8 volgt 241FA en daarna 24296. | Tekenmarges en dieptevolgorde van uitreiker, shirts en medailles gecorrigeerd. ending_film en ending_screen: 8 geslaagd. |
| 1101A–1363E | Keeper: 1.380 routes, 1.323 gekoppeld, 36 onbereikbaar via bekende ingangen, 7 demo, 7 zonder effect, 6 bord, 1 ontbreekt, 0 open. 131C2 gebruikt bij de doeltrap ook register D1 uit de spritevolgorde; de cart draait naar kick_heading. | Hervatting via whistle, klok tijdens melding, grondcontact bij Super Shot, netcontact vóór zichttoets, richtingsbyte na Hyper Shot en woordomloop van de pas. keeper, keeper_defence, special, setpiece, restart_orders, goal_restart, coach_rules, penalties: 91 geslaagd. |
| 11880–1217C · 8600 | Zes reddingsstijlen via 11C02: 375 routes in 11880–1217C, 366 gekoppeld, vier demo, vier bord, één zonder effect. Krachtcontact tijdens bestaande redding volgt 11FDC/12058. | Statische ROM-index en takken vergeleken. keeper, keeper_defence, special, setpiece, goal_restart: 70 geslaagd; geen afzonderlijke proef voor een tweede schot tijdens de sprong. |
| 1101A–1182C · 1303C–132F6 | 421 routes, 406 gekoppeld. Afwijking 131C2: draai bij vaste trapbeelden. | 110D2–110D6 voegt 199 instructies en 83 routes toe. Geen gebaarloting buiten beeld, byte- en woordverschillen voor keepersvaardigheid, loopfase tijdens doeltrap. Zes BLua32-suites: 98 geslaagd. |
| 2071A–217B6 | 486 routes, 470 gekoppeld. Open: 2093A (geen overtreding) en 2093C. | Fluit bij inworp en hoekschop vóór de aanloop; tekenbereik volgens houding. 33 faseadressen en 8 nieuwe vervolgtakken. BLua32: 31 bestaande tests en drie gerichte geluidsproeven geslaagd. |
| 1AC50–1B1B2 · 17184 | Onderbrekingen, kaarten, protest, behandeling en veldbestormer | 1B0D4 wacht ook bij gelijktijdige aankomst één beurt. Cue 38: 53.798 bronwoorden zonder lus bij 29.761 Hz en stap 40.448 Q16; afgelopen vóór 17184 en 1B1A6. |
| 16E28–174FE · 1F52C–1F714 | Doelpunten, viering en scorebord | Veldopdracht 08 loopt door; bij een eigen doelpunt van de keeper wacht de camera op aankomst. Geen persoonlijke score voor een ploeg zonder menselijke spelers. Open: 17230 en 1727C. |
| 17500–17D0A · 1AC74 · 1AC7E | Inworp, corner, doeltrap en schoenverlies. Over te nemen corner toetst opnieuw de veldbestorming. Reactie op bijna-doelpunt volgt pas daarna. 17AE4 en 17C92 zijn richtingen en posewachttijden. | 256 routes beoordeeld; 1750C en 17512 blijven open. 61 bestaande tests groen (happening, setpiece, restart_orders, invasion, discipline). Extra proef: schoenverlies → veldbestorming → tweede corner vanaf dezelfde plek → spel hervat. |
| 17D18–181A4 · 1B1B2 | Vrije trap, strafschopbeslissing, muur, invoer en traprichting. 181A6–181C5 zijn zestien richtingswoorden, geen instructies. | 155 routes beoordeeld. Open: 17F34 bij overtrap na schoentreffer. 18102 wist een al leeg paneel. |
| 281C8–2A314 · 86FA · spelerspaneel | Ranglijst: 441 routes uitsluitend na afloop, 103 gedeeld met attract, 5 bij initialisatie en één attractaanroep. Alle 550 uitgesteld. | Spelerspaneel: 39 gekoppeld, twee buiten de World-landenkeuze, één dubbele wisactie zonder effect. |
| 2E954–2F340, 2F814–3009C, 305FA–30EA8 | Beide landengroepen vergeleken: 278 overeenkomstige aanvalsposities met afzonderlijke rolgrenzen en 12 extra demoposities in groep twee; 315 verdedigingsposities per groep. Na kopduel opnieuw reageren. Alleen voltooide achtervolgingen bepalen de remhoek. | 1.002 routes gesloten, waarvan 970 gekoppeld. Open in 2E000–30EAC: 2E75C en 2F0FA. positioning, attack, clearance, opposition, loose_ball, orders, two_ports, regroup: 131 geslaagd. |
| 2E252–2E952, 2EEF8–2EFC8, 2F7B2–2F810, 30280–305F6 | Landenkeuze AI, looplijnen en druk. Bewakers per flank vervangen, tweede joystick bij eerste selectie toegestaan, wisselblokkering en loopbonus hersteld. Rustpose tijdens veldinvasie behalve bij de melding. | 340 routes gesloten. 2E75C blijft open vóór taakvervanging. invasion, orders, two_ports, positioning, opposition, attack, pass_credit: 98 geslaagd. |
| 2D4C4–2E11A | Actiemenu: gedeelde deadline bij EXIT en heropenen, cursor bij toetreding, teamkop, bevestiging bij hoog saldo, coach en actie-HUD. | 364 routes: 265 gekoppeld, 6 ontbrekend (kastindelingen), 34 bord, 19 onbereikbaar, 40 demo. orders, orders_screen, two_ports, cup, special, special_screen: 89 geslaagd. |
| 2C938–2D45A | 169 extra routes beoordeeld. De twee rijen bewaren afzonderlijk hun volgende poort, ook tussen losse strafschoppen. Bij de overgang stopt cue 37 met de andere reacties. Vierpoorts bordkeuze 2D3C0 ontbreekt nog. | Eenmalige coöpproef: vóór correctie steeds P1, na correctie P1 en P2 afwisselend als nemer en keeper. score_audio, goal_audio, celebration, penalties, two_ports en discipline: 83/83. |
| 18E4C–19550 · 2CA58–2CA6C · 2CBDC–2CBE6 | 217 routes beoordeeld. Na een zwakke misser loopt de verticale stuit door zonder tweede uitslag. 1914A/19154 (parallelle cameraterugloop) en 1939C (vrijgave 28CA) blijven open. | Eenmalige proef met kracht nul: vóór fix bal bevroren, erna volgende stuit en één misser. penalties, two_ports, discipline en keeper_defence: 79/79. |
| 18824–18E4A | Strafschopkeeper: 239 routes beoordeeld. 236 gekoppeld, twee zonder effect, één onbereikbaar. LSR.B #8 wist de byte, dus de vaardigheidsvergelijking bij 188F0 kan niet lenen. | penalties en two_ports: 38/38. Statische controle van alle 15.332 routesleutels. |
| 18570–1881A · 19552–19604 · 2CB70–2CCAE · 2D186–2D45A | Strafschoppen: 245 routes beoordeeld, waarvan 239 gekoppeld, vijf uitgesloten en één ontbrekende vierpoorts bordkeuze. Poortrotatie nog open. | 11 bestaande strafschoptests geslaagd. Tabel 2CCB0 en beslisformule gelijk voor alle 2.854 bereikbare uitslagreeksen t/m poging 12. |
| 072BE · 16E52 · 171FE · 2C5CE–2C670 | Publiek en doelpuntviering | Eerste juichhouding op stadionbeurt acht; gewone animatie wacht tijdens het stilgezette speciale schot. De taakvector 2C634 geeft de tribune weer vrij. |
| 06798 · 070F8–0727C · 169F2–16E24 | Projectie en volgcamera | Een negatief projectiequotiënt met positief laagwoord valt buiten beeld. Een vrije verticale stap van nul wist ook de restfractie van de vorige vaste kadrering. |
| 03B1E · 06D78–06E2E · 2F372–2F3F0 | Instelbare startronde en stijgende camera op het rondebord | Alle 64 hoogtes en verticale posities statisch nagerekend. De startbeurt ten opzichte van het bord is afgeleid uit 6CBC en niet dynamisch vergeleken. |
| 00FD8 · 01020–017A4 · 0029A | Muntgeluid en gedeeld saldo | Beide contacten vóór de blokkering verwerken. Eén bel per munt vanaf de volgende beurt; vijf stille wachtbeurten bij een volgende aanvraag. |
| 07A52–07A82 · 0C704 | Beginranglijsten en staande veldspeler | Beide lijsten starten per ploeg met de eerste vier veldspelers. Op schaal 20000h gebruikt de staande pose de verre strook en de looppose de nabije. |
| 0B2EE–0BB52 · 0CC2E–0CDDA | Sliding, greep, worp en terugslag | B774 kopieert alleen de kijkrichting. C37E kiest de terugslag volgens het eigen richtingsdoel van de gegrepen speler. Taakbits na afloop blijven afzonderlijk open. |
| 0ADC0–0B214 · 0CA18–0CC2C · 1079E | Volleys, schaar, sprongbanen en Hyper Shot | 108C2 duurt 3+3 veldticks met schaduw en eindigt zonder landingsgeluid. Nu via de veldspeler en replay, niet als losse schermlaag. |
| 0A606–0AD62 · 0C836–0CA16 · 0CF10–0CFFA | Schot, lob, draai, afschermen, sprong en poseweergave | A85C kiest nu 68B bij BPL en anders 68F. CPU-actie 5 en treffer bij liftlanding blijven open. |
| CA64, CAB6, CB3E, CBCC; BEE4–C6CC; CE98; D130–D1F4 | Veertien A4-toewijzingen geven dertien sprongcallbacks en via A884 de extra passingang A91E. Bij zijwaarts contact volgen pose en doel dezelfde hoek. Na opstaan vervalt de oude boost. | 100 extra instructies, 63 extra routes. Beide listings bytegelijk; 966 ingangen gecontroleerd. contact, official_contact, footwork, loose_ball, flight, duel, boot, orders en two_ports: 159/159. |
| 09E6E, 0BCCE, 0D2C6–0D2F4, 0D380, 0DBE6 | Ook gekochte speciale schoten respecteren een lopende spelonderbreking. Afstand en sprint vergelijken ongetekend. Stamina-afschrijving herstelt het portret. Alleen de CPU-tabelindex stopt bij rij 32. | Bestaande speltests footwork, orders, contact, two_ports, special, restart_orders, pass_credit, attack en restart: 172/172. |
| 09D18–0A5F0, 0BCF4–0BEE2 | Tegengestelde toetsen stoppen de stap maar gelden niet als neutraal. De eerste aanname respecteert 16-bit omloop en behoudt de lage tellerbits. Hooghouden controleert de besturing bij het wachten op de bal. | Bestaande speltests footwork, loose_ball, attack, contact, orders en duel: 143/143. |
| 077B4, 18520–18552 | De vliegende schoen gebruikt zijn eigen 24 beelden zonder shirtkleur of afstandsvariant. De schaduw is steeds 9E met grondprojectie. | Gepakte frames gecontroleerd. happening, field_effects, score, title_codes, replay_history en special 54/54. |
| 01878, 01A4E, 077B4 en acht effectvervolgen | Uitgebreide index: 610 extra instructies, 25 extra ingangen en 238 extra routes. | Beide listings bytegelijk aan de vorige. Alle 14.029 sleutels en 952 unieke ingangen gecontroleerd. |
| 7D04–7E98 / 7FD0 | De doorgang door de doelmond staat los van de drie netvlakken. Bij schaal boven 80000 stoppen balrotatie en kleurcyclus maar niet het schotspoor. | Eenmalig beide doelen vanaf de achterzijde tegen de paal: eerst geen kaats, daarna wel met behoud van uitpositie. setpiece, score, field_effects, keeper, special, celebration en replay_history 97/97. |
| 1751E → 8212 | Teruggeroepen veldspeler onderschept geen losse pass meer. | recall_during_pass faalde vóór de wijziging. loose_ball, contact, official_contact, restart_orders, goal_restart, score en discipline 118/118. |
| 07622–07758 | Teruggeroepen balbezitter uitgesloten van sliding. | slide_during_recall faalde vóór de wijziging. contact 28/28. |
| B2A6, CB3E / CE26, CB52 / CBEA | Afzet bij kopduel telt mee voor de herhaling. Richting na balcontact; schaduw volgt pose. | replay_history, footwork, clearance, attack, duel, discipline en replay 107/107. |
| 2EB1C / 2EB8A → A66A / A91A, A6EE, 846A / 852A | Bij balverlies tijdens de draai of hakbal gaat het voetcontact door. Alleen het vrijgeven van de bal vereist nog bezit. | World met eigenaarswissel: schot A4A → 500,1100,0; pass A4A en hakbal A4C → 3F,E00,0. Snelheid 25 en richting 33 blijven behouden. Cart: late_shot en late_pass faalden voordien, nu inclusief late_backheel geslaagd. attack, footwork, delivery, pass_credit, special, replay_history 92/92. |
| BF50 → C028 / C646 / C5A8 / C4AA / C436, C6B0, 1022A | Een greep telt niet tijdens het vasthouden. De speciale sliding en gewone val geven geen extra herhaling; struikelen, wegslaan en werpen tellen bij zichtbaar contact. | World: vijf gecontroleerde uitkomsten op A4F. Geen markering bij 5 en 8; 80 bij 7, 9 en A. Cart: twee foutieve herhalingen vóór herstel, na herstel beide weg en tweede weergave bij wegslaan behouden. replay_history, replay, contact en duel 43/43. |
| 1131C / 1134E → 115CE → 113E4 → 1147E | Tijdens het uitkomen voor een losse bal blijft een nieuwe pass wachten. Zodra de bal de achtervolgingszone verlaat beoordeelt de keeper de pass in dezelfde beurt. | MAME World met gecontroleerde pass: A66 X=E852, pass A67 verder naar E881, bal buiten zone A68 → 1147E en terug naar E86B. Headless pass_during_rush controleert beide richtingen. keeper_defence, keeper, attack, setpiece en discipline 95/95. |
| 136B6 → BC98 → C73E, 9E9E → BC60 | Aanloop bij hervattingen gebruikt de zichtbaarheid van de huidige beurt. Na terugkeer voor de aftrap begint de speler opnieuw met zeven beurten naar de bal gericht. | World flank-shot 410668: 1067–106D pose 62B, 106E pose 633, ook in usa_row. Headless: restart_orders 9/9, discipline 28/28, goal_restart 3/3, celebration 11/11. |
| 174A2 → 13738 → 136B6 → BC98, C73E | Na een tegendoelpunt gebruiken veldspelers de gewone loop- en draaibeweging voor hervattingen. Ze lopen op dubbele snelheid, maar hun pasritme volgt de gewone loopsnelheid en loopt buiten beeld niet door. | MAME World rechts, VS-speler 40F868: BBFA tot 13D7, terugloop vanaf 1682. Eerste tien zichtbare poses 16A5–16AE zonder LOD-offset: BE ×2, C6 ×2, CE ×3, D6 ×3. Cart eerst F6 in plaats van BE; nu alle tien gelijk in drie doelpuntscenario’s. |
| 24C68, 24D88, 25024, 25044, 250AE, 25332 | Terugloop na doelpunt: de pas en pasfractie lopen door bij een koerswijziging. Na een stilstaande pose of de herhalingsknip begint een nieuwe loopcyclus. | MAME World rechts, 24B04=2/4/5/6. Groepsleider 410468: 161F pose BD, 1671 CD. Meeloper 410068: 1630 C4 na glijviering, 16A6 E7 en 16A8 EF bij de duetten. Zes regressies eerst rood, daarna groen; herhalingen ook getest. |
| 24168, 243A0, 2512A, 252D4, 25336 | Alleen bij de glijviering kijken meelopers naar binnen met een nieuwe vijfstapsanimatie en behoud van de pasfractie. Solo en beide duetten behouden hun gewone looppas. Bij de glijviering begrenst 19F0 alleen de getekende positie. | MAME World rechts, 24B04=2/3/5/6, speler 410068: 320 cirkelposes op 14F0–162F, elders nul. Op 14F8 pose 65E ondanks looprichting 8C; beide duetten op 14FC DD. Grensproef D3=19F0 vóór 24338: veld 19F2, beeld 19F0, vervolg 19F2. Vier cartregressies eerst rood, nu groen. |
| 247B6, 248AC → 24D3E–24D80, 254D8 | Doelpuntduo: bij de landing vervangt de gezamenlijke pose beide afzonderlijke spelers. Na afloop loopt de partner weer zelfstandig mee. | MAME World rechts, viering bij 24B04 op 5 of 6 gezet: 15A1–16A4 resp. 15A3–16A6 elk 260 gezamenlijke en nul losse partnerposes. Beide carttests tekenden eerst dubbel; nu twee losse poses op de laatste sprongbeurt en één gezamenlijke bij begin en einde. |
| 2E558–2E598, 2E5AE–2E604 | Bij balontvangst vóór de joystickwissel bepaalt de bezetting van de ploeg of neutrale invoer de verdediger rechtstreeks naar de ontvanger laat lopen. | MAME World flank-shot, 0A57 bij 2E558: tweede VS-speler zonder joystick, baltempo 0, richting 12 hex. FFFF → snelheid 0 en richting 12; FFFB → 1C en 20. positioning receiver_before_switch: eerste pas vóór correctie fout bij stilstand, nu beide richtingen goed. |
| 25A40–25A94, 25B14–25B28 | Na het knikken kan een veldvlag direct opnieuw geraakt worden, ook wanneer de animatie deels buiten beeld liep. | MAME World: bij 25A50 de bal tegen de middenvlag gehouden (snelheid 41, hoogte 143). Cue 27 op 2624, 2653, 2682, 2711, 2740; afgebroken op 2740. Cart repeated_contact: vóór correctie tweede botsing te laat, nu alle vijf gelijk. |
| 22BCC–22BEE, 22CB0–22CD2, 7FCE8 | Geluid bij beide soorten treffers achter het doel: één AEM-event voor cue 24 per botsing. | World: op 3050 en 3051 contact geforceerd op hoogte 199. Beide keren 18D0:24, snelheid 79 → 70, richting 01C2 → 0142. EN-proef: bank 4, instrument 14, pitch 710, volume 205. Cart goal_line: APU-stem actief, stil bij hoogte 200 en geen herhaling in de reactiepose. 93 bestaande scores met bijbehorende samples ongewijzigd. |
| 08416, 120A2–120C0, 127EE, 22BDE, 22CC2 | Bij dribbelen, een vuist van de keeper en afkaatsen tegen een ballenjongen verandert alleen de richtingbyte. De uittrap vergelijkt die byte; het bestuurbare schot blijft met het hele woord rekenen. | MAME World: lob op 2701 met richting 0100, vuist op 2745 → 0190, actie 4 en stuurinvoer vanaf 2747. Op 2750 bal (6328,3638); cart vóór correctie (6318,3662), nu gelijk. keeper steer_parried_lob plus orders, goal_line, keeper_defence, attack en loose_ball: 106 geslaagd. |
| 07DAE–07DBA, 07DD6–07E58 | Een uitbal kan het achternet nog raken en vervormen. Alleen de eerste doorgang door de doelmond telt voor paal, lat en score. | World 2.2O, flank-shot, 07CAC op 2624: aan beide kanten doorgang geforceerd na een uitbal. Snelheid 64 → 54 → 44 → 34, uitpositie (±1A02,0ABC) onveranderd. Cart: setpiece bevestigt beide netreacties en behoud van hoekschop of doeltrap. |
| 18E4C–18FA6, 18B16, 181C6, 191CA | De strafschop heeft eigen balcoördinaten en deelt de snelheid en richting met het veld. Bij de hervatting blijven de fracties van de veldtaak behouden. | MAME World flank-shot: D2/D3 behouden F5AA/BBFC van 3028 tot 3754. Cart en ROM: na redding (−6077,3565) op 3754 en (−3857,1929,1784) op 3830; na goal (28,3670) op 3844. |
| 191E2–19224, 192CC, 20BC8, 21588, 221E0, 2326E | Na een redding hervatten de veldspelers hun beurt vóór de keeper de bal krijgt. De bank begint opnieuw. De scheidsrechter fluit vanaf de middenlijn zonder de uitworp te blokkeren. | MAME World flank-shot, fout in het strafschopgebied, centraal + A: redding 3376, balbezit 3589, fluit 3681, diagonale uittrap 3754 (snelheid 30, richting 224). Cart flank_save: bezit, fluit en uittrap bevestigd. |
| 17E80–17E9A, 188CE, 1914A–1943C, DC74 | Laatste veldbeurt vóór de strafschop hersteld. Beide keepers terug in formatie na een goal; camera volgt eerst het schot en dan de middenstip. Uitzoomen vanaf de aftrap of na 32 beurten bij een redding. | MAME World flank-shot met verplaatste overtreding: 17 positiekeuzes op 3028, keeper blijft centraal op 3354. Rechts + A: 1–0 op 3444, middenstip op 3657, vrijgave op 3843. Centraal: redding 3376, terug op veld 3589, lens vanaf 3621. Cart: flank_penalty en zes bestaande strafschoproutes plus red_penalty_miss. |
| 17062–1706C, 10316–1043A, FF4E–FFEA | De opname bevat ook de tiende beurt na het doelpunt. Tweede beeld stilgezet bij de opening. Terugspoelen vanaf de eindmarkering herhaalt het laatste beeld, keren midden in de opname niet. | MAME World flank-shot met opgelegde contactmarkering D80, DF0 of E20: 1323, 987 en 937 bedienbare ticks. Alle drie faalden eerst. DF0: op 987/987 ticks dezelfde beeldindex vanaf het opname-einde, geen pixelvergelijking. Paalmarkering E2B telt, E2C niet. Headless replay_history en replay: 12 geslaagd. |
| 1021C–10242, FED0–FF04, 31C2, DA12–DAA0 | De laatste 210 beelden bepalen alleen de toelating. De herhaling toont de volledige beschikbare opname inclusief speler- en aanvoerdersmarkeringen. Vooraf samengevoegde poses tellen als hun oorspronkelijke lagen; ic_replay_layers.bin via prepare_cart.py --art-only. | MAME World flank-shot met paalmarkering op E20: 367 beelden, bedienbaar F71–1145. Cart eerst 310, nu eveneens 468 ticks. Markering D10 geeft in beide geen herhaling. 14 headless tests geslaagd; geen beeld-voor-beeldvergelijking. |
| 16F50–16F6C, 170CC–170DA, 17562, 17210, 17494 | Bij een eigen doelpunt van een veldspeler knielt de maker, niet ook de keeper. Opstaan heft de centrering voor de aftrap niet op. Bij een eigen doelpunt van de keeper wacht de reactie op de landing; bij een gewoon doelpunt begint de spits al eerder. | MAME World flank-shot met gewijzigde laatste aanraking en twee opgelegde landingen op E47. Middenstip/aftrap veldspeler 1009/1121, keeper FD4/110A, gewoon doelpunt 1085/11E8. Drie nieuwe proeven faalden eerst; nu 119 headless tests geslaagd. |
| 175CC–175E4, 17648 → 17562 | Doeltrap: pas toewijzen na de landing, terwijl de veldspelers teruglopen en de aankondiging doorspeelt. Publieksreactie 39 bij een misser tussen Y=0580 en 1580 inclusief, met CHEERS WITH. | MAME World wide-shot met opgelegde hoogte 3→0: wachten E3A–E3C, toewijzing E3D, balbezitstaak E3E. Opgelegde Y: 057F/1581 geen oproep, 0580/1580 wel. Headless duikproef faalde eerst. Nu 110 geslaagd met fabrieksinstelling en 35 met CHEERS WITH (AEM, geen luisterproef). |
| 17500–17560, 17E58–17E78, 75FA | Een teruglopende verdediger komt niet in de muur en vervolgt zijn oorspronkelijke looplijn. Eén beschikbaarheidsregel voor de veldspelers en één formatieopdracht voor hervattingen. | MAME World BD3 met vrije trap op (−1000,E00) en Franse speler 0 op het middelpunt (taak 8): keuze 7,8,6,5,4. Tweede oproep 17500 laat taak 8 intact. Cart koos eerder speler 0. Headless wall_during_regroup en 205 andere tests geslaagd. |
| C500 / C576–C586 / C5DA–C636 | Bij struikelen verplaatsen lichaam en schaduw zich vóór de veldpositie. Ook op hoogte nul blijft de laatste vluchtschaduw zichtbaar. Een doelpunt bekort het liggen na een worp of klap, niet het opstaan. | World geforceerd: A4F–A5F veldpositie (0,E00), A60 landing (FECE,F20). Doelpunt A64, vrij A7C. Beide nieuwe tests faalden vooraf. Headless contact, keeper_defence, celebration en attack: 67 geslaagd. Schaduw niet visueel vergeleken. |
| D516 / D5DE, 1751E → 1780A → 9DC0 | Tijdens het hergroeperen kan de besturing pas bij aankomst naar een veldspeler wisselen. Geen extra wissel en wachttijd na een redding. | World flank-shot: P1 naar keeper op 1B40, kandidaat 40FE68 op 1B41 niet beschikbaar (C001). Headless flank_comeback volgt weer de overname en de 1–2. Discipline, loose_ball, restart, restart_orders en two_ports: 92 geslaagd. |
| 11390 → 12BC0 / 12C10 → 113AC | De keeper onderbreekt rekken en armen kruisen bij de balafgifte, niet bij het fluitsignaal. Eerst één beurt klaarstaan, daarna op de bal reageren. Een al gemelde pass voorkomt het gebaar. | MAME World touch-far met geforceerde gebaren: fluit B5F, inworp en klaarstaan B68, reactie B69. Zonder afgiftesignaal eindigt rekken B69 en volgt verdedigen B6A. Met vroeg signaal direct klaarstaan. Headless keeper_defence, setpiece, keeper en attack: 62 geslaagd. |
| C20C–C29E, C2C0 → 9D9E | Eerst de eigen actieknop van de ontvanger toetsen. Alleen zonder die invoer het duel afbreken en de nieuwe joystick lezen. Een directe pass bij overname wacht niet op het oude duel. | World A41 met afgedwongen invoer: FFD0 behoudt de actie en versnelling 7; FFF0 → FFDF geeft meteen een pass met snelheid 32 zonder versnelling. Cart: teammate_pass faalde vóór de fix; loose_ball, footwork, two_ports en attack nu 108 geslaagd. |
| 0ABEE–0AC00 / 02F88 | Bij een sprong mét bal over een sliding wordt alleen de speler 16 veldeenheden achter de bal geprojecteerd en gesorteerd. Schaduw blijft op de grondpositie. | World 2.2O, geforceerde waarschuwing A68: 27 beelden diepte CB6 tegenover CC6 voor bal en schaduw, daarna weer CC6. Headless footwork en contact: 61 geslaagd; geen beeldvergelijking. |
| 07D80–07DBA | Paal en lat kaatsen ook na een uitbal terug zonder de eerdere hervatting te vervangen. | World 2.2O, geforceerde paaltreffer na uitbal: X 19FF, richting BF, vlaggen 1020. Headless setpiece, score en keeper: 50 geslaagd. |
| A2E0, 7BCE–7BD4, C1E2–C1F6, A1AC–A1CC | Een beurt zonder bal sluit een directe volley uit. Alleen de aanname van een bewegende bal opent de mogelijkheid opnieuw. | World: op A40 bal bij de bestuurde speler gelegd, op A41 richting + schot. Snelheid 0: schot op A41 vanaf de grond. Snelheid 12: volley op A46 vanaf hoogte C0. Beide snelheid 63. Cart: ground_shot en moving_volley; loose_ball, footwork, delivery, attack en two_ports 112 geslaagd. |
| BF96, C028–C03E, CB8C, CD46 | Bal los bij treffer door schoen of krachtige sliding als de geraakte speler nog balbezit heeft. AEM speelt bij de sliding een inslag en alleen bij een vlucht een landingsgeluid. | World, ingestelde treffer A4F: 1B, bal 8001→0001; A65 cue 25 en eerste glijstap X 506→529. Bij glijden zonder vlucht geen 25. Cart: contact, happening, orders en duel 59 geslaagd. Gebeurtenissen gecontroleerd, niet beluisterd. |
| C472–C48C, CA18–CA78, C524 | Bij een worp verschuift de veldpositie meteen met ±128. Alleen het beeld beweegt daarna verder tot de landing op ±480. De laatste worppose heeft geen schaduw. | World met greep in beide richtingen: A4F–A69 27 vluchtbeelden, 24 schaduwen (154C), A6A landing op 01E0/FE20. Cart: contact, orders, coach_order, duel en official_contact 58 geslaagd. |
| D3EC–D436, D45A–D46A → A900/A66A → C7FA | Betaalde Super/Hyper: pas na de trapbeweging volgen de toets van de ontvanger, de variantkeuze en de afrekening. Een onderschepte opzetpass kost niets. Bestuurbaar schot stuurt direct maar rekent pas na de trap af. | MAME World met ingestelde opdrachten: A40 → A65 Super 1 (5→1), A41 → A66 Super 0, Hyper 2 (9→3). Bij gewisseld balbezit op A65 blijven 5 punten staan. Bestuurbaar A40 → A59 (5→2). Cart: orders, special, loose_ball en restart_orders 78 geslaagd, inclusief beide lanceerhoogten. |
| D762–D770, D85E–D874 | Tijdens de vlucht van de aanwijzer blijft de spelerkeuze doorlopen, ook bij balbezit. Na aankomst houdt de keeper de besturing. | MAME World, geforceerde vangst op A71 met dezelfde vrije veldspeler: op A72 blijft de stick bij 40FF68 na directe overdracht, tijdens de vlucht gaat hij naar 40F868. Cart: loose_ball.keeper_catch_settled en keeper_catch_flying, inclusief behoud van de bal. |
| 2FF1A–2FF48, 2FFA4–2FFC0 → 30084 | Na een balwissel herstelt de verdediger die de passlijn afschermde of naar het landingspunt liep vóór hij mee aanvalt. Ook vervolgstappen gebruiken dezelfde positionerings-FSM. | World/MAME op niveau 3: balwissel bij 2671 in ronde 3 en 6, volgende beslissing 2683. Na vijf stappen in ronde 3: 2675 → 2687. Headless: beide routes na één en vijf stappen, positioning 16, loose_ball 22, opposition 1 geslaagd. |
| 2FD46–2FD66 → 30078–3009C | De dichtstbijzijnde CPU-verdediger onderbreekt een lopende achtervolging als de dribbelende bal verder dan 2560 van zijn formatiepunt én verder dan 512 van hemzelf komt. Hij kiest niet direct een nieuwe positie. | World/MAME flank-shot, veldspeler 410068 bij 2670, niveau 3. Op 2561/513 staat hij 2670–2681 stil, nieuwe beslissing 2682. Op 2560/513 en 2561/512 loopt hij rechtdoor bij gelijkblijvende koers. Headless: positioning 16, opposition 1, loose_ball 22 geslaagd. |
| 1B0BC → 20A14 → 21518–21558 | Na rood reageert de arbiter vanaf de eerste protesterende ploeggenoot met een herhaalde hoofdbeweging (6/16/6/16 ticks). Kaart en protest vooraf samengesteld voor beide richtingen en detailniveaus. | World/MAME flank-shot: eerste aankomst 2834, vanaf 2835 reeks 1296/1295/1296/1297, herstart 2879. Cart: discipline 25, discipline_screen 2 (hoofdbeweging zichtbaar in twee opnamen), official_contact 4 geslaagd. |
| 209CC, 2117C–211E6, 212D0–2136C | Scheidsrechter draait bij een harde treffer van een gewone veldspeler zeven keer en wankelt daarna op de plaats. Alleen direct struikelen geeft zijwaartse snelheid. | World/MAME: beide draairichtingen A67 → AF6 → B09 → BA0 (eerste stap ±120); trage bal A84 −295 en B08 −415. Headless: official_contact 4, contact 23, invasion 1 geslaagd. |
| CA78 → BFBE, 17CC2–17CEC, 23D72 | HAPPENING na schoentreffer: landingsgeluid 25 en reactie 5A in dezelfde AEM-gebeurtenis. Melding als bij de veldbestormer, daarna 30 beurten wachten. | MAME World flank-shot met geforceerde schoen: treffer 3537, melding klaar 3661, beide opdrachten 3662, heropstelling 3691, trap 4121 snelheid 44. BLua32 miste 25 en begon de heropstelling op 3688. Nu beide playbacks op 3662 en dezelfde heropstelling en trap. 46 tests groen (happening, invasion, discipline, setpiece). |
| 17C72, 1825A–182F6, 18460–1851A, BF80 | HAPPENING: de losse schoen kiest na de veldbeurten een beschikbare ploeggenoot. Ook botsingen worden tegen de trappende ploeg getest, niet tegen de tegenstander. | MAME World flank-shot met geforceerd incident op 3484: treffer 40FA68 op 3537, reactie 3538. BLua32 vóór correctie treffer 3535 zonder reactie van die speler, nu beide momenten gelijk. Spiegelproef MAME met Franse vrije trap: 410068 geraakt. 25 tests groen (happening, field_effects, setpiece). |
| A24A, A780/A7A0 → A7F2–A81E, A216 → A6A8 | Pass of schot tijdens de draai gebruikt weer de oorspronkelijke kijkrichting. Een pass achteruit kan daardoor ook tijdens een kwart- of halve draai een hakbal worden. | MAME World VS–Frankrijk, links vanaf 2606, omlaag of rechts op 2664, rechts + B op 2666: beide keren A818 → A6A8 en bal los op 2678 met snelheid 35. BLua32 gaf vóór de correctie beide passes al op 2666. Daarna 81 tests groen (footwork, delivery, attack, loose_ball). |
| 11110, D55E–D5D8 | Ook na een keeperuittrap blijft bij solospel de bediening bij de keeper zolang de kandidaat op of voorbij de strafschoplijn van de tegenstander staat. | Gerichte MAME World-proef met keeper als laatste balcontact: A66 op EE00 behoudt 40FF68, A67 op EE01 wisselt naar 40F568. loose_ball.keeper_delivery faalde vóór de wijziging; daarna 67 tests groen (loose_ball, two_ports, keeper, distribution). |
| 1131C, 1134E → 113E4, 1157E → 11240, 12AFC | Als een tegenstander de losse bal verovert terwijl de keeper uitkomt, beoordeelt de keeper de duelafstand direct. De lopende achtervolging sloeg die keuze één beurt over. | MAME World VS–Frankrijk: A66 losse bal, A67 in bezit op E8BA/D7D, keeper op E84A/D33. In dezelfde beurt 12AFC en balwoord 8000 → 0000. BLua32 `claim_during_rush` faalde vóór de correctie en slaagt nu. `keeper_defence`, `keeper`, `attack`: 42 geslaagd. |
| 114B0–114DE, 75A6–75B6 | Bij een schuin schot naast het doel beoordeelt de keeper de volledige diepte na 32 ticks en het midden van de zijwaartse verplaatsing. De cart halveerde beide afstanden nogmaals. | MAME World en BLua32, A66 → A70, snelheid 54: bij X 12E4/12E5 geen ingreep/wegstompen, bij −12E3/−12E4 geen ingreep/vangen. Y 0F20/0F21 wegstompen/geen ingreep. `keeper`, `keeper_defence`, `goal_line`: 27 geslaagd. |
| D108, 2E276–2E27C, 2E918, 2EA58, 2F22E, 2FCDA, 25380 | Na rood voor een aftrapper wisselt de identiteit (+14), niet de veldpositie (+84). Passkeuze, laatste ontvanger, dribbel, looplijnen en dekking volgen de positie. Spelerskaart en kwartet volgen de identiteit. | BLua32: Franse vervanger geeft onder druk de voorwaartse pass die vóór de correctie uitbleef en bereikt dezelfde positie bij hergroepering. Spelerskaart toont de vervanger. `attack`, `positioning`, `player_info`, `discipline`, `regroup`, `opposition`: 62 geslaagd. |
| D21A–D256, 3D78 → 3C48–3C4E | Na een automatisch Super Shot blijft de eerste betaalde verlenging geblokkeerd. In de tweede kan het weer (FE → FF → 00). Hyper heeft een afzonderlijke eenmalige kans. | BLua32: na doelpunt en twee betaalde verlengingen komt de Super weer vrij. Na Hyper volgt bij een nieuwe gelijke stand een gewone Super. `special`, `full_time`, `orders`: 55 geslaagd. |
| 2E924, 2F8D0, 306B6, 2EC1C, 2ED3A | De aanvals-AI slaat bij de eerste passkeuze ook ploeggenoten in een gebonden actie over. Een verdediger in zo’n actie dwingt geen pass of uitwijking af. | B670 en BAE4 zetten het tekenbit. BLua32: voorwaartse pass na twee onbeschikbare ontvangers; doordribbelen na een gemiste slag in plaats van afspelen. `attack`, `loose_ball`, `contact`: 60 geslaagd. |
| 3A18, 20842–20872, 1AE36 | De blessureteller hoort bij de beker, niet bij één wedstrijd. Een brancardrit wist de teller. | MAME World met 40F562 op 19 vóór de winst: op 13A8 en 1467 nog 19, kaartentellers op 1467 nul. Cart treatment.next_round: negentiende overtreding in ronde 1 zonder brancard, twintigste met harde landing in ronde 2 mét brancard. |
| 207F2–2081A, 1AF34–1AF66 | Per overtreding telt naast de veldspeler alleen de betrokken poort óf de CPU door. Bij een overname blijven die tellingen gescheiden. | MAME World flank-shot A80 met P2 op 1, CPU op 2: CPU → 411F8C, 1:3 rood; bij dezelfde botsing met P2 ingesteld → 410EB0, 2:2 geel. Cart two_ports.separate_card_tallies: geel na overname en rood bij volgende CPU-overtreding na verlenging. |
| 3D1C, D69A, D8D4, D902, DAAA–DC4E | Landenwaarden, CPU- en aanvoerdersbonussen volgen de volgorde van de veldtaken. Eerste overname trekt de CPU-rij af; terugkeer na overgeslagen verlenging niet. Bij verlenging heffen vertrek en terugkeer van de betalende aanvoerder elkaar op, behalve de conditiebonus. | MAME World VS–land 0B: veldspeler +28..2B vóór verlenging 060A0406 / 0A0A0A08, P1 betaalt → 04080404 / 07070A04, P2 terug → 09090A06. Afzonderlijke late instap: D922 op C19, niveau 3→8. |
| 110FC–1110A, 113D8, 11542, 1174A–1182C, 11FF8 | Keeper leest de vanggrens uit zijn actuele vaardigheden. Aftrap en hervatting herberekenen bereik, anticipatie en tempo vanuit de openingssnelheid. | MAME World: vanggrenzen 0:0 op DF1, 8:7 op 1035, 8:9 na terugkeer P2. BLua32 keeper.extension_catch: bij dezelfde lob vangt de VS-keeper met worp 8 en stompt weg met 9. 224 tests in 15 suites geslaagd. |
| E688, D8BC–D8FC, 1E544–1E54A, 1E770–1E79C, 20122 | Bij continue vervallen de acties van beide spelers. Wie een verlenging eerst overslaat, keert met Start op hetzelfde veld terug met eigen land, aanvoerder en saldo, zonder keuzescherm. Pas bij de loting vervalt een ongebruikte plaats. | MAME World met actiemenu, klok op E00 naar nul, acties 3 en 2 ingezet via debugger: EA3 beide gewist. Eén credit en beide Starts F7D: P1 betaalt. P2 betaalt 11D3 (9→11), D6AC op 11D4 met lid 7 en land 0B. Cart return_after_extension en zeven overige suites: 99 tests geslaagd. |
| D8BC, D9FA → DA38–DA50, 2F312 | Einde van elke tijdelijke actie en vertrek van een deelnemer wissen de versnelling van de speler en herstellen de normale formatie van het team. | World: DA46 wist +1A van tien veldspelers. Cart teammate_expiry_restores_formation: bij einde sprint P1 lopen teamgenoten weer naar hun normale posities, ook als P2 nog tijd op de aanvalsformatie heeft. |
| 1B844–1B84C, 1E794–1E79C, 2D4C4–2D560 | Actiepunten per betaalde plaats: behouden na winst, +2 bij verlengen en opnieuw +3 bij eerste aankoop. Geen aankoop tijdens de opstelling. Bij gelijktijdige Start gaat de laatste credit naar P2. | MAME World met actiemenu: P2 2→5 op 8C6, beide Starts C7C 2:5→2:9. Na winst 9 op 1467; verlenging F7D 9→11, 11D3 11→14. Late instap C19 0→2. Cart orders, orders_screen, two_ports en cup: 63 geslaagd. |
| 3CD2–3D18, 194B4, 20118 | Optie winner_stays in rules/cabinet: bij winst in een onderling duel blijft alleen de winnaar voor de volgende ronde. Beide persoonlijke kaarten verschijnen nog. Bij gelijkspel of standaardinstelling volgt het betaalvenster. | MAME World, twee Starts, op A80 4114A1=89, klok nul en scores 1–0 / 0–1 / 0–0. B03: bij winst 3DC0, bij gelijkspel E5E2. C6A verliezer uit loting; 1153 ronde 2 met alleen winnaar en 1:30. Cart cup: beide winnaars met eigen land door zonder extra credit; gelijkspel vraagt betaling. |
| 1F514–1F57C, 1F5A2–1F5CC | Speeltijd per credit via rules/cabinet: 60, 90 (World) of 120 seconden. Openingsklok en verlenging tellen betalende plaatsen, ook bij samenspel. Later instappen voegt één creditduur toe. | MAME met 4114A1 op 8C / 8E: solo 1:00 / 2:00, twee spelers 2:00 / 4:00, na instap op B33 1:56 / 3:56. Alleen P2 verlengt op D30: 1:00 / 2:00. Cart two_ports: operator_match_time, extended_match_time en standaardklok. |
| 3D18–3D78, E774–E828 | Betaalde verlenging van een onderling duel houdt het veld en de stand vast. De 18 overgangsticks blijven alleen bij een nieuw veld of PK. | World, twee fysieke Starts, klok op nul en uitploeg op 1 gezet op A80. Zowel P2 alleen als beide betalers: acceptatie C7C, hervatting D30 (+180), klok 011E respectievelijk 0300. Cart two_ports: beide deadlines, bal, stand en tijd. |
| 3B2C, D922, 2F372, DAAA, DBD6 | Gelijktijdig starten is niet hetzelfde als later een CPU-ploeg overnemen. Bij verlenging krijgt de CPU de nieuwe niveauwaarden en vervalt vermoeidheid én overschot op beide teams. | MAME: bij start 0:0 deelnemers op 7DC → niveau 3 bij aftrap met 1:1 deelnemers. Bij verlenging P2 alleen niveau 3, samen 8. Met ronde op 3 en reserves op 1/512 gezet: P2 alleen niveau 9, beide reserves 240 op D31. Cart two_ports: P2 betaalt in ronde 3, CPU terug op volle snelheid plus één, beide reserves 240. |
| 2E4F2, 2F7D0, 2EEF8, 2E7D2 | Na het wachten op een pass maakt de loper bij een balhouder binnen 512 eenheden eerst ruimte, ook na balverlies. De ploegstatus bepaalt de snelheidsbonus. | World VS–Frankrijk flank-shot, 1–2. Op 3189 liep de eerste Franse veldspeler naar de zijlijn (+3,−30) in plaats van schuin weg (+26,−15). Na correctie 2F91–3190 t/m eindsignaal: alle 22 spelers gelijk in veld-X/Y en kijkrichting (11.264 vergelijkingen); toevalswoord 512/512 gelijk. Start 094E met 908E; geen bewijs voor andere wedstrijden. |
| D516/D5DE, D754–D788, 174D0, 181C6 | Bij een doelpunt blijft de besturing wisselen zodra spelers weer beschikbaar zijn. De bal op de middenstip zetten wijst niet zelf de besturing toe. | World VS–Frankrijk, flank-shot, neutraal na 3590: 1–0 → 1–1 → 1–2. MAME D788 en BLua32: P1 van slot 9 naar 7 op 2C4D, naar 8 op 2C57 en naar 0 op 2C67. De spelers die de besturing loslaten wachten daarna met verdedigen. |
| 80D0, 25554–255FC, 2FC2E | Tijdens de terugloop van de camera blijft de rangschikking bevroren; de baltaak neemt pas de volgende beurt over. | MAME: laatste rangschikking 2C24, hervatting 2C66. Vanaf veldklok 094E met startwoord 908E; tijdelijke vergelijking 2DC0–2F80: 449/449 ticks gelijk voor XYZ in veldwoorden, balsnelheid, balvlaggen en toevalswoord. Vóór de correctie week het toevalswoord af op 2DD5 en had Frankrijk op 2F80 de bal in plaats van de VS. Geen uitspraak over alle tussenliggende ticks vóór 2DC0. |
| 12A34–12A54, 11360–113D8 | Bal uit bij keeperhervatting: de tweede ploeg krijgt geen tussentijdse beurt in open spel. De andere keeper blijft wachten in plaats van ook gebaren te kiezen. | MAME World VS–Frankrijk, corner: op D03 gaat 1D5A van 4 naar 2; 40FF68 kiest de wachttijd, 410A68 blijft op 113A0. Vanaf AADC één trekking naar 5E67, niet negen positiekeuzes. |
| 25654–25660 → 1AD74, 175A4 | De veldbestormer verdwijnt zodra hij buiten beeld loopt. Na 40 ticks ziet de uitbaltaak het einde direct; na een kaart volgt de controle één beurt later. | Hoekschop: uit beeld 10AC, vrijgave 10D4, melding vanaf 1156, spel hervat 120E. Geel: F78 → FA0 → FA1. |
| 01FBC, 2571C, 17A6C | Geel, rood en hoekschop zonder ingreep in de toevalsreeks tijdens het spel. | Tijdelijke BLua32-meting vergeleken met MAME-breekpunt 01FBC: vanaf veldklok 094E met startwoord 908E tot en met de hervatting gelijke RNG-eindstand per tick. Geel 2239 ticks / 1209 ROM-trekkingen / eindwoord 001A; rood 2770 / 1220 / 13D4; hoekschop 2241 / 4926 / B48E. Geen vergelijking vóór 094E of bewijs voor andere routes. |
| 1AFFC, 1B190–1B1B2, 1AD5A, 17F90 | Ook na geel kan de veldbestormer komen. Na beide kaarten start taak 32 in dezelfde beurt als de oproep, bij bal uit één beurt later. Na afloop krijgt de arbiter opnieuw de vrije trap toegewezen. | MAME World VS–Frankrijk, flank-shot, teller 120 en instelling AD, voor rood twee eerdere overtredingen. BLua32 bereikt 8628 op C95 (geel) of 9C42 op EDB (rood): reactie op E27 respectievelijk 1047 met dezelfde arbiterpositie; vrije trap genomen op 120C respectievelijk 141F, tien respectievelijk negen Franse veldspelers. |
| 1759E–176F2 | Publiekswissel pas na de optionele veldbestorming, één keer bij de hervatting. | Volgorde uit assembly; geen audiomixvergelijking. |
| 17AAA–17AE2, 17A6C, 16A6C | Hoge camera vanaf de plaatsing bij hoekschop en inworp. Terug naar de speellens op het fluitsignaal. | MAME World VS–Frankrijk zonder veldbestormer: D95 en DB5 hoek 40, hoogte 98, brandpunt 158; DE5 terug op 80/78/158. BLua32 restart_orders: schaal bij hoekschop en beide inworpen gecontroleerd. |
| 1ACAA, 25772, 20F64–2105A, 70F8/7164 | De veldbestormer wacht op de melding; close-up en achtervolging volgen het cameradoel. Buiten beeld loopt de scheidsrechter twee stappen, tijdens een lopende horizontale pan wacht de zoom. | MAME World hoekschop, teller op 120; BLua32 bereikt D5DF op DE4. E1F arbiter F0E/1562; F5E arbiter 1292/1574 en veldbestormer X=1448. |
| 258B8–259A2, 20B7E, 21126–2117A | Twee ontbrekende aanloopposes, vier zwaaibewegingen inclusief pose 33. De scheidsrechter bloost, valt en krabbelt overeind. | MAME EA5 → F5E: 185 ticks tot cue 62, niet 95. BLua32 op 10B4 weer op X=120A; 258 kleurmetingen uit de ROM-uitvoering gelijk na BGR555-omzetting. Invasion-integratietest tot hervatting van het spel. |
| 1C3E8, E896 → 5CDE | Landenkeuze en continue-kader delen geen paletnummers meer. De laatste zes stappen van de vlagverduistering werden door kaderkleuren vervangen. | Gegenereerde bank: 139 unieke nummers, twaalf verschillende aflopende vlagpaletten en zeven correcte kaderrotaties. selection_screen en result_screen geslaagd. |
| 209CC, 210E0–210F2, 211D6–211E6, 2125E | Scheidsrechter na balcontact: achterwaartse stap −120 in plaats van +136, in beide richtingen inclusief de uitloopsnelheid. | MAME World vanaf A67, snelheid 24, X=0. Achteruit B08: −295 → −415, B04: 304 → 431; vooruit AB5: 265 → 416, AB9: −256 → −400. BLua32 referee_footing voorheen −159 op B08, nu alle vier gelijk. |
| 17F16–17F76, 13650, 136E6 → 13730, 18172–18194 | Vrije trap na de opstellimiet: achterblijvers stoppen bij spelhervatting waar ze zijn, nemen de eindrichting aan en verlaten de muur. | BLua32 late_wall via de scheidsrechter: één verdediger op tijd. Vóór de correctie bleef verdediger 1 onderweg; nu zijn alle tien veldspelers binnen twee ticks beschikbaar. Ook links en rechts met normale loopsnelheid gecontroleerd. |
| 17156, 10250, 104C0–10508, 25044 | Herhaling na het scorebord, ook midden in een viering. Bij terugkeer breken de veldspelers van de scorende ploeg hun actie af en keren ze terug naar de opstelling. | MAME World VS–Frankrijk, pass bij A66 met selectiesom FF: B89 overgang, BB6 bediening (+336). Opdracht 20 bij D4F, bij afbreken op BF4 al bij C0C. BLua32 paal → goal: bediening na 336 i.p.v. 439 ticks; aftrap getest na afbreken en automatisch einde. |
| 16FA6 → 171FA, 85A2, 17038, 1051A–10550 | Eigen doelpunt gaat direct naar de aftrapformatie, ook na paalcontact. Bij binnendribbel tellen de persoonlijke punten, maar kan niemand de herhaling overslaan. | MAME World VS–Frankrijk: eigen pass A66 → C46 zonder 10204. Gecontroleerd balbezit bij 16FAE en herhalingssom FF: 17038 → 1051E → 10550 zonder invoerlus. Beide BLua32-regressies faalden vóór de correctie. |
| 127B6 → 852A, 12916 → 8460 | Uittrap: bij loslaten uit de handen geen trapgeluid 1A meer. | MAME World VS–Frankrijk, A bij 12642: los op 2777, pas bij voetcontact op 2801 opdrachten 2D en 19 (beide via stackwrites bevestigd). BLua32 keeper_punt: stille val, daarna beide cues en balsnelheid 40. |
| 8578, 12002–12042, 12154–122B6, 122F0–123E0 | Keeper: balbezit bij vastpakken, veldgrens vóór het glijden en publieksreactie bij duik of na hoog opvangen. | MAME World VS–Frankrijk, CHEERS WITH: duik 2744; hoge bal 2713, draaien 2743; lage bal pas 2747. Beide X=170A na 12 stappen. Randproef X=1990→1980→1965, balhistorie 5→A→14. BLua32: beweging en AEM-kanalen met en zonder publiek getest. |
| A820–A8B4, A91E–A93C, CA84–CB0A | Sprongpass: stick bij contact bepaalt de vlucht. Op de landing klinken 25 en 07 en hervat de speler direct, zonder zeven extra wachtbeurten. | MAME World VS–Frankrijk, rechts vanaf frame 2838, omlaag + B op 2890, B los op 2891. Stick los op 2891/2892: snelheid 32 bij contact (2658), hoogte 185 op 2676. Los op 2893 of vasthouden: 20 en 679. Landing op 2675, Y na de veldbeurt D38 neutraal of D1C bij vasthouden. Cart footwork 4/4 gelijk; beide cues gecontroleerd via AEM. |
| A2F0–A36C, AD1E–B286, CB8C, CC22, CF10 | Negen schoten bij eerste balcontact: menselijke richtcorrectie bij aanloop of contact, los van lichaamsbeweging. Publieksreactie 3A volgens CHEERS, landing 25 bij afloop van de sprong. | World VS–Frankrijk: bij A2F0 positie EC00/0600, doelrichting 128, D5 en klok gevarieerd. Start 2624: korte volley +8, draai +10 en hak +12 richting 110; kopbal +15 richting 109. Start 2625: lange volley +12 en twist +18 richting 109, vallend +5 richting 110. Schaar 2650 +23 en omhaal 2730 +17 richting 109. Zonder besturingsbit korte volley 128. Cart footwork: 10/10 gelijk voor loslaattick, snelheid en richting. Landing kopbal en omhaal met geluid; CHEERS WITH niet beluisterd. |
| 1DCBE–1E220, 2404C–240BC, A6AC, A824, AB9A, C69C, 106E0 | Aanvoerders op het scorebord: reacties op de tussenstand na een normaal doelpunt, hakje, lob, bal over sliding, uitputting en speciale schoten. 72 extra beelden voor acht aanvoerders. | MAME World flank-shot: 1–0 op 3617, reactie 3 op 3648, eerste beeld 3649. Met beginstand op 1–0 gezet: bij 2–0 reactie 4, beelden op 3649/3659/3665, herhaling 3725. Cart pass_credit, footwork en special: beide teams, eigen doelpunt, acties en herstel. |
| 2CA30–2CA58, 1914A–19178, 19316–19354 | Reguliere strafschop: wedstrijdstand en beide persoonlijke tellers volgen bij het loslaten van het net, niet op het schot. Serie houdt haar eigen bord. | MAME World flank-shot met overtreding naar het strafschopgebied verplaatst: P1 rechts, A op 3299; net op 3383, stand 1–0 en beide P1-tellers op 1 op 3444. Geforceerde volle kracht: 3623 → 3684. Cart two_ports.regulation_penalty_score: onveranderd t/m +60, eenmalig bij +61. |
| 18C9A–18CD4, 1894C–18996, 18AF0–18B20 | Strafschoppen: ook naar links kan een te late duik niet meer redden. De keeper duikt wel. | MAME World: twee betaalde spelers, gelijkspel geforceerd, stick bij 18CBA gezet. Kracht 94, doelen 1/2/5/6, beide spelers als keeper: teller −1 gaf 8 reddingen (18B20), −2 gaf 8 goals (18EBA). Cart two_ports.penalty_dive_deadline: P1 tegen P2, laag 7/8 en hoog 5/6 in beide hoeken. |
| C674–C684, 9D9E, 7BD4, C1E2, 12B5A–12B84 | Bij terugkeer op het veld vervalt de treffer. De keeper kan een herstelde aanvaller opnieuw wegslaan, maar niet tijdens een nog te verwerken balaanname. | MAME World duel: 0100 → 0000 na 121 beurten (2671→2792 en 2919→3040). Keeperproef op 2673: normaal 0200, met geforceerde aanname 0002 op 2672 blijft 0002 staan. Cart keeper_defence: balverlies en landing na herstel, balbehoud bij aanname van een bewegende bal. |
| 1CD4A–1CEE6, 1D874, 1DA00 | FIX: vier lijnen lager dan voorheen. INSERT COIN (1CDB4 wist S), PUSH SELECT en JUST A MINUTES als complete panelen uit de ROM. Privé-export selection_art.py: prompt_insert_coin, prompt_push_select, prompt_wait vervangen zeven losse regels. | MAME World ↔ Libretro software: beide vrije plaatsen CREDIT 0, muntvraag, Start en wachten (1410/1470/2230 ↔ 235/310/1085); startscherm beide regels en CREDIT 1 (1200 ↔ 135). Alle 5.734 niet-transparante tekstpixels gelijk in RGB555. Gelijke zichtbare fase, niet de achtergronden of tijdassen vergeleken. |
| 1B69E, 1BC54, 1BE44–1BF94, 1CD4A–1CEC6 | Tweede Start: gedeelde lezer tijdens de zoom, daarna eigen uitnodiging per vrije plaats. CREDIT wisselt met muntvraag, Start of wachtmelding, ook tijdens de overgang naar de landen. | MAME World P1 op 1302: P2 t/m 1365 betaald, 1366–1369 niet, 1370 wel. Rechtermunten tegelijk met Start: 1326 tijdens zoom wel, 1516 bij aanvoerders niet, 1517 wel. Zonder bevestiging 2071 laatste instap, 2072 te laat. Cart selection: zoom_reader_handoff, coin_during_member_selection, member_entry_deadline. Libretro: P2 wint strafschoppen 3–0 en speelt verder. Beeldcontrole hierboven. |
| 3A84–3AB4, 3F9E, 1B4A2–1B5DE, 1D8B2–1D8EE | Munt tijdens uitgeversbeeld / titel: laatste beeld vasthouden, zwart +6/+7, muziek +7/+9, achtergrond +10/+13, eerste geldige Start +12/+15, tekst +13/+16. | MAME World vanaf krediet 656 / 1856: Start op 667 / 1870 blijft onbetaald, nieuwe druk op 668 / 1871 betaalt in afzonderlijke proeven. Cart selection: beide grenzen en vasthouden. Libretro 17.400 frames: één rechtermunt, twee spelers, 3–0 na strafschoppen, P2 speelt ronde twee. Geen timingclaim voor munt tijdens demo of tussenbeelden. |
| 156A–15F8, 11FC, 1234, 1E38E–1E496 | Beide muntschakelaars tellen bij loslaten, ook over een rondewissel. Een vrije plaats accepteert Start vanaf de beurt ná de eerste credit. | MAME World: 1/4/12/24 beurten gesloten, krediet op 2803/2816/2834/2866 bij de eerste open sample. Start tegelijk met krediet op 2806: niet betaald, nieuwe druk 2822 wel. Aparte proef: 2807 wel. Cart title, cup, two_ports, two_keyboard en selection_music. De storingsmelding van een geblokkeerde fysieke muntgleuf (167A/16EE) is geen gamepadfunctie. |
| 6172–61B6, 1030–106A, 11F8–1266 | World-muntwaarde: links (5) één credit, rechts (6) twee. Gedeeld saldo tot negen, één per Start. | MAME koud, 40E784/40E788 = 1/2. Op 1056 links 1, rechts 2, beide 3. Rechts en beide Starts: 0 op 1302; vijf rechtermunten daarna 2/4/6/8/9. Cart two_ports, two_keyboard, selection en penalties: ook restsaldo na instap en continue. Muntwaarde vergeleken, niet de vertraging van de muntschakelaar. |
| 16FAE → 181C6, 181D8 | Franse aftrap na Amerikaanse 1–0 via de World-flankaanval. | restart: één munt, wachten bij PUSH START tot kastklok 1062, veldklok 094E. Toetsenbord vanaf 2606, Franse overtreding, vrije trap, schot, beide coaches, 1–0, Frankrijk neemt aftrap en de klok loopt door. Geen ingestelde bal, RNG of score. |
| 1E5E0–1E69A, 1E81E–1E890 | Instappen: beide keuzevlaggen staan stil. Het kader begint na drie beurten, verdwijnt bij verplaatsen en knippert in hetzelfde ritme door na bevestiging. | MAME World P2: keuze op 3022, eerste kader 3025, rijwissel 3027, kader terug 3028, bevestigd 3042. Cartproef: 16/16 kaderwissels gelijk in beurt, rij en variant t/m 3070. Geen pixelvergelijking. |
| D694, 1E35C–1E50C, 1F5A2–1F5FC | Instap: eerst tikt de klok, daarna betaalt de vrije plaats. Volgende beurt +90 seconden, ook vóór de aftrap. Op nul geen nieuwe tijd. | MAME World solo met tweede munt: D694 op 2618. Start 2 vanaf 2617 te vroeg; vanaf 2618 betaald op 2620, 3:00 op 2621, aftellen vanaf 2860. In spel: Start vanaf 3000, betaling 3002 bij 1:28, 2:58 op 3003, 2:57 op 3058. Op 3001 klok gezet op laatste tik: wel betaald maar geen verlenging; bij 0:00 geen betaling. Cart two_ports: opening_join_window, late_join_clock, last_tick_cannot_extend_play, no_admission_after_zero. |
| 089DE–08A9A | Verborgen beeld: onthulling van onderen, 300 beurten volledig zichtbaar, daarna −8 per kleurkanaal. | World: code via 410E7B vanaf 872, 89DE op 920. Eerste volledige regels +4, volledig +49, vervaging +349, zwart +379, einde taak +385. Cart title_codes: +27 onderste 114 regels, volledig beeld en +359 elk gelijk in RGB555. Boven het opkomende beeld blijft in de cart de titel staan in plaats van de uitgestelde demo. |
| 3A23A, 3A8DA–3A96E | Titel: de eerste sterpose volgt één beurt na de bijbehorende balpositie, niet twee. De afwijking bij het logo zat in de sterren. | MAME World koude start: 40E85C=3D2E vóór 1850. In de vergelijking dezelfde RNG-invoer na titelbeurt 171, niet in de cart vastgezet. MAME 1853, 1858, 1871, 1873, 1884, 1891, 1900, 1911, 1922, 1931 en 1933 tegen titelcaptures op frame −1640: elk 71680/71680 actieve pixels gelijk in RGB555. |
| 265BA–26608, 16C42–16C66, 16D40–16D5C | Medailles en shirtwissel: de stap van het gevolgde punt (Q16) overschrijft niet langer de resterende veldverschuiving. Projectierijen ±256 keren ook tegen de vorige beweging in. | Vóór: camera naar de zijlijn vanaf beurt 1912 resp. 1130. Na: eindfilm 2, MAME p2 en cart, scroll X/Y 512/512 gelijk op 3155–3666; bij terugkeer van het podium −15, −28, −13, 0 op 3574–3577. Eindfilm 3: alle elf paren wisselen. |
| 200A6, 200D0–20102, 25CD0–25D5E | YOU ARE SUPER HERO schuift tot +173. Foto en tekst verbleken samen; alle drie de eindfilms komen uit wit tevoorschijn. | MAME solo, frame 3450 ronde 7, 1–0, tijd nul; 20092 op 3930. +12 elke vier vanaf +250, wit op +322. Seeds 1/2/2A2F: veld vanaf filmbeurt 18, normale kleuren op 158. Cart cup_screen: stilstaand bord gelijk in RGB555, tussenfasen visueel gecontroleerd, GPU-kleurbenadering. |
| 205D6, 20362–203B8, 1D216 | Tegenstanderloting: teller schuift mee naar binnen. Bij vertrek vergroten vlaggen, tekst en teller; de foto blijft op schaal. De kleuren vervagen naar wit behalve die van de teller. | MAME coop, zelfde 1–0-proef als hieronder: laatste vlag 4052, zoomregister vanaf 4128, +6 per twee beurten vanaf 4129, volledig wit op 4203. Cart cup_screen.shared_roulette: zoom en laatste fotofase visueel gecontroleerd, gekozen tegenstander in ronde 2 bevestigd. GPU-schaal en kleurbenadering, geen pixelpariteitsclaim. |
| 20108–2013E, 2022A–20256, 204CA/20502 | Tegenstanderloting: eerst A/B/C van de overgebleven spelers combineren, dan pas een nieuwe druk bepalen. Rand 1P bij solo links, 2P bij solo rechts én samen. | MAME capture_selection solo/right/coop, frame 3450 tijd op nul en deelnemend team 1–0 voor: D7=18/17/19, sprite 6/9/9. Coop: A1 vast vanaf 3700, A2 erbij op 3982, B2 op 3988. Teller 699 → 697 → 691, remt pas bij B2. Cart cup.teammates_share_the_stop_buttons en cup_screen.shared_roulette (C1+C2, daarna B2), 2P-rand op beeld gecontroleerd. |
| 074E, 1C082/246/350/55A, 1E5B0/672, 185E0, E704/E8E0, 20252, 2724A | Derde actieknop per poort bij aanvoerder, land, later instappen, strafschopkracht, continue, tegenstanderloting en aftiteling. Munt blijft afzonderlijk. | MAME capture_selection.lua versus en versus-c: 2251/2251 gelijke meetregels (1250–3500). Cart: beide routes op beurt 1026 naar landen 19/11. selection, two_ports, full_time, cup, penalties, orders: 77/77. |
| 18578–18596, 18604, 2D1AE | Strafschop: één AEM-signaal op de eerste richtbeurt na vastzetten op 112. Geen signaal bij 111 of als de aanloop al begint. | Beide MAME-opnamen recorded-penalty en full-penalty: één CMD 2EA0 2A 1859A. Cart shoot_and_save_to_qualify: stil op 2E9F, signaal op 2EA0, geen herhaling tot contact en geen signaal bij de volgende zeven schoten. |
| 115CE–11632, 112AE | Bij een vrije bal vanaf 768 eenheden komt de keeper alleen uit als alle vijf achterste veldspelers actief en verder dan 1024 van de bal zijn. Een afwezige of gevelde verdediger beëindigt de zoekslag. | MAME World VS–Frankrijk 2700, keeper X=6000. Bal X=4900, dekking op 1024/1025: X=6008/5954. Alle afstanden 1600 met laatste verdediger weg of neergehaald: X=6008. Zonder die verdediger bij bal X=5232/5233: X=6010/5954. Cart keeper_defence.loose_ball_cover en loose_ball_missing_defender: 6/6. |
| 11B76, 11BCC → 1213E | Keeper breekt de aanloop of het wachten af zodra de bal buiten is. Bij een koerswijziging binnen de lijnen blijft de oorspronkelijke wachttijd gelden. | MAME World VS–Frankrijk: lob op 2700, op 2711 over de lat, keeper blijft op X=5775 t/m 2716. Tweede proef: richting 64 op 2729, wacht t/m 2736 en draait op 2737 naar 120. Cart keeper.lob_over_crossbar en turn_after_deflected_lob. |
| 11FBA–11FD4 / 12044–12074 | Na affluiten kan een vangpoging geen balbezit meer opleveren. Een ingezette vuistslag kan nog wel afweren. | MAME World, lob vanaf hoogte 650, spelonderbreking 1 of 2 ingesteld na 2743. Start 2700: snelheid blijft 54. Start 2701: snelheid 27. Cart keeper.whistle_before_takeoff controleert beide na een overtreding. |
| 118D0–11964 | Bij een dalende lob gebruikt de keeper de tweede hoogtevoorspelling op de doellijn met teken. Alleen exact nul betekent blijven staan. | MAME World VS–Frankrijk 2701, keeper X=5500, bal X=4096, beide Y=0E80h, snelheid 54, stijging 34. Beginhoogte 736/737/738 geeft −1/0/+1. Op 2745 buitenste twee: spronghoogte 29 en afweer met snelheid 27; midden: staande vangbal op 2746. Cart keeper.descending_lob_on_the_line: 3/3. |
| 2FC14 / 30A20, 2F8B4 / 3069A | Na balverlies mag de CPU opnieuw naar dezelfde rol passen. | MAME World VS–Frankrijk: bij 2624 rol 1 ingesteld, verdediging wist deze. Bij 2700 ronde 4, druk van opzij, voorwaartse optie op 400h. MAME en attack.reuse_forward_after_turnover: pass op +5, snelheid 36, richting 0. |
| 2E8EC–2E952 | Na vier afgewezen opties gaat de volgende speler verder bij de vierde, niet de vijfde. | MAME World bij 2700: rol 6, historie 3, rollen 4 en 5 afwezig, geen ontvanger, index 0 → 3. Cart attack.pass_after_exhausted_options: volgende speler past vooruit naar rol 1. |
| 2EBBC–2EC10, 2EA92–2EB3A | Voorzet zonder vrij aanspeelpunt: vanaf ronde 2 gaat een ongekorte woordafstand ≥ 1500h naar de gewone schotroute, ook bij eerste contact. Een draai blijft mogelijk. | MAME World VS–Frankrijk, idle, gecontroleerde posities en invoer bij 2700, Franse aanvoerder X=1600h. Ronde 2: Y=0502h (14FEh) pass 34 op +5, Y=0501h (1500h) schot 63 op +0 of na draai +10, richting 64. Richting 192: FEFEh in ronde 1 pass 33 op +5, ronde 2 schot 63 op +0; FF04h eerste contact ook schot 63 op +0. Cart attack.long_cross_threshold en reverse_cross: 6/6 gelijk voor loslaattick, snelheid en richting. |
| 2EC92–2ECAE, 2EDA0–2EDC0, 2EFF6–2F07C | AI controleert beide zijlijnen en eigen achterlijn bij elke dribbelstap, niet alleen bij de eerste. | MAME World VS–Frankrijk, idle, Franse aanvoerder. Gecontroleerde positie en looprichting bij eerste stap; bij korte dribbel ronde 2 en drukafstand 0230. Gewoon 2701→2702: (0063,1750)→(007C,1769), (0063,02B0)→(007C,0296). Kort 2700→2701: (0063,1750)→(007E,176B), (E7B0,0E00)→(E794,0DE4). Cart kiest de richting via verdedigers; 4/4 eindposities gelijk in positioning. |
| 13558, 1133A–11346, 116B4, 11098 | Na de strafschop behouden beide keepers de fracties van hun veldpositie. De ontvangende keeper zet vóór de draai nog één stap naar de losse bal. | Zelfde World-proef als hieronder. 3781: D3=A9700E00, snelheid 24, stap +002FFFA0. Bij 123AC op 3782: Y=0E30. Met alleen D3-fractie op nul bij 116B4: Y=0E2F. Cart keeper_defence.penalty_return: beide gelijk. Andere keeper bij 13564: D3=5EDC0DCB → 5EDC0E80. |
| 19186–19314, DC74, 123AC–12648 | Gemiste losse strafschop: veld en keeper hervatten tijdens de witte overgang. Na uitworp volgt de camera het spel. | MAME World VS–Frankrijk: op 3027 bij 17D50 alleen overtredingsplek naar (−1500h,E00h), A vanaf 3700. Mis 3568, veldherstel 3780 (+212), formatie 3781, keeper draait 3782, invoer 3812, 28CA vrij 3822. Cart discipline: +212, ploeg beweegt en camera volgt, één B-puls op +32 na veldherstel geeft uitworp, tijd verstreken: eindsignaal na +42. Geen volledige baanvergelijking. |
| 11052–11094, 01FBC | Gewone Super: bij afweer geeft EXT.W vóór LSL.L twee verschillende bogen. | MAME World VS–Frankrijk, flank-shot: op 2668 bal op keeper (−6090,3371), Z=0120, snelheid 64, richting 128, vlaggen 1100. Vóór 11046 RNG=1CEF of 90F3. Hoogte, verticale snelheid en snelheid t/m de eerste stuit: 49/49 (top 694, stuit 2717) en 34/34 (top 430, stuit 2702) gelijk in de cart. special high_parry/low_parry. |
| 07A90, 085C8 | Een krachtig schot beëindigt de contactvertraging vóór de keepercontrole. Na afweer is de losse bal direct speelbaar. | Assembly en special parry_recovery: veldspeler neemt de terugkomende bal onmiddellijk aan. |
| 0778E, 07E06–07E44, 2C6F2 | Gewoon schot: bij elf bezette plaatsen kaatst de bal zonder netvervorming terug op een kwart snelheid. Laatste vrije plaats gaat vóór het schotspoor van dezelfde beurt. | MAME World flank-shot: op 2668 X=−19E0, Y=0E00, Z=0120, snelheid 64, richting 128. Vóór 7E06 tien of elf graseffecten geplaatst. Op 2672 met tien: snelheid 54, richting 128. Met elf: X=−1AFF, snelheid 16, richting 0. Cart: score crowded_net aan beide kanten. |
| 12D62–12D74, 12EA4 | Hyper Shot met keeper bij volle bezetting: geen netvertraging of tweede netcontact wanneer er plaatsen vrijkomen. | Onderstaande keeperproef met VZ=−D000 en elf graseffecten op 2674 vóór 12D74. MAME en cart: bal X, Z, VZ en snelheid gelijk op 81/81 beurten (2689–2769). Doelpunt op 2767, bal op X=−2806. Cart: special hyper_full_field. |
| 2C7FE–2C80A, 10E64 | Net en zwevende uitrusting delen de animatiefase bij hergebruik van dezelfde plaats. | MAME: record 411994 vrij op 2736 met +10=C928. Op 2737 het nieuwe effect op 10DD8 gezet; eerste beeld op 2738 is 16BC. Cart: field_effects gear_after_net. |
| 12D1E–12DDC, 134AA | Hyper Shot: buiten beeld wacht de keeper niet op ongetekende sproeibeelden. | MAME World VS–Frankrijk, flank-shot: op 2668 bal op keeper (−6109,3353), Z=0120, snelheid 64, richting 128, vlaggen 1300. Op 2674 X=−6925, Z=185; terugslag 2689, tweede landing 2766, doelpunt 2767. Cart: special hyper_offscreen. |
| 070F8–071CE, 10E7C–10F02 | Bij volgen eerst maximaal 15 horizontaal, dan op de volgende beurt het restant en de verticale beweging. Taak 4D start na 40; eerste losse deel verschijnt één beurt later. | Zelfde proef: 118/118 beurten (2669–2786) keeper X/Z en scroll X/Y gelijk in MAME en cart. Schokken vanaf 2689 en 2737, volgen hervat op 2786. Geen vergelijking van alle losse delen. |
| 10E08–10E56 | Zwevend deel stijgt bij overgang naar knipperen tweemaal vier eenheden. | Assembly en field_effects left/right: uitdrijven naar het veld en knipperend verder stijgen aan beide kanten. |
| 245D6–245EE → 1780A | Na rood lopen de protesterende spelers elk direct na hun laatste gebaar terug in formatie. Ze wachten niet op de vrije trap. | MAME World flank-shot met de Franse overtredingsteller op 2 vóór 1AF38. Spelers 16 en 17 vertrekken op 3436 en 3489. Op 3560 staan ze op (−272,1684) en (−338,3770), ook in de cart. discipline red_regroup. |
| 246C4–246F0 → 1B17E → D0C6 | Bij het verlaten van het veld loopt alleen het beeld verder. De weggestuurde speler blijft buiten de hergroepering. | Zelfde proef: vanaf 3397 blijft X=−0D14 terwijl de tekening 28 per beurt opschuift. Op 3579 neemt een ploeggenoot de aftraprol over, op 3590 kijkt hij richting 96. discipline red_regroup. |
| 7D80–7DAA, 7FF0–80AC | Kleurcyclus Hyper Shot loopt door in het doel. Bij paal of lat vervallen kleurcyclus en nieuw spoor meteen. | MAME World VS–Frankrijk, gecontroleerd op 2668: X=−19E0, Z=0120, snelheid 0040. Y=0E00: 804C t/m 2698 en 80AC op even beurten; Y=0B10: geen van beide, terug op X=−19FF. Cart: special hyper_net/hyper_post, special_screen. |
| 18E4C–18F50, 81C8 | Strafschoppen: eigen rotatie vanaf 1, snelheid na afremmen, doordraaien in het net. 18F06 gebruikt dezelfde vier beelden als 81C8. | MAME World betaalde serie, 18F50: op 11341 en 11888 stilstaand 0054; 11344 en 11891 beginnen met 5C 59 5B 5C 54 5B 59. Snelheid 68 tot 11438, 1A vanaf 11439. Cart: shootout_screen met tijdelijke vergelijking van de getekende bal bij de eerste zeven vluchtbeurten; penalties. |
| D262–D316 → 106D2, 9DC4 | Super/Hyper: een lopende trap of gewoon duel sluit ontvangst niet uit. De nieuwe actie vervangt de oude. | MAME World VS–Frankrijk, 2670, 15 seconden, gecontroleerde ontvanger op landingspunt: 0201 en 2201 starten de scène; 8201 en 0201 met +1C=2 niet. Cart: special challenge, follow, refusals. |
| 177B0–17808, 17500, 17554 | Inworp en corner: positieve veldspelers meetellen ongeacht pose. Binnen 0500 krijgt de tweede de voorkeur. | Assembly; setpiece throw_after_challenge, touch_aim en corner. |
| 75B8–7620, 17E08–17E74, D148–D154 | Vrije trap, muur en hulp aan een ploeggenoot gebruiken dezelfde negen kandidaten. Bij hulp pas ná selectie controleren op openstaand balcontact. | Assembly; discipline left_wall/right_wall en contact captain_counter. |
| D480, 30280–303FC, 20786–2079C, C450, C53E | Bij een menselijke ploeg is de begeleider vrijgesteld zolang zijn rol loopt. Tijdens de worp blijft die rol bestaan. Bij hervatting van zijn veldtaak beëindigt een lopende pass de begeleiding, een schot niet. | World met ingestelde greep en zichtlijn: 2677 geen overtreding, bij onderdrukken van +93 op de leesbeurt wel. Pass: 2677 vrijgesteld, 2703 rol weg, 2704 alsnog overtreding bij landing (40FE68). Schot: 2704 nog vrijgesteld. Cart: orders guard_throw, guard_pass_during_throw en guard_shot_during_throw. |
| 11A86–11AD4, 11B16–11B72 | Bij een gestuurd schot kiest de keeper zijn aanloop één keer. Bij zijpassen draait hij nog steeds naar de actuele balpositie. | MAME World 2660–2668, schot vanaf (−5100,4864), snelheid 54: bij 159 en bij bijsturing van 159 naar 161 op 2661 dezelfde draai 88 → 80 → 72. Cart: keeper_defence curve_during_save toetst de tweede stap. |
| 11240–112AA → 12AFC–12B94 → C4AA | Keeper maakt de bal los bij aankomst en slaat na twaalf beurten naar de oorspronkelijke speler. Een eerdere vangst onderbreekt de beweging. Zes poses per richting (1105–1110); lokale exports opnieuw maken met pack_players. | MAME World, VS–Frankrijk, posities ingesteld op 2660: 1105–110A op 2661–2684, 0200 bij slachtoffer op 2673. Dichter bij de keeper: bal gevangen op 2663 of 2664, geen slag. Cart: keeper_defence drive_carrier_back en collect_before_impact. |
| 113F4 → 114E4 → 11208 | Vanaf ronde 3 dekken keepers het geregistreerde landingspunt in de doelzone vóór de gewone passvoorspelling. | MAME World, zelfde ingestelde vlucht, Y van keeper op 2660 → 2668: ronde 2 3353 → 3545, ronde 3 3353 → 3161. Cart: anticipate_delivery met pass_to vergelijkt de looprichting. |
| D998–D9E8, 2028–204E, 85EE–85FE | Bestuurbaar schot draait door over de bytegrens. Richting blijft een woord; reflectie en richtingstabellen voor bal en keeper gebruiken de lage byte. | MAME World, actie 4 en beginrichting ingesteld, 2664–2668: 252 → 254 → 256 → 258 → 260; andere kant 2 → 0 → 65534 → 65532 → 65530, ook na wissel naar links. Cart: orders steer_across_east en steer_below_zero toetsen de baan. |
| 8368–838E | Bij een hoge stuit met snelheid ≤32 geeft alleen Y van 0 t/m 1A00 een graseffect (BHI). | Assembly en field_effects vertical_bounce: geen effect op −1, wel op 0. |
| 3C00 → 2DEA4–2DF06, 2D648, 2D9BE, 2DCA8 | SPECIAL MENU WITH: automatisch één keuze per deelnemer vóór het aftrapbord. De wedstrijd wacht, niet de kastklok of de instapbediening. Elke verandering van ↑/↓/C bemonstert de vastgehouden knoppen. | MAME World met operatorinstelling 85: twee spelers, open op 2457, zonder invoer dicht op 3658 (1201 beurten). 1P kiest versnelling op 2532, 2P begeleiding op 2572. Solo open op 2564, 2P treedt toe op 3331, dicht op 3765. Cart: shared_countdown, independent_orders, join_during_choice, points_board. |
| 2D708–2D71E, 2D88A–2D8C0, 2DE0E | Punten met dezelfde tien sprites als de prijskolom (162F–1638); BUY-IN en UNITS wisselen elke 60 beurten. | Vergelijking World-schermen en cartopname met vijf punten, geen pixelmeting. Bestaande lokale exports hebben ook order_price_0, 5, 7, 8 en 9 nodig uit score_art.export_special_menu. |
| D69A → D902, DCF6–DD18, DB5C–DBC0 | Bij late instap eerst alle twintig veldspelers op minstens 240 conditie brengen. Dan pas de bonus van de gekozen aanvoerder bij zijn ploeg optellen. Geen herstel van eerder verloren loopsnelheid. | MAME World, fysieke join en joincoop: herstel op frame 3331. Twee extra proeven met 300 en 0 als uitgangswaarden op 3330: 300 en 240, met lid 1 op de toetredende ploeg 540 en 480. Cart: two_ports late_join_replenishes_both_sides. |
| 9E34–9E8E, BCBE | Zonder actiemenu slaat een nieuwe C-druk de normale afbouw van de sprint over, ook bij een neutrale stick of lege conditie. | MAME World 2660–2665: na neutrale C-druk 30 eenheden vooruit bij hervatting; met 2 resterende conditiepunten bij de eerste sprint 29 bij de tweede druk. Cart: orders neutral_burst en exhausted_burst. |
| 30428–30594 → 9ED6, A370, A3DE | Begeleider scant vanuit zijn volgende stap. Op de flank telt de actuele afstand tot de eerder gemarkeerde tegenstander. Binnen bereik kiest de normale duelroutine met bewegende B-invoer (FFD0), geen vaste sliding. | World 2660–2662, actie en veldposities gericht ingesteld in MAME. Op 100 een greep, op 768 een zijwaartse trap (X −20), op 769 meelopen met de draaiende balbezitter (X −32, Y +6). Cart: orders guard_throw, guard_kick, guard_follow. |
| D58A–D5A2, D668–D67A | Diep in de aanval kijkt de poort naar de laatste speler aan de bal. Solo blijft de bediening ook bij een trap van de tegenpartij op de huidige speler. Bij samenspel geldt die extra beperking niet. | MAME World, invoer ingesteld bij D500 op 2721. Afstanden 0800/0100, kandidaat op X=−1200 (hex), tegenstander 2100: solo blijft 40FB68, samen naar 40F968. Solo met 0100 of X=−11FF ook naar 40F968. Cart: loose_ball deep_shot, coop_deep_shot en outside_shot. |
| 8216, A60C–A646, B272, B302 | De speler kan tijdens de trap een terugkomende bal niet opnieuw aannemen. Ook bij een lopend schot en in de lucht, los van de getekende sprite. De draaiende volley sluit pas vanaf het raakmoment uit. | MAME World 2721, bal en eerste speler bij 7ADE op dezelfde positie ingesteld. Spelerswoord 2001: 825C slaat hem over. Met 0001 neemt hij de bal aan (40F568). Cart: loose_ball running_rebound en twisting_rebound tot en met de eerste nieuwe aanname; clearance voor kopballen. |
| D502, D53E–D55C, D5AA–D5B4, D606–D624, D64E–D656 | Bij een afgewezen wissel op de lijn opnieuw bij de eerste speler beginnen, buiten het veld verder zoeken. Lege rang herneemt de eerste speler in dezelfde beurt. Afstandsverschil als unsigned woord, solo en samen. | Gerichte MAME-proeven met gewijzigde invoer voor de routine, ticks 2720–2722: y=0x100 → rang 1, y=0xff → rang 2, lege rang 2 → direct rang 1. Afstanden 0x680 en 0x681: overdracht via beide paden. Cart: sideline_switch en coop_sideline_switch. |
| D718, D778–D874, D92A, DA12–DAA8 | Losse S-markering boven de aanvoerder. Na 50 wisselcontroles vliegt de verkleinde poortaanwijzer naar de volgende speler. De bediening gaat direct over. | VS–Frankrijk, rechts 2895–2954, ticks 2624–2859. MAME-spritelijst versus cart: 236/236 gelijk voor speler, anker en schaal van 1P en aanwezigheid van S; anker van S 104/104. Vier wissels; 2787–2799 op halve grootte. Geen beeldvergelijking voor 2P. |
| D7BA–D7EA → D718 | Bij aankomst van de aanwijzer begint de zoekvolgorde opnieuw bij de dichtstbijzijnde speler en de wachttijd bij 50. | MAME touch-us: aankomst 3202, speler 5 → 9 op 3204 in plaats van 3203. Zonder deze correctie bleef de bal binnen. restart_orders.home_throw controleert de Amerikaanse inworp na de hele aanloop. |
| 8210–821A, B980, BADA–BB1C, BB24, C1E2–C2D2 | Tijdens de gewone slag en het laten struikelen kan de speler de bal aannemen, tijdens de aanvoerdersslag niet. Zonder actieknop vervangt de aanname de beweging. Met knop gaat de beweging door. | World met ingestelde invoer, tegenstander en losse bal: 2665 bezit via BB24 en B980, geen bezit via BADA. Na BB24 weer lopen op 2674 bij loslaten, op 2681 bij vasthouden tijdens de aanname. Cart: loose_ball strike_trap, strike_held, trip_trap, captain_strike. |
| 76CA–770C, B2A6–B34C, 8216 | Een kopper blijft bereikbaar voor tegenstanders, ook nadat hij de bal heeft geraakt. Geen tweede kopbal in dezelfde sprong. | World met ingestelde spelers en bal: op 2665 bezit op hoogte 142. Zonder ingreep op 2666 kopbal met snelheid 36. Eerdere tegenstander raakt hem via 76E0: bal los op snelheid 34, speler blijft op hoogte 142. Omgekeerde beurtvolgorde: eerst kopbal met snelheid 36, daarna geraakt op hoogte 170. Cart: clearance head_away en header_interrupted. |
| 81EA–825A, B352–B3BC, 7BCE, C1E2–C202 | Tijdens de sliding, uitglijden en opstaan kan de speler de bal onderscheppen op hoogte 1–448. De eerste aanraking onderbreekt de sliding niet en veroorzaakt geen vertraagde balaanname bij het opstaan. | World met ingestelde losse bal: 2665 geen bezit bij 0/449, wel bij 1/36/448. Ook bezit bij 2689 en 2703 in afzonderlijke proeven. Hoogte 36: snelheid 34, volgende beurt eerst 0 via C1F2, daarna 34 bij de voet en 26 na de stuit. Cart: loose_ball slide_interception. |
| B352–B3D2, D3CA, CD46–CDD6, 8578, BF0C, 2400C | Alleen de aanvoerder of expliciete speciale invoer doet de krachtige sliding. Laatste gewone contact neemt de bal af zonder val. | Twee gecontroleerde World-routes: 2 × 94/94 gelijke balticks en 2 × 49/49 gelijke speler- en effectmetingen. Zie hieronder. |
| B376, AC66–ACBC, AAEE–AC64, BB92, DB9C, DC14 | Sliding waarschuwt de gemarkeerde speler. Uitwijkpas, sprong zonder of met bal, ook vanuit stilstand met bal. A722 → ACBC telt beide stappen voor het schot uit de loop. | VS–Frankrijk (World, MAME) ticks 2624–2699: 3 × 76/76 gelijk voor de zeven balwaarden. Gecontroleerde invoer, geen bewijs voor frequentie in vrij spel. |
| 7B14–7B3E | Geen extra knockdown bij een snelle losse bal via deze route | BFINS schrijft de kant van de ontvanger vóór BFEXTU die met dezelfde speler vergelijkt. BEQ naar 7BBA; 7B40–7B8C niet via deze ingang. |
| 9E8E, A1A2–A31A, A6A8, A820, A884, 7AD0 | Eerste balcontact met richting en A/B; hakbal met invoer op contact; korte sprongpass langs een verdediger met contactvertraging | Vijf fysieke routes VS–Frankrijk (World, MAME) ticks 2624–2699: 5 × 76/76 gelijk voor balvlaggen, X/Y/Z, snelheid, richting en verticale snelheid. Zie hieronder. |
| A4CC–A604, D72A | Hooghouden met schot zonder richting; vorige knopstand hoort bij de poort, niet bij de speler | VS–Frankrijk (World, MAME) ticks 2624–2749: 126/126 gelijk voor balvlaggen, X/Y/Z, snelheid, richting en verticale snelheid. Inclusief afpakken en heroveren. Tweede route met terugloop, ticks 2624–2821: 198/198 gelijk voor dezelfde zeven waarden, inclusief derde aanraking. |
| D516, D5DE, 17A30, 247A6, A1DE, A606 | Geen wissel naar een bezette hervatter; na vrijgave meteen het veld in; doorschieten uit de loop na 15 dribbelstappen | flank-shot VS–Frankrijk (World, MAME) ticks 2624–3617: 994/994 gelijk voor scroll X/Y, brandpunt, hoek, scheidsrechter X/Y en richting, bal X/Y en RNG. Geen vergelijking van alle spelers. |
| 1914A–19444 | Veldherstel na strafschop: na misser uitworp door keeper, na doelpunt opstelling, signaal en aftrap | discipline: raak, mis en verstreken tijd; penalties: serie. Misser: tijdstippen hierboven; geen volledige tickvergelijking. |
| 2E954, 2ED32, 2F834–2FA16, 3061A–30802, 1B14A | Aanval en hergroepering bij rood verwerkt in 9f3a576ae | attack, opposition, discipline, regroup, restart |
| 17DD6–17E74, 1810C–1816C | Muur bij de achterlijn: X vanaf −1980 tot exclusief +1980 (hex). NEG.L op X:Y leent één van de bovenste woordhelft. | MAME World flank-shot: op 3027 vrije trap ingesteld op X=−1900 of +1900, Y=0400, met bijbehorende aanvallende ploeg. Op 3028 lopen links drie verdedigers naar de muur, rechts twee. X=−1981 als muurpositie afgewezen. Cart: discipline left_wall en right_wall. |
| 17C2A, 18108, 18248–18520, BF80 | HAPPENING bij hoekschop en vrije trap, vlucht, contactreactie, camera, geluid en herneming | happening: beide hervattingen terug in open spel. Beeld en mix niet differentieel vergeleken. |
| 25A3C–25C8A | Zes veldvlaggen, contact, knikken en afbreken, losse vlag met schaduw | field_flags: alle zes posities, snelle en vijfde botsing, uitblijven van contact na afbreken |
| E5EC, E73A, E79C | Continue-muziek 68, fade 9B bij besluit, stop bij verlaten | result_screen: klinkt bij betaald keuzemenu en gestopt bij aftrap. full_time en penalties: 22 scenario’s. |
| Geluid | 17 extra effecten uit de bordopnamen in effects.csv | Bankdekking is geen bewijs van aanroep of mix. |
| 24A2C, 24C52, 24E8C, 24FC4 | Drie ritmes op de leidende vieringspose via Timeline en AEM | celebration: 10 scenario’s; geen audiogolfvergelijking |
| 7CF6–7D5E, 7E58–7EB0 | Na een misser kan de bal ook van buiten tegen het zijnet of op het dak kaatsen. Per geraakt vlak halveert de snelheid. De eerste lijnoverschrijding blijft beslissend voor de hervatting. | MAME World, VS–Frankrijk: op 2721 vóór 7CA4 snelheid 64, X=±19F0. Op 2722 bij Y-start ABC of 1144 vanaf hoogte 80: snelheid 32, richting 32 → 224 of 224 → 32. Vanaf hoogte 270 met VZ=FFFA0001: dak alleen 32, dak en zijnet tegelijk 16 aan beide doelen, VZ=4DFFF. Cart: setpiece near_side_net, far_side_net, net_roof, net_seam, left_net_seam. |
| 7D88, 121BC, 125D6, 1291A, 1292A, 1322C, 179E8 | Doelkader, hoge vangbal, stuit, uittrap, worp en ingooi | keeper, distribution, setpiece, pass_credit |
| 30F0, 3184, 31C2, FED0, 10204–10550 | Automatische VTR-herhaling, ring, camera, contactherhaling en afbreken | replay: paal → goal, afbreken door juiste speler, terugspoelen na contact, speeltijd en stand. Geen framevergelijking. |
| 7C82, 827E, 209CC, 212D0, 21410 | Scheidsrechter ontwijkt, draait of valt bij balcontact, met cue 31 | official_contact: twee treffers en hervatting van het volgen zonder spelonderbreking |
| 1E794, 2D4C4, 2D8F2, D336–D4BA, 30280 | Actieknop en optioneel puntenbord per deelnemer | orders, orders_screen, two_ports, cup; niet alle looptijden en combinaties vergeleken |
| 1A3A6, 1AB42 | Uitgeversbeeld met fades, 120 ticks en elke vierde titelronde. World 7FFFE=3 → F6F[3]=0B: bit 1 slaat de regiowaarschuwing over. | title, title_codes, selection_screen, cup; rondes zonder demo of ranglijst |
| 1759E, 1B194, 1ACD0, 20F64 en 256F0 | Veldbestormer bij de optionele kastinstelling invader_rate (0, 1, 2). World start bij 25868, niet 257D0. | invasion: melding, muziek, effect 62, acteur, hervatting via corner. Achtervolging bij hoekschop zie 20F64 hierboven; beide kaartroutes zie 1AFFC hierboven. |
| Top tien met naaminvoer, beide demowedstrijden en handmatig VTR-menu | Uitgesteld op verzoek | Geen implementatie in deze ronde |

### Bal afpakken · World 2.2O

VS–Frankrijk, rechts vanaf MAME-frame 2895 tot en met 2954. Vergelijking ticks 2624–2717: balvlaggen, X/Y/Z, snelheid, richting en verticale snelheid. Ticks 2669–2717: X/Y van beide spelers, richting en Z van de verdediger en aantal bezette effectplaatsen. Geen pixel- of geluidsvergelijking.

| Gecontroleerde wijziging na de aangegeven tick | Uitkomst |
|---|---|
| 2670: alle Franse veldspelers op Y=6000; 2693: de glijdende verdediger terug op X/Y van de dribbelaar | 2694: bal veroverd, 2695: Amerikaanse speler loopt alweer. CD70 wist bij onderloop ook het reactietype. |
| 2669: aanvoerdersbit van de Franse verdediger gezet | Vanaf 2670 grondspoor, 2671 bal veroverd, 2672 begint de tegenstander te vallen. Effecttaak 775A volgt de spelers en de bal; het spoor begint niet een beurt later. |

### Sliding ontwijken · World 2.2O

VS–Frankrijk, links vanaf frame 2840. Na tick 2663 krijgt de Amerikaanse aanvoerder de waarschuwing van B376 (+62 = 60, +5C = 410068). In de carttests start een Franse tegenstander buiten contactbereik de sliding. Geen vergelijking van geluid of spriteposities.

| Uitwijken VS / tackle Frankrijk | Invoer | Uitkomst |
|---|---|---|
| 10 / 11 (standaard) | Links | AAEE: speler springt, bal op de grond op tick 2675 |
| 12 / 11 (+29 ingesteld op 12) | Links | AB9A: speler beweegt met bal, balhoogte 259 op tick 2675 |
| 12 / 11 (+29 ingesteld op 12) | Links los vanaf frame 2898 | BB92 → AB9A: zelfde hoogte, speler blijft op zijn plaats |

### Eerste balcontact en pass · World 2.2O

Betaalde VS–Frankrijk-start zoals in `capture_match.lua`. Vervang de veldinvoer vanaf MAME-frame 2840; intervallen inclusief eindframe. A = schot, B = pass. De simulatie leest de schakelaars twee beelden later. Vergelijking beperkt tot de zeven balwaarden hierboven, niet de poses of het geluid.

| Invoer vanaf 2840 | Uitkomst in ROM en cart |
|---|---|
| Links vasthouden, A 2840–2861 | Schot uit de eerste aanname op tick 2636, snelheid 63 |
| Links vasthouden, B 2840–2861 | Zelfde uitkomst als A; geen gewone pass |
| Links t/m 2899, rechts + B 2900–2903, daarna los | Hakbal vanaf 2666, bal los op 2678 met snelheid 32 |
| Rechts vasthouden, B 2890–2893 | Gewone pass op 2656, snelheid 35 |
| Rechts t/m 2889, dan omlaag vasthouden, B 2890–2893 | Sprongpass vanaf 2656, bal los op 2658 met snelheid 20, geen onderschepping op 2660 |

## Historische nulmeting (geen actuele werklijst)

| Onderdeel | Wat de cart al doet | Wat ontbreekt of afwijkt |
|---|---|---|
| Titel, munten en selectie | Titel, start, landen, aanvoerder en tegenstander | Twee demonstraties, voorbladen, geheime invoer, sterren, verschil in logo en uitzoom bij selectie |
| Wedstrijd | Besturing, AI, passen, duels, keeper, speciale schoten | Zie P1 voor aanvallende AI. Zeven acties via SPECIAL MENU WITH |
| Spelregels | Kaarten, ingooi, corner, vrije trap, strafschop en serie | Protestpositie, hergroepering bij rood, extra effect bij hervatting, veldherstel na strafschop |
| Doelpunten | Score, vieringen, coach, camera, hervatting | Automatische herhaling inclusief opname, selectie, bediening en kader; enkele vieringsgeluiden |
| Stadion | Veld, doelen, publiek en zijlijn | Zes vlaggen, contact en afbreken |
| Toernooi | Uitslag, continue, kwalificatie, finale, eindfilms en aftiteling | Top tien met naaminvoer; instelbaar beginniveau |
| Geluid | Muziek, stemmen, effecten en tribunes | Zie afzonderlijke lijst van cues en verschillen in stemkeuze en mix |

## Verschillen bij de nulmeting (P1 verwerkt in 9f3a576ae)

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
| 🟢 | 9D9E → 9E9E / BC4A | Na duel of vrijgave kaart | Flank-shot World: speler 1 draait op 2783 naar 248 en op 2786 naar 224; speler 12 op 2998 naar 72 en op 3009 naar 144. Beide gelijk in de cart. | formation · hit_reactions · discipline |
| 🟢 | 1AF28 / 17EAA / 17EEA / 20948 / 20A3C | Kaart en vrije trap | Volg de overtreder met gewone pan. Eerst terug naar de speellens; pas na de aanloop vergrendelen op de nemer. Flank-shot 2624–3617: scroll X/Y, brandpuntsafstand, hoek, arbiter X/Y en richting en bal X/Y gelijk op 994/994 ticks. | restart_sequence · field_restart · free_kick |
| 🟢 | 23334 | Bank, flank-shot | Door de gewijzigde camera op 3059 weer gelijk aan World. De RNG komt overeen van tick 2624 t/m 3617, ook na hervatting. | touchline.lua |
| P2 | 86AA–86FA / 870E | Titel zonder munt | Alleen RNG-verbruik, andere selectie en geen demonstratiewedstrijd | cabinet.lua · cup.lua |
| P2 | 3077A / 309B2 / 309EA / 30A04 | Tweede AI, 1B11 ≠ 0 in attract | Omzeilt korte dribbel en selecteert AEA6 bij bepaalde schoten; niet als betaalde spelregel invoeren | cabinet.lua · attack_ai.lua |

## Spelregels en de zes effectingangen via tabel 077B4

| Controle | ROM | Cart |
|---|---|---|
| Buitenspel | Geen aangetoonde beslissing. Alle acht directe aanroepen van 2071A liggen in contactreacties C0EE, C198, C2F2, C376, C3FC, C450, C53E en C5BC. 207DA zet onderbreking 1. Ook bij de overige schrijvers van 1D5A geen toets van de ontvanger tegen bal én voorlaatste tegenstander op het passmoment gevonden. | Geen buitenspelregel in officiating, restarts of de passafhandeling. Geen bewezen portverschil. |
| 0778E → 077B4, 07776 | Elf gedeelde records van 32 bytes, zes startadressen. | components/field_effects verdeelt elf plaatsen over alle zes effecten, inclusief het net. |
| 0 → 08658 | Onder andere 80AC, 8382, CD7A: richtinggebonden effect. | Grondspoor bij versnelling en krachtige sliding, stuit en krachtig schot. Zie game/orders, challenges en ball. |
| 1 → 2C6F2 → 2C7A8 | 7E06 en 12D74: netreactie op positie, snelheid en balvlag. | goal_net en net_deformation. |
| 2,3,4 → 10D08,10D10,10DD8 | 10EFC: twee tuimelende reeksen en een stijgende, knipperende variant. | net_debris en content/field_effects. |
| 5 → 18248 | 17C2A na hoekschop óf via 18108 na vrije trap. Bewaarde onderbreking kleiner dan 7; klok & 31 moet nul zijn, bij spelerbyte +31 ≥ 5 mag ook 1. 17C6A vraagt onderbreking 7 aan, 17C72 reserveert effect 5. Bij succes pose 749 in plaats van 159. | Gedeelde beslissing in set_piece_actor.strike. Geen buitenspel: de beslissing volgt uit de hervatting, klok en spelerbyte. |
| 18248 → 18358 → 18376 → 183A0 | Vliegend object op 410D68, cameralock en contacttest 18460 tegen tien veldspelers. Bij treffer wordt de speler onderbroken en de camera kan overnemen. 59 bij start, 5B bij contact, 45 bij de eerste treffer of afloop. | field_effects, flying_boot, hit_reactions en restart_sequence. 59, 5B en 45 via AEM. |
| 19628 → 19606 | Afzonderlijke Amerikaanse waarschuwing met PIC 19856 en drie tekstregels. Voorwaarde bit 5 van 40E7BC. Geen inkomende World-route aangetoond. | Geen scherm. De interne registratie op 19642 valt buiten de 38 statisch gevolgde aanmeldingen. |

## Attractdetails en ranglijst

| ROM | World 2.2O | Cart |
|---|---|---|
| 86AA–86FA | Eenmalig voorblad afhankelijk van instellingen, 1A3A6, eerste demo met 1B11=1, titel, tweede demo met 1B11=0, regionale controle, tijdcontrole, ranglijst, herhalen. | cabinet.title start attract_draw en wacht op krediet. Geen van beide demo’s. |
| 8730–877C | Twee toevalswoorden. 8744 overschrijft de eerste loting met regio 3; 8758 kiest in demo 1 in plaats daarvan 0x25. Eerste ploeg dus 37 respectievelijk 3, decimaal. Tegenstander uit tweede woord ×40, hoge helft; herhaal bij gelijke of uitgesloten ploeg. Volgend paar levert ronde 3–6. | cup.attract_draw test twee gelote ploegen, verbruikt nog een paar en bewaart geen opstelling. Ook het aantal herlotingen kan verschillen. |
| 87A4–88F2 | GAME OVER alleen bij de tweede demo. Na de aanloop: geheime invoer en optionele actie. Eerste demo tot bit 7 van 0B69; tweede 840 beurten, wachten tot 1D5A nul is, dan nog 26. | Geen attractbesturing. Zie ook 7622, 81EA, 9F10, ACCE en 3077A. Niet toepassen in een betaalde wedstrijd. |
| 3A0E → 2A04E | Tien records van acht bytes op 410F58 met elk 64 paletbytes vanaf 410FA8. World-tabel 2A0F8 begint met 10 t/m 1 doelpunten. | Geen top tien. |
| 3E66 → 281C8 → 29F9C | Na betaald spel vier deelnemers vanaf 410E78, stap 0x38. Land (+14 & 7F) ≤ 39. Hoogste gesigneerde totaal +16, bij gelijkstand laagste byte +0D. Nul valt af; alleen boven plaats tien en achter gelijke scores. | score, penalties en result_card kennen persoonlijke totalen maar selecteren geen recordhouder. |
| 2827E → 283EC–28CFE | Invoerscherm met tijdslimiet, richting, bal en geluid. 283FE/2840A kiezen 64/69; 29316/29322 gebruiken 99/9C. | Geen interactieve naaminvoer of bijbehorende muziek. |
| 28D0E–28DBA | Records en paletten opschuiven, vier naambytes omzetten via 29A56/29A82. Vervangparen vanaf 28DBC, onder meer blanco → NOP en GEM ↔ KSG. | Geen opslag of naamomzetting. |
| 28FB8 en 86FA → 29040 | TOP OF PLAYERS na invoer en in attract. | Niet het uitslagpaneel of de aftiteling. |

## Bereikbaarheid van actiekeuzes

| ROM | Selectie | Cart | Bewijsgrens |
|---|---|---|---|
| 2F8C0 / 306A6 | Spelersbyte +1A = 0 of 3 | Drukberekening blijft actief bij betaald spel | 8924 schrijft de demoactie naar alle veldslots. D336 en D46E wijzigen alleen de duur en respectievelijk snelheid of bewakingsrichting, niet +1A. |
| 30000 / 30E0C | +1A = 1 | Rechtstreeks BE58 → B352 ontbreekt; sliding zelf bestaat | Automatische variant uit demo 08924; betaald via C en game/orders, niet via +1A |
| 2F312–2F324 | +1A = 2, open spel | game/formation selecteert tweede X-tabel 2F35A; 11/12 waarden verschillen | D48A → D4AC schrijft 2 na selectie; orders.overrun controleert de gewijzigde veldpositie |
| A8D6–A900 | +1A = 5 | Afzonderlijke passvariant ontbreekt | Automatische variant uit demo 08924; betaald via C en game/orders, niet via +1A |
| 18032–18084, 2D93A–2D968 | Vrije trap, 2914 ≠ 0 | Na de aankondiging kan C het bord openen. Richttijd loopt door tot nul, schieten kan pas na sluiten. | MAME World flank-shot met actiemenu ingeschakeld op 3300: openen 3322; sluiten 3352 → trap 3484, sluiten 3502 → trap 3502. Cart: discipline early_choice en late_choice. |
| 178EE, 17BB0, 1310E, 12648 | Inworp, hoekschop, doeltrap en keeper in balbezit | Het bord houdt het kiezen van de trap tegen, niet het veld. Tijdens de aankondiging opent C het bord niet. | MAME World met vijf punten, sluiting → bal weg: Frankrijk 2940 → 2949, VS 3890 → 3899, hoekschop 3540 → 3540, doeltrap 3830 → 3854. Keeper vroeg 3670 → 3807, laat 3840 → loslaten 3844 → stuit 3861 → trap 3868. Cart: restart_orders. |
| 2D92E–2D990, 2DA36–2DAB2 | C na de richtkeuze | De ingezette trap gaat door. De eerste beurt na spelhervatting annuleert een open keuze zonder kosten. | MAME World en restart_orders (openen → trap → annuleren): vrije trap 3319 → 3321 → 3322, doeltrap 3804 → 3820 → 3821, keeper 3793 → 3807 → 3826. |
| 2DB70–2DBC4, 2DCA0 | Uitnodiging om C te gebruiken | Alleen voor een deelnemer met punten zonder gekozen actie. De knipperperiode loopt per beschikbare deelnemer, niet op de wedstrijdklok. | MAME touch-us: aankondiging weg op 3610, uitnodiging zichtbaar 3611–3650, weg op 3651. Geen beeldvergelijking. |

## Veldtaken | 24016

| Slot (decimaal) | ROM | Cart | Status |
|---|---|---|---|
| 0 | 9D9E | footballer.lua | Deels · terugkeer na contact |
| 1–2 | 24448 | discipline.lua · card_reactions.lua | Aanwezig · kaartreactie |
| 3–5 | 24542 | discipline.lua · card_reactions.lua | Aanwezig · richting en individuele terugloop na protest |
| 6 | 245F4 | card_exit.lua | Aanwezig · vertrek |
| 7 | 247A0 | discipline.lua · release | Aanwezig · na geel vanaf beurt 2998 naar de bal |
| 8 | 1780A | formation.lua · restart_sequence.lua | Aanwezig · tweede oproep bij rood |
| 9 | 17840 | field_restart.lua | Aanwezig · ingooi |
| 10 | 17AE8 | field_restart.lua | Aanwezig · inclusief effect 5 |
| 11 | 17E9E | footballer/free_kick.lua | Aanwezig · 18108 en effect 5 |
| 12 | 1810C | footballer/free_kick.lua | Aanwezig · muur |
| 13 | 173D4 | celebration/defeated.lua | Aanwezig · verliezende partij |
| 14 | 24AC6 | rules/celebration.lua · celebration/lead.lua | Aanwezig · vieringskeuze |
| 15 | 25426 | celebration/support.lua | Aanwezig · groepsloop |
| 16 | 251C6 | celebration/ | Aanwezig · 170CA → 17554; 251EE kiest op 27D1, zie goal_routines en support |
| 17 | 174DC | Wachten op 27D1 | 16F5E → 17554: ploeggenoten eigen doelpuntenmaker via defeated.watch. 1772A roept 1777C voor het inworpbord en is geen veldopdracht. |
| 18 | D174 | footballer/assistance.lua | Aanwezig · ploeggenoot helpt |
| 19 | 19444 | game/discipline.lua | Aanwezig · hervatting na strafschop |
| 20 | 25044 | celebration_motion.lua | 24D76 geeft de partner slot 20; Y-grens 1980 en cameraterugloop in goal_camera |
| 21 | 2548A | celebration/duet.lua | Aanwezig · 24B66 geeft partner voorsprong, doel 1100,1500 met snelheid 32 |

## Rendering | World 2.2O

| Onderdeel | ROM | Status | Verschil of controle |
|---|---|---|---|
| Herhaling · spritehistorie | 30F0–3124 / 3184–31C2 | 🟢 | Eén compositie voor livebeeld en ring, 8192 posities. ROM schrijft records van 8 bytes op 418000 met een 16-bits ringpositie. |
| Herhaling · camera | 31C2–31FA | 🟢 | Per beeld scroll, lens, raster, tribune, licht en actiemarkering. |
| Herhaling · opname stoppen | 17062–1706C / 30F6 / 317C | 🟢 | Na de goal nog tien ticks opnemen. MAME World 2.2O, flank-shot: goal op tick 3704, opname uit op 3714; ringpositie blijft 0x7448 tot tick 4414. |
| Herhaling · actiemarkering | 7D8E / A91E / A606–B2A6 / C6C6 / 209F2 → 31DE–31E6 | 🟢 | Eén woord per beeld: 0xFF, 0x20, 0x40 of 0x80. De laatste schrijfopdracht bepaalt de waarde; na overname wordt 1B2C gewist. |
| Herhaling · toelating | 17148–17156 / 10204–10208 | 🟢 | Eigen doelpunten slaan de selectie over. Ploegbyte +3 van de doelpuntenmaker moet ongelijk nul zijn en 40F557 negatief. MAME flank-shot, frame 3955: ploegbyte 410E73 = 0. De ring bevat 207 beelden met samen 0x40 + 0x40 + 0x20 = 0xA0, maar geen replaystart waargenomen. |
| Herhaling · selectie | 17156 → 10204–10274 | 🟢 | Som over maximaal 210 beeldgrenzen, niet over 210 sprites. Stop bij de nulmarkering. Vereist som ≥ 0xA0 en 1B38 = 0; afwijzing op deze controle wist 1B38. |
| Herhaling · start en einde | 10242–10268 / 3C52–3C58 / 10508 | 🟢 | Na selectie wachten tot 27C8 nul is. Daarna vraagt 1B37 de herhaling aan en wacht de doelpuntroutine tot de afspeeltaak die vlag wist. |
| Herhaling · afspeelrichting | FFB0 / 1036A–1039E | 🟢 | Exact 0x40 zet 1B33 en 1B34; exact 0x80 activeert de terugspoelroute na de eindpauze. Geen bitmaskers: 0xFF doet geen van beide. |
| Herhaling · afspelen | 3C58 → 10276 / FED0–FF48 | 🟢 | Eigen camerabeeld, stilstand, normale en halve snelheid. Geen handmatige FF. |
| Herhaling · bediening | 1033C → 10512–10550 | 🟢 | Alleen de speler die de bal losliet (1AB8) kan met A afbreken. Na nieuw balbezit is die invoer niet beschikbaar. |
| Attract · invoer | 87F0 → 895E–89B4 | 🟢 | 8A9E en 8AAE op het onbetaalde titelscherm in plaats van tijdens de uitgestelde demo’s. Begin boven, draai twee keer via links of rechts, laat na de laatste diagonaal los. |
| Attract · verborgen beelden | 89B6 / 89DE | 🟢 | game/title, video/title: sprite 1639 en PIC 8CDA met opbouw, 300 ticks volledig beeld en uitloop; title_codes controleert beide richtingen en muntinworp. |
| Titel · stroken, speler en jaartal | 39F46 / 3A078 / 3A51A / 3A572 | 🟢 | video/title.lua · MAME 1811, 1931, 1986 en 2070: per beeld 71680/71680 actieve pixels gelijk in RGB555. |
| Titel · bal en logo | 3A23A / 3A288 | 🟢 | MAME 1871 en 1884 met dezelfde RNG-invoer: beide 71680/71680 gelijk, inclusief sterren. |
| Titel · sterren | 3A214 → taak 3E → 3A8A4–3A9CE | 🟢 | video/title_stars: 64 slots, vier strips, 16 sprites op één pagina. Vier paletten tegen MAME gecontroleerd. De RNG-fase verschilt zonder demo. |

## Actiekeuze | rules/cabinet.lua

| ROM | Betaalde wedstrijd | Controle |
|---|---|---|
| 2D97C–2D990 | 4114A1 = 8D: standaard versnelling met C (Z/R of gamepad X). Met special_menu=true opent C bij een hervatting het bord. | Kiezer per station, gedeelde 20 seconden, omhoog/omlaag en C. |
| 1E794–1E79C, 2D4C4, D4BA | 2 startpunten. Credit + Start: eerst +3, dan +4. Kosten 1, 1, 2, 2, 3, 4, 6. | MAME: 2 → 5 → 1 bij Super Shoot. Geen afschrijving bij mislukte pass. |
| D336, D3A2, D48A, D46E → 30280 | Versnelling, sliding, aanvallende formatie en twee begeleiders | 1800 speelticks, tweede kolommentabel op 2F35A. |
| D43E, D3D4 → A900 → D262 | Bestuurbaar schot, Super en Hyper via pass | Ontvanger via bit 0; reguliere aanvoerdersroute via bit 9. |
| 2E0D6–2E11A, 088F2–08932, A8D6 | Uitgestelde demo: zes punten en automatische verdeling via +1A | Niet als betaald starttegoed gebruiken. |

## Rendering | aanvullende controle taak 7 en herhaling

| Onderdeel | ROM | Status | Verschil of controle |
|---|---|---|---|
| Startscherm · regelkleuren | 1B56E → 1CF6C / 1CFDA | 🟢 | title_art.py leest nu vanaf 1CF04; GPU groepeert rijen. |
| Landenkeuze · uitzoom | 1B8D4 → 1BBE8–1BC32 | 🟢 | Zes profielen vanaf 1B978: begrenzing per tien ticks in selection en illustrations. Alle 6 × 49 gebruikte waarden gecontroleerd. |
| Herhaling · achteruit | FFB6–FFFA / 1039A–10410 | 🟢 | Terug naar laatste contact, 35 extra terug, 95 vooruit, 95 terug en vertraagd vooruit. |
| Herhaling · terugkeer | 1043A–1050E | 🟢 | Einde en afbreken komen samen op 1043A. Het veld beweegt tijdens de zichtbare delen van beide overgangen. Onder volledige afdekking hervat opdracht 20 de terugloop en de camera. |
| Herhaling · handmenu | 10010–10202 | Uitgesteld | STOP, RECORD, PLAY, PAUSE, FF, REW bedienen 1B30–1B35 en taak 48. 101FC roept dezelfde selectie 10204 aan als 17156 na een doelpunt. Geen externe sprong naar 10010 in main.edges.csv. Het getal 00010010 op 28A2E overlapt twee elementen van de tabel op 28A28. Debugdoel niet bewezen. |

## Geluid | nulmeting vóór de uitbreiding van de cartbank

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
| 24A4E / 24A64 / 24A82 | Taak via 0D8C | Leest cue, herhaalt na wachttijden, optioneel slotgeluid | Nulmeting: 37 en 77 ontbraken; 6C was verpakt. Huidige koppeling: zie taak 47. |

| Prio | Niet gemapt nummer → oproeplocaties (hex) | Betekenis voor de vergelijking |
|---|---|---|
| P1 | 21 → 7D88; 29 → 1292A, 179E8, 28852; 2C → 121BC; 2D → 1291A; 2F → 125D6 | Effecten, geen overeenkomstige bankingang |
| P1 | 31 → 212D4, 21414; 37 → 28788; 45 → 1AD18; 58 → BFA0; 5A → BFC2 | Effecten, geen overeenkomstige bankingang |
| P2 | 01 → 39EEC; 64 → 283FE; 68 → E5EC; 69 → 2840A | Starts van sequences 11, 08, 0C, 0D |
| P2 | 99 → 29316; 9A → 1AD78; 9B → E73A, E79C; 9C → 29322 | Fades voor 08, **0B**, 0C, 0D. 0B is verpakt als treatment. 9A volgt op de stop van 0B door taak 32 (25668); de brancard stopt rechtstreeks. |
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
| 05 | 03132 | Wedstrijdopname via video/replay_buffer; geen handmatige opname buiten de wedstrijd. |
| 07,08,2D,37,49,4B,4C,4E,4F | 00DB4 | RTS. Geen negen zelfstandige spelfuncties. Voor 07 zie taak-7-matrix; 08 ontvangt ook stackdoelen bij 260BE–260F4. |
| 09–12,14–1D | 09D00 | Twintig veldspelers → actors/footballer, controls en possession; zie veldtaken en P1-afwijkingen. |
| 13,1E | 110D8 | Twee keepers → actors/goalkeeper; zie onder meer uitworp.md en superschot.md. |
| 1F | 16B78 | Wedstrijdcamera → video/camera en goal_camera; replay via video/replay_buffer. |
| 20 / 26 | 1FDBA / 1FF9E | Uitslag per deelnemer → result_card, zie winstkaart.md. |
| 21 | 0D680 | Spelerbesturing → controls, zie twee-spelers.md. |
| 22 | 07A08 | Bal op 410B68 → actors/ball, kick, goal_net en stands. Inclusief doelkadergeluid 21. |
| 23 / 24 | 1DC46 / 1F57E | Wedstrijd-HUD en klok → scoreboard en score. Attract is niet afgedekt door de betaalde wedstrijd. |
| 25 / 36 / 39 | 00DB6 / 0E9CE / 1B49C | Beginnen met 00A82: taak wordt direct vrijgegeven via 008F4. Niet doorlezen als checksum, scherm of selectiemuziek. 1B4A2 is een aparte ingang. |
| 27 | 1CA42 | 39 iteraties met 1CA1B/1C9F4 → selectiebeelden; bewegingspariteit niet aangetoond. |
| 28 | 20874 | Arbiter op 410C68 volgt bal → referee; afwijkende positie bij kaart, zie P2. |
| 29 / 44 | 21BAC / 21BA4 | Verschillende instap in 21BB2 → touchline en goal_line; zie hervatting.md. |
| 2A / 2B / 2C | 22DB2 / 22DA8 / 22F24 | Twee begeleiders en gedragen speler → treatment en attendant. |
| 2E / 2F | 2320E / 2322E | 32 beurten met +6/+2 of −6/−2 op 191A/1916. Geen directe start met 2E/2F gevonden. Niet gelijkstellen aan de doelpuntzoom (+8/+2). |
| 30 | 1AC88 | Kaartprocedure → discipline, restart_sequence; inclusief tweede hergroepering bij rood. |
| 31 | 23864 | Meldingen → announcements, restart_presentation en AEM. Zie geluidsmatrix. |
| 32 | 256F0 | Optionele onderbreking 1ACD0, niet de brancard van 1AD98. Zie hieronder. |
| 33 | 2263C | Reacties uit 273C/273D, kleuren 22436 → coach_panels, coach_reactions en team_colors.py. |
| 34 | 07022 | Laagovergang via 62A000/62B000, o.a. bij veld en strafschop. Lijnverloop niet bevestigd. |
| 35 | 2C5CE | Tribunes → components/crowd en terrace, zie stadion.md. |
| 38 | 0EA62 | Einde wedstrijd → full_time, zie eindsignaal.md. |
| 3A / 3F | 2C938 / 2CA6E | Strafschop tijdens wedstrijd / serie → penalties en shootout. |
| 3B / 3C / 3D | 18612 / 18824 / 18E4C | Nemer, keeper en bal → penalty_kick, goalkeeper/penalties en video/penalties; hervatting 1914A via discipline en field_restart. |
| 3E | 3A8A4 | Titelsterren via video/title_stars. |
| 40 | 0775A | Effectrecords vanaf 1954 → field_effects. |
| 41 | 2CCDE | Tien strafschopindicatoren vanaf 15E9 → score_art.py en video/penalties. |
| 42 / 43 | 02C7E / 05CDE | Uitgestelde 2C62 en cyclische kleurverwerking 440104. Zie de menukleuren bij 05CDE. |
| 45 / 46 | 2671A / 26C60 | Drie eindfilms via 2864 → finale, ending_camera en medal_presenter; zie eindfilms.md. |
| 47 | 24A2C | content/celebrations.rhythm → events.aem.yaml: 6C op de eerste tel, 37 en 77 via beat en accent. 24C52 → 24984: 77 na 65, 80, 80 ticks. 24E8C → 24946: 37 na 25, viermaal 24, viermaal 12, 24 en dan 77 na 24. 24FC4 → 249CC: 37 na 10 en 30, dan 77 na 30. Intervallen, geen absolute tijden. |
| 48 | 0FEC8 | Automatische herhaling via game/replay; handmenu uitgesteld. |
| 4A / 4D | 10C2C / 10E7C | Speciale schoten → special_shot en goal_restart. 4D onderbreekt 1F voor twee reeksen van 48 beurten; 1F hervat de beurt na vrijgave. Zie hyper_offscreen. |

## Indirecte routes

| Prio | ROM | Cart | Vastgesteld |
|---|---|---|---|
| Hersteld | 24542–24582 | actors/footballer/discipline.lua · approach | Nulmeting: X en Y worden onafhankelijk gespiegeld. 24568 springt **naar** de vergelijking op 2456C, niet eroverheen. Staat de speler rechts van de arbiter en kijkt die in richting 80–FF, dan loopt de cart naar +Y in plaats van −Y. Voor protestposities 0/1/2 scheelt dit 224/448/544 veldeenheden. |
| P2 | 21C10 → 25A3C–25AB6 | prepare_cart.py, video/stadium.lua | Zes veldvlaggen geïmplementeerd: X = −1A80, 0, +1A80; Y = 0080 of 1980. Zichtbare vlaggen doorlopen 12 poses, 4 beurten per pose. Twee beeldgroottes vanaf 14D6 en 14FF. |
| P2 | 25A50–25B60 | Botsing en cue 27 via flag_struck | Vrije bal, X/Y elk in [−96,96), hoogte onder 144 en snelheid niet nul. Gewone treffer: animatie via 25AC6. Vanaf snelheid 42 of bij de vijfde geldige treffer: voet blijft staan op pose 40, los deel vliegt weg. |
| P2 | 25B6E–25C2C | game/field_flags | Eén plaats voor alle zes vlaggen. Horizontale stap +2/0/−2 volgens kolom, Y +4, verticale teller start op 64. Vijf vliegende poses vanaf 14F7 of 1520. |
| Optie | 1759E / 1B194 → 1ACD0 | game/pitch_invader.due | Betaald spel: bits 6–5 van 4114A1 kiezen een woord op 1ACCA. Bij spelerbyte +31 ≥ 5 telt dit viervoudig. Drempel 120 op 40F560. In de gemeten World-instelling 8D is de bijdrage **nul**. Niet als standaard ontbrekende blessure tellen. |
| Optie | 1AD04–1AD96 → taak 32 | game/pitch_invader.sequence | Na drempel: 60 ticks, 45/67/3C/6B, melding 15, nog 40 ticks, apart cameradoel en acteur. 20FCE wist bit 0 van 27E8, 25660 de hele byte. Daarna 9A en 130 ticks. De brancard loopt via 1AD98 en taken 2A–2C. |
| Optie | 256F0–259D0 | cartridge_art.py en pitch_sprites | Basis 1474, voor World +28 hex = 149C; 25948 vraagt ook effect 62 aan. Uitgeschakeld in de fabrieksinstelling. |
| Attract | ACCE–ACFC | Geen demonstratieroute | Bij 1B11 ≠ 0 en spelerwoord +62 ≠ 0: teller 1B16 loopt vanaf nul modulo vier en kiest AB9A, AAEE, AB9A, AAEE. Niet toevoegen aan de betaalde invoer. |
| Attract | 1AB42 → 1AC1A | cabinet.lua / title.lua | Afzonderlijk voorblad vóór attract: afhankelijk van configuratie en eenmalige 1D58-vlag. 584 ticks, afwisselende paletbewerking om de 40 ticks. Niet de 64 titelsterren. |

## Scèneobjecten | 21CA4 → 21C10

| Slot (decimaal) | Ingang | Dekking |
|---|---|---|
| 0–17 | 21B30 | Reclameborden in stadium.lua, twee formaten. |
| 18–19 | E2C8 | Palen in stadium.lua, PF3-net in stadium_planes.goal_mesh. Bij een nieuwe variant vult E39E–E3EA eerst de tegels en rijscroll en keert terug zonder lijnberekening. De cart berekent meteen alle zichtbare lijnen. Zichtbaar verschil bij eerste toelating nog niet gemeten. |
| 20 | 72BE | Zichtbaarheidsafhankelijke publieksteller in components/crowd.lua. |
| 21 | 10F2E | Vereist woord 1 op 7FFFE. World heeft 3, dus 10F58 deactiveert het object. Geen World-tekort. |
| 22 | 25B6E | Gedeelde vlucht via loose_flag op de wedstrijdtijdlijn. |
| 23–28 | 25A3C | Zes actieve veldvlaggen via actors/field_flag en game/field_flags. |
| 29–34 | 221E0 × 2, 2326E × 4 | Coaches en reserves in touchline.lua. |
| 35–50 | 22AEA | Zestien objecten achter de doellijn, goal_line.lua. |

Taak 29 leest alle 51 records. Taak 44 start met D7 = 15 hex en verwerkt alleen 0–21.
MAME World flank-shot, frames 3940, 3955 en 4000: in RAM vanaf 411FA0 alle zes vlaggen actief op 25A4C, slot 21 en 22 uitgeschakeld. Geen botsing gemeten.

## Stackdoelen buiten de oorspronkelijke taak-7-index

| Taak | Start | Doelen en vergelijking |
|---|---|---|
| 07 | 009F0 | 27 registraties, 25 verschillende doelen in main.entries.csv. |
| 07 | 009E6 | 08B66 → 1CF6C (ook via 009F0); 1ABD2 → 1AC1A, voorblad. |
| 07 | 00A60 | 1BDA0 wisselt het selectiebord, 1D558 ruimt oude spriterecords op, 1D450/1D46E zijn selectiesterren, 20536 is de loting, 254F6 en tweemaal 25554 de doelpuntcamera, 273A6 confetti. Zie selection, cup, goal_camera en ending_film. |
| 08 | 00A60 | 1D832/1D8B2 betaalstatus en prompts; 1D558 ook op het uitslagscherm. Geen F3-spriteopschoning nodig bij opnieuw tekenen. |
| 08 | 009E6 / 009F0 | Driemaal 27220 voor de aftiteling. Viermaal 2617A (RTS) vóór het maken van de twee elftallen; 26128 verwijdert deze reserveringen. | Ook 274C4 → 272F8 via 009E6 voor de overgang bij de aftiteling.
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
| 05D84,05E24 | Dienstmenu: 26 tekenverwijzingen met hoog byte 01 en tien actieadressen zonder markering uit zes tabellen | Geen service-interface in de cart. |
| 0738A | 73B4: acht takken op 1952 | Richtingsberekening 733C, vergelijk game/geometry. |
| 07776 | Functieadres in effectrecord vanaf 1954 | components/field_effects: grondspoor, net, drie uitrustingseffecten en schoen. |
| 089B4 | 8988/8994 → 89DE/89B6 | game/title → video/title. |
| 09A58,09A66,09A70,09A78,09A7C,09A98,09AA0,09B8C,09B9A,09BA2,09BAA,09C04,09C0C,09C3E,09C4A,09C52 | A5 = 9C60, 16 aanroepen naar dezelfde bitlezer | PIC-decodering bij extractie in finish_art.py, geen 16 ontbrekende beeldroutines. |
| 09E2E | D31A, zeven acties waarvan laatste twee naar D3D4 | Zie actiekeuze. |
| 0ACF4 | ACF8, vier getekende verplaatsingen t.o.v. dezelfde basis | Zie attract hierboven. |
| 0BD04,0BD12,0BED8 | BD18, zestien richtingsposities; BED0 zet A3 op BE58 | Beweging met en zonder bal, bijwerken van looprichting. |
| 0BF50 | BF0C, zestien reacties van 2400C t/m slot 15 → 106D2 | hit_reactions en special_shot. 1BF0C in de tekstlisting is geen tweede tabel. |
| 0CA64,0CAB6,0CB3E,0CBCC | A4 van de actie; o.a. A884, AD64, AE34, B0B6 en B18C | Speler en bal tijdens de sprong, niet alleen spriteweergave. Zie aerial en attack. |
| 10F4E | 10F12: zeven langwoorden vanaf ronde twee | Slot 21 vereist regio één; World keert via 10F58 terug. |
| 110C0 | 110D2 + 2 × opdracht, getekende offset t.o.v. gekozen woord: 11110/1303C/1324C | Gewone keeper, doeltrap, reactie op tegendoelpunt. |
| 1217C | 12172–1217C haalt terugkeeradres van stack | Uitgang, geen zevende reddingsstijl. |
| 16B6E,16BAE | 169F2: 16A12/16A22/0/0/0/16B66/16A6C/16AB4 | Vijf niet-nulle cameradoelen, geen acht aparte camera's. |
| 1AC92 | 1AC70: 1AC94/1AEC0/17578/16E28/173AC/193AA/1AC94/17C9A en viermaal 1AC94 | Zes posities stoppen direct. De andere zes leiden naar wedstrijdonderbrekingen, niet alleen kaarten. |
| 1BE22,1BE3E | 1B234 + toestand uit de selectierecords op 1D84 en gedeeld bord op 1DC4 | game/selection, zie landkeuze.md. |
| 1FDFE | 1FD98 levert 146 en 192 t.o.v. 1FDBA → 1FF00/1FF4C | Uitslagkaart, zie winstkaart.md. |
| 208CE | 206FA + D7, 33 faseopdrachten, start 4B2 → 20BAC | Arbiterbeweging en beslissingen; aparte interactie met taak 32. |
| 21C10 | Scènerecord +4, aanvankelijk 21CA6 + 16 × slot + 12 | Zie alle 51 objecten hierboven. |
| 2226E,222BC | 21FD6 + fase op 8(A6), inclusief 221D6–221DE | Coach aan de zijlijn in twee groottes. |
| 22B68,22B92 | 22AEA + fase op 8(A6) | Personeel achter de doellijn, inclusief botsingen. |
| 22E42,22FBE | Beide 22D88 + D7; fasen F8, 170, 186 en 3A4, 400, 426, 446, 47C | Verzorgers en brancard, game/treatment.lua. |
| 232CA,232EE | 2324E + fase op 8(A6) | Reserves vanaf 23282 met fase DA. |
| 23CA8,23CAE,23CCC,23D12,23D20,23D26,23D40,23DA6,23DAC,23DCC,23E12,23E20,23E26,23E42 | 23C48–23C7A kiezen 23B22/23AD2/23B00/23AB0 | 14 aanroepen bij bewegende meldingen. announcements.slide beschrijft één traject; vier tekenroutes zijn niet vier meldingen. |
| 2401A | 23FB4 + taakoffset | Zie 22 veldtaken. |
| 2422E,24344 | +78 van de speler: 2417E/24168/2512A | Drie bewegingsvarianten in celebration_motion.lua. Keeperloop 241D0 sluit Y −88..−81 uit, ending_film.draw niet. Zichtbaar effect niet gemeten. |
| 257CA | 2560A + D7, start 25E → 25868 | Apart optioneel programma, zie taak 32. |
| 2E28A | 2E292 | Twee groepen, 40 landenposities. |
| 2F0F2,2F12A | 2F0FA (9) en 2F132 (4) | Hergroepering, zie assembly.md en verschil na rood. |
| 2F842,30628 | 2F84A/30630, elk acht posities | Eerste balcontact per ronde. Zie P1. |
| 2FA6A,30856 | 2FA72/3085E, elk vier posities, tweede en vierde gedeeld | Keuze met bal per landengroep. |
| 30418 | 30420 → 30428/304CE | Twee takken zonder bal; vergelijking met off_ball_ai apart van gelijkheid tussen ROM-groepen. |
| 3A244,3A292,3A2C4,3A2DA | 3A1F2 zet A3 op 3A2E6 | Titelbal en logo, zie titelvergelijking hierboven. |

| Sound PC | Bron van sprong of decoderstop | Vergelijking |
|---|---|---|
| C1045A | D518, geïnitialiseerd met C105B8; C105D8 schrijft A0 | DUART-vervolg, geen aparte muziektrack. |
| C10DF6 | Timerrecord FB96 +16, initialisatie uit C06FCE via C10938 | Aanroep bij aftellen naar nul, initieel is de callback nul. Geen bewijs dat die wordt aangeroepen. |
| C10F66,C19D56,C19D5E | A000 | Zie SR en RTE hierboven. |
| C1135E | D900, vervolgstap per byte, o.a. acht adressen vanaf C11820 | Seriële parser op het bord; niet de ROM-scoredecoder. |
| C11410 | C11840 + 4 × laag nibble, zestien posities waarvan zeven C112FE | Bordprotocol, geen zestien ontbrekende nummers. |

## Leeswijzer ingangen

| Afbakening | Betekenis |
|---|---|
| Basis | World 2.2O, cartridgebron 92756bfea. Regeneratie van de lokale index: [assembly.md](assembly.md). |
| Eerste–laatste | Inclusieve hexgrenzen in de gesorteerde **unieke** kolom entry van main.entries.csv of sound.entries.csv. Aantal telt die adressen, niet alle bytes ertussen. Eén functie kan meer ingangen hebben en één ingang kan meerdere functies bereiken. |
| Spel | Zoekindex voor de vergelijking, geen dekkingsclaim. Alleen takken.csv registreert afzonderlijke uitkomsten. |
| Uitgesteld | Top tien met naaminvoer, beide demonstraties en het handmatige VTR-menu. |
| Bord | Platform-, service- of regiowerk buiten de vereiste World-spellogica. |
| Buiten de index | 354 main- en 38 sound-intervallen zonder statisch pad in de huidige listing. Die bevatten zowel tabellen en beelden als uitvoerbare code, bijvoorbeeld de EN-sequencer. De aparte tabellen hierboven behandelen ook zulke routes. Geen percentage van de totale spelcode afleiden uit deze aantallen. |

## Ingangen | main

Ingangen uit de uitgebreide index; geordend op adres. Uitgesteld = expliciet buiten deze ronde.

| Eerste–laatste | Aantal | Scope | ROM | Vergelijking |
|---|---:|---|---|---|
| 000C0–000EE | 3 | Bord | Interruptretour, foutmelding en statuswoord. | Geen F3-vectoren op BMSX. |
| 000F4–001DC | 2 | Bord | Opstart, geheugentest, gedeeld geluid en eerste taken. | cart.lua start via BIOS. Servicepad bij 00248 is geen wedstrijd. |
| 0035C–0037E | 2 | Spel | Wachten op beurt en kastkeuze via 1496. | cabinet, session; geen vier fysieke kastschema's. |
| 00398–00442 | 5 | Bord | Kleurgeheugen, vaste tekens en F3-lijnen initialiseren. | prepare_cart.py, indexed.lua en field.lua leveren de beeldmiddelen vooraf. |
| 00510–006EC | 6 | Bord | IRQ, beurtteller, beeldregisters en transfers. | session en video/pitch gebruiken de BMSX-presentatie; zie rendering. |
| 0074E–0081E | 2 | Spel | Invoerrecords per poort en servicetoets. | switches, controls, join_station; geen F3-servicebediening. |
| 0089A–00AF4 | 15 | Bord | Beurten, wachten, pauze, hervatten, verwijderen, plaatsen en vervangen. | FSM, Timeline en WorldObject; taakvolgorde is wel relevant, zie taakregister. |
| 00DB4–00DB6 | 2 | Bord | Stackdoel of direct beëindigen. | Zie stackdoelen, geen twee ontbrekende scènes. |
| 00DBC | 1 | Bord | Programmasom en RAM-patronen. | Geen opstartdiagnose van het arcadebord. |
| 00F2C–01784 | 34 | Spel | Invoerfilters, muntverwerking en lock-out. | game/switches telt flanken op beide muntbits tot negen; geen volledige prijs- of muntkastconfiguratie. |
| 017A6–01B00 | 13 | Spel | Geluidsdirectory, voorwaardelijk en direct starten, stoppen. | game/sound, stands, events.aem.yaml. Zie 162 descriptoren en de start- en stoptabellen 1878 en 1A4E. |
| 01F86–01F94 | 3 | Bord | Woordvulling, wissen van geheugen en tekstvlakken. | Geen zelfstandig spelgedrag. |
| 01FB6–01FBC | 2 | Spel | EOR 9630, SUB 6553, ROL 2 op woord; lang gebruikt twee stappen. | game/random.advance en longword. Aanroepvolgorde kan verschillen. |
| 02028–02038 | 3 | Spel | Kwartslagverschuiving, cosinus, vectorcomponenten. | game/geometry en ic_geometry.bin, geen afronding naar gehele coördinaten in vector. |
| 0226C–02400 | 12 | Bord | Taakfouten en CPU-excepties op tekstlaag. | Geen F3-foutscherm in de cart. |
| 024B8–02544 | 7 | Spel | Tekst, decimale en diagnostische cijferweergave. | Vooraf gepakte panelen en scorecijfers; geen algemene F3-tekstconsole. |
| 0265A | 1 | Bord | Volle en gedeeltelijke balktekens voor de geluidstest. | Geen service-interface. |
| 02678–028C6 | 11 | Bord | Seriële bituitvoer, buffering en berichtopbouw. | Geen randapparaat op 4A0013 in de cart. |
| 02A5A–02C7E | 16 | Bord | Veld-, tekst- en spritelagen wissen, ook uitgesteld via taak 42. | BMSX bouwt het te presenteren beeld opnieuw op. |
| 02D14–02F7A | 2 | Spel | Directe en geordende composieten. | video/pitch_sprites → video/replay_buffer en video/indexed. |
| 030F0–03132 | 2 | Spel | Ordening met opname, ring starten. | video/replay_buffer, inclusief 31C2–31FA. |
| 03240–034D2 | 15 | Bord | Overdrachtslijsten en conversies van pixels en kleuren. | GPU-opdrachten en atlasuploads, niet de F3-lijst nabouwen. |
| 038DC–038FA | 2 | Spel | Beeldblokken uit ROM naar lagen. | cartridge_art.py, illustrations en selectiebeelden; dekking per scène. |
| 0398C | 1 | Spel | Kastloop van attract via betaald spel tot uitslag. | cabinet, cup en replay; ranglijst en demonstraties uitgesteld. |
| 03EC0–03EDE | 2 | Spel | Melding starten en wachten op 27C8. | match_opening, restart_sequence, announcements; geen centrale F3-wachtlus. |
| 03EE6 | 1 | Spel | Start van de strafschoppenserie via 3F. | penalties en shootout, zie titel-strafschoppen-geluid.md. |
| 03F44–03F9E | 2 | Spel | Teamkleuren en wedstrijdtaken starten; lopend geluid opruimen. | match, formation en stands; in attract geen wedstrijd. |
| 04018–04058 | 2 | Spel | Kastadministratie rond wedstrijd en einde. | session, controls; 3E1A gaat in de ROM vooraf aan de ranglijst. |
| 04400–049D2 | 16 | Spel | Paletbanken, overgangen en lijnhelderheid. | team_colors.py, indexed en veldpresentatie. Geen algemene equivalentie van de fades. |
| 04D5E | 1 | Bord | Monitor-, schakelaar-, geluidstest en fabrieksinstellingen. | Geen servicemenu. |
| 04EE2–05CBC | 38 | Bord | Zes menutabellen: monitor, poorten, geluid, configuratie, schrijven en fabrieksinstellingen. | 54B4 → 55AE: SPECIAL MENU gebruikt bit 3 van 14A0 (woord), nul voor WITH. De cart heeft geen operatorvenster. |
| 05CDE | 1 | Spel | E896 → taak 43: linksrotatie van zeven kleuren tijdens de keuze na een gelijkspel. | continue_cluts, continue_referee, full_time. result_screen: bij PK en NORMAL GAME verschillende fasen, pen 8 blijft vast. |
| 05CFE–05ED4 | 5 | Bord | Vensters, invoer en tekst voor configuratiemenu. | Geen servicemenu. |
| 05F42–060B6 | 2 | Bord → spel | Servicereeks 60C8 of 60E0 binnen 181 ticks opent rondekeuze 1–7. | 3B1E→3B20 neemt -AA6 over in -AA4. game/cabinet opent de eerste wedstrijd altijd met ronde 1 en field_level(1,false). |
| 06118–06628 | 19 | Bord | Kastinstellingen, controlewoorden, lezen en schrijven van EEPROM, reset. | prepare_cart.py kiest o.a. CHEERS vooraf; geen EEPROM-editor. |
| 06644–06A26 | 8 | Spel | Projectie, hoogte, schaal en perspectief per lijn. | video/camera, stadium en field; bewust affine GPU-weergave. |
| 06C12–070E0 | 6 | Spel | Veldopbouw, lagen, startcamera en overgangen. | video/field, camera, match_opening. Geen overeenkomst voor alle lijntransities aangetoond. |
| 07120–0723A | 8 | Spel | Scroll bijwerken en beeldgrenzen. | camera.advance_scroll, follow, field_edge en video/replay_buffer. |
| 072BE | 1 | Spel | Gewone publieksteller en kolommen. | components/crowd en stadium_art.py. |
| 0733C–07416 | 10 | Spel | Octant, richting en afstand via acht spiegelingen. | game/geometry.polar en tabel uit prepare_cart.py. |
| 07460–075A6 | 8 | Spel | Snijpunt, deling, richting aanpassen en verplaatsen. | goalkeeper/saves, movement, geometry en celebration_motion. Afronding per aanroep vergelijken. |
| 075B8–075FA | 2 | Spel | Kandidaten op afstand rangschikken. | free_kick en assistance; onderscheid DBRA-limiet en hoge woord van het kwadraat. |
| 07622–0770E | 4 | Spel | Positief veldrecord in volgorde, gewoon vak ±192 en balbezittervak ±128, bovengrens exclusief. | 7622/76CA → duels.probe en relations.opponent_at; 7692/770E → challenges.tackle en relations.available. 1B11 uitgesteld met de demo. |
| 0775A–0778E | 2 | Spel | Effecten bijwerken en plaatsen. | components/field_effects en content/field_effects. Zie ook keeperimpact en net. |
| 079CC–079E4 | 3 | Spel | Goniometrie voor beeldprojectie. | video/camera en geometry. |
| 07A08–080F8 | 2 | Spel | Balbeurt, doelvlak, uitbal, aanraking, presentatielagen. | actors/ball, score, field_effects en stands; inclusief 21 en vlagreacties. |
| 081EA–083A6 | 5 | Spel | Contactvensters, vrije of bezette bal, snelheidsgrens 40, baan en snijpunten. | possession en ball; 81F0 slaat in de eerste demo de ploeg met bit 0 over. |
| 08460–08600 | 10 | Spel | Pass, trap, uitgifte, loslaten, weerkaatsing en vastzetten. | kick, possession, ball, goalkeeper/handling. Zie contact-en-pass.md en uitworp.md. |
| 08658–08680 | 2 | Spel | Richting en duur grondspoor. | field_effects.launch en advance. |
| 086AA–088F2 | 4 | Uitgesteld | Twee verschillende demonstratiewedstrijden met titel ertussen. | cup.attract_draw verbruikt toeval maar speelt geen van beide. Zie attractdetails. |
| 0895E–089DE | 3 | Spel | Twee geheime toetsenreeksen en bijbehorende beelden. | game/title, tijdens de titel. |
| 08ABE–08C48 | 2 | Bord | Regionale extra presentatie vereist 7FFFE = 1. World springt naar 8C1A. | De regionale inhoud is geen gemis voor World; de laagovergang hoort bij de ontbrekende cyclus. |
| 08CC0 | 1 | Bord | Tijdcontrole na attract, met World-index 2 is de grens 1.296.000 op 408104. | Bordonderhoud: vlag 408110 start op 00286 de reset van EN en dual-port RAM (0306–0358). Geen F3-geluidsprocessor in de cart. |
| 09A3A–09CD4 | 7 | Spel | PIC-bitlezer, kleuren en lijnvenster. | finish_art.py en title_art.py. Niet elk PIC-beeld wordt getoond. |
| 09D00–09ED6 | 3 | Spel | Veldtaak, herstel en directe actie-invoer. | footballer, movement en game/orders; versnelling via 46/47. |
| 09F10 | 1 | Spel | Balbezit en verdedigende invoer, afzonderlijke route bij 1B11. | footwork, juggling, duels en attack; geen 9F18–A1A0-demobesturing. |
| 0A606–0A7A0 | 3 | Spel | Schot, trapaanloop en contact. | kick, attack en challenges; markering 40. |
| 0A884–0AB70 | 7 | Spel | Pass, baldoel, voetwerk en getimede poses. | kick, footwork en movement; markering 20. A8D6 hoort bij demo-invoer. |
| 0AD64–0B2A6 | 8 | Spel | Korte en lange aanloop en kopduel zonder bezit. | AE4E/AEA6 → aerial, action_timing en kick_poses; B2A6 → duels, contact_poses en markering voor herhaling bij afzet. 1B11 uitgesteld met de demo. |
| 0B352–0BBFA | 6 | Spel | Sliding en vervolgaanvallen. | challenges, duels, grappling en keuze 1 via game/orders. Demo-invoer via +1A uitgesteld. |
| 0BC4A–0BECE | 19 | Spel | Stand, richtingsrooster, lopen en per beurt één tegenstander aftasten. | movement en relations. Herstel na duel en kaart gecontroleerd op flank-shot. |
| 0BEE4–0C646 | 19 | Spel | Slachtofferdispatcher en reacties. | rules/contact en hit_reactions dekken onder meer vegen, grijpen, werpen en vastpinnen. Niet alle zestien slots als zelfstandig effect, zie BF0C. |
| 0C69C–0C95C | 11 | Spel | Stand, loopsprites, samengestelde poses, nabij/veraf en staptiming. | pose, contact_pose, footballer_poses. Vergelijk zichtbare actie, niet F3-spriteaantal. |
| 0CA18–0CD46 | 9 | Spel | Sprongen met actiecallback, landing, terugval en sliding. | aerial, duels, challenges en hit_reactions. Zie onderschepping.md. |
| 0CDD8–0CEAE | 7 | Spel | Spelerweergave en beweging over de richtingstabel. | pose en movement, zie contact-en-pass.md. |
| 0CF10 | 1 | Spel | Schot bijsturen t.o.v. de twee doelranden, begrenzen en klokbit toepassen. | game/kick. |
| 0CFFC–0D0C6 | 4 | Spel | Elftallen initialiseren, rollen en verwijderde speler verwerken. | formation, footballer, services/roster. Spanje is een carteigen uitbreiding. |
| 0D130–0D174 | 2 | Spel | Ploeggenoot selecteren en overeind helpen. | footballer/assistance. |
| 0D262–0D266 | 2 | Spel | Ontvanger van speciale pass: bit 0 of bit 9. | special_shot.receive onderscheidt bestelde pass en automatische aanvoerdersroute. |
| 0D336–0D4BA | 7 | Spel | Zeven keuzes en puntenafschrijving. | game/orders, rules/special_menu en actors/join_station. |
| 0D4FE–0DA52 | 7 | Spel | Toewijzing besturing, aanwijzer, spelerwissel en aflopende keuze. | controls, player_marker, pitch, selection_station, field_input, game/orders (begeleiding). |
| 0DAAA–0DD00 | 11 | Spel | Ploeggegevens, startposities en formatie opvragen. | formation.home, roster. Controle per hervatting nodig. |
| 0E2C8–0E2F4 | 2 | Spel | Doelobject bij beide achterlijnen. | stadium en goal_net. |
| 0E5E2–0EA18 | 11 | Spel | Continue, keuze na gelijkspel, aftellen, cijfers en opruimen. | continue_offer, continue_referee; muziek 68 en fade 9B via AEM. |
| 0EA62 | 1 | Spel | Einde wedstrijd met tekenen van de reactie. | full_time en content/full_time, zie eindsignaal.md. |
| 0ED80 | 1 | Bord | Regionale PIC op EDE4, alleen 7FFFE = 2. | Niet voor deze World-ROM. |
| 0F6A4 | 1 | Spel | Presentatie tijdens continue. | continue_offer en field_hud.py; zie eindsignaal.md. |
| 0FEC8–10512 | 7 | Spel | Automatische replay, ringstappen, keuze, vertoning en input. | Automatische herhaling via game/replay. Handmenu uitgesteld. |
| 10554–1061E | 4 | Spel | PIC 10652 op 6310A0 met kleurindex 2 gewist en kader in beide richtingen. | replay.wipe en PIC 10652 via illustrations.py. |
| 106D2–10CE8 | 19 | Spel | Ontvanger, drie speciale acties, close-up, vlucht, camera en aankondiging. | special_shot, special_shots en video/special_shot. Zie superschot.md. De extra manieren om ze te activeren staan bij D262. |
| 10D08–10E3C | 6 | Spel | Drie soorten losse uitrusting en hun vervolgfasen. | field_effects.launch, tumble en rise. |
| 10E7C–10EE4 | 2 | Spel | Doelschok in twee reeksen met 24 tussenbeurten en losse delen. | field_effects en goal_restart. |
| 10F2E–10F80 | 5 | Bord | Regiogebonden object in slot 21. | World kiest uitschakelen. |
| 1101A–113AC | 5 | Spel | Keepertaak, positie en doeltrap. | goalkeeper, positioning, goal_kick. |
| 11422–116B4 | 9 | Spel | Loopactie en balbehandeling. | movement, handling en states. |
| 116D0 | 1 | Spel | Onderschepping op de lijn. | goalkeeper en positioning. |
| 1174A–117A6 | 2 | Spel | Reikwijdte en reactie met verschillende scorebreedtes. | goalkeeper onderscheidt hoge bytes en volledige woorden. |
| 11A46–12160 | 16 | Spel | Duiken, reddingen en afloop. | saves en goalkeeper_actions. |
| 12218–1237C | 5 | Spel | Vangpose en volgorde speler/bal. | distribution, ball_pose, goalkeeper_poses. |
| 1261E–128DC | 4 | Spel | Uitworp en uittrap. | distribution, zie uitworp.md. |
| 12AFC–12C54 | 4 | Spel | Duel en keeperanimatie. | challenge, animation en goalkeeper_poses. |
| 1300E–1324C | 4 | Spel | Reactie op krachtig schot, doeltrap en tegendoelpunt. | power_shots, goal_kick en conceding. |
| 1334E–135D8 | 18 | Spel | Keeperpositie, projectie en verplaatsing. | movement, animation, camera. |
| 135E4–13738 | 5 | Spel | Posities met fracties, ook bij hervatting. | movement, geometry en field_restart. |
| 13744–14190 | 5 | Spel | Kleurverwerking. | Cart gebruikt voorbereide paletten; niet iedere F3-kleurschakeling aangetoond. |
| 16A12–16B78 | 9 | Spel | Camera tijdens normaal spel. | video/camera; herhaling apart. |
| 16E28–17348 | 4 | Spel | Doelpunt, score en reacties. | score, goal_sequence, goal_actors en coach_panels. |
| 173AC–17562 | 6 | Spel | Spelers plaatsen, hergroeperen en wachten. | formation en restart_sequence, inclusief tweede 17554 bij rood. |
| 17578–1780A | 6 | Spel | Uitbal en opstelling. | set_piece, geometry, zie uitbal.md. |
| 17840–17AAA | 5 | Spel | Inworp en terugkeer naar vrij spel. | throw_in en set_piece_actor. |
| 17AE8 | 1 | Spel | Hoekschop. | set_piece_actor.strike en flying_boot. |
| 17C9A–1819A | 6 | Spel | Vrije trap, muur en hervatting. | free_kick, restart_sequence en set_piece; zie 18032 en 18108. |
| 181C6–181CC | 2 | Spel | Veldspel hervatten en bal stilleggen. | set_piece, match_flow en goal_kick.place. |
| 18248–18460 | 6 | Spel | Schoen richten, vliegen, botsen en knipperen. | game/flying_boot en pitch_sprites. |
| 18570–1880A | 3 | Spel | Strafschopnemer en aanloop. | penalty_kick en game/penalties. |
| 18824–18E34 | 12 | Spel | Keeper bij strafschop. | goalkeeper/penalties. |
| 18E4C–190FA | 6 | Spel | Bal, net, cameravlucht en terugloop. | penalty_presentation, video/penalties en actors/ball. |
| 1914A–19444 | 4 | Spel | Losse strafschop: uitslag, geluid, veldherstel en aftrap. | penalties → discipline.penalty: mis naar keeper, raak naar E80. 193AA: beide ploegen nemen hun aftrapposities in en draaien naar de stip. |
| 1945C–195EA | 5 | Spel | Beslissing en reacties strafschoppenserie. | shootout en penalties. |
| 1A3A6 | 1 | Spel | Elke vierde cyclus vanaf de eerste: beeld 1A46C, twee fades en 120 ticks. | game/title en video/title, zonder demo’s. |
| 1AB42 | 1 | Bord | Inleiding vóór de attractlus. | World slaat dit voorblad over via F6F[3] & 2 op 1AB46. |
| 1AC1A | 1 | Bord | Neventaak voorblad. | Taak 07 via 1ABD2. |
| 1AC50–1ACAA | 5 | Spel | Spelonderbreking en kaartprocedure. | discipline en restart_sequence. |
| 1ACD0 | 1 | Spel | Optionele onderbreking via taak 32. | game/pitch_invader; fabrieksinstelling uit. |
| 1AD98–1AEC0 | 4 | Spel | Brancard, kaarten en vertrek. | treatment, attendant en restart_sequence. Zie rood bij P1. |
| 1B49C | 1 | Bord | Taak direct vrijgeven. | Geen afzonderlijke spelactie. |
| 1B4A2–1BDE6 | 17 | Spel | Landenkeuze, schermopbouw en deelnemers. | selection, selection_station, selection_cursor en video/selection. |
| 1BE28–1BFDE | 11 | Spel | Selectieplaats, betaalstatus en uitnodigingen. | selection_station en selection. |
| 1C15C–1C570 | 16 | Spel | Aanvoerder, land en bevestiging per plaats. | selection_station en selection_cursor. |
| 1C842–1C9B8 | 7 | Spel | Selectiebeelden en kleuren. | video/selection en selection_art.py. |
| 1CA42–1D3BA | 26 | Spel | Selectiebeweging, schermlagen, portretten en sterren. | selection_motion, portraits en selection; niet alle bewegingen vergeleken. |
| 1D450–1D558 | 7 | Spel | Selectiesterren en opruimen van spriterecords. | video/selection en F3. |
| 1D798–1DC36 | 13 | Spel | Landen- en deelnemersbeelden op meerdere schermen. | selection, scoreboard, result_card; ranglijst ontbreekt. |
| 1DC46–1EEBE | 10 | Spel | HUD, spelersgegevens en aanwijzingen. | scoreboard en player_info. Zie de aparte actiekeuze. |
| 1F52C–1F67C | 6 | Spel | Klok, wedstrijdweergave en cijfers tot 99. | score en scoreboard. Geen demovertakking. |
| 1F732–1F788 | 2 | Bord | Directe RTS. | Geen afzonderlijke werking. |
| 1F868 | 1 | Spel | Landenkeuze na selectie. | cup; ook bij twee deelnemers. |
| 1F932–1FD30 | 4 | Spel | Uitslag en achtergrondkeuze bij kwalificatie. | result_card en cup_art.py; zie wereldbeker.md. |
| 1FDBA–206D6 | 14 | Spel | Uitslag per deelnemer en bijbehorende beelden. | result_card; zie winstkaart.md. |
| 2071A | 1 | Spel | Zicht van de scheidsrechter bij overtreding. | officiating. |
| 20874–217A4 | 53 | Spel | Scheidsrechter volgt actie, wijkt uit en geeft kaarten. | referee en referee_poses; positieverschillen bij kaart en uitwijken opgelost op flank-shot. |
| 21B30 | 1 | Spel | Reclame langs het veld. | stadium.boards. |
| 21BA4–21C26 | 3 | Spel | Stadionobjecten en contact aan veldrand. | touchline en goal_line; zie de 51 objecten. |
| 221E0–22422 | 13 | Spel | Coachbewegingen, fasen en gezamenlijke poselezer. | touchline en coach_reactions. |
| 225E0–229E6 | 10 | Spel | Coachbeelden, kanten en kleuren. | coach_panels en coach_reactions. De twee FIX-kaders die vóór de portretten openen (22658 → 228C2) en erna sluiten (22792 → 22906) ontbreken in scoreboard. Alleen full_time.approach tekent een enkel kader voor continue. |
| 22A42–22AA8 | 3 | Spel | Continue-kader. | video/full_time.approach. |
| 22AEA–22D5A | 15 | Spel | Doellijnpersoneel, balcontact en animatie. | goal_line en pitch_sprites. |
| 22DA8–23204 | 11 | Spel | Brancarddragers en slachtoffer. | attendant en treatment. |
| 2320E–2322E | 2 | Spel | Zoom in en uit in 32 stappen van 6 en 2. | goal_camera gebruikt elders stappen van 8 en 2. Geen directe activering van deze twee taken gevonden. |
| 2326E–2336E | 6 | Spel | Reserves op de bank. | touchline en stadium. |
| 23864–23F92 | 11 | Spel | Meldingen, landbeelden en geluid. | announcements, restart_presentation en AEM; zie ontbrekende geluiden. |
| 2400C–2440E | 14 | Spel | Veldtaakselectie, loopdoelen en partnerkeuze. | footballer, celebration_motion en celebration/duet; zie de 22 posities. |
| 24448 | 1 | Spel | Reactie op kaart. | discipline en card_reactions. |
| 24542 | 1 | Spel | Protest bij de arbiter. | discipline en card_reactions; protestas gecorrigeerd. |
| 245F4–24706 | 2 | Spel | Vertrek speler. | card_exit. |
| 247A0–248AC | 5 | Spel | Terugkeer na kaart en beweging. | 247A0 → 9D9E: discipline flank_free_kick, 2998 richting 72 en 3009 richting 144. Geen groepsbewijs voor de overige ingangen. |
| 2491E–24A2C | 3 | Spel | Tijdreeksen voor geluid bij vieringen. | Drie vieringsritmes via Timeline en AEM. |
| 24A90–24AC6 | 2 | Spel | Hoofdrol en keuze viering. | rules/celebration, lead en duet. |
| 25044–251C6 | 8 | Spel | Afronding en medespelers per variant. | goal_camera, celebration_motion en support. |
| 25426–2548A | 2 | Spel | Groepsloop en partner op afgesproken positie. | support, duet en celebrations. 254B6 gaat bij een te late partner via 2505C opnieuw naar cameraterugloop; duet gaat direct naar home. Bereikbaarheid niet bewezen. |
| 254F6–25554 | 2 | Spel | Zijlijncamera en terugkeer naar de middenstip. | video/goal_camera.after_field en centre. |
| 2560A–259B8 | 9 | Spel | Optionele acteur, taak 32. | game/pitch_invader, referee/movement en pitch_sprites, inclusief 62. De verticale tekenmarge is ruimer dan 25632; leave gebruikt wel de juiste grens. Zichtbaar effect niet vastgesteld. |
| 259D4–25B8E | 8 | Spel | Vlag, botsing, losse vlag en voet. | field_flags, field_flag en stadium. |
| 25DA0–26704 | 13 | Spel | Opbouw eindfilm, neventaken, camera en objecten. | ending_film, ending_camera, ending_cast. |
| 2671A–27062 | 8 | Spel | Finalespelers, partners en uitreiking. | celebration/finale en medal_presenter; zie eindfilms.md. |
| 270A8–280B8 | 32 | Spel | Aftiteling en presentatie rond de eindfilms. | staff_roll, credits en ending_film. |
| 281C8–2827E | 3 | Uitgesteld | Na afloop: selectie, invoerscherm en interactieve naaminvoer. | Geen ranglijst na de uitslag in cabinet. |
| 2900E–297B6 | 4 | Uitgesteld | Invoereffecten, TOP OF PLAYERS en presentatie. | Niet hetzelfde als de individuele result_card. |
| 29A24–29EB6 | 7 | Uitgesteld | Naamconversie en presentatie van records. | Geen overeenkomstige invoer in selection of staff_roll. |
| 29F9C–2A04E | 2 | Uitgesteld | Kandidaat kiezen en tien records initialiseren. | score houdt doelpunten bij, geen rangschikking. Zie ranglijst hieronder. |
| 2A148–2A2AA | 4 | Spel | Spelersinformatie bij doelpunt. | player_info en team_data.py; zie spelerspaneel.md. |
| 2C5CE–2C640 | 3 | Spel | Tribunebeweging. | crowd en terrace. |
| 2C6F2–2C7A8 | 2 | Spel | Vervorming en terugkaatsing. | goal_net en net_deformation. |
| 2C938–2CA6E | 2 | Spel | Losse strafschop en strafschoppenserie. | penalties, discipline en shootout. |
| 2CCDE–2CE24 | 4 | Spel | Tien strafschopaanduidingen. | video/penalties en score_art.py. |
| 2CE64–2D3B2 | 14 | Spel | Scène-opbouw, overgangen, wissels en afronding strafschoppen. | penalties, penalty_presentation en shootout. |
| 2D4C4–2D636 | 3 | Spel | Deelnemers, punten en teller van het actiemenu. | join_station en special_menu. Niet actief bij instelling 8D. |
| 2D8F2–2DE62 | 10 | Spel | Bediening, beeld en keuze per deelnemer. | join_station, game/orders en video/special_menu. |
| 2DEA4–2E0E4 | 3 | Spel | Automatisch actiemenu voor de aftrap. | Betaald: twee punten, zie 3C00. Zes punten alleen voor de uitgestelde demo. |
| 2E332–2E7D2 | 13 | Spel | AI, bal benaderen, speelrichting en loopdoelen. | positioning en off_ball_ai. |
| 2E8A6–2E8EC | 4 | Spel | Afstanden en teamselectie. | relations en attack_ai. |
| 2E954 | 1 | Spel | Drie alternatieven en uitwijkpass. | attack_ai; alternatieven en pass richting doel. |
| 2EA52–2EBBC | 2 | Spel | Gewone pass en doelpoging. | attack_ai en attack; zie 2EA92 voor lange voorzetten. |
| 2EC14 | 1 | Spel | Eerste stuurpatroon bij druk. | positioning en geometry. |
| 2ED32 | 1 | Spel | Korte dribbel langs twee verdedigers. | attack_ai en positioning; tweede stuurreeks 2EDC4. |
| 2EE44–2EFF6 | 7 | Spel | Afdekken, richting, begrenzing en loopcorrecties. | positioning en off_ball_ai. Zie 2EFF6 per dribbelstap. |
| 2F07E–2F2E6 | 10 | Spel | Formatie, passdoel en willekeurige variatie. | formation en off_ball_ai, inclusief 2F35A bij keuze 2. |
| 2F372–2F3CE | 3 | Spel | Beginniveau, kwalificatie en herkansing. | rules/tournament: openingsniveau uit kastinstelling vóór toelating; 8 bij late overname CPU of twee betalende tegenstanders bij verlenging. |
| 2F7BE–2FA90 | 10 | Spel | Eerste landen-AI, met en zonder bal. | Zie P1 en de vergelijking van 315 instructies. |
| 30280–304CE | 4 | Spel | Twee begeleiders van de balbezitter na keuze 3. | game/orders wijst beide begeleiders toe; off_ball_ai en duels verzorgen de tegenactie. |
| 305A4–3087C | 10 | Spel | Tweede landen-AI, met en zonder bal. | Eigen rolgrens; demovertakking uitgesteld. |
| 39E28–39ECC | 2 | Spel | Titelverloop en regionale keuze. | Titelcyclus; World 7FFFE=3 en 7FFFA=0 springt op 39EDC naar 39F06, zonder cue 01. |
| 39F46–3A102 | 5 | Spel | Titelachtergrond en stroken. | video/title. Zie vier gecontroleerde beelden. |
| 3A124 | 1 | Spel | Bal en logo. | Zie de elf titelbeelden inclusief 1871. |
| 3A51A–3A75A | 4 | Spel | Titelspeler, jaartal en opschriften. | video/title. |
| 3A7C0 | 1 | Spel | Regiokeuze en titelpaletten. | World-kleuren in title_art.py; niet alle paletovergangen vergeleken. |
| 3A8A4–3A97A | 2 | Spel | 64 sterren en startvariatie. | Zie titel bij rendering. |
| 3A9DC | 1 | Bord | Adresaanpassing en kopie via 1F88. | Schermopbouw via BMSX. |

## Ingangen | sound

| Eerste–laatste | Aantal | Scope | ROM | Vergelijking |
|---|---:|---|---|---|
| C0C6CA–C0C834 | 3 | Bord | Initialisatie via C085C8 en conversie bij systeemmelding. | Geen EN-systeeminterface. |
| C0CD2A | 1 | Bord | Initialisatie CF6F/CF71 en overdracht naar C11C4A. | Niet als los muziekstuk tellen. |
| C1040C–C1045C | 2 | Bord | Seriële initialisatie en vervolg. | Geen DUART; zie C1045A. |
| C1088A–C10A82 | 4 | Bord | Reset, geheugen en taakstart. | BIOS en cartlib. |
| C10ABA–C10D48 | 11 | Bord | Interrupts, traps en synchronisatie. | Geen EN-vectoren op BMSX. |
| C10D6C–C10D9C | 12 | Bord | Uitzonderingen en SR-herstel. | Zie A000 bij decoderstops. |
| C10E22–C10FCE | 10 | Bord | Timer, interrupt en taakverdeling. | Andere klok en APU-opdrachten. |
| C10FEE–C11292 | 14 | Bord | Systeemberichten, synchronisatie en onderbrekingen. | Geen gedeeld F3-berichtengeheugen. |
| C112FA–C11412 | 5 | Bord | Parser met vervolgadressen. | Zie C1135E en C11410. |
| C11A88–C11C3C | 7 | Bord | Kopie naar werkgeheugen en lijstinitialisatie. | Gepakte scores in ROM; geen EN-werkgeheugen. |
| C12372–C12E3E | 2 | Spel | Spoorselectie en verwerking van actieve records. | en_score.py en en_music.py voor de gebruikte scores; geen algemene EN-interpreter. |
| C17AF4 | 1 | Bord | ES5505-registers en 32 stemmen initialiseren. | APU en cartlib/audio/voices. |
| C198AA–C19D9A | 9 | Spel | DSP-registers, overdracht en synchronisatie. | Geen volledige effectretour, zie EN-programma. |
| C19DDE | 1 | Bord | Schrijft 28001F en 26003F. | Geen fysieke EN-bus. |
| C1A468 | 1 | Bord | Tabel C1A474 en twee verwijzingen naar C1A34C. | Tabelinitialisatie, geen zelfstandig nummer. |
