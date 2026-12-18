# Oorspronkelijke actorvolgorde en onafhankelijke AI-captures

Deze waarnemingen komen uit MAME 0.276 met de ongewijzigde Power Goal 2.5O-ROM.
De debugger gebruikt breakpoints, traces en debugger-temporaries. Autonome
captures hebben geen inputinjectie; menselijke captures herhalen het bewaarde
credit-/selectie-/richtingsscenario via gewone invoerpoorten en hetzelfde NVRAM.
De actuele M13-koppeling staat in [goal-host.md](goal-host.md);
[goal-task-order.md](goal-task-order.md) documenteert de nieuwe oorspronkelijke
doelpuntopnamen. De M12-tijdlijnen verderop blijven historische context. Native
updates zijn afzonderlijk van de oorspronkelijke framewoorden in de captures.

## Menselijke besturing of AI

Na reset `0x14ba8` test `0x14bf4` globaal `0x410126` en kan naar `0x150a8` gaan.
Anders controleert `0x14c00` het teken van actor byte `+1` en matchstate
`0x410090`. Alleen een menselijke actor met matchstate nul gaat naar `0x14c18`.
De andere route springt naar AI-initialisatie `0x2f758` en de AI-lus `0x2f77e`.
Een actor die in de host voorkomt, is dus niet automatisch menselijk bestuurd.

## Gemeten taakvolgorde

`captures/runtime-order-002` loopt van team 0 op `0x2bef6` tot de volgende
entry van dezelfde teamtaak. Binnen dit echte interval is deze volgorde gezien:

| Volgorde | Taak-ID | Actor(s) / functie |
|---|---|---|
| 1 | `0x20` | Team `0x4139c8`: nabijheidsvoorbereiding, selectie en inputkopie |
| 2 | `0x09..0x12` | Veldspelers `0x4123c8..0x412cc8` |
| 3 | `0x13` | Keeper `0x412dc8` |
| 4 | `0x20` | Team `0x413a48`: dezelfde soort teamtaak in een ander slot |
| 5 | `0x14..0x1d` | Veldspelers `0x412ec8..0x4137c8` |
| 6 | `0x1e` | Keeper `0x4138c8` |
| 7 | `0x1f` | Bal: `0x2a410`, daarna relaties via `0x2b924` |
| 8 | Diverse | Andere wedstrijd-, presentatie- en inputtaken vóór het volgende teaminterval |

Beide teamtaken hebben ID `0x20`; hun slots verschillen. Het longword op
`0x40e776` wijst het actuele taakslot aan; de ID staat op dat adres plus vier.
A6 is binnen sommige routines nul of een andere werkpointer en is niet
algemeen de huidige taakpointer. In deze opname staan de keepercontexten op
`0x40a73c` en `0x40bf3c`; zij staan ook in de bewaarde frame-2580-RAM.
Andere oorspronkelijke taakslots kunnen andere contextadressen gebruiken:
lees A6 uit de registers van de betreffende capture.

Dit bewijs betreft één vastgelegd interval. Het reconstrueert niet op zichzelf
alle schedulercondities, taskcreatie, interrupts of callbacks.

## Werkelijke menselijke selectiewisseling

`captures/selection-task-001` bevat twaalf `0x2bef6 → 0x2c508`-intervallen vanaf
frame 2503. De geselecteerde speler blijft `0x4124c8`. De zeventig intervallen
van `selection-task-switch-001` beginnen op frame 2515. In het achtste interval
verandert controller `0x413c48` van speler `0x4124c8`, rosterindex één, naar
`0x4123c8`, index nul. De selectievalidator vergelijkt alle 82 echte intervallen
met de C-selectie, naast de gevarieerde oorspronkelijke-instructiegevallen.

## Een echte aftrapontvanger speelt verder

`captures/ai-receiver-001` volgt de autonome ontvanger `0x4124c8`. De eerste
entry is `0x2f758`; daarna zijn 24 opeenvolgende yieldintervallen vastgelegd.
Eerst loopt hij via de gewone looprenderer, later volgt een lob-/pasactie.
MAME voert zijn volledige renderer en andere gametaken tussen de meetpunten uit.

`captures/ai-attack-movement-001` bevat zestien nauwere intervallen vanaf
`0x30c48`. De eerste vijftien eindigen bij tekenentry `0x17aa4`; het zestiende
eindigt op de gekozen actie `0x157b8`. De formatieberekening is vóór de
opgeslagen entry uitgevoerd. Aanvalbeslissing en beweging kunnen zo worden
vergeleken zonder de volledige cameralaag te vervangen.

`captures/ai-lob-action-001` volgt de volledige actie: dertig yields en daarna
resetgrens `0x14ba8`, samen 31 intervallen. De bal wordt op het achtste interval
vrijgegeven. De laatste AFTER-snapshot is een ongewijzigde kopie van het
FINISHED-meetpunt; `after_debug_label` bewaart die herkomst.

De afzonderlijke captures `ai-formation-001`, `ai-defense-001` en
`ai-set-piece-001` bevatten formatieberekening `0x33002`, verdediging `0x3127e`
en formatiebeweging `0x33236` tot hun afgebakende retour-/vervolggrens. Hun
vergelijking staat in de AI-supportsuite.

## Sinds M10: contactcaller, slachtoffer en keeperstate

De gewone animatierouter `0x17aa4` kan binnen dezelfde actorupdate naar de
contactsprong `0x32bd8` gaan. De host start die actie vóór een extra gewone
loopprojectie of yield. De oorspronkelijke actie bewaart haar D6-/D7-woorden
over de echte yields en eindigt met `RTS` op `0x32cd6`. Haar caller bepaalt
het vervolg:

| Caller | Oorspronkelijk vervolg na de actie | Hostcontract |
|---|---|---|
| AI-renderroute | Gestapelde return `0x2f7b8` of `0x2f7b0`, daarna `0x2f77e` | AI hervat dezelfde update, zonder choice-reset. |
| Menselijke uitvoering | `0x14c0c` roept `0x14c18` aan; via `0x14cc8 → 0x50f0 → 0x14cce → 0x17aa4` bereikt de actie de return `0x14c10`, daarna `0x14bf0` | De oorspronkelijke menselijke dispatch hervat dezelfde update, zonder volledige spelerreset. |

Het contact vraagt callback `0xb8a` voor de andere actor aan en zet diens
pendingbit 6. De eigen taak van die actor bereikt via `0x168d6` de reactie
`0x16ab2`; de oorspronkelijke gestapelde dispatcherreturn is `0x16948`.
De callback is geen recursieve onmiddellijke uitvoering van het slachtoffer.
De host vervangt alleen diens bestaande continuation en voert de reactie
uit zodra die actor aan de beurt is. In de huidige teamtijdlijn handelt de
latere actor `0x4133c8` op update 1193; slachtoffer `0x4125c8` was die update
al aan de beurt geweest en begint daarom op **1194**. Binnen die actorupdate
loopt ontvangstdispatch rechtstreeks door naar `0x16ab2`.

De voorwaartse val kopieert de volledige kijkrichting en herstelt snelheid
16 vóór iedere valbeweging. Levende D4-hoogte en actorhoogte blijven afzonderlijk
bewaard. De gemeenschappelijke lig-/opstaart eindigt met `JMP 0x14ba8`:
reset en AI-/menselijke dispatch horen bij dezelfde actorupdate. In de
teamtijdlijn voltooit de aanvaller op **1213** en het slachtoffer op **1279**.
De onafhankelijke natuurlijke captures bevatten **21** aanvaller- en **87**
slachtofferintervallen. Hun `contact_origin-workram.bin` heeft dezelfde
oorspronkelijke SHA256; de latere eerste slachtoffer-entry heeft zijn eigen
RAM-state. Zie
[contact-action.md](contact-action.md) en het
[bewijsrapport](../build/pwrgoal/contact-action/validation.json).

Keeperingang `0x1cfc6` wordt door de oorspronkelijke readycaller gekozen.
Na beeldselectie valt hij dezelfde interval door naar `0x1cfd4`. De
contact-/afweerhulp retourneert synchroon, waarna beweging en teller doorgaan.
Vanaf unsigned teller 24 begint bij matchstate nul direct het gedeelde opstaan
op `0x1cd94`. Bij een andere matchstate vraagt de code state 1 aan en retourneert;
de volgende dispatcher initialiseert die state en voert het bewaarde
opstaanadres niet blind uit. De **79 natuurlijke intervallen** in twee captures
bevestigen beide varianten; zie [keeper-jump.md](keeper-jump.md).

De **historische M10-keten** zonder toetsen stopte na **1.938** updates met
outcome `out` en matchstate 4. Externe routine en actor waren daarbij beide
nul; de host gaf die uitbal geen verzonnen actorentry. Met invoermasker 8
stopte M10 na **1.655** updates bij keeper **`0x1e364`**, actor `0x412dc8`.
Sinds M11 worden beide vervolgen uitgevoerd. De oude toestanden blijven reproduceerbare
native invoerfixtures, geen actuele stopgrenzen en geen oorspronkelijke
MAME-opnamen.

## Sinds M11: cornercallback en taken na de bal

De natuurlijke opname
[restart-corner-order-001](../captures/restart-corner-order-001/run.json)
bewaart 3.513 orderevents vanaf de werkelijk gekozen corner tot reset
`0x14ba8`. Zij schrijft geen game-RAM, ROM, CPU-registers of inputpoorten.
De debugger gebruikt uitsluitend breakpoints, logs en temporaries. De
volledige match-/actorvergelijking staat in het
[restartrapport](../build/pwrgoal/restart/validation.json); de routines en
registercontracten staan in [restart.md](restart.md).

| Deel van de gemeten volgorde | Oorspronkelijke taak of entry | Hostcontract |
|---|---|---|
| Bal | Taak `0x1f` | Fysica, relaties en veldverzoek vóór de volgende oorspronkelijke taken. |
| Aankondiging/flow | Taak `0x25` | De aankondiging beheert haar completionveld zelf. |
| Monitorworker | `0xe438`, taak-ID 7 | Eigen continuation en wait, na de bal en aankondiging. |
| Matchcontroller | Taak `0x21` | Loopt in de gemeten cornerverdeling als laatste van deze taken. |
| Latere richtingsworker | `0x1091a`, taak-ID 7 | Hergebruikt het vrijgekomen slot van de beëindigde aankondiging; eerste radiusstap gebeurt in zijn allocatieframe. |

De twee taak-ID-7-workers zijn afzonderlijke taken. De aankondiging en latere
richtingsworker zijn in deze keten niet gelijktijdig actief. De volgorde wordt
door de gemeten slots bepaald; dit bewijs vervangt niet de algemene scheduler,
taakallocator, interrupts of onbekende andere taakcombinaties.

Matchentry `0xd160` kiest de oorspronkelijke hervattingssoort en cornernemer.
De opname controleert de echte waits van één en dertig updates. Vanaf de
uitbal bereikt de callback de actor na 31 updates; de actor start op zijn
eigen beurt na 32 updates. De callback voert de corner dus niet recursief
binnen de matchtaak uit.

De host bewaart per actor de werkelijk geregistreerde `callback_entry`.
Een `REGISTER`-event werkt die entry bij. Een geaccepteerd verzoek voor
`0x168d6` wist de oude registratie en zet de nieuwe actorcontinuation klaar;
de oorspronkelijke pendingdispatch kiest vervolgens `0xe810`. De gevraagde
officialcallback voor taak `0x24` heeft in deze proef geen geregistreerde
handler en blijft ongeaccepteerd. De cornerroute loopt met dat oorspronkelijke
resultaat door; er wordt geen officialactie of klaarvlag gesimuleerd.

De corneractor bereikt na lopen en claim de echte aankondigingsgate.
CORNER/KICK gebruikt ID **+11 of −11, decimaal**. De permanente
[aankondigingssuite](../build/pwrgoal/announcement/validation.json) omvat
**3.505 gevallen**, waaronder beide tekens en beide screenflips. De worker
`0x1091a` beheert de richtingspunten, radius, readiness en teller. De actor
geeft de bal vrij op zijn oorspronkelijke trapmoment en eindigt via
`0x14ba8`. De host voert die reset uit, neemt de nieuwe registratie over en
hervat AI of menselijke besturing **in dezelfde actorupdate**.

De twaalf mogelijke indicatorrequests per worker hebben hun eigen wereld-X/Y,
renderwoord 0 en grondhoogte nul. De oorspronkelijke beelden
`0x0221..0x022a` staan los van body, baloverlay en schaduw. De host transporteert
ze via twintig kopwaarden en maximaal 48 regels van vier waarden:
`powergoal_demo_restart_snapshot(int32_t out[212])`. Buiten teammodus is die
snapshot geheel nul. [team-host.md](team-host.md) beschrijft de velden.

## Sinds M11: keepercaller, opvang en echte return

De oorspronkelijke readycaller `0x1c1ae` vraagt state 13 aan, bewaart
`0x1c1be` en keert naar `0x1bed0` terug. De volgende echte keeperdispatch
bereikt `0x1e364`. Dit verschilt van een verpakte held-continuation die
de benadering overslaat. Mode 2 gaat naar de afzonderlijke, nog externe
routine `0x1ec66`; de overige uitgevoerde modi behouden hun eigen
bewegings-, contact- en returntakken.

Een claim stopt baltaak `0x1f` en wekt matchtaak `0x21`. De claiminterval
eindigt werkelijk op `RTS 0x1e4a6`; opvangentry `0x1e520` begint pas in
de volgende interval. Na 29 tekenintervallen met baloverlay vóór body en de
oorspronkelijke zichtbaarheidstest volgt
de teller-nulinterval: alleen continuation `0x1e60a` schrijven en
`RTS 0x1e5fe`, zonder tekenen, facingstap of nieuwe balpositie. De volgende
dispatch begint het bestaande held-programma. Er hoort geen extra
hostreset, same-interval held-initialisatie of verpakte statewissel tussen.

De [keeperbenaderingssuite](../build/pwrgoal/keeper-approach/validation.json)
heeft **21.942** oorspronkelijke-instructiegevallen. De twee natuurlijke
opnamen [001](../captures/keeper-approach-001/run.json) en
[002](../captures/keeper-approach-002/run.json) hebben elk 98 intervallen en
herhalen dezelfde mode-1-keten. Zij bewijzen claim op 67, opvang op 68–96,
de tekenloze return op 97 en held-uitvoering op 98. Opname002 bewaart ook
de echte voorafgaande caller en taskstop/matchwake in de oorspronkelijke
eventvolgorde. Alle bodyrequests blijven in het bewijs behouden; de native
atlaspreview toont per actor het laatste bodybeeld en de laatste baloverlay.
Zie [keeper-approach.md](keeper-approach.md) voor de exacte bytes en scope.

## M12: hoge-balacties, levende registers en callerreturn

De vier nieuwe ingangen vormen twee families. `0x31c52/0x31c5a` gebruikt
de eigen bodyhelper `0x31e82`, landingstabel `0x31e08` en gedeeld herstel
`0x32e9a`, met de echte eind-RTS op **`0x32ed4`**.
`0x31f16/0x31f1e` gebruikt bodyhelper `0x321d0`, richtingherstel `0x3217c`
en herstel `0x32ee8`, met eind-RTS **`0x32f2e`**. De actie zelf voert
geen universele spelerreset uit.

| Actie-ingang | Oorspronkelijke JSR | Gestapelde actiereturn | Selectorresultaat |
|---|---|---|---|
| `0x31c52` | `0x2fcd6` | `0x2fcdc` | `BRA 0x2fe7e`, daarna `D0 = -1; RTS` |
| `0x31c5a` | `0x2fcbc` | `0x2fcc2` | Dezelfde selectorstaart |
| `0x31f16` | `0x2fd3a` | `0x2fd40` | Dezelfde selectorstaart |
| `0x31f1e` | `0x2fd30` | `0x2fd36` | Dezelfde selectorstaart |

De buitenste AI-call vervolgt dat resultaat via choice-reset `0x2f98a`.
De twee geneste aanvallende callers vervolgen via `0x3110e` of `0x3125e`:
actor `+0x28 = 0xffffff00` en `+0xc2 = 0xffff`, daarna terug naar de
AI-lus zonder choice-reset. De host bewaart welke caller werkelijk werd
gebruikt. Beide nieuwe native acties hebben de geneste aanvallende caller en
hervatten die **in dezelfde update**, zonder extra yield of `0x14ba8`.

De intervalstate bewaart levende D7 voor de oorspronkelijke woord-/hoogte-
integrator, A3 voor de hersteltabel en D5 voor de herstelpose. In de vlucht
vindt integratie vóór het bodyrequest plaats; body en conditionele
grondschaduw komen vóór de contacttest. De custombody schrijft de echte
XY-projectiecache en alleen bij een geslaagde clip de schaalcache.
De daadwerkelijke sound-/claim-/releasevolgorde blijft in de events behouden.
Een kandidaatbody is geen bewijs dat de oorspronkelijke renderer haar
sprite heeft gequeued.

De [hoge-balsuite](../build/pwrgoal/high-ball/validation.json) vergelijkt
**25.569 oorspronkelijke-instructiegevallen**, waaronder alle vier ingangen
en twaalf RTS-/selector-/callercontexten. Drie complete natuurlijke opnamen
bevatten **259 intervallen**: 87 vanaf `0x31c5a` en tweemaal 86 vanaf
`0x31f1e` en `0x31f16`. Zij bewaren alle registers, volledige 128 KiB RAM
en gedeeld geluids-RAM vóór en na iedere echte yield, plus de gestapelde
returns en alle zes argumenten van iedere oorspronkelijke spritequeuecall.
De uiteindelijke selectorreturn bereikt werkelijk `0x3125c` met `D0 = -1`.
De vergelijking gebruikt 875 benoemde Work RAM-bytes en 2.046 producerbytes
per interval; de RTS-/selectorstaart vergelijkt de volledige RAM en SP.

Een complete natuurlijke opname vanaf de letterlijke ingang `0x31c52`
ontbreekt nog. Twee attractpogingen en één onderbroken gameplaypoging blijven
als `complete: false` bewaard; zij tellen niet mee als voltooide acties.
De capturer controleert dat de volgende één-update-resume ook werkelijk het
volgende oorspronkelijke framewoord heeft. Een veel latere terugkeer naar
dezelfde PC wordt niet aan de eerdere actie vastgeplakt.
Zie [high-ball.md](high-ball.md), de
[capturebeschrijving](high-ball-captures.md) en de
[assemblykaart](../build/pwrgoal/high-ball/routine-map.json).

## Actuele geïntegreerde grenzen

De volgende tijdlijnen betreffen de nieuwe C-host; hun updatenummers zijn
geen oorspronkelijke MAME-framenummers. De teller telt alleen complete
updates. De poging die een externe ingang bereikt, verhoogt hem niet.

| Cornerketen zonder toetsen | Complete hostupdate of grens |
|---|---|
| Uitbal start oorspronkelijke hervatting | 1938 |
| Cornernemer gekozen, wait 30 | 1939 |
| Actorcallback gevraagd | 1969 |
| Actor begint `0xe810` | 1970 |
| Cornernemer claimt de bal | 2047 |
| CORNER/KICK-completion | 2112 |
| Richtingsworker gestart / gereed | 2113 / 2145 |
| Trapbeeldreeks gestart | 2205 |
| Bal vrijgegeven | 2234 |
| Reset `0x14ba8` en AI dezelfde update | 2270 |
| Hoge-balactie gestart | `0x31f16`, actor `0x4132c8`, op 2412 |
| Hoge-balclaim en schot | 2424 en 2428 |
| Landing en gedeeld herstel | 2445 en 2451 |
| Echte hoge-bal-RTS en AI | 2497, `0x32f2e`, zonder choice-reset |
| Volgende externe doelpuntcontroller | `0xca22`, actor `0x412fc8`, na 2.534 complete updates; matchstate 2, score 0–1 |

Met aangehouden invoermasker 8 begint keeperbenadering `0x1e364` op 1656.
De keeper bereikt zijn geplande positie op 1700. De andere actor begint
**`0x31c52`** op **1702**, actor **`0x412fc8`**. De keeper wint de bal op
**1713**, stopt de baltaak en bereikt opvang `0x1e520` pas de volgende
interval, **1714**, met geluid `0x6e`. De 29 opvangbeelden lopen tot 1742;
1743 is de echte tekenloze return, waarna 1744 het held-programma begint.
Intussen landt de veldspeler op 1735, begint gedeeld herstel op 1744 en
hervat AI via zijn eigen RTS op **1788**. Er wordt geen veldspelervrijgave
verzonnen voor de door de keeper gewonnen bal.

De keeper begint de uittrapreeks op 1983, geeft vrij met geluid `0x7c` op
**2020**, bereikt de nieuwe ontvanger op 2109 en is weer normaal op 2120.
De volgende externe keeperreactie is **`0x1daac`**, actor **`0x4138c8`**,
na **2.359 complete updates**, bij matchstate 0. De eindtellers zijn 6
veldspelervrijgaven, 6 contacten en 50 selectiewijzigingen; de inputloze
keten heeft 9 vrijgaven, 5 contacten en 29 selectiewijzigingen. Beide
actuele externe eindtoestanden blijven bevroren bij acht extra updateverzoeken.

De M11-grenzen `0x31f16` na 2.411 en `0x31c52` na 1.701 updates zijn
historische meetpunten en afzonderlijk bewaarde native invoerfixtures.
Zij zijn in M12 doorverbonden en gelden niet als actuele stopgrenzen.

De [native contractcontrole](../scripts/validate_restart_host_contract.py)
vormt het 27e scenario in de native suite. Zij controleert alle 25 moduswissels
met volledige snapshots, RAM en videomirror, de 212-int buffer met canaries,
de twaalf indicatorregels en zuiver lezende snapshots. De resultaten staan
in het [nativerapport](../build/pwrgoal/native-preview/validation.json), naast
de [teamtijdlijnen](../build/pwrgoal/team-host/validation.json). Deze native
tests voegen geen oorspronkelijke-instructiegevallen toe. Vaste camera,
beperkte hostplanner, niet uitgevoerde officials en onvolledige audio-engine
blijven afgebakende grenzen; een volgende onbekende actie wordt niet nagebootst.

## Reproductie

Elke capture bewaart volledige RAM vóór en na, registers, debuggercommando's,
inputprovenance waar van toepassing en een receipt. `update` in het receipt
begint bij één; filenames `before0000` en `after0000` beginnen bij nul. Latere
uitgebreide runs bewaren hun Python-capturer als `capture-source.py`.
`probe.debug` legt bij alle runs de werkelijke meetgrenzen vast.

Voer de opdrachten uit vanuit de projectmap. Vervang de absolute
voorbeeldpaden door de nieuwe installatiepaden; `../powergoal-deps` uit de
oude onderzoeksomgeving is geen vereiste archiefmap. Als de dependencies
in de actieve Python-omgeving zijn geïnstalleerd, laat je `PYTHONPATH` weg.
`LD_LIBRARY_PATH` is alleen nodig voor een losse MAME-installatie en moet
absoluut zijn, omdat de capturers MAME vanuit hun uitvoermap starten.
Setup en versies staan in [handoff.md](handoff.md).

De capturer weigert een bestaande niet-lege uitvoermap. Voorbeeld:

```bash
LD_LIBRARY_PATH=/absolute/path/mame-install/root/usr/lib/x86_64-linux-gnu \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_ai.py \
  --mame /absolute/path/mame-install/root/usr/games/mame \
  --kind attack --updates 16 --out captures/ai-attack-recheck
```

`--kind action --updates 96` legt de volledige lobactie vast; het aantal is
een bovengrens en het echte resetadres beëindigt de capture eerder.
`--kind selector --frame 2515 --updates 70` omvat de menselijke wisseling.
De waarden `order`, `formation`, `defense` en `set_piece` voor `--kind` leggen
de afzonderlijke grenzen vast.

De twee contactperspectieven en de keepervarianten hebben eigen capturers.
Gebruik iedere keer een nieuwe uitvoermap:

```bash
LD_LIBRARY_PATH=/absolute/path/mame-install/root/usr/lib/x86_64-linux-gnu \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_contact_action.py \
  --mame /absolute/path/mame-install/root/usr/games/mame \
  --kind action --out captures/contact-action-recheck
LD_LIBRARY_PATH=/absolute/path/mame-install/root/usr/lib/x86_64-linux-gnu \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_contact_action.py \
  --mame /absolute/path/mame-install/root/usr/games/mame \
  --kind victim --out captures/contact-victim-recheck
LD_LIBRARY_PATH=/absolute/path/mame-install/root/usr/lib/x86_64-linux-gnu \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_keeper_jump.py \
  --mame /absolute/path/mame-install/root/usr/games/mame \
  --out captures/keeper-jump-recheck
LD_LIBRARY_PATH=/absolute/path/mame-install/root/usr/lib/x86_64-linux-gnu \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_keeper_jump.py \
  --mame /absolute/path/mame-install/root/usr/games/mame \
  --frame 2000 --directed --out captures/keeper-jump-directed-recheck
```

`--directed` observeert de oorspronkelijke hoek-/seedvoorwaarden en verandert
de spelstate niet om de variant af te dwingen.

De M11-opnamen hebben eigen runners. Deze opdrachten volgen respectievelijk
de autonome matchkeuze, de matchkeuze met het behouden gewone invoerscenario,
de volledige corneractor, de echte taakvolgorde en de keeperbenadering:

```bash
LD_LIBRARY_PATH=/absolute/path/mame-install/root/usr/lib/x86_64-linux-gnu \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_restart.py \
  --mame /absolute/path/mame-install/root/usr/games/mame \
  --kind match --frame 1000 --out captures/restart-match-recheck --timeout 360
LD_LIBRARY_PATH=/absolute/path/mame-install/root/usr/lib/x86_64-linux-gnu \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_restart.py \
  --mame /absolute/path/mame-install/root/usr/games/mame \
  --kind match --human --frame 1000 \
  --out captures/restart-match-human-recheck --timeout 360
LD_LIBRARY_PATH=/absolute/path/mame-install/root/usr/lib/x86_64-linux-gnu \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_restart.py \
  --mame /absolute/path/mame-install/root/usr/games/mame \
  --kind corner --frame 1000 --out captures/restart-actor-recheck --timeout 360
LD_LIBRARY_PATH=/absolute/path/mame-install/root/usr/lib/x86_64-linux-gnu \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_restart_order.py \
  --mame /absolute/path/mame-install/root/usr/games/mame \
  --frame 1000 --out captures/restart-order-recheck --timeout 360
LD_LIBRARY_PATH=/absolute/path/mame-install/root/usr/lib/x86_64-linux-gnu \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_keeper_approach.py \
  --mame /absolute/path/mame-install/root/usr/games/mame \
  --frame 1000 --mode 1 --out captures/keeper-approach-recheck --timeout 360
```

`--human` herhaalt het bewaarde scenario via gewone inputpoorten en NVRAM;
het schrijft geen directe game-RAM-, ROM- of CPU-registerwaarden om een corner
af te dwingen. Zonder deze vlag volgen de restartrunners de autonome uitvoering.
`--mode 1` filtert alleen een werkelijk ontstane keepercontextmode.

De meegeleverde captures kunnen zonder draaiende MAME opnieuw met de C-port
worden vergeleken. Gebruik hiervoor de analyseomgeving:

```bash
python3 scripts/validate_restart.py
python3 scripts/validate_keeper_approach.py
python3 scripts/validate_announcement.py
```

De M12-hoge-balopnamen hebben een eigen runner. De volgende twee opdrachten
leggen de twee families vast via de bewaarde gewone invoer en de autonome
uitvoering; iedere uitvoermap moet nieuw en leeg zijn:

```bash
LD_LIBRARY_PATH=/absolute/path/mame-install/root/usr/lib/x86_64-linux-gnu \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_high_ball.py \
  --mame /absolute/path/mame-install/root/usr/games/mame \
  --family 31c52 --human --frame 2500 --max-frame 36000 --timeout 180 \
  --out captures/high-ball-31c52-recheck
LD_LIBRARY_PATH=/absolute/path/mame-install/root/usr/lib/x86_64-linux-gnu \
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/capture_high_ball.py \
  --mame /absolute/path/mame-install/root/usr/games/mame \
  --family 31f16 --frame 1000 --max-frame 36000 --timeout 180 \
  --out captures/high-ball-31f16-recheck
PYTHONPATH=/absolute/path/analysis-deps python3 scripts/validate_high_ball.py
```

`--family` laat beide ingangen van die familie toe. Een extra `--entry`
filtert een letterlijke ingang; dat garandeert geen volledige natuurlijke
actie vóór de harde grens. De exacte derde complete opname en de drie
onvoltooide pogingen hebben hun eigen commands, scenario's, runnerkopieën en
inventarissen in [high-ball-captures.md](high-ball-captures.md).

De native integratie en het aanvullende transport-/resetcontract worden
samen uitgevoerd door `python3 scripts/validate_native_preview.py`.
Die controle heeft geen MAME nodig en is afzonderlijk van de vergelijking
met oorspronkelijke instructies.
