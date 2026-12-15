# Power Goal — overdracht, 5 december 2026

**Stand: speelbare één-tegen-de-computerwedstrijd.** De gewone cartridge start bij de aftrap van twee elftallen, niet bij een opgeslagen animatie. Je valt naar rechts aan. Bovenin staan de stand, de resterende tijd en de spelhervatting; de gele driehoek is jouw speler. Het kaartje rechtsonder laat ook de spelers buiten beeld zien.

| Invoer | Tijdens de wedstrijd |
|---|---|
| Pijlen / D-pad | Lopen en richten; de bediening volgt de speler in balbezit of een veldspeler bij de bal. |
| X / pad A | Met bal: kort of geladen schot. Zonder bal: grondtackle. |
| C / pad B | Richtingspass; langer vasthouden geeft meer afstand. |
| Met de bal in de handen van je keeper | Pijlen richten; X / pad A gooit, C / pad B trapt uit. De keeper wacht eerst voordat hij een uitworp accepteert; de bal komt pas tijdens de beweging los. |
| A of B bij eigen spelhervatting | Bal weer in het spel brengen. |
| Start (rechter Alt) na de eindstand | Nieuwe wedstrijd met 0–0 en een volle klok. Geen scenariokiezer. |

De opstelling, de twee teams (ROM-IDs 2 en 27), bal, klok en stand worden door de cart zelf aangelegd. Alleen de begincalibratie van deze opstelling (attributen en het kleurpalet) komt uit M19; de posities komen uit ROM-formaties. Noch het verloop van een aanval noch de uitslag is opgenomen. De speelbare wedstrijd is **niet** de voltooide 2.5O-reconstructie: o.a. regels/AI, luchtacties, bijzondere keeperstanden en standaardsituaties, toernooi, stadionmixer en muziek zijn niet volledig geport. Zie [wedstrijdcontract](powergoal-port.md#playable-single-match) en [metingen van de huidige build](measurements/2026-12-05-keeper.md).

## Actuele hervatting

1. Bouw de privé-assets uit de gecontroleerde regio's met `npm run test:exec -- .bmsx/powergoal/tools/bin/python carts/powergoal/dev/tools/prepare_cart.py`; de ROM en regio's blijven lokaal. De BIOS komt uit de **huidige** checkout. Bouw met `npm run build:toolchain:cart -- powergoal`. Speel `dist/powergoal.rom`. In deze worktree: `npm run run:libretro-host:wsl:sdl -- ./dist/powergoal.rom` (zonder invoerscript).
2. De snelle balaanname (`2aa74 → 168d6 → 16994`) en de voor-/achterwaartse val (`16ab2/16b66`) draaien nu in de wedstrijd. Laat de bediening bij de aftrap los: de blauwe ontvanger neemt de pass aan, een verdediger tackelt hem, hij landt en staat weer op. Met richting én een actieknop op het moment van aannemen kun je de aanname overslaan. De recente [meetbon](measurements/2026-12-05-reception.md) koppelt dit aan drie nieuwe MAME-opnamen, de C-code en de gasttests.
3. Beide keepers spelen hun eigen slot: kiezen voor lopen, springen of duiken, vangen of afweren op contact, opstaan en weer uitspelen. Een losse bal gaat verder met zijn eigen richting en snelheid. In de release is `keeper_frames.json` een vangbal met hervatting, `parry_frames.json` een afwering over de achterlijn en corner, `match_frames.json` een doelpunt langs de keeper. Speel zonder invoer tot je eigen keeper vangt: in `keeper_control_frames.json` richt P1 en trapt met C de bal terug het veld in. Dit zijn gespeelde aanvallen, geen in het spel geladen traces.
4. **36/36** gasttests via CLI én een afzonderlijke Studio-build. Vijf integraties starten bij de normale aftrap. De actuele [meetbon](measurements/2026-12-05-keeper.md) bevat de originele keeperopnamen, de vergelijking frame voor frame van een uitworp, de gamebeelden op TS en WSL-libretro en de exacte kosten. De neutrale wedstrijd eindigt bij deze build in 0–0 en Start zet stand en klok terug.
5. **Volgende speelbare omzetting: neem de corner na de afwering als vertrekpunt.** De bal gaat al over de achterlijn en P1 krijgt terecht de corner; de nemer en de uitvoering gebruiken nog de verkorte spelhervatting. Volg het originele wedstrijdslot `557c → d160`, de callback van de nemer bij `e810`, de taken `e438/1091a` (o.a. de richtaanwijzer, ook gebruikt door de keeper) en de uittrap-/balroutines via `recovered_restart.c`. De [originele corner is vastgelegd](measurements/2026-12-05-corner-origin.md): 301 beurten van de nemer; op beurt 265, de dertigste tekening van de trap, verlaat de bal zijn voet. Begin met deze opname en vergelijk de nadering, richting en balvrijgave; volg daarna de eerste aanname afzonderlijk. Houd de veldspelers en hun ontvangende slots echt actief waar de originele scheduler dat doet. Werk daarna door aan indirecte tackles, fouls, speciale schoten en de overige bereikbare routes, presentatie, toernooi en muziek.
6. De eerdere M19-grenzen `dd90` en `15cce` blijven open (details onderaan). Een score, gewonnen wedstrijd of goede animatietest bewijst de overige routes niet.

---

## Archief: twee geïsoleerde actorproeven (vóór de wedstrijdbuild)

De vorige cartridge begon bij het slachtoffer en kon met Rechts + Start overschakelen naar de bijzondere bezitsactie. De oorspronkelijke slot- en rekenbewijzen blijven als regressietests bestaan; dit is **niet** meer de bediening of standaardingang. Onderstaande metingen en hervatpunten beschrijven die eerdere build.

## Invoer, bronstand en scheiding

- Werk in de bestaande repository, branch `cart/powergoal`. De engine, BIOS en cartlib volgen master: geen submodule, vastgezet versienummer of vendored BIOS. Haal master op vóór de volgende integratie, inspecteer de wijzigingen, integreer relevante veranderingen en bouw opnieuw. Behoud apart werk in andere worktrees.
- De ongemodificeerde M19-overdracht is lokaal vastgelegd in `8ccf5d5fd`: alle 2.190 pakketbestanden, inclusief de oorspronkelijke assembly/evidence en 58 geselecteerde captures. De bronbundelcontrole vóór wijziging van de C-referentie verifieerde 2.189 hashes en 194 broninputs. `FILES.sha256` blijft de **M19**-bon; geen hashes of historische stopgevallen herschrijven om nieuw werk groen te maken.
- De aangeleverde ROM-audit verifieerde de lengte/CRC32/SHA1 van de 20 chips voor zeven regio's. Zip-, program-, seed-, export- en beeldhashes en testbasis staan in de [eerste meetbon](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/powergoal/_ignore/plans/measurements/2026-12-05-victim.json) en de [huidige meetbon](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/powergoal/_ignore/plans/measurements/2026-12-05-possession.json). Geen ROM, originele chipdumps, afgeleide beeld-/geluidsbestanden of oude previewatlassen in de gebouwde bronboom opnemen. De lokale `dev/generated` wordt uit de eigen ROM gemaakt. De relatieve koppeling `res/generated` stelt alleen die media beschikbaar aan de cartbuild; plannen en onderzoek blijven onder `dev`. Historische M19-captures zijn bewijsmateriaal, geen vrijbrief om de ROM te publiceren.
- De CLI kon eerder een bij de cart verpakte suite niet vinden: de asset heeft projectpad `tests/…` en het argument begint met `carts/powergoal/…`. Bronlookup is op de eigenaar gecorrigeerd (`930a2ee40`); zowel deze cart als het externe `tests/carts/emptycart/bios_runtime_assert.lua` zijn uitgevoerd.

## Vanaf een schone worktree

Installeer eerst de gewone repository-dependencies (hier met Node 22). Werk vanuit de root. Pas alleen het ROM-pad aan. De referentie komt uit de repository, niet telkens uit een nieuwe uitvoermap/zip.

```sh
ref="$PWD/carts/powergoal/dev/reference"
tools="$PWD/carts/powergoal/dev/tools"
out="$PWD/.bmsx/powergoal"
mkdir -p "$out"
uv venv --python 3.11 "$out/tools"
uv pip install --python "$out/tools/bin/python" --require-hashes -r "$ref/requirements-analysis.lock.txt"
py="$out/tools/bin/python"
uv pip install --python "$py" -e tools/arcade -e tools/taito_football
npm run test:exec -- env PYTHONPATH="$ref" "$py" -m powergoal extract /mnt/c/Users/boazp/Downloads/pwrgoal.zip --out "$ref/build/pwrgoal" --regions-only
make -C "$ref" preview
npm run test:exec -- "$py" "$tools/prepare_cart.py"
npm run test:exec -- "$py" "$tools/check_roster.py"
npm run test:exec -- "$py" "$tools/victim_oracle.py" --output "$out/victim.json"
npm run test:exec -- "$py" "$tools/special_oracle.py" --output "$out/special.json"
npm run build:toolchain:bios -- --debug
npm run build:toolchain:cart -- powergoal --debug
npm run build:product:node-headless-tooling -- --debug
player=dist/host_headless_tooling.debug.js
npm run test:exec -- node "$player" --debug --test carts/powergoal/tests/reaction_assert.lua powergoal
npm run test:exec -- node "$player" --debug --test carts/powergoal/tests/possession_assert.lua powergoal
npm run test:exec -- node "$player" --debug --test carts/powergoal/tests/boot_assert.lua powergoal
npm run test:exec -- node "$player" --debug --cpu-profile --input-timeline carts/powergoal/tests/victim_frames.json --capture-dir "$out/frames" powergoal
npm run test:exec -- node "$player" --debug --cpu-profile --input-timeline carts/powergoal/tests/held8_frames.json --capture-dir "$out/held8-frames" powergoal
```

Normale release: `npm run build:toolchain:bios` en `npm run build:toolchain:cart -- powergoal`. Start de gewone player met de bijbehorende uit die worktree gebouwde BIOS. Vanuit Studio kan **powergoal** gewoon gebouwd worden. Scenario Lab ontdekt drie suites en negen named cases. Voor rechtstreeks in Codex geregistreerde Studio-tools: start de server vanuit **dezelfde worktree** (`npm run serve:dist`), dan `npm run codex:studio -- -- resume <thread-id>`. De MCP kan ook zonder herstart vanuit een lopende sessie via een lokale client worden aangeroepen. Gebruik de ingebouwde workspace-admission; sla geen token op.

## Uitgevoerd en grenzen van het bewijs

- Vóór uitbreiding reproduceerde de C-roster beide M19-routes vanuit de bestaande C-demo-init bij neutraal en rechts: de vier volledige 128-KiB checkpoints van de laatste geslaagde en de eerste afgebroken poging waren bytegelijk. Dit is geen resetvergelijking met de oorspronkelijke automaat.
- De echte 68020-instructies vanaf `1693e` draaien met een vastgelegde aanvangs-RAM, bekend actor-/globaaladres, onafhankelijke synthetische registers en scratchstack. Het oracle ondersteunt twee expliciete snedes. (1) Op de renderhelpergrens vergelijkt het iedere interval de gehele 128 KiB met C, plus geordende release-, geluid-, body- en shadowverzoeken en wachten/JMP. (2) De originele projectie en renderhelpers draaien door tot de twee F3-sprite-submissions. Daarbij worden 30 zichtbare velden in dezelfde volgorde vergeleken met de daadwerkelijk draaiende BLua32-code (cumulatieve fingerprints per 16 intervallen en bij het einde). Sound enqueue en scheduler yield zijn waarnemingsgrenzen; de rest van de machine is hier niet geëmuleerd. Geen natuurlijke MAME-opname voor deze drie gevallen geclaimd.
- Neutraal: **193 waits + JMP**. Gecontroleerde varianten: 73 en 74 waits + ieder een JMP. In totaal **343** vergeleken intervallen, niet 686 door twee snedes dubbel te tellen. De eerste liggende interval is 38, de eerste opsta-interval 159, de sprong naar `14ba8` interval 194. De hoge onbekende helft van D6 wordt in het oracle uitgedaagd en niet tot natuurlijk bekende invoer verklaard.
- Ook de menselijke route is origineel uitgevoerd: de selector leest een gesigneerd WORD op `14c3e + D0.w*2`, de ene oorspronkelijke BSR-frame met retouradres `14c10` blijft de **42 waits** bestaan en de terminale RTS popt hem. Twee maal 43 intervallen met per interval de hele RAM en geordende C-effecten op render-entry; daarnaast 34 velden op de BLua32/submissiongrens. Commando's `7f,89` op interval 1, `74` op 34. De tweede invoer laat op resume 7 het bezitsbit los: de bal stopt met het volgen van de speler, de actor telt en tekent door. Geen natuurlijke MAME-opname van deze bijzondere actie geclaimd.
- De C-roster voltooit neutraal **6.856 updates**; poging 6.857 stopt in component 4 op `0xdd90`, actor `412ec8`. Het slachtoffer is hier nog **niet** klaar: de andere taak komt volgens de scheduler eerst. Met rechts vast voltooit de rooster **13.222 updates** (91 verder dan M19); poging 13.223 bereikt op actor `4125c8` selector 1, nu op de feitelijke entry `0x15cce`, component 1. De laatst voltooide toestand en de eerste afgebroken poging zijn te regenereren via `check_roster.py --output <nieuwe-map>`. De oorspronkelijke M19-checkpoints zijn niet overschreven.
- Alle **negen** CLI- én Studio Scenario Lab-cases groen. Twee boot/input-tests kiezen echt met toetsen, observeren de fysieke APU-active-mask (ook de twee gelijktijdige starts plus de overlappende landingsstem) en bereiken elk hun eigen caller. De Studio authoring-runtime werd apart gepauzeerd en drie videoframes gestapt via de gewone loopback-MCP. De gewone player draaide beide tijdlijnen: vier beelden per scenario, **alle acht debug/release-PNG's bytegelijk**. Dit is geen pixelvergelijking met een originele wedstrijd en geen vergelijking van de uiteindelijke geluidsgolf.
- De gebruiker zag de eerste cartridge ook zelf draaien via de Libretro-core met de Custom WSL-host. Dit is een afzonderlijke gebruikersobservatie, niet een door ons gemeten native test, paritytest of bevestiging van het latere tweede scenario op dat platform. Er is geen SNES Mini- of browserbenchmark gedraaid.
- Eerste gematchte meting: bij dezelfde 200 presentaties, inclusief BIOS-boot, scheelde het vasthouden van ongewijzigde tekencommando's **2.020.351 → 767.851 guest-instructies** en **8.553.966 → 3.407.353 geschatte opcode-basiscycli**, met vier bytegelijke PNG's. In de huidige tweescenario-build kosten boot + 200 slachtofferpresentaties 772.549 instructies / 3.444.067 basiscycli; boot + in totaal 250 presentaties inclusief tweede actie 1.191.263 / 5.387.545. De huidige release-ROM is 866.289 bytes. Dit zijn géén host-FPS, piekframetime, totale machinecycli of SNES Mini-metingen.
- M19 vermeldt 48 geselecteerde suites / 648.485 historische gevallen; die zijn **niet opnieuw gevalideerd**. De optionele oude `validate_player_reaction.py` kon hier niet herhalen: de compacte overdracht bevat `captures/ai-lob-action-001/before0000-workram.bin` niet. Voor een herhaling is de bijbehorende originele fixture nodig, niet een andere seed onder dezelfde naam.

## Hervatten

1. **Neutraal, `dd90`:** start vanuit de nieuwe native grens met actor `412ec8`, niet vanuit de registers van het slachtoffer of van CDF0. De echte opening is `dd90 JSR 1fbe` (RNG), dan vormt D7 een render-/taakwoord uit de uitkomst en de actor; `dda2` leest via een geheugenindirect teamadres. Volg vanaf `ddda` de werkelijk gekozen `10a8c / e1a0 / (A4)`-route tot de eerste echte wacht of terugkeer en daarna de volledige handler. Forceer geen ready-/announcement-gate.
2. **Menselijke selectie 1, `15cce`:** regenereer `held8-at-boundary.bin` (poging 13.223). De externe grens ligt **na** het lezen en wissen van de selector. Bij een geïsoleerde start vanaf `15cce` dus niet nogmaals `14c26` uitvoeren met de al gewiste byte. Het is opnieuw een menselijke BSR met caller `14c10`. Het origineel zet nu actor+9a op **48**, gebruikt A1=`15d94`, A3=`15cc6`, A4=`15d8a`; kopieer niet de hoogte- en balintegratie van `15dc4`. Houd de derde relatieve bestemming `15f10` en de aparte AI-callers eveneens open.
3. Breng de al gereconstrueerde gewone init-/scheduler-/roster-, input- en balpaden uit de C-referentie over zodat de cart zulke routes ook vanuit spelstart bereikt. Voeg zelfstandige ROM-table extractie, videolagen, palette-tasks en audio/muziekroute per echte eigenaar toe; vervang de vaste camera en de demonstratiestemmen niet door gegokte dynamiek. Houd de [volledige voltooiingscriteria](powergoal-port.md#completion-gates--all-remain-in-scope) open.
