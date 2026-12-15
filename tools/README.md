# Offline arcadeonderzoek

De rombuilder draait geen Python. Als de PNG-bronnen en de gegenereerde
speldata er al zijn, heb je deze pakketten niet nodig om een cart te bouwen.

- **[arcade-hw](arcade)** (`arcade_hw`, alleen de standaardbibliotheek)
  controleert chips, reconstrueert ROM-regio's en decodeert F3-beeld en
  ES5505-samples. De aanroeper levert de setdefinitie. De MAME-parser leest
  de subset van de driver met `ROM_REGION` en de gebruikte `ROM_LOAD`-varianten.
- **[taito-football](taito_football)** (`taito_football`) bevat de MC68020-
  actortaken en vergelijkingen tussen de oorspronkelijke voetbalspellen.
  De programma's, opnamen en onderzoeksgegevens zijn expliciete invoer.
  Zie [de herhaalopdrachten](../carts/2026/dev/plans/vergelijking-powergoal.md#herhalen).

De carts bepalen zelf welke bronnen ze gebruiken, hoe ze die naar hun eigen
speldata vertalen en hoe ze de cart met opnamen vergelijken. Het bestaande
Power Goal-onderzoeksarchief blijft zelfstandig reproduceerbaar.

## Installatie vanuit de reporoot

Gebruik voor `PY` de Python van je virtuele omgeving (3.11 of hoger).
Voor uitsluitend de [beeldexport van 2026](../carts/2026/dev/portretten.md)
volstaat de eerste opdracht. De volledige extractie gebruikt ook NumPy,
een C-compiler en MAME. Alleen voor de spelanalyse is Unicorn nodig.

```sh
uv pip install --python "$PY" -e tools/arcade pillow
uv pip install --python "$PY" numpy
uv pip install --python "$PY" -e tools/arcade -e tools/taito_football
```

[De setdefinitie van 2026](../carts/2026/dev/romsets.json) bevat de
chipindeling en hashes, geen ROM-inhoud. Het veld `source` identificeert de
exacte MAME-driver. Bij een bewuste bronupdate is `sets` het resultaat van
`arcade_hw.mame.parse_driver(driver_text, ["intcup94"])`. De extractie
gebruikt de vastgelegde definitie en heeft de driver niet nodig.

De hardwaretests werken zonder ROMs of opnamen:

```sh
npm run test:exec -- "$PY" -m unittest discover -s tools/arcade/tests
```
