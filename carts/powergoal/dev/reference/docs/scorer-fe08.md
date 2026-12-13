# M18 — scoreractie `fe08`: programmacursor, callbacks en oorspronkelijke uitvoering

De scoreractie die de native M17-run met ingedrukte maskwaarde 8 bereikte,
is nu opgenomen in de bestaande
[goalactorcoroutine](../logic/recovered_goal_actor.c). De publieke
[structs en functies](../logic/recovered_goal_actor.h) behouden hun ABI.
De vertaling volgt de echte benadering, afremming, vier ROM-programma's,
indirecte callbacks, stackverwijdering, beeldverzoeken en gedeelde
formatieafhandeling.

De [actuele validatie](../build/pwrgoal/scorer-fe08/validation.json) bevat
**8.295 vergelijkingen met oorspronkelijke uitvoering**. Daarvan zijn
**7.787** vergelijkingen met onveranderde MC68020-instructies in Unicorn:
6.236 intervallen in twaalf complete ketens tot een echte formatieaankomst
en 1.551 gerichte randgevallen. De andere **508** vergelijken de C-code
rechtstreeks met één ongedwongen, oorspronkelijke MAME-opname. Deze groepen
zijn afzonderlijk geteld; het opnemen en inpakken van diezelfde trace voegt
geen extra gevallen toe.

## Rechtstreekse koppeling van assembly naar C

De [routinekaart](../build/pwrgoal/scorer-fe08/routine-map.json) bevat
code- en databereiken, hashes, de letterlijke opcodebytes en
`asm_c_blocks` met exacte C-regelankers in `powergoal_goal_actor_tick`.
Alle eindadressen zijn exclusief. De oudere boundary-export blijft behouden
als de oorspronkelijke context waarmee deze uitbreiding begon.

| Assemblybereik | Oorspronkelijke bewerking | C-koppeling |
|---|---|---|
| `fe08–fe16` | Selector `b8`; echte `JSR 10b7a`, daarna `JSR 10be2`. | Cases `fe08`, `fe12`; returnadressen `fe12`, `fe16`. |
| `fe16–fe4e` | Richting, `RNG & 000c`, programmapointer, teller, D6, A4 en beeldbase. | Case `fe16`. |
| `fe4e–fe5a` | WORD-duur laden/verlagen; volgende duur; nul wisselt subsequence. | Cases `fe4e`, `fe50` en hervatting `fe94`. |
| `fe5a–fe64` | `EXG D6,A0`; zelfrelatief WORD naar A3; cursor opschuiven; tweede EXG. | Case `fe5a`, met volledige 32-bits `d6`. |
| `fe64–fe6a` | Negatieve markering; `EXT.W D7`; echte `JSR (A4)`. | Case `fe64`, return `fe6a` op de coroutine-stack. |
| `fe6a–fe98` | Grondprojectie, bodybeeld, wachtwoord 1 en hervat-PC `fe94`. | Case `fe6a`; case `fe94` verwerkt de volgende interval. |
| `fe9c–feb6` | Geluid `86`, teller omlaag, eventueel callback laden via dezelfde D6-cursor; RTS. | Case `fe9c`. |
| `feb6–fed6` | Vier stackbytes verwijderen; fallback instellen; direct naar `fcd4`. | Case `feb6`, die precies één returnframe verwijdert. |
| `fcd4–fd18` | Gedeelde WORD-lus, `fd40`-callback, hervatting `fd10`, nul naar `f5f0`. | Cases `fcd4`, `fcd6`, `fce4`, `fd10`, `fd14`. |
| `fd40–fd4e` | `EXT.W D7`, geluid `89`, RTS. | Bestaande case `fd40`, opnieuw in deze keten getoetst. |
| `f5f0–f630` | Geluiden stoppen, cameradoel en nieuwe werkertaak. | Bestaande case `f5f0`; de complete oracleketens vervolgen de echte formatiecode. |

De leesbare MAME-listings staan bij
[body en callbacks](../build/pwrgoal/m17-host/next-boundary-assembly/mame/00fe08-00fed6.asm),
[gedeelde lus](../build/pwrgoal/m17-host/next-boundary-assembly/mame/00fcd4-00fd4e.asm)
en [benadering en afremming](../build/pwrgoal/m17-host/next-boundary-assembly/mame/010b7a-010c06.asm).
De [ROM-tabellen](../build/pwrgoal/m17-host/next-boundary-assembly/tables.json)
bevatten de letterlijke data en zelfrelatieve WORD-adressen.

De aangrenzende callback `fd18–fd40` is niet aan deze implementatie
toegevoegd: `fe08` gebruikt haar niet. De branch op `fe98` is wel vertaald
en als afzonderlijke oorspronkelijke blokentry getoetst, maar wordt niet
als natuurlijk uitgevoerd onderdeel van de vier programma's voorgesteld.

## Register- en geheugencontract

| Native veld of RAM | Oorspronkelijke betekenis binnen `fe08` |
|---|---|
| `sequence` | Fysieke A3: tijdens de body de huidige pose-WORD, tijdelijk een subsequence-entry. |
| `table` | Fysieke A4: eerst `fe9c`, vervolgens `feb6`, in de fallback `fd40`. |
| `d5` hoog | Het oorspronkelijke renderwoord; blijft bij WORD-bewerkingen behouden. |
| `d5` laag | Pose-offset; normaal 0 of 3, in de fallback 0 of 4. |
| `d6` | Na `fe3e` een volledig gedefinieerde 32-bits programmacursor. |
| `d7` | Lage WORD is de duur; hoge WORD blijft behouden tot onder meer `MOVEQ #0,D7` op `febc`. |
| `return_pc` en `depth` | Werkelijke nog openstaande coroutine-aanroepen. `feb6` verwijdert de callbackreturn zonder haar uit te voeren. |
| `410778` | Gesigneerd gebruikte herhalingsteller uit de gekozen ROM-programmalijst. |
| `410782` | LONG-pointer naar de actuele beeldbasetabel: `fd4e`, daarna `fc56`. |
| `410786` | Eerst `b8`, zoals de oorspronkelijke entry schrijft. |

De `table`-adapter bevat hier dus de callback en niet de beeldbasetabel.
Die laatste staat werkelijk in RAM op `410782`. D6 is na de initialisatie
ook geen loopanimatiefase. De bestaande loophelper gebruikt D6 tijdens de
benadering nog wel als fase; de opdracht `MOVE.L A0,D6` op `fe3e`
vervangt vervolgens alle 32 bits door de programmacursor.

## Benadering, afremming en keuze

`fe08` roept de oorspronkelijke `10b7a`-benadering aan en wacht haar
werkelijke terugkeer af. Daarna volgt `10be2`: snelheid WORD voor WORD
verlagen, bewegen en tekenen zolang de gesigneerde test positief blijft,
dan snelheid en actor `+04` wissen. De oorspronkelijke yieldreturns zijn
respectievelijk `10bd4` en `10bf8`. De portable hervatcases zijn `10b94`
en `10be2`; hun openstaande returns blijven `fe12` en `fe16`.

De richtingstest is letterlijk `CMPI.W #1000,actor+08` gevolgd door
`BPL`. Dat test de N-vlag van de **gewrapte aftrekking**. Het is niet
algemeen gelijk aan een vergelijking van twee getekende hostintegers.
Bij de negatieve aftrekuitkomst maakt `NEG.B D0` de lage byte `c0` en
schrijft `MOVE.W #3,D5` alleen de lage WORD. Anders blijft D5 laag
ongewijzigd en wordt richting `40` gebruikt. De gerichte suite bestrijkt
ook `7fff`, `8000`, `8fff`, `9000` en `ffff`.

De RNG kiest vervolgens met mask `000c` één van vier LONG-pointers op
`fdf8`. Het eerste WORD van het gekozen programma gaat naar `410778`;
de pointer na dat WORD gaat volledig naar D6. De tabel op `fd4e` bevat
drie identieke beeldbases `0fcc`.

| Programma | Teller | Body met base `0fcc` | Fallback met base `161c` | Totaal body-intervallen |
|---|---:|---:|---:|---:|
| `fd80` | 10 | 168 | 79 | **247** |
| `fd9c` | 11 | 193 | 79 | **272** |
| `fdba` | 10 | 168 | 79 | **247** |
| `fdd6` | 13 | 191 | 79 | **270** |

Dit zijn gemeten tekenintervallen van de oorspronkelijke programma's.
Benadering, afremming en de latere formatiebeweging komen daar afzonderlijk
bij. De vier M17-fixturevarianten kiezen `fdd6`; de nieuwe natuurlijke
MAME-opname kiest `fdba`. Verschillende oorspronkelijke RNG-contexten
verklaren dat verschil.

## De cursor bepaalt wat een WORD betekent

Op `fe5a` wisselt de CPU D6 en A0 om. A3 krijgt het adres van de actuele
WORD; `ADDA.W (A0)+,A3` telt haar gesigneerde waarde op bij **datzelfde
WORD-adres**. Na de tweede EXG is A0 weer gelijk aan zijn eerdere waarde
en D6 twee bytes verder. De portable code drukt dezelfde berekening uit
met een lokale cursor, zonder een fictief vlak animatieformaat te maken.
De oracle controleert ook dat de oorspronkelijke EXG-paren A0 herstellen,
de stack ongemoeid laten en precies de bedoelde A3 of A4 produceren.

Het eerste duurwoord van iedere nieuw begonnen subsequence wordt al vóór
de eerste tekening verlaagd. Een later positief duurwoord wordt juist
meteen getekend. Daardoor ontstaan deze werkelijke duren:

| Subsequence | Oorspronkelijke duur/pose-WORDs | Getekende duren |
|---|---|---|
| `fd54` | `10:2`, nul | Pose 2 gedurende **9** intervallen. |
| `fd5a` | `2:1`, `8008:0`, `6:1`, `10:2`, nul | **1, 8, 6, 10**; de markering roept `fe9c` aan. |
| `fd6c` | `2:1`, `8004:0`, `3:1`, `4:2`, nul | **1, 4, 3, 4**; eveneens `fe9c`. |
| `fc86` | `12:0`, `4:1`, `4:2`, `803c:3`, nul | **11, 4, 4, 60**; de markering roept `fd40` aan. |

Een negatieve duurmarkering ondergaat eerst `EXT.W D7`. Dat verlengt
alleen de lage byte naar de lage WORD; de hoge WORD blijft intact.
De huidige suite toetst alle 256 lage bytes, zowel met als zonder de
negatieve markering, zonder daarvoor ROM-bytes te vervangen.

`fe9c` doet een geluidverzoek `86` en verlaagt de teller op `410778`.
Bij het laatste bezoek leest zij via dezelfde EXG-cursor een nieuw
callbackadres naar A4. Dat wordt `feb6`. De callback keert daarna gewoon
terug naar de huidige body: de overblijvende poses van die subsequence
worden nog uitgevoerd. De omschakeling is dus geen onmiddellijke sprong
naar de fallback.

De laatste subsequenceverwijzing komt uit op `fd7e`, waar `8000` staat.
De letterlijke uitvoering is subtiel: `SUBQ.W` maakt daarvan `7fff`,
maar zet overflow, zodat `BGT` niet wordt genomen. De CPU slaat de
WORD op `fd80` over, leest vervolgens de overlappende programma-WORD
`ffd2` op `fd82`, voert `EXT.W` uit en roept de inmiddels gewijzigde
A4, `feb6`, aan. `8000` mag daarom niet worden beschreven als een
zelfstandige, niet-bestaande terminatorinstructie. Het is een controlpad
dat via de echte WORD-lus bij de callback uitkomt.

## `feb6` verwijdert de return en gaat in dezelfde interval verder

De oorspronkelijke `ADDQ.W #4,A7` verwijdert de return naar `fe6a`.
De C-coroutine verlaagt daarom haar diepte met één en voert die return
niet uit. Daarna volgen A3=`fc86`, D7 volledig nul, basepointer=`fc56`,
D5 laag 4 als die WORD niet nul was, A4=`fd40`, en de branch naar
`fcd4`. De eerste fallbackbody wordt nog in dezelfde interval getekend.

De normale entryvoorwaarde van `feb6` is een werkelijk gepushte
callbackreturn. De suite controleert daarnaast geïsoleerde geldige
stacks met één tot vier openstaande frames en bewijst dat uitsluitend
het bovenste frame verdwijnt.

De fallback tekent 79 intervallen. Haar `803c`-markering laat `fd40`
duur 60 maken en geluid `89` aanvragen, waarna een echte RTS teruggaat
naar `fce4`. De uiteindelijke nul springt via `fd14` rechtstreeks naar
`f5f0`. De afzonderlijke veertig-update-loop op `f5d8` wordt door deze
scorer niet doorlopen.

## Tekencontract voor de host

Elke body-interval vraagt één grondbeeld aan via `31a0`:

```text
base        = WORD(ROM[LONG(RAM[410782]) + 2 * WORD(RAM[40fc48])])
graphic     = WORD(base + WORD(ROM[A3]) + WORD(D5))
render_word = D5 >> 16
```

De renderrequest draagt `table=LONG(410782)`, `pose=WORD(A3)`,
`height=0`, layer BODY, `contact_offset=0` en `cache_projection=0`.
Er volgt geen afzonderlijke shadow- of overlayrequest. De grondprojectie
loopt oorspronkelijk via `4580` en `4730`; de daadwerkelijke renderer
verzorgt haar gebruikelijke clipping en queue-effecten.

Na een bodyrequest staat **`state.entry` werkelijk op `fe94`**; na een
fallbackrequest staat zij op **`fd10`**. Dat zijn geen waarden die alleen
in `out.continuation` bestaan. De host kan op deze gevallen vaststellen
dat FE08-initialisatie D6 heeft gedefinieerd, terwijl de volledige cursor
in `goal.d6` bewaard blijft.

## Ongedwongen natuurlijke MAME-opname en directe C-vergelijking

De [compacte capture-provenance](../captures/m18-fe08-compact/provenance.json)
legt één gewone inputrun vast, zonder writes aan spel-RAM, ROM of
CPU-registers. De opname begint op framewoord `117e` bij actor `412fc8`
en stopt op `1379` bij de entry van `f5f0`. De meetreeks bevat 507 echte
yields en één eindinterval. Alle 507 body/loopbeelden bleken zichtbaar;
de oorspronkelijke `31a0`-requests zijn daardoor direct vergelijkbaar.

De gemeten oorspronkelijke beginregisters omvatten D6=`00000050`,
A3=`fe08`, A4=`15b10`, D5=`80030000` en D7=`02ff01c0`.
De gekozen lijst is `fdba`: 168 FE08-bodyrequests, gevolgd door 79
fallbackrequests. Er zijn tien `fe9c`-bezoeken, één `feb6`, één `fd40`,
tien geluidverzoeken `86` en één `89`.

De validator laat één C-state continu doorlopen. Tussen twee intervallen
past zij uitsluitend de daadwerkelijk gemeten wijzigingen van
`AFTER(n)` naar `BEFORE(n+1)` toe als externe schedulercontext. Voorafgaand
aan het accepteren van renderer- en audiogrensresultaten vergelijkt zij:

- Alle 256 actorbytes behalve de acht expliciete projectiecachebytes
  `+4c..+4f` en `+54..+57`, alle 32 scorerbytes en de RNG-WORD.
- D5, D6, D7, A3 en A4; de echte hervat-PC; en de gemeten SP ten opzichte
  van de openstaande coroutinereturns bij iedere before/after-grens.
- Alle geordende geluidverzoeken en zichtbare sprite-ID/renderwoorden.
- De interne `fe5a`/`fe4e`-ingangen en iedere callback met de daar werkelijk
  opgenomen D6-, D7-, A3- en waar beschikbaar A4-waarden.
- Iedere bodyrequest met de oorspronkelijke basepointer, pose en
  grondpositie.

De laatste natuurlijke grens is `f5f0`, voordat de gedeelde staart wordt
uitgevoerd. Alleen in de testbuild staan leesprobes die op geselecteerde
C-cases de state naar privétestgeheugen kopiëren. Daarmee is juist die
grens vergelijkbaar, ook al gaat de productiecoroutine normaal in
dezelfde tick verder. De probes wijzigen geen speldata, controlflow of
returnwaarde. Hun afleiding en bronhashes staan in het validatierapport;
de productiebron is ongewijzigd.

Deze opname claimt geen volledige RAM-gelijkheid per interval: volledig
werk-RAM bestaat alleen voor begin en eind. De zes geselecteerde regio's
worden wel voor alle 1.016 samples verliesloos met SHA256 gecontroleerd.
De natuurlijke opname bevat SP-registers en volgende hervat-PC's, geen
dump van ieder stackwoord. De afzonderlijke MC68020-oracle controleert
juist de echte wachtwoorden en gestapelde returnadressen rechtstreeks.

## Onbekende M17-registers blijven onbekend

De oorspronkelijke M17-held8-grensparen blijven bytegelijk. Hun
opgeslagen D6=`50` had `live_d6_known=false` en houdt die status.
De nieuwe suite gebruikt daarvoor de vier fixturewaarden `0`, `50`,
`89abcdef` en `ffffffff`; alle vier doorlopen dezelfde volledige
M17-keten in 698 intervallen. Dit bewijst de relevante overschrijving
van D6, geen achteraf gemeten beginregister.

M17 bewaart op deze grens al fysieke A3=`fe08`; een M16-achtige
offsetwoordconversie is daarom niet nodig. De opgeslagen adapter-A4
nul wordt evenmin tot een oorspronkelijke CPU-meting verheven.
De afzonderlijke natuurlijke MAME-opname levert haar eigen nieuwe,
daadwerkelijk gemeten registercontext.

In de geïsoleerde M17-oracleketens staan de andere actoren stil. De
oorspronkelijke code kan daardoor de scorer als kickoffeigenaar kiezen
en op `106fa` uitkomen, nadat `arrived` werkelijk is gezet. De acht
gerichte programma/richtingketens eindigen na echte aankomst op `14ba8`.
Dit zijn expliciete contextverschillen; er wordt geen formatiegereedheid
gefabriceerd.

## Gericht opnieuw uitvoeren

Met de bestaande installatie en de geverifieerde ROM-regio:

```sh
python3 scripts/validate_scorer_fe08.py
```

Dit vernieuwt `build/pwrgoal/scorer-fe08/validation.json` en de
routinekaart. `--quick --out /pad/naar/quick-validation.json` verkleint
uitsluitend de geselecteerde randgevallen en fixturevarianten; de
natuurlijke trace blijft volledig vergeleken. Het volledige bewijs is
het rapport zonder `quick`.

De benodigde invoer is de geverifieerde `maincpu.bin`, het al geselecteerde
M17-held8-grenspaar en `captures/m18-fe08-compact`. Dat laatste pakket
bevat de lossless gzip-trace, begin/eind-RAM, de oorspronkelijke recorder
en het gewone inputrecept, samen ongeveer 468 kB. De grote debuglogs,
gegenereerde debuggeropdrachten en losse frameregio's zijn niet nodig.
Een schone installatie of volledige historische testreeks is voor deze
controle niet uitgevoerd en niet vereist.
