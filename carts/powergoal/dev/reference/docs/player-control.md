# Bestuurde veldspeler en gewone trap

`logic/recovered_player.c` voert nu één samenhangend oorspronkelijk spelerpad
uit: actieve lage invoer, richting kiezen, versnellen/afremmen, verplaatsen,
draaien, stilstand, een omkeeranimatie en Button1 voorbereiden, trappen en
uitzwaaien. Het pad gebruikt de afzonderlijk gereconstrueerde bal- en
geometriefuncties. De oorspronkelijke coroutine is vervangen door een kleine,
expliciete C-state. De native runtime hoeft daarvoor geen 68020-instructies
uit te voeren.

**22.521 vergelijkingen met originele instructies slagen**, waaronder **5.897
opeenvolgende yield-intervallen** van de spelercontroller. Eén onafhankelijke
MAME-capture bevestigt de daadwerkelijke menselijke spelerinput en een complete
richting/snelheid/verplaatsing-update. Dit verslag bewaart het afgebakende pad
van één al geselecteerde veldspeler. In M6 zijn daarnaast de oorspronkelijke
[spelerselectie](selection.md), [team-AI](ai.md) en
[pass-/grondschot-/omkeeracties](ai-actions.md) aangesloten op de
[proef met 22 spelers](team-host.md). Tackles, verdere lucht-/bonusacties en
de volledige wedstrijd behouden hun afzonderlijke grenzen.

## Bronnen en uitvoering

Alle adressen slaan op Power Goal 2.5O, 1994/11/03, met de aangeleverde ROM.
Het programma heeft SHA-256:

```text
3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
```

De validator controleert dit voordat hij code uitvoert. Het bewijs staat in:

- [`logic/recovered_player.c`](../logic/recovered_player.c) en de
  [publieke header](../logic/recovered_player.h): leesbare C en contracten.
- [Originele assembly naast deze C-code](../build/pwrgoal/rebuilt-assembly/index.html#powergoal_player_tick):
  de echte MAME-instructielijsten, bytebereiken, interne helpers, tabellen en
  gekoppelde validatie. De [kaartmethode](assembly-map.md) onderscheidt routine-
  en expliciete blokverbindingen.
- [`scripts/validate_player.py`](../scripts/validate_player.py): reproductie van
  de differentiële vergelijking met Unicorn 2.1.4 in MC68020-modus.
- [`build/pwrgoal/player-control/validation.json`](../build/pwrgoal/player-control/validation.json):
  aantallen, scenario's, write-events, grenzen en onafhankelijke capture.
- [`captures/player-control-001/evidence.json`](../captures/player-control-001/evidence.json):
  registers, bestandschecksums, frozen inputscenario en NVRAM-bron.
- [`captures/player-control-001/control.trace`](../captures/player-control-001/control.trace):
  daadwerkelijke MAME-disassembly van de controllerupdate.
- [`docs/ball-control.md`](ball-control.md) en
  [`docs/walk-animation.md`](walk-animation.md): afzonderlijke bal- en
  animatieonderdelen; zie de aanwezige subsystemdocumenten voor hun grenzen.

De C-code is geen overgenomen decompileruitvoer. Instructiegedrag, bytevolgorde,
modulo-aritmetiek, signed/unsigned-vergelijkingen en ROM-tabellen bepalen de
implementatie. De MAME-instructieregel voor de richtingstabel vermeldt
expliciet `D0.w*2`; een disassemblerweergave die de schaal weglaat, geeft hier
een verkeerde tabelinterpretatie.

## Codekaart

| Oorspronkelijk adres | Gereconstrueerd gedrag |
|---:|---|
| `0x2c1bc` | Vier bytes van het gekozen controllerrecord naar actor `+0x28` kopiëren |
| `0x14d14`, tabel `0x14cf4` | Actieve lage richtingsbits naar de oorspronkelijke hoek |
| `0x14c4c..0x14ca2`, helper `0x14ff8` | Starten, versnellen, bezitssnelheid, afremmen en Button3-snelheidseffect |
| `0x16f38`, `0x16f30` | Q14-verplaatsing, oorspronkelijke zichtbaarheidspoort en veld/doelgrenzen, gevolgd door draaien |
| `0x170b0` | Kijkrichting per update met acht hoekeenheden aanpassen |
| `0x14d2e`, `0x14e14..0x14ef0` | Button1-teller, vastzetten van de richting en voorbereidende animatie |
| `0x159d4`, `0x159ea`, `0x159f4` | Drie gewone trapsterktes kiezen |
| `0x15a54..0x15af6` | Bal voor de speler leggen, doelrichting bijstellen, curve kiezen, trap starten |
| `0x303ba` | Oorspronkelijke doelhoekcorrectie met geometriehelper `0x2bc3a` |
| `0x17322` | Animatiereeks met beweging en één oorspronkelijke yield per update |
| `0x15338..0x15440` | Omkeren in vier poses van elk drie updates |
| `0x15510`, `0x1556c`, `0x155cc` | Stilstandpose en twee afzonderlijke idle-tellers |

De selectiecode zet controller `+8` op de gekozen actor, actor `+0x6a` op het
controllerrecord en actor `+0x6e` op de controllerindex. **Niet iedere
bindingsroute zet actor byte `+1` bit7.** De vrije-balroutes via `0x2c1a8` en
`0x2c4de` kunnen koppelen en invoer kopiëren terwijl die bit niet wordt gezet.
De gewone buitenste dispatch gebruikt bit7 én matchstate nul om menselijke
uitvoering te kiezen. Een controllerpointer alleen bepaalt die route dus niet.

De selector is inmiddels gereconstrueerd en in M6 geïntegreerd, met 4.984
oorspronkelijke vergelijkingen en echte MAME-koppelingswissels. Zie
[selection.md](selection.md) voor de precieze single-/multiplayerpaden en
voorbereide kandidaatlijsten. De vier kleine oefeningen houden hun expliciet
gekozen records; de vijfde oefening voert de volledige oorspronkelijke selectie
voor beide teams uit.

## RAM-contract

De API ontvangt de volledige 128 KiB Work RAM als bytes, beginnend bij
oorspronkelijk adres `0x400000`. `actor_address` is het oorspronkelijke
32-bits adres, bijvoorbeeld `0x4123c8`. Er worden geen guestpointers naar
hostpointers gecast. Multibytevelden worden expliciet big-endian gelezen en
geschreven.

| Actoroffset | Vastgesteld gebruik in dit pad |
|---:|---|
| `+0`, `+1` | Vlaggen; byte1 bit6 bezit en bit7 kiest bij matchstate nul de menselijke route; byte0 bit5 gedurende de trapreeks |
| `+4`, `+6`, `+8`, `+0x0a` | Actuele bewegingssnelheid, X, Y, hoogte |
| `+0x22` | Veld dat bij bepaalde waarden een andere framefamilie kiest; betekenis niet volledig benoemd |
| `+0x28..0x2b` | Vorige input, huidige input, actieve lage indrukrand, loslaatrand |
| `+0x40`, `+0x42`, `+0x44` | Bewegingslimiet zonder/met bezit en oorspronkelijke minimumwaarde bij accelereren |
| `+0x58` | Animatiefase; bij omkeren de pose-index |
| `+0x5c`, `+0x5e` | Bewegingsrichting en kijkrichting |
| `+0x60..0x61` | Andere actietoestanden; hun niet-gereconstrueerde overgangen worden gemeld |
| `+0x62` | Teller die Button3-snelheidseffect verbruikt |
| `+0x66`, `+0x6a`, `+0x6e` | Teampointer, controllerpointer en controllerindex |
| `+0x70`, `+0x72` | Richting en afstand naar de bal; de host werkt deze via de originele geometrie bij |
| `+0x78`, `+0x80` | Index/afstand van de nabije tegenstander, in de teammodus bijgewerkt door de oorspronkelijke selector |
| `+0x88` | Bewegingssnelheid die de controller opbouwt |
| `+0x8a`, `+0x8c` | Eerst vastgezette traprichting; later verticale trapsterkte en horizontale trapsnelheid |
| `+0x90`, `+0x92`, `+0x94` | Lob-/trapcounters en vrijgave-/sterktebits; byte en word worden bewust onderscheiden |
| `+0x98`, `+0x9e` | Opgeslagen kijkrichting en voortgang van omkeren |
| `+0xa4` | Pose-offset van de trapreeksen |
| `+0xaa..0xad`, `+0xb0` | Stilstandfasen, tellers en selectie tussen stilstandfamilies |

Het record, de teampointer en alle gebruikte globale velden moeten geldig
zijn. Een niet-negatieve controllerindex moet binnen `0..3` liggen. De
trigonometrie komt uit de 256 signed Q14-woorden op ROM-adres `0x228a`; de
hoekentabel bevat de 513 bytes vanaf `0x2bcc2`. Een willekeurig leeg RAM-blok
is geen geldige wedstrijdstate. De native proef initialiseert daarom een
duidelijk afgebakende situatie vanuit een echte capture.

## Invoer, richting en beweging

De vier inputbytes hebben exact hetzelfde formaat als `recovered_input.h`.
De lage vier bits zijn de richtingen; Button1, Button2 en Button3 gebruiken
respectievelijk bit4, bit5 en bit6. Een ingedrukte knop heeft waarde nul.
Alleen voor de loslaatrand is een gezet bit de waargenomen gebeurtenis.

De richtingstabel behoudt ook de oorspronkelijke nulwaarden voor tegenstrijdige
combinaties. Bij geen richting blijven de bestaande bewegingsrichting en de
daaropvolgende afremming bestaan. Hoeken zijn oorspronkelijke modulo-256
eenheden, geen graden. De inputnaam Right kiest bijvoorbeeld `0x80`: in deze
wereldcoördinaten beweegt X dan negatief. De weergave bepaalt hoe die as op het
scherm verschijnt.

Zonder richtingsinput daalt een niet-nulle snelheid met twee. De oorspronkelijke
signed vergelijking met actor `+0x44` bepaalt wanneer nul wordt opgeslagen.
Met input wordt de juiste limiet uit `+0x40` of `+0x42` gebruikt. De speler
draait iedere update maximaal acht hoekeenheden naar de gekwantiseerde
bewegingsrichting. De exacte keuze bij een verschil van 180° blijft behouden.

Verplaatsing gebruikt signed 16-bit snelheid, originele Q14-cosinuswaarden en
dezelfde truncatie en 16-bit overflow als `0x2062`. De aansluitende grenzen
worden alleen toegepast als de oorspronkelijke camera/projectieberekening de
speler binnen haar controlevenster plaatst en de twee globale bypassvelden
nul zijn. `powergoal_move_field_player` leest hiervoor de camera-coëfficiënten
en schaalwaarden uit RAM. Het is geen nieuwe rechthoekige host-clamp.

## Eén native tick

```c
powergoal_player_events powergoal_player_tick(
    uint8_t ram[POWERGOAL_WORKRAM_BYTES],
    uint32_t actor_address,
    const powergoal_input_state *input,
    powergoal_player_state *state,
    const int16_t cosine_q14[256],
    const uint8_t atan_table[513]);
```

Een nulgeïnitialiseerde `state` betekent dat deze actor al in de normale
bestuurde toestand staat. De structuur is geen parser voor een willekeurige
opgeslagen 68020-coroutine. Iedere oproep kopieert eerst de vier inputbytes
en voert vervolgens één interval tot de oorspronkelijke yield uit. Het
native vervolgpunt bewaart fase, reeksindex en resterende teller in plaats
van een 68020-returnstack.

| Fase | Betekenis |
|---:|---|
| 0 | Normaal bewegen, afremmen of stilstaan |
| 1 | Button1-voorbereiding met vier poses |
| 2 | Voorbereiding voltooid; volgende update start de trap |
| 3 | Uitzwaaien met zes poses en oorspronkelijke beweging |
| 4 | Omkeren met vier poses |
| 5 | Een aangetroffen externe actietoestand is nog niet aangesloten |

De uitvoer bevat maximaal twee geluidscommando's, een eventueel visueel
effectverzoek, een expliciete externe entry en een tekenverzoek. Een
tekenverzoek geeft de ROM-basistabel, pose-offset, wereldpositie en
kijkrichting door. Het beschrijft de input van de renderer; perspectief,
zichtbaarheid, spritebuffer en hardware-tekenvolgorde zitten in een aparte
module. `render_table == 0` kiest de gewone loopanimatie. Bij trapreeksen en
omkeren gebruiken de originele tekenaanroepen de vóór de beweging geladen
positie; die positie wordt apart bewaard in `render_x/render_y`.

De functie integreert de bal niet automatisch. De geïsoleerde native host
roept input, speler, bijgewerkte balafstand/-richting, balupdate en traag
balcontact aan. Dat is een expliciete integratie van de teruggewonnen
onderdelen. De volledige oorspronkelijke scheduler van alle spelers en
wedstrijdevents wordt daarmee niet als bewezen equivalent aangemerkt. De
M6-teammodus heeft een afzonderlijk bewezen volgorde voor twee selectors,
twintig veldspelers, twee keepers en de bal; de [teamhost](team-host.md)
beschrijft die aansluiting en de nog ontbrekende algemene scheduler.

### Einddispatch bij veranderende selectie

De oorspronkelijke selector kan de menselijke vlag wijzigen terwijl een
trap- of omkeerreeks al loopt. M6 gebruikt daarom ook
`powergoal_player_tick_to_dispatch`, met dezelfde invoer-/eventstructuren.
Een voltooid grondschot stopt op `0x14ba8` vóór de spelerreset; een voltooide
menselijke omkeeractie stopt op `0x14bf0` vóór de buitenste hoogtereset en
dispatch. De host vervolgt die route in dezelfde update en toetst opnieuw de
werkelijke actorflags en matchstate. Hij dwingt een actor niet terug naar
menselijke uitvoering omdat die eerder geselecteerd was.

`powergoal_player_idle` begint precies op `0x14cd4` met facing en de
oorspronkelijke idle-tellers. Hij kopieert of decodeert geen knoppen. De publieke
helper `powergoal_player_launch_ground_shot` voert de gemeenschappelijke
launchbody `0x15a54` uit nadat de aanroeper al de oorspronkelijke
vrijgavevoorwaarden en parameterwoorden heeft vastgesteld. Zowel de
menselijke controller als de AI-acties gebruiken deze bewezen body.

De bestaande `powergoal_player_tick` behoudt het eerdere geïsoleerde contract.
De nieuwe ingangen worden afzonderlijk gecontroleerd in
[de actiesuite](../build/pwrgoal/ai-actions/validation.json): 128
grondschoteindgrenzen, 128 omkeereindgrenzen, 512 idle-ingangen en 774 directe
grondschotlaunches, naast de volledige actiecoroutines.

## Gewone Button1-trap

Met balbezit slaat de eerste ingedrukte Button1-update de bewegingsrichting
op. De oorspronkelijke teller op byte `+0x94` blijft daarna leidend. Loslaten
binnen het korte venster kiest direct de korte trap. Wanneer de teller boven
vijf komt, begint de vierposevoorbereiding. Deze heeft ROM-tellers
`[1, 1, 1, 2]`; vanwege de oorspronkelijke DBRA-volgorde zijn dat
**2, 2, 2 en 3 updates**, samen negen.

De voorbereiding eindigt automatisch. De daadwerkelijke trap volgt één tick
na de laatste voorbereidende yield, ook als Button1 nog steeds ingedrukt is.
Bij de geteste beginstate met eerste indruk op tick0 geldt: één, twee of vier
ingedrukte updates geven de korte trap op de loslaattick; vijf of meer geven
de voorbereide trap op tick14. De vastgelegde vrijgave-/sterktebits bepalen
de middelste of sterke variant. De vergelijking omvat ook een trap die de
omkeeranimatie onderbreekt en daarmee een andere oorspronkelijke returnstack
achterlaat.

| Variant | Horizontale snelheid | Verticale signed 16.16-bits |
|---|---:|---:|
| Kort, entry `0x159d4` | 60 | `0x00100000` |
| Middel, entry `0x159ea` | 62 | `0x00200000` |
| Sterk, entry `0x159f4` | 64 | `0x002e0000` |

De module noemt dit de ground-kick-familie om haar van de aparte Button2-lob
te onderscheiden. De gewone trap krijgt dus ook een verticale impuls; het is
geen uitsluitend over de grond rollende bal.

De bal wordt eerst 64 oorspronkelijke afstandseenheden voor de kijkrichting
geplaatst. Daarna gebruikt `0x303ba` de oorspronkelijke teamzijde,
doelgeometrie, hoekentabel en twee random-statebits voor de doelhoekcorrectie.
Het verschil tussen vastgezette kijkrichting en actuele inputrichting kiest
de curve. Het rechte pad gebruikt de common entry `0x2afb4`, die de bestaande
curve behoudt. De kromme paden schrijven respectievelijk `1` of `0xff`.

De speler vraagt vóór deze keuze altijd sound-ID `0x69`. Een kromme wrapper
vraagt vervolgens opnieuw `0x69`. De native events behouden beide verzoeken;
zij verwijderen geen oorspronkelijke dubbele gebeurtenis. Na vrijgave volgt
de zespose-uitzwaai met duur **3, 7, 5, 5, 5 en 5 updates**, samen dertig.
Het oorspronkelijke resetpad wist daarna actievelden en input en keert
terug naar de normale spelerbesturing.

## Animatiekeuze

| Familie | Basistabel in ROM | Poses / tijd |
|---|---:|---|
| Gewoon lopen | `0x156ca`, speciaal `0x156d2` | Snelheidsafhankelijke fase, afzonderlijk getest in de loopmodule |
| Voorbereiding | `0x159cc` | Vier poses, `2/2/2/3` updates |
| Uitzwaai | `0x159c4` | Zes poses, `3/7/5/5/5/5` updates |
| Omkeren | `0x15332` | Vier poses, telkens drie updates; opgeslagen kijkrichting `+0x98` |
| Vaste stilstand | `0x15500`, speciaal `0x15508` | Eén pose, geselecteerd door `+0xb0` en actor `+0x22` |
| Stilstandcyclus | `0x15564` | Twee poses, telkens negentien updates |
| Nabij-bal-stilstand | `0x155c4` | Drie poses, telkens zeventien updates |

De twee idle-timers verschillen wezenlijk: `+0xab` wordt op 18 herladen zonder
in diezelfde update te dalen, terwijl `+0xad` op 17 wordt herladen en wel
meteen daalt. De controller gebruikt de juiste aparte animaties en laat bij
stilstand niet de loopfase doorlopen. De atlas bevat de oorspronkelijke
richtingvarianten van deze families; de geïsoleerde proef kiest expliciet LOD2.

## Wat precies is vergeleken

| Testgroep | Gevallen |
|---|---:|
| Inputkopie | 256 |
| Richtingstabel | 256 |
| Kijkrichting en integer-randgevallen | 8.704 |
| Verplaatsing, camera-gate en grensgevallen | 2.688 |
| Snelheid, bezit, afremmen en snelheidsimpuls | 1.136 |
| Oorspronkelijke doelhoekcorrectie | 3.072 |
| Opeenvolgende controller-yield-intervallen | 5.897 |
| Stilstandselectie en byte/word-tellers | 512 |
| **Totaal** | **22.521** |

Na elk geval vergelijkt de validator alle 128 KiB RAM, met uitzondering van
128 bytes begrensde guest-stackruimte en het synthetische retouradres. Bij
de kleine helpers worden hun relevante retourwaarden ook vergeleken. Alle
**177.140 uitgevoerde schrijftoegangen** worden bovendien op hun volledige
bytespan gecontroleerd. Er zijn **nul onverwachte write-events**. Daardoor
blijft ook een extra schrijfactie die later zou worden teruggedraaid zichtbaar.

De kleine routines draaien met hun oorspronkelijke bytes. Voor de
controllerreeksen zijn zes expliciete grenzen nodig:

- De audiodispatcher `0x1886`: argument vastleggen, terugkeren.
- Effectallocatie `0x52be`: argumenten vastleggen, allocatie laten mislukken;
  native wordt hetzelfde verzoek als event teruggegeven.
- Renderers `0x17368`, `0x179d0`, `0x172e2`: argumenten vastleggen zonder
  hardware-/sprite-RAM bij te werken.
- Gewone renderer vanaf `0x15700`: één yield en return na de oorspronkelijke
  controller-timerprefix, zonder de afzonderlijke loopanimatie/hardwarelaag.
- Scheduler-yield `0x974`: vergelijkingspunt; daarna de oorspronkelijke
  returnstack hervatten zonder andere actors tussendoor uit te voeren.
- Callbackregistratie `0xb7e`: terugkeren zonder de onafhankelijke scheduler
  opnieuw op te bouwen.

De echte controller-, bewegings-, richtings-, charge-, vrijgave- en
baltrapinstructies worden in die reeksen niet vervangen. Alle teruggegeven
sound-, render- en effectargumenten worden met de originele oproepen
vergeleken. De tests bewijzen de afgebakende toestandsovergangen en hun
uitvoer; zij bewijzen geen volledige wedstrijd, hardware-renderer of audio-mix.

## Onafhankelijke MAME-waarneming

De capture gebruikt MAME 0.276, een bevroren selectiescenario en eigen
configuratie/NVRAM. Op frame2503 wordt gestopt en daarna een writewatch op het
inputveld van de daadwerkelijk gekozen P1-actor geplaatst. MAME meldt:

```text
PC=0x2c1bc: move.l (A0),0x28(A3)
A0=0x413c48  A3=0x4124c8
write 0xf7f7ff00 to 0x4124f0
```

Daarna loopt de echte controller van `0x14c44` tot `0x14ca6` met
`A2=0x4124c8`. X verandert van **−9 naar −24**, Y blijft **4268**, hoogte
blijft nul en snelheid stijgt van **13 naar 15**. De gereconstrueerde keten
geeft exact dezelfde volledige RAM-state buiten 26 bytes van de werkelijk
gebruikte stack-scratchruimte. SP blijft gelijk. Het debuglog, beide
RAM-images, de input-writewatch en de echte trace zijn behouden.

Het geselecteerde P1-actoradres is hier `0x4124c8`; de latere bestaande
frame2580-capture selecteert `0x4123c8`. Dit verschil is bewijs voor de
bestaande selector, geen reden om de controller hard op één spelersrecord
vast te zetten. De oorspronkelijke kleine proef koos bewust één record;
de M6-teamopstelling gebruikt inmiddels de echte selector en volgt dergelijke
wissels tijdens de uitvoering.

De eerste opgeslagen trace-instructie is `0x14d14`, na de aanroep op het
stopadres `0x14c44`. Het debuggerstopadres en de eerste trace-regel worden
daarom afzonderlijk vermeld in `evidence.json`.

## Opnieuw uitvoeren

Vanuit de projectmap:

```bash
python -m pip install -r requirements-analysis.txt
python scripts/validate_player.py \
  --program build/pwrgoal/regions/maincpu.bin \
  --output build/player-control-recheck.json
```

De validator compileert de C-bronnen tijdelijk met
`-std=c11 -O2 -Wall -Wextra -Werror`, laadt uitsluitend de bekende originele
programmahash en hergebruikt de opgenomen MAME-state voor de onafhankelijke
vergelijking. Vóór compilatie bewaart hij SHA-256 van de werkelijk door de
C-compiler gemelde projectafhankelijkheden, de validator en de provenancehelper.
Na alle tests wordt gecontroleerd dat deze bestanden ongewijzigd zijn gebleven.
De native runtime zelf gebruikt geen Unicorn of Capstone.

Een verse MAME-capture kan dezelfde bevroren invoer en debuggeropdrachten
hergebruiken. Gebruik een nieuwe lege map, kopieer `captures/nvram-seed-001`
als begin-NVRAM, gebruik `captures/player-control-001/scenario-resolved.lua`
als `PWRGOAL_SCENARIO`, en laat een Lua-autobootscript eerst
`mame/scenario.lua` en daarna `mame/trace_window.lua` laden. Zet
`PWRGOAL_TRACE_FRAME=2503`; `PWRGOAL_SCENARIO_DIR` en `PWRGOAL_TRACE_DIR`
wijzen naar de nieuwe map. Het behouden `probe.debug` bevat de watchpoint,
breakpoints, registerregels, RAM-saves en traceopdrachten. Gebruik Qt-debugger
in offscreen-modus met een eigen werkmap, zodat `debug.log` niet met andere
captures botst. Dit is de vastgelegde procedure; een eventuele nieuwe run
krijgt zijn eigen bewijsbestanden.

## Openstaande paden

Een `external_entry` maakt de grens van deze specifieke speler-API zichtbaar.
Een andere teruggewonnen module kan die grens inmiddels uitvoeren: M6 verbindt
bijvoorbeeld `0x50f0` met de oorspronkelijke nabijheids-/verdringingshelper en
de contactanimatierouter, en voert de acht bewezen AI-acties apart uit. De
volledige menselijke Button2-aanloop, tackles, harde contactacties en de
bijzondere passbonus zijn nog niet allemaal aangesloten. Een grens is pas
afgehandeld wanneer ook het oorspronkelijke actievervolg is uitgevoerd.

Het actuele teamvervolg bereikt luchtbalacties `0x32266` en `0x3225e` na de
zelfstandig gekozen pass. Die acties, overige keeperreacties, verdere
wedstrijdregels, de algemene scheduler/camera en supershots blijven concreet
vervolgwerk. De [selectie](selection.md), [AI](ai.md),
[actiemodule](ai-actions.md) en [teamhost](team-host.md) beschrijven wat al
geïntegreerd is en wat bij een oorspronkelijk adres stopt.
