# USA–Frankrijk: de eerste aanval en de keepers (2.2O)

Frankrijk kan na balwinst een medespeler aanspelen, de bal terug voor het
doel brengen en zelf scoren. De keeper dekt de hoek, loopt uit, springt
en kan een schot terugslaan. Na een parering blijft de bal in het spel.
Ook de twee coaches en de vier reserves langs het veld zijn nu acteurs
uit ’94. Dit zijn **niet** de coachfilmpjes bij een doelpunt.

## Van originele instructie naar cartridge

| Ver. 2.2O, hoofdprogramma | Eigenaar in BLua32 | Getoetst contract |
|---|---|---|
| `2e8ec`, `2f7e8..2fc14` | `game/attack.lua`, `game/outfield.lua` | De ploeg heeft één wisselende ontvangerindex. Balbezit, de afstand tot de bewaker, ploegrol, keeper, spelklok en toevalswoord bepalen dribbel, pass, voorzet of schot. |
| `2ea52`, `2ebbc`, `a7a0`, `a91a`, `8460..851e` | `game/{attack,challenge,kick,relations}.lua` | Voorbereiden is niet loslaten. Na de draai bepaalt de positie van de voet het beoogde landingspunt. De afstand gedeeld door de snelheid bepaalt vluchttijd en lift. De tweede lijst van spelers wordt gerangschikt bij het landingspunt; zij vervangt de ranglijst bij de bal niet. |
| `2fb70`, `9ed6/a2f0`, `ae4e`, `aea6`, `c95c`, `8520` | `game/{field_task,attack,aerial,poses,kick}.lua` | Op de onderzochte drie schoten zijn de aanlooplijsten 8, 8 en 12 ticks. De bal wordt pas **tussen** de poseprogramma’s gelanceerd. De laatste actie gebruikt een ander programma dan de eerste twee. |
| `db22`, `db5c/dbd2`, `110d4..117d4`, `12c34/13368..1354e` | `game/keeper.lua`, `video/pitch.lua` | Twee afzonderlijke keepertaken behouden ook de fractionele helft van hun positie. Oorspronkelijke team-/coachwaarden, de positie van de bal en verschillende in-/uittreedafstanden bepalen de loopbaan. Eigen sprites; geen LOD-offset van een veldspeler. |
| `7466`, `116d0`, `11882..11af0` | `game/keeper_plan.lua` | Kruising met de doellijn, loodrechte kruising, tijd en hoogte voorspellen vanuit de actuele vlucht. Hier helpt Power Goals `4ef4` (`carts/powergoal/game/keeper_plan.lua`, verwijderd na `ac7b50fe5`): dezelfde gesigneerde meetkunde, **niet** dezelfde doelvlakken, zwaartekracht of sprongtabellen. |
| `11be8..12160`, `11fba/12044`, `758e` | `game/keeper_save.lua`, `game/ball.lua` | Eerst naar het snijpunt, eventueel wachten, dan springen en herstellen. Het contactvak wordt tijdens de sprong getoetst. Bij een parering halveert de horizontale snelheid en verandert de koers, ook als het doel niet bereikt zou zijn. |
| `21ca6` (scèneslots 29–34), `2220c`, `223f6/22422`, `23292/23328` | `game/touchline.lua`, `video/stadium.lua` | Beide banken worden in de oorspronkelijke scènevolgorde behandeld. Alleen mensen die door het oorspronkelijke projectievenster komen, doorlopen hun animatie. Zij delen het toevalswoord met het veld: op deze invoer leest de coach het op `abe`, de twee reserves op `ad6` en `ad9`. Extra schermpresentaties verzetten hun klok niet. |

De tabellen en originele composieten komen uit de privé-ROM via
`dev/tools/prepare_cart.py`. Er zit geen emulator, RAM-dump, opname of
lijst verwachte wedstrijdstanden in de spelcode. Veld- en keepertaken lopen
in slotvolgorde. Er wordt niet per tick een lijst van toekomstige balposities
opgebouwd: één voorspelling op de schot-/passpuls en een klein aantal tellers
per actor volstaan.

## Wat gelijk is, en vanaf welke invoer

De originele run start MAME 0.285 koud met normale munt-, start-, keuze- en
richtingsinvoer; het geheugen wordt **niet** beschreven. De uitvoerhook van
[MAME’s 68k-CPU](https://github.com/mamedev/mame/blob/master/src/devices/cpu/m68000/m68kcpu.cpp)
en [debugger](https://github.com/mamedev/mame/blob/master/src/emu/debug/debugcpu.cpp)
onderscheidt een instructie-ingang van een voltooid frame: bij `1354e` en
`7cac` bevatten D2–D4 de gepubliceerde posities, in gewisselde woordvolgorde.
Bij `2f7a` nemen we elke daadwerkelijk aangeboden composiet; bij `2f810`
de invoer van de beslisser, en bij `8460/8520` de uitgifte van de schop.

1. **Ononderbroken vanaf de aftrap:** alleen het gemeten woord `908e` vóór de
   veldentree is testinvoer; de gewone cartridge initialiseert haar eigen
   generator op nul. Beide keepers (X/Y/Z inclusief fracties, kijkrichting,
   aantal en volgorde van de zichtbare lagen) komen **392 opeenvolgende ticks**
   overeen, `94e..ad5`. Voor **259 opeenvolgende ticks**, `a40..b42`,
   zijn de volledige balpositie, verticale snelheid, koers, snelheid, vlaggen
   en bezitter gelijk. Op `b38` kiest de Fransman zijn pass, op `b42`
   laat hij los en onderschept de Amerikaan in slot 4 diezelfde tick.
   Dit is geen bewijs dat alle 22 spelers tot daar dezelfde interne stand hebben.
2. **De latere aanval apart:** op `bc0` kiest de Franse drager een pass
   (los op `bca`); op `c1c` kiest zijn medespeler een teruggetrokken
   voorzet (los op `c26`). De drie schotbeslissingen zijn `c49 → c51`,
   `d13 → d1b` en `d47 → d53`. Elk van de vijf vergelijkingen begint
   met de **invoer** van de drager: live positie, bal, eerder aangewezen
   medespeler, keeper en toevalswoord. BLua32 kiest de handeling, positie
   van de voet, richting, timing, poses en snelheid. Alle balregisters en
   de basiscomposiet zijn op **elke tick tot en met loslaten** vergeleken.
3. **De reddingen apart:** begin bij elk van die drie gemeten schotuitgangen.
   In deze geïsoleerde vergelijking is ook het woord bij het contact invoer:
   de andere 21 spelers en de zijlijn draaien niet mee. De Amerikaanse keeper
   slaat op `c63`, `d21` en `d5b` de bal weg: snelheid **54 → 27**,
   richting **1 → 109**, **223 → 153**, **244 → 154**. Posities en
   aangeboden keeperlagen inclusief herstel zijn over **66, 43 en 42 ticks**
   vergeleken. Balregisters over **29, 34 en 42 ticks**; een latere aanraking
   van een andere speler is geen verwachting voor een geïsoleerde keeper.
4. **Normale speeluitvoering zonder gemeten toestanden:** de gastintegratie
   bestuurt P1 alleen met de pijltjestoets. Frankrijk verovert de bal en de
   Amerikaanse keeper slaat een Frans schot terug in het veld. In afzonderlijke
   software-Libretro-runs scoort P1 rechts en werkt Start, of scoort Frankrijk
   links na de balwinst. Dat laatste is **niet** de MAME-uitslag op die invoer.
   De actuele beelden van de WSL-host zijn apart bekeken.

## Opnieuw uitvoeren

Met het eigen ROM-archief en de gewone BMSX-checkout:

```sh
python3 carts/2026/dev/tools/prepare_cart.py "$ROMS/intcup94.zip"
npm run build:cart -- carts/2026
npm run build:cart -- carts/2026 --debug
for s in keeper attack opposition restart duel flight reaction boot kickoff; do
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug \
    --test "carts/2026/tests/${s}_assert.lua" 2026 || exit 1
done
O="$PWD/.bmsx/intcup94/nieuwe-aanvalsmeting"
npm run test:exec -- python3 carts/2026/dev/tools/capture_match.py \
  --mame "$MAME" --rom-dir "$ROMS" --route right --trace-attack --out "$O"
python3 carts/2026/dev/tools/keeper_digests.py "$O"
```

Voer de native opdracht uit [zoals bij de onderschepping](onderschepping.md),
ook met `opposition_frames.json`. Voor de [meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-05-aanval-meting.json)
is bij alle vier routes een warm-up van 285 hostframes gebruikt. Bewaar
opnamen en ROMs privé in `.bmsx` of buiten Git. Bronstanden in de meetstaat
identificeren deze runs en zijn geen afhankelijkheden.

## Hervatten

- Vergelijk eerst **slot 4 rond `b42 → b43`** (ontvangst, overdracht van
  de 1P-besturing, het laatst opgeslagen voetpunt en eerstvolgende balstap).
  Vergelijk voor de hele aanval ook de eerdere RNG-consumenten rond `b19`
  en de keuzes van de dekkende veldspelers. Verwacht in de originele run
  herovering door Frankrijk op `b67`, geen directe sprong naar `bc0`.
  Plak de gecontroleerde losse vergelijkingen niet aan elkaar als wedstrijd.
- Op dit meetpunt stopte het spel na een **gevangen** bal. De [volgende
  meting](uitworp.md) bewijst inmiddels de landing, uitworp/uittrap en een
  hervatting zonder Start. Doelpunten en uitballen wachten nog op Start.
- Verifieer de andere doelmanacties, bijzondere schoten en hun resets
  afzonderlijk; drie pareringen bewijzen niet alle takken. Werk verder aan
  oorspronkelijke hervattingen, stand, tijd, coach-/doelscènes, toernooi en
  finale. De twee zichtbare coaches zijn niet de animaties van de vieringen.
  Geluid, stemmen en muziek blijven open; naast `19/1a` voor de schop zijn
  nu onder andere `1f/20` bij vangen/pareren concrete ingangspunten.
