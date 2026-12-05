# Veldspelerscontact, afketsen en de opvangreactie

`logic/recovered_contact.c` reconstrueert de oorspronkelijke balcontactscan voor
de twee groepen van tien veldspelers. De eerder beschikbare trage opvang is nu
uitgebreid met normale snelle opvang, harde afketsing, de special-bit0-tak en de
bijbehorende geordende callback- en geluidsverzoeken. Daarnaast draait de gewone
opvangreactie zelfstandig als een C-continuation van tien spelupdates.

**9.519 vergelijkingen met originele MC68020-instructies slagen.** De
oorspronkelijke 8.565 contact-/opvanggevallen blijven behouden; 954 nieuwe
gevallen toetsen de aparte contactroutine voor object `0x413ac8`. Een aparte
MAME-capture bevestigt een echte snelle opvang, inclusief de afzonderlijk
gemeten grens naar de oorspronkelijke scheduler. De keepercontacten behoren
tot andere routines; deze scan loopt uitsluitend de twintig veldspelers af.

## Codekaart

| Oorspronkelijk adres | Native onderdeel | Betekenis |
|---|---|---|
| `0x2aa74..0x2ac0c` | `powergoal_contact_fielder_ball` | Guards, twee veldspelerpools, hoogte/afstand, opvang of reactie |
| `0x2ac0e..0x2ace2` | `powergoal_contact_object_413ac8` | Afzonderlijk veldobject, callback-ID `0x24`, geraakt worden of afketsen |
| `0x2b1b8` | `powergoal_deflect_ball` | Afketsingsrichting, doelpositie, snelheid, vluchtduur en verticale impuls |
| `0x168d6` | Reactie-ingang in `powergoal_receive_player_tick` | Oorspronkelijke prioriteit van pending reaction-bits |
| `0x16994..0x16a8a` | Gewone opvangcontinuation | Bal plaatsen, hoge/lage opvangreeks, geluid en terugkeer |
| `0x2adcc` | `powergoal_receive_ball_step` | Eén echte balstap en elf gelijke XYZ-voorspellingsrecords |
| `0x14ba8..0x14bf4` | Einde van de opvangcontinuation | Actievelden/input wissen en terugkeer voorbereiden |
| `0xb8a` | Callback-event | Actor-ID wekken via de oorspronkelijke geregistreerde callback |
| `0xb7e` | Callbackregistratie-event | Handler `0x168d6` opnieuw registreren |
| `0x1886` | Geluidsevent | De afzonderlijk gereconstrueerde commandoproducent aanroepen |

De aparte routine vanaf `0x2ac0e` is geen onderdeel van de veldspelerpoolscan.
Zij wordt afzonderlijk teruggewonnen, met de werkelijke carry-uitkomst van de
externe callback als expliciete invoer. De callback-stackmanipulatie van de
oorspronkelijke scheduler wordt niet uitgevoerd.

## De contactscan

De scan stopt zonder contact als het globale woord op `0x410090` niet nul is,
de bal al in het bezitspad staat, of de balleeftijd kleiner dan acht is. Daarna
worden eerst de tien records vanaf `0x4123c8` en vervolgens de tien vanaf
`0x412ec8` doorlopen, met recordstap `0x100`.

Een actor komt in aanmerking wanneer zijn flags na maskeren met `0xa041`
precies één zijn. Het unsigned hoogteverschil tussen bal en actor mag maximaal
`0x1c0` zijn. De afstand komt uit het reeds berekende actorwoord `+0x72`.

| Situatie | Oorspronkelijke contactstraal |
|---|---:|
| Speciale balflag bit0 | 384 |
| Teamzijde van bal en actor verschilt | 128 |
| Zelfde teamzijde, balsnelheid ten hoogste 40 | 160 |
| Zelfde teamzijde, balsnelheid boven 40 | 176 |

Bij balsnelheid ten hoogste 16 wordt de balrichting op de kijkrichting van de
actor gezet en volgt direct bezit. Bij hogere snelheid kiest de code tussen
opvang en een hardere reactie. De oorspronkelijke unsigned vergelijkingen,
byte-overflow en teamvlaggen blijven behouden.

### Gewone snelle opvang

De code zet actor `+0x3d` bit1 en vraagt de callback voor diens oorspronkelijke
ID op `+0x22` aan. Afhankelijk van de globale balcountdown en snelheid worden
kijk- en bewegingsrichting eerst tegenover de balrichting gezet. Daarna volgt
de bestaande bezitfunctie, inclusief eigenaarsgeschiedenis; horizontale snelheid
en verticale impuls worden nul.

De callback mag niet worden genegeerd. Hij leidt via de actorreactiedispatcher
naar `0x16994`, zodat een snelle opvang haar oorspronkelijke poses en timing
krijgt voordat de gewone besturing hervat.

### Harde afketsing

Voor de hardere tak gelden meerdere oorspronkelijke voorwaarden: andere
teamzijde, een niet-negatieve balcountdown, een random/actor-drempel onder die
countdown, snelheid boven 34 en een bepaald bit van de aanwezige randomstate.
De drempel gebruikt een **byte-optelling**, inclusief wrap; er is geen nieuwe
host-randomgenerator toegevoegd.

Deze tak zet actor `+0x3d` bit2, draait de kijkrichting tegenover de bal,
vraagt de actorcallback en geluid `0x6f` aan, bewaart de actor als laatste
contactpointer en voert de oorspronkelijke afketsingshelper uit. De harde
actorreactie zelf begint op **`0x16b66`** en blijft expliciet extern. De gewone
opvangcontinuation wordt daar niet als vervanging voor gebruikt.

De afketsingshelper kiest richting en doelafstand uit de bestaande randombytes,
leidt de terugkaatssnelheid af van een kwart van de balsnelheid met minimum 12,
en berekent de verticale impuls uit afstand, snelheid en huidige balhoogte.
De oorspronkelijke Q14-tabel en integerdeling bepalen het traject.

Bij willekeurige, niet-spelnormale helpersnelheden kan de berekende vluchtduur
nul worden. Het origineel veroorzaakt dan een divide-fout op `0x2b20a`. De C-code
retourneert dat adres als `fault_entry`, na dezelfde voorafgaande RAM-writes.
De validator controleert 245 van zulke verwachte foutgevallen bij de directe
helperproeven en nog negen bij de nieuwe objectcontactproeven: 254 in totaal.

### Speciale balflag en het inkomende register

De tak met balflag bit0 springt in het origineel over de berekening van de
teamvergelijkingsbyte heen. Daardoor gebruikt zij de **inkomende `D1.b`**.
Die afhankelijkheid staat expliciet in de API als `initial_d1_low`. De normale
balpaden berekenen de waarde zelf en hangen niet van deze parameter af.

Een nulbyte beëindigt de huidige teamscan bij de eerste geschikte actor; de
aanroeper kan vervolgens nog het tweede team scannen. Een niet-nulbyte kan
meerdere spelers een callback en geluid `0x6f` geven. Deze tak kan dus events
produceren terwijl de uiteindelijke oorspronkelijke `D0.w` nul is.

## Contact-API en hostintegratie

```c
powergoal_contact_result result = powergoal_contact_fielder_ball(
    ram, original_d1_low, cosine_q14);
```

`original_result` bewaart de oorspronkelijke `D0.w`. `contacted_actor` en
`contact_count` helpen de host de betrokken actor te vinden; de geordende
`events` zijn het volledige callback-/geluidsspoor van deze routine. Maximaal
twintig geraakte spelers kunnen ieder één callback en één geluid geven, dus de
vaste capaciteit is veertig events.

Verwerk events ook wanneer `original_result == 0`. Callback-kind 1 bevat het
actor-ID voor `0xb8a`; geluid-kind 2 bevat het sound-ID voor `0x1886`. Beide
bewaren het betrokken actoradres. De host zet de bijbehorende actorcontinuation
klaar en geeft geluidsverzoeken aan de bestaande geluidsmodule door.

De volledige oorspronkelijke scheduler is een aparte grens. Een native host
hoeft hiervoor geen 68020-returnstack te fabriceren: de betekenisvolle actie
wordt door de teruggewonnen C-continuation uitgevoerd.

## Het afzonderlijke veldobject `0x413ac8`

De oorspronkelijke baltaak roept `0x2ac0e` aan wanneer de veldspelersscan nul
teruggeeft. Deze routine raakt **niet de keeperrecords** `0x412dc8` en
`0x4138c8`. Zij gebruikt één vast object op `0x413ac8`, behorend bij taak-ID
`0x24`. De ROM-taaktabel op `0xcfe` wijst die taak naar `0x6f86`; de initialisatie
op `0x6f88` selecteert inderdaad dit object.

Contact is mogelijk als de globale spelstatus nul is, objectflags 5 en 6 vrij
zijn, de balsnelheid groter dan acht is, het unsigned hoogteverschil maximaal
384 bedraagt en de oorspronkelijke geometrieafstand maximaal 72 is. De
afstandsberekening gebruikt de bestaande ROM-geometrie `0x2bc1c`, inclusief
haar hoek- en Q15-tabellen.

Daarna vraagt de routine callback-ID `0x24` aan. **De carry van die externe
callback bepaalt of de routine doorgaat.** Daarom accepteert
`powergoal_contact_object_413ac8` een expliciete `callback_carry`: één betekent
dat geen geregistreerde callback werd geaccepteerd; nul betekent succes. De
validator voert beide echte uitkomsten uit aan de begrensde callbackgrens.
Het callbackverzoek blijft ook bij afwijzing zichtbaar als event.

Na acceptatie worden balhoek en balsnelheid in objectwoorden `+0x24/+0x26`
bewaard. Een reeds bezeten bal zet objectflag 6. Een speciale bal of een
niet-nulwaarde in de twee onderste bits van randombyte `0x40e860` zet flag 5.
De overige tak zet flag 6, vraagt geluid `0x6f` aan en gebruikt dezelfde echte
afketsingshelper, nu met basisafstand 448. Alle byte- en woordwrap blijft
behouden.

De native proef heeft taak `0x24` niet als actieve actor aangesloten. De helper
blijft daarom een afzonderlijk gevalideerd onderdeel; er wordt geen nieuwe
reactie, beweging of zichtbare scheidsrechter voor verzonnen.

## De gewone opvangcontinuation

Initialiseer een `powergoal_receive_state` op nul wanneer de callback de
gewone opvangreactie kiest. Roep vervolgens eenmaal per spelupdate aan:

```c
powergoal_receive_events event = powergoal_receive_player_tick(
    ram, actor_address, &receive_state, main_rom, cosine_q14);
```

De ingang behoudt de oorspronkelijke prioriteit van pending reaction-bits.
Andere acties leveren hun oorspronkelijke entryadres als `external_entry`.
De normale opvang wist bit1, stopt de speler, zet de bal op de oorspronkelijke
richtingsafhankelijke offset en schrijft een verticale beginsnelheid van -4
in het hoge woord. Het lage fractiewoord blijft behouden zoals in de ROM-code.

Een al ingedrukte actieknop in combinatie met een richtingsinput kan de
opvanganimatie onmiddellijk overslaan. Anders worden balflag bit3 en geluid
`0x6b` gezet en kiest de oorspronkelijke signed hoogtevergelijking de reeks:

| Balhoogte bij ingang | Pose-offsets | Duur |
|---|---|---|
| Lager dan 192 | 40, 48, 40 | 3, 4, 3 updates |
| Vanaf 192 | 0, 8, 0 | 3, 4, 3 updates |

Beide gebruiken basistabel **`0x1696c`**, met LOD-bases `0x962`, `0xd0a`,
`0x11e9`, `0x1876`. Richtingsselectie gebeurt op de oorspronkelijke facing.
De [nieuwe familieviewer](../build/pwrgoal/keeper-animations/index.html) bevat
deze opvangfamilies; de spelerbeelden staan in het atlasmanifest onder
`render_variants["6"]`.

Tijdens de reeks staat de normale bezit-balupdate stil door balflag bit3.
Zolang de balhoogte niet nul is, roept de opvangcode zelf de balstap `0x2adcc`
aan. Die vult de elf voorspelde posities met **dezelfde actuele XYZ**; dit
verschilt van de gewone trajectvoorspelling en is afzonderlijk gereconstrueerd.

### Einde in dezelfde update hervatten

Na tien getekende updates geeft de volgende call `completed = 1`. De functie
heeft dan het oorspronkelijke resetpad tot `0x14bf4` uitgevoerd. Dit is geen
extra yield. De host moet de gewone spelercontroller **in dezelfde update**
hervatten met de inmiddels gewiste actorinput `FF FF FF FF`. Opnieuw de actuele
toetsen kopiëren op deze grens zou afwijken van de oorspronkelijke reset.
De volgende normale spelupdate mag de controller weer gewoon latchen.

`callback_count` meldt hoe vaak handler `0x168d6` via `0xb7e` opnieuw wordt
geregistreerd. Bij de vroege input-exit kunnen twee registraties in dezelfde
call vallen. De native host hoeft hiervoor geen oorspronkelijke scheduler-
stackwijzigingen uit te voeren; de geobserveerde registratie blijft wel als
event beschikbaar voor vergelijking.

## Bewijs

[Het validatierapport](../build/pwrgoal/contact/validation.json) bevat:

| Groep | Gevallen |
|---|---:|
| Guards bij contactingang | 72 |
| Gewone contactgrenzen over alle twintig spelers | 2.400 |
| Special-bit0 en inkomende byte | 192 |
| Gemengde poolstates | 1.200 |
| Afketsingsrekenen | 1.280 |
| Balstap tijdens opvang | 512 |
| Opeenvolgende opvangintervallen | 2.880 |
| Prioriteit van externe actorreacties | 29 |
| Guards voor object `0x413ac8` | 72 |
| Objectgeometrie en hoogtegrenzen | 210 |
| Objectcallbackuitkomsten en afketsen | 672 |
| **Totaal** | **9.519** |

De opvangintervallen omvatten 240 volledige reeksen en 240 vroege input-exits.
Elke geteste pose, telleruitwerking, RAM-state, callback, geluid en render-event
komt overeen met de oorspronkelijke instructies. Alle **264.551 uitgevoerde
memorywrites** blijven binnen de expliciet toegestane gebieden.

De vergelijking gebruikt alle 128 KiB Work RAM. Alleen begrensde stack-scratch
en het synthetische retouradres worden uitgezonderd: 64 bytes bij contact- en
balhelpers, 128 bij de continuation. Renderer, audio, callbackregistratie en
scheduler-yield zijn afzonderlijk geobserveerde grenzen. Er worden geen
instructies binnen de teruggewonnen contact-/bewegings-/reactielogica vervangen.

### Onafhankelijke MAME-capture

`captures/contact-collect-001` legt een echte gewone snelle opvang vast met
balsnelheid 17 en actor **`0x4124c8`**. De geselecteerde tak loopt van
`0x2ab96` naar de oorspronkelijke teamscan-return `0x2aa94`, met correcte
retourstack. De scan vóór deze geselecteerde tak heeft uitsluitend RAM gelezen,
zodat dezelfde beginstate ook door de volledige native contactscan kan lopen.

De callback op `0xb8a` is afzonderlijk vóór en na uitvoering vastgelegd. Hij
ontvangt actor-ID 10 en verandert 49 bytes in de scheduler-contexten. De native
contactfunctie geeft hiervoor het juiste event terug. Bij de onafhankelijke
vergelijking worden precies die gemeten externe bytewijzigingen toegepast;
daarna komt de overige volledige RAM-state overeen, buiten de begrensde stack.
Die 49 bytes worden niet als een native reconstructie van de scheduler opgevoerd.

Deze capture bewijst de contactkeuze, bezitwijziging en callbackgrens in het
draaiende spel. Een volledige zichtbare MAME-cyclus van de opvanganimatie is
hiermee nog niet afzonderlijk bewezen; de reeks heeft ROM- en yieldbewijs.

### Waarom de keeper de baltaak werkelijk pauzeert

De balroutine vanaf `0x2a410` bevat geen aparte typecheck voor keeperbezit.
Bezeten balflag 7 gecombineerd met flag 3 slaat de gewone balfysica over;
zonder flag 3 volgt steeds de oorspronkelijke dribbelhelper `0x2ae20`.
Keeperopvang houdt de bal via een andere, bewezen grens vast.

De ROM-taaktabel op `0xcfe` wijst ID **`0x1f` naar `0x2a40c`**, de gehele
baltaak. De keeper vraagt `0x9e4` aan met die ID. De begrensde lus van die
routine verhoogt de hoge byte van elke actieve bijbehorende taakstatus.
De normale yieldstatus `0xffff` wordt zo `0x00ff`; de initiële status `0xff01`
wordt `0x0001`. De schedulergate op `0x942..0x944` hervat uitsluitend taken
met een negatieve status. Beide overgangen pauzeren dus de taak.

[Het aparte schedulerbewijs](../build/pwrgoal/contact/scheduler-pause.json)
voert **dertien oorspronkelijke instructie-intervallen** uit: vier begrensde
taaklusfixtures en negen statusgrenzen. Eén fixture gebruikt de complete
oorspronkelijke keeper-setupcapture: balltaskslot `0x40c176` verandert daarin
van `0xffff` naar `0x00ff`. De RAM-vergelijking sluit slechts acht begrensde
stackbytes en de synthetische retour-/argumentruimte uit. Deze dertien
intervallen worden **niet** opgeteld bij de C-equivalentiegevallen. Een native
port van de volledige scheduler of diens self-yieldstaart wordt niet geclaimd.

De host handelt daarom het bestaande `KEEPER_TASK_STOP`-event voor ID `0x1f`
af door de **gehele baltaak** te pauzeren: balleeftijd, fysica, balrelaties,
veldspelerscontacten en veldgrenzen. De keepercontinuation blijft de bal
plaatsen en haar overlay tekenen. In het uitsluitend met input bestuurde
keeperexperiment stopt die taak op update 22; op update 42 wordt de
teruggewonnen keeperstatus 13 bereikt. Tussen die grenzen blijven balleeftijd
en relatievelden werkelijk bevroren terwijl de bal aan de keeperpose blijft.

De [native hostcontrole](../build/pwrgoal/native-preview/validation.json)
slaagt voor 23 scenario's en 2.800 uitgevoerde updates. De callback-/opvang-
integratie is in de bron gecontroleerd en de tien-updatecontinuation heeft
instructiebewijs. Een uitsluitend met knoppen bereikt snel spelerscontact is
nog geen apart bewezen hostscenario; dat onderscheid blijft in het rapport
zichtbaar. Er is hiervoor geen RAM-fixture in de host geïnjecteerd.

## Opnieuw uitvoeren

```bash
python3 scripts/validate_contact.py
python3 scripts/validate_ball_task_pause.py
python3 scripts/validate_native_preview.py
```

De validator gebruikt de bestaande analyseafhankelijkheden en een C11-compiler.
Hij schrijft `build/pwrgoal/contact/validation.json` en controleert ook de
meegeleverde onafhankelijke capture.

Een verse capture vereist MAME 0.276:

```bash
python3 scripts/probe_contact.py \
  --mame /pad/naar/mame \
  --rom-dir roms \
  --out captures/contact-collect-new
```

Gebruik een nieuwe lege uitvoermap. Het capture-script injecteert geen input
en verandert geen spel-RAM of registers. De gebruikte debuggercommando's,
uitvoeringsargumenten, registergrenzen en bestandschecksums worden bewaard.
