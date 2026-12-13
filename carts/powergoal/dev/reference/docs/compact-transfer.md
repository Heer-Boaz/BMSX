> **Historisch transportformaat.** Dit document beschrijft de eerdere volledige
> overdracht met alle afgeleide data. De huidige gebruikersafspraak is het kleine,
> reproduceerbare bronpakket: zie [source-package.md](source-package.md) en
> [rebuild-from-rom.md](rebuild-from-rom.md). Gebruik daarvoor geen solid-transfer-
> hercompressie van de volledige werkboom.

# Compacte, volledige overdracht

De compacte ZIP bewaart de volledige inhoud van de normale project-ZIP. Ook de
originele ROM, alle RAM-/video-opnamen, afgebroken historische capturepogingen,
audio, beelden, code, assembly en bestaande bewijsrapporten blijven aanwezig.
Exact gelijke bestanden delen alleen opslag tijdens het transport. Na herstel
zijn het weer afzonderlijke bestanden met hun oorspronkelijke inhoud en paden.

Deze vorm vermindert de overdrachtsgrootte zonder opnamen te selecteren of
bewijs achteraf opnieuw te genereren. Zij verandert geen spelcode of resultaat
van een oorspronkelijke instructievergelijking. De actuele verpakte omvang en
pakketcontrole staan in de bijbehorende externe JSON-receipts; historische
metingen hieronder gelden uitsluitend voor de bewaarde M13-baseline.

**M16-controlebereik:** de gebruiker vraagt gerichte controles en geen nieuwe
schone installatie of volledige verse archiefherstelproef. Deze versie
controleert de actuele bron-/capturemanifesten, alle bron-ZIP-inhoud tijdens
het verpakken, elke PNG-transformatie en de definitieve ZIP-CRC. De aparte
`powergoal-pakketcontrole.json` vermeldt dit bereik. De geslaagde volledige
M14-herstelproef staat ongewijzigd in `reference/transfer-m14/`; zij wordt
niet als een nieuwe M16-proef voorgesteld.

**Noodzakelijk herstel bij de start van M16:** de tijdelijke werkmap was leeg.
De opgeslagen M15-ZIP is daarom daadwerkelijk hersteld; alle 38.845 bestanden
kwamen met hun oorspronkelijke hashes terug. Zie
[reference/transfer-m15/workspace-restoration.json](../reference/transfer-m15/workspace-restoration.json).
Dit startupherstel is afzonderlijk van de actuele verpakkingschecks. Een nieuwe
volledige installatie of schone herstelproef van de eind-M16-ZIP is niet uitgevoerd.


## Hervatten in een nieuwe conversatie

Pak de compacte ZIP uit en begin met `LEES-EERST.md`. De map `readable/` bevat
direct leesbare, ongewijzigde kopieën van `CONTINUE-HERE.md`, `HANDOFF.json`, de
C-code, documentatie, scripts en de oorspronkelijke assembly met haar kaarten.
Voor daadwerkelijk verder werken herstel je eerst de volledige projectmap:

```sh
python3 restore.py --output powergoal-pilot --receipt herstel.json
```

De uitvoermap mag nog niet bestaan. Python 3.10 of nieuwer met de gebruikelijke
standaardmodule `lzma` is voldoende: het herstel gebruikt geen pip-pakketten,
netwerk, MAME, Node, compiler of oud werkpad. Het programma meldt voortgang,
controleert ieder teruggezet bestand en maakt de definitieve uitvoermap pas
zichtbaar nadat alle controles slagen. Bij een fout ruimt het zijn tijdelijke
projectmap op. De herstelreceipt blijft buiten de projectmap, zodat de
oorspronkelijke `FILES.sha256` geldig blijft.

Lees daarna de **herstelde** `powergoal-pilot/CONTINUE-HERE.md` en
`powergoal-pilot/HANDOFF.json`. De leesmap in de compacte verpakking is geen
zelfstandige werkboom: grote assets en captures zitten in de gezamenlijke
payload. Alle relatieve projectlinks zijn bedoeld voor de volledig herstelde
boom. De eerdere chat is geen afhankelijkheid van de overdracht.

Na herstel kan `bash scripts/install_requirements.sh --prefix ../powergoal-tools`
ook de volledige gereedschapsomgeving opnieuw opbouwen. De vastgelegde
volledige route ondersteunt Debian 13 op x86-64, ook onder WSL. De officiële
URL's en checksums staan in `reference/tools/requirements-*.json` en zijn ook
in de directe leesmap beschikbaar. Ontbreekt Python voor het eerste herstel,
dan kan de shell-bootstrap vanuit `readable/scripts/` de basisvereisten
inrichten; zie `docs/installation.md`. De grote externe distributies worden
opnieuw gedownload of uit een gecontroleerde cache gehaald en vergroten deze
onderzoeks-ZIP niet.

De benodigde vrije schijfruimte volgt uit
`transfer.json → original.uncompressed_bytes`, naast de uitgepakte overdracht.
Herstel maakt geen tweede ongecomprimeerde kopie van de hele boom: de tijdelijke
map wordt aan het einde hernoemd. De LZMA-dictionary is 64 MiB; tijdelijke
bestandsbuffers en de hashinventaris vragen daarnaast werkgeheugen.

## Inhoud van de compacte ZIP

| Bestand of map | Functie |
| --- | --- |
| `LEES-EERST.md` | Eén herstelopdracht, actuele bestands-/byteaantallen en startinstructies. |
| `restore.py` | De zelfstandige hersteltool, gekopieerd uit `tools/restore_compact.py`. |
| `compact_deflate.py` | Exact omkeerbare opslag van oorspronkelijke PNG-DEFLATE-bits. |
| `transfer.json` | SHA-256 van bron-ZIP en payload; volledige inventaris van oorspronkelijke paden, lengtes, inhoudhashes, modi en tijden. |
| `readable/` | Direct leesbare oorspronkelijke context, code, documentatie en assembly; ook opgenomen in de volledige payload. |
| `payload.tar.xz` | Eén gezamenlijk gecomprimeerde stroom met de volledige projectinhoud. |

`payload.tar.xz` is een transportcontainer met specifieke opslagrecords. Pak
die interne TAR niet rechtstreeks met een algemeen archiefprogramma uit: voor
sommige PNG's bevat zij de omkeerbare bitrepresentatie, en de hersteltool voert
de vereiste controles en omzetting uit.

### Wat exact wordt behouden

Elk bestand krijgt na herstel dezelfde relatieve naam, lengte en SHA-256 als
in de normale bron-ZIP. Dit omvat de originele `FILES.sha256` zelf, de bestaande
capture-inventarissen, ROM-ZIP, PNG's, gzip-logs en bewijsrapporten. TAR-hardlinks
representeren tijdens transport exact gelijke bestanden; de hersteltool schrijft
gewone onafhankelijke bestanden, zodat een latere wijziging aan één bestand
geen andere kopie verandert. De oorspronkelijke permissiebits en opgenomen
bestandsdatums worden teruggezet.

De **containerbytes van de grote buitenste bron-ZIP** worden niet nagebouwd.
Haar SHA-256 is als herkomst opgeslagen; haar volledige bestandsinhoud wordt
wel exact hersteld. Dit onderscheid verandert niets aan een bestandsmanifest
of oorspronkelijk bewijsrapport in het project.

### Compressie die daadwerkelijk wordt gebruikt

Alle bestanden delen één LZMA2-stroom met een dictionary van 64 MiB. Een globale
SHA-256-index verwijst exacte kopieën naar het eerder opgeslagen bestand. Dit
werkt ook voor toekomstige capturemappen: er zijn geen uitzonderingslijsten
per actie, milestone of opname. Nieuwe camera-/video-RAM, volledige interval-
captures en hun `run.json`-inventarissen gaan automatisch mee zodra zij in de
normale bron-ZIP staan.

Voor unieke PNG's van minstens 2.048 bytes schrijft de packer de oorspronkelijke
DEFLATE-Huffmanheaders en tokenkolommen uit. De hersteltool bouwt daaruit precies
de oorspronkelijke bits, met dezelfde extra bits, padding, IDAT-grenzen, CRC's
en overige PNG-chunks. Zij vraagt zlib niet om een afbeelding opnieuw te
comprimeren en is daarom niet afhankelijk van een identieke zlib-encoder of
Pillow-versie. De packer verifieert iedere transformatie onmiddellijk met een
bytevergelijking. De hersteller verifieert opnieuw de originele inhoudhash.

Gzip-logs en de ROM-ZIP blijven als oorspronkelijke bytes in de solid stroom.
De gemeten omkeerbare DEFLATE-kolommen maakten de grote gziplog juist groter;
die variant wordt daarom niet gebruikt. Ook een extra XOR-delta tussen
opeenvolgende RAM-dumps bleek bij de volledige M13-baseline groter dan gewone
gezamenlijke compressie en is weggelaten.

## Metingen op de bewaarde M13-baseline

Deze metingen komen van daadwerkelijke voltooide compressieruns op dezelfde
bevroren bron-ZIP, met SHA-256
`8843fe57ae93357c847f3f10bc8372833dffa062804f12d02bb6c9d407119f89`.
De baseline heeft 25.487 bestanden met samen 1.853.842.759 ongecomprimeerde bytes.
Zij wordt buiten de werkboom bewaard en blijft onderscheiden van de later
uitgebreide verpakkingen.

| Gemeten variant | Bytes | Betekenis |
| --- | ---: | --- |
| Normale M13-ZIP | 406.855.500 | Elke ZIP-entry afzonderlijk gecomprimeerd. |
| Solid TAR.XZ + exacte deduplicatie | 152.116.940 | Volledige payload; 12.158 exacte kopieën delen opslag. |
| Dezelfde payload met extra RAM-XOR-delta's | 152.736.640 | 8.031 delta's; geen winst, dus niet gekozen. |
| Volledige productie-payload met exacte PNG-kolommen | 139.900.932 | Alle 25.487 bestanden; 1.597 PNG-transformaties. |
| Complete compacte proef-ZIP, inclusief bootstrap en leesmap | 145.417.949 | 64,258% kleiner dan de normale M13-ZIP; 698 bestanden direct leesbaar. |
| Zes oorspronkelijke AI-atlas-PNG's samen | 27.304.103 | Alleen deze zes bestanden, geen volledige projectmeting. |
| Die zes PNG's als gezamenlijke exacte DEFLATE-kolommen + XZ | 17.574.540 | Ieder oorspronkelijk PNG-bestand is bytegetrouw teruggebouwd. |
| Oorspronkelijke grote gziplog | 30.659.628 | `captures/audio-attract-002/writes.csv.gz`. |
| Die gziplog met DEFLATE-kolommen + XZ | 32.830.688 | Groter; gzip wordt ongewijzigd opgeslagen. |

De losse payloadmetingen zijn geen complete ZIP-groottes: een bruikbare compacte
ZIP bevat ook bootstrap, inventaris en de direct leesbare kopieën. De definitieve
compacte ZIP en haar herstelreceipt geven de werkelijk geleverde omvang. Er
wordt geen grens van 50 MB geclaimd op basis van gedeeltelijke metingen.

De volledige compacte M13-proef-ZIP heeft SHA-256
`368286ecd0425ac966349a9a9b92d3cf054fed14501dc0e0b3f2dd0731f2da4a`.
Dit is een historische baselinevergelijking. De later toegevoegde M14-camera-/
resultaatopnamen en M15-keeper-/veldactieopnamen blijven eveneens volledig
behouden. Elke finale ZIP krijgt haar eigen gemeten omvang en hash.

De volledige M13-proef is daarna werkelijk schoon hersteld en gecontroleerd,
met exitstatus 0. Alle 25.487 teruggezette bestanden zijn opnieuw rechtstreeks
met de normale bron-ZIP vergeleken: nul ontbrekende of afwijkende bestanden.
Het terugzetten duurde 44,318 seconden; de volledige gecombineerde controle
73,561 seconden. Ook alle 698 direct leesbare kopieën bleken bytegelijk.
De gewone handoffchecker controleerde 47 oorspronkelijke opname-inventarissen
met 13.051 leafhashes en afzonderlijk acht native fixtures met 29 hashes.
Daarna slaagden de echte nieuwe native bouw, 789 HTTP-verzoeken, 21 geleverde
PNG-assets, de audiobron en vijf resetmodi. Beide bewaarde M13-tijdlijnen en
de werkelijk uitgevoerde geregistreerde skip tot de tweede aftrap kwamen
overeen met hun oorspronkelijke M13-rapporten. Dit zijn historische
transport-/herstelresultaten, geen nieuwe M14-gameplaytelling.

## Een nieuwe compacte overdracht maken

Maak eerst volgens [handoff.md](handoff.md) de normale volledige ZIP na de
inhoudsfreeze. De compacte packer leest alleen die bevroren ZIP en controleert
haar oorspronkelijke bestandsmanifest. Daardoor kunnen geen nog veranderende
werkbestanden ongemerkt in het pakket belanden.

Vanuit de projectmap:

```sh
python3 tools/package_compact.py \
  --archive ../deliverables/powergoal-pilot-full.zip \
  --out ../deliverables/powergoal-pilot.zip \
  --receipt ../deliverables/powergoal-compact-package.json \
  --work-dir ../compact-transfer-work
```

Alle uitvoer-/cachepaden moeten buiten de projectmap staan. De bron-ZIP wordt
nooit overschreven. De packer schrijft eerst een tijdelijke ZIP, controleert
de ZIP-CRC's en vervangt daarna het doelbestand. `--plain` is beschikbaar om de
eenvoudige solid variant zonder PNG-transformatie werkelijk te vergelijken.
De optionele werkmap bewaart geverifieerde PNG-bitrepresentaties onder de hash
van de codec en oorspronkelijke PNG; dit verandert geen originele bestanden.

De packerreceipt bewijst dat de verpakking is gemaakt en gecontroleerd. Zij
claimt geen schone herstelloop. Voor deze M16-voortzetting is deze aanvullende stap expliciet
niet herhaald. Wanneer later een nieuwe volledige herstelproef nodig is,
kan dat met:

```sh
python3 scripts/validate_compact_transfer.py \
  --archive ../deliverables/powergoal-pilot.zip \
  --source-archive ../deliverables/powergoal-pilot-full.zip \
  --smoke \
  --out ../deliverables/powergoal-herstelcontrole.json
```

De validator pakt de compacte ZIP uit in een nieuwe tijdelijke map, controleert
bootstrap/payload, draait de geleverde hersteltool met Python-sitepackages uit,
vergelijkt **alle herstelde bestanden opnieuw met de normale bron-ZIP** en voert
de meegeleverde `scripts/check_handoff.py` werkelijk uit. `--smoke` vraagt ook
de bestaande native bouw-/HTTP-/asset-/resetcontroles; daarvoor gelden de
ontwikkeldependencies uit [handoff.md](handoff.md). De validator gebruikt voor
herstel en smoke geen oude projectwerkmap. `--keep-restored` kan de gecontroleerde
boom op een nieuw buiten-projectpad bewaren.

`check_handoff.py --archive` blijft bedoeld voor de **normale volledige ZIP**.
Dat commando leest de compacte transportvorm niet rechtstreeks. Gebruik voor
compact de bovenstaande validator, of eerst `restore.py` en daarna vanuit de
herstelde map `python3 scripts/check_handoff.py --smoke`.

## Bewijsgrenzen van de transportcontrole

De codeccontrole gebruikt 80 onafhankelijk met zlib geproduceerde ruwe DEFLATE-
stromen: lege en repeterende invoer, alle bytewaarden, pseudowillekeurige data,
vier compressieniveaus en vijf strategieën. Opgeslagen, vaste en dynamische
Huffmanblokken zijn daadwerkelijk aanwezig. De test vraagt exact dezelfde
gecomprimeerde bytes terug en controleert ook de oorspronkelijke uitgepakte
inhoud. Ongeldige opslagrecords worden geweigerd. De echte PNG's en de volledige
projectinhoud worden daarnaast bij packen en bij schoon herstellen gecontroleerd.

De historische volledige controles bewijzen hun eigen overdracht en expliciet
uitgevoerde native smoke. M16 beperkt zich tot de hierboven benoemde actuele
pakket- en manifestcontroles.
Zij voeren de oorspronkelijke MC68020-instructiesuites niet opnieuw uit en
maken geen nieuwe oorspronkelijke MAME-captures. De bestaande bewijsrapporten
blijven herkenbaar en bytegelijk bewaard; hun bronbindingen worden door de
gewone handoffchecker gecontroleerd.
