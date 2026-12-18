# AEM: van gebeurtenis naar afspeelopdracht en fysieke stemmen

**Stand 15 december 2026.** De gedeelde speler is geïmplementeerd op de
audiobranch, onafhankelijk van FSM en Timeline. De metingen van de
uitgangssituatie hieronder betreffen de vorige speler.

De AEM kiest *welke* uitvoering mag starten. Een sample of partituur bepaalt
*wat* er klinkt. Eén fysieke uitvoerder beheert alle 32 stemmen en beide
registerbanken via MUSIC, ook voor directe aanroepers. LIVE is geen tweede
pad voor deze speler. De APU kent geen logische kanalen of muziekbegrippen.

## Wat de cart schrijft

De Timeline publiceert het begin van de strafschoppresentatie en het moment
waarop het bord wordt omgeroepen. De wedstrijd beslist over de poging, niet
over de muziekkeuze. Deze twee events bereiken de AEM al via de gewone
EventEmitter zodra de cart de AEM betrekt. Geen extra FSM-listeners.

```yaml
channels:
  music: { max_playbacks: 1 }
  sfx: { max_playbacks: 8 }
  voice: { max_playbacks: 1 }

events:
  penalty_music:
    channel: music
    rules:
      - go: { audio: { $asset: audio:penalty } }
  penalty_voice:
    channel: voice
    rules:
      - go: { audio: { $asset: audio:penalty_call } }
```

Houd één audiocatalogus en één actie. Het vervangen van een partituur door
een opname onder dezelfde naam verandert geen event, regel of transitie.
`rom_audio` is nu een BLua-struct, geen assetprefix. `go.sequence` betekent al
een reeks acties, geen muziekpartituur.

De namen en aantallen zijn cartdata. Het maximum telt ook een stille maat.
De bestaande prioriteits-, wachtrij- en onderbrekingsregels gelden bij volle
bezetting. De uitgaande helft van een overgang mag tijdelijk naast de
vervanger bestaan. Reserveer die overgangsruimte alleen voor geconfigureerde
overgangen, niet als tweede muziekkanaal of extra fysieke stemmen. Bij een
nieuwe vervanging geen onbegrensde keten van uitgaande partijen.

## Uitgangssituatie vóór deze migratie

De paden onder `carts/2026` verwijzen naar de cartbranch, niet naar master.

* [Compiler](../cartlib/aem/compiler.lua): `compile_event` koppelt sfx, music
  en ui aan slots; `compile_play` en `compile_transition` lezen direct een
  sampledescriptor. Ook de stinger en het startpunt voor een lus zijn gekoppeld.
* [AEM](../cartlib/aem.lua): actieve bron, prioriteit, queue en eindactie zijn
  slotgebonden. Het bronadres identificeert de inhoud, maar niet twee gelijktijdige
  uitvoeringen ervan. De IRQ leest END_TAG van 0, 2, 4 en 6 en bevestigt het
  hele END-masker. Een tweede onafhankelijke END-consument zou meldingen missen.
* [APU-helper](../cartlib/apu.lua): `route * 2` kiest de eerste stem.
  Mono beëindigt de buurman. De registerbank en tag worden per route gekozen.
  Niets daarvan is een eigenschap van de 32 oscillatoren.
* `carts/2026/audio/mixer.lua`: vrije stem eerst, anders een
  uitklinkende stem, daarna lagere of gelijke prioriteit en binnen dezelfde
  rang de oudste. Herbruikbaar: eigenaarsmasker, stemadministratie, selectie.
  Niet overnemen: bank 0 voor alle noten, 29761 Hz, zesvoudige gain, vaste
  2205-sample fade en rolprioriteiten als generieke standaard. `sound.play`
  reserveert nu al stemmen voor latere inzetten; cue 0x95 heeft een echo na
  5512 samples. Het eigendom per cue groepeert ook herhaalde uitvoeringen.
* `carts/2026/game/music_player.lua`: absolute sampleposities,
  restoverdracht bij lusherhaling, gelijke tijden in bronvolgorde en voorgeprogrammeerde
  volumecurven zijn generiek. Einde van de notenlijst is niet einde van het geluid.
  De vierde nootwaarde is stereo-instelling bij muziek maar gain bij
  `game/sound.lua`. Normaliseer dat bij productie.
  De vier tribunes (`game/stands.lua`) zijn onafhankelijk bestuurbare
  partijen. Het profiel van de balzone en de CHEERS-keuze blijven cartbeleid;
  periodieke inzetten en E9 horen bij de audiobron, niet bij een tweede transport.

## Meetstanden en uitgangsproeven

Onderzoek op master `26755683a`, cart `cab6cb47f`; zelfstandige branch vanaf
`f61dc8b67`. AEM, APU-helper, de audioapparaten in TS/C++ en de ROM-documentlinker
zijn op deze uitgangsstanden gelijk. Geen versie-eisen. De oorspronkelijke
20 APU-tests en acht aanvullende BLua-programma's liepen op O0 en O3,
in TypeScript en op de native machine, nog vóór de hardwarewijziging.

| Proef op de huidige APU | Waarneming in TS en C++ |
|---|---|
| Stem 0 bank 0 en 19 bank 1 tegelijk aan, daarna samen pauzeren | ACTIVE en PAUSED beide 0x80001, gelijke positie. Aangrenzende stemmen zijn niet vereist. |
| KILL en ON op dezelfde stem en edge | Inactief zonder END. De volgorde van de losse writes lost dit niet op. |
| LIVE KILL op +10, MUSIC ON al geschreven voor +40 | Uit op +20, weer aan op +50. Een eerdere KILL annuleert geen toekomstige opdracht. |
| Fade van drie samples tijdens pauze | Geen END zolang gepauzeerd; na hervatten END met de verwachte tag. |
| Bank hergebruiken na START-fractie 2048, zonder en met nieuwe write | POS_FRAC is respectievelijk 32768 en 0. Ook een gehele PCM-start vereist de juiste fractiewaarde. |
| Lus met MARK op het luspunt | MARK gezet, ACTIVE blijft staan, END blijft uit. |
| Twee natuurlijke eindes op één stem vóór bevestiging | END_SEQ stijgt tweemaal, één END-bit, alleen de laatste tag beschikbaar. |

Zie [opdrachtverwerking TS](../machine/ts/machine/devices/audio/command_fifo.ts)
en [C++](../machine/cpp/machine/devices/audio/command_fifo.h), en de
publicatie in beide `output`-implementaties. De twee FIFO's zijn tijdgeordende
rijen, geen zoekbare agenda. Per sample maximaal 48 MUSIC- en 16 LIVE-records
uit respectievelijk 256 en 32 plaatsen. Dezelfde actie combineert bits.

**2026, geïsoleerde O3-proef via native Libretro, zonder wedstrijd of tekening.**
Start `music.band` op de sampleklok. Verwerk per VBlank eerst `mixer.update`,
dan `music.band.update` met dezelfde horizon van 900 samples. Lees de lengte
van MUSIC na elke update en vergelijk LATE_COUNT en DROP_COUNT over het venster.
Eerst de winstkaart (419169 samples), stop, dan strafschoppen (1254400 samples).
Hostuitvoer uit; geen PCM-vergelijking of Mini-meting.

| Bron | Meeste inzetten op één tijdstip | Hoogste waargenomen MUSIC-bezetting | Late / verloren records |
|---|---:|---:|---:|
| Winstkaart | 19 op 282413 | 255/256 | 0 / 0 |
| Strafschoppen | 7, voor het eerst op 588701 | 196/256 | 0 / 0 |

De winstkaartgroep kost nu 19 × 15 = 285 writes. De update die de groep
opnam begon 353 samples vóór het bedoelde tijdstip en de meting na de update
lag 3 samples erna. De schrijver spreidt starts al met `next_edge` en wacht
op FIFO-ruimte. Nul te late records zegt dus niet dat de oorspronkelijke
inzetten op hetzelfde sample begonnen. Dit is geen meting van hoorbare
polyfonie. SHA-256-prefixen: probe-ROM 386687a50deef319, BIOS a6dd86fb783aa163,
core dcae1e6249d7d82f, host dad98f60f1569c62.

## Eigenaarschap bij de migratie

1. **Bron.** Eén gelinkte, onveranderlijke audioreferentie met gedeelde
   metadata en een getypeerde verwijzing naar samplevlakken of een partituur.
   Laat de audiocompiler het afspeelpad eenmaal selecteren, ook voor stingers
   en lussen. Geen stringdetectie tijdens spelen en geen generieke callback.
   De offline sequencecompiler produceert getypeerde ROM-data; de guest volgt
   cursors, niet een gekopieerde tabel per noot. De cart extraheert instrumenten
   en arrangementen. Houd golfdata gedeeld: de huidige bank bevat 854 patches,
   waarvan 415 met fracties, en 1.638.925 bytes golfdata.
2. **Kanaal.** De AEM beslist over toelating, concurrency, wachten, vervangen,
   overgang en eindactie. Een maximum aan gelijktijdige playbacks is géén
   aantal gereserveerde stemmen. Dimensioneer ook stille playbacks en queues;
   een partij in een rust kan nul stemmen bezitten en toch doorlopen.
3. **Playback.** Eén identiteit per geaccepteerde uitvoering. Een sample kan
   direct één mono- of stereogroep starten, zonder kunstmatige partituur.
   Een sequence houdt een ROM-cursor, tijdsbasis, rest en eventuele curve bij.
   Pauzeren bevriest ook toekomstige noten en gates; hervatten verschuift de
   tijdsbasis. Een nieuwe noot tijdens een fade neemt het actuele niveau over.
4. **Toewijzing.** Eén pool voor alle 32 stemmen. Kies slachtoffers pas als
   de inzet wordt ingepland, niet bij het lezen van een verre echo. Kies
   links én rechts vóór toekenning, start samen en onderbreek samen. Eén
   gestolen instrumentnoot beëindigt niet de rest van een muziekstuk.
   Vervanging van een sample onderbreekt diens playback, zonder natuurlijke
   eindactie. Bij een geweigerde stereogroep blijft geen halve start achter.
5. **Einde.** Natuurlijke voltooiing vereist een uitgeputte bron, geen
   toekomstige inzetten en geen resterende stemmen inclusief release.
   Houd `stop.on_finished` gescheiden van de eindactie van het gestopte
   stuk; `pietious` gebruikt dit voor verhalen.

## Opdrachtplanning zonder tweede FIFO

Een partituur blijft op ROM. De software kiest de eerstvolgende inzet over
alle afspeelcursors, gate-tijden en volumecurven. Verwerk gelijke tijden in
bronvolgorde. Materiaal buiten het venster blijft daar staan; een echo op
+5512 vraagt nu geen stem, registerkopie of opdracht. Per fysieke stem is er
hoogstens één actieve bank plus één te vullen andere bank. Een nieuwe inzet op
dezelfde oscillator vereist dat de vorige bankwisseling gepubliceerd is.

1. **Voorbereiden.** Bepaal de groep, reserveer alle leden en schrijf de
   inactieve banken vóór de inzet. Tel de echte recordkosten per rij en per
   sample. FREE begrenst de rij, 48/16 begrenst één edge. Is de volgende
   groep nog niet aan de beurt, bewaar de cursor en gebruik ALARM. LOW is
   een drempelovergang, niet het signaal dat iedere aanvraag nu past.
2. **Starten.** Eén ON-masker per gebruikte bank, op dezelfde tijd. Houd de
   benodigde plaatsen voor beide maskers vrij. Geen opeenvolgende ON per
   noot. Een bank voorbereiden geeft nog geen toestemming om haar te laten
   klinken. LIVE kan naast MUSIC werken, maar de deadlines en eigenaars
   blijven bij dezelfde uitvoerder. Geen interrupts die een tweede schrijver
   midden in TIME/DEST/DATA starten.
3. **Onderbreken.** Trek de toestemming voor volgende inzetten direct in.
   Een reeds gepushte ON is onomkeerbaar. Plan de stop op de eerstvolgende
   programmeerbare edge na eerder ingediend werk voor die stem; gebruik
   geen globale PURGE. Laat geen nieuwe eigenaar toe vóór publicatie. Een
   oude KILL en een nieuwe ON mogen ook niet bij vertraging op één edge
   terechtkomen. Bij directe verdringing na publicatie kan ON zelf vervangen;
   daarvoor is geen KILL nodig. Stop tijdens pauze met KILL, niet via een
   fade die dan niet loopt.
4. **Vrijgeven.** De enige schrijver kent per rij het aantal geaccepteerde
   pushes. Zonder DROP of PURGE is de gepubliceerde prefix
   `ingediend − (COUNT & 0xffff)`. Onthoud per betrokken stem de volgpositie
   van de laatste write in elke gebruikte rij, inclusief gedeelde maskers.
   Lees eerst beide tellers en dan ACTIVE, buiten een schrijfgroep. Vergelijk
   verschillen modulair en verwijder een gepasseerde grens direct. Dan kan
   een lang aangehouden noot geen oude teller vasthouden. Niet de hele FIFO
   hoeft leeg te zijn. Dit is een grens per stem, geen kopie van de records.
5. **Voltooien.** Na publicatie van alle relevante opdrachten geeft ACTIVE
   aan of een stem nog klinkt of gepauzeerd is. Doorlopende release telt mee.
   END is een melding, geen lijst. Ook een inzet die tussen twee lezingen al
   eindigde is zo af te handelen. Een gewiste of gestolen inzet mag geen
   natuurlijke eindactie veroorzaken. Handel callbacks pas buiten de fysieke
   uitvoering af, na loskoppeling van de oude playback. Een bron met een
   volgende inzet blijft actief, ook als het stemmenmasker nul is.
   `sync: loop` is de lusgrens, niet END van een oneindige bron. MARK meldt
   achteraf; gebruik de partituurpositie voor een vooraf bekende grens.

In de [native publicatieproef](../tests/cpp/audio_controller_test.cpp) lag
ON voor stem 31 op plaats 49. De tijd was verstreken maar ACTIVE nog nul:
COUNT bevatte ON nog. Bij de volgende publicatie verschenen de afname en
ACTIVE samen. Na de KILL werd de stem inactief zonder END terwijl een
onverwante opdracht in de rij bleef staan. Dit bewijst de hardware-eigenschap,
nog niet het beheer van de tellers door cartlib.

## Belastingsproef en tijdvenster

In de [BLua-proef](../tests/machine/apu.test.ts) op `fdcd481d2` draait een
oude toon op stem 0. Twee eenmalige ALARM-interrupts, 128 en 64 samples vóór
de inzet, laden elk 16 × 14 registerwoorden, drie patches per MUSIC-edge.
De tweede groep inclusief beide ON-maskers kost 226 van 256 plaatsen. LIVE
verdubbelt ondertussen de oude toon. PCM laat eerst de ongestoorde oude toon,
dan het nieuwe niveau en op het bedoelde sample beide helften van het akkoord
horen. Alle 32 stemmen eindigen samen; geen LATE of DROP. Eén onbegrensde
schrijflus voor dezelfde 448 woorden verloor bij de eerste proef **wel**
records. Een snelle producent is geen capaciteitsgarantie.

**Native 2026, O3, piek op 282413.** Aanvullende lokale Libretro-proeven op
dezelfde BIOS/core/host als hierboven. Geen wijzigingen in de cartbron.
Zelfde muziek en VBlank-aanroep tot de piek. In de gemengde proef: fluit
0x22, spraak 0x0b, inzet van applaus 0x3d (patch 56, gain 105) en een
aangevraagde volumecurve vanaf piek−2400. Het applaus wordt bewust op de
piek aangeboden, niet via een hele gespeelde wedstrijd. Afwijking is de
laatste geprogrammeerde muzikale start min de bedoelde start, **niet**
de terugkeer van de CPU. Bezetting is een waargenomen waarde, geen continue
hardwaremeting.

| Proef | MUSIC bij piekgroep | Laatste ON t.o.v. doel | LATE / DROP |
|---|---:|---:|---:|
| Bestaande speler, alleen muziek | 255 | +67 | 0 / 0 |
| Bestaande speler, gemengd | 255 | +68 | 0 / 0 |
| Woorden 13, 19, 20 vooraf, alleen muziek | 228 | +18 | 0 / 0 |
| Idem, gemengd | 252 | +19 | 0 / 0 |
| Inactieve bank en gedeelde ON, gemengd, ALARM op −128 | 126 | 0 | 0 / 0 |
| Idem, ALARM op −64 | 126 | 0 | 0 / 0 |

De eerste vier bezettingen zijn direct na de update gelezen. Bij de alarmproeven
geldt het maximum van de metingen na de patches en de ON; vóór de piekgroep
was in dat fragment bij een andere update al 225 gezien. In beide alarmproeven
bleef de gewone vroege aanlevering voor de rest van de muziek bestaan.
Alleen voor de piek wekte ALARM de producent. Bij −128 begon de software op
−127, sloot de ON-groep op −99 en programmeerde de laatste patch voor −91.
Bij −64 waren deze tijden −63, −35 en −27. De 19 muziekbits plus het
applausbit waren in beide gevallen actief op +3.
De korte registervoorloop was 8 samples in plaats van 64. Dit is een
opdracht- en statusmeting, geen PCM-vergelijking van de muziek.
ROM-hashprefixen: `9d4bf1c9bee6d414`, `05cdcdede28d6a2c`, `69da1d3e0d19d13e`,
`7d2b7e631902467e`.

De drie verplaatste woorden sparen hier 57 writes per groep na 96 initiële
writes voor één bank van 32 stemmen. Alleen in deze proef zijn sustain,
29761 Hz en releaseduur constant. Niet naar een algemeen registercachemodel
vertalen. De alarmproeven behouden alle 14 parameters en sparen 18 van de
19 muzikale startwrites. De winst komt vooral van **wanneer** er geschreven
wordt. Geen grotere FIFO, annuleerbare records of ROM-laadopdracht nodig
voor deze proeven.

Voor de gezamenlijke speler is **128 samples voorbereiding, maximaal 64
samples vooruit voor ON** het eerste te toetsen budget (2,90 en 1,45 ms
bij 44,1 kHz). Geen vaste pollingfrequentie: wek op basis van de volgende
deadline. Bij de geïsoleerde arcadeproef was de langste gemeten afstand
tussen twee VBlank-updates 749 samples. Een frame-update alleen kan dit
budget dus niet leveren. Meet nog IRQ-uitstel tijdens gameplay, DMA en
overlappende partijen. Het venster is geen garantie voor invoer- of hostlatency.

## Waarom één uitbreiding van de APU

De [PlayStation-SPU](https://github.com/psx-spx/psx-spx.github.io/blob/stable/docs/soundprocessingunitspu.md)
heeft gegroepeerde key-on en een langzame volumeregeling naast ADSR;
de [Saturn-SCSP](https://antime.kapsi.fi/sega/files/ST-077-R2-052594.pdf#page=47)
kent een gezamenlijk uitvoermoment voor 32 slots. BMSX heeft de gegroepeerde
start al. Met de vroegere gain-slew bereikte de kleinste niet-nulle stap bij
Q12-unity het doel al na 4096 samples (92,9 ms). De instrumentaanzet opofferen voor een
lange fade is geen oplossing voor bestaande stemmen of een inzet halverwege.

Op `71b1a978c` gebruikt [RAMP](apu-synthesis-and-effects.md) dezelfde
duur, deler en foutaccumulator als FADE. Eén extra actiemasker en één modebit
per stem. Geen nieuwe klok of per-sample Lua. Bij een lineaire overgang
is het uitgangsniveau van elke stem kanaalgain × playbackgain × stemgain.
Programmeer FADE voor de uitgaande stemmen en ON met RAMP naar het gewenste
niveau voor de inkomende. Later invallende noten beginnen op het niveau
van dat moment met de resterende duur. Dit reserveert geen fysieke stemmen.
Bij stemdruk blijft de toewijzer individuele noten kiezen.

De PCM-proef controleert links de dalende en rechts de stijgende bijdrage
op alle 11.025 stappen van 250 ms en het eindpunt. Alleen de oude stem
eindigt. Ook getest: pauze, live herbestemming, nul als blijvend doel,
tekenwisseling, herstart, breedte van de native blokmixer en savestates.
De AEM gebruikt dit nu bij `crossfade_ms`.

Gevalideerd op `71b1a978c` (inclusief tests van `fdcd481d2`):

* `npm test -- tests/machine/apu.test.ts tests/machine/runtime_save_state_codec.test.ts`
  (38); BLua-programma's op O0/O3, inclusief vergelijking met de native machine.
* Via `npm run test:exec`: typecheck en CTest voor
  `bmsx_{audio_controller,runtime_save_state_codec,cpu_save_state_replay,libretro_save_state}_tests` (4).
* `npm test -- runtime-replay`: TS/C++ en host/libretro terugspoelen en pauzeren.
  Dit is geen fysieke Mini-meting of uitvoering van de nieuwe AEM.

### Controle van het hardwarecontract

De oude gain-slew naast RAMP is vervallen. Alleen de pitch gebruikt woord 8.
De twee maskers hebben wel verschillende gevolgen: FADE maakt een stem vrij,
RAMP naar nul laat haar doorlopen. Ze delen één teller en één berekening;
het verschil is niet af te leiden uit de eindgain. Een nieuwe inzet heeft
geen GAIN_TARGET of FADE_N nodig als ze geen beweging begint.

In beide backends bepaalt `output` de eerstvolgende grens (opdracht, alarm,
transfer of stemgrens), `voice` de stap en `voice_block` de blokmix. Stilte
zonder effectstaart schrijft het vereiste aantal DAC-paren zonder tussentijdse
apparaatupdates. De laatste bijdrage blijft ook dan in de DAC-latch. Een
doorlopende ramp mag in een blok eindigen; een stoppende fade publiceert END
via de laatste losse bijdrage. Het mixniveau wordt binnen het blok alleen
opnieuw berekend als de gain daadwerkelijk verandert.

Twee verschillen volgen uit de getalrepresentatie. C++ kan de getekende
STEP direct met de ongetekende bronfrequentie vermenigvuldigen in i64.
TS splitst eerst Hz = q × 44100 + r. Beide producten met STEP blijven onder
2⁴⁸ en hebben hetzelfde teken, dus ook bij achteruit spelen blijven quotiënt
en rest exact. De C++-blokmixer selecteert i32 of i64 op de eindniveaus;
de TS-sommen zijn al breed. Geen simulatie van een deler of interne chipcycli.

## Uitvoering en bewijs

* Een kanaal heeft een naam, `max_playbacks` en optioneel een Q12-`gain`
  (4096 is één). `fade`, `pause` en `resume` hebben een `channel`; `stop` gebruikt
  zonder eigen kanaal het kanaal van het samengestelde event. Een
  `music_transition` vervangt de primaire playback. Een extra uitgaande
  playback bestaat alleen voor kanalen met crossfades.
* Een `.score` is JSON met `waves` en `instruments` (bin-assetnamen),
  `hz`, `priority`, `release` in samples en `notes` als tuples
  [tijd, patchindex, gate, gain Q12, stereoniveaus]. Nul gate betekent
  uitspelen tot het einde van de bron. Optioneel: `loop` als [periode,
  rest, deler] en `fade` als [tijd, gain Q12]-punten. Alle tijden zijn
  stereo-uitvoerframes. De rompacker sorteert noten stabiel. Het ROM bevat
  alleen de woorden, geen JSON-parser of kopie van golfdata per partituur.
* `aem.play`, `aem.stop` (optionele duur in samples) en `aem.gain` gebruiken
  dezelfde speler als de events. `aem.fade` start de gecomponeerde curve
  van een partituur. Het framepad levert eindacties af na loskoppeling.
  De ALARM-interrupt levert inzetten, gates en curvepunten, geen game-events.
  De gemeten voorbereiding op −64 is de gekozen voorloop; patchgroepen
  krijgen minimaal acht samples. Het is geen latencygarantie bij overbelasting.
* De [AEM-proeven](../carts/cartlib_test/tests/aem_assert.lua) draaien als
  cartlib-test in de testcart en lezen alleen APU-registers: rust houdt de
  uitvoering vast, eindactie bereikt de oorspronkelijke zender, identieke
  stereo-uitvoeringen en verdringing van twee van 32 noten, stop tijdens
  pauze, pauze en hervatten, lussynchronisatie, crossfade en curve. Alle
  proeven controleren ook LATE en DROP. Of de APU de opdrachten goed laat
  klinken is een machinetest, geen AEM-test. Studio maakt een benoemd kanaal
  en formatteert transportacties.
* De cartproeven voor `2025`, `nemesis_s`, `pietious`, `starcatch` en
  `apu_manual` gebruiken geen vaste stemmenroute. De integratie van de
  afzonderlijke cartbranch `2026` en de kosten op de fysieke Mini zijn
  geen onderdeel van deze generieke metingen.
