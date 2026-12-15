# Eerste Franse onderschepping — International Cup ’94, 2.2O

In de speelbare VS–Frankrijk-aftrap kiest Frankrijk nu zijn eerste jager.
Gewoon rechts lopen kost de VS de bal. Wie om de eerste verdediging heen
loopt, kan nog steeds zelf op doel schieten. Bij balverlies gaat de
1P-markering naar een andere Amerikaan; de oude baldrager maakt zijn
eigen reactie af. De scheidsrechter volgt de wedstrijd. Dit is directe
BLua32-spellogica, geen film, FSM-adapter of ingelezen opstelling uit RAM.
De Power Goal-cart, C-referentie en extractors zijn behouden.

## Van originele instructies naar spelgedrag

| 2.2O hoofdprogramma | Eigenaar in de cart | Belangrijk verschil met een benadering |
|---|---|---|
| `80d0..81aa`, `be58..becc` | `game/relations.lua` | De baltaak rangschikt de vier dichtstbijzijnde veldspelers per ploeg, met behoud van slotvolgorde bij gelijke afstand. Een individuele speler onderzoekt **één** tegenstander per scan en houdt twee minima bij. Dat is niet dezelfde lijst. |
| `1fbc`, `2f07e..2f340`, `2e672/2e7d2`, `2eef8` | `game/{random,outfield}.lua`, `prepare_cart.py` | De bewezen generator uit Power Goal heeft hier andere lezers. Per positiekeuze wordt één woord getrokken, ook wanneer dezelfde tactische baan behouden blijft. Rol, ploeg, balvak en positie van de vorige tekening bepalen bestemming en snelheid. |
| `2fc14..2feaa`, `2ffc4..30036`, `2eec2` | `game/outfield.lua` | De dichtstbijzijnde Franse verdediger wacht, legt een koers vast en heroverweegt daarna de ingreep. Ronde, moeilijkheid, afstand, snelheid en toevalswoord tellen mee. Op deze aftrap begint het wachten op `a40` en de eerste stap op `a57`. |
| `a2a8/a722/acbc`, `a494/aa2c/aa92` | `game/{player,challenge}.lua` | Een nabije dribbel verandert de stand van de voet én de balradius: het longwoord `000c0008` is buitenradius **12** en binnenradius **8**. Een verdediger mag na zijn stap naar de drager draaien. Achterom kijken tijdens het lopen heeft een eigen invoer- en posewacht. |
| `b352/b3d4`, `cd46..cdd6`, `7692/770e`, `7658/8578` | `game/challenge.lua` | De sliding verplaatst de speler op de eerste tick. Een contactbit in het animatieprogramma test het vak vóór de voet pas bij hervatting. Overname verandert niet ineens alle vluchtregisters. |
| `bee4 → c646` of `c028`, `cb0c`, `c7fa` | `game/{reaction,poses}.lua` | De gewone val gebruikt twee poseprogramma’s. Bij de captain-ingreep kiest de eerdere kijkrichting tussen schuiven en achterover door de lucht gaan. De luchthoogte hoort bij de tekening, niet bij het Z-woord van de geraakte speler. |
| `d4ea..d5da`, `d754..d7ae`, `d6ca..d6d6` | `game/relations.lua`, `video/pitch.lua` | De besturing onderzoekt één kandidaat per tick. Het oorspronkelijke speciale tenue blijft bij de speler, niet bij de verplaatsende 1P-markering. De animatie van een reeds getekende speler verandert niet achteraf door de tackle van een later slot. |
| `20bc8..20ce6`, `21588`, `2169a`, `21778` | `game/referee.lua` | Fluitsignaal, omkijken, lopen en de plaatsgebonden toevalslezingen van de scheidsrechter hebben een eigen taak; die lezingen beïnvloeden ook latere veldspelers. |

Voor de observaties zijn de [debugger-instructiehook](https://github.com/mamedev/mame/blob/master/src/emu/debug/debugcpu.cpp)
en [uitvoerlus van de M68000-familie](https://github.com/mamedev/mame/blob/master/src/devices/cpu/m68000/m68kcpu.cpp)
in MAME bekeken. Een breakpoint bij een instructie is geen observatie ná
die store. Daarom leggen de scripts zowel dispatch/tekenaanroepen als
gepubliceerde woorden aan het einde van het frame vast. Het eigen
basisprogramma en de grafische tabellen komen uitsluitend uit de lokale
`intcup94.zip`; de tests lezen geen beelden of traces in de cartridge.

## Wat daadwerkelijk is vergeleken

- **Normale cartstart, zonder ingevoerde toestand:** 88 aaneengesloten originele ticks
  (`a40..a97`). Balwoorden, verticale snelheid, beide camerawoorden, drager,
  geselecteerde speler en de twee hoofdrolspelers zijn gelijk. Beide originele
  composietnummers zijn vergeleken bij elk van de 51 tekenticks `a65..a97`.
  Er is géén belofte dat de overige spelers bij een ander toevalswoord dezelfde
  baan moeten kiezen.
- **Dezelfde fysieke route, alleen het originele toevalswoord als testinvoer:**
  vanuit de nieuwe opstelling met `908e` (gemeten op tick `94d` vóór de
  veldentree), rechts op `a65`, los op `aa1`. Voor **126 opeenvolgende
  ticks** (`a40..abd`) vergelijken we tevens X/Y, kijk- en looprichting,
  balafstand en balrichting van **alle twintig veldspelers**, de scheidsrechter
  en het toevalswoord. De twee keepers vallen buiten deze vergelijking.
  De productiestart gebruikt nul en bevat dat meetwoord niet.
- Op `a6e` zet de Fransman de sliding in; de Amerikaan bezit de bal nog. Op
  `a6f` komt hij op de Franse voet terecht op **(−305, 3574)**, hoogte 1,
  snelheid 26, richting 133. Op `a71` bestuurt 1P de tweede Amerikaan.
- **Twee afzonderlijke, gecontroleerde MAME-proeven**, niet als natuurlijke
  wedstrijden geteld: op de bestaande sliding-entry is uitsluitend spelerbit
  9 aangezet. Voor de tweede proef is óók de kijkrichting bij het begin van
  de reactie gelijkgezet aan die van de tackelaar. Per proef zijn 64 ticks
  van slachtofferpositie, beide richtingen, register-Z, tekenhoogte en
  daadwerkelijk getekende composiet vergeleken. De achterwaartse val heeft **22 tekeningen
  met luchthoogte**; de grondvariant nul.
- **Echte invoer in BMSX:** onderschepping en overname van de besturing,
  pass, schot, zijlijn en een omloop vanaf de aftrap met een doelpunt door
  1P en herstart met Start. De oude proef die simpel rechtdoor liep door
  stilstaande verdedigers is geen doelpunttest meer. Dezelfde release-ROM
  speelde via de WSL-libretrohost met softwarevideo. Beelden van sliding,
  schot, doelpunt en de volgende opstelling zijn apart bekeken.

[Meetstaat, controlesommen en hostkosten](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-05-onderschepping-meting.json).
De drie native tijdlijnen gebruiken een ongepaceerde SDL-dummyhost zonder
audio, finale blit of swap: geen bewijs voor een echte schermdeadline, de
browser of de SNES Mini. De 11.730 verschillende originele pentegels staan
in ROM; de bestaande VRAM-spritecache blijft 1.024 tegels / 256 KiB. De
twee framebuffers en tien grasbladen blijven samen 962.560 bytes; veld- en
kitpaletten samen 2.816 bytes. Dit is geen meting van de hele heap.

## Reproduceren en hervatten

Bouw met de actuele BIOS/toolchain zoals in [aftrap.md](aftrap.md).
De extra bewijzen kunnen onafhankelijk opnieuw worden gemaakt:

```sh
S=carts/2026/dev/tools
# MAME is de executable, ROMS de map met het eigen archief, O een nieuwe meetmap.
npm run test:exec -- python3 "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" \
  --route right --trace-kickoff --out "$O/right"
npm run test:exec -- python3 "$S/duel_digests.py" "$O/right"
for f in air ground; do
  npm run test:exec -- python3 "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" \
    --route right --trace-kickoff --captain-fixture "$f" --out "$O/$f"
  npm run test:exec -- python3 "$S/reaction_digest.py" "$O/$f"
done
for t in kickoff_assert flight_assert duel_assert reaction_assert boot_assert restart_assert; do
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug \
    --test "carts/2026/tests/$t.lua" 2026 || exit 1
done
```

Voor de release-ROM zijn de drie fysieke-invoertijdlijnen ook op de
native host gedraaid. De private kopie zorgt ervoor dat de host
de PNG's niet tussen de carttests schrijft. Stop aan het einde van de
invoer (geen extra onbespeelde frames meten):

```sh
for route in duel kickoff stoppage; do
  d="$O/native-$route"; mkdir -p "$d"
  cp "carts/2026/tests/${route}_frames.json" "$d/input.json"
  case "$route" in kickoff) warmup=270 ;; *) warmup=285 ;; esac
  npm run test:exec -- env SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy \
    dist/bmsx_libretro_host.wsl --core dist/libretro_bmsx.so dist/2026.rom \
    --backend software --video sdl --hidden-window --system-dir dist/system \
    --no-audio --rewind off --crt-postprocessing off --dither off \
    --input-timeline "$d/input.json" --timing-warmup "$warmup" --timing-report || exit 1
done
```

**Vervolgmeting:** zie [de aanval en de keepers](aanval.md) voor de uitgevoerde stappen, de precieze vergelijkingsgrens en de huidige hervatinstructies.

**Uitgangspunt van deze eerdere meting:** speel de Franse aanval door vanaf `0xabe`. Vergelijk
eerst de volgende beslissing van de drager en de eerste betrokken keeper
tegen een verse opname met dezelfde knoppen. De individuele korte
ingrepen (`a3b2 → b3ec/b454`), de andere actieknop, passontvangers,
keeperkeuze en balbehandeling zijn niet met deze sliding afgedekt.
De normale herneming na een goal of uitbal, klok en stand, overige ploegen
en rondes en de oorspronkelijke coach-/finalescènes blijven open.
Voor echte audio blijven de originele commando’s `19/1a` (pass/schot)
en nu ook `18/3a` (sliding/overname) concreet te volgen ingangen;
er is nog geen spelgeluid of muziek geport.

## Verdediging na tegendoelpunten en in latere rondes

- `2e352..2e36a`: per veldspeler geldt het aantal goals van de andere ploeg, maximaal acht. Het verschil in score is niet bepalend. `actors/footballer/off_ball_ai.lua` levert die waarde aan de beslissingen in `positioning.lua` en `attack_ai.lua`.
- `2fc56/2fc9a/2ee44`: bij samenspel beide menselijke spelers overslaan bij het kiezen van de eerste vrije helper. De speler die het doel afschermt gebruikt de eigen speelhelft.
- `2fcbe..2fd42/2ef68`: vanaf ronde twee kiest `game/relations.lua` uit rang 2–4 de eerste geschikte tweede verdediger. Zijn gepubliceerde richting naar de bal moet 80..176 richtingsstappen verschillen van de actuele richting van de bal naar het eigen doel. Vanaf ronde drie heeft de dekking door rol 9 voorrang.
- `2e558/2e5ae`: vanaf ronde twee loopt de achtervolger een snelle bal tegemoet via de bestaande interceptietabel. `2fec2/2ff4c`: vanaf ronde drie dekt de eerste verdediger de doellijnkant van het landingspunt; vanaf ronde zes gaat hij er rechtstreeks naartoe en kan de tweede verdediger de lijn afschermen.

Controle: World 2.2O in MAME, koude start met de invoer van `dev/tools/capture_discipline.lua` (grip). Eenmalig bij de eerste passage van `2e352` de ronde op 2 gezet (40f55c) en de stand op 9–3 (410e68/410e70). Geen invoer uit de BMSX-test. Bij veldklok A40 gaf `2e36e` voor 40f668 en 410068 respectievelijk 3 en 8. Op A40 bereikte 410168 de tweede route bij `2fd26`; beide Franse spelers kregen teller A op `2fe14` en begonnen op A4B bij `2fe6a`. Op A5B kreeg de derde in de rangorde (410568) de tweede route. De gasttest `tests/positioning_assert.lua` toetst dezelfde wachttijd met de derde speler aan de doelkant, plus het wisselen van passdekking in ronde zes. Dit is geen doorlopende replayvergelijking.
