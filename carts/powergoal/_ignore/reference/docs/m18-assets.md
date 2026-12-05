# M18: oorspronkelijke beelden voor `16142` en `fe08`

De nieuwe export voegt **32 originele composietbeelden en 192 renderrecords**
toe. Alle **23.816 bestaande records en 25 bestaande atlas-PNG's** zijn exact
behouden. Het complete atlasregister bevat daarna 4.433 beeld-ID's en 24.008
renderrecords. Dit is een afzonderlijke, kleine exportstap; een complete
assetherbouw is niet nodig wanneer de bestaande M17-atlas aanwezig is.

## Reproduceren uit de ROM

```sh
python3 -m powergoal.m18_animations
node scripts/review_m18_assets.cjs
```

De eerste opdracht gebruikt `build/pwrgoal/regions/maincpu.bin`, de al
uitgelezen sprite-indices, de vaste palette-opname
`captures/walk-controlled-001/frame-002580-palette.bin` en de bestaande
`ai-animations/atlases/atlases.json`. De ROM-hash wordt expliciet gecontroleerd.
Er verschijnen zes kleine atlaspagina's onder `ai-animations/atlases/m18-assets/`
en metadata, een gallery en controleverslagen onder `build/pwrgoal/m18-assets/`.
De grote gegenereerde assetboom hoeft niet in het overdrachtspakket.

| Oorspronkelijke route | ROM-basistabel | Geëxporteerde composieten | Beeldkeuze |
|---|---|---|---|
| `16142`, bovenaanzicht | `1613a[0] = 09d6` | `09d6..09db` | Pose 0, 1, 2 plus facingoffset 0 of 3 |
| `16142`, gewone detaillering | `1613a[1/2] = 1271` | `1271..1276` | Dezelfde pose- en facingregel |
| `16142`, kleine projectieschaal | `1613a[3] = 18ea` | `18ea..18ef` | Dezelfde pose- en facingregel |
| FE08, eerste familie | `fd4e[0..2] = 0fcc` | `0fcc..0fd1` | Werkelijk gelezen pose 0, 1, 2 plus D5.word 0 of 3 |
| FE08, afsluiting via `feb6` | `fc56[0..2] = 161c` | `161c..1623` | Pose 0, 1, 2, 3 plus D5.word 0 of 4 |

Elke ID wordt voor de zes bestaande renderwoorden `0000`, `0003`, `0006`,
`8000`, `8003` en `8006` geëxporteerd. De twee lichaamsrichtingen bestaan
uit afzonderlijke ROM-poses. De hoge spiegelbit van het renderwoord werkt
daarnaast op de samengestelde pixels en het anker.

## Directe verbinding met de oorspronkelijke assembly

### Nabijheidsactie `16142`

[De oorspronkelijke body](../build/pwrgoal/m17-host/next-boundary-assembly/mame/016142-01619e.asm)
laadt A3=`1613a`, A4=`1619e`, A1=`161a8` en initialiseert D6 met MOVEQ 3.
De WORD-tabellen bevatten respectievelijk:

- bases `09d6, 1271, 1271, 18ea`;
- DBRA-begintellers `2, 3, 10, 2, ffff`;
- poses `0, 1, 2, 1, ffff`.

[Helper `17830`](../build/pwrgoal/m17-host/next-boundary-assembly/mame/017830-0178c8.asm)
gebruikt voor **ieder niet-nul volledig facing-WORD** een pose-offset van 3.
Dit is geen gewone tabel met acht richtingen. De teltabel bevat ruwe
DBRA-begintellers; de export maakt daarvan geen onbewezen tijdlijn.

[De beeldhelper `17188`](../build/pwrgoal/m17-host/next-boundary-assembly/mame/017188-0171e8.asm)
projecteert actor-X/Y via `4580` op de grond. De actorhoogte 1 die de body
opslaat is hier geen tekenhoogte. Na de oorspronkelijke uitsnedecontrole
selecteert LOD 0 de eerste base. Bij een niet-nul LOD en unsigned schaal
D0 kleiner dan `00020000` verdubbelt de helper de schaal en gebruikt hij
base-slot 3. Anders gebruikt hij de oorspronkelijke LOD als tabelindex.
Daarna volgen `4730`, het opslaan van projectie/sorteerwaarden en de
body-aanvraag aan `31a0`. Het renderwoord komt uit actor+20.

Deze route voegt geen afzonderlijke schaduw of overlay toe. De latere
`15510`-staart gebruikt bestaande idlebeelden. De C-koppeling staat in
[recovered_near_action.c](../logic/recovered_near_action.c); de assetexport
verandert geen contactlogica of tegenstanderstatus.

### FE08: getypeerde programmawoorden

[FE08 en zijn callbacks](../build/pwrgoal/m17-host/next-boundary-assembly/mame/00fe08-00fed6.asm)
kiezen via `fdf8` een van de vier LONG-pointers `fd80`, `fd9c`, `fdba` en
`fdd6`. Hun eerste WORD is de callbackteller. D6 wordt vervolgens volledig
geïnitialiseerd als programmacursor; de oorspronkelijke code wisselt die
met A0 via EXG. De relatieve WORD-offset wordt opgeteld bij **het adres van
dat WORD zelf**. A3 wijst naar de huidige pose, A4 naar de callback.

De export volgt dit kleine programma begrensd en bewaart per gelezen WORD
zijn adres, waarde, doel en rol. Daardoor worden callbackadressen en
besturingswoorden niet als beeld-ID behandeld. De bijzondere eindroute
via `fd7e` is bewust apart gehouden: de oorspronkelijke `8000 - 1` geeft
`7fff` met overflow, zodat BGT niet wordt genomen. Vervolgens leest de
code via de overlappende data het WORD `ffd2` op `fd82` en roept de inmiddels
geselecteerde callback `feb6` aan. Er bestaat daar geen extra posebeeld.

`fe9c` vraagt geluid `86` aan en verlaagt de teller. Bij nul leest hij de
relatieve callback `feb6` uit de programmacursor. `feb6` verwijdert zijn
retouradres van de stack, zet A3=`fc86`, de basistabel op `fc56`, A4=`fd40`
en springt naar de
[gedeelde tekenlus `fcd4`](../build/pwrgoal/m17-host/next-boundary-assembly/mame/00fcd4-00fd4e.asm).
`fd40` vraagt geluid `89` aan. De C-koppeling staat in
[recovered_goal_actor.c](../logic/recovered_goal_actor.c).

| Programma | Teller | Tekenmomenten eerste familie | Tekenmomenten afsluiting | Totaal |
|---|---:|---:|---:|---:|
| `fd80` | 10 | 168 | 79 | 247 |
| `fd9c` | 11 | 193 | 79 | 272 |
| `fdba` | 10 | 168 | 79 | 247 |
| `fdd6` | 13 | 191 | 79 | 270 |

Dit zijn de uit de getypeerde programma's afgeleide body-aanvragen, zonder
de voorafgaande benadering en afremming. De eerste duur wordt vóór de
eerste tekening verlaagd. De afsluiting heeft daarom 11, 4, 4 en 60
tekeningen voor de vier poses. Het assetverslag noemt deze interpretatie
uitdrukkelijk geen extra MC68020-uitvoeringsorakel.

Beide FE08-lussen tekenen exact één body. Het beeld is
`(WORD(basepointer + LOD*2) + WORD(A3) + D5.word) & ffff`, het renderwoord
is D5.high. De projectie loopt via `4580` en `4730`. Er is hier geen
extra hoogte, schaduw, overlay of contactoffset. Het `feb6`-pad verandert
een niet-nul richtingoffset in 4.

## Onafhankelijke pixel- en visuele controle

De JavaScript-review gebruikt een eigen structurele parser voor de vier
FE08-programma's. Hij verifieert de tabelrollen zonder de Python-parser
aan te roepen, decodeert de geschreven PNG's en voert de werkelijk
geleverde gallery-JavaScript uit met een native canvas.

Het resultaat omvat 192 exacte RGBA-crops, 96 pixel-voor-pixel spiegelparen,
60 geldige gallerykeuzen en alle bijbehorende lichaamsaanvragen. De
spiegelparen behouden hun verticale anker; de twee horizontale ankers
tellen op tot de beeldbreedte. Alle cellen blijven binnen hun marges en
boven hun labels. Er worden geen synthetische schaduwen aan de gallery
toegevoegd.

Alle tien contactbladen zijn op 5 december 2026 ook daadwerkelijk visueel
geïnspecteerd. De drie nabijheidsfamilies tonen hun verschillende
projecties, de FE08-families tonen alle voor-/achterposes en beide
spiegelingen. De lichaamsdelen en labels zijn volledig zichtbaar.
[visual-review.json](../build/pwrgoal/m18-assets/visual-review.json) bindt
precies deze geïnspecteerde PNG's aan hun hashes.

De gallery is een inventaris met oorspronkelijke composietankers. Zij
claimt geen volledige F3-schermweergave, bewegende wereldprojectie of
werkelijke afspeeltiming. De frontendcontrole gebruikt afzonderlijke
native checkpoints en de echte preview-renderfunctie; ook dat is geen
browser-engine- of originele-schermvergelijking.

## Gerichte frontendcontrole en geluidsselectie

```sh
node scripts/validate_m18_client.cjs
```

Deze controle gebruikt zes opgeslagen native momenten: de eerste
nabijheidspose, het laatste interval van die pose, de eerste volgende pose,
het begin van het FE08-programma, het begin van de afsluiting en haar laatste
tekening. Het werkelijk geleverde `preview/index.html` kiest de oorspronkelijke
atlas, crop, spiegelvariant en ankers. PNG-decoding wordt eerst afgewacht;
daarna wordt het bewijsframe opnieuw getekend. Voor alle zes momenten is
de tekenhoogte nul, zonder overlay of afzonderlijke schaduw. Bij de
nabijheidsactie blijft actorhoogte 1 aantoonbaar gescheiden van die
tekenhoogte.

De bestaande WAV-assets voor `6c`, `86` en `89` worden door de echte
`audition`-functie gekozen en als RIFF/WAVE gecontroleerd. De `86`- en
`89`-aanvragen komen uit voltooide native scorerintervallen. De `6c`-aanvraag
staat in `neutral-near-trace.json` onder `terminal_attempt.row` en ook in
de bijbehorende `neutral-at-boundary`-snapshot: tijdens poging 6.836 is het
geluid al aangevraagd voordat een latere dispatch stopt bij `cdf0`. De
teller blijft 6.835 voltooide updates. Het rapport bewaart dit als een
**onvoltooide native poging**, niet als een voltooid frame of een
natuurlijke MAME-opname.

[client-validation.json](../build/pwrgoal/m18-host/client-validation.json)
bevat de bron- en invoerhashes, zes PNG-identiteiten en geluidsverzoeken.
Dit is een DOM-harnas met een native canvas. Het bewijst geen browserlayout,
hoorbare mix of volledige F3-equivalentie. In de huidige veldweergave kan
de doelpuntbanner spelers bovenaan overlappen; de bestaande presentatie
is hier behouden.

## Kleine, volledige natuurlijke FE08-opname

Er is **één** begrensde poging uitgevoerd met het bestaande gewone
coin/start/knoppenrecept, zonder offset, maximaal 16.000 schermframes,
900 intervallen en 240 seconden. De oorspronkelijke FE08-route werd
zonder RAM-, ROM- of CPU-registerwijzigingen bereikt op framewoord
`117e` (4.478), actor `412fc8`, en eindigde op `f5f0` bij framewoord
`1379` (4.985). Er was geen tweede zoekpoging nodig. Voor `16142` is
geen natuurlijke opname geclaimd.

```sh
python3 scripts/capture_m18_scorer.py \
  --mame scripts/mame_headless.sh \
  --out captures/m18-fe08-natural-zero \
  --entry 0xfe08 --max-frame 16000 --timeout 240 \
  --updates 900 --input-offset 0
python3 scripts/compact_m18_capture.py \
  --capture captures/m18-fe08-natural-zero \
  --out captures/m18-fe08-compact
```

Gebruik voor een nieuwe opname een nieuwe uitvoermap. Het originele
captureverslag blijft ongewijzigd. De compacte map bevat negen bestanden,
samen **467.562 bytes**: het exacte begin- en eind-RAM, gedeeld RAM, het
invoerrecept, de bij de opname gebruikte recorderbron, provenance en een
verliesloos gzip van het volledige oorspronkelijke `run.json`.

De opname omvat 508 uitvoerintervallen: 507 eindigen bij yield `974`,
het laatste bij `f5f0`. Er zijn 1.016 chronologische BEFORE/AFTER-samples.
MAME voert na het eindverzoek nog de reeds ingeplande laatste
AFTER-snapshot uit; die registers en zes regio's stemmen exact overeen
met de afzonderlijke FINISHED-toestand. De eerste samples zijn op dezelfde
manier aan het volledige begin-RAM gekoppeld.

Alle **6.096 regiohashes** zijn na reconstructie gecontroleerd. De zes
regio's zijn actor, scorer, projectie, geluid, timers en gedeeld RAM. Een
regio begint met volledige hexbytes; volgende samples bevatten verliesloze
`[byteoffset, hex]`-patches ten opzichte van de vorige sample van diezelfde
regio. Tussen AFTER en de volgende BEFORE zijn daardoor de echte
schedulerwijzigingen binnen deze regio's zichtbaar. Dit is geen volledige
RAM-opname van ieder interval.

De werkelijk gekozen `fdba`-reeks heeft 168 tekenvoorbereidingen op `fe6a`
en 79 op `fce4`. Er zijn tien `fe9c`-callbacks met geluid `86`, één `feb6`
en één `fd40` met geluid `89` opgenomen. Het inkomende D6=`00000050` is
hier echt gemeten. Daarmee wordt de onbekende D6 van de oudere native
M17-fixture niet achteraf bekend verklaard.

De gzip is 183.118 bytes en decompressie geeft exact het oorspronkelijke
verslag van 1.371.617 bytes. De ruwe debuglog en het gegenereerde lange
debugscript zijn reproduceerbaar en worden niet in de kleine overdracht
opgenomen. Zie [provenance.json](../captures/m18-fe08-compact/provenance.json)
voor de exacte invoer-, bron- en toestandsidentiteiten.
