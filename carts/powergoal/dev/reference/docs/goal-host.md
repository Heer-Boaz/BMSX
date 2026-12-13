# M16: automatische doelpuntketen, officialreacties en volgende scoreracties

> **Bronpakket:** grote afgeleide uitvoer en volledige historische rapporten/captures
> zijn niet allemaal meegeleverd. Hun identiteit en bronbindingen staan in
> [het compacte bewijsregister](../evidence/index.json). Zie
> [rebuild-from-rom.md](rebuild-from-rom.md) en [resume-evidence.md](resume-evidence.md)
> voor automatisch opbouwen en de vereisten van volledige bewijsherhaling.

De 22-spelerproef voert de eerste automatische doelpuntketen volledig uit:
de oorspronkelijke camera, gekozen scorervariant `0xFF04`, beide
resultaattaken, alle 21 formatieaankomsten, het officialsignaal en de volgende
aftrap. Na de keeper- en veldacties uit M15 zijn nu ook de daadwerkelijk
bereikte officialreacties en frontgerichte balactie aangesloten.

De neutrale route bereikt een tweede doelpunt en stopt vervolgens bij
**scorervariant `0x10296`, actor `0x412EC8`, na 5526 complete updates**.
Met masker 8 is de volgende grens **`0x10118` voor dezelfde actor, na 8741
complete updates**, bij score 0–1. Dit zijn onuitgevoerde oorspronkelijke
acties; de native host stopt daar met de concrete entry en actor.
De [volgende-scorerbrief](next-scorer-context.md) koppelt beide keuzes aan de
werkelijke ROM-tabellen, assembly en opgeslagen vervolgstate.

De host gebruikt vertaalde C-kernen en oorspronkelijke data. Een natuurlijke
MAME-opname, een gerichte instructievergelijking en een samengestelde native
wedstrijd zijn verschillende soorten bewijs. De [M15-documentversie](../reference/plans/m15/docs/goal-host.md)
en [exacte oude bronnen/receipts](../reference/native-m15-boundaries/README.md)
blijven beschikbaar voor historische tijdlijnen en controles.

## Bronnen en directe bewijslijnen

| Onderdeel | Code en verdere uitleg |
|---|---|
| Camera8/6/36 | [recovered_camera.c](../logic/recovered_camera.c), [camera.md](camera.md) |
| Resultaat2B/2C | [recovered_goal_result.c](../logic/recovered_goal_result.c), [goal-result.md](goal-result.md) |
| Scorer, reacties, formatie en gewone official | [recovered_goal_actor.c](../logic/recovered_goal_actor.c), [goal-actor.md](goal-actor.md) |
| Nieuwe officialreacties | [recovered_official_contact.c](../logic/recovered_official_contact.c), [official-contact.md](official-contact.md) |
| Nieuwe frontgerichte balacties | [recovered_front_ball.c](../logic/recovered_front_ball.c), [front-ball.md](front-ball.md) |
| Native slots en transport | [team_camera_host.inc](../preview/team_camera_host.inc), [team_goal_host.inc](../preview/team_goal_host.inc), [team_host.inc](../preview/team_host.inc) |
| Huidige gerichte integratie | [validate_m16_host.py](../scripts/validate_m16_host.py), [31.230 controles](../build/pwrgoal/m16-host/validation.json) |
| Brongebonden grensinvoer | [M16-fixtures](../captures/native-m16-boundaries/run.json), [reproduceerscript](../scripts/capture_native_m16_boundaries.py) |
| Oorspronkelijke assembly | [offline viewer](../build/pwrgoal/rebuilt-assembly/index.html), [assembly-map.md](assembly-map.md) |

## Camera uit werkelijk opgeslagen context

De neutrale route vóór het eerste doelpunt blijft behouden. Het volledige
128 KiB RAM op update 2534 heeft de oorspronkelijke bevroren prefixhash:

```text
b80a74885bcf38bef8a51364280ca01b221fe0002bd4fe385735da24719f7a1f
```

Bij de score op 2535 leest `team_camera_begin` de saved974-frames uit diezelfde
RAM. Followtask8 moet return `0x6DFC` hebben; projectietask6 return `0x445E`.
De import bewaart A2, A6, D2–D5 en het lokale refreshwoord en schrijft geen
vervangende positie of coëfficiënten. De zestig followlocals blijven op hun
oorspronkelijke RAM-adres staan.

Het eerste camera-interval loopt op 2536. De host voert follow8 uit,
publiceert zijn geordende state-/geluidsprefix en voert projectie6 uit vóór
selectie en spelers. `team_project` gebruikt de werkelijke gewijzigde
coëfficiënten en rijschalen. Daardoor passeert de scorer op 2619 de bestaande
`0xF570`-zichtbaarheidspoort en kiest de originele RNG `0xFF04`.

De camera draait in deze native scenario-opstelling pas vanaf de eerste score.
Dat is een expliciete beginstatekeuze, geen reconstructie van elke originele
opstarttaak. Het browserbeeld heeft een eigen volledig-veldprojectie.
Oorspronkelijke achtergrond- en tilestriprequests blijven geregistreerd;
hun resterende videobodies zijn afzonderlijk werk. De echte `0x8D6A`
state-/audioprefix wordt eenmaal per achtergrondaanvraag uitgevoerd.

## Taakslots, callbacks en resultaatqueue

De relevante oorspronkelijke relatieve volgorde is:

1. Camera8 en projectie6.
2. Selectors, veldspelers, keepers en bal/relaties.
3. Official24, announcement25 en bestaande presentatievoortzettingen.
4. Camera-settle36, vóór de toegewezen goalworkers.
5. De toegewezen goalworkers.
6. Resultaat2C, dan resultaat2B.
7. Wedstrijdcontroller21.

Een callback naar een gepasseerd slot wordt pas bij de volgende beurt uitgevoerd.
Een later slot kan dezelfde update reageren. De resultcores worden niet
recursief vanuit de callback aangeroepen. Alleen werkelijk geregistreerde
adressen accepteren een signaal; een weigering blijft zichtbaar en veroorzaakt
geen verzonnen completion of retry.

Op 2809 vraagt de controller beide resultaattaken aan; de ingangen `0x9DDA`
en `0x4324C` beginnen in de volgende update. Na inschuiven meldt 2B zich op
2837 bij 2C. Omdat dat slot voorbij is, begint diens detailcode de volgende
beurt. De detailtaak wacht op de scorer, die zijn eigen byte via `0xF630`
wist. Detail2C signaleert 2B op 3153; het latere 2B-slot kan meteen uitschuiven.
De finale clear op 3179 komt uit de uitgevoerde `0x9F6C`-logica.

De videoadapter voert geaccepteerde fill-/copywerken uit in een 3 MiB native
videovenster. Completion hoort bij uitgevoerd werk; de blokkerende routine
behoudt haar eerste oorspronkelijke yield. Paletteaanvragen gebruiken de
herstelde palettekern. Deze eerste automatische keten heeft 111 afgehandelde
queuewerken en twee geaccepteerde resultaatcallbacks. Dat is geen volledige
F3-schermvergelijking. De gewone camerawerker alloceert taak36 op 3211; diens
eigen beginteller blijft 30 tot zijn volgende slot, en de echte teller voltooit
op 3271.

## Eerste automatische neutrale doelpuntketen

Deze waarden zijn complete **native updates vanaf reset**, geen absolute
MAME-framenummers. De behouden inhoudelijke bewijslijn staat in de
[camera](../build/pwrgoal/camera/validation.json),
[resultaat](../build/pwrgoal/goal-result/validation.json) en
[goalactor](../build/pwrgoal/goal-actor/validation.json)-rapporten.

| Update | Resultaat |
|---:|---|
| 2535 | Eerste score 0–1; controller begint en camera wordt read-only geïmporteerd. |
| 2537 | Keeperstate10 bereikt zijn echte goalwacht. |
| 2565–2566 | Twintig veldspelercallbacks worden aangevraagd en uitgevoerd; negen reactie10-callers bewaren inkomende D6=80. |
| 2619 | Zichtbaarheidspoort slaagt; scorer `0x412FC8` kiest `0xFF04` en loopt naar zijn ROM-doel. |
| 2809 / 2837 | Resultaattaken aangevraagd / eerste geaccepteerde 2B→2C-callback. |
| 3151 / 3153 | Scorer begint formatie / 2C→2B-callback start uitschuiven. |
| 3179 | Beide resultaattaken klaar; 111 videowerken; resultaatwoord daadwerkelijk nul. |
| 3211 / 3271 | Camera-settle aangevraagd / oorspronkelijke teller voltooid. |
| 3313 / 3314 | Aankomstteller 20 / de laatste echte aankomst maakt 21. |
| 3396 / 3417 | Official begint zijn signaal / gemarkeerde originele pose vraagt geluid `0x71`. |
| 3459 / 3474 | Echte `0x10748`-callback start tweede aftrap / balrelease, geluid `0x52`, matchstate nul. |
| 3498 | Aftrap bereikt `0x14BA8`; tweede aftrap voltooid. |
| 3776 / 3792 / 3793 | Keeperstate5 begint / claim / gedeeld herstel stopt de baltaak. |
| 3843 / 4130 / 4209 | Held-state13 / echte uitworp en balresume / normale keeper. |
| 4278–4551 | Nieuwe officialreactie `0x738A`, inclusief spin, sprong, landing en herstel. |
| 4546 / 4552 | Callback `0x70E0` opnieuw geregistreerd / echte `0x6FA8`-staart hervat de normale official in hetzelfde slot. |
| 5526, volgende poging | Tweede goal staat op 0–2; de scorer bereikt de nog externe `0x10296`. |

De oude stops bij keeper `0x1D85E` en official `0x738A` zijn dus historische
meetpunten. De actuele grens heeft 18 veldspelervrijgaven, 14 contacten en 66
selectiewijzigingen. De onbekende poging verandert 40 RAM-bytes van eerdere
slots; extra aanvragen bevriezen daarna de volledige persistente state.

## De oorspronkelijke skip blijft een andere route

De publieke Continue-aanvraag gebruikt uitsluitend de werkelijk geregistreerde
`0xC636`-callback. Een tweede aanvraag wordt geweigerd zonder statewijziging.
De gewone controller plaatst spelers via de originele skiproute, beëindigt
resultaattaken en start zijn eigen official-/aftrapflow. Het onvoltooide
resultaatwoord `0304` blijft daarbij staan: dit wordt niet als een voltooide
panelanimatie voorgesteld.

| Gebeurtenis | Skip na 2809 | Skip na 3000 |
|---|---:|---:|
| Official-reset/idle | 2827 | 3018 |
| Officialsignaal | 2927 | 3118 |
| Tweede aftrap begint | 2990 | 3181 |
| Balrelease en spelhervatting | 3005 | 3196 |
| Echte aftrapreset | 3029 | 3220 |

De controles gebruiken reset, input, step, snapshot en Continue. Zij schrijven
geen gast-RAM en vervangen geen gamemethode. De clientcontrole laat de
automatische route zonder Continue lopen en test dubbel klikken afzonderlijk.

## Aangehouden rechts: frontactie en tweede officialreactie

De bestaande keeperketen blijft behouden: claim op 2364, tegenstanderreactie
vanaf 2371, deferred state5 op 2388, balvrijgave op 2527 en normale keeper op
2616. De bewegende veldactie `0x32722` heeft 74 tekenupdates op 2755–2828,
zonder claim of vrijgave in dat concrete voorbeeld; de echte caller hervat op
2829. De [M16-hostsuite](../build/pwrgoal/m16-host/validation.json) vergelijkt
de volledige M15-prefix op 5088 voordat het nieuwe werk begint.

De nieuwe frontactie `0x31810` voor `0x4132C8` tekent op 5089–5125. Omdat de
rest van de native wedstrijd doorloopt, claimt zij op 5103 en schiet zij op
5108 met één `0x69`. Haar echte geneste caller hervat AI op 5126. Dat is een
andere context dan de afzonderlijke actorreplay met stilstaande omgevingsstate;
die twee soorten bewijs blijven gescheiden in [front-ball.md](front-ball.md).

Official `0x71EA` begint later op 7549 en heeft 259 actie-intervallen. Landing
met `0x8E` gebeurt op 7591, callbackregistratie op 7802 en normaal vervolg op
7808. De eerste goal in dit scenario leidt vervolgens tot scoreractie
`0x10118`, met 8741 complete updates, score 0–1, 34 vrijgaven, 33 contacten
en 200 selectiewijzigingen. De onbekende poging verandert 39 RAM-bytes;
daarna is de eindstate stabiel.

## Publiek transport en concrete vervolgcontext

De bestaande goal-snapshot blijft **208 int32's**. Woorden 25–31 dragen beide
resultaatentries, waits, uitgevoerde queuewerken, geaccepteerde callbacks en
actieve taakmaskerbits. De camera-snapshot blijft 32 int32's; zijn height is de
oorspronkelijke projectieparameter en geen actorwereldhoogte.

M16 voegt een aparte **8-int official-layersnapshot** toe, zodat overlay en
grondschaduw de bestaande buffers niet vergroten. Daarnaast geeft
`powergoal_demo_goal_context(actor, out[20])` read-only de native
coroutinevelden, variant, return-diepte, vier returnadressen, callbacks en
bijgehouden live-D6-status van één actor. De volledige indexbetekenis staat
in [team-host.md](team-host.md).

| Nieuwe grens | Native `sequence` | Native D5 | Native D7 |
|---|---|---|---|
| `0x10296`, neutraal | `0xF474` | `0x80030000` | `0x07FF1000` |
| `0x10118`, masker 8 | `0xF470` | `0x80030000` | `0x1B7F01C0` |

Dit zijn native bewaarde velden, geen ongefilterde originele CPU-dump. Bij
`0xF570` bewaart de C-state het displacementwoordadres; de oorspronkelijke
`ADDA.W` zou A3 daarna naar de geselecteerde actie verplaatsen. Beide native
return-diepten zijn nul. Het aparte `live_d6_known` is hier false; een bewaarde
waarde wordt daardoor niet als bewezen volledig registercontext verkocht.
Alle 22 rostercontexten en de officialcontext staan naast de volledige
128 KiB RAM in de [M16-fixtures](../captures/native-m16-boundaries/run.json).

De [gerichte M16-hostsuite](../build/pwrgoal/m16-host/validation.json) heeft
31.230 geslaagde controles en 47.811 uitgevoerde updates. Zij bewaakt de
nieuwe buffers met canaries, controleert callback- en same-update-returns,
vergelijkt batchgrootte 1 en 8 met volledige RAM/video/JSON/context en herhaalt
vier resets vanuit actieve acties. Native scenario's voegen geen
MC68020-equivalentiegevallen toe.

De uitgebreide [native controle](../build/pwrgoal/native-preview/validation.json)
heeft 28 scenario's, 115.842 uitgevoerde updates en 5.560 vastgelegde states.
De [clientcontrole](../build/pwrgoal/native-preview/client-validation.json)
heeft 76 controles, 18.737 echte HTTP-verzoeken, 34 PNG-assets en 140
canvasbeelden. Dit is uitvoering van de echte JavaScript met DOM-/canvas- en
HTTP/C-harnas, geen volledige browser-engine- of hoorbare-audiotest.

Resterende scorervarianten, andere wedstrijdtakken, volledige F3-schermopbouw
of audio-CPU worden door deze tellingen niet als gereed verklaard. De nieuwe
concrete vervolgopdracht en assembly staan in [next-scorer-context.md](next-scorer-context.md).
