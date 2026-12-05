# Oorspronkelijke aftrapbeelden

De aftrapcallback `0x10748` gebruikt de basistabellen `0x1072a` en `0x10730`,
met drie detailniveaus. De richting bepaalt de basistabel. De reeks op
`0x10736` bevat vier segmenten met offsets 4, 12, 20 en opnieuw 12.
De oorspronkelijke renderwoorden behouden ook bit15 voor de spiegeling.

De tabel is geen gewone keeperreeks: de teller wordt vóór het tekenen
verlaagd en het hoge bit in het derde segment triggert de balvrijgave.
Het eerste segment tekent daardoor zeven updates; daarna volgen acht,
zestien en acht updates. De complete callback tekent 39 updates en geeft
op update16 de bal vrij. De instructievergelijking staat bij de
[wedstrijdmodule](match.md); de exporter leidt de poses rechtstreeks uit
hetzelfde oorspronkelijke tabelbereik af.

## Export

`powergoal/match_animations.py` levert:

- Twaalf verschillende aftrapgraphic-ID's over de twee basisrichtingen en
  detailniveaus; dubbele basistabellen blijven als oorspronkelijke aliases staan.
- Alle twaalf aftrapbeelden met renderwoorden 3, 6, 32771 en 32774.
  De laatste twee bevatten de oorspronkelijke horizontale spiegelbit.
- De al teruggewonnen gewone speler- en opvangbeelden met renderwoord3 voor
  de twee ontvangende spelers in de native proef.
- Vier PNG-atlassen, 1.104 gerenderde kleur-/spiegelvarianten, oorspronkelijke
  ankers, ROM-recordadressen en RGBA-hashes.
- Een [lokale animatieviewer](../build/pwrgoal/match-animations/index.html) met
  richting, detailniveau, renderwoord en de oorspronkelijke tekenvolgorde.

De vier atlassen gebruiken het palet van de vastgelegde wedstrijdframe2580.
Een vaste paletexport bewijst geen volledige palette-update of camera.
De ontvangende spelers krijgen in de proef neutrale invoer; deze extra
beelden voegen geen team-AI toe.

Alle 1.104 atlasuitsneden zijn teruggelezen en vergeleken met hun oorspronkelijke
samengestelde RGBA-hash. Alle 96 tabel-/detail-/renderwoordlookups bestaan.
De [packing receipt](../build/pwrgoal/match-animations/atlases/packing-validation.json)
is een assetcontrole; deze gevallen tellen niet mee als nieuwe
MC68020-instructievergelijkingen.

Opnieuw exporteren en controleren:

```bash
python3 -m powergoal.match_animations
```

De benodigde programmatekst, tegelindices, bestaande atlasmetadata en
paletcapture staan al in het project. Alleen de standaard Python-library is
nodig. Het kerncontract voor de aftrap blijft [match.md](match.md).
