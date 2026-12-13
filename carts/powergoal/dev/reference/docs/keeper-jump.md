# Sprongafweer `0x1cfc6`: selectie, contact en echte einddispatch

M10 vervolgt de keeperingang **`0x1cfc6`**, die de neutrale M9-teamproef na
1.912 complete updates werkelijk bereikte. De keeper kiest zijn oorspronkelijke
sprongafweer, doorloopt de hoogte-/contactlus en vervolgt via het bestaande
opstaan en state9, of via de oorspronkelijke directe aanvraag van state1.
Deze uitbreiding staat in `logic/recovered_keeper.c`; de publieke API en de
bestaande eventstructuur blijven gelijk.

De [routinekaart](../build/pwrgoal/keeper-jump/routine-map.json) koppelt
`jump_select` en het nieuwe deel van `powergoal_keeper_continue` rechtstreeks
aan hun ROM-bytes, assemblybereiken, tabellen en
[validatierapport](../build/pwrgoal/keeper-jump/validation.json).
De centrale [assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html) neemt beide
records op naast de eerder gereconstrueerde keeperroutes. De concrete
referentie is Power Goal2.5O, SHA256 van de eerste1MiB:
`3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.

## Werkelijke caller en bewaarde context

De ready-caller **`0x1c714`** zet actorflag7 en reset de animatietellers.
De hogere positieve modes gaan naar de reeds gereconstrueerde duik
`0x1cc36`. Voor de gewone lage route maakt hij contextsnelheid `+0x26`
nul. Een bal met hetzelfde team maakt bovendien de bestaande jump-/wachtwaarde
`+0x24` nul. De branch op **`0x1c756`** kiest `0x1cfc6` uitsluitend wanneer
`context+0x24 != 0`, byte `context+0x33 == 0` en de unsigned randombyte
op **`0x40e860`** groter is dan actorstat **`+0x47`**.

De nieuwe ingang gebruikt **A2 voor de actor**, **A6 voor de58-byte
keepercontext** en **A5=`0x410000`** voor globaal spel-RAM. Er is geen
verborgen inkomend D-register nodig. De actie behoudt het oorspronkelijke
vervolg in actor `+0xde` en de gevraagde/actieve states in `+0xe2/+0xe4`.
De bewegingssnelheid is bij deze werkelijke caller al nul; de afzonderlijke
bewegingsstaart bewaart ook voor andere expliciete RAM-inputs de originele
woordarithmetiek.

| Ingang | Contract |
|---|---|
| `0x21514` | Synchrone keuze van bodytabel en afweervariant |
| `0x1cfc6` | Selectie, animatiereset en directe eerste spronginterval |
| `0x1cfd4` | Hoogte, schaduw, contact, afweer, beweging en teller |
| `0x1d018` | Bewegingsstaart na de eventuele afweerhelper |
| `0x1d02a`, `0x1d032` | Unsigned fasegrens en matchstate-afhankelijk einde |
| `0x1d04c` | Rechtstreekse sprong naar het bestaande opstaan `0x1cd94` |
| `0x1d050` | Bodyverzoek, tellerverhoging en oorspronkelijke RTS |

## Selectie op de actuele balhoek

De private C-helper `jump_select` vertaalt **`0x21514..0x2162e`**. Hij
leest de actuele lage hoekbyte van de bal op **`0x413b69`**, de bestaande
randombyte op **`0x408115`**, het team-bit van de actor en LOD op
`0x40fc48`. Dit is een andere randombron dan de voorafgaande ready-keuze.

De teams gebruiken twee verschillende vergelijkingscontracten:

| Team-bit | Oorspronkelijke hoektak voor een gerichte kandidaat |
|---|---|
| 0 | `(ball_angle + 32) modulo256 < 64`, unsigned |
| 1 | De signed byte van `(ball_angle - 32) modulo256 >= 64` |

Team0 accepteert dus hoekbytes224..255 en0..31; team1 accepteert96..159.
De gerichte kandidaat blijft alleen actief wanneer **`seed & 7 == 0`**.
Anders kiest dezelfde routine alsnog de gewone variant en wist zij
contextbyte `+0x32`. De gerichte variant schrijft die byte naar1. De
selectie wijzigt alleen deze contextbyte en actorpointer `+0xe6`; de caller
reset daarna afzonderlijk frameindex `+0x58` en countdown `+0x5a`.

| Variant | LOD0 | Andere LOD | Betekenis van `context+0x32` |
|---|---|---|---|
| Gewone sprongafweer | `0x21f74` | `0x21f80` | 0, bestaande gewone afweertak |
| Gerichte sprongafweer | `0x21f8c` | `0x21fac` | 1, bestaande gerichte afweertak |

Deze pointertabellen worden door de oorspronkelijke **`0x228e2`**-
interpreter uitgevoerd. De twee gewone tabellen bevatten twee frame-/duurparen
plus sentinel; de gerichte tabellen bevatten zeven paren plus sentinel.
De animatieteller en de actieteller zijn verschillend: de volledige tabellen
hebben respectievelijk34 en31 sequentieupdates, terwijl de sprongactie zelf
bij zijn eigen24-grens eindigt. De actie wacht niet op het bereiken van de
animatiesentinel.

De nieuwe familie `jumping_deflection` staat in de
[keepergalerij](../build/pwrgoal/keeper-animations/index.html). De
selectormetadata wordt bovendien gekoppeld aan alle **12.288 expliciete
ROM→C-mappings** in `selector_21514.mappings` van het actievalidatierapport.
Daar staan team, balhoekbyte, seedlaag3, LOD, gekozen `E6` en contextbyte32.
Er is geen nieuwe of vereenvoudigde animatie-API nodig.

## Eén oorspronkelijke spronginterval

Na de eenmalige selectie en animatiereset valt `0x1cfc6` direct door naar
`0x1cfd4`. Iedere interval voert dezelfde oorspronkelijke volgorde uit:

1. Lees de actorhoogte via de signed woordteller `context+0x12`.
2. Projecteer actor-XY op de grond en vraag schaduw `0x3d5` aan.
3. Voer de gewone keepercontactroutine **`0x213aa`** uit.
4. Vraag bij een echte treffer sound `0x6f` aan, plaats de bal via
   **`0x21770`** en voer afweerhelper **`0x2162e`** uit.
5. Verplaats de actor via **`0x23448`** en begrens hem via **`0x16f6e`**.
6. Test de unsigned actieteller tegen24; teken alleen op de doorgaande tak
   de body via `0x228e2`, verhoog de teller en keer met RTS terug.

Deze actie gebruikt de gewone, snelheidsafhankelijke contactrechthoeken en
relatieve signed hoogtelimiet **544**. De duikrechthoek van `0x213ce` uit
M9 wordt hier niet gebruikt. De oorspronkelijke match-, actor-, bal- en
bezitguards blijven actief. De afzonderlijke eigen-team-clearancebranches
blijven hun echte externe adressen en argumenten melden.

`0x2162e` is dezelfde synchrone helper als in de eerdere afweerketens.
Hij ontvangt hier de zojuist gekozen contextbyte32, vraagt zijn eigen
sounds **`0x89` en `0x6b`** aan en berekent de oorspronkelijke afweerhoek,
snelheid, impuls, bezitflags en contactgeschiedenis. De caller vervolgt
meteen op **`0x1d018`**. Hij voegt geen recoilstart of extra yield toe.
Details van de balhelper staan in [keeper-deflect.md](keeper-deflect.md).
De vrije baltaak blijft lopen: deze afweer vraagt geen keepervangst-pauze aan.

## Hoogtecurve en de24-grens

De structuur begint op `0x227dc`; de **24 gewone hoogtewoorden** beginnen
op **`0x227e6`** en eindigen exclusief op **`0x22816`**. De curve loopt van
69 naar een maximum432 en terug naar69. De lookup vindt plaats vóór de
fase-eindtest. Daardoor leest de interval met teller24 nog het woord
**`0x000e` op `0x22816`**, de header van de volgende structuur.

De reconstructie bewaart deze daadwerkelijk uitgevoerde read. De kaart
noemt hem afzonderlijk als aangrenzende header-read; hij wordt niet als een
bedoelde25e hoogtecurvestap beschreven. Ook de contacttest vindt nog plaats
met deze tijdelijke hoogte14, voordat de eindtak actorhoogte nul maakt.
De instructietests controleren de hoogtetabel, deze grensread, signed
indexering en relatieve contacthoogtes direct op hun onderscheidende randen.

Vanaf een beginteller0 loopt de actie door de intervallen met teller0..24.
Zonder vroeg externe contactbranch levert dat **25 schaduwrequests** op.
De gewone bodycall volgt alleen bij teller<24. De laatste interval kan wel
een bodyrequest uit de aansluitende opstaart bevatten.

## Twee verschillende oorspronkelijke eindes

| Voorwaarde bij unsigned teller≥24 | Werkelijk vervolg |
|---|---|
| Matchstate op `0x410090` is0 | Hoogte nul; dezelfde interval via `0x1d04c` naar `0x1cd94`; sound `0x6d`, get-upselector `0x20ec8` en eerste opstaanbody. |
| Matchstate is niet0 | Hoogte nul; state1 aanvragen en `+de=0x1d04c` bewaren; RTS zonder de opstaart uit te voeren. |

De tweede tak is essentieel: het opgeslagen adres `0x1d04c` betekent hier
niet dat de volgende update noodzakelijk die label uitvoert. Omdat de
gevraagde state is veranderd, kiest de oorspronkelijke dispatcher eerst de
state1-initialisatie. De native keeperdispatcher bewaart dat onderscheid.
Een host mag de oude vervolgpointer niet zonder zijn statecontract uitvoeren.

De eerste tak gebruikt het reeds gereconstrueerde opstaan. De echte
terminale animatieflag vraagt state9 aan; de daaropvolgende dispatcher
voert zijn bestaande beslissingen uit. De nieuwe actie reset de keeper niet
zelf naar een normale startpose. De afzonderlijke routine **`0x1d062`**
begint na deze actiebereiken en hoort niet bij deze sprongafweer.

## Rendercontract en overgangsinterval

De schaduw heeft eventsoort9, graphic `0x3d5`, renderwoord0 en wereld-XY
van vóór de beweging, op grondhoogte0. De bodycall staat na beweging,
maar gebruikt de al eerder door de buitenste keeperloop gecachte
projectievelden. De nieuwe hoogtelookup veroorzaakt geen nieuwe bodyprojectie
in de actieroutine zelf.

Daardoor kan op de eerste interval de actorhoogte69 zijn terwijl de
bodyrequest nog de projectie met eerdere hoogte0 gebruikt. Op de laatste
spronginterval kan de opstaanbody al actorhoogte0 zien terwijl zijn projectie
nog bij de vorige spronghoogte69 hoort. De schaduw die eerder in diezelfde
interval werd aangevraagd blijft behouden.

De natuurlijke capture001 bewijst op interval25 exact:
**schaduw `0x3d5` → sound `0x6d` → opstaanbody `0x2090`**. Op interval26
is alleen de opstaanbody aanwezig. Capture002 bewijst de andere eindtak:
op interval25 is er **uitsluitend de schaduwrequest**, gevolgd door de
state1-aanvraag; de normale body wordt pas tijdens de volgende echte
state1-update getekend. Beide captures vergelijken alle zes ruwe argumenten
van hun spritecalls en de volgorde ten opzichte van sound en schaduw.

De keeper-atlaspreview bewaart de laatste body-/balpose per actor/layer en
heeft een apart schaduwkanaal. De oorspronkelijke eventstroom en captures
bewaren de volledige requests. Een volledige vervanging van de F3-queue,
bewegende camera en uiteindelijke schermopbouw blijven afzonderlijk werk.

## Oorspronkelijke-instructievergelijkingen

De permanente receipt bevat **32.369 geslaagde gevallen**, **398.845
originele memorywrites**, **29.476 callargumentvergelijkingen** en nul
onverwachte writes.

| Groep | Gevallen |
|---|---:|
| Alle team-/balhoek-/seedlaag3-/LOD-selectormappings | 12.288 |
| Alle256 seedbytes en afwijkende LOD-waarde | 1.024 |
| Werkelijke ready-callerguards | 96 |
| Volledige sprongacties en oorspronkelijke herstel-/state-dispatch | 17.760 |
| Hoogtetabel, aangrenzende header en contacthoogtegrenzen | 240 |
| Beweging, tellergrenzen en matchstate-eindtakken | 960 |
| Exacte opgeslagen M9-native grensinput | 1 |

De doorlopende actiegroep bevat384 scenario's over beide teams, drie LODs,
acht richtingen, twee selectietakken en treffer-, misser-, anderbezit- en
matchwijzigingsvarianten. Iedere interval wordt vergeleken met de
ongewijzigde MC68020-instructies op dezelfde begin-RAM. De vergelijking
omvat het hele128KiB Work RAM buiten256 begrensde stackbytes en het
synthetische retourwoord, originele RTS/SP, write-adressen en geordende
callargumenten. Alleen de benoemde sound/task/effect/sprite-allocatorbodies
zijn afgebakende externe call-events. Contact, balarithmetiek, beweging,
animatie-interpreters, camera-instructies en callerbeslissingen blijven
originele instructions in de oracle.

De vijf bestaande keeperregressies zijn opnieuw uitgevoerd op dezelfde
finale core: **4.679 gewone keepergevallen,4.464 releasegevallen,3.100
lofted-callergevallen,9.172 afweergevallen en31.479 duikgevallen**. Alle
rapporten bevatten actuele bron-/headerhashes en bevestigen dat die bronnen
tijdens hun run onveranderd bleven.

### Exacte native grensfixture

`captures/keeper-jump-native-m9-001` bevat de werkelijke M9-hostinput voor
actor **`0x412dc8`**, context **`0x40a73c`**, na1.912 complete updates
zonder toetsen. Haar metadata benoemt expliciet
`native_M9_host_fixture_not_original_MAME_evidence`. De eerdere archief-,
binary- en bronhashes en de exacte RAM-bytes blijven daarbij bewaard.

Die concrete input kiest de gerichte variant: team0, balhoekbyte `0xfb`,
seed248 met lage drie bits0 en context32=1. De eerste hoogte69 geeft met
balhoogte570 een relatief verschil501, binnen de gewone limiet544. De
originele eerste interval vraagt daarom meteen `0x6f,0x89,0x6b` aan.
De fixture is verplicht voor de validator en wordt met zijn geïnventariseerde
checksums gecontroleerd. Zij is input voor een vergelijking met originele
instructies, geen onafhankelijke MAME-run.

## Twee natuurlijke MAME-opnamen

De twee nieuwe captures omvatten samen **79 oorspronkelijke intervallen**.
Ze starten vanuit lege, geïsoleerde configuratie/NVRAM en veranderen geen
spel-RAM, ROM, registers of inputpoorten. De optie `--directed` observeert
alleen daadwerkelijk bereikte team0-hoek-/seedinputs die de gerichte
selectie opleveren; zij schrijft deze waarden niet zelf.

| Capture onder `captures/` | Intervallen | Spritecalls | Schaduwen | Werkelijk verloop |
|---|---:|---:|---:|---|
| `keeper-jump-001` | 53 | 41 | 25 | Gewone `0x21f80`-variant; treffer op1; opstaan25; state9-aanvraag52; echte state9 vraagt state1 op53. |
| `keeper-jump-002` | 26 | 25 | 25 | Gerichte `0x21fac`-variant; treffer op1; matchstate4 vóór het einde; state1-aanvraag25; echte state1 vraagt state12 op26. |

De eerste soundreeks is **`0x6f,0x89,0x6b,0x6d`**; de tweede is
**`0x6f,0x89,0x6b`**. De ontbrekende get-up-sound in de tweede opname is
het oorspronkelijke matchstate-afhankelijke eindgedrag. Beide opnamen
bewijzen hun werkelijke actor-/context-/bal-/vorige-eigenaarstate en
betrokken globale velden binnen expliciet gerapporteerde RAM-bereiken.
Op hun laatste interval omvat die scope respectievelijk1.247 en991
Work-RAM-bytes; volledige voor-/na-RAM blijft bij iedere interval bewaard.

Alle2.048 bytes gedeeld sound-RAM worden vastgelegd. De native producer
vergelijkt **2.046 main-CPU-producerbytes** en bewaart de twee onafhankelijk
beheerde audio-CPU-cursorbytes op `0x482..0x484` apart. Beide captures
hebben één oorspronkelijke cursorverplaatsing op interval1, die in het
rapport staat. Dit bewijs omvat geen volledige audio-CPU, schedulerstacks,
rendererallocator of audiomix.

Elke opname bevat de werkelijk gebruikte runnerbron, debuggercommando's,
registergrenzen, volledige RAM voor/na iedere interval, logs, configuratie,
NVRAM, runtimeargumenten en SHA256-inventaris. De vernieuwde capture- en
validatiescripts zijn daarmee in een nieuwe conversatie te gebruiken zonder
informatie uit deze chat.

## Opnieuw uitvoeren en actuele integratiegrenzen

```bash
PYTHONPATH=/pad/naar/analysis-deps python3 scripts/validate_keeper_jump.py
```

Voor een nieuwe onafhankelijke gerichte opname:

```bash
python3 scripts/capture_keeper_jump.py \
  --mame /pad/naar/mame --frame 2000 --directed \
  --out captures/keeper-jump-new
PYTHONPATH=/pad/naar/analysis-deps python3 scripts/validate_keeper_jump.py \
  --capture captures/keeper-jump-new
```

Gebruik een nieuwe lege uitvoermap. Indien nodig moet `LD_LIBRARY_PATH`
een absoluut pad naar de MAME-bibliotheken bevatten, omdat de runner MAME
vanuit zijn eigen uitvoermap start. Omgevingsherstel staat in
[handoff.md](handoff.md).

De historische M10-teamproef vervolgt deze actie vanaf update1913 en
bereikt op update1938 de echte **uitbaluitkomst3 met matchstate4**. Dat was
toen een regelhervattingsgrens zonder verzonnen externe actor- of routinepointer.
De M10-invoer8-proef bereikte de afzonderlijke keepergrens **`0x1e364`**.
M11 reconstrueert die keeperactie; zie[keeper-approach.md](keeper-approach.md).
De actuele volledige hostmetingen staan in [team-host.md](team-host.md).
Andere keeperacties, waaronder `0x1c7e6` en state10-body `0x1e006`, blijven
expliciet begrensd. Deze uitbreiding reconstrueert de samenhangende
sprongafweer; verdere regels, keeperacties, volledige rendering, muziek en
audio-uitvoer blijven nodig voor het uiteindelijke volledige spel.
