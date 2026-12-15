# 2026 als aanpasbare cartlib-game

**Doel:** een ontwerper kan een duel, keeperreactie, coachscène, stem of spelregel
aanpassen op de plek waar die keuze thuishoort. De ongewijzigde inhoud blijft
hetzelfde spelen. Dit is een ontwerp voor de volgende ontwikkelfase, geen
beschrijving van een al uitgevoerde conversie. Volg de actuele master; bouw
BIOS, cartlib en cart samen. Zie ook [de bestaande gedragstests en
bewerkvoorbeelden](leesbare-spelcode.md).

## Wat de andere carts werkelijk doen

Lees in elke cart eerst `cart.lua` en `world_module.lua`. De gemeenschappelijke
ingang is `world.configure`, definitie en opbouw van de wereld, `world.start`,
en vervolgens `world.update` en `world.render`. De verdeling daarachter verschilt:

| Referentie | Bruikbaar voor 2026 | Niet kopiëren |
|---|---|---|
| `pietious` | Expliciete volgorde van input, AEM, beweging, BT, action effects, FSM, eigen systemen, fysieke timelines, botsingen en visuele updates. Zie ook `enemies/paperfoe.lua` en `intro.lua`. | Een algemeen overlapresultaat beslist niet wie bij gelijktijdig balcontact wint. |
| `nemesis_s` | Zeven spaces van intro t/m einddemo; eigen vluchtgedrag naast gedeelde systemen. Zie `stage.lua` en `enemies/sint_pop_flight_system.lua`. Framewerk en gameplay hebben eigen ritmes. | De verhouding 5/12 geeft hoogstens één gamestap per update. Niet nodig bij één VBlank per voetbalstap. |
| `2025` | Eén main-space; `director.lua` en `combat.lua` definiëren WorldObjects met prefabs en components. `presentation.lua` scheidt presentatie van regie. Geschikt voor beker, uitslagen en films. | Geen noodzaak voor een space per scène, een BT per speler of twee VBlanks per voetbalstap. |

Controleer voor implementatie de actuele eigenaars in `cartlib/world/`:
`world.lua`, `world_object.lua`, `prefab.lua`, `scene_library.lua` en
`tick_group.lua`. Bestudeer daarnaast een productie-implementatie op GitHub
voor het concrete probleem (bijvoorbeeld Google Research Football voor
balcontact en teamcontrole). Externe voorbeelden bepalen geen spelregels.

## Gekozen klok en wereld

De veronderstelling dat de world-scheduler uitgebreid moet worden vervalt.
Net als bij `nemesis_s` is de VBlank de bron. Die cart kiest 5/12 om
minder vaak te simuleren. Hier programmeert `display.reset_320x240_arcade()`
de bestaande PCRTC op 27 MHz × 40 / (9 × 3201 × 636) = 58,9438442 Hz.
Dat wijkt ongeveer één stap per 21 dagen af van 1667875 / 28296 Hz.
De wereld krijgt één frame- én gameplaystap per VBlank. Er is geen
APU-deadline voor voetbal, geen extra scheduler en geen eigen renderloop.

* `vblank.wait(frame)` telt ook de interrupts die tijdens de vorige update of
  GPU-fence plaatsvonden. De cart werkt bij tot de waargenomen grens en
  presenteert hoogstens één pagina. Een langzame transfer kan dus nog
  beelden kosten, maar schuift de simulatieklok niet blijvend op.
* De inputsystemen van cartlib beheren de ICU. Een gemist hardwaremonster is
  niet te reconstrueren: bij een lang geblokkeerde gast blijft het gelatchte
  niveau staan. De munt- en startflanken komen uit de twee schakelbanken.
  Tribunes blijven vóór de spelsimulatie, band en omroeper erna, op APU-tijd.
* De sessie is een persistent WorldObject met een cabinet-FSM en een
  CustomVisualComponent. Zolang de sessie zelf aan zet is, bepalen de
  selectie en de credits welk menu zichtbaar is. De wedstrijd is een scène van 25
  WorldObjects. De 22 spelersslots zijn vaste scèneleden. Bij vervanging
  verdwijnt de oude scène als geheel. De koppelingen van de nieuwe wedstrijd
  worden in `onspawn` gepubliceerd, vóór de volgende speltick.
* `dev/tools/replay_cup_ticks.lua` levert uitsluitend de opgenomen
  schakelstanden aan de sessie en draait de echte gameplay-FSM via
  `world.update()`. De proef controleert geen presentatie of PCM. Historische
  hostinvoer bij circa 50 Hz is geen speltickreplay bij de nieuwe frequentie.

## Duels en slachtofferreacties (14 december 2026)

* De `duel`-FSM van elke veldspeler kent naast `ready` vier groepen:
  `challenge` (onderbreekbaar), `flight`, `grapple` en `victim`. De laatste
  begint in `pending`. Tijdens een greep wacht die toestand op loslaten.
  De eigen veldbeurt bepaalt wanneer de reactie begint. Er is geen
  afzonderlijke actie-interpreter of vlag voor de slachtofferreactie.
* `duels.lua` registreert één fysieke Timeline `contact` per veldspeler.
  `contact_pose.lua` bouwt de gedeelde reeksen met hun eigen `frame_count`
  en `params`. De actieve toestand doet de contactproef vóór het opschuiven
  van de Timeline. De sample publiceert de pose en beweging; `on_finished`
  bepaalt de overgang. Er is geen extra update in de animatiegroep.
* `grappling.lua`: de werper toont beide kits op één anker. De bewegende
  greep controleert de **vorige** reikpose, inclusief de laatste. Na loslaten
  reageert de tegenstander pas op diens eigen veldbeurt. Afbreken geeft
  geen worp, geluid of melding bij de scheidsrechter.
* `duels.lua`, `challenges.lua` en `hit_reactions.lua`: sprongen, trappen,
  sliding, vallen, doorschuiven en opstaan gebruiken dezelfde klok. De
  sliding kan pas na de eerste stap de bal winnen. Een tegenactie of kaart
  kan een sliding of staande trap definitief onderbreken. De projectie van
  een geworpen speler beweegt al vóór de officiële landingspositie wijzigt.
  Hoogte nul telt nog als vlucht; de volgende negatieve stap is de landing.
* De contactsuite controleert twee gelijktijdige, versprongen grepen, afbreken
  tijdens het dragen en omgekeerde veldslots. Bij alleen
  `east.throw.paired[1].hold=12` laten beide lagen op tick 22 los in plaats
  van 15; west blijft op 15. De proeven met acht afzonderlijke velden voor
  doellijnen en geweigerde speciale schoten sluiten de scène per variant,
  zoals een echte wedstrijd. Referentie-uitkomsten en budgetten zijn gelijk.
* 142 gastcases in 38 suites geslaagd. De native bekerproef haalt 85.819
  ticks, zeven zeges, checksum 1231125166. Ook de tussencontroles zijn
  gelijk. Dit bewijst geen identieke historische hostframes, PCM of Mini-snelheid.
  Bij de vorige stap met alleen de staande worp slaagden 140 gastcases;
  de keeperproeven stuurden op spelgebeurtenissen met versnelde selectie.
* Release, TS OffscreenMachine, eerste 6.000 fysieke frames met toetsen:
  hoogste per beeld gemeten heapbezetting op het veld 1.397.472 van 3.571.712
  bytes. Dit is geen meting van alle allocaties of van zeven rondes.
  Voor alleen de staande worp was dit 908.184 bytes. De tussenversie met
  25 afzonderlijke afspeelkanalen per speler bereikte 1.686.512 bytes. Dat
  is geen geïsoleerde kostenvergelijking: sindsdien veranderde ook de BIOS
  en kwamen de sliding en staande trap erbij.
* Native WSL-softwarehost, `contact-field-input`, 6.470 frames inclusief
  500 opwarmframes, ongepaceerd zonder audio: gemiddeld 4,905 ms, p99 5 ms,
  maximum 8,884 ms, nul periodeoverschrijdingen. Bij alleen de staande worp
  was dat 4,833 / 5 / 10,933 ms en eveneens nul overschrijdingen. Dit meet
  hostkosten, geen unieke gastbeelden of gelijkheid van de oude invoerroute.
* [Cartlib-bevindingen: lokale dispatch, gedeelde Timelines en levensduur](../cartlib.md).

## Keeper op het veld

* De wedstrijd geeft de keeper zijn veldbeurt. De actieve deelstaat van
  `goalkeeping` beheert die beurt. De directe opdrachten komen van de
  spelhervatting en het scorebord. De bezitservice probeert bij contact
  een Action Effect op de keeper. De blokkades staan in de definitie van
  de actie, niet in de contactscan. Zie [toelating en waarneming](../cartlib.md).
* 11360–1157e: de keuze tussen uitkomen, de pass afdekken en de doelboog
  bewaken staat in `content/goalkeeper_tactics.lua`. De selector bewaart een
  lopende achtervolging. 116d0–12044: `saves.lua` kiest de onderschepping en
  test het echte contact, ook gedurende de landing.
* 1217e–128dc en 1303c: de keeper vangt, draait, gooit of trapt en neemt de
  doeltrap. `content/goalkeeper_actions.lua` bevat de poses op één gedeeld
  kanaal per keeper. 12ec2–13004 en 1324c: botsing, nasleep en reactie op
  een tegendoelpunt zitten niet meer in coroutines. De nettrilling heeft een
  eigen Timeline op de wedstrijd omdat die de botsing kan overleven.
* [Bewerkproeven voor de doeltrap en het uitkomen](../cartlib.md).
  De strafschoppen achter het doel en de gedeelde viering van de maker van
  een doelpunt vallen nog onder de eigen regie van die scènes.
* 142 gastcases in 38 suites geslaagd. Native bekerreplay: 85.819 ticks,
  zeven zeges, checksum 1231125166. Voor drie varianten (platgedrukt,
  losse bal, Hyper) kwamen alle 18 meetpunten over 300 beurten per variant
  overeen met de voorgaande implementatie. Bij een afzonderlijke vergelijking
  met tekenwerk kwamen ook 54 tussenstanden overeen: per variant 180 beelden,
  cumulatief per tien beelden inclusief volgorde, grafiek, palet, positie
  en schaal bij `video/indexed.draw`. Geen vergelijking van eindpixels of PCM.
* Release: TS OffscreenMachine, eerste 6.000 fysieke frames met toetsen:
  piek op het veld 1.527.304 van 3.571.712 bytes, per beeld bemonsterd.
  Native WSL-softwarehost, `contact-field-input`, 500 opwarmframes plus 5.970
  metingen zonder audio of pacing: 4,807 ms gemiddeld, p99 5 ms, maximum
  10,923 ms, nul periodeoverschrijdingen. Dit is geen Mini-meting.
* Na integratie van de gedeelde FSM-instructies uit `644a400da` en de twee
  keeperacties: veldpiek 1.261.680 bytes in dezelfde TS-proef. Dit vergelijkt
  twee cart- en bibliotheekversies samen, niet de kosten van Action Effects
  afzonderlijk. Alle 142 gastcases en de bekerreplay blijven gelijk.
* Vervolg: wedstrijdfasen en spelregels, de resterende actie- en
  reactievelden bij veldspelers en de prioriteitskeuzes in
  `off_ball_ai.lua`. De veldvolgorde en het verbruik van toeval blijven leidend.

## Architectuurcontrole na de eindfilms

* De sessie, wedstrijd, bal, scheidsrechter, veldspelers en keepers hebben
  een eigen levensduur in de World. De eindfilms gebruiken de bestaande
  spelers opnieuw. Laat de wedstrijd de beurtvolgorde bepalen: het moment
  van contact en de volgorde van de trekkingen uit de spel-RNG zijn zichtbaar.
* **Net:** één WorldObject voor het betrokken doel. Een meegesleurde keeper
  kan het achtervlak al raken vóór de puntentoekenning. Bij gewoon spel volgt
  netcontact op de balintegratie. De vier krachten delen één fysieke Timeline;
  de laatste zichtbare pose kan samenvallen met vrijgave. Vergelijking met de
  cart vóór omzetting (`e14bc2297`): `tests/score_assert.lua` volgt 52 beurten
  per richting en kracht. De kastvergelijking voor de Franse goal staat apart.
* **Zijlijn:** de twee coaches en vier wisselspelers zijn WorldObjects
  met elk één FSM en één fysieke Timeline. `game/touchline.lua` houdt
  projectie en beurtvolgorde bij elkaar. `actors/bench.lua` bepaalt de
  reactie en de rustduur, `content/sideline.lua` de poses en de herhalingen.
  Een verborgen coach bewaart alleen de laatste opdracht. Bij herhaling
  verbruikt de coach de eerste beurt direct en de wisselspeler niet.
  `tests/bench_assert.lua` vergelijkt poses en veld-RNG met `2a7a7ae16`
  over twee reeksen van 3.200 beurten met wisselende zichtbaarheid.
* **Achterlijn:** `game/goal_line.lua` projecteert één groep van zestien
  WorldObjects aan beide kanten. De snelle afwijzing voor de hele rij
  beëindigt alleen de eerder zichtbare rollen. Anders dan bij de bank
  vervalt de reactie zodra de medewerker uit beeld raakt.
  `actors/attendant.lua` beslist tijdens de veldbeurt over balcontact,
  ook tijdens het gebaar. De drie reeksen delen één Timeline per medewerker.
  `content/sideline.lua` leest de bank en de achterlijn bij het laden;
  de byte-interpreter voor de zijlijn is verwijderd.
  `tests/goal_line_assert.lua` vergelijkt 2 × 2.400 beurten met de cart
  vóór de omzetting (`290ce234c`) en test afzonderlijk een onderbroken
  gebaar, de hoogte van het raakvlak en herintrede aan de andere kant.
* **Veldeffecten:** één `components/field_effects.lua` per wedstrijd
  reserveert elf plaatsen voor grondsporen en rondvliegende uitrusting.
  De bal meldt de inslagrichting of laat die bij een supershot weg.
  De keeper start de nettrilling; de component ontvangt de `net_debris`-events
  van de wedstrijd-Timeline. `content/field_effects.lua` bevat de timing,
  poses en levensduur. De renderer leest de laatst gepubliceerde posities,
  ook als een nieuwe inslag intussen dezelfde plaats heeft gekregen.
  `tests/field_effects_assert.lua` vergelijkt per veldhelft 240 ticks met
  `1633ca57a` en toetst afzonderlijk volle bezetting en direct hergebruik.
* **Instappen tijdens de wedstrijd:** elke poort heeft één
  `actors/join_station.lua` in de wedstrijdscène. De FSM beheert spelerkeuze,
  teamkeuze en bevestiging; het scorebord leest de actieve toestand.
  De poort in de beker bewaart de gekozen speler en na koppeling diens team,
  niet de cursor of wachttijd. `game/controls.lua` koppelt de poort aan een
  vrije veldspeler. `tests/two_ports_assert.lua` toetst dat bij verlopen tijd
  de bestaande keuze geldt, ook als tegelijk richting en bevestiging binnenkomen.
* **Wedstrijdregie:** `game/match_flow.lua` kent de toestanden. Een betaalde
  verlenging hervat de onderbroken toestand. De andere acteurs lezen
  spelregels via tags, geen kopie van de toestand. Zo geldt `regroup` voor
  balbezit van de keeper, uitballen en overtredingen. `penalty_scene` geldt
  ook tijdens de aftrap na een benutte penalty. De tag `defer_whistle` laat een overtreding,
  strafschop of speciale actie uitspelen bij 0:00. De tag `field_turn` wordt
  vóór de scène-update gelezen: de laatste beurt van een viering is geen
  extra veldbeurt. De veldvolgorde blijft buiten de FSM-update, zodat een
  vangbal of fluitsignaal onmiddellijk geldt voor de volgende speler.
  De regie draait op de frameklok; de doelpuntviering kan daardoor de andere
  machines op de gameplayklok bijwerken zonder zichzelf opnieuw aan te roepen.
* **Veldgrenzen:** `rules/pitch.lua` levert de veldmaten aan bal, net,
  doelverdediging, schoten en hervattingen. `ball:resolve_boundaries` geeft
  alleen bij een vrije doorgang door de doelmond een doelpunt door aan de
  wedstrijd. De bal onthoudt het eerste uitpunt totdat `rules/restarts.lua`
  de hervatting kiest of de keeper de uitmarkering heeft opgeheven. Bij een
  gelijktijdige overschrijding gaat de zijlijn vóór de achterlijn.
  `tests/score_assert.lua` toetst beide palen en de lat aan beide kanten;
  `tests/setpiece_assert.lua` toetst ook de latere botsing met de buitenwand.
* **Veldcamera en joystick:** de kaartscène, vrije trap en hervatting kiezen
  een lens uit `content/field_views.lua`. `video/camera.lua` stuurt hoek,
  hoogte en brandpuntsafstand onafhankelijk bij. De camera volgt met de
  voorgaande projectie en publiceert daarna de nieuwe voor de veldspelers.
  `tests/discipline_assert.lua` controleert de kaart- en vrije-trapbeelden
  en de 32 stappen terug naar normaal spel. `game/relations.lua` rangschikt
  spelers; `game/controls.lua` kiest per poort de speler en geeft hem in
  dezelfde beurt de invoer. Tijdens een overtreding blijft die koppeling
  vast, maar kan de nemer nog steeds richten en trappen.
* **Tribune:** `components/crowd.lua` stuurt twee onafhankelijke Timelines
  uit `content/terrace.lua`. De gewone reeks wisselt na acht zichtbare
  spelbeurten, ook onder het gejuich. De doelpuntreeks begint op de beurt
  na het doelpunt en loopt ook buiten beeld. Beide staan stil tijdens
  strafschoppen. Bij het terugleggen van de bal blijft de laatste juichpose
  staan tot de gewone reeks weer een pose publiceert. De renderer leest
  uitsluitend `match.crowd.frame`. Zie `tests/score_assert.lua` voor de
  overlappende klokken en `tests/stadium_screen_assert.lua` voor de beelden.
* **Wedstrijdwissel:** de kabinets-FSM in `game/cabinet.lua` opent en
  sluit de veldscène. De wedstrijd levert geen opvolger meer op. Bij
  kwalificatie bepaalt `cartlib/progression` de ronde en de loting de
  tegenstander. `rules/tournament.lua` berekent de moeilijkheid en veldkleur
  voordat de oude scène sluit. Een betaalde herkansing behoudt ronde,
  tegenstander, veldkleur en toevalsstand. De kast draagt de 16-bits klok,
  credits en laatst gelezen knoppen over. `tests/cup_assert.lua` toetst
  ook een muntcontact dat tijdens de wissel gesloten blijft.
* **Selectiescherm:** de kast maakt voor de twee borden één tijdelijke
  scène met twee `actors/selection_station.lua`-objecten. De kast verdeelt
  credits in poortvolgorde en beheert de gedeelde aftelklok. Elke poort
  bestuurt één eigen FSM en één herbruikbaar Timeline-kanaal voor de cursor,
  de bevestiging en de vlag. `content/selection_cursor.lua` zet de
  bursttabellen bij het laden om in eventsporen. Een vonk kan doorlopen
  nadat de volgende is begonnen; daarvoor heeft elke poort twee vaste
  plaatsen. De kast gebruikt voor beide zooms, de verschuiving en de pauze
  één `selection_board`. Op `member_burst` start het selectiestation de vonk en kiest
  de AEM het geluid. De keuze gaat vóór het sluiten van de scène over naar de beker.
  `tests/selection_assert.lua` controleert onder meer overlappende vonken
  en het onderscheid tussen een stilstaande en een vrijgegeven vlagcursor.

## Architectuurcontrole na de selectie

* **Wedstrijdopening:** de toestand `field_entry` speelt nu één fysieke
  Timeline uit `content/match_opening.lua`. De ronde en de aftrap hebben
  elk een bord en een stem. De eerste aftrap en die na een doelpunt delen
  het evenement `kickoff_voice`. De AEM kiest de omroep op basis van de
  ronde en de finale uit progression, ook bij een beker van één wedstrijd. De scheidsrechter begint op zijn eigen beurt na het signaal.
  `tests/score_assert.lua` volgt de borden vanaf tick −69 en toetst de
  twee stemmomenten en het eerste klokverbruik op 242.
  `tests/discipline_assert.lua` toetst onder meer het fluitje op 208.
* **Tribunegeluid:** vier logische AEM-kanalen (EN 2C–2F). De instelling
  CHEERS filtert opdrachten, niet de kanalen. Iedere inzet heeft een gate
  tot de volgende inzet of E9. Het veld kiest bij een zonewissel het nieuwe
  niveau; de gedeelde speler verzorgt zowel de starttijd als het einde.
  Geen afzonderlijke handmatig doorgeschoven Timelines of eigen APU-writer.
  `tests/goal_audio_assert.lua` controleert herstart en onderbreking van
  het applaus via het actieve APU-stemmasker.
* **Strafschoppen:** `penalty_sequence` kiest de overgang, camerabeweging,
  richtfase, aanloop, uitslag en beslissing. De wedstrijd hergebruikt
  `penalty_scene` voor de presentatie en `penalty_motion` voor de gezamenlijke
  houding en aanloop. De eerste invoer valt op de laatste camerabeurt.
  De actie neemt de richting pas bij balcontact over. Na een vroege redding
  loopt de aanloop uit tijdens de reactie van de keeper. Een gewone strafschop
  keert rechtstreeks terug naar veldspel; alleen na een treffer speelt
  `match_flow` de aparte aftrap af. De renderer leest de resulterende
  zichtbaarheid en verschuivingen, niet de leeftijd van een poging.
  `tests/penalties_assert.lua` vergelijkt de twee openingen en de reeks;
  `tests/discipline_assert.lua` toetst de terugkeer na een treffer en een
  misser. `tests/two_ports_assert.lua` wisselt de richting rond balcontact.
* **Doorgaan na het eindsignaal:** `offer_referee` speelt achtereenvolgens
  de opkomst, de wachtlus en het gekozen antwoord. De FSM laat de wachtlus
  doorlopen terwijl `offer_menu` onafhankelijk het horloge toont, het menu
  uitklapt, op een keuze wacht en de andere optie dichtklapt. De tekenroutine
  leest de schaal van beide regels; ze berekent geen timing uit de leeftijd
  van de scène. De betaling, het versnellen van het horloge per knopdruk en
  het recht op verlenging blijven spelregels in `game/continue_offer.lua`.
  De AEM reageert op de aanvaarding en op het fluitje 140 beurten later.
* **Tegenstanderloting:** de twee beurten per vlag volgen de zichtbare
  aftelklok. Alleen deelnemende spelers kunnen de loting stoppen. De
  bewegingen delen de Timeline `post_match`. Pas na het remmen bepaalt de
  toevalstrekking hoe lang het bord uitloopt (8, 24, 40 of 56 beurten).
  De laatste stap valt op het eerste beeld van de onthulling. Bij
  `opponent_chosen` legt de FSM de tegenstander vast en laat de AEM de
  muziek uitklinken. `tests/cup_assert.lua` controleert zowel de vlag als
  de één beurt achterlopende markering en alle zes rondeovergangen.
* **Na het eindsignaal:** de mededeling, uitslag, loting, kampioenskaart,
  filmovergangen en stadionafsluiting spelen nooit tegelijk. Hun FSM-staten
  kiezen daarom een definitie op dezelfde `post_match`. De namen hebben een
  eigen Timeline `credits`: de spelers kunnen al van het veld zijn terwijl
  de aftiteling nog doorloopt. Pas pagina's, lichtstappen en muziekinzetten
  aan in `content/credits.lua`; kies de audio in `res/data/events.aem.yaml`.
* **Eindfilms:** `game/staff_roll.lua` beschrijft de onderliggende staten
  van `full_time:/credits_roll`. Alleen deelnemende poorten mogen de film
  afbreken. De camera of uitreiker geeft het eindsignaal via lokale FSM-input;
  het eerste signaal verlaat de wachtstaat. De laatste speler die zijn
  plaats inneemt geeft de uitreiker vrij voor diens volgende beurt.
  `game/ending_film.lua` bewaart de volgorde camera → uitreiker → winnaars →
  verliezers. De 22 spelers wachten tussen opstellen en `begin_ceremony`
  zonder updates. Houd die volgorde ook bij nieuwe ceremonies aan.
* **Behoud de volgorde op het veld.** Eerdere spelers publiceren hun
  positie voor latere spelers. Een speciaal schot kan de beurt afbreken.
  Laat daarom de wedstrijd de objecten aanroepen. Bij de veldspelers
  zonder bal is de keuze tussen aanbieden, steunen en verdedigen een
  korte prioriteitsvolgorde. Een BehaviorTree voegt hier geen beslissing
  toe. Laat ook balvlucht, keeperbereik en contactberekening rekenwerk;
  hun uitkomst kan wel een FSM-transitie of een ActionEffect starten.
* **Andere klokken:** houd de vooruit geplande audionoten in de
  sampleklok van `cartlib/audio/player.lua`. Laat de renderer de veldprojectie
  en tekenvolgorde bepalen. Geen van beide hoort op een spel-Timeline.

## Waar komen beslissingen te liggen?

| Eigenaar | Verantwoordelijkheid en grens |
|---|---|
| Sessieregie | Munt, toetreden, poort/team, selectie, bekerloting, doorgaan en terug naar titel. Overleeft het vervangen van een wedstrijd. Gebruik een director met FSM; splits alleen spaces met een werkelijk ander leven. |
| Wedstrijd | Teams, veldslotvolgorde, veldklok, toeval, fase en spelhervatting. Geen centrale tabel die parallel alle objecttoestand blijft bevatten. Fasen als aftrap, open spel, keeperbezit, overtreding, uitbal, doelpunt en eindsignaal krijgen expliciete overgangen. Strafschoppen zijn eigen beurtregie met nemer en keeper. |
| Bal | Eén WorldObject vanaf `actors/ball/ball.lua`: positie, snelheid, hoogte, spin, vast aan schoen, vrijgave, stuit en schotvlucht. De bal wordt niet ook nog als gewone velocity-body geïntegreerd. |
| Veldspeler en keeper | Vaste veldslots, gedeelde spelerskenmerken waar dezelfde betekenis geldt. Keeper is de speler op dat slot, geen tweede simulatieobject. Eigen positionering, onderscheppen, vangen, wegwerken en reacties. Gebruik componenten voor gedrag met eigen toestand en levensduur. |
| Scheidsrechter | Beoordeelt contact, voordeel/onderbreking en sanctie; spelhervatting volgt de beslissing. Fluit, kaartpose, camera en HUD zijn gevolgen. Een val op zich is geen overtreding. |
| Balbezit en regels | `services/possession.lua` beslist tussen concurrerende kandidaten in de voorgeschreven volgorde. Eén gezaghebbende relatie voor bezit. Onderscheid laatste aanraking, pass, schot, doelpuntmaker en eigen doelpunt. Directe beslissingen blijven synchroon; meld achteraf alleen wat gebeurd is. |
| Net, lijnen en veld | `actors/goal_net.lua` behandelt de netvlakken en terugslag; `content/net_deformation.lua` bevat de vier vervormingen. De netanimatie kent geen punt toe. Houd de eerste lijnpassage vast tijdens een lopende keeperactie. |
| Presentatie en geluid | Projectie en camera, tribunes, dug-out, HUD, films, muziek en stemmen hebben ieder hun eigen bron. De renderer leest speluitkomsten; hij kiest geen winnaars en verbruikt geen gameplaytoeval. |

Gebruik prefabdefinities voor samenstelling, `initialize` voor eigen toestand,
`onspawn` voor koppelingen binnen een geconstrueerde groep en de normale
binding/activatie voor abonnementen. Een spacewissel is geen despawn. Controleer
bij herstart, rode kaart, wissel van team en terugkeer naar titel of relaties,
afspeelinstanties, stemmen en listeners werkelijk eindigen. Een rode kaart
maakt een slot niet beschikbaar; schuif de andere slots niet op.

Geen Actor-basislaag. Geen object dat een oude tabel kopieert of doorstuurt.
Controleer de gereserveerde transformvelden van prefab en Object2D/3D:
veldwoorden en Q16-balcoördinaten zijn geen zwevendekomma-schermtransforms.
Houd de eigen integerrepresentatie bij de simulatie, projecteer pas bij de
consument. Bewaar bitbreedte, teken, shift, deling, overslag en PRNG-volgorde.
Geef codes betekenis bij de eigenaar; zet originele adressen in bewijsnotities,
niet in de ontwerpinterface. Geen losse lokale ABI-converters.

## De volgorde is spelgedrag

Lees `game/match.lua:advance` en vergelijk per route, niet alleen bij open spel:

1. Knoppen, toetreden, effecten en zichtbaarheidsafhankelijke tribune; eigen
   routes voor eindsignaal, films, strafschoppen en speciale onderbrekingen.
2. Camera en besturing per poort, zijlijn en doellijn, scheidsrechter.
3. Slots 1–22 in volgorde, inclusief keeper. Publiceer projectie en pose op
   het huidige beslismoment: geprojecteerde X voedt een volgende beslissing.
   De ontvanger van een speciaal schot kan de rest van de stap afbreken.
4. Rangschikking, keeperreactie op krachtbal óf gewoon contact, balvlucht,
   doel/uit en hervatting. Verhoog de klok precies eenmaal op de gekozen route.

Gebruik een eigen geordend veldsysteem waar die onderlinge afhankelijkheid
bestaat. Een generieke ronde langs alle FSM's, daarna alle poses en dan alle
contacten is niet vanzelf equivalent. Geen uitgesteld event voor een beslissing
die een later slot in dezelfde tick moet zien. Geen tweede eigenaar van tijd
via een oude coroutine naast de nieuwe timeline.

## Volgorde van de omzetting en bewijs per grens

1. **Klok en wereld.** Leg de bovenstaande voorbeelden eerst vast op de
   werkende cart. Verifieer frame-/gameplaygroepen, input en presentatie op
   de drie andere carts. Start de nieuwe wereld pas met het juiste contract.
2. **Levensduur en slotten.** Zet sessie, wedstrijd, bal, spelers, keepers,
   scheidsrechter en alle gebruikers van hun relaties om naar één objectmodel.
   Vervang constructie, herstart, rendering, tests én offline tick-ingang samen.
   Geen dubbele registratie, synchronisatie of achtergebleven oude update.
3. **Acties als bewerkbare inhoud.** Beschrijf voor de greep eerst bereik,
   gedeeld anker, beide poses, contactvenster, loslaten, geluid, vlucht en
   herstel. FSM bepaalt geldige overgangen en onderbrekingen. Timeline bepaalt
   de benoemde momenten en posekanalen. Na loslaten beheert het slachtoffer
   zijn eigen vlucht en landing. Kies fysieke of logische fase op basis van de
   lezer van het resultaat, niet van de naam. Geen timeline die alleen de oude
   routine start. Bewijs: in `content/grapples.lua` verandert alleen de eerste
   oostelijke duur van 5 naar 12; beide poses en de vrijgave gaan van tick 15
   naar 22, west blijft gelijk. Test ook afbreken en omgekeerde slotvolgorde.
4. **Spelregels en AI.** Vervolg met duels, keeper, scheidsrechter, kaarten,
   vrije trappen, speciale schoten en strafschoppen. Gebruik BT alleen voor
   echte prioriteitskeuzes, bijvoorbeeld bij `off_ball_ai.lua`, met identieke
   beslisfrequentie, gelijke standen en toevalsverbruik. Gebruik action effects
   voor passende invoeracties, niet als vervanging voor spelregels of balfysica.
5. **Regie en presentatie.** Maak coachreacties, doelpuntvieringen, uitslagen,
   eindfilm en aftiteling afzonderlijk bewerkbaar. Behoud veldperspectief,
   bovenaanzicht, spritesortering, publiek, doelnet, lettertype en HUD. Laat
   AEM gebeurtenissen aan effecten koppelen waar prioriteit en timing passen.
   De AEM ontvangt gebeurtenissen uit de wedstrijd en de Timelines;
   de sequencer in cartlib houdt de inzetten op de sampleklok. Bewijs stemkeuze, onderbreken, pitch, loops en de
   einduitroep met audio, niet met een getekende tekst.

Elke grens vervangt het gehele betreffende contract inclusief consumenten.
Als het gedrag nog niet duidelijk is: onderzoek de bron en maak de beslissing
leesbaar vóór de conversie. Houd per wijziging bij: originele routine/tabel →
betekenis → eigenaar en content → waarneembare proef. Power Goal is alleen
bewijs voor 2026 waar gelijkwaardigheid is vastgesteld.

## Vieringen en hervattingen aanpassen

* **Wie viert hoe?** `game/score.lua` kent ploeg- en spelerpunten toe.
  `rules/celebration.lua` kiest een routine en de coachreacties bij de
  nieuwe stand. Bewerk de rotatie daar, de rollen en camera in
  `content/goal_routines.lua` en de houdingen in `content/celebrations.lua`
  en `content/coach_reactions.lua`. De rollenspelers wachten op elkaar,
  niet op een vast aantal seconden. `goal_board` speelt opeenvolgend het
  doelpunt, een eventuele persoonlijke mijlpaal, de stand en de aftrap;
  de coaches en de terugkeer van de camera lopen onafhankelijk.
* **Wanneer wordt er gefloten?** `rules/officiating.lua` bepaalt zicht,
  plek, rood en strafschopgebied. `game/discipline.lua` verwerkt de
  overtredingen per controller (CPU: ploeg). `services/roster.lua` verwijdert
  een speler, draagt de besturing en zo nodig een aftraptaak over, zonder
  zelf een kaart toe te kennen. `rules/restarts.lua` beslist over
  de uitbal, muur, richttijd en trap. `game/restart_sequence.lua` regisseert
  de kaart, het protest, het vertrek en de vrijgave van de nemer.
  Dezelfde `restart_sign` speelt de verschillende aankondigingen uit
  `content/restart_presentation.lua`; de nemer inspecteert het bord niet.
* **Bewerkproef, niet de standaardinstelling:** vervang in de rotatie
  `running` door `lineup`, verander de eerste rode kaart van overtreding
  drie in één en laat `wall_size` twee teruggeven. Bij de laatste veldspeler
  en doeltick 4 verandert de viering; de 1–0, het persoonlijke doelpunt en
  de aftrap voor de tegenpartij blijven staan. Met de eerste overtreding uit
  `tests/discipline_driver.lua` volgen nu rood, een verwijdering en een muur
  van twee in plaats van geel zonder muur. De vrije trap gaat gewoon door.

## Met de zak naar Spanje

* **Opdracht:** druk tijdens vrij spel op V (1P), H (2P) of LB op de eigen
  controller. Alleen `open_play` behandelt `coach_order`. Een andere trigger
  kan dezelfde lokale input met het poortnummer aanbieden.
* **Wie gaat mee?** `rules/coach_order.lua` kiest de dichtstbijzijnde
  beschikbare tegenstander buiten de aftraprollen. Keeper, laatste
  balcontact en lopende acties blijven ongemoeid. Rode kaarten en deze
  ingreep delen de ondergrens van zes veldspelers plus keeper.
* **Gevolg:** `game/coach_order.lua` onderbreekt de veldbeurten. Pas na
  natuurlijke afloop gaat de speler via de gewone ploegendienst van het
  veld. Geen overtreding, kaart of spelhervatting; bal en wedstrijdklok
  gaan verder waar ze waren gebleven.
### Regie op het veld

* Vergelijk de opnames van `restart_assert` en `milestone_screen_assert`
  met de aftrap en de eerste gele kaart van `discipline_driver`. Bij een
  doelpunt spelen de coaches onafhankelijk in de onderste hoeken, terwijl
  de camera bij de spelers blijft. Bij de kaart gaat de lens van 128/344
  naar 192/600 en staat de aankondiging vóór de spelerstekst. De twee
  regels van YELLOW CARD verschuiven samen. Die drie keuzes bepalen hier
  de volgorde: eerst wijzen en inzoomen, dan grijpen, pas daarna letters.
* `game/coach_panels.lua` bedient de dug-out en dezelfde twee vensters als
  bij de aftrap en doelpunten. `summon` en `protest` in
  `content/coach_reactions.lua` gebruiken de houdingen van de geselecteerde
  trainers. Hun gebaren verschillen per trainer.
* `actors/piet.lua` is een lid van de veldscène. De andere veldspelers
  kijken naar de actie zonder hun looprichting voor de volgende spelbeurt
  te verliezen. De lens volgt de gekozen tegenstander. De gewone
  veldprojectie en dieptevolgorde blijven werken, ook voor de bal, de
  doelen en spelers die vóór Piet staan.
* `content/spain_trip.lua` regelt aanloop, greep, worp, landen, terugkijken,
  dichtknopen en weglopen. `video/piet.lua` gebruikt voor de worp en
  het hoofd boven de zak de eigen speeltenuekleuren van de speler.
  De zestien nieuwe AI-sprites van Piet en de zak staan in
  `res/sinterklaas/`: 64×64, voetzool op rij 56, één geïndexeerde atlas.
  Er is geen tweede speler, apart decor of aparte naambalk.
* De tekst staat in `dev/tools/cup_art.py`. `prepare_cart.py` maakt
  `dev/generated/announcements/announce_spain@palette8@atlas=spain.png`
  uit de eigen ROM, ook met `--art-only`. Gebruik de Python-omgeving met
  Pillow en zet `tools/arcade/src` op PYTHONPATH. De twee regels passen
  samen op één texturepagina (256×96); één regel van 336 pixels verdreef
  de HUD herhaaldelijk uit VRAM. De letters bewegen met
  `content/announcements.lua`, de spelersinformatie met de gewone FIX-laag.
* **Omroeper:** zodra het bord stilstaat (`sprint+40`), geeft de Timeline
  `spain_call` door aan de AEM. Het kanaal `pa` speelt de Nederlandse
  uitroep naast de voetstappen op `sfx`. Vervang voor een andere tekst
  `res/sinterklaas/naar_spanje.wav` (mono, 24 kHz, 1,12 s); er zijn nog
  82 ticks tot het spel verdergaat. De stem is lokaal gesynthetiseerd
  met OmniVoice en de omroepen uit de eigen cart als klankreferentie.
  De rompacker verpakt de opname als BADP; de cart heeft geen spraakmodel nodig.

### Veldproef op 6084ab78a

De twee toetsen (V, H) leverden in de release op x86 en op de ARM-core
onder QEMU (Cortex-A7) dezelfde 721 opgenomen beelden en dezelfde PCM op.
Met uploadtracering en de gastklok rond `world.render()` op x86: per
ingreep vier atlasuploads (twee coaches, Piet en tekst), geen inhaalticks
en een tekenpiek van 14 ms. Geen meting op een fysieke Mini. Beide
versies van de offline tekenexport leverden voor alle 37 bestaande
aankondigings- en scorebeelden dezelfde PNG-bytes uit de bron-ROM.
Alle 215 carttests (47 suites) slaagden, inclusief vier ingrepen achter
elkaar, de besturingsoverdracht en de minimumbezetting. De afzonderlijke
bekerreplay zonder ingrepen leverde zeven zeges in 85.819 invoerticks op.

## Audio via de AEM (15 december 2026)

Bewerk gebeurtenissen en kanaalbeleid in `res/data/events.aem.yaml`. Het
openingsfragment van een strafschop levert `penalty_music` op frame 1 en
`penalty_voice` op 69. Er is geen tweede luisteraar in de FSM. De spelregel
voor de tweede doelpuntoproep blijft in `game/goal_presentation.lua`: de
Timeline vraagt op frame 30 om de beslissing (`check_followup_call`), niet
om onvoorwaardelijk nog een keer de omroep te starten (`goal_call`).
Kaarten, hervattingen en beide hattricks geven ieder hun eigen gebeurtenis
door. Ook de vier korte publieksreacties worden daar gekozen; ze delen
één stopgroep. Voor een vast contactgeluid zoals een bal in het net gaat
`sound.play` rechtstreeks naar `aem.play` op hetzelfde SFX-kanaal. De zone-afhankelijke
mix en de CHEERS-schakelaar blijven cartbeleid. De AEM-tick staat bij input;
geen update van de sequencer in het animatiedeel van de wedstrijd.

Gebruik bij de eerste herbouw een **lege** `dev/generated` als uitvoer voor
`dev/tools/prepare_cart.py` met de eigen ROM, MAME en `tools/arcade/src` op
PYTHONPATH. Behoud de afzonderlijke illustraties in `res/img`. De vroegere
binaire partituren, effectenlijst en twee tribunetabellen zijn geen
cartinvoer meer. De 71 gegenereerde `.score`-bronnen delen één patchbank en
één golfbank. De negen beurten voorschot bij de betaalde selectie staan in
de absolute inzettijden, niet in de lusperiode. Een kanaal reserveert geen
fysieke stemmen. Zie ook `plans/aem-playback.md` in de repository.

Controles ten opzichte van de lokaal gegenereerde invoer van `cab6cb47f`:
golfbank, alle 854 patches en CHEERS-masker bytegelijk. Alle 9958 inzetten
van twaalf muziek- en omroeppartijen, de lusresten, de curven, 55 effecten en
vier tribunes vergeleken na verwerking van het bestaande droge uitgangsniveau
en de selectieaanloop. Dit is een datavergelijking, geen geluidsvergelijking
met de arcade-uitgang.

`tests/score_audio_assert.lua` laat de hele winstpartituur vanaf het begin
lopen tot de piek op sample 282413. In de zes samples rond de piek gaan 19
nieuwe muziekstemmen aan naast applaus, fluit en omroep terwijl de
volumecurve loopt. LATE en DROP blijven nul. `tests/shootout_screen_assert.lua`
controleert de echte betaalde route met de muziek en de aankondiging tegelijk
op verschillende stemmen. `tests/selection_music_assert.lua` doet dit voor
de munt en de selectie. Voor de vijf integratiegevallen van `goal_audio`:
`npm test -- cart 2026 carts/2026/tests/goal_audio_assert.lua --ttl 180`.
De TTL geldt voor het hele bestand op de host, niet voor de gastklok.
Deze proeven meten geen CPU- of heapkosten en zijn niet op de Mini gedraaid.

### Twee betaalde spelers: strafschoppen tot en met ronde twee

De historische opname `winstkaart-p2-input.json.gz` drukte op de release
van 15 december al tijdens de reguliere speeltijd op Start. Gebruik voor
deze proef [de Libretro-invoer](../../../../tests/carts/2026/2026_shootout_p2.json).
Kopieer die naar een lege meetmap voor de screenshots. Gebruik de normale
hostklok, niet `--guest-ticks`: `--backend software --rewind off
--crt-postprocessing off --max-frames 17400 --input-timeline <kopie>`.
Geen wijziging van score, klok of RNG. Controleer twee menselijke spelers bij
12100, 0–3 bij 15200, beide uitslagregels bij 15800 en P2 op het veld bij
17200. Alleen het aantal hostframes of gelijke hashes controleren mist een
fout die op beide machines de BIOS-monitor opent.

* **Voor de correctie** (`353e5ded1`) stopte de PCM na 12.757.994
  stereoframes. EPC `10D53B3C` wees op de eerste instructie van
  `image.acquire`. De verliesreactie van de eerste aanvoerder vroeg pose
  112 op. Alleen 104 was expliciet geïndexeerd; Lua plaatste de volgende
  23 afbeeldingen op 80–102 in plaats van 105–127. De oplossing zit in
  `content/portraits.lua`, niet in de GPU of de audiolaag.
* **Na de correctie** (`373c79fd0`, 15 december 2026) waren de 24
  XRGB-beelden en alle 14.177.379 stereoframes identiek
  tussen de Release-cores x86-64 en Mini ARMhf onder QEMU Cortex-A7.
  Een lokale Libretro-proef gebruikte de invoerlezer van de host en las
  de video- en audiocallbacks. De gewone WSL-host met `libretro_pcm.gdb`
  gaf dezelfde 48-kHz-PCM (SHA-256 `34415ad5539f085f5131a31566b8bee31661c7e6b8f65da07cd0a7b8c793f2c7`).
  De gasttest in `penalties_assert.lua` controleert ook dat `round_clear`
  op beurt 76 begint en dat beide reacties naar de juiste beelden verwijzen.
* De vergelijking hierboven betreft **dezelfde ROM**. In een aparte
  selectie- en veldproef van 3.900 hostaanroepen bleven de negen beelden
  ook vóór en na de correctie gelijk, maar niet alle PCM. Het verschil
  zat in één fragment van 1,28 s dat 123 stereoframes (2,56 ms) eerder
  klonk. Na uitlijning was het genormaliseerde inproduct 0,9999997.
* Afzonderlijke WSL-diagnose zonder captures, dezelfde toetsen,
  `--timing-report --profile-execution --timing-warmup 15652 --max-frames 16252`
  met `BMSX_DIAGNOSTIC_APU` en `BMSX_DIAGNOSTIC_CPU_SLICES`: 8.138
  APU-opdrachten, gemiddeld 11,78 actieve stemmen per stereoframe, twee
  NEWT-instructies en geen GC-stappen in deze 600 hostaanroepen. Dit is
  geen telling van alle allocaties of een snelheidsmeting op de fysieke Mini.

### Korte drukken bij de scheidsrechter

De replay gebruikt nu de twee **afzonderlijke** muntpulsen op 11530 en 11545,
Start op 11610 en bevestiging op 11670, telkens acht hostframes. De drie
schotten en het testbudget zijn ongewijzigd. Met dezelfde korte drukken op
de oude ROM bleef het keuzemenu open en nam COM de tweede plaats in.

De boosdoener was niet de betaling. De vlag en de scheidsrechter wisselden
dezelfde VRAM-plek af. Tussen veldticks 10250 en 10680 mat een aparte
releaseproef met `atlas.trace_uploads` 49 uploads en tot 25 VBlanks tussen
twee aanroepen van de wereldlus. De inhaalticks lazen dan dezelfde actuele
knopstand. Met de nieuwe indeling: één upload bij binnenkomst (zes VBlanks),
daarna één VBlank per stap en beide muntpulsen ontvangen. Dit is geen
garantie voor een druk die volledig binnen die eerste overdracht valt.

De veld-CLUT ligt nu al onder de framebuffers voordat het titelmenu laadt.
De neutrale gezichten en kredietcijfers staan bij de HUD, de wachtende
scheidsrechter bij het horloge en de keuze. Iedere afloop heeft een eigen
atlas. Bij een bestaande privé-export: wijzig alleen de `@atlas=`-suffixen
van de acht `captain_*_idle` en tien `prompt_digit_*` naar `hud`, van
`continue_sign` en `referee_wait_*` naar `continue_ui` en van de overige
scheidsrechterposes naar `continue_accepted` of `continue_refused`.
Een nieuwe export doet dit automatisch. De 641 afbeeldingen hielden
dezelfde pixelindices en zichtbare kleuren.

De eerdere 37-frame-invoer uit de meting op `373c79fd0` is geen
identieke spelroute meer: de bevestiging komt op veldtick 10635 in plaats
van 10647. Daardoor treft het eerste P2-schot bij dezelfde invoer de meter
op kracht 18 in plaats van 108. Er is geen vertraging aan de cart toegevoegd
om die oude hosttiming te reproduceren.

## Regressie en kosten

Bij speltests mag een tag bepalen **wanneer** de test invoer geeft.
Controleer vervolgens het spelresultaat: wie kreeg de vrije trap, wie
heeft de bal, wat is de stand en welke ronde heeft de speler bereikt?
Voor de beker blijven `round` en `champion` in de progression van het
toernooi beschikbaar als de wedstrijdscène al weg is. Een nieuwe indeling
van de FSM of een ander aantal animatiebeelden verandert die uitkomsten
niet. Eerdere metingen met tussentijdse controlesommen beschrijven alleen
de destijds geteste code.

Controle van de wedstrijdregie, 15 december 2026, met de wijziging op
`83425121d` (inclusief de gepubliceerde cartlib uit `31c148909`):

* 212 gastgevallen in 45 bestanden geslaagd. Dezelfde 85.819 knopstanden
  als vóór de wijziging leveren dezelfde zeven tegenstanders en uitslagen op.
  Na de laatste wedstrijd is de speler kampioen en de kast weer zonder krediet.
* In de release via Libretro wint P2 de strafschoppenserie met 3–0 en speelt
  door in ronde twee. De x86-64-core en ARMhf onder QEMU leverden bij dezelfde
  invoer dezelfde PCM en 24 opnamen. Dat vergelijkt de backends; de opnamen
  zijn geen vereiste voorbeeldbeelden voor toekomstige spelwijzigingen.

Controle van de finales, 15 december 2026, cartwijziging `43203bf94`,
met master tot en met `f2d5513b0` getest op `a49a6b51f`:

* 212 gastgevallen in 45 bestanden geslaagd. De 25 PNG's van
  `ending_screen_assert` en `cup_screen_assert` zijn bytegelijk aan
  `50080de41`. Alle drie de films doorlopen de echte eindregie, ook in
  `ending_film_assert`. De onderbrekingsproeven omvatten het uitreiken, de
  lopende veldfade, het begin van de muziekfade en de overname van
  een bijna voltooide handmatige uitgang. Native tick-replay: 85.819 beurten,
  zeven zeges, alle tussencontroles en eindwaarde 1231125166 behouden.
* Medailleproef: tijdelijke release-ingang met de eerste acht knopflanken
  uit `tests/carts/2026/2026_shootout_p2.json`. Ga na `world.update()`
  eenmaal bij veldfase 1 en wedstrijdtick ≥ 150 via `full_time.begin`,
  RNG 2 en de overgang naar `full_time:/credits_roll` naar de film. Laat
  daarna de gewone World, AEM en beeldpresentatie lopen. Film op VBlank
  2144, stadion op 7949. Libretro-softwarebeeld op invoerframes 2000..8400
  per 80, 5610..5759 en 7710..7879 per 7 (unieke frames, 127 opnamen).
  Alle beelden en 7.011.236 stereoframes bytegelijk tussen x86-64 en
  Mini ARMhf onder QEMU Cortex-A7. Dit is geen fysieke Mini-meting.
* Tegenover `50080de41` zijn de 127 beelden gelijk, de PCM niet. In de
  opname op 48 kHz begint de aftitelingsmuziek op stereoframe 1.975.989
  in plaats van 1.975.821 (+3,5 ms). Na die uitlijning is het genormaliseerde
  inproduct over beide kanalen op [2.070.000, 5.950.000) 0,9931. De
  muziekinzet en fade blijven op dezelfde spelticks. Geen luisterproef.
* Ongewijzigde release-ingang, volledige P2-knopreeks: x86-64 en ARMhf
  onder QEMU leveren dezelfde 24 beelden en 14.177.379 stereoframes.
  Ook de 24 beelden van de vorige selectiemeting zijn bytegelijk; de
  PCM verschilt ten opzichte van die eerdere cart.

Controle van de selectie, vervolgkeuze en loting, 15 december 2026:

* Cartstand `399377632`: 211 gastgevallen in 45 bestanden geslaagd. De
  native bekerproef met de ongewijzigde knopreeks doorloopt 85.819 beurten
  en zeven zeges, keert terug naar het titelscherm en behoudt alle tussencontroles en
  eindwaarde 1231125166.
* De korte P2-replay gaf met beide corestanden (`399377632` en na de
  ARM-integratie `6430b3cb2`) op x86-64 en Mini ARMhf onder QEMU Cortex-A7
  dezelfde 24 beelden en 14.177.379 stereoframes. De gewone WSL-host met
  de software-renderer bevestigde alle 24 RGB-beelden en de volledige PCM.
  Hash van de 48-kHz-PCM:
  `b4eae7d4e336d316f043c9884c0ee585f4d8cfaec3d60094abdba51045f57d57`.
  Dit meet geen frametijden op een fysieke Mini.
* Vergelijking met `720338ca2` (nieuwe atlasindeling, vóór de omzetting van
  de drie menu's), met dezelfde knoppen: alle 24 XRGB-beelden bytegelijk.
  De PCM verschilt. In niet-stille vensters van een halve seconde lag de
  beste stereo-uitlijning tijdens de selectie 26–27 samples later, bij
  doorgaan 26–30 en tijdens de strafschoppen 26–27. Dit is geen luisterproef.

Controle na de strafschopmigratie, 15 december 2026:

* 208 geslaagde gevallen in 44 carttests, drie identieke PNG's van
  `shootout_screen` vergeleken met de cart vóór de omzetting (`9da36fc50`).
  Native bekerproef: 85.819 beurten, zeven zeges, eindcontrole 1231125166.
* Aparte native audioproef tegenover diezelfde bronstand: start een
  enkele strafschop voor kant 0 op USA–Frankrijk, per VBlank links
  vasthouden en schieten vanaf kracht 106. Roep na elke strafschopbeurt
  de sessie-audio aan; meet de Libretro-stereocallback met `libretro_pcm.gdb`
  over 960 hostframes. Beide keren een doelpunt, terug op beurt 627.
  Eerste niet-stille stereoframe 101493 → 101510. De PCM is niet identiek:
  na uitlijning op de eerste inzet is de genormaliseerde inproductscore
  0,9685 over beide kanalen. Dit vergelijkt de cart met zichzelf, niet
  met de kast; het is geen luisterproef.

Nulmeting 13 december 2026, bronstand `3f2a77b56` inclusief de toenmalige
master `4729f26e8` (uitsluitend meetmetadata):

* Debug: 38 bestanden, 138 geslaagde cartgevallen. Bouw tooling en BIOS
  opnieuw; voer vanuit de reporoot bijvoorbeeld het volgende uit:

```bash
set -e
npm run build:product -- --target node-headless-tooling --debug
npm run build:bios -- --debug
npm run build:cart -- 2026 --debug
for suite in carts/2026/tests/*_assert.lua; do
  npm run test:exec -- node dist/host_headless_tooling.debug.js \
    --system-rom dist/system/bmsx-bios.debug.rom --debug --test "$suite" \
    --capture-dir ".bmsx/2026/all/$(basename "$suite" .lua)" 2026
done
```

* Release: bouw BIOS en cart opnieuw. Volg voor de native tickproef het
  [replayrecept](leesbare-spelcode.md) met de actuele host en core. Getest met
  `build-libretro-host-wsl/bmsx_libretro_host` en
  `build-libretro-wsl/libretro_bmsx.so`. Uitkomst:
  `CUP TICK REPLAY OK 85819 7`. Het programma controleert de teams en de
  uitslag van iedere ronde, de toernooiwinst en de terugkeer zonder krediet.
  Alleen knopmaskers zijn invoer. Dit is
  bewijs tegen de eerdere cart, niet tegen MAME. Na de migratie moet ook deze
  proef de productiestappen uitvoeren, niet een bewaarde oude simulator.
* Test daarnaast de echte release met de hostinvoer uit `dev/replays/`:
  `contact-field-input`, `hyper-shoot-input`, `dubbele-hattrick-twee-spelers-input`,
  `strafschopmuziek-versus-p2-wint-input` en `leesbare-spelcode-beker-input`
  (elk `.json.gz`). Vergelijk beelden op dezelfde spelmomenten én rapporteer
  timingverschillen op hostframes. Vergelijk PCM en beluister stemmen en
  muziek apart. De historische 54 beeldvergelijkingen zijn geen nieuwe meting.
* Houd naast de beker routes voor coöp/versus, kaarten en vrije trap, passgoal
  tegenover eigen goal, Hyper-schot met kleurspoor en keeperreactie, strafschoppen,
  verlies, continue, titel en eindfilm. Een gelijke eindstand is onvoldoende.
  Onderzoek de eerste afwijkende tick; verschuif geen invoer of testbudget.
* Meet vóór en na met dezelfde invoer: ROM, piek en blijvende heap na herstart,
  allocaties per tick, CPU-cycli, VRAM inclusief buffers en transfers, audiogaten.
  Rapporteer voor Mini ook p99, max-frametime, overschrijdingen en gemiste deadlines;
  meet mobiel apart. Een geslaagde WSL-run is geen hardwaremeting. Geen
  tijdelijke tabellen per speler per tick of losse subscriptions per pose.
* Bewaar ROMs, tijdelijke proefcart, gegenereerde media, dumps en meetlogs
  lokaal. Gebruik de bestaande rompackerselectie en `dev/` voor offline bron
  en herhaalbare invoer; voeg geen cart-specifieke Git-uitzonderingen toe.
