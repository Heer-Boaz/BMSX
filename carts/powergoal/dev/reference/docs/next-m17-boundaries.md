# Volgende grenzen na M17: `0x16142` en `0xfe08`

> **Historische M17-startbrief.** De hieronder als onvoltooid beschreven
> `16142`- en `fe08`-bodies zijn in M18 vertaald en aangesloten. Deze tekst
> en de oorspronkelijke M17-fixtures blijven als herkomstbewijs behouden.
> De actuele vervolgingangen zijn `cdf0` en `1c7e6`; begin bij
> [next-m18-boundaries.md](next-m18-boundaries.md). De M18-contracten staan
> in [near-action.md](near-action.md) en [scorer-fe08.md](scorer-fe08.md).

**Overdracht, 2026-12-05.** De nieuwe scorervarianten `10296` en `10118`
worden nu gepasseerd. De twee vaste native scenario's bereiken daarna de
onderstaande nog niet aangesloten ingangen. Dit bestand bewaart hun precieze
startcontext en oorspronkelijke assembly als werkbrief voor de volgende
stap. De twee hier besproken bodies zijn **nog niet vertaald of met een eigen
uitvoeringsorakel bewezen**.

| Scenario | Volledig voltooide updates | Volgende ingang | Hostcomponent | Actor | Stand | Voltooide aftrappen |
|---|---:|---|---:|---|---|---:|
| Neutraal, held mask 0 | 6.827 | `16142` | 6, AI-dispatch | `412ec8` | 0–2 | 3 |
| Richtingknop vast, held mask 8 | 11.107 | `fe08` | 4, doelpunttaak | `412ec8` | 0–2 | 2 |

De mislukte poging tot de volgende update verhoogt de teller van volledig
voltooide updates niet. Eerdere taakslots, de camera en keuzelogica kunnen
wel al writes hebben uitgevoerd. Het bestand vóór de poging en het bestand
op de grens zijn daarom afzonderlijke, noodzakelijke contexten. Dit zijn
native checkpoints, geen volledige natuurlijke MAME-scheduleropnamen.

## Exacte kleine invoerparen

| Scenario en moment | RAM | Publieke snapshot en opgeslagen native context |
|---|---|---|
| Neutraal, vóór poging | [neutral-before-next-attempt-workram.bin](../captures/native-m17-boundaries/neutral-before-next-attempt-workram.bin) | [neutral-before-next-attempt-snapshot.json](../captures/native-m17-boundaries/neutral-before-next-attempt-snapshot.json) |
| Neutraal, op grens | [neutral-at-boundary-workram.bin](../captures/native-m17-boundaries/neutral-at-boundary-workram.bin) | [neutral-at-boundary-snapshot.json](../captures/native-m17-boundaries/neutral-at-boundary-snapshot.json) |
| Held8, vóór poging | [held8-before-next-attempt-workram.bin](../captures/native-m17-boundaries/held8-before-next-attempt-workram.bin) | [held8-before-next-attempt-snapshot.json](../captures/native-m17-boundaries/held8-before-next-attempt-snapshot.json) |
| Held8, op grens | [held8-at-boundary-workram.bin](../captures/native-m17-boundaries/held8-at-boundary-workram.bin) | [held8-at-boundary-snapshot.json](../captures/native-m17-boundaries/held8-at-boundary-snapshot.json) |

Elk RAM-bestand is precies 128 KiB. De hashes, het actorrecord, relevante
RAM-velden, vier contextsamenvattingen en expliciet gelabelde afleidingen staan
in [contexts.json](../build/pwrgoal/m17-host/next-boundary-assembly/contexts.json).
De fixtures worden door de context-export niet aangepast.

## `16142` is een nabijheidsactie van de AI

Op deze grens is `match_state=0`. De vorige doelpuntactie is afgerond en de
oude goal-context is **inactive / finished**. De daarin achtergebleven
`variant=10296`, D5=`80030080`, D6=`00000008`, D7=`fe000a80` en
`sequence=1028c` zijn dus geen startregisters voor `16142`. Zelfs een apart
hostveld `live_d6_word=0050, live_d6_known=true` bewijst alleen het door de
host bijgehouden lage WORD, geen volledige oorspronkelijke CPU-context.

De nieuwe ingang komt uit de bestaande AI-route in
[preview/team_host.inc](../preview/team_host.inc): bij de verdedigende teamflag
roept de host `powergoal_ai_defend` aan, voert de bestaande gedeelde beweging
uit en eindigt voor een onbekende action-entry bij
`team_stop(h, choice.entry, 6)`. Voor deze fixture wijzen actor+bc en actor+be
naar de hervatte verdedigingsstaat `0130 / 0315ba`. De al vertaalde
[verdedigingslogica](../logic/recovered_ai_support.c) kiest daar de nabijheidsactie
via [powergoal_ai_near_action](../logic/recovered_ai.c).

| Veld van actor `412ec8` | Vóór de poging | Op `16142` | Betekenis voor de volgende stap |
|---|---|---|---|
| +00 | `0101` | `0101` | De nieuwe body heeft haar flags nog niet geschreven. |
| +06 / +08 | `1917 / 0b3d` | `1917 / 0b3d` | Positie van de betrokken AI-speler. |
| +0a | `0000` | `0000` | Beginhoogte. |
| +5c / +5e | `0000 / 0000` | `0000 / 0000` | Facing en tekenrichting. |
| +66 | `00413a48` | `00413a48` | Teamrecord; team+18 is `ff`. |
| +78 / +7a | `0009 / 00412cc8` | `0009 / 00412cc8` | Geselecteerde nabije tegenstander. |
| +7e / +80 | `0004 / 00c6` | `0005 / 00b2` | Bijgewerkte hoek/afstand voor de keuze. |
| +88 | `0015` | `0015` | Snelheid vóór de nieuwe body. |
| +96 / +9e / +a6 | nul | nul | Nog geen nieuw contactresultaat of doelpointer. |
| +ba | `0000` | `ffff` | De hervatte AI-staat heeft zijn wachtwoord verlaagd. |
| +bc / +be | `0130 / 000315ba` | `0130 / 000315ba` | Actieve verdedigingsstaat. |

### Oorspronkelijke callerketen en retouradressen

De bijbehorende oorspronkelijke route is:

1. `31638` laadt actor+7e/+80 naar D0/D1 met `MOVEM.W`.
2. `3163e` roept `30336` aan; het retouradres is `31644`.
3. `30336` wijst af bij unsigned afstand ≥ `0400`. Anders rondt het de lage
   hoekbyte af met `+10` en masker `e0`, en gebruikt afstand >> 8.
4. Op deze fixture geeft hoek `0005`, afstand `00b2` de index 0. Het WORD op
   `30366[0]` is handler 0; het LONG op `303a6[0]` is `00016142`.
5. `30358` doet een **indirecte JSR**, met retouradres `3035e`.

Dit is een afleiding uit de exacte native RAM, de huidige C-route en de
originele ROM-tabellen. Het is geen opgenomen natuurlijke CPU-stack. Voor een
nieuw orakel moet de echte geneste terugkeer `16142 → 3035e → 31644`
worden gemodelleerd, inclusief de mogelijkheid dat `16198` rechtstreeks naar
`14ba8` vertakt. Alleen een nieuw actiebeeld teruggeven volstaat niet.

De native `powergoal_ai_action`-payload bewaart de afstand in zijn veld `d1`.
Het oorspronkelijke `30348` heeft D1.word vóór de indirecte JSR echter al
acht bits naar rechts geschoven. Kopieer dat native veld daarom niet blind
naar een CPU-register. A2, A5 en de letterlijk benodigde input-RAM kunnen
via hun bewezen contract worden gezet; onbekende registers en de stack
moeten als fixturekeuze of ontbrekende context zichtbaar blijven.

De andere bekende oorspronkelijke AI-callers van `30336` staan op `313c2`
en `31490`. Daarnaast bestaat een afzonderlijke spelerroute met een directe
BEQ van `14db8` naar `16142`. Deze routes zijn mee geëxporteerd als context;
ze worden niet allemaal door deze ene native grens bewezen.

### Nieuwe body, tabellen en gevolgen

[De body `16142..1619e`](../build/pwrgoal/m17-host/next-boundary-assembly/mame/016142-01619e.asm)
zet bit7 en bit5 in de eerste actorbyte, wist de snelheid, zet hoogte op 1 en
kopieert facing +5c naar +5e. Daarna initialiseert hij:

| Oorspronkelijk register | Waarde | Data |
|---|---|---|
| A3 | `1613a` | Vier imagebases: `09d6, 1271, 1271, 18ea`. |
| A4 | `1619e` | DBRA-tellerwoorden: `2, 3, 10, 2, ffff`. |
| A1 | `161a8` | Pose-offsets: `0, 1, 2, 1, ffff`. |
| D6 | `00000003` | Volledig gedefinieerd door MOVEQ vóór helper `17830`. |

[Helper `17830`](../build/pwrgoal/m17-host/next-boundary-assembly/mame/017830-0178c8.asm)
maakt de getimede reeks. Hij leest D7 uit A4, pose uit A1, gebruikt voor een
niet-nul facingwoord een offset van 3, en tekent via
[`17188`](../build/pwrgoal/m17-host/next-boundary-assembly/mame/017188-0171e8.asm).
Die beeldhelper kiest uit vier bases op basis van de oorspronkelijke LOD en
projectieschaal. De tellerwoorden zijn DBRA-begintellers: ze mogen niet als
reeds genormaliseerde frametijden worden behandeld.

De echte yield in deze helper is `17854 → 974`, met hervatadres `17858`.
Bij actor+58 gelijk aan 2 en zonder eerder contact onderzoekt `51ce` een
tegenstander. Een hit kan actor+a6 en actor+96 schrijven, `2c7ba` aanroepen,
`7d98` uitvoeren en geluid `6c` aanvragen. Dit is dus ook een contactactie;
alleen de eigen actorpixels testen zou relevante effecten missen.

Na de reeks schrijft de body D6=6 en herhaalt helper `15510` via DBRA. Daarna
volgt eventueel nog `7d98`, worden de twee flags en hoogte gewist, en kiest
de body op actor+9e tussen een gewone RTS en de reset `14ba8`. De exacte
hulpregisters, writes aan een tweede actor, geluid en volgorde moeten in de
volgende implementatiestap met oorspronkelijke instructies worden vergeleken.

De beeldfamilies die uit deze specifieke tabellen volgen zijn `09d6..09db`,
`1271..1276` en `18ea..18ef`. Ze zijn bij deze contextanalyse nog niet aan de
atlas toegevoegd; dat hoort bij de daadwerkelijke actie-implementatie.

## `fe08` is een nieuwe scorervariant

Deze tweede grens is wel een actieve doelpunttaak. De huidige fixture bevat:

| Native veld | Waarde |
|---|---|
| active / finished | true / false |
| entry / variant | `fe08 / fe08` |
| sequence | `fe08` |
| table | `00000000`, adapterveld, geen CPU-A4-dump |
| D5 | `80030000` |
| D7 | `1b7f01c0` |
| Opgeslagen D6 | `00000050`, **live_d6_known=false** |
| Return-depth / wait | 0 / 0 |
| Callback | `168d6` |

De scorer staat op `15c0 / 0cc9`, hoogte 0, snelheid 0. Actor+00 is bij de
callbackdispatch veranderd van `0101` naar `c101`. De body `fe08` zelf is nog
niet uitgevoerd.

De selector op `f570` is al vertaald. Uit de bewaarde eindseed `33a6`, de
omkeerbare RNG en de onmiddellijke hoststop is aanvullend af te leiden:
seed vóór deze selectie `640c`, doelpaar `f47e`, keuzetabel `f466`, keuzeindex
1, relatieve offset op `f46a` en uiteindelijk `fe08`. Dit is expliciet een
algebraïsche afleiding uit de huidige bron en fixture, geen extra natuurlijke
CPU-opname. Het doel-LONG `1b7ffe40` wordt door de zijdebit `1b7f01c0`.

De huidige native selector bewaart nu het opgeloste actieadres in `sequence`.
Dat komt op deze grens overeen met de A3 na de oorspronkelijke `ADDA.W` op
`f5c8`. De eerder geleverde M16-checkpoints blijven ongewijzigd: daar stond
op hun grens nog het keuzeoffsetadres. Nieuwe en oude native contexten mogen
niet achteraf tot één veronderstelde CPU-registerdump worden omgeschreven.

### Waarom deze variant een aparte vertaling vraagt

[De oorspronkelijke `fe08`-body en callbacks](../build/pwrgoal/m17-host/next-boundary-assembly/mame/00fe08-00fed6.asm)
zetten eerst `410786=b8`, roepen de bestaande doelbenadering `10b7a` aan en
remmen vervolgens af via `10be2`. Daarna bepaalt de lichaamsrichting een
pose-offset. De body kiest met `RNG & 000c` één van vier LONG-pointers op
`fdf8`: `fd80`, `fd9c`, `fdba` of `fdd6`.

Het eerste WORD van zo'n programma komt in teller `410778`. D6 wordt daarna
een **volledig gedefinieerde programmacursor**, opgeslagen en tijdelijk met A0
verwisseld via EXG. A3 wijst naar een duur/pose-subsequence; de volgende
subsequence volgt een gesigneerd relatief WORD vanaf het adres van dat WORD.
A4 begint als callback `fe9c`. De basepointer `410782` begint op `fd4e`, met
drie gelijke bases `0fcc`.

Dit is dus weer een ander oorspronkelijk besturingsformaat dan de WORD-lus
van `10296` en de getagde LONG-lijst van `10118`. De lijst bevat nul als
subsequencewisseling en negatieve woorden als callbackmarkering. `EXT.W D7`
behoudt daarbij de oorspronkelijke breedte. Callback `fe9c` vraagt geluid
`86` aan, verlaagt de teller en kan A4 veranderen aan de hand van de
programmacursor.

Callback `feb6` verwijdert expliciet vier bytes van de stack, zet A3 op
`fc86`, wijzigt de beeldbasepointer naar `fc56`, kiest callback `fd40` en
springt rechtstreeks naar de gedeelde lus `fcd4`. Dat mag niet worden
vervangen door een normale callback-RTS. `fd40` vraagt geluid `89` aan. De
gewone bodyyield heeft hervatadres `fe94`; de gedeelde lus heeft `fd10`.
De staart eindigt bij `f5f0`.

Alle vier programmalijsten, hun letterlijke bytes, elk relatief WORD met zijn
berekende doel, de beeldbases en de fallbackreeks zijn opgenomen in
[tables.json](../build/pwrgoal/m17-host/next-boundary-assembly/tables.json).
Die lijst classificeert de relatieve doelen niet als bewezen uitgevoerde
subsequence/callback: dat hangt van de echte D6/A0/A4-cursor af en moet nog
worden uitgevoerd in het orakel.

### Beknopte natuurlijke zoekaanwijzing voor een latere FE08-opname

De gewone inputrecepten van de M17-zoekruns bereikten de gewenste `10296` en
`10118` niet, maar registreerden wel echte `fe08`-ingangen. Zonder
inputverschuiving verscheen `fe08` bij origineel framewoord `117e` voor
actor `412fc8`; met 180 frames inputverschuiving verscheen `fe08` op framewoord
`4877`, eveneens voor `412fc8`. Dit zijn uitsluitend entry-observaties uit
de [begrensde zoekstatus](../build/pwrgoal/scorer-variants/natural-capture-status.json),
geen doorlopende FE08-uitvoeringsvergelijking. Ze geven de volgende agent een
concreet gewoon inputrecept om gericht een kleine echte FE08-opname te maken.

## Oorspronkelijke listings opnieuw maken

```sh
python3 scripts/export_m17_boundaries.py --mame scripts/mame_headless.sh
```

De exporter gebruikt de geverifieerde `maincpu.bin`, de oorspronkelijke
ROM-set voor MAME en de vier hierboven genoemde checkpointparen. MAME 0.276
maakt de getoonde assembly; alle getoonde opcodebytes worden tegen de ROM
gecontroleerd. Capstone bepaalt alleen instructiegrenzen binnen de expliciet
gekozen intervallen.

Het [disassemblerreceipt](../build/pwrgoal/m17-host/next-boundary-assembly/disassembler-receipt.json)
omvat **381 instructies en 1.304 opcodebytes**. Er zijn 18 kleine datablokken.
[scope.json](../build/pwrgoal/m17-host/next-boundary-assembly/scope.json)
bindt de betrokken huidige bronnen en markeert deze export als externe
context. Cachegebruik is expliciet: eerder door MAME gemaakte listings
worden opnieuw bytegecontroleerd; `--force` vraagt nieuwe MAME-decodering.

Deze export voegt **nul** C-implementaties en **nul** nieuwe oorspronkelijke
uitvoeringsgevallen toe. De volgende agent kan hiermee direct beginnen aan
`16142` plus zijn getimede contacthelper, of aan het cursorgestuurde
`fe08`-programma, zonder historische frame-dumps of een Ghidra-database.
