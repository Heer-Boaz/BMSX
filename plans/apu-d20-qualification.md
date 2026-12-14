# D20 — eerste beslisproef, 14 december 2026

**Afgesloten hardwareonderzoek, geen emulatorcontract.** De [APU](apu-synthesis-and-effects.md)
leest uit de gewone ROM zonder extra bus. De oude APU- en D20-RTL en hun
builddoelen zijn verwijderd. De [ruwe simulatieresultaten](apu-d20-results.txt)
blijven hier bij de meting. Als productiereferentie voor de faseovergangen en
busdrivers zijn de [PCM](https://github.com/MiSTer-devel/NeoGeo_MiSTer/blob/master/rtl/io/pcm.v)
en [geheugencontroller](https://github.com/MiSTer-devel/NeoGeo_MiSTer/blob/master/rtl/mem/sdram.sv)
van NeoGeo_MiSTer onderzocht. Hun timing is niet die van D20.

Het bordmodel rekent met 120 ns voor een willekeurige leesactie, zoals de
16-bit [Hitachi HN62W4018MTA uit 1996](https://www.hitachi.com/New/cnews/E/1996/960205.html).
Geen page hits nodig. Voor de kaartlogica en de verbindingen zijn de tijden
ontwerpbudgetten, geen gemeten waarden. Met 30 ns voor het interne pad
naast de ROM en 3 ns setup blijft 177,15 − 120 − 30 − 3 = **24,15 ns** over.
Voor de gedeelde lijnen reserveren we 18 ns per richting inclusief drivers,
print en belasting van beide sockets. Zelfs de terugweg met 2 ns klokverschil
houdt 29,525 − 18 − 2 − 3 = **6,525 ns** over. Die begroting en de
pinproef volstaan voor de emulatie; het is geen productiecertificering.

## Historische proefopstelling

Onderstaande commando’s horen uitsluitend bij Git-revisie `9acc5562a`,
waarop deze proef nog in de boom stond. Vanaf de root, met Icarus Verilog 12 (getest: Debian 12.0-3) en vvp:

```sh
npm run test:exec -- make -C hardware check-apu-d20
npm run test:exec -- bash -ec 'cd hardware; vvp build/tests/apu_d20-rx.vvp +trace'
```

Uitvoer: `hardware/build/reports/apu-d20.txt`, optioneel de pintrace
`hardware/build/tests/apu-d20.vcd`. Lokaal stonden de tools onder
`hardware/build/tools/usr` (make-variabelen `IVERILOG=build/tools/usr/bin/iverilog
IVERILOG_FLAGS=-Bbuild/tools/usr/lib/x86_64-linux-gnu/ivl VVP=build/tools/usr/bin/vvp`).
De Makefile probeert ook niet-gerelateerde optionele CPU-dependencies te vernieuwen.
Daarbij faalden cpu_image_inventory, cpu_boot_profile en core_binary64_cpp
op ontbrekende compiler/runtime-symbolen. De vijf D20-simulaties zelf zijn uitgevoerd;
geen uitspraak over de overige hardwaretests.

## Pinproef

U1 bemonstert de socketkeuze één keer na reset; daarna wijzigt de proef de ingang.
U4 krijgt de fysieke frameflank en leest de adresbron alleen bij launch.
VREQ markeert alle 81 lage beats. Op 70+8k en +1 stuurt U4 de twee adresdelen;
de kaart vangt op +1 en +2. Vanaf +2 staan adres en geregistreerde CE/OE
voor de nieuwe aanvraag, terwijl de vorige regel nog uit het retourregister
komt. Op +8 vervangt de ROM die regel. Voor k=79: aanvraag 702, ROM-latch 710,
laatste AD-captures 714…717. De kaart kent de frameteller niet.

De fixture heeft op beide sockets twee groepen van vier ×16-dies, 16 MiB per kaart.
De data coderen socket, groep en alle 20 die-adresbits, ook geïnverteerd.
De scoreboard gebruikt het vooraf gekozen adres, niet de ROM-pinnen van de kaart.
De proef wisselt groepen, bevat de venstergrenzen en spiegelt over 16 MiB.
Per socket en per tijdvector:

| Reeks | Aanvragen | Fysieke retourbeats | U4-regels | Laatste flank |
|---|---:|---:|---:|---:|
| Vol, frame 1 | 80 | 320 | 80 | 717 |
| Vol, direct volgend frame | 80 | 320 | 80 | 717 |
| Gaten en spiegels | 48 | 192 | 48 | 717 |
| Leeg, ook na reset midden in een retour | 0 | 0 | 0 | — |
| Geselecteerde kaart ontbreekt, andere aanwezig | 80 | 0 | 80 × alle enen | 717 |

Geen overlappende AD-drivers of ROM-groepen waargenomen. De controles bekijken
de afzonderlijke vertraagde enables, niet alleen de waarde op de draad.
Het is een geïsoleerde proef, geen aangetoonde CAD/GX-concurrentie of PCM-uitvoer.

## Tijdgrenzen, geen gemeten componentwaarden

Alle waarden in ps. Periode naar beneden afgerond op 29525, gekozen setup 3000,
hold 1000. Skew is de vertraging van VCLK op de kaart t.o.v. U4. TX omvat de
heenweg vanaf de flank (ook VREQ), RX de terugweg vanaf de kaartflank. RELEASE
is de tijd tot hoogohmig vanaf de lokale flank. ROM_ROUTE is één geaggregeerde
vertraging voor de niet-ROM-delen exclusief setup; bij alle proeven staan
tAA, tCE en tOE parallel op 120000. Dit zijn **opgelegde** testgrenzen.

| Vector | Skew | TX | RX | RELEASE | ROM_ROUTE | ROM-vrijgave |
|---|---:|---:|---:|---:|---:|---:|
| board | 2000 | 18000 | 18000 | 18000 | 30000 | 49000 |
| tx | 0 | 26524 | 24524 | 27524 | 54149 | 49000 |
| rx | 2000 | 26524 | 24524 | 27524 | 54149 | 49000 |
| hold | 2000 | 3001 | 3001 | 3001 | 54149 | 49000 |
| fast | 0 | 1001 | 1001 | 1001 | 1001 | 0 |

Bij tx blijft 29525−26524−3000 = 1 ps tot setup, bij rx eveneens
29525−2000−24524−3000 = 1 ps. ROM: 6×29525−120000−54149−3000 = 1 ps.
De groep krijgt twee klokken (59050 ps) tussen vrijgave en volgende inschakeling
bij gelijke routes. De 1 ps is de resolutie van de grensproef, **geen ontwerpmarge**.

Negatieve controles, telkens één wijziging t.o.v. rx: bij TX=28526 faalt
VREQ op 71, bij RX=24526 de eerste capture op 82, bij ROM_ROUTE=54151 de
ROM-setup op 78 ondanks de juiste bits. RELEASE=27526 mist de omkeer op 86,
TX=2999 schendt hold en ROM_RELEASE=59051 laat de twee groepen tegelijk sturen.
Reproduceer per waarde met bijvoorbeeld:

```sh
npm run test:exec -- bash -ec 'cd hardware
iverilog -g2012 -Wall -s apu_d20_tb -Papu_d20_tb.ROM_ROUTE=54151 \
  -o build/tests/apu_d20-limit.vvp rtl/*d20*.sv tests/*d20*.sv
vvp build/tests/apu_d20-limit.vvp'
```

## Alleen bij eventuele fysieke productie

Het bestaande 62-polige ontwerp in `hardware/design/compact_cartridge_bank.json`
is geen gerouteerd D20-bord. Voor echte min/max zijn een gekozen U4- en
kaart-I/O-bibliotheek, ROM-part en belasting, connector- en printmodel van **beide**
bezette sleuven nodig. Bepaal bij de spannings-, proces- en temperatuuruiteinden
per richting en pin de pad-Q/enable/disable, setup/hold, klokskew, levelshifter
indien aanwezig, looptijd, reflecties en retourpaden. Controleer op de kaart
ook de afzonderlijke adres-, CE-, OE- en dataroutes, tHZ en minimale
uitgangshold bij groepswisseling. Meet of extraheer deze vertragingen, toets
daarmee de vectoren en sluit STA en signaalintegriteit op het belaste bord.
Zonder die gegevens is niet vastgesteld of de 8-kloks cadans en het
kaart-/connectorontwerp haalbaar zijn. Geen profiel of kalender aangepast.
