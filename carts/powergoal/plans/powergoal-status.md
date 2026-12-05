# Power Goal — overdracht, 5 december 2026

**Stand:** de eerste echte BLua32-cartridge start rechtstreeks in het spelersslot van de M19-slachtofferreactie. Op BMSX valt de speler, speelt een landingsgeluid, blijft liggen en staat op. De cartridge houdt bij de sprong naar spelersinitialisatie de laatste presentatie vast. Start (standaard **rechter Alt**) herhaalt dit scenario. Geen speelbare wedstrijd of zelfstandige originele reset. De oorspronkelijke doelomvang staat in [het portplan](powergoal-port.md).

## Invoer, bronstand en scheiding

- Werk in de bestaande repository, branch `cart/powergoal`. De engine, BIOS en cartlib volgen master: geen submodule, vastgezet versienummer of vendored BIOS. Haal master op vóór de volgende integratie, inspecteer de wijzigingen, integreer relevante veranderingen en bouw opnieuw. Behoud apart werk in andere worktrees.
- De ongemodificeerde M19-overdracht is lokaal vastgelegd in `8ccf5d5fd`: alle 2.190 pakketbestanden, inclusief de oorspronkelijke assembly/evidence en 58 geselecteerde captures. De bronbundelcontrole vóór wijziging van de C-referentie verifieerde 2.189 hashes en 194 broninputs. `FILES.sha256` blijft de **M19**-bon; geen hashes of historische stopgevallen herschrijven om nieuw werk groen te maken.
- De aangeleverde ROM-audit verifieerde de lengte/CRC32/SHA1 van de 20 chips voor zeven regio's. Zip-, program-, seed-, export- en beeldhashes en testbasis staan in de [meetbon](measurements/2026-12-05-victim.json). Geen ROM, originele chipdumps, afgeleide beeld-/geluidsbestanden of oude previewatlassen in de gebouwde bronboom opnemen. De lokale `res/generated` wordt uit de eigen ROM gemaakt. Historische M19-captures zijn bewijsmateriaal, geen vrijbrief om de ROM te publiceren.
- De CLI kon eerder een bij de cart verpakte suite niet vinden: de asset heeft projectpad `tests/…` en het argument begint met `carts/powergoal/…`. Bronlookup is op de eigenaar gecorrigeerd (`930a2ee40`); zowel deze cart als het externe `tests/carts/emptycart/bios_runtime_assert.lua` zijn uitgevoerd.

## Vanaf een schone worktree

Installeer eerst de gewone repository-dependencies (hier met Node 22). Werk vanuit de root. Pas alleen het ROM-pad aan. De referentie komt uit de repository, niet telkens uit een nieuwe uitvoermap/zip.

```sh
ref="$PWD/carts/powergoal/_ignore/reference"
tools="$PWD/carts/powergoal/_ignore/tools"
out="$PWD/.bmsx/powergoal"
mkdir -p "$out"
uv venv --python 3.11 "$out/tools"
uv pip install --python "$out/tools/bin/python" --require-hashes -r "$ref/requirements-analysis.lock.txt"
py="$out/tools/bin/python"
npm run test:exec -- env PYTHONPATH="$ref" "$py" -m powergoal extract /mnt/c/Users/boazp/Downloads/pwrgoal.zip --out "$ref/build/pwrgoal" --regions-only
make -C "$ref" preview
npm run test:exec -- "$py" "$tools/prepare_cart.py"
npm run test:exec -- "$py" "$tools/check_roster.py"
npm run test:exec -- "$py" "$tools/victim_oracle.py" --output "$out/victim.json"
npm run build:toolchain:bios -- --debug
npm run build:toolchain:cart -- powergoal --debug
npm run build:product:node-headless-tooling -- --debug
player=dist/host_headless_tooling.debug.js
npm run test:exec -- node "$player" --debug --test carts/powergoal/tests/reaction_assert.lua powergoal
npm run test:exec -- node "$player" --debug --test carts/powergoal/tests/boot_assert.lua powergoal
npm run test:exec -- node "$player" --debug --cpu-profile --input-timeline carts/powergoal/tests/victim_frames.json --capture-dir "$out/frames" powergoal
```

Normale release: `npm run build:toolchain:bios` en `npm run build:toolchain:cart -- powergoal`. Start de gewone player met de bijbehorende uit die worktree gebouwde BIOS. Vanuit Studio kan **powergoal** gewoon gebouwd worden. Scenario Lab ontdekt de twee suites en vijf named cases. Voor rechtstreeks in Codex geregistreerde Studio-tools: start de server vanuit **dezelfde worktree** (`npm run serve:dist`), dan `npm run codex:studio -- -- resume <thread-id>`. De MCP kan ook zonder herstart vanuit een lopende sessie via een lokale client worden aangeroepen. Gebruik de ingebouwde workspace-admission; sla geen token op.

## Uitgevoerd en grenzen van het bewijs

- Vóór uitbreiding reproduceerde de C-roster beide M19-routes vanuit de bestaande C-demo-init bij neutraal en rechts: de vier volledige 128-KiB checkpoints van de laatste geslaagde en de eerste afgebroken poging waren bytegelijk. Dit is geen resetvergelijking met de oorspronkelijke automaat.
- De echte 68020-instructies vanaf `1693e` draaien met een vastgelegde aanvangs-RAM, bekend actor-/globaaladres, onafhankelijke synthetische registers en scratchstack. Het oracle ondersteunt twee expliciete snedes. (1) Op de renderhelpergrens vergelijkt het iedere interval de gehele 128 KiB met C, plus geordende release-, geluid-, body- en shadowverzoeken en wachten/JMP. (2) De originele projectie en renderhelpers draaien door tot de twee F3-sprite-submissions. Daarbij worden 30 zichtbare velden in dezelfde volgorde vergeleken met de daadwerkelijk draaiende BLua32-code (cumulatieve fingerprints per 16 intervallen en bij het einde). Sound enqueue en scheduler yield zijn waarnemingsgrenzen; de rest van de machine is hier niet geëmuleerd. Geen natuurlijke MAME-opname voor deze drie gevallen geclaimd.
- Neutraal: **193 waits + JMP**. Gecontroleerde varianten: 73 en 74 waits + ieder een JMP. In totaal **343** vergeleken intervallen, niet 686 door twee snedes dubbel te tellen. De eerste liggende interval is 38, de eerste opsta-interval 159, de sprong naar `14ba8` interval 194. De hoge onbekende helft van D6 wordt in het oracle uitgedaagd en niet tot natuurlijk bekende invoer verklaard.
- De geïntegreerde C-roster bereikt neutraal nu **6.856 voltooide updates**; poging 6.857 stopt in component 4 op `0xdd90`. De slachtofferactie is hier dan nog **niet** afgelopen; de andere tak wordt juist in de echte taakvolgorde bereikt. Rechts blijft op 13.131/13.132 bij `14c26`. Geen score/ready-gate geforceerd.
- Alle vijf Studio Scenario Lab-cases groen op een echte headless Studio, inclusief boot → houding → einde → echte Start-toets → nieuwe actie. Tevens gepauzeerd en drie fysieke videoframes gestapt via Studio MCP. Vier normale headless playercaptures (16, 32, 64, 200); de release toont dezelfde vier PNG's als debug. Dit bewijst een getekende reactie op een diagnoseachtergrond, geen match van veld, mixer, browser, native/libretro of Mini. De geïsoleerde guest-tests vervangen die gewone boot niet.
- Op precies dezelfde 200 presentaties, inclusief BIOS-boot, scheelt het vasthouden van ongewijzigde tekencommando's werk: **2.020.351 → 767.851 guest-instructies**, **8.553.966 → 3.407.353 geschatte opcode-basiscycli**; vier PNG's bytegelijk. Dit zijn géén host-FPS, piekframetime, totale machinecycli of SNES Mini-metingen. De eigenlijke spellogica blijft iedere oorspronkelijke tick draaien. De release-ROM meet 490.307 bytes inclusief assetdirectory en code.
- M19 vermeldt 48 geselecteerde suites / 648.485 historische gevallen; die zijn **niet opnieuw gevalideerd**. De optionele oude `validate_player_reaction.py` kon hier niet herhalen: de compacte overdracht bevat `captures/ai-lob-action-001/before0000-workram.bin` niet. Voor een herhaling is de bijbehorende originele fixture nodig, niet een andere seed onder dezelfde naam.

## Hervatten

1. **Neutraal:** localiseer op update 6.857 de eigenaar van toestand 1 / dispatcher `557c → dd90` in de C-roster. Neem de echte call- en wachtroute van die actor op, inclusief eigen registers; niet de registers van de gelijktijdige slachtoffer- of CDF0-task. Modelleer zijn eerste echte yield/continuation en breid daarna uit. Zet het slachtoffer niet direct op `14ba8` om langs de grens te komen.
2. **Menselijke actie rechts:** gebruik `captures/native-m19-boundaries/held8-at-boundary-*`, actor `4125c8`. `14c0c` roept `14c18` aan; bij `14c26` selecteert de byte 2 in de relatieve WORD-tabel van `14c3e` routine `15dc4`. Zorg voor het werkelijke retouradres `14c10` en observeer `15eb4` (wait), balhoogte en -bezit, geluid `7f/89/74`, aparte lichaam-/schaduwprojectie, `16042 → RTS`. Vergelijk eerst originele instructies/C, dan BLua32, dan integreer beide aan de echte taak- en invoergrens. Nog geen bewezen oorspronkelijke natuurlijke match voor deze actie.
3. Breng de al gereconstrueerde gewone init-/scheduler-/roster-, input- en balpaden uit de C-referentie over zodat de cart zulke routes ook vanuit spelstart bereikt. Voeg zelfstandige ROM-table extractie, videolagen, palette-tasks en audio/muziekroute per echte eigenaar toe; vervang de vaste camera en de demonstratiestem niet door gegokte dynamiek. Houd de [volledige voltooiingscriteria](powergoal-port.md#completion-gates--all-remain-in-scope) open.
