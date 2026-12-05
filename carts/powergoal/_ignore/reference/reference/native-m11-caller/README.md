# Historische M11-callerproef zelfstandig herhalen

Deze map bewaart de werkelijk gebruikte M11-bronnen en de afzonderlijke kopie
met read-only callsite-instrumentatie. De actuele M12-gamecode staat in de
gewone `logic/` en `preview/` mappen; deze historische code wordt daar nooit
overheen geschreven. De eerdere ZIP of een oude native binary is niet nodig.

Vanaf de projectroot:

```bash
python3 reference/native-m11-caller/reproduce.py \
  --out /tmp/powergoal-m11-caller-replay.json
```

Vereisten: Python3 en een C11-compiler. Beide libraries worden afzonderlijk in
een tijdelijke map gebouwd met waarschuwingen als fouten. De controle herhaalt
het volledige neutrale en input8-scenario. Beide volledige128KiB RAM-uitkomsten
moeten identiek zijn aan de vaste fixtures in
`captures/high-ball-native-m11-boundaries/`; de49-integer publieke snapshots
moeten onderling gelijk zijn. De extra probe leest vervolgens alleen de caller,
actor, actie-entry en actieargumenten.

Beide gevallen gebruiken caller2: de geneste aanvallende selector. Neutraal
bereikt31f16 bij4132c8 na2411 complete updates; input8 bereikt31c52 bij412fc8
na1701. De instructies van de nieuwe acties zijn in deze oude code nog extern.
Dit is bewijs van de **native M11-callsite en herkomst van de fixtures**. Het
voegt nul originele MC68020-vergelijkingen toe. De actuele hoge-balvalidator en
natuurlijke MAME-opnamen bewijzen afzonderlijk de originele routines en callers.

`source-inventory.json` bevat de hashes van113 historische bronbestanden en de
hash van het toen gebruikte M11-archief. `original-source/` is daar bytegetrouw
uit gehaald en tegen de oorspronkelijke `source-baseline.json` gecontroleerd.
`probe-source/` is precies de gebruikte geïnstrumenteerde kopie; alleen het
teamhostbestand heeft de uitleesfunctie en callsite-observatie. De geslaagde
lokale herhaling staat in `reproduction-validation.json`, met bron-, script-
en invoerhashes. De scripts wijzigen geen game-RAM om het resultaat te bereiken.
