# M19: keepersprong, overtredingspresentatie en compacte oorspronkelijke opname

M19 hergebruikt de bestaande oorspronkelijke beelden. Voor de ready-jump op
`0x1c7e6` ontbreken **geen** canonieke sprites: alle **217 benodigde
renderrecords** staan al in de keeperatlas. De nieuwe export legt hun ROM-
tabellen, offsets, laagvolgorde en begrensde presentatieclaims expliciet vast.
Zij schrijft geen bestaand atlasrecord of PNG opnieuw.

De gerichte herbouw is:

```bash
python3 -m powergoal.m19_animations
node scripts/review_m19_assets.cjs
```

Invoer: de gedecodeerde `maincpu.bin`, sprite-indices, de bestaande keeperatlas,
`captures/walk-controlled-001/frame-002580-palette.bin` en de bestaande
`audio-assets.json`/`sound-commands.json`. De ROM-hash is
`3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.
Alle gebruikte bron- en invoerhashes staan in de nieuwe rapporten; de
bijgeleverde bronherbouw maakt de grote afgeleide assets opnieuw uit de ROM.

## Beeldselectie en oorspronkelijke assembly

| Onderdeel | Oorspronkelijke tabel/helper | Beeld-ID's | Renderrecords |
|---|---|---|---:|
| Body, LOD0 | `21f34`, interpreter `228e2` | `1cf7..1d0e`, drie poses × acht richtingen | 24 × 4 = 96 |
| Body, LOD1 en alle overige selectors | `21f44`, interpreter `228e2` | `2006..201d`, drie poses × acht richtingen | 24 × 4 = 96 |
| Baloverlay | `226f2`, helper `22a2e` | `2329..2340`, drie bases × acht richtingen | 24 |
| Grondschaduw | queuehelper `3220` vanuit `1c80c` | `03d5` | 1 |

De vier bestaande keeper-renderwoorden zijn `0002`, `0005`, `0031` en `0032`.
Overlay en schaduw gebruiken renderwoord nul. LOD1 en LOD2 zijn echte
ROM-aliases van dezelfde tabel, geen later gekopieerde animaties. De exacte
CODE/DATA-ranges staan in de oorspronkelijke
[M18-grensexport](../build/pwrgoal/m18-host/next-boundary-assembly/scope.json)
en [tabellen](../build/pwrgoal/m18-host/next-boundary-assembly/tables.json).
De C-implementatie en instructievergelijking van de nieuwe body staan apart
van deze assetinventaris.

De drie tabelcountdowns zijn `1,1,40`: een gewone tabelcyclus tekent dus
`2,2,41` keer vóór een decrement/volgende pose. Dit is geen belofte dat de
hele keepercaller precies45 wedstrijdframes duurt. De oorspronkelijke
animatie-index en countdown, contactbranches en de counter24-tak bepalen
welke intervallen daadwerkelijk worden uitgevoerd. De baloverlay leest de
oude `actor.word58`, met een negatieve index begrensd tot nul, voordat
`228e2` de body-index bijwerkt; de richting komt uit `actor.wordEC`.

De nieuwe prefix leest hoogte uit `227e6 + signed(context.word12)*2`. De
24 gewone waarden lopen van69 naar432 en weer naar69. Counter24 leest
daadwerkelijk het volgende headerwoord op `22816`, waarde **14**, vóór de
latere eindtak. Dat woord wordt niet tot nul begrensd en niet als fictieve
terminator beschreven.

De oorspronkelijke tekenvolgorde is **grondschaduw → eventuele baloverlay →
body**. `1c7f8` projecteert de huidige actorXY afzonderlijk op de grond voor
de schaduw. Overlay en body gebruiken de bestaande projectiewoorden die
eerder door de actorfrontdoor zijn vastgelegd. De nieuwe actorhoogte mag die
gecachete hardwareprojectie niet achteraf vervangen. De native preview
gebruikt daarnaast expliciete wereldcoördinaten/hoogtemetadata voor haar
vaste veldprojectie; dat is een eigen presentatieadapter, geen bewijs dat
haar schermpixels de F3-projectie exact evenaren.

## Nieuwe assetcontrole

De uitvoer staat in [build/pwrgoal/m19-assets](../build/pwrgoal/m19-assets):

- `inventory.json`: uit de ROM afgeleide tabellen, IDs, ankerscope,
  announcementrecords en soundcommand-koppelingen.
- `export-validation.json`: **217** verse ROM-composities zijn byte-exact
  gelijk aan bestaande PNG-crops en native ankers. Alle aanwezige canonieke
  atlas-JSON's/PNG's blijven byte-identiek; hashes worden vóór en na gecontroleerd.
- `asset-review-validation.json`: onafhankelijke ROM-tabellezing en de
  werkelijk geëxporteerde gallery-JavaScript op native canvas: **217** crops,
  **217** oorspronkelijke ankerformules, **24** selecties en **1.440** geordende
  laagtekeningen. Dat zijn576 body-,576 schaduw- en288 overlaytekeningen.
- `gallery.html`: drie LOD-selecties, vier renderwoorden en keuze met/zonder
  bal. De vijf PNG-pagina's worden uit de bestaande keeperatlas gelezen.
- `visual-review.json`: vier kleine contactbladen zijn werkelijk geopend en
  bekeken, met LOD0/LOD2 en beide overlaykeuzes bij renderwoord5.

De contactbladen behouden alle oorspronkelijke offsets. Bij enkele LOD0-poses
staat de overlay zichtbaar boven het beeld van de keeper van bovenaf; de
inventaris corrigeert die offset niet met een nieuwe handplaatsing. De
controleankerpositie in een cel is een reviewconventie. Zij bewijst geen
wereldhoogtetraject, timing, complete F3-scène of oorspronkelijke wedstrijdframe.
Voor deze assetcontrole worden **nul** C-instructiegevallen toegevoegd.

## CDF0-teksten en geluiden

`cdf0` tekent zelf geen gewone actorbody. Het vraagt actorprogramma's aan,
start aankondigingstaak25 en wacht op hun oorspronkelijke velden. De gewone
announcementdecoder en de font-ROM bevatten al de volgende records:

| ID | Record | Exacte tekstinhoud, zonder uitlijnspaties | Soundword |
|---|---|---|---|
| `±13` | `8a5a` | FOUL | `ffff`, geen soundcall vanuit dit tekstrecord |
| `±14` | `8a72` | YELLOW / CARD | `0005` |
| `±15` | `8a9c` | RED CARD | `0006` |

`inventory.json` bewaart ook alle spaties, voorwaartse/achterwaartse
tekstgrenzen, relatieve pointerwords en fontpointers. Er is geen nieuw font
of vervangende tekst nodig. De huidige preview-HUD is wel een andere laag:
deze M19-review voegt geen oorspronkelijke announcement-tilemaprenderer toe.

De twee CDF0-ingangssounds `03` en `87` hebben elk een bestaande gecontroleerd
gekoppelde WAV. Hetzelfde geldt voor keepercalls `6e`/`6f`, announcementcalls
`05`/`06`, de conditionele staart `a8` en het directe notecommando `1b` van
de aparte effectroute. De review controleert alle acht WAV-hashes en echte
RIFF/WAVE-headers. Een WAV-audition is geen volledige audiomixer.

`b4` en `bb` zijn **sequentiecommando's**, respectievelijk sequence8 en9,
met oorspronkelijke start-/stop-pakketten. De huidige audition-map koppelt
ze niet aan één afzonderlijke gecontroleerde WAV. Dat is een concreet
resterend presentatieonderdeel; de commandodata zelf is aanwezig.

De bijzondere route `d458` blijft een expliciete externe scherm-/palettegrens
van de CDF0-port. Haar DWORD `8b0f0018`, doorgegeven aan `3ac0`, is geen
composite-sprite-ID. De M19-assets voegen hiervoor geen verzonnen sprite toe.

## Gerichte native clientbeelden

Na het vastleggen van de nieuwe native grensinputs:

```bash
node scripts/validate_m19_client.cjs
```

[client-validation.json](../build/pwrgoal/m19-host/client-validation.json)
bevat **127 controles**, zes beelden en tien werkelijk gedecodeerde
PNG-pagina's. De kleine DOM-harness voert de echte JavaScript uit
`preview/index.html` uit; zij vervangt het tekenpad niet. Netwerk-, animatielus-
en audible-playbackclaims vallen buiten deze proef.
Alle zes beelden zijn vervolgens werkelijk geopend en bekeken; hun hashes
en begrensde visuele bevindingen staan in `m19-host/client-visual-review.json`.

| Complete native update | Moment | Afzonderlijk gecontroleerd |
|---:|---|---|
| 6836 | Eerste CDF0-interval | Body/crop/anker; echte sounds `6c,03,87` in deze nu voltooide update |
| 12571 | Eerste ready-jumpinterval | Native tekenhoogte69, afzonderlijke grondschaduw, nog geen overlay; sound `6e` |
| 12582 | Hoogtepunt | Native tekenhoogte432, schaduw opnul, eigen baloverlay, laagvolgorde |
| 12595 | Counter24 en vervolgstaart | Tekenhoogte14 blijft vastgelegd terwijl actuele actor-RAM al hoogte0 en nieuwe XY heeft; sound `74` |
| 12596 | Volgende interval | Eigen grondpositie/hoogte0 en overlay, geen resterende sprongschaduw |
| 13131 | Laatste complete held8-update | Exact geselecteerde body en sound `67` vóór de volgende onbekende ingang |

De oude M18-aanvraag `6c` in een onvoltooide poging blijft historisch intact.
Het nieuwe bewijs voor complete update6836 verandert de betekenis van die
oude snapshot niet. Ook hier worden geen oorspronkelijke-instructiegevallen
opgeteld bij de asset-/clientcontroles.

## Natuurlijke oorspronkelijke CDF0-opname

De gebruikte invoer bestaat uitsluitend uit gewone coin/start/selectieknoppen
met dezelfde zero-offset-recipe als de eerdere kleine scorerzoekopname. Die
eerder bewaarde frame-log gaf een concrete CDF0-kandidaat, zodat geen reeks
zoekvarianten nodig was. Debuggerbreakpoints en tijdelijke debuggerwaarden
observeren de uitvoering; game-RAM, ROM en CPU-registers worden niet gewijzigd.

De eerste opname `captures/m19-cdf0-natural-zero` bereikte de complete taak,
maar haar callbackveld `id` bevatte letterlijk `D0.low` in plaats van de
gepushte callback-ID. Taskallocaties misten eveneens hun stackargumenten.
Die originele `run.json` en `recorder-source.py` blijven ongewijzigd;
`measurement-scope.json` noemt de beperking. Er volgde precies één gerichte
instrumentatieheropname met identieke input, geen nieuwe zoekvariant.

De gecorrigeerde recorder leest callback-/sound-ID's uit `WORD[SP+4]`,
taak-ID's voor `a80/aee` eveneens uit `WORD[SP+4]`, en alleen voor `aee` het
extra actorargument uit `LONG[SP+6]`. Iedere eventmeting bewaart bovendien
16 werkelijke stackbytes. `52be` houdt zijn eigen D0..D4-registercontract.

De definitieve opname `captures/m19-cdf0-natural-r2` is volledig: **313
intervallen en626 chronologische samples**, van framewoord `1531` (5425)
op `cdf0` tot framewoord `16e9` (5865) op `b18`, taakslot `40e378`.
De eerste312 AFTER-samples zijn echte yields op `974`; de laatste AFTER
valt op `b18` en is exact gelijk aan FINISHED. D7=0 is bij deze entry
daadwerkelijk gemeten en wordt niet naar andere historische/native contexten
overgedragen.

[captures/m19-cdf0-compact](../captures/m19-cdf0-compact) bevat **negen
bestanden,430.150 bytes**. De tracegzip is143.152 bytes; haar uitpakresultaat
heeft SHA256 `a68943ab610ecb47acfcd27a17d0eab2acc7c079d22b3b18b1aa9a615a5a8628`.
De compacte controle verifieert6260 gereconstrueerde regiosamples en53
werkelijke eventstackopnamen. De taak vroeg sounds `03`, `87` en `b4`
elk eenmaal aan, stopte `b4`, en startte announcements `-13`/`-14`.
Deze taakopname omvat geen uitvoering van de externe D458- of penaltytak.

```bash
python3 scripts/capture_m19_foul.py --mame scripts/mame_headless.sh \
  --out captures/new-m19-cdf0 --max-frame 16000 --updates 900 --timeout 240
python3 scripts/compact_m19_capture.py \
  --capture captures/new-m19-cdf0 --out captures/new-m19-cdf0-compact
```

Gebruik een nieuwe outputmap. Het compacte pakket bewaart entry/finalfullRAM,
sharedRAM, invoer, de exact gebruikte recorder en `trace.json.gz`. Die gzip
decomprimeert byte-exact naar de oorspronkelijke `run.json`; zij is geen
verkorte vervanger op het oude rapportpad. Tussentijdse samples bevatten
alleen tien expliciete regio's, met verliesvrije intervalpatches en een hash
per gereconstrueerde sample. Veranderingen tussen AFTER(n) en BEFORE(n+1)
zijn echte scheduler-/actor-/announcementwrites binnen die regio's, geen
claim van volledige RAM-equivalentie tussen elk frame.

De afzonderlijke [CDF0-validator](../build/pwrgoal/foul/validation.json)
heeft alle313 gecorrigeerde intervallen werkelijk met C vergeleken:
zes logica-regio's,7520 bytes per interval,15 registers, de taakstack,
wacht-/returngrenzen en de echte sound-/announcement-/callback-/taskargumenten.
De callbackacceptatievlag blijft een externe hostinput; zij is niet in deze
natuurlijke logger als oorspronkelijke C-flag gemeten. De313 intervallen
zijn eenmaal opgenomen in de2873 gevallen van die suite. De eerste opname
telt niet nogmaals als extra dekking. Recorder, compacteerder, gallery en
clientreview voegen zelf geen C-equivalentiegevallen toe.
