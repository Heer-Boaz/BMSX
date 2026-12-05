# Bewegende camera en oorspronkelijke projectie

M14 vertaalt de daadwerkelijk gebruikte cameravolger, de bijbehorende
projectietaak en de taak die de terugkeer naar de normale camerastand bewaakt.
De code gebruikt de oorspronkelijke integerberekeningen en ROM-tabellen.
Hierdoor kunnen de cameravelden die onder meer de zichtbaarheidspoort bij
`0xf570` voeden werkelijk veranderen. De reconstructie zet die poort niet
kunstmatig open.

De [C-implementatie](../logic/recovered_camera.c),
[publieke API](../logic/recovered_camera.h),
[routinekaart](../build/pwrgoal/camera/routine-map.json) en
[oorspronkelijke bytes per code-/databereik](../build/pwrgoal/camera/original-ranges.json)
horen bij elkaar. De kaart bevat veertien records, waaronder zes publieke
functies en hun belangrijke private berekeningen. Zij is de invoer voor de
centrale offline assemblyviewer; elke beschreven ROM-range heeft een eigen
hash en een exclusieve eindgrens.

De [actuele validatie](../build/pwrgoal/camera/validation.json) bewijst
**12.624 oorspronkelijke-instructiegevallen**. Daarnaast controleert zij
**823 aaneengesloten oorspronkelijke frames** met beide camerataken, de
bijbehorende geluidsprefix en zestig beurten van de bewakingstaak. Deze
natuurlijke intervallen worden afzonderlijk gerapporteerd en niet nogmaals
bij het instructietotaal opgeteld.

## Twee vroege taken en een afzonderlijke bewaking

De oorspronkelijke camera is geen enkele positie die de host rechtstreeks
naar de scorer schuift. Taak 8 volgt een doelwit en werkt cameracoördinaten,
hoek en hoogteparameter bij. Taak 6 berekent daarna de projectiecoëfficiënten
en de schaal per schermrij. Pas vervolgens draaien selectors en actors.
De originele volgorde is zichtbaar in
[goal-order-003](../captures/goal-order-003/run.json) en wordt opnieuw
vastgelegd in [camera-goal-002](../captures/camera-goal-002/run.json).

| Taak | Oorspronkelijke ingang en hervatting | Levende toestand | Positie in de opgenomen volgorde |
|---|---|---|---|
| 8 | Start `0x6a40`; gewone hervatting `0x6dfc` → `0x6b3e` | A2 is het doelwit; A6 wijst naar zestig lokale RAM-bytes | Slot `0x408978`, vóór selectors en actors |
| 6 | Start `0x4418`; gewone hervatting `0x445e` | Lage woorden van D2–D5 en een lokaal woord met twee herbouwtellers | Slot `0x408b78`, direct na taak 8 |
| 36, hexadecimaal | Start `0x6e76`; hervatting `0x6e9c` → `0x6e78` | Lage woord van D0 is de resterende teller | In deze goalroute slot `0x40cb78`, vóór de latere goalworkers |

Taak 8 en taak 6 vragen telkens een echte `0x974`-wacht van één update.
Een cameraopdracht die pas tijdens een actor- of workerbeurt wordt geschreven,
werkt daardoor bij hun volgende beurt. Taak-ID's sorteren is onvoldoende:
de taakslots bepalen de uitvoeringsvolgorde.

De normale cameraworker bij `0xf68c` vraagt taak 36 nadat haar slot in dat
frame al voorbij is. In de oorspronkelijke opname wordt de taak daarom
op frame 3216 aangevraagd en voor het eerst op 3217 uitgevoerd. De bewaking
begint met dertig. Alleen als `0x40fc2a = 0x68` en `0x40fc2c = 0x58`
vermindert zij de teller. Een afwijkende stand laat de resterende waarde
staan. Bij de echte laatste vermindering schrijft zij byte `0x41033e = ff`
en eindigt via `0xb18`. Zij stelt de camera niet zelf in.

## RAM, registers en integergedrag

De belangrijkste gedeelde velden zijn hieronder benoemd naar hun aangetoonde
gebruik in de berekeningen. De hoogteparameter van de camera is een andere
grootheid dan de wereldhoogte van een speler of bal.

| RAM-adres | Breedte | Aangetoond gebruik |
|---|---:|---|
| `0x41012a` | 32 bit | Gevraagd en vervolgens actueel cameradoelwit |
| `0x41012e`, `0x410130` | Twee woorden | Actuele extra horizontale en verticale verschuiving |
| `0x410132` | Woord | Duur waarmee een nieuwe overgang haar delingen berekent |
| `0x410134`, `0x410136` | Twee woorden | Gevraagde extra verschuiving |
| `0x410138`, `0x41013a` | Twee woorden | Gevraagde hoek en hoogteparameter |
| `0x41013c` | Woord | Limiet van de inhaalversnelling |
| `0x41013e` | Byte | Verzoeken; hoogste aanwezige bit krijgt voorrang |
| `0x41013f` | Byte | Onderdrukt de betreffende hoek-/hoogte-update zolang hij niet nul is |
| `0x40fc54`, `0x40fc56` | Twee woorden | Begrensde cameracoördinaten vóór eventuele extra projectieoffsets |
| `0x408144`, `0x40813c` | Twee woorden | Coördinaten die de oorspronkelijke projectieroutines lezen |
| `0x40fc2a` | Woord | Actuele hoek, gebruikt door de oorspronkelijke sinus-/cosinuslookup |
| `0x40fc2c` | Woord | Actuele hoogte-/schaalparameter, in het gewone contract begrensd tot 16–256 |
| `0x40fc2e` | Woord | Projectieafstand, in de code `focal`; sommige berekeningen lezen het lange woord inclusief `fc30` |
| `0x40fc20`, `0x40fc24`, `0x40fc26`, `0x40fc28` | Long en woorden | Product, sinus, cosinus en rij-increment voor de projectie |
| `0x40f820` en verder | Lange woorden | Oorspronkelijke schaal per schermrij |
| `0x40fc40`, `0x40fc42` | Twee woorden | Eerder gecachte verticale cameraposities; hun vertraging blijft behouden |
| `0x40fc48` | Woord | Oorspronkelijke LOD-keuze uit de actuele hoek |

Bij opdrachtbit 7 leest de volger een nieuw A2-doelwit. Een nulpointer kiest
de oorspronkelijke automatische bal-/eigenaartak. Dat is geen door de host
gekozen vervangende speler. Bit 6 start hoek-/hoogte-interpolatie; bit 5 start
de extra verschuiving. Hun berekeningen gebruiken de actuele duur vóór de
gewone loop die weer op dertig zet. De lagere bits volgen hun echte
`0x6936`-staart: één zo'n bit wissen en de gewone update uitvoeren.

De lokale A6-record bewaart onder meer gevolgde XY op `+6/+8`, lange
accumulators op `+c/+10`, inhaalsnelheden op `+14/+16`, bewegingscomponenten
op `+18/+1a`, richting op `+1c`, breukdelen en stappen op `+20..+30`, timers
op `+28/+32` en de oorspronkelijke bytes op `+36..+3b`. De C-code bewaart
diezelfde bytes op dezelfde RAM-plaats. Zij worden dus niet vervangen door
een nieuwe berekening op basis van alleen de actuele doelpositie.

Helper `0x6e10` gebruikt een opvallende combinatie van woord- en bytebrede
instructies. De `ADDQ.B` in de stopafstand mag geen carry naar de hoge byte
geven. De signed beslissingen na `SUBQ.W` moeten ook bij overflow hetzelfde
blijven. De tests bevatten daarom concrete randen rond 255/256 en
32767/32768, naast normale camerabeweging. De ROM-tabel op `0x228a` levert
de bewegingscomponenten; er is geen trigonometrische hostbenadering.

Ook de timerplaatsing blijft letterlijk behouden. De hoek-/hoogtetimer op
A6+28 vermindert in de tak waarin de hoogtestap niet nul is. Hij wordt niet
naar een algemene eind-van-de-update-regel verplaatst. Zo blijven ook
ongebruikelijke oorspronkelijke opdrachten controleerbaar.

## Projectie, cache en videostromen

De lookup bij `0x57f0` leest de 256 oorspronkelijke woorden op `0x55f0`
voorwaarts. `0x57fc` gebruikt dezelfde tabel achterwaarts via zijn echte
signed index. Alle 512 combinaties van helper en byte-invoer zijn rechtstreeks
tegen de oorspronkelijke instructies getest.

Taak 6 schrijft vervolgens het product `2 × cosine × focal`, de sinus en
cosinus en de rijschalen. De delingen, shifts, swaps en afgeknotte woorden
behouden hun MC68020-breedte. Voor de gewone camera geldt de oorspronkelijke
geldige geometrie: hoek 0–192, hoogteparameter 16–256, geldige RAM-tabellen
en niet-nulle projectiedelers. Het API doet geen poging beschadigde of
ongeïnitialiseerde perspectiefdata stilzwijgend te repareren.

Een verandering van hoek, projectieafstand of hoogte zet het hoge deel van
het lokale herbouwword. Daardoor volgen de volledige herbouw en zijn echte
vervolgbeurten. Bij alleen verticale beweging gebruikt het origineel een
kleinere rij-update en het lage deel van dat woord. Als twee geldige
horizonrijen worden vergeleken bij `0x4562`, kiest de ROM de kleinste. De
validator controleert deze overgang over meerdere opeenvolgende updates,
inclusief de nog actieve hoge teller, de verschuivingsupdate en het uiteindelijke
niets-doen-pad. `fc40/fc42` worden in hun oorspronkelijke volgorde bijgewerkt.

Naast Work RAM schrijft de taak drie oorspronkelijke F3-stromen rond
`0x624400`, `0x628400` en `0x62a400`, met de actuele bankoffset uit
`0x40810c`. De API accepteert daarvoor het videovenster
`0x620000..0x62ffff`. Een nulpointer laat uitsluitend deze video-opslag weg;
dezelfde coefficienten en RAM-rijschalen worden dan nog berekend. De
native koppeling geeft wel een echt videovenster door. Dat maakt de bestaande
browserweergave nog niet tot de volledige oorspronkelijke F3-renderer.

## Expliciete achtergrond- en geluidgrenzen

De vier begrenzingshelpers `0x4bee`, `0x4c2e`, `0x4c6e` en `0x4cae`
werken de camera en de tilegrens op `fc62` bij. Waar zij `0x4d72` zouden
aanroepen, geeft de module het oorspronkelijke D0-woord als tile-stripverzoek
terug. De videobody van `0x4d72` en zijn `0x3664`-staart is geen onderdeel
van deze camera-uitbreiding.

Aan het eind van iedere volgerbeurt volgt het oorspronkelijke verzoek
`0x8dec`. Deze achtergrondservice begint met een afzonderlijke geluidsprefix
`0x8d6a`. Die prefix is volledig vertaald: de gate op `f7b5`, toestand op
`033b/033c`, beide drempeltabellen, de geordende startcommando's en de zes
stopverzoeken blijven behouden. De host voert haar eenmaal uit voor ieder
BACKGROUND-event, vóór taak 6. De bestaande sound-commandlaag verwerkt de
commando's; dit is geen nieuwe zelfstandige audiomixer.

De resterende achtergrondcode schrijft haar eigen achtergrondtoestand,
queues en video. Een read-only controle van de oorspronkelijke callpaden
vond geen terugschrijvingen naar de invoer van de cameravolger of projectietaak.
Deze grens mag daarom expliciet blijven bij een camera-/projectieport.
De achtergrondbeelden en die overige achtergrondstate worden hierdoor
niet als gereconstrueerd geclaimd.

## Import en native aansluiting

`powergoal_camera_import` leest de bewaarde oorspronkelijke schedulerframes
van taak 8 en 6 uit het meegegeven RAM. `0x974` bewaart de vijftien registers
in het frame; het returnadres staat op +60 en de wachtduur op +64. De lokale
herbouwteller van taak 6 staat op +66. De importer accepteert alleen de
daadwerkelijke gewone continuations `0x6dfc` en `0x445e`, controleert de
RAM-grenzen en schrijft zelf geen enkele byte.

De huidige [native brug](../preview/team_camera_host.inc) activeert deze
import bij de doelpunttoekenning. Daarna roept zij per volgende update
eerst de volger, zijn geluidsprefix en vervolgens de projectietaak aan,
vóór selectors en actors. De vóór het doelpunt bevroren camera van deze
pilot blijft een expliciete scenariokeuze. Er wordt geen camera-invoer uit
een toekomstige MAME-opname in de native keten geladen.

De echte taak-36-aanvraag blijft gekoppeld aan haar latere slot. De host
mag haar daardoor niet al uitvoeren op het moment dat een nog latere
worker het verzoek produceert. De 32-integer camerasnapshot toont onder
meer actieve import, doelwit, contextadres, positie, beide actuele en
gevraagde parameters, teller en verzoekaantallen. Een snapshot is een
observatie; hij voert geen camera-update uit.

De oorspronkelijke koude initialisaties `0x6a40` en `0x4418` worden in de
kaart geïdentificeerd, maar zijn geen vervangende startprogramma's in deze
API. De uitbreiding hervat bestaande echte taaktoestand. Voor een volledig
zelfstandige game vanaf reset moeten ook die opstartketen, algemene
taakallocatie, achtergronden en complete renderer worden aangesloten.
Actuele geïntegreerde scenario's en grenzen staan in de
[teamhostvalidatie](../build/pwrgoal/team-host/validation.json); hun
updateaantallen zijn andere grootheden dan de oorspronkelijke framewoorden
hieronder.

## De volledige natuurlijke opname

`camera-goal-002` gebruikt de behouden gewone coin/start/knopinvoer uit
`mame/announcement_probe.lua`, met geïsoleerde configuratie en NVRAM.
Er zijn geen game-RAM-, ROM- of CPU-registerwrites. De debugger bewaart
voor en na beide taken volledig Work RAM en voor taak 6 ook het volledige
64 KiB videovenster. De live registers staan in het log en in `run.json`.

| Oorspronkelijk framewoord | Waargenomen gebeurtenis |
|---:|---|
| 2707 | Doelpuntprefix; begin-RAM en registers opgeslagen |
| 2708 | Eerste volledig opgenomen camera8/projectie6-paar |
| 2738 | Scorer `0xf550` en eenmaal `0xf570`; de originele goalactie vervolgt |
| 3156 | Scorer bereikt `0xf630` en `0xf670`; doelwit terug naar bal en formatieverzoeken |
| 3217–3246 | Taak 36 draait; teller blijft dertig zolang de normale stand nog niet bereikt is |
| 3247–3276 | Dertig daadwerkelijke verminderingen; laatste beurt eindigt de taak |
| 3347 | Controller bereikt `0xc92c`, resultwoord nul; formatie gereed |
| 3491 | Echte aftrapcallback `0x10748` |
| 3530 | Echte aftrapreset `0x14ba8`; laatste volledig opgenomen camerapaar |

De opname is volledig en eindigt bij de volgende camerabeurt na die reset.
De eerste verwerking van het log las ook uitvoer ná de `FINISHED`-marker,
omdat MAME zijn debugger-quit uitstelt. De reparatie herleest alleen het
ongewijzigde log tot die marker. De oorspronkelijke runner, bytes en
eerste parsermelding blijven bewaard; `run.json` benoemt deze verwerking
expliciet. De eerdere opname `camera-goal-001` liep tegen haar tijdslimiet
en blijft een onvoltooide historische poging, buiten het complete bewijs.

## Precieze validatiescope

De instructieoracle draait de ongewijzigde ROM in de MC68020-engine. Externe
tile-populatie en geluidproducenten worden aan hun echte ingang onderschept;
de daadwerkelijke call-/returnstack blijft behouden. De test vergelijkt het
volledige 128 KiB Work RAM buiten een begrensd tijdelijk stackgebied, het
volledige 64 KiB videovenster, relevante levende registers, lokale tellers
en de volgorde en waarden van de externe verzoeken. Aan het einde wordt
bevestigd dat geen ROM-byte is veranderd.

| Groep | Oorspronkelijke-instructiegevallen |
|---|---:|
| Echte oorspronkelijke volgerinvoer | 96 |
| Echte oorspronkelijke projectie-invoer | 96 |
| Cameracommandovoorrang, doelwit, beweging en begrenzing | 2.400 |
| Projectie over alle 193 gewone hoekwaarden en hoogte-/bankranden | 1.600 |
| Opeenvolgende volledige en gedeeltelijke herbouw | 560 |
| Geluidsprefix met drempel-, gate- en statevarianten | 3.200 |
| Taak 36, wacht/exit en signed tellerranden | 640 |
| Byte-/woordranden van de inhaalversnelling | 3.520 |
| Beide oorspronkelijke lookuphelpers, alle bytewaarden | 512 |
| **Totaal** | **12.624** |

De natuurlijke vergelijking gebruikt voor iedere volgerbeurt 154 expliciet
benoemde camerabytes, voor iedere projectiebeurt 1.067 RAM-bytes en 1.350
bytes van haar drie videostromen. Zo worden ook echte camera-intervallen
gecontroleerd waarin een oorspronkelijke interrupt ondertussen invoer,
audio of een andere videolaag bijwerkt. De volledige dumps blijven
beschikbaar; deze scope is geen claim dat de overige interrupts in C zijn
uitgevoerd. De gehele lokale context en het levende A2-register worden
over alle volgende volgerbeurten doorgelinkt. D2–D5 en de lokale
herbouwteller worden op dezelfde manier over de projectiebeurten doorgegeven.

De geluidsprefix wordt daarnaast op alle 823 natuurlijke invoeren getoetst,
inclusief de resulterende bytes `033b/033c`; de geordende geluidcalls worden
tegen de oorspronkelijke instructies gecontroleerd. De zestig task36-beurten
vergelijken hun werkelijke saved-frame-teller met de volgende oorspronkelijke
beurt en bevestigen de echte taakexit. De validator verifieert alle **4.954
capturebestanden** uit de hashinventaris en bindt zijn resultaat aan de
actuele C-, header-, script- en dependencyhashes.

## Zelf herhalen

Vanuit de projectmap, met de in [handoff.md](handoff.md) beschreven Python-
en compilerafhankelijkheden:

```bash
PYTHONPATH=../powergoal-deps python3 scripts/validate_camera.py
```

Een nieuwe oorspronkelijke opname gebruikt een nieuwe lege map. Het
bibliotheekpad moet absoluut zijn, omdat MAME in de uitvoermap draait:

```bash
LD_LIBRARY_PATH="$PWD/../mame-install/root/usr/lib/x86_64-linux-gnu" \
PYTHONPATH=../powergoal-deps \
python3 scripts/capture_camera.py \
  --mame "$PWD/../mame-install/root/usr/games/mame" \
  --out captures/camera-goal-nieuw --timeout 600
```

Gebruik elders de MAME-installatie en paden uit de meegeleverde
omgevingsinstructies. `--quick` en `--skip-capture` van de validator zijn
ontwikkelopties en schrijven geen definitieve validatiereceipt. Met
`capture_camera.py --parse-only --out ...` kan uitsluitend een behouden
log opnieuw worden verwerkt, zonder MAME te starten of oorspronkelijke
capturebytes te veranderen.
