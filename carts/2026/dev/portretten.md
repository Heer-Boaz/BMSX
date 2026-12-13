# Portretten vervangen

Zet eigen PNG's naast [art/portraits.json](../art/portraits.json). Het
manifest is een lijst opdrachten, geen verplichte complete set. Met `{}`
bouw je de oorspronkelijke beelden. Voorbeeld:

```json
{
  "captain/0": { "file": "aanvoerder.png", "align": [0.5, 1] },
  "captain/0/selection": { "file": "tenue.png", "box": [0, -12, 72, 108] },
  "captain/0/hit/1": { "file": "au.png", "fit": "cover" },
  "coach/1/goal": { "file": "juichen.png", "pixel_art": true },
  "referee/wait/0": { "file": "horloge.png", "crop": [0, 0, 300, 240] }
}
```

Dit vervangt aanvoerder 0 in alle kaders, met een ander beeld voor de
grote selectie en het tweede beeld van een botsing. Trainer 1 krijgt
alleen bij een doelpunt één vaste afbeelding. De scheidsrechter krijgt
alleen in de eerste wachtpose een nieuw portret. De specifiekste opdracht
wint, ongeacht de volgorde. Die opdracht beschrijft het hele beeld en
erft geen opties. Een plaatje voor een hele animatie houdt dus dezelfde
tekening aan tot je afzonderlijke poses invult.

## Opbouwen

Vanaf de reporoot met de project-Python (NumPy en Pillow) en de eigen
World-ROM. Voor een nieuwe installatie gebruik je de normale volledige
`prepare_cart.py` zonder `--portraits-only`. Voor een bestaande installatie
is ook **eenmalig na deze formaatwijziging** de korte opdracht nodig:

```sh
"$PY" carts/2026/dev/tools/prepare_cart.py "$ROMS/intcup94.zip" --portraits-only
npm run build:cart -- 2026
```

Na een PNG- of manifestwijziging herhaal je beide opdrachten. Gebruik
`--portraits /pad/naar/set.json` voor een aparte set; bestandsnamen zijn
relatief aan dat bestand. De korte opdracht bouwt alleen de gekoppelde
composieten, kleuren en HUD-data opnieuw, zonder MAME of audiobewerking.
De uitvoer in `dev/generated` is afgeleid; bewerk die niet zelf.

## Namen en kaders

Nummers beginnen bij nul. Je kunt op elk niveau vanaf het personage
stoppen, bijvoorbeeld `coach/2`, `coach/2/celebrate` of `coach/2/celebrate/1`.

| Personage | Onderdeel | Standaardkader |
|---|---|---|
| `captain/0` t/m `captain/7`, van links naar rechts | `icon` | 32×48 |
| | `selection/preview`, `selection/chosen` | 64×96 |
| | `idle`, `knockdown/0..2`, `hit/0..2` op het scorebord | 48×32 |
| | `win/0..2`, `loss/0..2` op de uitslagkaart | 48×32 |
| `coach/0` t/m `coach/2` (drie typen, gedeeld door landen) | `kickoff`, `goal/0..2`, `two_down/0..2`, `concede/0..2`, `disappointed/0..2` | 80×80 |
| | `celebrate/0..2` | 80×112, 112×80 of 80×128 per type |
| `referee` op het continue-scherm | `wait/0..1`, `refused/0..3`, `accepted/0..1` | 128×96 |

De scheidsrechter en trainers op het veld zijn aparte acteurs. De klok,
teksten, vlaggen, kaders en de twee cursors zijn geen deel van de PNG.

* **Bron:** `crop: [links, boven, rechts, onder]` kiest een uitsnede in
  bronpixels (rechts en onder exclusief), bijvoorbeeld uit een strip.
* **Verhouding:** `fit: "contain"` past de hele bron in het kader en vult
  transparant aan. `"cover"` vult het kader en snijdt overschot weg.
  `align: [0.5, 0.5]` centreert; `[0.5, 0]` houdt de bovenkant vast.
  `pixel_art: true` kiest naaste buur in plaats van Lanczos.
* **Scherm:** `box: [dx, dy, breedte, hoogte]` verplaatst en vergroot of
  verkleint het kader vanaf de oorspronkelijke linkerbovenhoek, vóór de
  bestaande spiegeling en zoom. Dit kan bij de grote selectie, trainers
  en scheidsrechter. Veelvouden van 16 zijn niet nodig. Houd rekening met
  overlap van tekst en schermranden. Iconen, HUD en uitslag behouden hun
  vaste kader; gebruik daar `crop`, `fit` en `align`.
* **Kleur:** standaard delen de nieuwe beelden per personage 32 eigen
  BGR555-kleuren. Alfa onder 128 is transparant. De originele beelden
  behouden hun palet en de trainers hun fade. Voor dynamische kleuren
  gebruik je `pens: true` met een geïndexeerde PNG: index 0 transparant,
  1–31 de bestaande spelkleuren, niet de RGB-kleuren van de PNG. Bij de
  gekozen aanvoerder zijn 1–15 gezicht/haar, 16–24 verloop en 25–31 tenue.

## Timing en opslag

De pose is een tekening, geen tijdstip. De uitslag begint bijvoorbeeld
bij tekening 1. Pas de gedeelde cartlib-Timelines aan in
[captain_reactions.lua](../content/captain_reactions.lua),
[coach_reactions.lua](../content/coach_reactions.lua) en
[continue_referee.lua](../content/continue_referee.lua). Bij een wijziging
van alleen de timing volstaat de cartbuild.

De gewone PNG-route van de rombuilder maakt GX-atlassen. Deze cart gebruikt
echter geïndexeerde composieten en twee vaste HUD-vakken. Daarom staan de
bronnen buiten `res`: [portrait_art.py](tools/portrait_art.py) levert alleen
de gekozen pixels en kleuren aan de bestaande art-build. De cart houdt
dezelfde tegelcache en VRAM-pagina's. Grotere kaders kosten wél extra
tegelverkeer. De start van een reeks is nu een 32-bits celindex, de
tegel-ID blijft 16 bits. De art-build slaat geen afspeelprogramma's meer
op vóór de HUD of de gezichten.
