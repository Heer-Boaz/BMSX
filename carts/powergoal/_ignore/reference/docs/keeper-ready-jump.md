# M19 — keeper ready-jump `1c7e6`

De native grens van M18 bij actor `412dc8`, context `40a73c`, is nu
doorgevoerd in `logic/recovered_keeper.c`. Het nieuwe stuk is de **46 bytes
`1c7e6..1c814`**: tien oorspronkelijke instructies die een hoogte lezen, een
grondschaduw aanvragen en direct naar het gedeelde lichaam `1c82a` springen.
De routine krijgt geen extra wachttijd en slaat geen nieuwe continuation op
bij het betreden van dit prefix.

Dezelfde hoogtecurve komt voor in de eerder vertaalde jumping-deflection
`1cfc6`, maar beide routes hebben verschillende animatiekeuze, contactvolgorde
en afhandeling. `1c7e6` blijft een eigen entry. Het oorspronkelijke
`1c714`-keuzepunt kan nog steeds de bestaande `1cfc6` kiezen.

## Directe bronkoppeling

| Oorspronkelijke code | C-blok of helper | Betekenis |
|---|---|---|
| `1c714..1c72c` | `ready_init` | Bit7 zetten, animatie resetten, signed byte-modus vergelijken met `40` |
| `1c72c..1c75a` | `ready_init` | Bewegingssnelheid nul; teamvergelijking, context24/33 en unsigned randomdrempel |
| `1c75a..1c7ae` | `sequence`, `ready_init` | Overlay `226f2`; bodyreeks `21f34` bij LOD0, anders `21f44` |
| `1c7ae..1c7e6` | `ready` | Context24 kiest sprong of staande body met hoogte nul |
| `1c7e6..1c7f8` | `ready_jump` | Signed WORD-index in de ROM-hoogtegegevens |
| `1c7f8..1c814` | `ready_jump`, `ground_shadow` | Schaduw via originele `4580/4716`, daarna direct `1c82a` |
| `1c814..1c82a` | `r814` | Alleen de grondroute kan hier wegens context35 naar state7 terugkeren |
| `1c82a..1c840` | `r82a`, `animation`, `contact` | Optionele baloverlay, echte body, daarna contact |
| `1c840..1c86e` | `contact`, `claim`, `deflect` | Tegenstanderbal vangen of oorspronkelijke afweer via `2162e` |
| `1c86e..1c89e` | `r82a` | Q15-verplaatsing, veldbegrenzing, unsigned tellergrens24 en eventuele state7 |
| `1c89e..1c8be` | `r89e` | Zonder bal state12/hoogte0; met bal direct de vangroute |
| `1c8be..1c956` | `r82a` | Bezit, wedstrijdstatus, geluid6e, taak1f, balpositie en byte-hoekkwantisering |
| `1c956..1c964` | `ready_end` | WORD-teller verhogen; echte continuation `1c7ae` |
| `1c964..1cace` | `catch_init`, `catching` | Gedeelde vangovergang, tweede body, geluid74, beweging en packed `0d01e60a` |
| `1be9a..1bed0` | `powergoal_keeper_tick` | Echte state-/continuationkeuze, `JSR(A0)` en terugkeer naar `1bed0` |

`build/pwrgoal/keeper-ready-jump/routine-map.json` bevat **27 expliciete
assembly/C-blokkoppelingen**, waaronder twee koppelingen met de echte
aliasdefinities `animation` en `contact`. Elke koppeling bewaart oorspronkelijke
begin-/eindadressen, letterlijke opcodebytes, SHA-256 en de C-ankerregels.
Alle blokken vallen binnen de codebereiken van hun eigen routinerecord.
Gedeelde code blijft gedeeld; deze kaart beweert geen nieuwe implementatie
van al eerder vertaalde helpers.

Het oorspronkelijke M18 MAME-listing staat in
`build/pwrgoal/m18-host/next-boundary-assembly/mame/01c714-01c964.asm`.
De aanvullende gedeelde catch-instructies staan tevens in de reproduceerbare
assembly-export bij `powergoal_keeper_continue`.

## De hoogtecurve, inclusief de rand die het spel werkelijk leest

Het oorspronkelijke adres is:

```text
227dc + 10 + sign_extend_16(context+12) * 2
```

De 24 normale WORD-hoogtes vanaf `227e6` zijn:

```text
69, 132, 189, 240, 285, 324, 357, 384, 405, 420, 429, 432,
432, 429, 420, 405, 384, 357, 324, 285, 240, 189, 132, 69
```

De leesinstructie komt vóór de unsigned tellervergelijking bij `1c880`.
Bij teller24 leest de CPU daarom `000e` op `22816`, het eerste woord van
het volgende tabelhoofd. De body wordt aangevraagd met hoogte14. Een latere
branch in hetzelfde interval kan de actorhoogte terugzetten naar0.

Ook negatieve WORD-indexen worden niet geklemd. De validator voert onder
meer `ffff`, `fffe` en `8000` uit en vergelijkt de echte ROM-woorden die de
CPU dan leest, evenals `7fff` en teller25. Dat bewijst de letterlijke
indexberekening; die synthetische randgevallen worden niet als waargenomen
normale speeltoestanden gepresenteerd.

## Volgorde van tekenen en spelgedrag

Het gewone spronginterval verloopt als volgt:

1. Lees en schrijf de nieuwe actorhoogte.
2. Vraag een grondschaduw `3d5` aan vanuit de huidige wereld-X/Y.
3. Vraag bij balbezit de overlay aan.
4. Vraag de body aan via `228e2`.
5. Voer de echte `213aa`-contactcontrole uit. Bij een geschikte
   tegenstanderbal volgt `2b22a`-bezit of `2162e`-afweer.
6. Verplaats en begrens de keeper met `23448` en `16f6e`.
7. Werk de teller, balbezit/wedstrijdstatus en continuation bij, of voer
   dezelfde-update catch-/recoil-overgang uit.

De body gebruikt **de eerder berekende projectiecache** op actor
`+4c/+4e/+50/+52`. De buitenste keepercaller berekent die projectie vóór
`1c7e6` de nieuwe hoogte schrijft. De originele tekenaanvraag alsnog
herprojecteren met de nieuwe hoogte zou de volgorde veranderen.

De gedeelde contactroute behoudt onder andere de twee rechthoeken voor
een vrije bal, de unsigned snelheidsgrens40, signed relatieve
hoogtegrens `220`, alle vroege afwijzingen en de vergelijking van balteam
en keeperteam. Eigen-teamclearances stoppen bij hun al bestaande expliciete
launch-grenzen `2b0f0` of `2b01e`; hun argumenten en voorafgaande writes
worden exact vergeleken. Deze uitbreiding vult die oude grenzen niet
met aangenomen vervolglogica in.

## Tekenmetadata zonder ABI-wijziging

Het bestaande result- en eventformaat blijft bytegelijk. Eventsoort **11**,
`POWERGOAL_KEEPER_RENDER_STATE`, is aanvullende native presentatiemetadata.
Soort10 blijft gereserveerd voor de bestaande state6-callback.

| Event11-veld | Inhoud |
|---|---|
| `id` | Exacte index van het direct volgende echte RENDER-event |
| `p1`, `p2`, `p3` | Actorwereld-X, Y en hoogte op dat body-tekenmoment |
| `p4` | Nul |
| `address` | Oorspronkelijke bodyhelper `228e2` of `22996` |

Deze metadata verschijnt alleen wanneer het interval daadwerkelijk
`1c7e6` heeft uitgevoerd en de bodyhelper een body vraagt. Bij clipping
verschijnt geen los metadata-event zonder body. Event11 gaat nooit voor
de grondschaduw of een baloverlay; het hoort bij precies zijn eigen body.
Bij twee bodies in hetzelfde interval heeft elke body zijn eigen snapshot.
De afweerketen bewijst bijvoorbeeld hoogte14 bij de eerste body en hoogte0
bij de tweede, plain body via `22996`.

Het bestaande `reserved`-WORD bevat nu `BODY_STATE_ENABLED=1`; een
capaciteitsafwijzing van metadata voegt `BODY_STATE_TRUNCATED=2` toe.
De echte renderaanvraag houdt voorrang. Alle uitgevoerde originele paden
blijven onder de capaciteit van16 events: het gemeten maximum is10 inclusief
metadata. Vier afzonderlijke native grenscontroles onderzoeken de laatste
beschikbare slots en clipping. Die controles tellen niet mee als originele
MC68020-vergelijkingen.

De host mag deze wereldhoogte voor zijn eigen veldpresentatie gebruiken.
Dat verandert geen van de geverifieerde originele projectieargumenten.

## Huidig bewijs en reproduceerbare invoer

`scripts/validate_keeper_ready_jump.py` slaagt voor **2.350 originele
MC68020-intervallen** op de huidige bronbestanden:

| Groep | Vergelijkingen |
|---|---:|
| M18 geselecteerde directe grens en vóór-attempt-dispatchfixture | 8 |
| Alle24 gewone hoogtes, teller24 en signed indexranden met/zonder bezit | 120 |
| Setup, signed modus, LOD, teams en afzonderlijke `1cfc6`-selectie | 160 |
| Contactrechthoeken, hoogte- en unsigned snelheidsgrenzen | 576 |
| Tegenstanderbezit en eigen-teamlaunches met WORD-randen | 216 |
| Vroege contactguards | 30 |
| Wedstrijdstatus, eenmaal-geluid en grond-catchovergang | 180 |
| Uitgestelde afweer tegenover recoil in hetzelfde interval | 24 |
| Tekenen vóór beweging/begrenzing en binnen-/buitencatch | 144 |
| BYTE-hoekkwantisering en bewegingsrichting | 44 |
| Projectieclip, animatiefase en afzonderlijke tekenmetadata | 480 |
| Echte state2/packed caller, opgeslagen resumes en geneste launch-RTS | 56 |
| Twaalf volledige ready-ketens tot echte state12/13-caller | 312 |

Alle128 KiB work-RAM worden byte voor byte vergeleken, behalve het
expliciete synthetische callstackvenster van260 bytes. De originele CPU
voert hoogteberekening, projectie, contact, claim, beweging, tabellezingen,
dispatch en returns ongewijzigd uit. Alleen de benoemde externe
sound-/task-/effect-/spriteallocatiecalls zijn RTS-grenzen met geordende
eventregistratie. De oorspronkelijke bodyevents en de native metadata
worden afzonderlijk vergeleken met RAM op het oorspronkelijke tekenmoment.

Bij gewone inner-entryreturns eindigt de echte CPU op de testsentinel met
SP+4. Bij de echte `1bece`-caller eindigt hij op `1bed0` met dezelfde SP.
De behouden launch-grenzen hebben respectievelijk twee of drie live
JSR-returns en SP−8 of SP−12. D0/D1/D2 worden daar tegen de openbare
launchargumenten gecontroleerd. De maximale gemeten stackschrijfdiepte is
22 bytes.

De invoer bestaat uitsluitend uit de ROM en deze vier geselecteerde
bestanden, met hun hashes in het nieuwe rapport:

- `captures/native-m18-boundaries/held8-at-boundary-workram.bin`
- `captures/native-m18-boundaries/held8-at-boundary-snapshot.json`
- `captures/native-m18-boundaries/held8-before-next-attempt-workram.bin`
- `captures/native-m18-boundaries/held8-before-next-attempt-snapshot.json`

De twee snapshots begrenzen een native update en zijn geen twee fysieke
keeper-CPU-stops. Tussen beide verandert bijvoorbeeld RNG `40e860` van
`e661` naar `2bf8`, naast de projectiecache. De ongewijzigde vóór-attempt-
fixture kiest bij direct uitvoeren van haar opgeslagen `1c598` daardoor
terecht de bestaande `1cfc6`-route. De at-boundary-fixture begint exact op
de geselecteerde `1c7e6`-grens. Beide resultaten zijn C/origineel-identiek;
de eerste wordt niet als dezelfde gemeten keepercall voorgesteld.

A2=`412dc8`, A5=`410000` en A6=`40a73c` zijn adressen uit het bekende
native callercontract. De overige fysieke keeperregisters en oorspronkelijke
stack zijn niet gemeten. Vier expliciete GPR-fixtures variëren die
onbekende invoer; de oude, inactieve goalcontext levert daar geen bewijs
voor. Het rapport bewaart oorspronkelijke eindregisters voor representatieve
gevallen, maar claimt geen gelijkheid met een C-registerbestand dat deze
keeper-API niet aanbiedt.

Dit is een nieuwe originele-opcodevergelijking, geen nieuwe natuurlijke
MAME-opname. Oude keeper-validatierapporten blijven historische receipts
met hun eigen bronhashes. Ze worden door deze wijziging niet overschreven
of stilzwijgend opnieuw geldig verklaard.

Gericht opnieuw uitvoeren, na de gewone ROM-extractie en met de bestaande
toolomgeving:

```sh
python3 scripts/validate_keeper_ready_jump.py \
  --out build/rebuilt-evidence/keeper-ready-jump/validation.json
```

De validator schrijft naast dat nieuwe rapport ook zijn deterministische
routinekaart. Hij vraagt geen oude frame-dumps, grote assetsboom,
Ghidra-project of historische capturebibliotheek op.
