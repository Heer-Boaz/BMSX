# Keeperstate 6: oorspronkelijke eigenaar, contact en herstel

M13 reconstrueert de daadwerkelijk bereikte **`0x1daac`-actie volledig**:
de keeper volgt de bestaande baleigenaar, voert zijn oorspronkelijke
contactreeks uit, hervat de tegenstandertaak op het juiste animatiemoment
en gaat via het echte state-5-herstel naar vasthouden. De bijbehorende
keeperlus **`0x1e006` / state 10** is eveneens gereconstrueerd, omdat de
oorspronkelijke doelpuntketen haar bereikt voordat de wedstrijdcontroller
de keeper via zijn geregistreerde callback terugzet.

De code staat in [recovered_keeper_state6.c](../logic/recovered_keeper_state6.c)
met een afzonderlijk [publiek contract](../logic/recovered_keeper_state6.h).
De bestaande keepermodule blijft de gewone dispatcher, planners, eerdere
vangsten, uitworp en uittrap leveren. De
[routinekaart](../build/pwrgoal/keeper-state6/routine-map.json) verbindt
beide nieuwe publieke functies en de private helpers rechtstreeks met
originele codebereiken, opcodebytehashes, tabellen, callers en het
[uitgevoerde validatierapport](../build/pwrgoal/keeper-state6/validation.json).
De [centrale assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html) toont
de betreffende MAME-disassembly bij de C-definities.

De referentie is Power Goal 2.5O, eerste 1 MiB `maincpu.bin`, SHA256:
`3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.

## Werkelijke caller, registers en yield

De bestaande normale keepercaller **`0x1c29c..0x1c2e6`** controleert de
werkelijke eigenaar op `0x411b8a`, diens team en de oorspronkelijke
menselijke-besturings-/afstandsvoorwaarde. Op **`0x1c2d6`** schrijft hij
state 6 naar actor `+0xe2` en bewaart hij `0x1c2e6` in actor `+0xde`.
De RTS op `0x1c2e4` keert werkelijk terug naar **`0x1bed0`**. Daar volgt
de buitenste keeperwacht via `0x974`, met argument 1.

Pas bij de volgende dispatch vergelijkt **`0x1be9a`** de gevraagde en
actieve state, `+0xe2/+0xe4`. De tabelpointer op **`0x1bf08`** selecteert
dan `0x1daac`. Het bewaarde fall-through-adres is dus geen opdracht om
de nieuwe actie al in de callerinterval uit te voeren. De natuurlijke
opname bewaart zowel de korte caller als zijn echte RTS; alle **131.072
Work-RAM-bytes** daarvan zijn gecontroleerd.

| Register of veld | Contract binnen deze actie |
|---|---|
| A2 | Keeperactor; de natuurlijke state-6-opname gebruikt `0x412dc8`. |
| A6 | De oorspronkelijke 58-byte keepercontext; in die opname `0x40a73c`. |
| A5 | Globale basis `0x410000`. |
| A3 | Live tegenstanderregister. `0x1daac` leest de eigenaar; latere continuations bewaren het over de yield. |
| Actor `+0xde`, `+0xe2/+0xe4` | Oorspronkelijke continuation en gevraagde/actieve state. |
| Actor `+0x58/+0x5a`, `+0xe6/+0xec` | Animatie-index, countdown, bodytabel en directionele offset. |
| Actor `+0x5e` | Woord met de berekende bewegingsrichting; bytebewerkingen behouden de hoge byte. |
| Tegenstander `+0x42` | Oorspronkelijke bewegingssnelheid; deze actie telt er als word 8 bij op. |
| Tegenstander `+0x22` | Taak-ID voor STOP, RESUME en callback. |
| Tegenstander byte `+0x3d`, bit 2, en long `+0x82` | De oorspronkelijke callbackaanvraag en pointer naar de keeper. |
| Context byte `+0x34` | Voorkomt herhaling van RESUME/callback/sound binnen dezelfde contactreeks. |

Er zijn bij `0x1daac` geen verborgen inkomende D-registerargumenten.
Bij hervatting op `0x1dcce` is A3 wel essentieel: na de bezitoverdracht
wijst de globale eigenaar naar de keeper, terwijl A3 nog steeds de
tegenstander aanwijst. A3 opnieuw afleiden uit `0x411b8a` zou daardoor
de verkeerde taak hervatten en de verkeerde actor tekenen.

Iedere uitgevoerde inner continuation eindigt op zijn echte RTS. De
module voert zelf geen schedulerwacht uit en voegt geen reset toe.
De host bewaart `powergoal_keeper_state6_state.a3` per keepertaak en
gebruikt de bestaande buitenste dispatcher/yield.

## Benaderen en de oorspronkelijke guards

`0x1daac` wist actorflags 7 en 5 en zet de animatietellers op `ffff/0000`.
De richting naar de bal wordt met de oorspronkelijke `0x4dce`-geometrie
bepaald. De kwantisatie gebruikt **`ADD.B #16` gevolgd door `LSR.W #5`**;
een eventuele hoge byte wordt niet eerst weggegooid. Op `0x1dae2` wordt
de richting opnieuw berekend wanneer de lage framebyte AND 7 nul is.

De bodytabel is `0x21930`, `0x2195c` of `0x21988`, afhankelijk van LOD.
**De bodycall gebeurt vóór de guards en vóór eventuele beweging.**
De tekenargumenten gebruiken de vooraf gecachte keeperprojectie.

| Guard in oorspronkelijke volgorde | Echte vervolgactie |
|---|---|
| Wedstrijdstate niet nul | Vraag state 1; bewaar `0x1db50`; RTS. |
| Balflag bit 5 | Vraag state 12; bewaar `0x1db68`; RTS. |
| Balflag bit 4 en absolute bal-X ten hoogste `0x1c00` | Voer planner `0x22eea` uit; mode `0x48` vraagt state 10, andere modes state 2. |
| Werkelijke eigenaar heeft bezitbit 6 niet meer | Vraag state 1; bewaar `0x1dbc4`; RTS. |
| Wedstrijdstate is alsnog niet nul | Vraag state 1; bewaar `0x1dbda`; RTS. |
| Signed geometrieafstand kleiner dan `0x80` | Bewaar `0x1dc02` en keer terug; contact begint pas bij de volgende dispatch. |
| Verder weg en bal buiten de originele rechthoek | Vraag state 9; bewaar `0x1dd7e`; RTS. |
| Verder weg en bal binnen de rechthoek | Beweeg via `0x23448` met tegenstandersnelheid `+8`; bewaar `0x1dae2`. |

De rechthoekhelper `0x22bde` gebruikt unsigned absolute-word X in
`0x1864..0x1c00` en signed Y in `0x0c9c..0x1364`, inclusief de randen.
`NEG.W 0x8000` blijft `0x8000`; de C-code verbreedt dit niet naar een
andere wiskundige absolute waarde. Afstand, snelheid en verplaatsing
behouden de oorspronkelijke word-overloop. Deze benadering roept geen
extra veldbegrenzingshelper aan.

## Contact: twee acteurs en één bewaard A3

De nabije ingang **`0x1dc02`** controleert de wedstrijdstate opnieuw.
Daarna wordt de keepersnelheid nul en wordt de huidige eigenaar opnieuw
gelezen. Wanneer de keeper zelf al eigenaar is, stopt hij baltaak `0x1f`,
publiceert zo nodig matchstate 5 en bewaart **`0x0d01e600`**. Een eigenaar
van hetzelfde team vraagt state 1. Alleen de oorspronkelijke
tegenstandertak voert de volgende reeks uit:

1. Wis bezitbit 6 van de tegenstander en stop diens echte taak-ID.
2. Roep `0x2b22a` aan voor de bezit-/historieoverdracht; schrijf
   `0x41015d=ff` en wis balflag bit 3.
3. Zet de tegenstander-Y gelijk aan keeper-Y. Kopieer keeperfacing en
   tel `0x80` bij de lage facingbyte van de tegenstander op.
4. Reset keeperframe/countdown, kies voor iedere LOD **`0x21f14`** en
   wis contextbyte `+0x34`.
5. Teken de keeper via `0x228e2`. Zolang de resulterende signed
   animatie-index kleiner dan 2 is, teken ook de tegenstander via
   **`0x21380`**.
6. Bij index 2 en een nog nul zijnde contextbyte: zet tegenstanderbit 2
   in `+0x3d`, schrijf de keeperpointer naar `+0x82`, hervat de taak via
   `0xa36`, vraag de geregistreerde callback via `0xb8a`, vraag sound
   **`0x6c`** en verhoog de contextbyte.

De drie tabelparen zijn `(2,21fa)`, `(2,2202)` en `(16,220a)`, gevolgd
door `(0,0)`. De gewone tabelcyclus heeft 23 updates; de echte
geïnitialiseerde reeks vanaf index `ffff` / count 0 heeft **24
intervallen**. De eerste zes daarvan vragen ook een tegenstanderbody
aan. De callback volgt in de zevende contactinterval. Deze timing is
gemeten tegen de originele interpreter en in de natuurlijke opname.

### De afzonderlijke tekenroutine `0x21380`

De tegenstander wordt met zijn eigen wereld-XYZ geprojecteerd via
`0x45fa` en krijgt zijn oorspronkelijke draw-word via `0x4730`.
De graphic-ID is **`0x146e + (facingWORD >> 5)`**; hier staat geen
afronding met 16 en geen maskering naar acht richtingen. Het volledige
renderwoord komt uit tegenstander `+0x20`. Deze helper heeft geen eigen
zichtbaarheidsclip vóór `0x31a0`.

Een ongebruikelijk maar bewezen detail blijft behouden: `MOVEM.W`
sign-extendeert de oorspronkelijke hoogte naar D4.L. `0x45fa` laat D4
ongemoeid. De daaropvolgende **`MOVE.L D4,+0x54(A3)` schrijft daarom de
hoogte**, niet de berekende schaal in D0. De gebruikelijke betekenis van
dat veld elders mag deze instructie niet vervangen. De oracle controleert
ook negatieve hoogtes, volledige facingwoorden, cameragrensgevallen,
de projectiesentinels en long-overloop.

De gewone render-eventlijst behoudt alle zes oorspronkelijke
queueargumenten. Daarnaast geeft `draw_sources[event_index]` de
oorspronkelijke actor en diens wereld-XYZ mee. Een request van A3 mag
daardoor niet als tweede keeperpose worden verwerkt.

### Callbackacceptatie blijft zichtbaar

Eventkind **10** beschrijft de echte `0xb8a`-aanvraag: `id` is de taak-ID,
`address` de tegenstander en `p1` geeft aan of er werkelijk een callback
geregistreerd is. De host levert de actuele registraties als bitmasker.
De pendingbit- en pointerwrites gebeuren ook wanneer geen callback
geregistreerd is. De keepercode vertakt niet op het resultaat van `0xb8a`.

In de natuurlijke opname is taak **`0x15`** geregistreerd op
**`0x168d6`** in slot `0x40ab76`. De aanvraag wordt geaccepteerd; de
oorspronkelijke terugkeer-SR is `0x0008`. De validator controleert zowel
de registratie als de carry-uitkomst van het echte `0xb8a`. De volledige
callbackbody en de algemene taakstackallocator blijven afzonderlijke
scheduleronderdelen.

## Bereikt herstel en de echte overdracht naar vasthouden

Aan het einde van de contactanimatie schrijft `0x1dd26` het keeperteam
naar balflag bit 6, zet bal-XY op keeper-XY, balhoogte op `0x0100` en
balflag bit 3 aan. Daarna bewaart hij **`0x0501d914`** en doet RTS.
Het hoge byte vraagt state 5; de lage 24 bits behouden de directe
herstelingang. De volgende dispatch begint pas met dat herstel.

**`0x1d914..0x1da62` is volledig meegenomen.** Bij een conflicterende
wedstrijdstate tekent hij een standingbody, wist keeper-/balbezit en
vraagt state 1. Anders stopt hij baltaak `0x1f`, publiceert matchstate 5
alleen wanneer de wedstrijdstate nog nul is en zet keeperhoogte nul.

Buiten absolute keeper-X `0x1c00` kiest de code de bestaande held-body
`0x21f24/0x21f2c`, overlay `0x226f0` en vervolgens **`0x0201cace`**.
De bestaande originele draag-/terugkeeractie neemt het daarna over.
Twaalf aanvullende volledige instructiescenario's controleren deze
buitenroute tot haar daadwerkelijke held-dispatch.

Binnen het gebied selecteert **`0x21098`** de body en baloverlay uit
zes oorspronkelijke tabelgroepen. EC en team bepalen de keuze; de LOD-
takken verwijzen naar dezelfde tabellen. Elke herstelinterval vraagt
eerst plain baloverlay **`0x22a5c`**, daarna plain body **`0x22996`**.
De bal volgt keeper-XY, hoogte `keeperZ+0x40` en de oorspronkelijke
richtingsoffsets op **`0x1e72c`**. Helper `0x1fcda` begrenst alleen een
negatief resultaat-X; een positief resultaat buiten het gebied blijft
zoals in de ROM staan.

De geïnitialiseerde plain herstelreeks heeft **50 intervallen**. Haar
laatste interval bewaart **`0x0d01e60a`** en keert terug. Pas de volgende
keeperdispatch voert de bestaande held-initialisatie uit. In deze
contact-/herstelroute worden geen grondschaduw of extra effect toegevoegd.

## Aanvullend: de keeperlus tijdens de doelpuntketen

De geïntegreerde doelpuntketen bereikt ook **state 10**, waarvan de
tabelpointer op `0x1bf18` naar **`0x1e006`** wijst. Daarom bevat de nieuwe
module de afzonderlijke functie `powergoal_keeper_state10_continue`.
Deze behoudt het gewone `powergoal_keeper_result`-formaat en gebruikt
alleen de eigen keeperbody.

`0x1e006` reset de animatie en wist flags 5 en 7. De vervolgentry
**`0x1e018`** doet die reset niet opnieuw. Zij kiest de bestaande
`release_recovery`-bodytabel `0x21894/0x2189c/0x218a4`, kwantiseert
actor `+0x70` met de oorspronkelijke byteoptelling en tekent de body.
Daarna volgt de bestaande contacthelper **`0x213aa`** en eventueel de
echte claim via `0x2b22a`.

De volledige oorspronkelijke guards zijn behouden: context35 heeft
voorrang; een shot gebruikt absolute X `0x1400..0x1c00` en de echte
planner/mode48-keuze; bezit kan `0x0501d914` opleveren; de lofted-tak
gebruikt `0x22c1c` en zo nodig `0x231ce`. De latere tests op balsnelheid,
vluchtteller en afstand zijn signed waar de ROM signed vergelijkt.
De echte uitgangen vragen state 7, 2, 1 of 5, of bewaren de verpakte
bezitherstelingang. De bestaande argumentdragende contactgrenzen
`0x2b0f0/0x2b01e` blijven expliciet.

Bij **matchstate 2**, zonder een eerdere guarduitgang, bewaart de keeper
steeds **`0x1e018`** en doet een normale RTS/yield. Deze lus heeft geen
eigen eindtimer. Haar natuurlijke einde tijdens de onderzochte goalflow
komt van de wedstrijdcontroller:

| Oorspronkelijk frame | Gemeten gebeurtenis |
|---|---|
| 2707 | Goalcontroller bereikt `0xca22`; matchstate 2. |
| 2709 | Keeper `0x4138c8` begint daadwerkelijk op `0x1e006`. |
| 2709..3347 | 639 opeenvolgende inner calls; continuation blijft `0x1e018`. |
| 3347 | De wedstrijdcontroller vraagt de keepercallback aan nadat deze keeper zijn interval al heeft uitgevoerd. |
| 3348 | De keeper bereikt zijn werkelijk geregistreerde callback **`0x1bedc`**. |

`0x1bedc` test actor `+0x3d`, bit 0. Een gezet bit gaat naar `0x55e0`;
anders volgt de oorspronkelijke keeperreset **`0x1bdf8`**. In deze
opname is het bit nul. Het callbackverzoek mag niet met terugwerkende
kracht in de al afgeronde keeperinterval van frame 3347 worden verwerkt.
De volledige wedstrijdvolgorde staat daarnaast in
[goal-order-003](../captures/goal-order-003/run.json).

## Onafhankelijk bewijs

De gecombineerde suite voert **20.987 oorspronkelijke-instructiegevallen**
uit. De oracle laadt de echte MC68020-ROM en verandert **geen enkele
opcodebyte**. Aan de ingangen van externe sound-, task- en spritebodies
registreert zij de argumenten en volgt zij de echte gestapelde
returnpointer. Geometrie, claim, beweging, animatie, selectie, projectie,
guards en RTS-instructies voeren hun oorspronkelijke bytes uit.

De vergelijking omvat alle 128 KiB Work RAM, behalve 256 begrensde
synthetische stackbytes en de synthetische returnword; daarnaast de
RTS-stackdelta, stabiele basisregisters, live A3 zolang de nieuwe
state-6-coroutine dit register bezit, geordende events, volledige
renderargumenten en hun wereldbron. De 128 volledige contactscenario's
gaan door tot de echte held-initialisatie. De twaalf buitenroutes gaan
via de bestaande draagactie verder. State10 wordt ook over 180 echte
herhaalintervallen per team/LOD en een werkelijke guarduitgang getest.

### Natuurlijke state-6-opname

[keeper-state6-002](../captures/keeper-state6-002/run.json) gebruikt alleen
de eerder bewaarde gewone menselijke input en NVRAM-starttoestand.
Er zijn geen RAM-, ROM- of CPU-registerwrites. Zij bevat **84
opeenvolgende originele intervallen**, 141 spritecalls en alle
taak-/geluidsrequests, met volledige 128 KiB RAM- en 2 KiB
sound-shared-dumps vóór en na iedere interval.

| Interval | Oorspronkelijke mijlpaal |
|---|---|
| 1..9 | Benaderen; interval 9 bewaart `0x1dc02`. |
| 10 | STOP taak `0x15`, balclaim, keeperbody en afzonderlijke tegenstanderbody. |
| 10..15 | Zes oorspronkelijke tegenstanderbodycalls via `0x21380`. |
| 16 | Keeperbody, RESUME `0x15`, callback `0x15`, sound `0x6c`, in die volgorde. |
| 33 | Laatste contactbody en verpakte continuation `0x0501d914`. |
| 34 | STOP baltaak `0x1f`, MATCHWAKE `0x21`, baloverlay en eerste plain herstelbody. |
| 34..83 | Vijftig originele baloverlay-/bodyparen. |
| 83 | Laatste herstelpaar en verpakte `0x0d01e60a`. |
| 84 | Werkelijke held-initialisatie; taakcreatie `7` op `0x1091a`, overlay/body en continuation `0x1e7ea`. |

De vergelijking controleert keeper, echte tegenstander, context, bal,
de opgesomde globale velden en **2.046 producerbytes** van het
sound-shared-RAM per interval. De afzonderlijke audioprocessor mag zijn
twee-byte consumercursor op `+0x482` veranderen; die wijzigingen zijn
afzonderlijk gerapporteerd. Schedulerstack, algemene spriteallocator en
onverwante globals worden niet als volledige natuurlijke RAM-equivalentie
geclaimd. Alle bewaarde bestanden zijn met hun oorspronkelijke hashes
gecontroleerd.

De eerste poging
[keeper-state6-001](../captures/keeper-state6-001/run.json) bereikte de
specifieke caller niet binnen 24.000 attractframes. Zij blijft bewaard
als begrensde onvolledige poging en telt niet mee als actie- of
gameplaybewijs.

### Natuurlijke state-10-opname

[keeper-state10-001](../captures/keeper-state10-001/run.json) hergebruikt
de gewone `announcement_probe.lua`-input van de bewezen goalflow. De
**639 intervallen** lopen zonder samenvoeging van latere resumes tot de
echte callback. Er zijn 28 zichtbare bodyrequests; de overige calls
worden door de oorspronkelijke interpreter geclipt. Er zijn in deze
gemeten lus geen sound-, STOP-, RESUME- of MATCHWAKE-requests.

Alle relevante RAM-velden, de zes oorspronkelijke renderargumenten,
wereldbron, oorspronkelijke RTS-stackdelta en 2.046 shared producerbytes
worden vergeleken. De callbackregistratie is aan het begin `0x1bedc` en
is bij de gemeten callbackingang werkelijk geconsumeerd. Samen leveren
de twee complete opnamen **723 natuurlijke instructie-intervallen**.

### Native grensinvoer is afzonderlijk gelabeld

De daadwerkelijk bereikte M12-grens na 2.359 complete held-8-updates
staat in
[goal-keeper-native-m12-boundaries](../captures/goal-keeper-native-m12-boundaries/provenance.json).
Actor `0x4138c8`, context `0x40bf3c` en de volledige boundary-RAM worden
ook tegen originele instructies uitgevoerd. De bewaarde M12-bronnen en
read-only probe kunnen deze invoer onafhankelijk reproduceren. Dit is
expliciet een **native C-hostfixture**, geen originele MAME-opname.

## Integratie en beperkingen

De bestaande keeperdispatcher kan binnen dezelfde call op een nieuwe
inner entry stoppen nadat hij de oorspronkelijke statewrites al heeft
uitgevoerd. De host geeft precies die entry door aan de nieuwe module;
hij voert de dispatcher niet nogmaals uit. State-6-`handled=0` laat een
niet-eigen entry en RAM ongemoeid. `finished` betekent dat de familie
werkelijk een andere state/program heeft aangevraagd, niet dat de host
een extra reset of vervroegde volgende interval moet uitvoeren.

De `0x0501d914`-overdracht blijft binnen de state-6-familie. Haar
`0x0d01e600/0x0d01e60a`-uitgangen en de `0x0201cace`-draagroute gaan
naar bestaande originele continuations. STOP en RESUME moeten zowel
de individuele veldspelertaak als baltaak `0x1f` kunnen bereiken. De
host mag A3-renderrequests alleen aan de feitelijke rosteractor koppelen.

De preview bewaart per actor en layer de laatste toepasselijke
tekenrequest. De C-lijst en de opnamen bewaren de volledige oorspronkelijke
volgorde. Dit is nog geen vervanging van de volledige F3-renderqueue.
Het nieuwe bewijs reconstrueert evenmin de volledige scheduler,
alle voetbalregels, de complete schermcompositie of de audiomix.
Actuele geïntegreerde grenzen en aantallen horen bij het huidige
team-/native-rapport; historische M12-grenzen blijven herkomstbewijs.

## Reproduceren

Voer uit vanuit de projectroot met de in
[handoff.md](handoff.md) beschreven, vastgelegde dependencies:

```bash
PYTHONPATH=../powergoal-deps python3 scripts/validate_keeper_state6.py
```

Een nieuwe natuurlijke opname gebruikt telkens een nieuwe lege map:

```bash
LD_LIBRARY_PATH="$PWD/../mame-install/root/usr/lib/x86_64-linux-gnu" \
PYTHONPATH=../powergoal-deps python3 scripts/capture_keeper_state6.py \
  --mame ../mame-install/root/usr/games/mame \
  --out captures/keeper-state6-reproduction --human \
  --timeout 180 --max-frame 24000

LD_LIBRARY_PATH="$PWD/../mame-install/root/usr/lib/x86_64-linux-gnu" \
PYTHONPATH=../powergoal-deps python3 scripts/capture_keeper_state10.py \
  --mame ../mame-install/root/usr/games/mame \
  --out captures/keeper-state10-reproduction --timeout 180
```

De toolpaden zijn voorbeeldlocaties uit deze werkruimte; de overdracht
beschrijft ook installatie op een nieuwe plek. De runner bewaart de
concrete commandline, gewone inputs, bronkopie, ROM-hash, volledige
bestandsinventaris en begrenzingen bij elke opname. De validator compileert
haar eigen tijdelijke C-library en bindt het uitgevoerde rapport aan alle
gebruikte C/H- en Python-bronnen. Een `--skip-capture`-ontwikkelrun levert
geen onafhankelijk MAME-bewijs op.
