# Frontgerichte balacties: `0x31810/31818` en `0x319CE/319D6`

> **Bronpakket:** grote afgeleide uitvoer en volledige historische rapporten/captures
> zijn niet allemaal meegeleverd. Hun identiteit en bronbindingen staan in
> [het compacte bewijsregister](../evidence/index.json). Zie
> [rebuild-from-rom.md](rebuild-from-rom.md) en [resume-evidence.md](resume-evidence.md)
> voor automatisch opbouwen en de vereisten van volledige bewijsherhaling.

Deze module reconstrueert de vier samenhangende acties die de oorspronkelijke
selector kiest wanneer de speler naar de relevante balrichting staat. De
naam beschrijft de aangetoonde richtingstest, niet een veronderstelde naam
zoals kopbal of volley. De ingang `0x31810` werd de volgende grens van de
native pilot na 5.088 complete updates met invoermasker 8, voor actor
`0x4132C8`. De springende varianten delen dezelfde contacthelper, twee
vasthoudtabellen en hetzelfde poseprogramma.

De volledige bronkoppeling staat in
[de routinekaart](../build/pwrgoal/front-ball/routine-map.json), met exacte
ROM-bereiken, SHA-256 per bereik, code/data-scheiding, C-functies en
validatiegroepen. De uitvoering staat in
[recovered_front_ball.c](../logic/recovered_front_ball.c); het
[API-contract](../logic/recovered_front_ball.h) beschrijft de echte yields,
registerwoorden, rendergrenzen en retouradressen. Het
[validatierapport](../build/pwrgoal/front-ball/validation.json) bevat alle
vergelijkingen en volledige actietijdlijnen. Originele MC68020-assembly en
de bijbehorende opcodebytes zijn via de offline
[assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html) aan deze functies
gekoppeld.

## Selectie en de daadwerkelijke aanroepstapel

Alle vier ingangen worden door de oorspronkelijke selector gekozen. Voor de
staande varianten vereist die onder meer een relevante nabijheidsconditie,
een **signed** voorspelde balhoogte `0x50..0x210`, en een **bytebrede**
richtingafwijking van maximaal `0x20` naar beide kanten. De springende test
komt daarna en gebruikt hoogte `0xA0..0x250`. Door die volgorde is dit geen
simpele keuze tussen twee overlappende hoogtebereiken. De test gebruikt
`RAM+0x13BBC`, terwijl contact later de werkelijke balhoogte
`RAM+0x13B52` gebruikt. De bestaande `powergoal_ai_special` behoudt die
volgorde en dat onderscheid.

| Actie | Variantwoord `actor+0x8A` | Oorspronkelijke JSR | Werkelijke terugkeer | Echte actie-RTS |
|---|---:|---|---|---|
| `0x31810` | `FFFF`, schot | `0x2FC28` | `0x2FC2E` | `0x3198C` |
| `0x31818` | `0000`, pass | `0x2FC1E` | `0x2FC24` | `0x3198C` |
| `0x319CE` | `FFFF`, schot met sprong | `0x2FC74` | `0x2FC7A` | `0x31BAE` |
| `0x319D6` | `0000`, pass met sprong | `0x2FC6A` | `0x2FC70` | `0x31BAE` |

Alle vier retourtakken bereiken `0x2FE7E`: `MOVEQ #-1,D0`, daarna `RTS`.
Wat daarna gebeurt hangt van de echte aanroeper af.

De bewaarde M15-grens is opnieuw door de **oorspronkelijke instructies**
vanaf `0x2F794` gevolgd, met A3 zoals `0x2F77E` die uit `actor+0x66`
laadt. De buitenste selector `0x2FB9A` weigert hier omdat teamveld `+0x16`
nul is. De daaropvolgende aanvalscode `0x30C48` bereikt de geneste
selector via `0x31256`. Bij `0x31810` is de werkelijke stapel daardoor:

| Stapelpositie bij actie-ingang | Waarde | Betekenis |
|---|---|---|
| `SP+0` | `0x2FC2E` | Terug uit deze actie naar de selector |
| `SP+4` | `0x3125C` | Terug uit de geneste selector naar de aanvalscode |
| `SP+8` | `0x2F7B0` | Terug uit de aanvalscode naar de AI-lus |

De staart vanaf `0x3125E` schrijft `actor+0x28 = FFFFFF00` en
`actor+0xC2 = FFFF`, keert terug en bereikt `0x2F77E`. Hij roept geen
`0x2F98A` aan. De andere geneste staart vanaf `0x31100` wordt apart
vergeleken.

De buitenste selectorroute heeft daarentegen het exacte retouradres
`0x2F798`, een `NOP`, gevolgd door `BNE 0x2F778` op `0x2F79A`. Deze
route roept wél `0x2F98A` aan en wijzigt onder meer de keuzestatus en het
RNG-woord op `0x40E860`. De validator voert alle twaalf combinaties van
vier acties en drie aanroepers uit en controleert daarnaast vier echte
buitenste resetstaarten. De native host moet de juiste aanroeper bij het
begin van de actie onthouden en na de echte RTS in **dezelfde update**
verdergaan.

## Staande actie: volledig verloop

Beide staande ingangen schrijven het variantwoord, zetten globale
`0x410836 = 0x11` en actorbit 5, wissen snelheidvelden `+0x88` en `+4`,
en kopiëren **`actor+0x70`** naar facing `+0x5E`. Zij wissen de actorhoogte
niet. D6 en D7 worden door deze actie niet gelezen of gewijzigd; onbekende
inkomende registerwaarden hoeven in de host dus niet als bekend nul te
worden voorgesteld.

| Fase | Lus of begin | Aangetoonde werking |
|---|---|---|
| Contact zoeken | `0x31840` | Maximaal 16 beelden met pose 0. Eerst tekenen en schaduw aanvragen, dan contact proberen, daarna één originele yield. |
| Bezit vasthouden | `0x3186E` | Alleen zolang actorbit 6 in byte `+1` gezet is: drie beelden met pose 1; na het beeld de bal met tabel `0x3198E` plaatsen. |
| Extra schotpose | `0x318B2` | Alleen de schotvariant: één beeld met pose 2, tweede vasthoudtabel `0x319AE`, één yield. Op `0x318F0` wordt bezit daarna opnieuw gecontroleerd. |
| Vrijgave | `0x318F8` of `0x31924` | Schot of pass via de directe ongecurveerde routines. Een pass heeft geen extra pose/yield. |
| Herstel | `0x31950` | Twaalf beelden met pose 2. |
| Afsluiten | `0x31976` | Actorbit 5 wissen; zes beelden met pose 3; daarna echte `RTS` op `0x3198C`. |

Als iemand anders de bal bezit, of eigen bezit tijdens het vasthouden verloren
gaat, wordt de passende herstelstaart uitgevoerd. Verlies tussen de extra
schotpose en de hervatting voorkomt de vrijgave. De teller wordt met
`SUBQ.W` verminderd en met `BMI` getest: overloop en de signed-word
grensgevallen blijven onderdeel van de werking. De C-code voert een
faseovergang zonder oorspronkelijke yield binnen dezelfde aanroep uit.

## Springende actie: registers en beweging

De springende ingangen zetten dezelfde actie- en facingvelden. Zij bepalen
`D6.w = min(actorafstand+0x72 >> 5, 20)`, wissen hoogte `+0x0A` en
hoogteaccumulator `+0x9A`, en initialiseren D7 met `MOVEQ #56`. Gedurende
vier grondbeelden staat pose 3 actief. Het snelheidveld `+4` wordt op deze
sprongingang niet gewist: de eerste bewegingsaanroep schrijft dat later.

Daarna bewegen, tekenen en testen ze contact zolang `D7.w` niet negatief is.
De oorspronkelijke helper `0x31BF2` voert exact uit:

1. Snelheidveld `actor+4 = D6.w`.
2. Q14-verplaatsing via `0x2062`, met de oorspronkelijke cosinewoorden:
   `MULS.W`, `ASL.L #2`, `SWAP`; woordbreed bij X/Y optellen.
3. `actor+0x9A += D7.w`, met woordoverloop.
4. `actorhoogte = ASR.W #1` van die accumulator.
5. `D7.w -= 3`, eveneens woordbreed.

Na claim volgen drie bewegende vasthoudbeelden met pose 1. De schotvariant
voegt één bewegend beeld met pose 2 toe, met de tweede balpositietabel;
ook hier volgt vóór vrijgave een nieuwe bezitstest. Een pass gaat direct
naar zijn vrijgaveroutine.

Op `0x31B44` wordt D6 verminderd met zijn **unsigned** kwart:
`D6.w -= D6.w >> 2`. De herstelbeweging gebruikt pose 2 voor schot en pose
1 voor pass. Beweging blijft doorgaan tot de berekende hoogte negatief is.
Dan zet de actie teller 16 en pose 3, wist actorbit 5, hoogte en snelheidveld
`+4`, en vraagt geluid `0x74` aan. Zestien grondbeelden volgen; de echte
RTS staat op `0x31BAE`.

Het register D6 zelf blijft bij landing behouden; alleen het RAM-snelheidveld
wordt nul. D7 blijft eveneens staan. De native vervolgstatus bewaart beide
lage woorden over de echte yields. De validator vergelijkt ze na elk interval,
ook bij een vrijgave en landing die in hetzelfde interval plaatsvinden en dus
twee geluidsaanvragen opleveren.

## Contact en de precieze positie van de bal

Helper `0x31BB0` vereist een vrije bal, een **unsigned** actorafstand
`+0x72 <= 0xF0`, en de twee **signed** hoogtevergelijkingen:

- `word(actorhoogte + 0x40) <= signed(balhoogte)`;
- `signed(balhoogte) <= word(actorhoogte + 0x220)`.

De twee opgetelde grenswoorden worden afzonderlijk omgevouwen naar 16 bits.
Een grote positieve actorhoogte kan daardoor een ongeldig interval veroorzaken;
de C-versie normaliseert dat niet. Matchstate moet vervolgens nul zijn.
De echte helper `0x2B22A` neemt de bal over; daarna zet de actie balbit 3 en
wist zij balsnelheid en verticale snelheid. Tekenen en de schaduwaanvraag
komen vóór deze claim.

De vasthoudindex gebruikt `MOVE.W facing`, `ADD.B #16`, `LSR.B #5`.
De hoge byte van facing blijft behouden in de **signed-word** index,
vermenigvuldigd met vier. Die werking verschilt van de latere imagehelper,
die `LSR.W #5` gebruikt. Tests met afwijkende hoge bytes vergelijken beide
vormen rechtstreeks met de ROM-instructies.

| Tabel | Acht oorspronkelijke XY-paren |
|---|---|
| `0x3198E` | `(112,0), (79,79), (0,112), (-79,79), (-112,0), (-79,-79), (0,-112), (79,-79)` |
| `0x319AE` | `(176,0), (124,124), (0,176), (-124,124), (-176,0), (-124,-124), (0,-176), (124,-124)` |

Deze woorden worden met woordoverloop bij actor X/Y opgeteld. De eerste
vasthoudhoogte is `0x200`, de tweede `0x1A0`. Staande acties gebruiken die
hoogten rechtstreeks; springende acties tellen er hun actuele actorhoogte bij.

## Vrijgave en geluid

| Variant | Knopbit | Snelheid, decimaal | Verticale snelheid of afstand | Geluid |
|---|---|---:|---|---|
| Staand schot | bit 4 gezet | 63 | `FFE00000` | `0x69` |
| Staand schot | bit 4 gewist | 65 | `000D8000` | `0x69` |
| Springend schot | bit 4 gezet | 63 | `FFDF0000` | `0x69` |
| Springend schot | bit 4 gewist | 65 | `000B8000` | `0x69` |
| Pass, beide acties | bit 5 gezet | 34 | afstand `0x500` | `0x68` |
| Pass, beide acties | bit 5 gewist | 42 | afstand `0x900` | `0x68` |

Schotten passen de hoek eerst met `0x303BA` aan. De directe ingangen
`0x2AFA6/0x2B0E2` wissen de curvebyte en vragen precies één geluid aan.
De nabijgelegen wrappers `0x32F92/0x32F42` worden niet gebruikt. Landing
van de sprong vraagt afzonderlijk `0x74` aan. Deze actiefamilie bevat geen
eigen callback, taakstop, taakresume of extra effect; de natuurlijke complete
opnamen controleren die eventcategorieën ook.

## Animatie, projectie en assemblygrenzen

`0x31C1A` roept de grondprojecterende helper `0x179D0` aan; `0x31C32`
gebruikt hoogteprojectie `0x179C4`. Beide schuiven posewoord `+0x5A`
links met drie, laden A3 met `0x31C4A`, tekenen het lichaam en vragen
vervolgens met D5 nul een grondschaduw via `0x177FA` aan.

De bodyclip is woordbreed unsigned: `(x+224)<448` en `(y+128)<384`.
Een geclipt lichaam voorkomt de **afzonderlijke schaduwaanvraag niet**.
De schaduw heeft zijn eigen projectie/queuegrens. LOD 0 houdt altijd
het eerste basiswoord. Alleen een niet-nul LOD met ruwe schaal kleiner dan
`0x20000` kiest woord 3 en verdubbelt de schaal voor de conversie.
De oorspronkelijke vier basiswoorden zijn `115A,115A,115A,180C`.

Er zijn vier poses en acht gewone richtingen: graphic-ID's `0x115A..0x1179`
en `0x180C..0x182B`. Het lichaamsbeeld behoudt het hele renderwoord
`actor+0x20`; de grondschaduw gebruikt `0x3D5` met renderwoord nul.
Projectiecaches `+0x4C/+0x4E/+0x50` worden ook bij clipping geschreven;
`+0x52/+0x54` alleen wanneer het lichaam zichtbaar is. De pure image-API
geeft beeld-ID's en schaalargumenten terug; de host beheert projectie,
cachewrites en queuepublicatie.

| Bereik, eindadres exclusief | Type |
|---|---|
| `0x31810..0x3198E` | Staande actie inclusief RTS |
| `0x3198E..0x319AE` | Eerste XY-vasthoudtabel |
| `0x319AE..0x319CE` | Tweede XY-vasthoudtabel |
| `0x319CE..0x31BB0` | Springende actie inclusief RTS |
| `0x31BB0..0x31BF2` | Contact en gedeelde claimstaart |
| `0x31BF2..0x31C1A` | Beweging en hoogteaccumulator |
| `0x31C1A..0x31C4A` | Grond-/hoogtebeeldhelpers en schaduwstaarten |
| `0x31C4A..0x31C52` | Vier LOD-basiswoorden |

## Geëxporteerde beelden en visuele controle

De [zelfstandige galerie](../build/pwrgoal/front-ball/gallery.html) toont alle
vier poses en acht richtingen uit de twee verschillende ROM-basissen. De
[exportcontrole](../build/pwrgoal/front-ball/animation-validation.json)
vergelijkt **64 verschillende graphic-ID's en 384 RGBA-crops** over zes
renderwoorden: `0000,0003,0006,8000,8003,8006`. De bestaande 23.074
atlasrecords en twaalf oude PNG-pagina's blijven bytegelijk behouden.

De [gerichte assetcontrole](../build/pwrgoal/front-ball/asset-review-validation.json)
voert de werkelijk meegeleverde galerie-JavaScript uit met native canvas.
Zij controleert 192 exacte spiegelparen, 24 galerijselecties, 768
lichaamsbeelden en 768 schaduwen, inclusief volledige ankers en voldoende
celruimte. De [visuele review](../build/pwrgoal/front-ball/visual-review.json)
legt daarnaast de inspectie van vier contactvellen vast: beide bronbasissen
met renderwoord `0003` en `8003`. De galerie is een inventaris van originele
composieten; zij verzint geen timing of hoogtepad buiten de actielogica.

De exporter en gerichte hercontrole zijn:

```sh
python3 -m powergoal.m16_reaction_animations
node scripts/review_m16_reaction_assets.cjs
```

Gebruik voor die scripts de analyseomgeving uit [installation.md](installation.md).
De meegeleverde galerie en beelden zijn al geëxporteerd.

## Geïntegreerde native route

In de volledige native teamuitvoering bewegen de andere spelers en de bal wél
mee. Daardoor verschilt de echte vervolgroute van de hierboven beschreven
geïsoleerde M15-actorreplay. Met invoermasker 8 tekent actor `0x4132C8`
37 keer op updates **5089–5125**. De oorspronkelijke contacthelper claimt de
bal op **5103**; de extra schotpose verschijnt op **5107**. De directe
vrijgave volgt op **5108**, met één geluid `0x69` en curvebyte nul. De echte
RTS en geneste aanvalstaart hervatten AI op **5126**, binnen dezelfde update.
De staande actie bewaart D6=80 en zijn bestaande known-status.

De [M16-hostcontrole](../build/pwrgoal/m16-host/validation.json) vergelijkt
ieder van die 37 beelden, de bezitbits, geluids-/vrijgavetiming, grondschaduw,
ROM-pose en het afzonderlijke renderanker. De
[M16-fixtures](../captures/native-m16-boundaries/run.json) bevatten concrete
128 KiB RAM-dumps vóór, tijdens en na deze keten, plus de nieuwe echte
vervolggrenzen. Deze native opstelling blijft afzonderlijk van de natuurlijke
MAME-opnamen en verhoogt de telling oorspronkelijke-instructiegevallen niet.

## Bewijs en grenzen

De gerichte instructieproef slaagt voor **8.156 oorspronkelijke-instructiegevallen**
in vijftien groepen, waaronder 96 complete actieketens en 986 gerichte
beeld/cachegevallen. Zij controleert 68.548 oorspronkelijke writes. Deze
aantallen tellen de natuurlijke MAME-intervallen niet nog eens mee.

De proef vergelijkt complete 128 KiB Work RAM, behalve een
begrensde synthetische stackzone, plus de volgorde van body/schaduw/claim/
geluid/vrijgave, de twee live registerwoorden en echte yield/RTS-eindpunten.
Elke oorspronkelijke write wordt op adres en breedte gecontroleerd. Een
aparte proef voert beide echte beeldhelpers uit, met gecontroleerde projectie
als benoemde grens, en vergelijkt alle lichaam-/schaduw-ID's, volledige
renderwoorden, LOD/schaaltakken en cachewrites.

De M15-grensreplay houdt updates van andere spelers en de bal bewust buiten
zijn scope. Zij heeft 34 yields en een 35e interval met RTS, zonder claim of
vrijgave. Dit is bewijs van een actorvervolg op echte native RAM, niet een
nieuwe natuurlijke hele wedstrijd.

De drie natuurlijke MAME-opnamen leveren samen **130 complete intervallen**,
met 127 oorspronkelijke lichaamsbeelden en 127 schaduwbeelden. Zij zijn
onafhankelijk van de gerichte instructiegevallen:

| Opname | Resultaat |
|---|---|
| [Staande pass](../captures/front-ball-standing-attract-m16-002/run.json) | `0x31818`, actor `0x412CC8`, 36 intervallen, 35 lichaam-/schaduwbeelden, claim op interval 14, pass en geluid `0x68` op interval 18, echte RTS op interval 36. |
| [Staand schot](../captures/front-ball-standing-shot-m16-001/run.json) | `0x31810`, actor `0x4125C8`, 35 intervallen, 34 lichaam-/schaduwbeelden, claim op interval 12, schot en geluid `0x69` op interval 17, echte RTS op interval 35. |
| [Springend schot](../captures/front-ball-jump-gameplay-m16-001/run.json) | `0x319CE`, actor `0x4131C8`, 59 intervallen, 58 lichaam-/schaduwbeelden, claim op interval 9, schot en `0x69` op interval 14, landing en `0x74` op interval 43, echte RTS op interval 59. |

Alle drie complete opnamen lopen door opeenvolgende oorspronkelijke frames en
hebben de geneste aanroepstaart `0x3125C/0x2F7B0`. De C-code vergelijkt
alle actievelden, bezitwrites, exacte geluidsproducent-RAM en gedeelde
soundbytes, met alleen de werkelijk waargenomen asynchrone consumerpositie
apart geboekt. Daarnaast komen de daadwerkelijke grafische queue-ID's en
volledige renderwoorden overeen. Camera, scheduler en queueallocatie blijven
expliciet buiten die actievergelijking.

Een eerdere [sprongopname in attract mode](../captures/front-ball-jump-attract-m16-001/run.json)
werd na 31 beginsnapshots door de oorspronkelijke attractbesturing onderbroken.
Die wordt niet als complete keten opgevoerd. Een eerste
[Qt-opstartprobe](../captures/front-ball-standing-attract-m16-001/run.json)
liep na 150 seconden af zonder action-entry. De werkende runner gebruikt de
gewone MAME-opties voor een klein headless venster en uitgeschakelde
ongebruikte hostdevice-providers; er zijn geen ROM-, RAM- of registerwrites
toegevoegd. Alle bestanden van deze begrensde probes blijven behouden.

Reproductie gebruikt de reeds geïnstalleerde tools; een schone herinstallatie
is voor deze uitbreiding niet uitgevoerd of vereist:

```sh
python3 scripts/capture_front_ball.py --out captures/new-front-standing \
  --family 31810 --frame 1000 --max-frame 36000 --updates 150 --timeout 150
python3 scripts/capture_front_ball.py --out captures/new-front-jump \
  --family 319ce --human --gameplay-only --frame 1000 \
  --max-frame 36000 --updates 150 --timeout 150
python3 scripts/validate_front_ball.py \
  --capture captures/front-ball-standing-attract-m16-002 \
  --capture captures/front-ball-jump-gameplay-m16-001 \
  --capture captures/front-ball-standing-shot-m16-001
```
