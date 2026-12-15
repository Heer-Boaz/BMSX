# BMSX 1994–1996 — directe ROM-weergave, 32 oscillatoren en twee effectbussen

**Emulatorcontract · 14 december 2026.** De uitvoering in TypeScript en C++ met 32 gelijkwaardige stemmen is de basis voor de nog uit te voeren migratie van `2026`. §5 beschrijft de 57 MMIO-woorden en de getimede parameters, §6 de decoder en de optionele transfers. De metingen in §4 betreffen de oude 2026-productie, niet het resultaat van een migratie.

## 1. Wat voor machine is dit?

**Opnames rechtstreeks uit de cartridge; synthese als aanvulling.** De CPU plant inzetten, lagen en fades of voert een partituur uit. De APU leest zelf de golfdata, interpoleert, filtert en mengt. De chip kent geen muziekformaat.

- **32 mono-oscillatoren, 44.100 stereoframes/s.** Twee gesynchroniseerde oscillatoren voor een stereo-opname. PCM8/16, puls en BADP op alle slots. Twee gelijktijdige stereo-effecten.
- **BADP per stem.** Iedere stem heeft een eigen decoder voor een koploze vierbitsstroom. Maximaal 32 mono- of 16 stereo-opnamen. De vaste grens is acht bronframes per uitvoerframe per stem; geen gedeeld budget.
- **Eén cartridge-ROM.** De APU gebruikt gewone ROM-adressen. Lokaal sample-RAM is een afzonderlijke bron voor o.a. veranderlijke samples, geen tussenstation voor ROM-weergave.
- **Geen busbeslag voor afspeelreads.** De emulator leest dezelfde geïnstalleerde systeem- of cartridge-ROM als de CPU, zonder SYS-transacties, wachttijd, DMA of kopie naar sample-RAM. Dit is een bewuste abstractie. MMIO en door de gast gestarte DMA gebruiken wél het gewone transport. Het lokale geheugen is 1 MiB; de effecten gebruiken de hoogste 128 KiB.
- **Herbouw BIOS en carts samen.** De cartridgeheader en de CPU-adressen blijven ongewijzigd. De nieuwe registers, gelinkte audiogegevens en machinetoestand vervangen hun voorgangers; er is geen compatibiliteitspad.

De nieuwe APU bestaat alleen als emulator. De [D20-proef met kaart en ontvanger](apu-d20-qualification.md) is afgesloten. De bijbehorende RTL en de oude APU-RTL zijn verwijderd. De vroegere pin-, bus- en klokberekeningen staan in `git show f759d22a1:plans/apu-synthesis-and-effects.md`. Ze stellen geen eisen aan de cart. De [fysieke Mini-nulmeting](apu-mini-baseline.md) zegt niets over de snelheid van de nieuwe APU.

## 2. Van bronbestand naar oscillator

1. [De rompacker](../scripts/rompacker/adpcm.ts) decodeert de opname, bepaalt de lengte na het afkappen van eindstilte en vertaalt lustijden naar gehele bronframes. Zonder expliciete lus kan hij voor muziek een lus detecteren. De gewone audiobuild schrijft BADP. De encoder kan ook expliciet S16 schrijven; een luspunt veroorzaakt nooit een formaatwissel.
2. Een opname bestaat uit aaneengesloten kanaalvlakken, links vóór rechts. Een BADP-vlak begint op een 16-bytegrens en beslaat `16 × ((frames + 31) >> 5)` bytes. Alleen de staart wordt opgevuld. Er zijn geen blokheaders, zoektabel of herstarts per 32 samples. S16LE gebruikt twee bytes per bronframe en kanaal.
3. [De linker](../toolchain/ts/rompack/rom_data.ts) geeft de gast een `rom_audio`-record met `addr, bytes, priority, category, frames, hz, channels, plane_bytes, badp, loop_start, loop_end, loop_left, loop_right`. De tweede basis is `addr + plane_bytes`. De lengte en lusposities tellen **bronframes per kanaal**, geen bytes of uitvoerframes. Geen lus: `loop_end = 0`. Anders is het interval [L,H), met de decoderstand per kanaal direct vóór L.
4. [Cartlib](../cartlib/apu.lua) schrijft de parameters en een ON-masker. AEM gebruikt vier aangrenzende paren (2r, 2r+1) met END op de eerste stem. Dit is geen beperking van de APU. Een normale inzet begint op 0 met stand 0. Starten op L gebruikt het kanaalanker als START_STATE. LOOP_STATE blijft het anker voor alle volgende omslagen. Een andere BADP-inzet vergt een eigen bijpassende toestand van de producent; de mixer zoekt die niet op.
5. [TypeScript](../machine/ts/machine/devices/audio/) en [C++](../machine/cpp/machine/devices/audio/) binden bij bronkeuze de bestaande ROM-bytes of het lokale geheugen. Ze lezen alleen de nodige samples en decoderstappen. De host ontvangt het gepubliceerde stereosignaal; resampling voor de host beïnvloedt de sampleklok niet.

### Onderzochte productievoorbeelden

Lokaal begonnen bij [DuckStation `spu.cpp`](https://github.com/stenzek/duckstation/blob/c8f34ade89a8f3ffb43c27134cd0c7840877afb1/src/core/spu.cpp) (`TickADSR`, interpolatie, downsample en IIR/comb/allpass in `ProcessReverb`) en [PCSX-ReARMed `dfsound/spu.c`](https://github.com/libretro/pcsx_rearmed/blob/739260736b4d6ab22921ffd2391762476199c434/plugins/dfsound/spu.c) (Git-object, kanaalblokken, `MixADSR`, `SkipADSR`, werkoverdracht). [MAME SCSP](https://github.com/mamedev/mame/blob/master/src/devices/sound/scsp.cpp) telt operators als voices; [zijn DSP](https://github.com/mamedev/mame/blob/master/src/devices/sound/scspdsp.cpp) simuleert stappen en beperkt geheugeninstructies tot oneven stappen, met expliciete onzekerheid. [MiSTer PSX](https://github.com/MiSTer-devel/PSX_MiSTer/blob/cd17b5a0ad261005c321d9d5ba41b8dbe313a7d3/rtl/spu.vhd) en [MiSTer SNES](https://github.com/MiSTer-devel/SNES_MiSTer/blob/master/rtl/DSP.vhd) laten zien hoe je voice-RAM, BRR, stappen en accumulatie deelt. SIMD, threadwerk, vooraf decoderen, FPGA-RAM en het overslaan van nulstappen bewijzen geen ASIC-prijs, historische poorttelling of Mini-snelheid.

## 3. Gastsoftware, routes en eigendom

[AEM](../cartlib/aem.lua) beslist over prioriteit, opvolging, fades, pauze en callbacks. De vier bestaande routes gebruiken in [cartlib/apu](../cartlib/apu.lua) elk de stemmen 2r en 2r+1. Dit is een keuze van de bibliotheek, geen hardwarelimiet.

`apu.play_record` wisselt per route van parameterbank en zet beide kanalen met één masker aan. Mono stuurt beide uitgangen en stopt de tweede oscillator. De eerste oscillator levert het einde van de route. De AEM-handler leest het eindmasker en de tags vóór het wissen; alleen het einde van de actuele generatie van een bezette route mag de callback uitvoeren. Pauze bevriest de cursors. AEM kan de intro afspelen of op L starten; `offset` en `offsetRange` zijn verwijderd. Rechtstreeks programmeren van START en SEEK blijft mogelijk.

Een eigen sequencer moet het bezit van slots, banken, IRQ-maskers en beide rijen vooraf vastleggen. Laat niet twee producenten los van elkaar dezelfde FIFO vullen of eindbits wissen. De AEM-speler gebruikt MUSIC, ook voor zijn korte geluiden. De sampleklok, de rijen en de effecten kennen geen routes, cues of gastobjecten.

## 4. Cartmetingen en productiekeuzes

### 2026: omvang en stemgebruik vóór migratie

**Aangeleverde ROM-meting, niet opnieuw gebouwd.** In MiB: Taito 3,00 samples + 11,25 overig = 14,25; BMSX-release 28,06 + 11,71 = 39,77. De twaalf stereobanken kosten 26,87 met en 25,56 zonder voorloopstiltes; mono als kostenexperiment 13,73 en 13,06. De voorlopen verklaren slechts 1,31 MiB van de stereobanken. Het gegeven dat de oorspronkelijke golfdata zonder verlies in PCM8 passen komt uit de opdracht, niet uit de WAV-mix. Geen ROM-groottedoel.

**Zelf uitgelezen in de alleen-lezen 2026-werkboom:**

1. `.bmsx/intcup94/round-music/original-staff/effects.csv` (SHA-256 begint `a1d2c9fbc5e5`), rijen met decimale cue 123. 5.630 starts, allemaal bank 7. 3.930 met bit 3, waarvan 2.214 met acc9 < start9 en 1.455 met niet-gehele start9 of end9; 38 met bits 3+4, twee starts met bit 6 (reverse). 1.506 links ≠ rechts. Busparen 0/1/2/3: 0/1.103/3.609/918. Alle vier filtermodi komen voor (312/1.514/1.503/2.301). Hard links/rechts of alleen een monobus is dus onvoldoende.
2. **48** gehele vensters: unieke (bank, min(acc9,start9) >> 9, end9 >> 9). Op ruwe Q9-precisie zijn er **49** tuples (bank,acc9,start9,end9), 83 met control, 397 met ook pitch. Voor de werkset nam ik per inzet het halfopen gehele interval van min(acc9,start9) >> 9 tot (max(acc9,end9) >> 9)+2, dus inclusief één fysieke buur. Sorteer per bank en verenig overlappende of rakende intervallen. Resultaat **17 bereiken, 223.129 PCM8-bytes**, 223.148 na per bereik uitlijnen op vier bytes. Dit is een schatting uit startregisters, niet gelogd daadwerkelijk RAM-verkeer of een bewijs voor alle latere edits. Bij migratie gaan deze golven als gewone data in de cartridge-ROM. De 223.129 posities zouden als PCM16 zonder uitlijning 446.258 B vragen.
3. Pitch 812…43.136. Bij de berekening uit `es_instrument.c` en `sound_bank.py` is de nominale stap pitch × 29.761 / (1024 × 44.100), maximaal **28,43** bronframes per uitvoerframe; **500** inzetten boven 4×. Kleinste positieve lus 57,75 bronframes. Gebruik PCM voor golven met stappen boven acht; begrens de partituur niet tot de BADP-snelheid. Maximale starts in schuivende halfopen tijdvensters vanaf iedere inzet: 3 in 1/44.100 s, 4 in 1 ms, 8 in 5 ms, 17 in 20 ms, 101 in 1 s. Geen van deze getallen is polyfonie.
4. `carts/2026/res/generated/ic_*_music.bin` volgens `music_bank.py`: 12 bestanden samen 33.904 B (33,11 KiB). Ending (`2cae628407c2…`) heeft 771 varianten, 3.143 geprogrammeerde aanslagen, maximaal 9 op exact hetzelfde tijdstip, 14 rollen. **Berekende overlap van atlasvensters: piek 14**, niet een aanname uit het rollenveld. Sommeer de 18-bit delta's tot t, begin op t×29.761, eindig exclusief op begin+(ends[k+1]−ends[k]−768)×44.100. Vervang per rol de vorige eindtijd; tel op elke aanslag eindtijden > begin. Eén doorgang, zonder prefix, zonder gemeten hoorbaarheidsdrempel of VBlank-vertraging. Dezelfde berekening levert 8 voor goal, 10 voor foul en 14 voor selection.
5. **Originele piek onbekend.** `probe_sound.lua` schrijft bij volledig geladen accumulator en start-control; veld active=31 is de scanlimiet. Alle 32 slotnummers worden hergebruikt. Er zijn geen complete stop-, gain-, pitch- en eindreeksen. Ook een WAV en de losse-key-bench lossen dat niet op. Volgende meting: log per ES-uitvoertick vóór de bordmix start/vervanging, beide stopbits, passage van END, richting, gain en routings; tel halfopen levens per slot, apart draaiend, niet-nul gain en hoorbare staart. Neem alle cues plus gelijktijdige tribunes, omroep en spelsignalen mee. Geen voorspelling dat 32 altijd genoeg is.

6. **PCM uit de WAV-headers** in `carts/2026/res/generated/`, per bestand frames × kanalen × samplebytes: de 55 `ic_note_*.wav` samen 4.166.600 B, de twaalf `ic_*_keys.wav` 108.559.100 B. Vier `ic_stand_*.wav` zijn mono S16 op 29.761 Hz: 110.180 + 67.621 + 52.488 + 36.259 = 266.548 samples = **533.096 B**. Vier gelijktijdige S16-stromen zouden 238.088 B/s verse PCM vragen. Bij directe ROM-weergave is geen hervul-IRQ nodig.

**Berekend voor de vier tribunes:** per kanaal afronden op 16 B geeft (3.444 + 2.114 + 1.641 + 1.134) × 16 = **133.328 B BADP**. De twee lusankerwoorden per record kosten voor deze vier opnamen samen 32 B. Exclusief overige metadata, zonder resampling of trim. Vier monotribunes gebruiken vier van de 32 stemmen. Geen uitspraak over klankgelijkheid.

### Waarom 771 varianten?

`dev/tools/en_score.py` leest acht sporen en vertragingen tot de volgende gebeurtenis. `en_music.py` gebruikt dirigent, 96 PPQ, tempo, programma, controllers en B6-pedaal, en stimuleert losse toetsen in de EN-firmware. `es_instrument.c` rendert van zo'n toets alle lagen met Q9-accumulator, twee fysieke taps, vier polen, logaritmische niveaus en vier stereoparen. `en_board_mix.py` meet met tegengestelde impulsen acht ingangen naar stereo en convolueert **per toets**. Dat is een model van de bordoverdracht, geen opname van een lied, en geen bewijs van lineair gedrag bij gezamenlijke oversturing.

De compiler voegt bij druk gelijktijdige toetsen samen en hergebruikt de zachtste vrijgegeven staart, niet een vastgehouden toets. `music_bank.py` schrijft negen headerwoorden, gains, grenzen, rolpermutatie, 18/10/4-bit delta/key/rol en fader. `sound_bank.py` maakt daarnaast eindige effecten met eigen pitch, filter, stiltes en soms gemeten release. Nu zitten golf, pitch, gate, mix en nagalm dus vaak **samen in de sample**.

`game/music.lua` bindt de banken, `music_player.lua` leest ROM-pointers, draagt de periodefractie over, wisselt rollen bij herhaling en verandert `frame_count` en start per toets. Prefix 768 bij 29.761 Hz is circa 25,81 ms, niet de 768 systeemklokken van één DAC-frame. `sound.lua` rouleert uitsluitend in scèneruimte; `stands.lua` gebruikt 12…15 en past gain bij zonewissels aan zonder herstart. `cart.lua` en `game/session.lua` laten de wereld VBlank inhalen en bemonsteren daarbij de APU-teller. **Een nauwkeurige teller maakt die indiening nog niet sampleprecies.**

### 2026: van bronmateriaal naar stemmen

- **Gedeelde golven.** Extraheer eenmalig geadresseerde PCM8-bereiken met buur en relatieve Q12-posities. De linker plaatst de vaste afspeelbereiken in de cartridge-ROM; bewaar verschillen tussen acc, L en H. De converter draagt de bronbias, bytevolgorde en bankvertaling. Geen BMSX-register voor een EN-bank of een cue. Stereo-opnamen blijven twee gekoppelde kanalen. PCM16 of verliesgevende BADP is een klankkeuze.
- **Instrumenten.** Eén patch per klank/zone met verwijzingen naar een of meer golven, grondstemming, key/velocity-keuze, EG, filter, dry, pan en sends. De patch mag meerdere oscillatoren kosten. Extraheer regelcurves uit geïsoleerde toetsen, niet uit de master-WAV. Gelijke controles delen ROM-records. Schrijf in de score noot, duur, expressie, pedaal, partijniveau en tempo; geen kant-en-klare audio per toonhoogte.
- **Conductor.** Converteer absolute pulsen met restoverdracht naar uitvoersamples, behoud volgorde binnen dezelfde puls, E6/E9, dispatchvertraging, pedaal, fader en staarten over de maatgrens. Maak bij build een tijdlijn van bezette oscillatoren, wisselbanken, benodigde transfers en druk per FIFO. Plaats statische partijen vooraf; reserveer dynamische rollen voor crowd, PA en effecten. Test bijvoorbeeld 20 muziek + 4 crowd + 4 omroep + 4 spel = 32 **mono**, niet een bewezen mix. Vrijgegeven stemmen en FX-staarten scheiden. Meld iedere noodzakelijke stemroof met tijd en partij aan de arrangeur; geen automatische downmix.
- **Tijdens spelen.** Vaste cursors en werkwoorden in gast-RAM, score en instrumenten in ROM. Vooraf de inactieve parameterbank instellen, ritmische opdrachten vooruit plannen, interactief volume en cues via de korte rij. Bij zoneovergang geen seek. Behoud volgorde van wedstrijdlogica en de aparte aansturing van band en omroep. Geen stiltes om een displayframe te verbergen.
- **Overtuigend** vereist timing, meerlagigheid, onafhankelijke L/R, aanzet, sustain, juiste lengte, release, herkenbare filterbeweging en gemeenschappelijke ruimte. **Nauwkeurige reproductie** vraagt bovendien de echte registertijdlijn, ES-klok en Q9-afronding, log-gaincurve, filtergeschiedenis en vierpoolmodi, endpointvergelijkingen, vier busparen, ESP-programma/geheugen, bordversterking en resampling. Een biquad op 44,1 kHz is niet twee biquads op 29,76 kHz. Fit patches en FX tegen onafhankelijke impuls- en notenproeven; gebruik desgewenst een apart geauthord kort transient of resonantiefragment. Voor bitexacte bordreproductie is dit **niet** de juiste chip.

### Timing en echte instappunten

| Vindplaats | Gedrag in de onderzochte cart | Wat het nieuwe pad moet bewijzen |
|---|---|---|
| `2026/game/music_player.lua:59–66` | `ends[id] + prefix + (now−due) × rate // output` kiest een **variabele** inzet in de stilte vóór de toets. | De gast plant de toets op TIME=due met de gedeelde golf uit §4. Geen atlas met stiltes en geen positieberekening uit het presentatiemoment. Meet aanslag en onderlinge fase. |
| `2026/game/stands.lua:20–38`, `session.lua:43` | VBlank ontdekt de inzet achteraf. `late` slaat het gemiste begin over, maar het bedoelde tijdstip `origin + ticks[pos]` is al bekend. | Dien start op bronframe nul en stop vooruit in op de betreffende absolute sampletijden. Zonewijzigingen sturen gain zonder herstart. Test onderbreking en hervatting, ook vlak voor een ingediende inzet. |
| `2026/game/sound.lua:37` | Het derde woord per notentripel is een **vaste** startoffset in toegevoegde voorloopstilte. | Herbouw zonder de stilte; zet de bedoelde vertraging om in een TIME per inzet. De offsets zelf zijn géén vertragingen. |

**Geteld in de alleen-lezen 2026-checkout** (`cbed5ff6b`, onder `carts/2026/res/generated/`): `ic_stand_ticks.bin` als u32 LE, eerste vier woorden zijn indices 4/46/88/130. Vier reeksen tot 0xffffffff met elk 41 tijdstippen inclusief stop. Eerste inzetten na 11.025, 11.025, 8.166 en 6.681 uitvoerframes (minimaal 151,5 ms); de kleinste afstand tussen buren binnen een reeks is 315.716 frames. In `ic_voices.bin` als u16 LE, na het eerste woord steeds cue, aantal en zoveel tripels: 71 tripels, 70 verschillende (golf, start)-paren, 15 tripels met niet-nulstart, alle 15 paren verschillend. Dit zijn statische gegevens, geen gemeten IRQ-marge of bezetting.

**Waar die 15 starts vandaan komen.** De 55 golven hebben allemaal een inzet op nul. De 15 extra posities horen bij slechts twaalf monogolven op 29.761 Hz. `dev/tools/sound_bank.py` maakt in `pack_effects` per golf een voorloop ter lengte van de grootste vertraging. `write_voice` schrijft daarvoor nulbytes; het derde woord is **voorloop min vertraging**, niet de vertraging zelf. Nagelezen in de WAV’s: de eerste 3.720 frames van elk van `ic_note_2b` t/m `ic_note_35` en de eerste 2.500 van `ic_note_36` zijn alle nul. Elf golven hebben de starts 3.720 en 0. Cue `0x96` gebruikt golf `0x36` vijf keer: START 2.500, 1.875, 1.250, 625, 0 laat achtereenvolgens 0, 625, 1.250, 1.875 en 2.500 frames stilte staan. Het zijn vertraagde inzetten van dezelfde golf, géén vijf verschillende fragmenten.

**Besluit voor de herbouw.** Laat alle 11×3.720 + 2.500 = 43.420 kunstmatig toegevoegde monoframes weg. Gebruik de oorspronkelijke notentijden ten opzichte van één cue-oorsprong, omgerekend naar de uitvoerklok met restoverdracht. Alle betrokken golven starten op hun eigen begin. Dit vereist geen PCM-conversie. Behoud muzikale rusten, gelijktijdige partijen, overlappende staarten en het afbreken van nog geplande echo’s. Toets cue 0x96 ook met vier actieve tribunes: als vijf BADP-inzetten daarmee werkelijk overlappen, zijn negen slots nodig en moet het arrangementconflict worden voorgelegd. Het aantal inzetten alleen bewijst geen overlap.

De gast voegt de komende tribunegebeurtenissen op tijdsvolgorde samen met MUSIC binnen de planningshorizon van §5. Wek met ALARM vóór de eerstvolgende nog niet ingevoerde groep. Vul LIVE niet met verre inzetten. Bij annulering van al ingediende gebeurtenissen geldt de purgegrens van §5; plan de overige partijen opnieuw en toets die kosten. Een gemiste deadline telt als te laat, niet als reden om alsnog de opname door te zoeken.

### Andere carts: opnamen blijven opnamen

**Spelreactie.** Behoud `story.node.enter`, `combat.start` (wekker→m16, spiegel→m35, heer_later→m10), `combat.results`→m17 en `combat.stat.up`→stat_ping. De drie eerder gemeten AEM-payloads hebben nul crossfade-samples; `fade_ms` duidt hier op uitfaden en opvolgen. Test herhaling, onderbreken tijdens fade en eindcallbacks. Bij een later gelaagd arrangement kiest de cart per overgang onmiddellijk, volgende tel of volgende maat. De sequencer gebruikt absolute sampletijden met tempo en rest. Laat doorlopende lagen spelen en dien nog niet gekozen gebeurtenissen niet onherroepelijk in. Een te laat verzoek voor een maat krijgt de volgende afgesproken grens, geen toevallige VBlank. Meet ook release, zang, UI en SFX tegelijk.

Voor pietious blijven room-fade, stinger→lus, onmiddellijke bosswissels en de callbacks na de fades gastbeslissingen. Voor nemesis_s horen boss-intro, fasehervatting en pauze bij de spelbesturing. De APU dwingt geen maatgrens of mono-omzetting af.

## 5. Programmeermodel en signaalpad

Dit is één nieuwe ABI. Alle getallen in de registertabellen zijn **woordindices in decimaal**, basis `0x08000120`, stap 4 bytes, 32-bit little-endian volle writes. Zelfde totale 57 woorden; de volgende apparaten schuiven niet op. Alle velden resetten naar nul, behalve afgeleide capaciteit/vrij en de hieronder genoemde unity-waarden. Geschreven woorden blijven rauw; ongebruikte bits sturen geen logica aan. Lege decodeposities lezen nul en hebben geen write-strobe. Na reset is het RAM nul, READY staat aan en MASTER is `0x40004000`.

| Index | Register en gedrag |
|---|---|
| 0–2 / 3–5 | MUSIC / LIVE: respectievelijk TIME, DEST en DATA. DATA-write is één PUSH van de drie woorden. TIME en DEST blijven staan. Twee onafhankelijke paren invoerlatches, ook bij onderbreking. |
| 6, 7 | Per rij COUNT laag 16, FREE hoog 16. Capaciteit 256 en 32 records van 96 bits. |
| 8 | STATUS: bit 0 FAULT, 1 READY, 2 XFER_BUSY, 3/4 DREQ-write/read, 5/6 FULL music/live, 7/8 EMPTY music/live. |
| 9–12 | IRQ_PENDING (W1C voor sticky oorzaken), IRQ_ENABLE, LOW (twee u16-drempels), ALARM (eenmalige absolute tijd, write wapent). Oorzaken bits 0…7: END, MARK, MUSIC_LOW, LIVE_LOW, ALARM, XFER_DONE, LATE, FULL_DROP. |
| 13–16 | ACTIVE, PAUSED, END_MASK en MARK_MASK. Eerste twee read-only, laatste twee W1C. Bit i = oscillator i. |
| 17–22 | SELECT[4:0], gepubliceerde POS (geheel deel), ENV (niveau laag 24, fase bits 24…26, reflectie bit 27), actuele STEP, END_TAG en END_TIME van geselecteerd slot. |
| 23–26 | MUSIC_PURGE / LIVE_PURGE (bit 0 markeert nog niet afgenomen records voor verwijdering), LATE_COUNT, DROP_COUNT (u32 doorlopend). |
| 27–30 | XFER_COUNT in 32-bit input- of downloadwoorden, XFER_REMAIN (nog niet voor lokaal werk ingenomen), XFER_SEQ (laatst gepubliceerde voltooiing), FIFO_COUNT. |
| 31 / 32 / 33–49 | POS-fractie in lage 16 bits / XFER_STATE (beginstaat voor expansie, indeling als START_STATE) / niet verbonden. Geen direct live achterdeurtje naast de getimede poort. |
| 50–52 | TRANSFER_ADDRESS (byteoffset, bits 19:2), DATA, CONTROL (laag 3: 0 stop, 1 manual write, 2 DMA raw write, 3 DMA raw read, 4 DMA BADP expand; overige geen strobes). |
| 53–55 | END_SEQ, MARK_SEQ, NEXT_TIME van de eerste MUSIC-entry (alleen geldig bij COUNT>0). |
| 56 | SAMPLE_SEQUENCE op `08000200`: laag woord van het nummer van de eerstvolgende nog niet ingenomen renderedge. |
De externe FAULT_CODE/DETAIL/ACK op `08010218/21c/220` blijven bestaan. Als de gekozen ROM het bereik vanaf de uitgelijnde basis voor LENGTH niet dekt, valt dat slot uit met SOURCE_RANGE (`0x102`) en de basis als detail. Lokale adressen lopen rond. Geen inhoudsvalidatie in de mixer. De algemene IRQ-controller blijft eigenaar van flags, mask, user/supervisor en ACK.
Bestaande externe FAULT_CODE/DETAIL/ACK op `08010218/21c/220` blijven de devicefault-latch bedienen voor transportfouten. Geen SOURCE_RANGE meer op lokale adressen: de chip decodeert adresbits. Geen inhoudsvalidatie in de mixer. Bij DMA-busfouten blijft de oorspronkelijke busfout bij SYS/DMA; geen tweede bronfout of gefabriceerde voltooiing. De algemene IRQ-controller blijft eigenaar van flags, mask, user/supervisor en ACK.

### Records, deadlines en gelijktijdigheid

`DEST[15:14]` kiest 0=slotbank, 1=globaal, 2=actie, 3=geen strobe. Bij slotbank: slot [9:5], bank [10], woord [4:0]; bij globaal of actie: index [5:0]. Globale waarden en actieve én inactieve slotbanken zijn uitsluitend via deze getimede writes programmeerbaar. Twee fysieke parameterbanken per slot; er is maar één lopende cursor, EG en filtergeschiedenis.

Actie-index 0/1 = ON uit bank 0/1, 2 OFF, 3 KILL, 4 PAUSE, 5 RESUME, 6 SEEK, 7 FADE, 8 RAMP. DATA is telkens een 32-bit slotmasker. Per edge eerst alle registerwrites in rijvolgorde (laatste op hetzelfde woord wint), actiemaskers OR'en. Daarna één stemactie per slot, prioriteit KILL > ON1 > ON0 > OFF > FADE > SEEK > PAUSE > RESUME. Geen afhankelijkheid van de volgorde waarin 32 stemmen fysiek verwerkt worden. ON vervangt zonder oud einde, reset EG, filter, richting, fase-rest, fade en ramps, heft pauze op en laadt START. SEEK laadt START en richting, wist fase-rest, houdt EG/filter. OFF opent release, ook als het slot gepauzeerd blijft. KILL beëindigt zonder natuurlijk einde. PAUSE houdt staat en ACTIVE; RESUME hervat. Acties behalve ON op een leeg slot hebben geen werking. Een stemwisseling die én een seek én OFF vraagt, gebruikt twee edges.

RAMP (`0x8008`) stuurt dezelfde gain-accumulator als FADE. Het is een onafhankelijke strobe: mogelijk op dezelfde edge als ON, OFF, PAUSE, RESUME of SEEK. Bij ON geldt de **nieuwe** bank en begingain. KILL en een daadwerkelijk uitgevoerde FADE gaan voor RAMP. Een nieuwe ON zonder RAMP wist de vorige beweging. Geen extra FIFO, oscillator of afspeelidentiteit.

**Tijdlijn.** Nummer de eerste edge na vrijgave 0. Vergelijk modulo 2³² met signed verschil `TIME−n <= 0`; horizon strikt kleiner dan 2³¹ frames (circa 13,53 uur), wrap na circa 27,05 uur. Per rij schrijft de producent niet-dalende tijden; hardware sorteert niet. Een toekomstige kop blokkeert alleen zijn eigen rij. Op edge n:

1. Publiceer het voltooide frame n−1 (inclusief RAM, gelezen transferdata, posities, einden/markers en DAC-latch). Bij eerste edge is er nog geen vorig frame. Neem de reeds geaccepteerde rijgrenzen en transferopdracht in. Een gelijk geklokte CPU-write komt erna. Teller wordt n+1.
2. Neem hoogstens 48 verschuldigde MUSIC-records, dan 16 LIVE-records. Latere LIVE-writes winnen dus op hetzelfde parameterwoord. Neem ook te late koppen in volgorde, tel en signaleer elke negatieve delta. De rest blijft staan. Eén maskerstrobe start 32 vooraf ingestelde oscillatoren; geen belofte voor 32 volledige parameterblokken op die edge.
3. Render n met die parameters en het gepubliceerde geheugen. Publicatie van het resultaat op n+1: **één vaste samplelatentie**, geen variabele launch-grace of extra hostbuffer. Einde na laatst uitgezonden sample n krijgt END_TIME=n; nieuwe ON op n+1 wist geen eerder gemeld einde.
4. Afname werkt op de bij de edge begrensde prefix. Voor CPU zijn vrijgekomen plaatsen en LOW pas bij publicatie op n+1 zichtbaar; tot dan bezet de prefix zijn plaatsen. Nieuwe pushes achter die grens tellen direct mee. PURGE markeert de actuele schrijfgrens. Bij de volgende edge vervalt vóór nieuwe inname alles tot die grens behalve reeds ingenomen werk. Latere pushes blijven staan. Geen SYS-wacht op een toekomstig tijdstip.

**Backpressure.** Eén schrijver per rij; reserveer FREE voor de hele groep in de producent, geen gedeeltelijke groep door een tweede schrijver. Cartlib wacht op FREE. Een vooruitplannende sequencer kan LOW en ALARM gebruiken. Een toch gedane volle PUSH krijgt ACK maar geen write-enable in de rij; DROP_COUNT en FULL_DROP worden gezet, nooit verdringing of retry. Bij doelconflict op de edge eerst hardwarepublicatie; nieuwe events domineren gelijktijdig W1C. END en MARK zijn niveau-oorzaken zolang hun maskers niet leeg zijn; per slot blijft de laatste tag/tijd, herhaling coalesceert, SEQ telt alle pulsen. MARK bij passage van de geprogrammeerde positie, maximaal één puls per frame ook na meerdere ronden. LOW is sticky bij overgang van boven naar op/onder drempel; ALARM op eerste verschuldigde edge. Zet de ingeschakelde oorzaken door naar user IRQ_APU en bemonster na algemene ACK opnieuw zolang een oorzaak blijft staan. IRQ-afhandeling leest maskers en tags vóór W1C, geen één-event-aanname; reserveer callbackslots tot ACK. Service van een stilstaande supervisor mag geen gebruikers-IRQ consumeren.

Een delta kost 12 bytes intern en bij ongewijzigde TIME twee MMIO-writes. 32×24 basiswoorden passen niet in één rijvulling. Iedere bank heeft ook twee BADP-ankerwoorden. Programmeer de inactieve banken **vooraf**. Houd ritmische vooruitplanning gescheiden van een onverwacht fluitsignaal.

**Concreet voor 0x7B:** 17 inzetten in 20 ms zouden bij 18 gewijzigde woorden plus één ON elk 323 records vergen, meer dan de 256 MUSIC-plaatsen. Dat is een drukproef, geen gemeten nieuwe stream. Zelfs acht in 5 ms kosten dan 152 records. Een volledig nieuwe bank heeft 24 basiswoorden; met ON kost dat 25 records (27 met beide opnameankers) en past dus niet op één LIVE-edge. Houd interactieve klanken daarom vooraf ingesteld; een nog niet voorbereide bank vraagt minstens twee geplande edges plus busaanvoer. Vul MUSIC op basis van **tijd tot de eerste nog niet ingediende groep**: programmeer ALARM ruim vóór diens deadline, gebruik LOW voor plaats en meet de langste IRQ-tot-PUSH-tijd. Een dunbezette maat kan zonder LOW eindigen. De gast houdt verre OFF's buiten LIVE tot de korte planningshorizon, zodat geen verre vrijgave een nieuw spelgeluid blokkeert. Bij een scènewissel worden oude opdrachten expliciet geannuleerd en de nog geldige partijen opnieuw gepland.

### Oscillatorwoorden en signaalpad

| Per bank | Betekenis |
|---|---|
| 0 BASE_CTRL | Bytebasis [23:0], [24] 0 = lokaal / 1 = gewone ROM, [26:25] U8/S16LE/puls/S8, [28:27] one-shot/wrap/pingpong/geen lus, [29] lus verlaten op OFF, [30] biquad aan, [31] dry aan. Puls gebruikt geen geheugenpoort. |
| 1 | LENGTH als u32 in bronframes. |
| 2…5 | START, L, H en MARK: geheel deel u32 in bronframes; bij BADP zijn de fracties van L/H niet aangesloten. |
| 6, 7 | STEP en STEP_TARGET: signed 32-bit Q16-rate vóór vermenigvuldiging met bron-Hz. |
| 8 | STEP-slew: laag u16 maximale verandering in STEP-eenheden per sample. Hoog u16 heeft geen functie. |
| 9 | GAIN s32 Q12. |
| 10, 11 | LEVEL_L/R s16 Q14, SEND_A/B s16 Q14, eerste laag. Unity `4000`, nul echt nul. |
| 12, 13 | ATTACK/DECAY en SUSTAIN/RELEASE, eerste laag. SUSTAIN u16 Q15 met interne begrenzing op unity. Overige halfwoorden zijn stapcodes. |
| 14…16 | B0/B1, B2/A1, A2/DUTY; coëfficiënten s16 Q14, duty u16 Q12. |
| 17 | TAG, ongewijzigd terug bij einde. |
| 18 | GAIN_TARGET s32 Q12. |
| 19 | SOURCE_HZ u32. Voor PCM bij 44.100 betekent STEP precies het aantal Q16-bronframes per uitvoerframe. |
| 20 | FADE_N in uitvoerframes, u32, voor FADE en RAMP. |
| 21, 22 | START/L en H/MARK: per halfwoord lage twaalf bits fractie; eerste laag. |
| 23 | [4:0] basisbits 28…24, [5] PCM-naadbuur, [6] MARK aan, [7] BADP-selectie, [8] basisbit 29. Bit 7 gaat vóór de formatkeuze in woord 0. |
| 24, 25 | START_STATE en LOOP_STATE: predictor s16 laag, indexbyte [23:16], hoogste byte ongebruikt. Staat **vóór** het gehele START-frame respectievelijk vóór de eerste code op L. |

ON initialiseert de lopende waarden uit 6 en 9. Live schrijft 6 de actuele rate en 9 de actuele gain; 7/18 sturen alleen doelen. Alleen STEP heeft slew: bij nul blijft de waarde staan, anders beweegt STEP na elk uitgegeven sample naar woord 7 met maximaal de geprogrammeerde stap. GAIN blijft staan tot een directe write of een getimede beweging. Woord 18 alleen start geen beweging. De sequencer gebruikt voor een open, vlakke toon A=D=0 en S=0x8000; een lage of nulwaarde van S is niet automatisch unity. Andere bankwrites gelden als niveaus; START bij ON/SEEK en herstart van BADP (§6), FADE_N bij FADE of RAMP. Een bronwijziging wist de filterhistorie niet. Zie §6 voor de BADP-cursor. Een patch met één gezamenlijke ingangsdatum wordt vooraf in een vrije bank gezet of in één passende deltagroep geschreven.

**Cursor.** P intern 32.16, start en grenzen 32.12 (fractie vier bits links). Houd de bestaande exacte berekening: signed STEP × unsigned SOURCE_HZ in s64, delen door 44.100 naar nul, rest met teken van product. Tel per uitgegeven sample de rest bij de getekende fase-rest op; bij ≥44.100 resp. ≤−44.100 corrigeer met één eenheid en voeg +1 resp. −1 aan het quotiënt toe. De som is de ongereflecteerde stap in Q16. Bewaar rest bij live wijzigingen. In `configureRate` vermenigvuldigt C++ direct in i64. TS splitst eerst SOURCE_HZ in hele veelvouden van 44.100 en de rest, zodat alle producten exact blijven. Verbreed vóór optellen, spiegelen en terugschrijven.

**Adres.** Met `ext = woord 23` is de bytebasis `(BASE_CTRL & 0x00ffffff) | ((ext & 0x1f) << 24) | ((ext & 0x100) << 21)`. Bij bit 24 van BASE_CTRL is dit een absoluut ROM-adres, niet een offset in een audiobestand. Anders telt per tap de lokale bytebasis plus byteverplaatsing modulo 2²⁰, ook in het effectgebied. De notatie `apu.sample_ram_base + offset` (basis `0x40000000`) is uitsluitend het argument van `apu.source` voor lokaal RAM, geen extra geheugenvenster. S16 negeert adresbit 0, BADP de lage vier bits.

**Voorbeeld voor een PCM-golf.** S8 op ROM-adres `0x10001200`, eenmalig en dry, geeft BASE_CTRL=`0x87001200` en woord 23=`0x10`. Bij `0x20001200` blijft BASE_CTRL gelijk en wordt woord 23=`0x100`. Laat `apu.source` deze splitsing doen. Voor de oorspronkelijke snelheid op 29.761 Hz: SOURCE_HZ=29761 en STEP=65536, niet nogmaals de verhouding met 44.100 in STEP verwerken.

U8 levert (byte−128)×256, de signed variant (byte XOR 128) met dezelfde omzetting, S16 leest het getekende halfwoord. Voor BADP vervangt §6 uitsluitend de daar genoemde adres-, stap- en lusregels. Envelope, filter, stereo en effecten blijven gelijk.

- Sample eerst P; P buiten [0,LENGTH) beëindigt zonder bijdrage. Bij one-shot eindigt de stem na de huidige bijdrage als de volgende positie buiten dat bereik valt. STEP=0 houdt P. Een ongeldige lusvergelijking H≤L levert geen lusstrobe. Geen correctie van start naar een vermeend geldig gebied.
- Bewaar een reflectiebit. Effectieve d is de berekende stap of zijn tegengestelde in verbrede precisie. Vooruit laat P<L dus de aanloop staan; achteruit kan P>H een omgekeerde aanloop zijn. Alleen bij een gerichte overschrijding van de uitgaande grens vouwt de cursor. Voor wrap [L,H): bij d>0 en P+d≥H of d<0 en P+d<L wordt P' = L + mod(P+d−L,H−L), met niet-negatieve rest. Geen modulo op ON. Start voorbij de uitgaande grens laat eerst zijn eigen positie horen.
- Voor pingpong zijn L en H **keerpunten inclusief**; programmeer voor 0,1,2,3,2,1 dus H=3, niet 4. Bij strikt voorbij het keerpunt: overschot e>0 gemeten vanaf die grens, D=H−L, q=(e−1) div D, r=e−qD in 1…D (eenheid één Q16-LSB). Vanaf boven: even q → H−r, oneven → L+r; vanaf onder gespiegeld. Toggle reflectie bij even q. Zo blijft de volledige overshoot behouden, ook bij vele korte omlopen en exact raken. MARK test de afgelegde gerichte segmenten, vertrek exclusief, aankomst inclusief, ingevoegde wrap-start inbegrepen. Een volledige ronde omvat elk punt van de lus.
- Interpoleer met i=P>>16, f=P&65535: x=x[i]+(((x[j]−x[i])×f)>>16). Buur altijd in **adresrichting**, ook achteruit. Gewoonlijk j=i+1, laatste brontap houdt zichzelf vast. Bij wrap met naadbit en i+1≥H (in dezelfde eenheid) en P<H: j=geheel deel L. Zonder bit blijven fysieke buren staan, óók bij fractionele lussen; gebruik bij de bankbouw expliciete guard-samples. Pingpong reflecteert de positie, niet de fractie nog eens. Puls gebruikt de fractie als golfperiode, +32767 bij f×4096 < DUTY×65536, anders −32768.
- OFF met bit 29 wist de luswerking tot ON, zonder sprong; met bit uit blijft de lus tijdens release draaien. Bij bron-einde wint het einde, ook tijdens attack. Dit zijn afzonderlijke **sample- en volumenvelopes**.

**Rekenen.** `>>` is rekenkundig, `satN` begrenst signed op N bits, `wrapN` bewaart de lage N. Geen float-DSP. Biquad zoals nu: y=(b0×x+z1)>>14, z1'=wrap32(b1×x−a1×y+z2), z2'=wrap32(b2×x−a2×y); pas de uitgang sat16(y). Bypass houdt z1/z2. Een tweede sectie kost bij 32 stemmen 160 extra producten per frame en 64 extra historiewoorden; vaste vierpolige K-filters zijn efficiënt maar wijzigen het hele klankmodel. Kies één vrije sectie; curvewijzigingen als drie synchrone woorden, geen automatische interpolatie van potentieel instabiele coëfficiënten.

EG-niveau E in 0…2²³. Fasecodes idle/A/D/S/R = 0/1/2/3/4. ON start op nul. Per sample vóór vermenigvuldiging één stap van de huidige fase: A naar unity, D naar min(S,32768)<<8, S houdt, R vanaf huidig niveau naar nul. Stapcode m[11:0], exponent [15:12]: stap m<<exponent in brede rekenaar; code nul betekent direct doel; m=0 met niet-nul exponent houdt het niveau zolang het doel niet bereikt is. Geen overshoot, volgende fase op het volgende sample; R op nul eindigt. Geen extra hold-timer. Vibrato en portamento via STEP-doelen en STEP-slew; tremolo via GAIN_TARGET en een RAMP-masker. Geen 32 extra LFO-rekenaars. Houd rekening met de grens van 48 MUSIC-records per edge.

**Getimede gain naast ADSR.** FADE loopt naar nul en stopt; RAMP loopt naar woord 18 en houdt de stem aan, ook op nul. N=0 stopt vóór de bijdrage respectievelijk zet het doel direct. Voor N>0 geldt Δ = doel − begingain. Splits bij de opdracht Δ = stap × N + rest met 0 ≤ rest < N, ook voor een dalende beweging. De stap is een registerwoord, opgeteld modulo 2³². Begin met fout 0 bij dalen, N−1 bij stijgen, zodat beide richtingen naar het doel afronden. Meng eerst de huidige gain. Tel daarna de rest bij de fout, trek bij passage van N eenmaal N af en verhoog de gain met stap plus die overdracht. Na N bijdragen is het eindpunt exact bereikt. Ook een overgang van −2³¹ naar 2³¹−1 in één bijdrage past zo zonder eindcorrectie. Geen deling, doelregisterlezing of richtingskeuze per sample.

Pauze bevriest ook deze teller. Live GAIN en voor RAMP ook GAIN_TARGET herverdelen de resterende afstand over de resterende tijd. Een nieuwe strobe neemt de nieuwe N. OFF bestuurt de onafhankelijke EG, eerste einde wint. Het modebit per stem is deel van de savestate. De smalle C++-blokmixer begrenst met het grootste van beide eindniveaus; de TS-blokmixer accumuleert altijd breed.

**Mix zonder versmalde gain.** Per oscillator h=(GAIN×(E>>8))>>15; e[c]=(h×LEVEL[c])>>14 in signed 34 bits, p[c]=sat16(y)×e[c] (bypass: x). Zo is unity-EG exact. Dry telt p in Q12; send A en B tellen elk (((p>>12)×SEND)>>14) per kanaal. De gehele p>>12 past in signed 36 bits. Zes signed 64-bit sommen, dry pas **na** sommeren >>12. Stuur sat24 van de sends naar FX en sat24 van dry plus returns naar de master. Einduitgang sat16((mix×MASTER[c])>>14). Breed genoeg in C++; in TS blijven de gehele stemproducten en partiële sommen exact (|p|≤2⁴⁷, 32×2⁴⁷=2⁵², ook de individuele sendproducten blijven onder 2⁵³). Geen JS-bitshift op brede producten; centrale signed shifts gebruiken. Master en returns L/R onafhankelijk, master reset unity, returns nul. Geen automatische panwet, limiter of normalisatie; negatief is faseomkering.

### Twee gelijktijdige effecten, geen DSP-instructieset

Geen FX zou de bordstaarten opnieuw in elke toets bakken. Eén vaste echo mist diffusie; een SCSP-achtige instructiemachine vraagt program store, adressen, hazardregels en eigen tools. Kies een configureerbaar netwerk: **A** een bewegende stereovertraging met kruisterugkoppeling, **B** vier gedempte kammen gevolgd door twee allpasses. A kan ook B voeden. Zo kunnen korte zwevingen én een zaal tegelijk klinken. Een lange echo en een onafhankelijk tweede chorus op A kunnen niet tegelijk. De eigen klank komt van twee taps per bewegende kant, getekende feedback, verschillende kamperioden en 16-bit delaygeheugen.

Globale indices: 0 MASTER_L/R, 1 RET_A_L/R, 2 RET_B_L/R, 3 A_FB/direct en kruis, 4 A→B laag en AP-coëfficiënt hoog, 5/6 A-delay L/R (laag 24 in Q14.10), 7 LFO-increment laag u16 en diepte hoog u16 in 1/1024 sample, 8/9 kamvertragingen 0/1 en 2/3 (u16), 10 AP-vertragingen L/R, 11/12 feedback kam 0/1 en 2/3, 13/14 demping 0/1 en 2/3, 15 FIR-huidig/vorig voor B, 16 A/B-runbits 0/1. Coëfficiënten, returns en master s16 Q14, eerste veld laag. Schrijf alle relevante woorden vóór inschakelen; run=0 houdt betreffende toestand, geeft nul terug, **wist niets**.

- Hoogste 128 KiB vanaf offset `E0000`: opeenvolgend A-L/R ieder 16.384 S16, K0…3 ieder 4.096, AP-L/R ieder 8.192. Samen 65.536 halfwoorden. Per netwerk één oplopende u16-kop h, adresseer binnen elke sectie (h−vertraging)&(lengte−1), schrijf op h na alle reads. Nul leest dus de oudste inhoud. A maximaal circa 371,5 ms stereo; kam circa 92,9 ms; AP circa 185,8 ms. De RAM-poort kent geen geheime tweede kopie.
- Alle volgende coëfficiëntproducten verschuiven 14, sat24 geldt voor de sends, u, b en de som vóór master. RAM-writes zijn sat16. A: 16-bit faseteller, driehoek T=2×min(fase,65535−fase)−32768 in Q15, daarna fase += increment modulo 65536. Mod = (T×diepte)>>15, L plus en R min bij de delay, laag 24 bits. Met d=delay>>10: a[c]=tap[d]+(((tap[d+1]−tap[d])×(delay&1023))>>10). Schrijf A[c]+fb×a[c]+cross×a[ander]. Korte basisvertraging rond 1–5 ms geeft flanger, langere rond 10–30 ms chorus, diepte nul echo. Retour gebruikt a, niet de nieuwe write.
- B: u[c]=B[c]+feed×a[c]; b[c]=f0×u[c]+f1×u_vorig[c] (twee-taps FIR). Lees vier kammen k. Per kam z'=z+((damp×(k−z))>>14) met z signed 16 en saturatie; schrijf b[i&1]+fb[i]×z'. Voor L neem w=(k0+k2)>>1, voor R (k1+k3)>>1. Lees AP-tap t, retour r=t−ap×w, schrijf w+ap×r. Dit zijn feedback-IIR's, geen willekeurig convolutieprogramma. Begin bijvoorbeeld met 1327/1559/1789/1999 en 149/211 samples, meet impuls en afklinken; geen nagalmtijd claimen op basis van een presetnaam.
- Som dry + RET_A×a + RET_B×r vóór master. Run blijft draaien bij nul stemmen; master mute, stemstop en pauze wissen geen staart. Stilzetten bij ‘bijna stil’ is fout. Scènewisseling laat uitklinken of de gast dempt, stopt en wist expliciet via DMA. Een herstart gebruikt de aanwezige inhoud. Extreme coëfficiënten mogen resoneren en verzadigen.

## 6. BADP, ROM-weergave en lokale transfers

### Directe decoder

De codec gebruikt dezelfde stap in [TS](../machine/ts/common/badp_decoder.ts) en [C++](../machine/cpp/common/badp_decoder.h). Lees byte `i >> 1`, hoge nibble voor even i en lage voor oneven i. De predictor is signed 16; voor de staptabel telt de indexbyte tot maximaal 88. Met stap s is de absolute delta `(s >> 3) + (bit2 ? s : 0) + (bit1 ? s >> 1 : 0) + (bit0 ? s >> 2 : 0)`. Bit 3 trekt af in plaats van op te tellen. Verzadig de predictor op s16 en de nieuwe index na delta −1/−1/−1/−1/2/4/6/8 op 0…88.

- ON en SEEK zetten de codecursor op het gehele START-frame, de decoder op START_STATE en de interpolatiefase op de START-fractie. Ook overschakelen naar BADP of veranderen van de BADP-basis of ROM/lokaal-selectie herstart vanaf START. Alleen START of de ankerwoorden schrijven is geen SEEK.
- De lopende decoder verwerkt de codes vanaf `nextCode` tot en met de huidige tap i. Binnen een blok deelt de mixer een gedecodeerd paar tussen opeenvolgende uitvoerframes. Bereikt de cursor de buur niet binnen dat blok, dan verandert die buur de bewaarde decoderstand niet. Bij stilstaande positie wordt de eigen tap niet opnieuw gedecodeerd. Schrijven naar lokaal RAM verandert geen al verwerkte codes.
- BADP gaat alleen vooruit. Voor de faseberekening telt een negatieve STEP als nul. Begrens de stap **na** vermenigvuldiging met SOURCE_HZ en deling door 44.100 tot acht bronframes per uitvoerframe; bij 22.050 Hz bereikt STEP die grens bij 16×. De ruwe registers veranderen niet. Maximaal 256 lopende stappen plus 32 interpolatieburen per uitvoerframe: 32 × 9 × 44.100 = 12.700.800 decoderstappen/s. PCM heeft deze limiet niet.

**Lussen.** Woorden 3 en 4 zijn bij BADP gehele sampleposities voor L en H. Alleen wrap met H>L geeft een lusstrobe, nooit pingpong. Aanloop, OFF en overshoot zoals §5. Voor een positie al op of voorbij H geldt bij BADP het einde van het huidige gehele frame als eerstvolgende uitgaande grens; vouw alleen het overschot voorbij die grens op [L,H). Zo wordt een willekeurig grote afstand van START tot H geen inhaalopdracht. Aan de uitgaande naad is j de eerste sample op L met LOOP_STATE, anders i+1 of bij eenmalig einde i. Er klinkt geen fysieke opvulling. Een binnengrens op sample 17 gebruikt dus de lage nibble van byte 8.

**Voorbeeld.** Een intro van 625 samples en lus [625,2500) begint bij START=0. Na sample 2499 komt de lage nibble van byte 312. LOOP_STATE is de toestand na de hoge nibble (sample 624). Om de intro over te slaan programmeert de gast START=625 met datzelfde anker. De vlakbasis verschuift niet en de gast hoeft geen 625 codes te doorlopen.

### Alleen voor lokaal geheugen

ROM-weergave gebruikt geen van de volgende opdrachten. Ze zijn bedoeld voor expliciete uploads, downloads en uitbreiding in lokaal RAM. ADDRESS loopt op in woorden met byteadres modulo 1 MiB.

- CONTROL start met gelatchte ADDRESS en COUNT. Eén opdracht tegelijk. FIFO 48 woorden, capaciteit als DREQ, route 6 schrijft en 7 leest. Reserveer bij edge n uit het **reeds gevulde** FIFO tot 24 raw woorden, of bij download tot 24 vrije plaatsen, steeds ten hoogste resterende count. Bij uitbreiding exact vier woorden zodra aanwezig. Verwissel verbruikte/gereserveerde plaatsen pas bij publicatie; geen write/read buiten toegekende capaciteit. Handmatige DATA-write gebruikt dezelfde ready-lijn, geen wachtende eigenaar die zijn eigen DMA blokkeert. STOP sluit nieuwe inname, laat reeds ingenomen werk publiceren en wist dan resterende FIFO; geen rollback. Herprogrammeer pas bij idle. XFER_SEQ en DONE na laatste publicatie, bij download na laatste afname; DMA-DONE van de bron is niet hetzelfde. Bij DREQ-write telt naast vrije plaatsen ook de resterende hoeveelheid nog niet aangeleverde woorden; DREQ-read biedt alleen gepubliceerde woorden aan. Een onvolledige laatste groep van vier expansiewoorden blijft staan tot STOP, geen verzonnen samples.
- **CONTROL=4:** laat de aparte transfer-expander exact dezelfde koploze stroom naar lokale S16 uitpakken. Latch bij aanvang XFER_STATE voor de eerste code. COUNT telt invoerwoorden, bij expansie een veelvoud van vier. Vier woorden = 32 codes → 16 lokale woorden, ook bij fysieke staartopvulling; LENGTH begrenst de weergave. Bij publicatie worden predictor en index het begin van de volgende batch, ook over FIFO-wachttijd heen. Geen statuswoord in de data, geen herinitialisatie per batch. Een volgende opdracht krijgt haar eigen beginstaat. Voor gecomprimeerde weergave in RAM volstaat een raw upload; de expander is uitsluitend voor gewenste PCM-uitvoer.
- Een frame leest uit het reeds gepubliceerde RAM. Op de volgende edge publiceert de controller eerst de transfer, dan de FX-writes. Bij overlap wint de effectwrite voor het betreffende halfwoord. Een download ziet de inhoud van de inname-edge.

## 7. Machinetoestand en migratie

### Opslaan en hervatten

Een snapshot tussen twee edges bevat het reeds berekende frame n dat pas op n+1 zichtbaar wordt. De TS- en C++-toestand bewaren:

- de sampleteller, klokrest, DAC-latch, ruwe registers, fault, IRQ-oorzaken en nog te publiceren maskers, tellers en alarmtoestand;
- per rij de invoerlatches, woorden, kop, count, ingenomen prefix en purgegrens;
- per slot beide parameterbanken, bankkeuze, cursor, faserest, richting, lusvrijgave, stap, gain, fade, envelope, filterhistorie, BADP-toestand en eerstvolgende codepositie. Gepubliceerde positie, fractie, STEP, ENV, eindtag en eindtijd staan los van de werkwaarden;
- het lokale RAM één keer, inclusief delaygeheugen, en de transfer-FIFO, adres, richting, rest, decoder, reservering, stopbit en reeds gelezen downloadwoorden;
- alle FX-woorden, koppen, fase, vorige FIR-ingangen, dempingshistorie en nog te publiceren writes.

Bij herstel bindt de emulator opnieuw aan de geïnstalleerde ROM zonder SEEK. Geen ROM-kopie, afgeleide bronpointer of host-audiowachtrij in de APU-state. De gast houdt de partituur, rolverdeling, taggeneraties en callbacks in zijn gewone toestand. Hervatten mag een frame of IRQ niet nogmaals afleveren.

### Nog uit te voeren: 2026

In 2026 splitsen `en_score.py` en `en_music.py` muziekevents en patches; `es_instrument.c` en `en_board_mix.py` blijven onafhankelijke **offline referenties**, niet ROM-spelers. `music_bank.py` schrijft nieuwe bank/score; `sound_bank.py` verwijst naar dezelfde golven en schrijft relatieve inzettijden in plaats van stiltes en offsets. `music.lua` bindt gelinkte records; `music_player.lua` plant events en fader vooruit; `sound.lua` en `stands.lua` gebruiken gereserveerde maskers en tijdstempels. Schrap oude prefix, mutatie van frame_count, ingemixte per-key-ruimte, 4-bit slotpermutatie als fysiek slotnummer en het oude formaat in dezelfde migratie. Geen automatische reductie tot 10-bit variant-ID's.

Maak eerst de tijdlijn uit §4 compleet. Begroot bezette slots, de maximale bronstap per opname, bankwisselingen, starts per edge, rijen en IRQ-marge voor de gezamenlijke mix. Gebruik PCM8 voor de gedeelde golven waar de bron dat toelaat. Geauthorde opnamen kunnen BADP blijven. Nieuwe instappunten buiten 0 en L vereisen eigen ankers in de betreffende instrumentdata; het algemene audiorecord bevat geen lijst met instappunten. Bespreek overschrijdingen, stemroof of extra complexiteit vóór een wijziging van arrangement of chiplimieten.

## 8. Metingen en openstaande acceptatie

### Lusproef (eenmalig, geen onderdeel van de testsuite)

Voor de lusproef zijn de dertien `@m`-WAV's uit `b00fd0438:carts/2025/res` los uit Git gelezen, door de rompacker gehaald en als gewone ROM aan de TS-mixer gebonden. Per nummer: vanaf sample nul tot 256 DAC-frames na de eerste omslag; beide taps volgens de 8.000/44.100-tijdas tegen de lineair gedecodeerde preview, met de buur op L bij de naad. Alle 46.841.616 uitvoerframes kwamen overeen; 4.248.448 bytes voor de dertien BADP-vlakken samen. De preview deelt de BADP-stap met de mixer; dit toetst het adres- en hervatgedrag, niet onafhankelijk de codec. De handvectoren in `tests/machine/apu.test.ts` toetsen ook de C++-machine.

### 2025: oversturing vóór de 16-bits uitgang

Vergelijking op de TS-kern van `87f3e8e56` met `f759d22a1`, elk met bijbehorende herbouwde BIOS en cart. Dezelfde 2025-bronnen en gastacties; de menucontrole leest de registers van de betreffende ABI. Tijdelijke meetpunten telden een stereoframe eenmaal als links of rechts buiten [−32768,32767] viel direct vóór de eindbegrenzing. De piek is de grootste absolute waarde op een van beide kanalen.

| Gasttest | Starts | Uitvoerframes oud → nieuw | Overstuurde frames oud → nieuw | Piek oud → nieuw |
|---|---:|---:|---:|---:|
| `2025_menu_audio_assert.lua` | 19 | 483.842 → 484.098 | 58 → 49 | 50.152 → 51.571 |
| `2025_combat_round_assert.lua` | 24 | 657.557 → 657.728 | 89 → 27 | 45.013 → 39.890 |

Volgorde van (route, bronlengte, gain) was per proef gelijk; alle starts hadden GAIN=4096. De oude APU overstuurde bij dezelfde combinaties van inzetten. Geteld vanaf nul: in de eerste proef bij de combinatie muziek 7, UI 15 en SFX 16 op 43 respectievelijk 25 frames; in de tweede bij muziek 7 en SFX 13 op 51 respectievelijk 5 frames. Niet alle combinaties waren gelijk: in de eerste proef waren er bijvoorbeeld ook twee nieuwe overstuurde frames met alleen muziek 7 en UI 18. De looptijden en fasen verschillen. Dit bewijst geen gelijke golfvorm of onhoorbaarheid. Geen wijziging van cartgain of verborgen begrenzer.

### Drie carts op de C++-kern

Lokale libretro-kern, softwarebackend, debug-ROM’s en invoer uit de eerste 820 ticks van de betreffende Mini-tijdlijnen. Per cart 830 gastticks, waarvan 829 na opwarming, 829 gepresenteerd en nul weggevallen. De host onderschepte de stereobatches op 48 kHz gedurende de hele sessie, inclusief opstart. Deze aantallen zijn niet de 44,1kHz-DAC-tellers uit §5.

| Cart | Hostframes | Minstens één kanaal niet nul | L ≠ R | Absolute piek |
|---|---:|---:|---:|---:|
| pietious | 850.963 | 582.474 | 577.842 | 27.447 |
| nemesis_s | 851.746 | 631.240 | 631.114 | 32.679 |
| 2025 | 850.963 | 792.264 | 0 | 27.616 |

Dit bewijst uitvoer van de drie carts op C++, geen vergelijking op identieke TS-routes, luisteroordeel of fysieke Mini-prestatie. Gelijke kanalen in deze 2025-route passen bij de monobronnen.

### Integratiecontrole

`npm test -- tests/machine/apu.test.ts` slaagde: 18 programmagevallen plus de vergelijking met C++ (19/19). De vier uitvoeringen van de twee 2025-gasttests voor de vergelijking hierboven slaagden ook.

De gegenereerde bestanden kwamen door de controle. `scripts/audit_core_parity.ts` meldde 146 punten: 1 uitsluiting, 16 ongeclassificeerde TS-bestanden, 27 ontbrekende TS-tegenhangers, 29 runtime-symbolen, 5 methoden, 25 no-heap-functies, 3 ISA- en 40 publieke symboolverschillen. `scripts/audit_architecture_boundaries.ts` meldde apart 13 afhankelijkheden over een architectuurgrens: IDE → host-common (5), rompacker → Node-host (3), BLua-toolchain → machine (2), suspended-guest → IDE (2) en rompack-toolchain → machine (1). Beide lijsten zijn regel voor regel gelijk aan die van de geïsoleerde masterkopie op `3757978ce` en opnieuw op `5b577035c`. `npm run audit` stopt bij kernpariteit (exit 1). De apart uitgevoerde architectuuraudit rapporteert standaard alleen (exit 0); met `--fail-on-issues` eindigt hij op beide takken met exit 1.

De resterende geheugenproeven, cart-ROM-bridge, systeemtijd, debugzender en supervisorintegratie slaagden. De bredere hardware-integratie bouwt niet: de DMA-controller voor de debugproef mist `common/dlmalloc/dlmalloc.h`. Dezelfde compilatiestap faalt op die masterkopie. Bij het verversen van CPU-proefafhankelijkheden verwijst ook `core_binary64_vectors.cpp` op beide revisies naar het verdwenen `valueNumber`.

### Nog te toetsen, niet bewezen door bovenstaande runs

Voor 2026: vergelijk drie afzonderlijke opnamen: de onveranderde EN-referentie (emulatorversie, samplefrequentie en regio vastleggen), huidige BMSX en nieuwe BMSX. De twaalf partituren, alle cue-overgangen, selection over meerdere herhalingen, goal met omroep en tribunes, kaarten, strafschoppen, publiekszones en volledige 0x7B inclusief pedaal, fade en uitklank. Eerst per instrument en per bus, dan de complete mix met normale GX en gameplay. Leg zowel pre-DAC-PCM als hoorbare hostuitvoer vast. Controleer in de herbouwde cues ook dat muziek- en effectvoorlopen ontbreken, de relatieve aanslagen van 0x96 uit de partituur volgen en annulering geen latere echo laat starten.

Toets daarnaast per cart de in §4 genoemde routes, eerst met ongewijzigde muzikale inhoud en dan met eventuele arrangementen. Voor 2025 titel→verhaal→drie gevechten→resultaat, onderbreken en herhalen; voor pietious kamer, shrine, bossfasen en epiloog; voor nemesis_s start, Moon, boss, restart, pause en einddemo. Meet mix- en eindtijden, niet alleen audiobytes. De clipmetingen en de telling van AEM-verwijzingen vervangen geen luisterproef.

Eis binnen BMSX nul sampleverschil tussen backends, nul gemiste aangeleverde deadlines en exact de geprogrammeerde onset- en lusposities zonder cumulatieve tempodrift. Registreer voor de arcadevergelijking apart dispatch-offset, onsetverdeling, pitch in cents, envelope, spectrale afwijking, stereobreedte/correlatie, pieken en clipping, vervaltijd per band, afgebroken releases en stemroof. Rapporteer ruwe timing vóór enige uitlijning. Luister blind op gelijk **vast** afspeelniveau naar attack, zweving, galm, vermoeidheid, verstaanbaarheid en mono-compatibiliteit; geef ook de ongematchte mix. Geen waveform-null als eis tussen verschillende chips. Leg met de opdrachtgever vast welke hoorbare verschillen acceptabel zijn vóór keuze van de eindarrangementen.

### Fysieke Mini na optimalisatie

Na de [eerste proef](apu-mini-32.md) en de [blokmixer](apu-mini-optimization.md) begrenzen ook de APU-servicemomenten en fades de blokken niet meer onnodig. In aparte Mini-profielen (173 µs, zonder GLES-worker) zat de eerdere meerprijs bij pietious / nemesis_s vooral in de APU zelf (+0,79 / +0,89 ms) en de timerafhandeling (+0,23 / +0,22 ms), nauwelijks in de VM (+0,02 / +0,06 ms). Dit zijn steekproeven, geen exclusieve cartlib-timers.

[Eerdere threaded release op de Mini](apu-mini-gameplay-windows.tsv), vóór de herverdeling: pietious 4,099 en nemesis_s 4,028 ms per gasttick, tegen 4,186 en 4,060 met de oude APU. 24 PCM- en 8 BADP-stemmen met filters en beide effecten: 2,545 ms boven rust op 1× en 4,306 ms op 32×. Nul gemiste deadlines tijdens spel en stress. De 4 ms bij 32× zijn geen integratie-eis meer. Koude starts misten ook vóór deze wijziging deadlines. De 2026-mix vereist nog een eigen routemeting.

**[Nameting met 32 BADP-stemmen](apu-mini-badp32-windows.tsv).** Fysieke Mini, dezelfde opstelling, filters en beide effecten. Per stem 32.768 bronframes op 44.100 Hz, startfase ½. Na 100 opwarmticks tweemaal 300 ticks, rust → 1× → 8× en omgekeerd. Gemiddeld 2,801 / 6,062 / 8,109 ms per tick, dus **+3,260 ms op 1× en +5,308 ms op 8×** uit de ongeronde tijden. Nul overschrijdingen, gemiste deadlines, verloren presentaties of ALSA-underruns. De aparte diagnostische runs telden per snelheid 44.890 uitvoerframes en 1.436.480 gefilterde BADP-stemframes. Geen meting van de volledige 2026-mix.
