# M19 — overtredingstaak `cdf0`, met echte stack en wachttijden

De [C-module](../logic/recovered_foul.c) vertaalt de matchtaak van
`cdf0` tot de oorspronkelijke taakexit `b18`: aanvaller afwachten,
bal loslaten, statistieken, drie andere spelers selecteren, beide
announcementtakken, herstelcallbacks en de speler voor de hervatting
selecteren. De oorspronkelijke penaltybranch naar `10e50` en de
bijzondere presentatiecall `d458` blijven expliciete grenzen. Een
onbekende D4.low stopt vóór de effectallocator `52be` zijn slot schrijft.

De [header](../logic/recovered_foul.h) bewaart de werkelijke D0–D7/A0–A6,
hun kennisbitmaskers, de originele continuation en de bytes die deze
matchtaak op zijn eigen stack zet. Hij bevat geen verzonnen fysieke A7
of oorspronkelijke schedulerrecords. De [instructieoracle](../scripts/validate_foul.py)
en het [resultaat](../build/pwrgoal/foul/validation.json) onderscheiden
gerichte oorspronkelijke instructieproeven, onafhankelijke MAME-proeven
en de nieuw gemeten natuurlijke uitvoering.

## Rechtstreekse assemblykoppeling

De [routinekaart](../build/pwrgoal/foul/routine-map.json) heeft 28 kleine
`asm_c_blocks`: originele adressen, opcodebytes, SHA-256, C-functie en
exact C-anker. De volledige oorspronkelijke body staat ook in de
[bewaarde MAME-listing](../build/pwrgoal/m18-host/next-boundary-assembly/mame/00cdf0-00d15c.asm).
Eindadressen hieronder zijn exclusief; `d15c` is een afzonderlijk volgend stubje.

| Originele code | C-blok / helper | Uitvoering |
|---|---|---|
| `cdf0..ce32` | case `cdf0` | Geluiden `03/87`, BYTE-flags, ballbit 3, bestaande `2b288` en echte `d400`-return `ce32`. |
| `ce32..ce5e` | case `ce32` | Cameradoelwoorden, actor-/team-/controllertellers, announcementgate. |
| `ce5e..ced0` | case `ce5e` | Officiële actor, aanvallerstate 1, drie spelers in state 2, LONG-stacklijst, taak `2c` met extra actorargument. |
| `ced0..ceee` | gesigneerde tellerbeslissing | Team `+0a < 5` en verhoogde actor `+30 >= 2` kiezen de severe-tak. |
| `ceee..cf6a` | cases `cef6..cf58` | Gewone tak: 10 ticks, announcements 13/14, 120 ticks, BYTE-wisactie en WORD-gate. |
| `cf6a..cfd4` | cases `cf58..cfca` | Mode-/RNG-/effectvoorwaarden, `52be`, effectwacht en echte externe `d458`-call. |
| `cfd4..d068` | cases `cfd4..d05a` | Extra statistieken, announcements 13/15, wachten op een nieuw bericht en daarna twee completionflags. |
| `d068..d0aa` | cases `d068/d072` | Announcementgate, eventueel `a8`, aanvallerstate 0 en spelers in omgekeerde stackvolgorde herstellen. |
| `d0aa..d0e6` | case `d0aa` | Exacte WORD-X/Y-begrenzing, inclusief negatie-overflow en `BMI`. |
| `d0e6..d15c` | cases `d0aa..d132` | Penaltybranch of gewone hervatting: victimteam, nearestselectie, readiness, state-3-callback en `b18`. |
| `503a..5070` | `distances` | Afstandscratch voor tien actors; gesigneerde gewrapte verschillen, kwadraten en `SWAP`. |
| `5070..5098` | `nearest` | Negen kandidaatchecks, eerste gelijke afstand wint; flags komen uit de actor-WORD. |
| `5098..50f0` | `select_three` | Drie selectierondes over tien actors, lijst `40fc66` en count `40fc92`. |
| `52be..52e4` | `effect` | Zestien slots van 32 bytes; pointertabel en drie echte WORD-registerkopieën. |
| `d3f6..d40c` | cases `d3fe/d400` | Negatieve actor-BYTE of positieve hoogte laat de taak één tick wachten. |
| `8252..827e` | cases `8256/825c/8274/8276` | Announcementstart, geneste returns en echte `974`-waits. |
| `6e68..6e76`, `6ec0..6ec8`, `d438..d44c` | camera-/geluidsblokken | Letterlijke cameradoelen `0078/0030`, flag 6 en conditioneel geluid `a8`. |

De effecttabel `52e4..5328` blijft data. Index 13 bevat `00013b8c`.
De reactietabel `5590..55e0` bevat voor states 1, 2 en 3 de ingangen
`dd90`, `e1de`, `e452`. Een callbackverzoek aan die handlers bewijst
hun uitvoering niet; de host moet iedere taak afzonderlijk bedienen.

## Eerste wait: de aanvaller is werkelijk nog bezig

De behouden M18-input staat na 6.835 volledige updates op matchstate 3.
Aanvaller `412ec8` zit nog in `16142`, met actor-WORD `a101` en hoogte 1.
`cdf0` laat eerst de huidige balbezitter los en doet vervolgens:

```text
ce24: A2 = LONG[410144]       ; aanvaller
ce28: A3 = LONG[410140]       ; controllerherkomst
ce2c: A0 = A2
ce2e: JSR d400               ; return ce32
d3fa: JSR 974, wait 1        ; return d3fe
```

De task-owned stack op die eerste yield is, van boven naar beneden,
LONG `0000d3fe`, WORD `0001`, LONG `0000ce32`. De speleractie wordt
hier niet gewist of gereset. De native host laat `16142` in zijn eigen
actorslot doorlopen en voert de matchtaak op slot `21` uit.

De huidige native integratie voltooit update **6.836** en stopt bij de
volgende poging op de reactie van slachtoffer `412cc8`, ingang
**`16cfe`**, vóór de matchtaak weer aan de beurt is. De bewaarde CDF0-state
staat daardoor nog op `d3fe`. De afzonderlijke volledige CDF0-proeven
zijn geen bewijs dat deze native wedstrijd al door alle callbacks heen loopt.

## Registers, caller en lijst op de stack

De echte matchdispatch `557c` doet `MOVE.W [410090],D0` en springt via
de tabel `555c`. Voor state 3 is D0.low dus 3, terwijl D0.high zijn
inkomende kennisstatus behoudt. Dit is afzonderlijk met de originele
instructies getest. `powergoal_foul_begin(...,NULL)` begint met onbekende
registers; de host kan het bewezen caller-WORD en mask `0000ffff` invullen.

**D7 behoort aan de matchtaak.** `5098` bewaart de inkomende D7 via
`MOVEM`. Op `ce9c` vervangt `MOVE.W D0,D7` alleen de lage helft door
het aantal geselecteerde actors. De hoge helft komt niet van de nog
actieve speler, een oude scoretaak of een inactieve cornercontext.

`MOVEQ #2,D0` vóór `5098` betekent door `DBRA` **drie** selecties.
De helper berekent tien afstandwoorden en markeert iedere geselecteerde
afstand als `ffff`. Daarna pusht de caller de actorpointers in de
selectievolgorde. `d090` haalt ze omgekeerd terug. Beide callbackreeksen,
alle andere actorwrites en de volledige bytes van deze lijst worden
gecontroleerd; een Python-lijst met dezelfde set spelers is onvoldoende.

Ook helperreturns staan op de stack. Wanneer `8256` een bestaand
announcement moet afwachten, blijft de return `825c` vóór de outer
return staan. `8276` pusht daar zijn eigen `8274`-return en wait-WORD
bovenop. De native state bewaart precies deze bytes relatief aan de
ingangsstack, zonder een absolute A7 te verzinnen.

De natuurlijke opname laat bovendien zien dat de oorspronkelijke scheduler
het gepushte wait-WORD naar nul aftelt voordat `ADDQ.W #2,SP` het opruimt.
De native adapter bewaart de aangevraagde duration en consumeert die pas
op de volgende door de host toegestane tick. Hij simuleert geen originele
taakrecord of schedulerstack om deze wachtduur heen.

## Breedtes en takken die bij een herbouw behouden moeten blijven

De gewone tak wacht tien ticks, vraagt announcements 13 en 14 aan,
vraagt de `2c`-callback, wacht 120 ticks en doet dan **`SF.B 4123c2`**.
Die BYTE-wisactie laat `4123c3` staan. De daaropvolgende `TST.W 4123c2`
kan daarom nog steeds niet-nul zijn. Er volgt in alle gevallen eerst
een één-tickwait vóór deze WORD-test. Geluid `b4` stopt pas daarna.

De severe-tak verhoogt actor `+34`, team `+0a` en bij een niet-negatieve
controllerpointer diens `+1a`. Na announcements 13 en 15 wacht hij
eerst totdat announcement-WORD `410162` **niet nul** wordt, en daarna
via `8276` totdat het weer nul is. Vervolgens moeten BYTE `410152`
en WORD `4123c2` allebei nul worden. De oracle levert zulke externe
workerwijzigingen uitsluitend op expliciet beschreven echte gates.

Alle tellers blijven WORDs en wrapppen. De team-/actorvergelijkingen
zijn gesigneerd. De effectdrempel `4106dc >= 0028` gebruikt een
unsigned vergelijking. Het gewone effectonderzoek leest alleen de lage
twee bits van RNG-WORD `40e860`; hier vindt **geen RNG-stap** plaats.

De X-clamp heeft een echte overflowrand: `NEG.W 8000` blijft `8000`,
waarna signed `BLE 1c00` waar is. Deze waarde blijft dus staan.
Voor Y kiest de code zijn vervangingswaarde met de **N-flag na
`CMP.W #1000,D0`**, gevolgd door `BMI`; dit is bij overflow niet hetzelfde
als een gesigneerde vergelijking `y < 1000`. De latere onder-/bovengrens
gebruikt wel gesigneerde branches.

`5070` berekent afstanden voor tien spelers maar door `MOVEQ #8,D1`
slechts **negen** selectiekandidaten. Zijn resultaatflags volgen uit
`TST.W (A0)`, niet uit afstand D0. De gekozen speler, point-registers
en poolpointer blijven over eventuele waits behouden.

## Grenzen die zichtbaar blijven

| Grens | Behouden contract | Hervatting |
|---|---|---|
| `1886`, `1a4e` | Geordende oorspronkelijke sound-ID's. | Bestaande audioadapter; geluids-CPU blijft een andere scope. |
| `b8a` | Callback-ID, bedoelde actor, extern aangeleverde registratiebit. | Handler draait als eigen oorspronkelijke taak. Deze body gebruikt het callbackresultaat niet voor een branch. |
| `aee`, taak `2c` | Extra LONG op `SP+6` is de actorpointer. | Geen verwarring met een routine-entry; host koppelt de echte bestaande worker. |
| `a80`, taak `25` | Announcement-WORD staat al op `410162`. | De bestaande announcementtaak bedient de handshake. |
| `52be` bij onbekend D4.low | Exacte call-entry, return `cfa2`, overige registers en geselecteerde pointers. | `powergoal_foul_supply_d4` vereist aantoonbaar bekende lage 16 bits; daarna loopt de originele allocator. |
| `d458` | Echte JSR-return `cfb8`, alle live registers en stackpointers. | `powergoal_foul_return_external` vereist de werkelijk teruggegeven registers. Het voert geen presentatiebody uit. |
| `10e50` | Directe penaltybranch, slachtoffer in A3, clampwrites al uitgevoerd. | Geen fictieve RTS naar CDF0. Penaltycontroller is een afzonderlijke vertaalstap. |
| `b18` | Werkelijke taakexit na de laatste callbacks. | Geen synthetische spelerreset of extra yield. |

De effectallocator kopieert WORD D2/D3/**D4** naar slot `+4/+6/+8`.
D4 wordt door CDF0 niet geïnitialiseerd. Een representatieve nul bij
mask nul mag dus niet als originele effectdata worden geschreven.
De API stopt daarom vóór `52be` zolang de lage D4-bits niet allemaal
bekend zijn. De gerichte proeven variëren echte bekende D4-waarden en
controleren zowel lege slots als een volle pool van zestien slots.

## Bewijs en opnieuw uitvoeren

De definitieve nieuwe suite bevat **2.873 geslaagde vergelijkingen**:
2.560 gerichte oorspronkelijke-instructiegevallen en 313 gemeten
natuurlijke MAME-intervallen. De zestien onafhankelijke geïnjecteerde
MAME-intervallen zijn een extra controle en worden niet dubbel geteld.

De gerichte suite heeft 21 klassen: beide takken, tellerwrap en
gesigneerde grenzen, eerste readiness, originele `557c`-caller, selecties,
alle nested announcements, 120/1-wait, effectslots en onbekende D4,
externe `d458`-return, severe-handshakes, LIFO/callbackvolgorde,
X/Y-overflow, penaltybranch en de ontvanger voor de hervatting.
Zij vergelijkt alle 128 KiB Work RAM behalve de gereserveerde
teststackomgeving; de taak-eigen actieve stackbytes worden apart exact
vergeleken. D0–D7 en A0–A6, oorspronkelijke waitargumenten en geordende
events worden eveneens volledig vergeleken.

Zestien gerichte intervallen lopen daarnaast onafhankelijk in MAME 0.276.
Dat zijn geïnjecteerde beginfixtures met zichtbare helpergrenzen; zij
tellen niet nogmaals bij de gerichte case-totalen. De tijdelijke full-RAM
outputs zijn ongeveer 2 MiB en worden na vergelijking verwijderd.

De nieuwe natuurlijke opname volgt taakslot `40e378` van `cdf0` tot
`b18`, zonder RAM-, ROM- of registermutaties. De vergelijking gebruikt
313 gemeten intervallen en per interval de daadwerkelijke BEFORE-input,
waarin de andere originele taken hun werk al hebben gedaan. Zes
logische gebieden, samen 7.520 bytes per interval, plus alle 15 registers,
de task-owned stack en wait/returncontracten worden gecontroleerd.
Dit is **geen** claim dat alle Work RAM voor ieder natuurlijk interval
is opgenomen. De scheduler-/soundbodies en andere workers worden door
deze C-module niet gereconstrueerd. De eventregistratie bevat bij de
gecorrigeerde opname de echte callback-/taskargumenten vanaf de stack;
de callback-success-Cflag is niet gemeten en blijft een extern contract.

De eerste opname had D0.low ten onrechte onder een callback-`id`-veld
staan en miste de taakstackargumenten. Die originele bytes blijven
ongewijzigd en worden niet als argumentbewijs gebruikt. De gerichte
tweede opname herhaalt dezelfde input met gecorrigeerde meetvelden.
Alleen de werkelijk vergeleken geselecteerde opname telt mee in het
actuele rapport; er is geen dubbele telling van beide opnames.

```sh
. /path/to/powergoal-tools/env.sh
python3 scripts/validate_foul.py --natural captures/m19-cdf0-compact \
  --out build/rebuilt-evidence/foul/validation.json
```

`--quick` verkleint alleen de gerandomiseerde gerichte klassen;
`--skip-mame` slaat de onafhankelijke geïnjecteerde MAME-proeven expliciet
over. `--out` kiest een nieuwe rapportmap voor een heruitvoering.
De oracle controleert de ROM-SHA-256, kritieke opcodevormen, alle
inputidentiteiten en de exacte C/header/validatorbronnen vóór en na
de run. Grote historische framedumps zijn geen vereiste.
