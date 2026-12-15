# Stemkeuze bij volle bezetting — EN, World 2.2O

Bronstand cart bij de proef: `d10d65ff1` met de meetcode uit deze wijziging.
MAME 0.285, geïsoleerd EN-bord. BMSX-doel bij analyse: `526e1c813`.
Dit zijn **geen** metingen van de BMSX-sequencer, IRQ-marge of Mini.

## Paarsgewijze proef

Gebruik een lege lokale uitvoermap buiten de cartbronnen. PY is de Python-omgeving
met de arcade-tools; MAME is het absolute pad naar de executable.

```sh
PYTHONPATH="$PWD/tools/arcade/src" npm run test:exec -- "$PY" \
  carts/2026/dev/tools/check_voice_budget.py "$ROM" "$MAME" "$OUT"
```

Per muziekstuk twee koude starts. Frame 650: 3C+6B+3D+3E (de vier tribunes)
en muziek. Alleen in de tweede run volgt 96 op een vooraf gekozen frame van
volle bezetting. Dit zijn opzettelijke drukproeven, geen bewering dat het
spel een supershot toestaat op het selectiescherm. De tap verandert geen lijst.
De controle koppelt elke fysieke stem aan haar eigen opeenvolgende aanvragen:
bij een akkoord kan het bord de stemmen in een andere volgorde starten.

| Muziek | Extra 96 | Aanvragen | Vrij | Herhaling | Prioriteit | Piek lopend / gain / signaal |
|---|---:|---:|---:|---:|---:|---:|
| 53 selectie | — | 677 | 457 | 65 | 155 | 32 / 32 / 29 |
| 53 selectie | 1335 | 683 | 453 | 68 | 162 | 32 / 32 / 29 |
| 79 goal | — | 305 | 204 | 28 | 73 | 32 / 32 / 29 |
| 79 goal | 901 | 311 | 201 | 28 | 82 | 32 / 32 / 30 |

De offline reconstructie klokt de registerwrites op 29.761 Hz. Lopend is
vóór de END-test van het sample; gain telt niet-nul na de ES-logtabel.
Signaal telt per sample stemmen waarvan minstens één kanaal 525 eenheden
op de 20-bit bus haalt (circa −60 dBFS), vóór som, DSP en DAC. Het is geen
gehoortest en geen rechtvaardiging voor het verwijderen van zachte lagen.
Op het moment van de opdracht waren 32 stemmen bezet, waarvan respectievelijk
13 en 16 boven de signaalgrens. Alle vier tribunes speelden door.

96 start één impact en vijf overlappende echo's. Bij 53 nam het programma
slots 30, 15 en 27 af; 29, 19 en 5 waren inmiddels vrij. Slot 27 stopte na
1.730 samples in plaats van 5.510 zonder 96. Piek in de laatste 298 samples:
9.877 (circa −34,5 dBFS). Bij 79 werden alle zes slots 21, 26, 29, 4, 2 en 18
afgenomen; hun laatste pieken waren 30, 10, 14, 43, 388 en 436. Een harde
afkap en een zachte uitklank zijn dus beide mogelijk.

## Waar de keuze vandaan komt

- C179DA..C17A46 initialiseert de lijsten en de records vanaf D94A met
  stap AA. In deze modus ligt slot 31 vooraan in de vrije lijst D844.
- C17410..C1748C en C1748E..C17520 zoeken herhalingen in D850. Vrij gaat
  voor; bij een match gebruikt de code D7 indien gezet, anders D2.
- C17670..C1770E zoekt klasse 00 in D850, dan D848. Bij hogere prioriteit
  volgt dezelfde volgorde voor 40. Boven 40 komt daarna de kop van D850
  of D848 in aanmerking. Bij gelijke klasse blokkeert bit 4 van +0C de
  gevonden kandidaat. Geen sortering op samplevolume.
- De tap toetst de gekozen recordpositie bij de writes op +97 aan de
  lijstinhoud en de herhalingsregisters van dat moment. Alle 1.976 keuzes
  kwamen overeen. Dit bewijst niet dat een zelfstandige sequencer de lijsten,
  D2/D7 en het tijdstip van vrijgave al correct bijhoudt. Niet toegekende
  aanvragen zonder write vallen buiten deze vergelijking.
- C196A8..C196F4 zet de bron klaar; C177F6..C1781A start de groep.
  De bronidentiteiten worden per slot vergeleken met de aparte aanvalstap.

De nieuwe APU heeft 32 BADP-capabele stemmen, geen aparte achtstemmenpool.
De EN-keuze hoort bij de cart. Meet TIME/DEST/DATA en de druk op MUSIC en
LIVE pas aan de uitvoerende BMSX-sequencer. De EN-bus is geen schatting van
die kosten. Stop geen registeropname in de cart.

## Uitvoering op de timed APU

De cart kiest vrij, daarna uitklinkend, daarna op prioriteit en leeftijd.
Muziek, effecten, omroep en tribunes delen 32 plaatsen. Dit is geen exacte
reconstructie van de EN-lijsten. De droge mix gebruikt gedeelde PCM8-bronnen
en per noot gemeten niveaus, niet de volledige filter- en effectautomatisering.

Genereer bij de overstap met prepare_cart.py in een lege uitvoermap: de oude
WAV-atlassen zijn geen invoer. Twee lokale builds leverden dezelfde 17
audiobestanden (1.833.437 bytes). De metingen van vaste stereoslots en
commands.csv horen bij de vorige APU (meetstand 3a661547f). Voor een nieuwe
opname: compare_music.py capture.raw 2 10 meet tien seconden vanaf seconde
twee in de stereo Libretro-callback (48 kHz, S16LE). De optionele argumenten
--original en --original-start vergelijken een gelijk tijdvenster zonder
noten opnieuw uit te lijnen. Deze signaalmeting bewijst geen stemkeuze of
volledige scènepariteit.
