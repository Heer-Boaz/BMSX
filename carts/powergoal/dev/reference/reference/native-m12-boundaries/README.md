# Reproduceer de twee historische M12-grenzen

Deze map bewaart de **58 ongewijzigde M12-bronbestanden** uit de afgeleverde
ZIP met SHA256 `29e6f4baa4959a85e839e7dd882b901a32f70a5f93883476bc41ebd9de45dc51`.
`source-inventory.json` koppelt ieder bestand aan die gecontroleerde bron.
Het eerdere archief en een oude binary zijn niet nodig.

Voer vanuit de huidige projectmap uit:

```bash
python3 reference/native-m12-boundaries/reproduce.py --out /tmp/powergoal-m12-boundaries.json
```

Python en een C11-compiler volstaan. Het script bouwt de oorspronkelijke host
en daarnaast dezelfde host met `probe.c`, een uitsluitend lezende observatie
van de private actorslots. Beide libraries worden in een tijdelijke map gebouwd;
de huidige gamecode wordt niet vervangen.

Voor beide invoerreeksen worden de toestand na de laatste complete update en
de daaropvolgende, gedeeltelijke grensupdate opnieuw uitgevoerd. Het script
vergelijkt de volledige 128 KiB Work RAM, de hashes van 3 MiB videogeheugen,
alle toenmalige publieke snapshots en de geluidslijst. Acht verdere aanvragen
moeten de grensstate onveranderd laten. De gewone en geïnstrumenteerde
uitvoering moeten volledig overeenkomen.

De bytes en metadata staan onder
[`captures/goal-keeper-native-m12-boundaries`](../../captures/goal-keeper-native-m12-boundaries/provenance.json).
Zonder toetsen is de laatste complete update2534. De volgende aanvraag schrijft
al score0–1 en bereikt `ca22` voor actor `412fc8`, zonder de teller te verhogen.
Met inputmasker8 is de laatste complete update2359; de volgende aanvraag bereikt
keeper `1daac`, actor `4138c8`, context `40bf3c`.

Dit is **native invoerherkomst**, geen oorspronkelijke MAME-capture en geen
MC68020-gelijkheidsproef. De oorspronkelijke instructievergelijkingen en
natuurlijke opnamen staan bij de huidige goal-/keepermodules. De meegeleverde
historische bronnen maken aanvullende inspectie van de oude private hoststate
mogelijk zonder toegang tot de vorige conversatie.
