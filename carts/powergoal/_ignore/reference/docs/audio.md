# Geluid: originele PCM, commando's en meetbare vervolgstappen

De audio-uitvoer staat in `build/pwrgoal/audio/index.html`. De bestanden in `pcm/` bevatten oorspronkelijke samplewoorden uit de Ensoniq-ROM. De bestanden in `previews/` laten een bronvenster horen met een werkelijk gemeten toonhoogte en loop, zonder de filters, volume-envelop of stereomix van het spel. Een bronvenster kan een instrument of een onderdeel van een samengesteld effect zijn.

## Wat is herwonnen?

| Onderdeel | Resultaat | Grens van dit resultaat |
|---|---|---|
| PCM-bronvensters | 166 WAV-bestanden met bank, ROM-adres, samplebereik en hashes | Dit is de geobserveerde selectie; er is nog geen bewijs dat alle bruikbare waveforms gevonden zijn. |
| Directe geluidstabel | Alle 175 records van type 2 zijn gedecodeerd | Een record kan meerdere stemmen gebruiken; een record is niet hetzelfde als één PCM-bestand. |
| Geïsoleerde commandotest | Alle 175 ID's zijn door de echte audio-CPU verwerkt; ieder ID heeft binnen vier frames een geobserveerde stemstart | De originele audio-CPU voert de test uit. Zijn nootallocator en envelopes zijn nog niet zelfstandig geport. |
| Muziekverzoeken | 16 records van type 0 met sequentienummer en volume | De muzieksequenties zelf en hun interpreter zijn nog niet gereconstrueerd. |
| Expliciete packets | 18 records van type 3, inclusief configuratie- en stopverzoeken | Niet ieder packet is een hoorbaar geluid. |
| Pitch en loops | Hardwareparameters bij 1.823 geprogrammeerde stemstarts, verdeeld over twee captures | Dit zijn waargenomen uitvoeringen; niet alle modulatiecurves zijn als afspeelbare logica herbouwd. |
| Filters, envelopes, mixer en DSP | Registerbewijs en de relevante MAME-bron zijn beschikbaar | Nog geen zelfstandige reconstructie van deze delen. MAME 0.276 schakelt het ES5510-apparaat bovendien uit. |

De 166 vensters omvatten 3.081.226 verschillende fysieke ROM-samplewoorden. Optellen zonder overlapcorrectie geeft 3.099.946 woorden. Dit is **geen percentage voltooide audio-engine**: een muziekstuk kan een klein instrument herhaald en op veel toonhoogtes gebruiken, en de sequencer is daarvoor net zo belangrijk als de sample.

`audio-assets.json` bevat afzonderlijke dekkingsvelden voor waveforms, directe commando's, muziek en rendering. `sound-commands.json` bewaart de volledige tabel van 209 ID's. De betekenis van ID's als spelgebeurtenis is nog niet benoemd: namen als “supershoot”, “fluitje” of “goal” worden pas toegevoegd met luister- en aanroepbewijs.

## Formaat, rate en loops

De sample-ROMregio is 8 MiB en bestaat uit vier banken van 1.048.576 woorden. MAME leest signed 16-bit PCM. In deze Power Goal-regio is iedere lage byte nul: de opgeslagen golfvorm heeft effectief acht bits precisie, geplaatst in de hoge byte. De WAV-export wisselt alleen de bytevolgorde naar little endian; hij normaliseert of filtert de samples niet.

De Taito-bankselectie is per stem. Voor deze regio geldt:

```text
physical_word = (((bank_register & 3) << 20) + voice_word_address) & 0x3fffff
region_byte_offset = physical_word * 2
```

START, END en ACC gebruiken twintig integerbits en negen fractionele bits. De onderste vijf bits van START en END zijn niet schrijfbaar. ACC kan vóór START liggen: ACC markeert dan de attack en START de latere loop. Bij een bidirectionele loop kan ACC juist dicht bij END beginnen. Daarom omvat het geëxporteerde venster zowel de eerste afspeelpositie als de hele ingeschakelde loop.

De klok is 15.238.090 Hz. MAME gebruikt voor het native outputtempo integerdeling:

```text
native_rate = floor(15238090 / (16 * (ACT + 1)))
observed_source_words_per_second = native_rate * (FC & 0xfffe) / 1024
```

Bij ACT=31 en FC=0x400 is dit 29.761 samplewoorden per seconde. FC wijzigt per noot en kan tijdens een noot worden gemoduleerd. **De oorspronkelijke opnamesnelheid is onbekend.** De originele PCM-WAV krijgt als header de afgeronde, eerst geobserveerde afspeelsnelheid; de exacte rationale waarde staat in JSON. Een WAV-header op die snelheid is geen bewijs voor een vaste oorspronkelijke recording rate of MIDI-grondtoon.

De previews gebruiken MAME's interne elf fractionele bits, lineaire interpolatie en de waargenomen loopmodus. Forward wrap en bidirectionele reflectie behouden de overschrijding van de grens. Daardoor zijn de hardwaregrenzen niet zonder meer te vertalen naar een generieke inclusive/exclusive WAV-loop. De exacte onbewerkte loopregisters en relatieve waarden staan in JSON. De previews stoppen na maximaal twee seconden en bevatten geen filter, envelope, pan, DSP of andere stemmen.

De interpretatie volgt de primaire bronbestanden [`es5506.cpp`](../reference/audio-mame/es5506.cpp), [`es5506.h`](../reference/audio-mame/es5506.h) en [`taito_en.cpp`](../reference/audio-mame/taito_en.cpp) uit [MAME-tag mame0276](https://github.com/mamedev/mame/tree/mame0276). Hun oorspronkelijke BSD-headers, licentie, URL's en hashes zijn bewaard in `reference/audio-mame/`.

## Van spel-ID naar geluidscommando

De main-CPU initialiseert zijn tabelpointer op `0x0EBF16`. Op `0x0EC25A` staat maximum-ID 208. De pointertabel verwijst naar drie gebruikte recordtypen:

| Type | Inhoud | Geobserveerde dispatcher |
|---|---|---|
| 0 | Sequentienummer, volume | Start `03 81 seq`, daarna `04 86 seq volume`; stop is conditioneel op de bijgehouden actieve sequentie. |
| 2 | Groep, velocity, slot, parameter, program, note, duur | Configureer `06 8D group slot parameter program`, speel `06 8E group slot note velocity`; de dispatcher kan eerst de vorige noot in het slot stoppen. |
| 3 | Aantal bytes en expliciete commandopackets | Kopieer de opgeslagen packetreeks. |

De routines bij `0x1886` en `0x1A4E` zijn respectievelijk de bewaakte startaanroep en de stopdispatcher. Het ringschrijfwerk gebeurt bij `0x17D8`; de dispatcher voor directe noten staat bij `0x19A6`, de stopvariant bij `0x1AC8`. De ring bevindt zich op main-CPU `0xC00000..0xC003FF`. Ieder packet begint met zijn totale byte-lengte. De producerpointer op `0xC00480` is tweemaal de bytepositie in de ring. De audio-CPU ziet dezelfde gedeelde bytes op zijn even adressen vanaf `0x140000`, via de hoge databyte; zijn consumerpointer correspondeert met main-offset `0x482`.

De decodeerder verwerkt de echte 32-bit main-busmasks en ringwrap. `command-streams.json` bewaart de packets en de publicatie-events. Een `matching_table_ids`-veld betekent een exacte overeenkomst met packetbytes uit een tabelrecord, geen automatische semantische naam.

Bij audio-CPU writes kan de door MAME gerapporteerde PC al voorbij de schrijvende instructie staan. Zo correspondeert geobserveerde PC `0xC1781A` met het wissen van STOP-bits bij `0xC17814`; geobserveerde `0xC183B2` volgt de vergelijkbare write bij `0xC183A8`. De CSV noemt dit daarom een gerapporteerde PC, geen bewezen beginadres van iedere schrijvende instructie.

## De twee gebruikte captures

### `captures/audio-attract-002`

Een gewone attract-run, zonder geïnjecteerde speler- of geluidscommando's. De registertrace bevat exact 2.000.000 bewaarde events en stopt door zijn ingestelde limiet op frame 3628, na 61,558011 emulatieseconden. Hij bevat 1.580 geprogrammeerde stemstarts en één apart gemarkeerde initialisatiestart. De emulator liep tot zeventig seconden door; `reference-mix.wav` is die gemengde emulatoruitvoer en dient alleen als referentie. Het is geen verzameling individuele geluidsassets.

De full-trace bewaart pitch, grenzen, accumulator, control, envelopes/filtercoëfficiënten, bankselectie en gedeeld RAM. PAGE-writes en onveranderde writes naar niet-dynamische registers zijn weggelaten; iedere bewaarde write heeft zijn actuele page. CR- en ACC-writes blijven altijd behouden omdat gelijke waarden een nieuwe playback kunnen starten.

### `captures/audio-scan-002`

Een gecontroleerd experiment met de originele ROM, audio-CPU en commandopackets. Vanaf frame 1130 houdt een expliciet gedocumenteerde memory tap de oorspronkelijke main-CPU-writes naar de commandoring tegen. De audio-CPU blijft consumeren. De scan stopt de zestien aangewezen sequenties, verstuurt de drie oorspronkelijke groep-resetpackets, en wacht 120 frames voordat de test begint. Alleen de scriptgestuurde packets bereiken daarna deze commandoring.

Van frame 1250 tot 6470 worden alle 175 type-2 ID's aangeboden, één per dertig frames. Voor iedere volgende noot wordt de vorige testnoot gestopt. Alle 175 ID's leveren binnen vier frames een stemstart op: 173 ID's starten één stem en twee ID's starten twee stemmen. Er zijn geen late starts tussen deze responsvensters of na het laatste stopcommando waargenomen. De test stopt de emulator op frame 6620, na 112,327252 seconden.

Deze capture bevat 35.209 bewaarde events, 243 geprogrammeerde stemstarts inclusief het attract-gedeelte vóór isolatie, en één initialisatiestart. `injected-commands.csv` bewaart iedere injectie met oorspronkelijk ID en ROM-recordadres. `start-context.csv` bewaart per start registers en een kopie van het voice-record en instrumentdescriptor. `direct-note-scans.json` koppelt de 175 gecontroleerde responsvensters aan de werkelijk gemeten events; de assetcatalogus koppelt die events aan de ROM-vensters.

Dit experiment wijzigt tijdelijk de geluidscommandostroom in de emulatie. Het is geen ongeïnstrumenteerde spelopname. De bron-ROM blijft ongewijzigd.

## Reproduceren

Gebruik MAME 0.276, een nieuwe lege configuratiemap en de geverifieerde `pwrgoal`-ROMset. De Lua-memory-tap-API is beschreven in de [officiële MAME-documentatie](https://docs.mamedev.org/luascript/ref-mem.html). De hieronder gebruikte paden zijn voorbeelden vanuit de projectmap.

```bash
mkdir -p captures/audio-new/config
PWRGOAL_PROJECT_DIR="$PWD" \
PWRGOAL_AUDIO_DIR="$PWD/captures/audio-new" \
PWRGOAL_AUDIO_DETAIL=source \
PWRGOAL_AUDIO_ISOLATE=1 \
SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy \
mame pwrgoal -rompath /pad/naar/roms \
  -video none -sound sdl -samplerate 48000 \
  -nothrottle -nosleep -frameskip 0 -seconds_to_run 120 \
  -autoboot_delay 0 -autoboot_script "$PWD/mame/audio_scan.lua" \
  -skip_gameinfo -noplugins \
  -inipath captures/audio-new/config \
  -cfg_directory captures/audio-new/config \
  -nvram_directory captures/audio-new/config \
  -snapshot_directory captures/audio-new
```

Voor een passieve attract-trace gebruikt men `mame/audio_trace.lua`, laat men `PWRGOAL_AUDIO_ISOLATE` weg en kiest men `PWRGOAL_AUDIO_DETAIL=full` met `PWRGOAL_AUDIO_MAX_EVENTS=2000000`. Met `-wavwrite /absoluut/pad/reference-mix.wav` kan daarnaast een gemengde referentie worden opgenomen. De capture weigert bestaande uitvoerbestanden te overschrijven en stopt bij een reset, state-load, afsluiten of eventlimiet.

De Python-export is volledig stdlib en accepteert zowel `writes.csv` als `writes.csv.gz`:

```python
from pathlib import Path
from powergoal.audio import export_audio

export_audio(
    Path("build/pwrgoal/regions/taito_en_ensoniq.bin"),
    [Path("captures/audio-attract-002"), Path("captures/audio-scan-002")],
    Path("build/pwrgoal/audio-new"),
    main_program_path=Path("build/pwrgoal/regions/maincpu.bin"),
)
```

Twaalf tests in `tests/test_audio.py` toetsen onder andere echte bankmasking, signed bytevolgorde, genegeerde registerbits, gedeeltelijke writes, een ring die over zijn einde loopt, fractionele pitch en de overschrijdingsregels van beide looptypen. `build/pwrgoal/audio/validation.json` controleert daarnaast de geleverde PCM-WAV-payloads rechtstreeks tegen de originele ROMwoorden.

## Volgende reconstructiestap

De eerstvolgende stap voor de originele muziek is de sequence-pointerselectie en de commandointerpreter in de audio-CPU volgen, met een gecontroleerde sequentiescan en een korte instructietrace per relevante opcode. De vastgelegde voice-records wijzen al naar instrumentdescriptors en waveformdescriptors in ROM of sound-RAM. Daarna kunnen noottoewijzing, tempo, envelopes, pitchmodulatie en filterupdates als afzonderlijke routines worden geport en differentieel met MAME worden vergeleken. Pas wanneer die uitvoer klopt, kan de audio-engine complete muziek en samengestelde geluidseffecten zelfstandig afspelen.
