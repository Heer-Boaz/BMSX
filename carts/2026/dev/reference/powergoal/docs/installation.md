# De ontwikkel- en analyseomgeving opnieuw installeren

Het pakket bevat een zelfstandig installatiescript dat de vastgelegde
gereedschappen uit hun officiële distributiekanalen downloadt, hun lengte en
SHA-256 controleert en ze buiten de projectboom installeert. Er is geen Git,
GitHub-account of GitHub-CLI nodig. De grote externe programma's hoeven daardoor
niet in de project-ZIP mee te reizen.

## Eén opdracht voor de volledige omgeving

De volledige vastgelegde omgeving ondersteunt **Debian 13 op x86_64**, ook
Debian 13 onder Windows/WSL. De exacte MAME-binary heeft de Debian 13-runtime
nodig; het script behandelt een andere Linux-distributie niet stilzwijgend als
compatibel. De beperkte native speelproef kan met een C11-compiler, make en
Python 3.10+ ook op andere Linux-systemen worden gebouwd.

Voer dit uit vanuit de **volledig herstelde** projectmap:

```bash
bash scripts/install_requirements.sh --prefix ../powergoal-tools
. ../powergoal-tools/env.sh
python scripts/check_handoff.py --smoke
python scripts/play_pilot.py --mode team
```

Het eerste commando installeert standaard alle onderstaande gereedschappen.
Het controleert eerst de werkelijk aanwezige basisprogramma's en bibliotheken.
Ontbrekende OS-onderdelen worden via de geconfigureerde, ondertekende APT-bronnen
geïnstalleerd. Daarvoor kan op je eigen computer `sudo` nodig zijn. De exacte
analyseprogramma's worden in `../powergoal-tools` geplaatst, zonder bestaande
systeembinaries te vervangen of de onderzoeksbestanden te veranderen.

De installatie schrijft een machineleesbaar bewijs naar
`../powergoal-tools/installation-receipt.json`. De omgeving geldt in een nieuwe
terminal opnieuw nadat je `env.sh` hebt ingelezen. Bestaande `HOME` en andere
algemene werkmappen worden niet vervangen.

### Als Python nog ontbreekt vóór het herstellen van de ZIP

De compacte ZIP bevat het shellscript rechtstreeks in `readable/scripts/`.
Vanuit de uitgepakte transportmap:

```bash
bash readable/scripts/install_requirements.sh --bootstrap-only
python3 restore.py --output powergoal-pilot --receipt herstel.json
cd powergoal-pilot
bash scripts/install_requirements.sh --prefix ../powergoal-tools
. ../powergoal-tools/env.sh
```

De bootstrap kan Python, venv, certificaten, make, compiler en `dpkg` via APT
installeren wanneer ze ontbreken. De leesmap is alleen context; voer de
volledige toolinstallatie en projectcontroles uit in de herstelde boom.

## Wat wordt geïnstalleerd?

| Onderdeel | Vastgelegde versie | Officiële herkomst en doel |
|---|---|---|
| Python | Basis Python 3.10+ van het OS | Bootstrap en een afzonderlijke virtuele omgeving; actuele interpreterversie wordt in de receipt vastgelegd. |
| C11-compiler en make | OS-pakketten | De native kern en vergelijkingslibraries bouwen. De projectcode vereist C11, geen specifieke private toolchain. |
| Capstone | 5.0.6 | De exacte Linux-wheel van PyPI, met gepinde SHA-256; MC68020-disassembly. |
| Unicorn | 2.1.4 | De exacte Linux-wheel van PyPI, met gepinde SHA-256; oorspronkelijke instructies uitvoeren voor vergelijking. |
| Node.js | 24.22.3 | Officiële distributie van `nodejs.org`; JavaScript-viewer- en clientcontroles. |
| `@napi-rs/canvas` en Linux-binding | 0.1.100 | Twee exacte npm-registrytarballs; werkelijke canvas-/PNG-controles. |
| MAME en mame-data | 0.276, Debian `0.276+dfsg.1-1+deb13u1` | Officiële Debian-distributie; debugger, oorspronkelijke opnamen en disassembly. |
| Vier aanvullende MAME-runtimebibliotheken | Exacte versies in de manifesten | Officiële Debian-archieven, uitgepakt in de afzonderlijke MAME-map. |
| Eclipse Temurin JDK | 25.0.5.1+2 | Officiële Adoptium-release; de Java-runtime voor Ghidra. |
| Ghidra | 12.2 PUBLIC | Officiële NSA/Ghidra-release; bestaand project openen en automatische analyse opnieuw uitvoeren. |

De twee bronmanifesten
[`requirements-tools.json`](../reference/tools/requirements-tools.json) en
[`requirements-mame.json`](../reference/tools/requirements-mame.json) bewaren
de volledige HTTPS-URL's, archiefnamen, byteaantallen, exacte hashes, pakketversies
en uitpaklocaties. De
[Python-hashlock](../requirements-analysis.lock.txt) verhindert ongepinde
wheelvervanging. De oorspronkelijke
[omgevingsmeting](../reference/tools/ENVIRONMENT.json) blijft als historische
herkomst bewaard.

Er is geen `latest`-fallback. Als een vastgelegde distributie ontbreekt of haar
hash afwijkt, stopt het script met de concrete oorzaak. Een gewijzigde toolversie
vereist bewust bijwerken van manifest en bewijs. Beveiligingsupdates van de
algemene Debian-runtimebibliotheken blijven de verantwoordelijkheid van APT;
die bibliotheken zijn geen heimelijk bevroren kopie van het hele besturingssysteem.

## Controle, cache en opnieuw uitvoeren

Vooraf de bronnen en ontbrekende voorwaarden bekijken, zonder iets te wijzigen:

```bash
python3 scripts/install_requirements.py --plan --prefix ../powergoal-tools
```

Het standaardprofiel `full` bevat alle analyseprogramma's. `--profile analysis`
laat alleen Ghidra en Java weg; Python-analyselibraries, Node/canvas en MAME
blijven aanwezig. `--profile native` installeert alleen de voorwaarden voor de
zelfstandige C-speelproef. Volledige reconstructie- en capturewerkzaamheden
gebruiken het standaardprofiel.

Downloads worden standaard in `PREFIX/downloads` gecachet. Met `--cache` kun
je een andere map buiten het project aanwijzen. Iedere bestaande cachefile
wordt opnieuw op exacte lengte en SHA-256 gecontroleerd. Een onderbroken HTTP-
download kan met een geldige Range-respons worden hervat. Foute cachebytes
worden nooit geïnstalleerd. TAR-/ZIP-paden en interne links worden vóór
uitpakken gecontroleerd; de uitgepakte tools blijven binnen de opgegeven prefix.
De geverifieerde Debian-pakketten worden met `dpkg-deb -x` in de eigen MAME-map
uitgepakt; hun pakketinstallatiescripts worden daarmee niet uitgevoerd.

```bash
python3 scripts/install_requirements.py --prefix ../powergoal-tools --offline
python3 scripts/install_requirements.py --prefix ../powergoal-tools --check
```

`--offline` vereist een complete cache en reeds aanwezige OS-voorwaarden.
`--check` voert alleen de werkelijke toolcontroles uit, zonder downloaden of
installeren. `--no-system-packages` verhindert APT/sudo en meldt ontbrekende
basisvoorwaarden. Bestaande geslaagde componentinstallaties blijven behouden;
herhalen haalt geen willekeurig nieuwere versies op.

De Python-installatie gebruikt uitsluitend de twee geverifieerde lokale
wheels, met `--no-index`, `--no-deps` en `--require-hashes`. Voor canvas worden
alleen het JS-pakket en zijn exacte Linux-binding uitgepakt. Deze hebben geen
vereiste aanvullende runtimepackages of installatiehooks; er draait geen
verborgen npm-installatiescript.

## Wat de installatiecontrole daadwerkelijk bewijst

De afsluitende controle compileert en voert een C11-programma uit, bouwt alle
huidige C-kernmodules als een private library en laat de native aftrap via de
publieke API werkelijk 40 updates uitvoeren. In de analyseprofielen importeert
zij de exacte Python-libraries, voert een MC68020-instructie met Unicorn uit,
decodeert dezelfde instructie met Capstone en rendert met de native canvasbinding
een gecontroleerde RGBA-pixel en een echte PNG. MAME moet starten met versie
0.276 en de `pwrgoal`-driver herkennen. Het volledige profiel start bovendien
de gepinde Java-runtime en Ghidra's headless analyser.

Deze uitkomst wordt met de gebruikte installer-/manifest- en smoke-invoerhashes
vastgelegd. De controle is bewijs dat de gereedschappen beschikbaar en uitvoerbaar
zijn. Zij voert niet alle oorspronkelijke spelvergelijkingen opnieuw uit en
geeft oude spelreceipts geen nieuwe bronversie. De verdere spel-, capture- en
assemblycontroles blijven beschreven in [handoff.md](handoff.md).

De meegeleverde [installatievalidatie](../build/installation-validation.json)
bevat de werkelijke eerste volledige installatie en de daaropvolgende offline
herhaling, inclusief alle subprocessresultaten en bronnen. De eerste run haalde
elf archieven zelf via HTTPS op en gebruikte twee expliciet vermelde,
hashgeverifieerde grote cachearchieven voor Ghidra en Java. De offline herhaling
behield alle bestaande componentinstallaties en wijzigde geen cachefile of
OS-pakket. Vijf afzonderlijke grenscontroles toetsen onveilige TAR-paden,
ontsnappende en geldige interne symlinks en een onjuiste cachehash.

Na een nieuwe volledige installatie kan dezelfde controle worden herhaald met:

```bash
python3 scripts/validate_install_requirements.py \
  --first-receipt ../powergoal-tools/installation-receipt.json \
  --out build/installation-validation.json
```

De ROM wordt niet van internet gedownload: de aangeleverde ROM en alle
onderzoeksgegevens zitten al in de project-ZIP.
