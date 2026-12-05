# M16: native speelproef met teams, frontactie en officialreacties

> **Bronpakket:** grote afgeleide uitvoer en volledige historische rapporten/captures
> zijn niet allemaal meegeleverd. Hun identiteit en bronbindingen staan in
> [het compacte bewijsregister](../evidence/index.json). Zie
> [rebuild-from-rom.md](rebuild-from-rom.md) en [resume-evidence.md](resume-evidence.md)
> voor automatisch opbouwen en de vereisten van volledige bewijsherhaling.

De interactieve proef gebruikt **35 gereconstrueerde C-kernen** en
originele ROM-tabellen. De huidige projecttelling is **617.789 geslaagde
vergelijkingsgevallen met oorspronkelijke instructies in 43 suites**.
M16 voegt de samenhangende frontgerichte balacties
`0x31810/31818/319CE/319D6` en officialreacties `0x71EA/738A` toe, inclusief
animaties, geluiden, live registers, contact, herstel en echte vervolgadressen.
De concrete onderbouwing staat bij [front-ball](front-ball.md),
[official-contact](official-contact.md) en de [assemblykaart](assembly-map.md).

Dit is een speelbare native onderzoekspilot. De C-host voert geen verborgen
MC68020-emulator uit en gebruikt geen latere captureframes als wedstrijdscript.
De algemene oorspronkelijke scheduler, alle spelacties, volledige F3-rendering
en audio-CPU zijn nog niet gereconstrueerd.

## Wat de teamproef nu bereikt

| Invoer vanaf reset | Laatste complete update | Eerstvolgende externe actie | Stand en tellers |
|---|---:|---|---|
| Geen toetsen, masker 0 | **5526** | `0x10296`, actor `0x412EC8` | 0–2; 18 veldspelervrijgaven, 14 contacten, 66 selectiewijzigingen |
| Rechts aangehouden, masker 8 | **8741** | `0x10118`, actor `0x412EC8` | 0–1; 34 veldspelervrijgaven, 33 contacten, 200 selectiewijzigingen |

De [huidige native fixtures](../captures/native-m16-boundaries/run.json)
en [M16-hostcontrole](../build/pwrgoal/m16-host/validation.json) bevatten
exacte RAM, snapshots, bronhashes en vervolgcontext. Een teller telt alleen
complete updates. De poging die de nieuwe actie bereikt kan eerdere slots al
hebben uitgevoerd; er wordt geen rollback geclaimd. Vanaf de gevonden grens
blijft de persistente state onveranderd bij extra updateverzoeken.

De twee voormalige M15-grenzen zijn nu aangesloten. Zonder toetsen begint
`0x738A` op 4278 en hervat de normale official via de echte `0x6FA8`-staart
op **4552**. Met masker 8 claimt frontactie `0x31810` de bal op **5103**,
schiet op **5108** en keert op **5126** via zijn echte geneste caller terug
naar AI. Een latere officialreactie `0x71EA` loopt van 7549 tot en met 7807;
normaal vervolg begint op **7808**. Die returns voegen geen kunstmatige
wachttick of universele spelerreset toe.

De volledige RAM en gedeelde publieke state op de oude complete meetpunten
4277 en 5088 zijn gelijk aan M15. Uitgebreide eerdere tijdlijnen blijven in de
[bewaarde M15-documentatie](../reference/plans/m15/docs/native-preview.md)
en [historische bronnen/receipts](../reference/native-m15-boundaries/README.md).
De huidige tekst gebruikt de oude grensadressen niet als actuele eindpunten.

## Starten en bedienen

Pak het complete project uit. Voor het spelen zijn Python 3.10+, `make`, een
C11-compiler en een moderne browser voldoende:

```sh
python3 scripts/play_pilot.py
```

Open **http://127.0.0.1:8765**. De library wordt automatisch gebouwd; de
server bindt alleen aan de eigen computer. `--port 8766` kiest een andere
poort; Ctrl+C stopt de server. MAME, Ghidra en Unicorn zijn nodig voor
bepaalde analysecontroles, niet voor het spelen. Het installatiepad is getest
voor Linux en Windows via WSL; een native Windows-build en macOS zijn nog
niet getest. [installation.md](installation.md) beschrijft het meegeleverde
installatiescript en de vastgelegde toolversies.

`START-HIER.html` opent de assetoverzichten ook als lokale bestanden. Alleen
de interactieve speelproef heeft de server nodig. Voor een nieuwe conversatie
staan leesvolgorde, concrete vervolgtaken en reproduceerbare context in
[CONTINUE-HERE.md](../CONTINUE-HERE.md) en [handoff.md](handoff.md).

| Oefening | Begin en werking |
|---|---|
| Aftrap met team-AI | Alle 22 spelers beginnen in oorspronkelijke formatie. De echte selectortaken kiezen de speler met 1P. Zonder toetsen loopt de computer verder; invoer verandert de daadwerkelijke AI-/contacttijdlijn. |
| Keeper: vangen en uitwerpen | Speler X=−5400, keeper X=−6656, Y=4096. Een korte tik leidt tot lage vangst, wachthouding en uitworp; daarna normale positionering. |
| Keeper: vangen en uittrappen | Dezelfde opstelling met twee randomwoorden uit de echte uittrapcapture. De oorspronkelijke beslissingen kiezen stuiten, uittrap en herstel. |
| Schot op een leeg doel | Speler X=−5900, Y=4096; twee oorspronkelijke ontvangende spelers zijn actief. Na een goal gebruikt Verder naar aftrap de geregistreerde skiproute. |
| Vrij bewegen en dribbelen | Speler X=0, Y=4096; bewegen, draaien, trappen en een losse bal weer oppakken. |

Pijltjestoetsen of WASD sturen; spatie trapt. Knoppen onder het veld bieden
hetzelfde via pointer/touch. Een korte druk en langer vasthouden gebruiken
de verschillende oorspronkelijke grondtrapvoorbereidingen. **R** of
**Opnieuw beginnen** herstelt de gekozen oefening, inclusief score en tellers.
**Pauzeren** stopt updates. **Geluidspreview aanzetten** schakelt de afzonderlijke
originele bronvensters in.

In teammodus bestuur je de actor met **1P**. Wanneer de echte binding ontbreekt,
is er ook geen vervangende marker. De lege-doelproef heeft na hervatting twee
neutrale ontvangers; voor 22 actieve spelers gebruik je de teamoefening.

**Verder naar aftrap** verschijnt wanneer de oorspronkelijke controller de
skipcallback heeft geregistreerd. De knop zet geen balpositie of readiness
klaar. De originele fades, aankondigingen en aftrapwachttijden lopen nog door.
In de eerste vier oefeningen blijven uitballen terminale oefenuitkomsten.
De teammodus voert de bereikte corner uit; andere nog open hervattingen of
acties stoppen met hun oorspronkelijke adres en actor.

## Herstelde logica en inhoudelijke bronlinks

| Onderdeel | Aangesloten gedrag en verdere uitleg |
|---|---|
| Invoer en speler | Druk-/loslaatovergangen, richting, snelheid, facing, omkeren, grondtrap en uitzwaai; [player-control](player-control.md). |
| Selectie en AI | Beide teamselectortaken, bindingen, formatie, aanval/verdediging en gedeelde beweging; [selection](selection.md), [ai](ai.md), [ai-support](ai-support.md), [ai-actions](ai-actions.md). |
| Bal en contact | Bezit, geschiedenis, release, dribbelen, hoogte, traject, curve, stuiteren, wrijving, relaties en gewone opvang; [gameplay](gameplay.md), [ball-control](ball-control.md), [ball-launch](ball-launch.md), [contact](contact.md). |
| Balacties | Staande luchtbalacties, twee hoge-balfamilies, bewegende veldactie en nieuwe frontgerichte familie; [aerial](aerial.md), [high-ball](high-ball.md), [field-action](field-action.md), [front-ball](front-ball.md). |
| Duels en reacties | Grondduel, contactsprong, echte slachtoffercallbacks, voor-/achterwaartse val, landing en herstel; [ground-action](ground-action.md), [contact-action](contact-action.md), [player-reaction](player-reaction.md). |
| Keeper | Doelpositionering, planner, lage vangst, houden/stuiten, werpen/trappen, afweer, duik/sprong, benadering, state6-contact en state5-route; [keeper](keeper.md), [keeper-reaction](keeper-reaction.md), [keeper-jump](keeper-jump.md), [keeper-approach](keeper-approach.md), [keeper-state6](keeper-state6.md), [keeper-route](keeper-route.md). |
| Veld, goal en hervatting | Zones, uitbal, paal/lat/net, scoreprefix, volledige corner en automatische doelpunt-/aftrapketen; [field](field.md), [restart](restart.md), [goal-host](goal-host.md). |
| Camera en presentatie | Originele follow-/projectietaken vanaf de eerste teamgoal, settle, resultaat2B/2C, tekst/cijfers, fade en paletteworkers; [camera](camera.md), [goal-result](goal-result.md), [announcement](announcement.md), [presentation](presentation.md). |
| Official | Normale signaal-/aftrapcode plus de nieuwe contactreacties, zelfstandige grondschaduw en alternatieve gepaarde beelden; [goal-actor](goal-actor.md), [official-contact](official-contact.md). |
| Beeld en geluid | ROM-composieten, poses, richtingen, duurtellers, ankers, palet/spiegelwoorden en main-CPU-geluidscommando's; [graphics](graphics.md), [animations](animations.md), [audio](audio.md), [sound-commands](sound-commands.md). |

De speciale bit-0-balroute bestaat in de contactkern, maar de host biedt nog
geen complete supershot. Een decompilerfunctie of geëxporteerd beeld is niet
gelijk aan een begrepen, vertaalde, gevalideerde en geïntegreerde spelroutine.
De [assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html) toont echte
MC68020-instructies met opcodebytes naast C-definities, ROM-tabellen,
benoemde grenzen en bewijsrapporten.

## Oorspronkelijke code en native host

[preview/native_demo.c](../preview/native_demo.c),
[match_host.inc](../preview/match_host.inc),
[team_host.inc](../preview/team_host.inc),
[team_goal_host.inc](../preview/team_goal_host.inc) en
[team_camera_host.inc](../preview/team_camera_host.inc) verbinden de cores.
De eerste vier oefeningen gebruiken beperkte actoropstellingen; de teammodus
heeft 22 actorrecords en beide selectors. Alle actors bewaren afzonderlijke
continuations. De algemene scheduler, interrupts en resterende actorprogramma's
zijn nog geen volledige originele machine.

De oefenstats komen uit de menselijke wedstrijdcapture op frame 2580.
Keeperrecord/context komen uit `keeper-native-setup-001`, met pointer
`0x40C13C`. De uittrapopstelling gebruikt alleen de twee echte randomwoorden
op `0x408114/0x40E860` uit `keeper-kick-001`; zij forceert geen uittrapingang.
De lege-doelproef activeert de oorspronkelijke ontvangers `0x412EC8/0x412FC8`.
Dit zijn reproduceerbare native beginopstellingen, geen complete originele
savestates.

De vier kleinere oefeningen voeren match/presentatie, callbacks, spelers/
ontvangers/aftrap en keeper uit, gevolgd door bal, relaties, contact en
veldregels. De soundtimer loopt eenmaal per update. Teammodus volgt de
zelfstandig gemeten selector-/actor-/balvolgorde; de latere corner-, camera-,
official-, worker- en resultaattaken behouden hun echte relatieve slots.
[team-host.md](team-host.md) en [goal-host.md](goal-host.md) leggen die
volgorde en de voorwaarden voor callbackacceptatie vast.

Een afgeronde actoractie vervolgt in dezelfde update volgens zijn echte
caller. De nieuwe staande frontactie bewaart de bestaande D6-known-status;
de springende variant initialiseert D6/D7 zelf. Geneste aanvalstaarten
verschillen van de buitenste selectorreset. Official `0x6FA8` is een gedeelde
sprongstaart en wordt na voorafgaande events direct verder uitgevoerd. De
host voegt daar geen extra frame, readiness of spelerreset aan toe.

## Beeld, video en audio

De sprites gebruiken oorspronkelijke composieten, ankers, volledige renderwoorden
en palettes. Body, bal-/contactoverlay en grondschaduw hebben afzonderlijke
ankers en hoogten. De client tekent grondschaduwen achter de actorlagen.
Een RAM-hoogte kan intussen al veranderen terwijl het laatst aangevraagde
beeld nog zijn eerdere renderhoogte heeft; de weergave bewaart beide waarden.

Teamlogica gebruikt de oorspronkelijke projectiecoëfficiënten en clipafhankelijke
cachewrites. De browser toont een breder veld op vaste detailstand 2. Voor
keepers kan een aparte RAM-kopie de beeldkandidaat met geopende clip berekenen;
alle niet-render-effecten worden weggegooid. Het is geen extra game-update.
Hoge-bal- en frontbeelden behouden de echte ruwe projectieschaal voor hun
ROM-tabelkeuze, ook wanneer de veldweergave de presentatieclip opent.

De [frontgalerie](../build/pwrgoal/front-ball/gallery.html) bevat 64 nieuwe
body-ID's en 384 palet-/spiegelvarianten. De [officialgalerie](../build/pwrgoal/official-contact/gallery.html)
toont de oorspronkelijke reactiebeelden en zelfstandige lagen. Beide hebben
aparte pixel-, spiegel-, tekenargument- en visuele reviews. Die statische
galerieën verzinnen geen actietiming; de C-coroutines en oorspronkelijke
captures leveren het tijdsverloop.

Aankondigings-, fade- en palettecode voeren echte videojobs uit in een
3 MiB videogeheugenspiegel: fills, copies, tilemapwrites en RGB-conversie.
De native adapter accepteert deze jobs onmiddellijk en heeft geen originele
queueconflicten. Completion volgt uitgevoerd werk, terwijl de routine haar
eerste oorspronkelijke yield behoudt. De browser toont die mirror nog niet
als een volledige F3-screenshot; veldcamera, tekstbanners en sommige HUD-
beelden blijven presentatiekeuzes.

Geluidscommando's en hun main-CPU-protocol zijn gereconstrueerd, inclusief
guards, nootslots, timers, start/stop en packet-ring. De browser speelt
geëxtraheerde bronvensters als preview. Dit is geen volledige zelfstandige
audio-CPU, sequencer of gemengde soundtrack en geen verificatie van hoorbare
output. [audio.md](audio.md) houdt bronmateriaal, commando's en mixed audio
apart.

## Publieke state en overdracht naar een volgende conversatie

De bestaande 49-, 404-, 69-, 212-, 208- en 32-waardenbuffers behouden hun
omvang. M16 voegt een afzonderlijk **8-int official-layersnapshot** en een
**20-woord read-only goal-contextquery** toe. De volledige indexcontracten
staan in [team-host.md](team-host.md). De nieuwe frontactie heeft rosterfase
14; goal/formatie is fase 12 en de bewegende veldactie fase 13.

De [M16-fixtures](../captures/native-m16-boundaries/run.json) bevatten 26
meetpunten en 52 volledige RAM-/JSON-bestanden. Iedere snapshot bewaart de
native goalcontexten van alle 22 spelers en de official. `sequence/table`
zijn native bewaarde pointers; zij worden niet stilzwijgend als een volledig
origineel CPU-registerbestand voorgesteld. Bij `0xF570` blijft het native
sequenceveld bijvoorbeeld op het displacementwoord staan, terwijl de originele
A3 na `ADDA.W` naar de gekozen entry wijst. De [vervolgbrief](next-scorer-context.md)
maakt die koppeling concreet voor `0x10296/0x10118`.

Alle oorspronkelijke captures blijven behouden. De complete project-ZIP,
[CONTINUE-HERE.md](../CONTINUE-HERE.md), `HANDOFF.json`, bronbestanden,
assemblylijsten en receipts zijn voldoende om zonder deze chat verder te
werken. De [compacte overdracht](compact-transfer.md) bewaart de oorspronkelijke
bytes efficiënt; zij vereist niet dat elke frame-RAM los wordt geüpload.

## Controlebewijs, met gescheiden scopes

| Bewijs | Actuele omvang en betekenis |
|---|---|
| Oorspronkelijke instructies | Projecttotaal 617.789 gevallen in 43 suites, 35 C-kernen; volledige RAM/velden/events/registers worden per routinecontract vergeleken. |
| Nieuwe frontactie | 8.156 instructiegevallen, 96 complete ketens, 986 beeld/cachegevallen, 68.548 gecontroleerde oorspronkelijke writes; daarnaast drie natuurlijke MAME-ketens met samen 130 intervallen. |
| Gerichte M16-hostsuite | 31.230 controles, 47.811 uitgevoerde updates; alle nieuwe front-/officialintervallen, brongebonden fixtures, exacte oude prefixes, canaries, batch1/8, grensbevriezing en vier actieve resets. |
| Uitgebreide native suite | 28 scenario's, 115.842 uitgevoerde updates en 5.560 vastgelegde states. |
| Client/HTTP/canvas | 76 controles, 18.737 echte HTTP-verzoeken, 34 PNG-assets, 140 canvasbeelden en 390 afzonderlijk geregistreerde audiopreviewverzoeken. |

De [frontreceipt](../build/pwrgoal/front-ball/validation.json),
[officialreceipt](../build/pwrgoal/official-contact/validation.json),
[M16-hostreceipt](../build/pwrgoal/m16-host/validation.json),
[native receipt](../build/pwrgoal/native-preview/validation.json),
[team-oracle](../build/pwrgoal/team-host/validation.json) en
[clientreceipt](../build/pwrgoal/native-preview/client-validation.json)
leggen bronnen, invoer, hashes en beperkingen vast. Native scenario's tellen
niet nog eens mee als oorspronkelijke-instructiegevallen. Eerder bewezen
modules behouden hun eigen receipts; een uitbreiding wordt niet voorgesteld
als een nieuwe uitvoering van alle oude tests.

De client voert de werkelijke JavaScript uit met een DOM-eventharnas,
native canvas en de echte HTTP/C-server. De [canvasreview](../build/pwrgoal/native-preview/canvas-review.json)
legt directe inspectie van **24 nieuwe of gewijzigde M16-beelden** vast.
**116 eerdere beoordelingen** worden uitsluitend behouden wanneer de
volledige PNG-SHA-256 exact gelijk is aan het gearchiveerde M15-beeld.
Het [contactoverzicht](../build/pwrgoal/native-preview/canvas-contact-sheet.html)
maakt alle 140 beelden inspecteerbaar. Dit is geen volledige browser-engine-
test of vergelijking met gehele oorspronkelijke F3-frames.

De M16-hostsuite controleert iedere nieuwe update op ontbrekende assets,
claim-/vrijgavetiming, echte callerreturn, callbackregistratie en afzonderlijke
body-/schaduwankers. Batchgrootte 1 en 8 geeft dezelfde persistente JSON,
128 KiB RAM, 3 MiB video en publieke contexts. Alleen de per-API geaggregeerde
geluidseventlijst wordt bij die persistentievergelijking afzonderlijk
behandeld; relevante geluidsmomenten zijn per update gecontroleerd.

Gerichte reproductie gebruikt de reeds ingerichte omgeving:

```sh
python3 scripts/validate_front_ball.py \
  --capture captures/front-ball-standing-attract-m16-002 \
  --capture captures/front-ball-jump-gameplay-m16-001 \
  --capture captures/front-ball-standing-shot-m16-001
python3 scripts/validate_m16_host.py
```

De bredere scripts `validate_native_preview.py`, `validate_team_host.py` en
het clientharnas hebben afzonderlijke doelen en receipts; zij zijn geen
verplichte herhaling voor iedere kleine verandering. Voor M16 zijn geen
nieuwe schone installatie- of volledige archive-restoretests uitgevoerd.
De historische installatie-/herstelbewijzen blijven afzonderlijk bewaard.
De eerstvolgende concrete analyse staat in [next-scorer-context.md](next-scorer-context.md)
en [next-steps.md](next-steps.md).
