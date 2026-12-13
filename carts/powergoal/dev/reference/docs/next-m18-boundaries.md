# Volgende grenzen na M18: `cdf0` en `1c7e6`

> **Historische M18-werkbrief.** De hier als volgende stap beschreven CDF0-
> controller en keeperprefix1c7e6 zijn in M19 vertaald. Deze tekst bewaart de
> oorspronkelijke M18-inputs, ranges en toenmalige onderzoeksclaims; zij is
> niet de actuele lijst van ontbrekende bodies. De nieuwe grenzen zijn16cfe
> (neutraal:6836 complete updates, poging6837) en14c26→15dc4
> (held8:13131 complete updates, poging13132). Begin voor vervolgwerk bij
> [next-m19-boundaries.md](next-m19-boundaries.md),
> [foul-controller.md](foul-controller.md) en [keeper-ready-jump.md](keeper-ready-jump.md).


De oude ingangen `16142` en `fe08` zijn in M18 aangesloten. De twee vaste
native scenario's bereiken nu onderstaande grenzen. Dit document bewaart
de vervolgcontext; de nieuwe bodies zijn nog niet als native C vertaald.

| Invoer | Laatste complete update | Eerste gestopte poging | Ingang | Taak/actor | Matchstate |
|---|---:|---:|---|---|---:|
| Neutraal, masker 0 | **6.835** | **6.836** | `cdf0` | Taak `21`; aanvaller `412ec8`, slachtoffer `412cc8` | 3 |
| Rechts aangehouden, masker 8 | **12.570** | **12.571** | `1c7e6` | Keeper `412dc8`, context `40a73c` | 0 |

Beide scenario's hebben stand 0–2 en drie voltooide aftrappen. Een gestopte
poging kan al eerdere taakslots en RAM-writes hebben uitgevoerd; zij
verhoogt de teller van complete updates niet. Bewaar vóór- en na-poging
daarom afzonderlijk. Dit zijn native checkpoints, geen oorspronkelijke
MAME-register- of scheduleropnamen.

## Exacte kleine invoer

| Scenario/moment | RAM | Publieke snapshot en adapters |
|---|---|---|
| Neutraal vóór poging | [RAM](../captures/native-m18-boundaries/neutral-before-next-attempt-workram.bin) | [JSON](../captures/native-m18-boundaries/neutral-before-next-attempt-snapshot.json) |
| Neutraal op `cdf0` | [RAM](../captures/native-m18-boundaries/neutral-at-boundary-workram.bin) | [JSON](../captures/native-m18-boundaries/neutral-at-boundary-snapshot.json) |
| Held8 vóór poging | [RAM](../captures/native-m18-boundaries/held8-before-next-attempt-workram.bin) | [JSON](../captures/native-m18-boundaries/held8-before-next-attempt-snapshot.json) |
| Held8 op `1c7e6` | [RAM](../captures/native-m18-boundaries/held8-at-boundary-workram.bin) | [JSON](../captures/native-m18-boundaries/held8-at-boundary-snapshot.json) |

Elk RAM-bestand is 128 KiB. Exacte hashes, actorbytes, contextwoorden en
herkomst staan in [contexts.json](../build/pwrgoal/m18-host/next-boundary-assembly/contexts.json).
De [native validatie](../build/pwrgoal/m18-host/validation.json) onderbouwt
de bereikbaarheid; het [capturerecept](../scripts/capture_native_m18_boundaries.py)
maakt de scenario's vanuit gewone native inputs opnieuw. Kies bij een nieuwe
opname een nieuwe outputmap en behoud de geleverde M16/M17/M18-inputparen.

## `cdf0`: een afzonderlijke overtredingstaak

Lees de uitgebreide [CDF0-werkbrief](next-m18-foul.md) voor de exacte
RAM-veranderingen, helpers en worker-/announcementgrenzen. De oorzaak is
de hervatting van `17858`: na acht actiebeelden voert `51ce` het contact
uit, gevolgd door `7d98`, geluid `6c` en `5514`. Die laatste helper schrijft
matchstate 3 en vraagt taak `21` aan. De dispatcher `557c` kiest via
LONG-tabel `555c[3]` de ingang `cdf0`.

Op de grens zijn `410140=ffffffff`, `410144=412ec8`, `410148=412cc8` en
de plaats-WORDs `41014c/41014e=19c8/0b53`. **BYTE `4107a2` is nul**;
het WORD op hetzelfde adres is `0019`, omdat BYTE `4107a3=19`. Alleen de
BYTE bepaalt later de branch naar de aparte penaltyroute `10e50`.

De body begint met geluiden `3` en `87`, balloslating `2b288` en
`ce2e JSR d400`, met echte return `ce32`. De aanvaller heeft nog BYTE
`a1` en hoogte 1. De originele helper wacht daardoor via `d3fa → 974`,
resume `d3fe`, op het aflopen van diens eigen actie. Behoud de actieve
`16142`-taak; een gefabriceerde reset zou deze handshake overslaan.

De matchtaak heeft een eigen stack en onbekende inkomende registers.
De nabijheidsactie bewaart D6=3, D7.low `0009` met bekendheidsmasker
`0000ffff` en returns `3035e → 31644`; dat zijn **geen** invoerregisters
van `cdf0`. De eerste `d400`-wait komt bovendien vóór de eigen
`ce9c MOVE.W D0,D7` van de matchtaak. Later bewaart die taak een echte
lijst actorpointers op zijn stack. De oude cornercontext is evenmin
bewijs van een actuele CDF0-stack.

## `1c7e6`: tabelhoogte en grondschaduw in de keeper-ready-route

De [originele listing](../build/pwrgoal/m18-host/next-boundary-assembly/mame/01c714-01c964.asm)
bevat de al bestaande setup, de nieuwe prefix en de gedeelde staart.
De bekende native aanroep levert A2=`412dc8`, A5=`410000` en
A6=`40a73c`. Andere fysieke registers en de originele stack zijn niet
gemeten; de inactieve scorercontext is hiervoor geen vervanging.

| Veld | Vóór poging | Op `1c7e6` |
|---|---|---|
| Actor `+00` WORD | `0031` | `8031` |
| Actor `+58` / `+5a` WORD | `0001` / `000a` | `ffff` / `0000` |
| Actor `+e6` LONG, animatiepointer | `000218cc` | `00021f44` |
| Actor `+f6` LONG, baloverlaypointer | `000226ae` | `000226f2` |
| Context `+26` WORD | `001a` | `0000` |
| Context `+24` / `+12` WORD | `0001` / `0000` | gelijk |
| Actor `+de` LONG | `0001c598` | gelijk: opgeslagen vorige continuation |

De setup op `1c714` heeft dus al writes uitgevoerd. `1c7ae` test
context `+24` en `1c7b2` springt naar `1c7e6`. De opgeslagen actor `+de`
is hier geen fysieke PC-dump. De eerdere mogelijke branch `1c756 → 1cfc6`
is niet deze route: `1cfc6` heeft een ander, reeds afzonderlijk vertaald
afweerprogramma en mag de ontbrekende prefix niet vervangen.

`1c7e6` kiest ROM `227dc`, telt daar **10 bytes** bij op en leest een WORD
op `227e6 + signed(context+12) × 2` naar actorhoogte `+0a`. De actuele
counter is nul; het eerste woord is `0045` (69). Daarna volgen echte
grondprojectie `4580`, schaalhelper `4716` en een onafhankelijke
`3220`-schaduwaanvraag met graphic `3d5`. De prefix heeft geen eigen yield:
zij springt in dezelfde update naar **`1c82a`**.

Die gedeelde staart vraagt bij balbezit eerst `22a2e` aan, voert vervolgens
animatie/body `228e2`, contact `213aa`, eventuele claim/afweer, beweging
`23448` en veldbegrenzing `16f6e` uit. Pas daarna komt de unsigned
countervergelijking met `0018` op `1c880`. Bewaar die volgorde en alle
oorspronkelijke state-/returntakken; een los hoogtebeeld is onvoldoende.

De 24 gewone hoogtewoorden staan op `227e6..22816`. **Counter 24 leest
eerst het volgende headerwoord op `22816`, waarde `000e` (14)**, vóór de
latere countertak in `1c880`. Deze echte ROM-lezing mag niet tot nul
worden begrensd of als een synthetische terminator worden behandeld.
De letterlijke tabelwaarden en ready-/overlaytabellen staan in
[tables.json](../build/pwrgoal/m18-host/next-boundary-assembly/tables.json).

## Code/data en gerichte herbouw

Alle eindadressen hieronder zijn exclusief. De volledige export bewaart
de relevante oorspronkelijke assembly, bytes en bronidentiteiten:

| Bereik | Type/betekenis |
|---|---|
| `cdf0..d15c` | Code: volledige overtredingstaak tot `JMP b18`. |
| `557c..5590`, `55e0..55f0` | Code: match- en actordispatch. |
| `d3f6..d40c`, `8252..827e` | Code: echte actor-ready- en announcement-waits. |
| `1c714..1c7e6` | Code: bestaande keeper-setup en routekeuze. |
| `1c7e6..1c814` | Code: nieuwe tabelhoogte-/schaduwprefix. |
| `1c814..1c964` | Code: gedeelde keeperstaarten; geen nieuwe vertalingsclaim. |
| `555c..557c`, `5590..55e0` | Data: LONG-entrytabellen. |
| `227dc..227e6`, `227e6..22816`, `22816..22818` | Data: header, 24 hoogte-WORDs en daadwerkelijk gelezen volgend headerwoord. |
| `21f34..21f44`, `21f44..21f54`, `226f2..226f8` | Data: ready-animaties en baloverlaybases. |

Extra CDF0-helperranges staan in de werkbrief en
[scope.json](../build/pwrgoal/m18-host/next-boundary-assembly/scope.json).
De [MAME-receipt](../build/pwrgoal/m18-host/next-boundary-assembly/disassembler-receipt.json)
bevat **485 instructies, 1.844 gecontroleerde opcodebytes en 12 listings**;
er zijn acht afzonderlijke datablokken. Deze context voegt nul C-functies
en nul uitvoeringsgevallen toe.

```bash
python3 scripts/export_m18_boundaries.py --mame scripts/mame_headless.sh
```

Vervolg met een compacte oorspronkelijke-instructieoracle op de gekozen
ingang, behoud onbekende registers en vergelijk echte RAM/events/returns.
Gebruik de aanwezige helpers en de bestaande host; houd andere nog niet
vertaalde taak- en reactie-ingangen zichtbaar. Een clean-install, oude
full-frame-dumphistorie of grote nieuwe export is hiervoor niet nodig.
