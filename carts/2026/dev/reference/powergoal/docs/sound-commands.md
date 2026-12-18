# Van spelgebeurtenis naar geluidscommando

`logic/recovered_sound_commands.c` is een zelfstandig uitvoerbare C11-port van de main-CPU-geluidsdispatch van Power Goal. Hij gebruikt de oorspronkelijke ROM-tabel, bewaart de actieve sequenties en nootslots, verwerkt de originele guards en produceert dezelfde bytepackets voor de gedeelde sound-commandoring.

Deze laag bepaalt **welk commando wanneer wordt verzonden**. De audio-CPU-sequencer, stemallocator en synthesizer worden hierdoor niet vervangen. De eerder herwonnen PCM-assets en hun API blijven beschikbaar; zie [audio.md](audio.md).

## Codekaart

| Originele entry | Native functie | Gedrag |
|---|---|---|
| `0x17B0` | `powergoal_sound_reset_link` | Wis 2 KiB gedeeld RAM, zet tabelpointer `0xEBF16`, wis alleen guard `0x40E7CC`. |
| `0x17D8` | Interne packetwriter | Schrijf de lengtebyte en payload naar de 1 KiB-ring, met wrap op 1024. |
| `0x1886` | `powergoal_sound_start` | Controleer de spelguards en start het aangevraagde ID. |
| `0x189C` | `powergoal_sound_start_inner` | Zelfde startdispatcher na de eerste guards; guard `0x40E7CC` blijft gelden. |
| `0x19A6` | Type-2-tak van `start` | Stop zo nodig de oude noot in het slot, configureer het slot, start de nieuwe noot, stel de countdown in. |
| `0x1A4E` | `powergoal_sound_stop` | Kies de stoproutine volgens het recordtype. |
| `0x1AC8` | Type-2-tak van `stop` | Stop de **momenteel bijgehouden noot** van het slot als timer en nootbyte niet nul zijn. |
| `0x1818` | `powergoal_sound_tick` | Verlaag positieve countdowns en stuur note-off bij het aflopen. |
| `0x1B18` | `powergoal_sound_stop_all` | Stop eerst bijgehouden sequenties en daarna de directe nootslots. |

Alle 209 originele tabelrecords worden ondersteund: de in deze ROM gebruikte typen 0, 2 en 3. Recordtypen die deze tabel niet bevat, worden als ongeldige hostinput geweigerd. De main-programmahash is vastgelegd in de validator.

### Guards en tijd

Een start via `0x1886` gaat alleen door wanneer `0x408110` nul is én minstens één van deze twee voorwaarden geldt: byte `0x41011D` is negatief als signed byte, of bit 6 van `0x40F7AA` staat aan. Daarna moet ook `0x40E7CC` nul zijn. Een negatieve of te grote start-ID veroorzaakt geen packet.

Een positieve duurbyte uit een direct-note-record wordt vermenigvuldigd met 60. Nul wordt behandeld als één duur-eenheid, dus 60 ticks. Een negatieve signed duurbyte wordt als negatieve countdown bewaard en loopt niet automatisch af. De C-API gebruikt ticks van de oorspronkelijke aanroepende code; zij maakt geen aanname dat een tick exact 1/60 seconde is.

De countdown- en stop-all-lussen verwerken **twee groepen van acht slots**. De assembler initialiseert D4 op 2 maar springt vóór de eerste body naar DBRA; dat geeft twee iteraties. Een aanvankelijke interpretatie als drie groepen werd door de volledige RAM-vergelijking ontdekt en gecorrigeerd. De gebruikte nootbytes en countdowns overlappen dus niet.

## Native context en gebruik

De header is [recovered_sound_commands.h](../logic/recovered_sound_commands.h). `powergoal_sound_context` bevat uitsluitend deze laag:

| Contextdeel | Oorspronkelijke state |
|---|---|
| Vier guard-/modebytes | `0x408110`, `0x41011D`, `0x40F7AA`, `0x40E7CC` |
| `table_address` | Long op `0x40E7C8` |
| `sequences[128]` | `0x40E7D0..0x40E84F` |
| `scratch[256]` | `0x40E850..0x40E94F`, inclusief onveranderde restbytes |
| `slots_and_timers[64]` | View op `0x417C00..0x417C3F`; eerste 16 bytes zijn nootbytes, volgende 32 zijn big-endian countdowns, laatste 16 blijven ongebruikt |
| `shared[2048]` | Exacte bytes van `0xC00000..0xC007FF` |

`powergoal_sound_init` maakt een verse hostcontext en reset de link. De caller moet daarna de vier guard-/modebytes uit zijn eigen gereconstrueerde spelstate overnemen. Het initialiseren van deze laag schakelt de spelguards niet stilzwijgend uit.

Een game-event wordt expliciet doorgestuurd:

```c
#include "recovered_sound_commands.h"

/* sound is eerder geïnitialiseerd; de guardbytes komen uit game state.
 * main_rom is de geverifieerde 1 MiB main-programma-ROM. */
int result = powergoal_sound_start(&sound, main_rom, main_rom_size, event_id);

uint8_t packet[256];
int size;
while ((size = powergoal_sound_pop_packet(&sound, packet, sizeof packet)) > 0) {
    /* Geef exact packet[0..size-1] aan de volgende audiolaag door. */
    audio_command_sink(packet, (size_t)size);
}
```

`start`, `stop`, `tick` en `stop_all` retourneren `EMITTED`, `NO_PACKET` of `INVALID`. De popfunctie retourneert de packetlengte, nul bij een lege ring of -1 bij ongeldige ringstate/capaciteit. Zij is een hosttransporthelper; zij wordt niet gepresenteerd als een port van de audio-CPU-interpreter.

De producerpointer op shared-offset `0x480` en consumerpointer op `0x482` zijn big endian en bevatten tweemaal de bytepositie. De originele producer controleert niet of de ring vol is; de C-port behoudt dat gedrag. De host hoort de packets daarom te blijven afnemen. Er zit geen verborgen hosttimer, soundthread of PCM-player in deze context.

### Een oude stop-ID stopt de huidige noot

Dit verschil is van belang wanneer twee game-events hetzelfde slot gebruiken. ID `0x69` en `0x68` gebruiken beide groep 1, slot 6. Deze echte, differentieel geteste reeks:

```text
start(0x69)
start(0x68)
stop(0x69)
```

produceert:

```text
06 8D 01 06 40 4B
06 8E 01 06 22 6F
05 8F 01 06 22
06 8D 01 06 40 4B
06 8E 01 06 20 6E
05 8F 01 06 20
```

De laatste stop bevat `0x20`, de momenteel actieve noot. Blind de stoptemplate van de oude ID `0x69` gebruiken zou `0x22` sturen en afwijken van de originele routine.

## Welke wedstrijdpaden roepen welke ID's aan?

De passieve MAME-capture `captures/sound-events-attract-002` observeert 5.400 frames, 91,629586 emulatieseconden, zonder writes naar spelstate of inputinjectie. Entry-breakpoints bewaren argument, caller-return-PC, actorpointer en guards. Een aparte memory tap bewaart alle 7.957 writes naar het gedeelde sound-RAM. Daarmee is een functieaanroep te onderscheiden van een daadwerkelijk gepubliceerd commandopacket.

| ID | Bewezen aanroeppad | Waargenomen startcalls én packetpublicaties |
|---|---|---:|
| `0x65` | Possession-loop bij fase `0x00`; JSR `0x1715A`, return `0x1715E` | 20 |
| `0x66` | Dezelfde loop bij fase `0x28`; dezelfde callsite | 20 |
| `0x68` | Setup-route met JSR `0x2B0EA`, return `0x2B0EE` | 3 |
| `0x69` | Inputgestuurde setup: JSR `0x15A98` of `0x15AA4`; wrappercall JSR `0x2AFAE` | 8 |
| `0x6F` | Contact-reactiecode met JSR `0x2AB5E`, `0x2ABFC`, `0x2AC96` | 0 in deze run; statisch aanwezig |

Voor ID `0x69` waren de returns verdeeld als volgt: eenmaal `0x15A9C`, tweemaal `0x15AA8`, vijfmaal `0x2AFB2`. De eerste twee inputgestuurde paden liggen vóór de verdere curvekeuze in de routine vanaf `0x15A54`. De wrapper bij `0x2AFAA` bevat opnieuw een expliciete `0x69`-aanroep.

**Er wordt geen regel “één trap = één soundcall” toegevoegd.** De gedeelde kick-entry `0x2AFB4` zelf bevat die soundcall niet. De bovenliggende inputroute heeft eerder wel een expliciet sound-event. Een native controller moet events op de bewezen aanroeppaden laten ontstaan en vervolgens deze commandoproducent aanroepen. Dit voorkomt zowel ontbrekende als extra geluiden.

De 51 geobserveerde publicaties voor `0x65`, `0x66`, `0x68` en `0x69` zijn op frame, ID en caller-return gekoppeld aan de entry-breakpoints. Hun startpackets komen exact overeen met de oorspronkelijke ROM-records. Eventuele note-off voor de vorige slotnoot blijft daarbij behouden. Voor `0x6F` is geen runtime-claim toegevoegd: de drie callsites en het tabelrecord zijn bewezen, maar deze capture doorliep ze niet.

De namen in deze tabel beschrijven **codepaden**, geen aangenomen hoorbare inhoud. Of een PCM-fragment een specifieke uitgesproken term of een fluit-/balgeluid is, blijft een afzonderlijke identificatievraag.

Machineleesbaar bewijs staat in:

- `build/pwrgoal/sound-commands/event-map.json`: alle vijf ID's, tabelrecords, statische callsites, concrete calls en packetpublicaties.
- `captures/sound-events-attract-002/debug.log` en `calls.json`: breakpointgegevens.
- `captures/sound-events-attract-002/writes.csv` en `packets.json`: daadwerkelijke ringwrites en gedecodeerde packets.

## Validatie tegen twee emulators

### Originele 68020-routines

`scripts/validate_sound_commands.py` compileert de C-port met C11, `-O2 -Wall -Wextra -Werror` en voert **3.201** originele routinecalls uit in Unicorn 2.1.4 met MC68020-model. De tests bestrijken alle 209 ID's met lege en bezette state, alle guardtakken, ongeldige start-ID's, countdown-grenzen, willekeurige state, reset, stop-all, ringwrap en de hierboven beschreven replacement/stale-stop-reeks.

De vergelijking controleert volledige Work RAM en alle 2.048 gedeelde bytes. Alleen de begrensde callee-stack-scratch wordt uitgezonderd; writes buiten de toegestane state- en stackgebieden worden apart afgewezen. Bewaarde registers en de retourstack worden ook gecontroleerd.

Er zijn daarnaast expliciet gemarkeerde synthetische recorddata-cases voor duur 0, signed negatieve countdowns, beide groepen en alle slots. Alleen de recorddata wordt daarbij tijdelijk aangepast; de uitgevoerde instructies blijven de originele bytes. Geen wijziging wordt naar de ROM op schijf geschreven.

### Onafhankelijke MAME-before/after

`captures/sound-command-call-001` bevat een werkelijk uitgevoerde `start(0x69)` op entry `0x1886`, afkomstig van returnadres `0x15A9C`. De debugger bewaart volledige Work RAM en gedeeld RAM vóór en na de call. De na-state wordt pas aanvaard wanneer PC gelijk is aan het oorspronkelijke returnadres én SP precies vier bytes is opgeschoven.

De C-port produceert **dezelfde volledige niet-stack-Work-RAM en alle 2.048 gedeelde bytes**, inclusief consumerpointer. De daadwerkelijk gepubliceerde packets zijn:

```text
06 8D 01 06 40 4B
06 8E 01 06 22 6F
```

Dit is een zelfstandige tweede emulatorcontrole van een echte wedstrijdcall. De overige brede randgevallen worden door de oorspronkelijke instructies in Unicorn gecontroleerd.

## Reproduceren

```bash
python3 scripts/validate_sound_commands.py \
  --program build/pwrgoal/regions/maincpu.bin \
  --out build/pwrgoal/sound-commands \
  --mame-capture captures/sound-command-call-001 \
  --event-capture captures/sound-events-attract-002
```

De validator heeft `unicorn==2.1.4` en een C-compiler nodig. In deze werkruimte staan Python-dependencies in `../powergoal-deps`; voeg die zo nodig toe aan `PYTHONPATH`. De uitvoer is `validation.json` en een opnieuw opgebouwde `event-map.json`. Zonder de twee capture-opties worden alleen de oorspronkelijke-instructietests uitgevoerd; er wordt dan geen nieuwe onafhankelijke MAME-validatie geclaimd.

Beide capturemappen bevatten hun gebruikte debugger/Lua-bestanden en een `run.json` met exacte argumenten, configuratie, hashes en begrenzing. De debugger-API en het gedrag van breakpoints zijn gedocumenteerd in de [primaire MAME-documentatie](https://docs.mamedev.org/luascript/ref-debugger.html). De gebruikte uitvoeringsversie is MAME 0.276.

De resterende grens ligt nu ná de commandoring: de audio-CPU moet de packets interpreteren, muzikale events sequencen, stemmen toewijzen en de synthesizerregisters aansturen. Dat deel is hiermee nog niet zelfstandig speelbaar gemaakt.
