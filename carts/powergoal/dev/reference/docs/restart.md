# Uitbalregel en complete hoekschop

De neutrale M10-teamketen eindigde na 1.938 voltooide updates met
wedstrijdstatus `4`. De oorspronkelijke ROM kiest vanuit die toestand
**een hoekschop**: `0x557c → 0xd160 → 0xd2a8`, gevolgd door de werkelijk
geselecteerde veldspeleractie `0xe810`. M11 vertaalt deze normale regelketen,
de volledige hoekschopactie en de twee daarbij aangemaakte werkertaken.
De actie eindigt bij de echte `JMP 0x14ba8`; de matchtaak en werkertaken
eindigen bij `0xb18`.

De definitieve [validatie](../build/pwrgoal/restart/validation.json) bevat
**28.600 oorspronkelijke-instructiegevallen**, **307 natuurlijke
MAME-intervallen** en een afzonderlijke complete registratie van
**3.513 gebeurtenissen in de oorspronkelijke taakvolgorde**. De
[C-bron](../logic/recovered_restart.c), [publieke interface](../logic/recovered_restart.h)
en [routinekaart](../build/pwrgoal/restart/routine-map.json) bewaren de
bijbehorende adressen, tabellen, bronhashes en expliciete grenzen. De kaart
levert 13 records aan de [assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html),
waarvan zes publieke functies; de drie `begin`-functies zijn native
coroutine-initialisatie zonder een afzonderlijk oorspronkelijk functieblok.

## Waarom deze uitbal een hoekschop is

De bewaarde [M10-native-invoer](../captures/restart-native-m10-boundary/provenance.json)
bevat balvlagwoord `0x2020`, balpositie `X=0x1c01, Y=0x0dce` en vorige eigenaar
`0x412dc8`. Dit is invoer afkomstig uit de eerdere C-host, **geen oorspronkelijke
MAME-capture**. De bijbehorende RAM-bytes en oorspronkelijke broninventaris
staan samen in dezelfde map; de validator is niet afhankelijk van een bestand
buiten het uitgepakte project.

`0xd160` leest twee verschillende bytes van het balvlagwoord. Eerst test het
bits 6 en 5 van de lage byte. Bit 5 van die lage byte bepaalt de vertakking
naar `0xd35e` of de doellijnregel. Vervolgens XORt de code de hoge byte van
bal-X met `0xff` wanneer bit 6 van de **hoge** balvlagbyte staat. Het teken
van dat byte-resultaat kiest `0xd218` of `0xd2a8`. Voor de werkelijke
M10-toestand wordt het `0xd2a8`.

| Stap | Originele code | Gereconstrueerd gedrag |
|---|---|---|
| Matchdispatch | `0x557c`, tabel `0x555c` | Status `4` kiest `0xd160`; andere statusingangen blijven herkenbaar. |
| Uitbal voorbereiden | `0xd160–0xd196` | Bezit loslaten, balbit 3 zetten, originele bal-XY in live `D7` bewaren en zo nodig op de bestaande aankondiging wachten. |
| Regel kiezen | `0xd1ee–0xd218` | Originele bytevlaggen en tekenvergelijking gebruiken. |
| Hoek en team kiezen | `0xd2a8–0xd2f6` | Cornerstatistiek verhogen, pool kiezen en doelpunt `(±0x1bc0, 0x02c0/0x1d40)` bepalen. |
| Speler selecteren | `0x503a`, `0x5070`, `0xd300` | Afstanden voor tien spelers schrijven; alleen de eerste negen als kandidaat selecteren. |
| Callback voorbereiden | `0xd306–0xd338` | Geluid `0x71`, echte wachtduur 30, vervolgens wachten op een niet-bezette speler met hoogte ≤ 0. |
| Overdragen | `0xd338–0xd356` | Pendingbit 0 en actie 5, callback naar speler en aanvraag naar officialtaak `0x24`; daarna `JMP 0xb18`. |

De eerste hoekkeuze eindigt met een echte wachtduur van één tick. De
selectie vergelijkt afstanden unsigned, vereist een positief signed
actorwoord en behoudt bij een gelijke afstand de eerdere kandidaat.
De tiende veldspeler krijgt wel een afstand in `actor+0x86`, maar valt buiten
de negen selectie-iteraties van `0x5070`. Gerichte gevallen toetsen ook een
dichtstbijzijnde tiende speler, gelijke afstanden, negatieve/inactieve
actorwoorden en gewrapte signed coördinaten.

De bestaande speciale effecttak bij `0xd1b6` blijft een expliciete grens.
Zij kan na de oorspronkelijke teller- en RNG-test worden gekozen; de port
voert dan de voorafgaande writes uit en rapporteert dat adres. De
andere uitbalroutes `0xd218` en `0xd35e` blijven eveneens apart. Het
feit dat de normale hoekschop nu voltooit, betekent niet dat al die
andere hervattingen zijn vertaald.

## Werkelijke caller en callbackregistratie

De hoekschop is geen rechtstreeks vanuit de host gekozen animatie.
De matchtaak schrijft pendingbit 0 en actie 5. De geregistreerde
actorcallback `0x168d6` kiest die pendingbit, roept `0x55e0` aan en
dispatcht via actietabel `0x5590` naar `0xe810`. In de natuurlijke
actorcapture staat bij de ingang werkelijk `0x16948` boven op de stack.
Aan het einde springt de actie naar `0x14ba8` en verlaat daarmee die
callbackstack. De host moet de bestaande reset en volgende actordispatch
in dezelfde update uitvoeren.

Beide volledige natuurlijke matchcaptures tonen dat de gekozen speler
vóór `0xb8a` daadwerkelijk `0x168d6` geregistreerd heeft. Na de geaccepteerde
callback is de callbackpointer nul en het taakstatuswoord `0xff01`:

| Capture | Speler | Taak-ID | Origineel taakrecord |
|---|---|---|---|
| `restart-corner-match-001` | `0x412fc8` | `0x15` | `0x40ab76` |
| `restart-corner-match-002` | `0x4132c8` | `0x18` | `0x40b176` |

De oorspronkelijke caller test de carry-uitkomst van `0xb8a` hier niet.
Daarom wordt een mislukte callback niet opnieuw geprobeerd. De C-interface
ontvangt een mask van werkelijk geregistreerde en geaccepteerde taak-ID's;
de aanvraag blijft als geordend event zichtbaar. Officialtaak `0x24` is
geen vrijgavevoorwaarde in `0xe810`. Zolang de host geen oorspronkelijke
officialcallback bezit, rapporteert hij die aanvraag als niet geaccepteerd.
De port verzint geen officialbeweging of wachtvoorwaarde.

## De complete actoractie

`A2` wijst naar de gekozen veldspeler; `A5=0x410000`. De native toestand
bewaart alleen wat de oorspronkelijke uitvoering over yields heen levend
houdt: het naderingsdoel in `D7`, de menselijke knopmodus in `D7.w` en
tijdens de trap de posepointer `A3` plus afteller `D7.w`.

### Benaderen en wachten op de aankondiging

De ingang vraagt de oorspronkelijke aankondiging `+11` of `−11` aan,
afhankelijk van het team. Zij maakt taak 7 met ingang `0xe438` aan, plaatst
de bal op de gekozen hoek, wist balhoogte en snelheid en kiest camera-offset
en richting uit de ROM-tabellen `0xe7f8` en `0xe808`.

De speler loopt naar een punt op afstand 128 achter de bal. Helper
`0x10ace/0x10ada` gebruikt de oorspronkelijke Q14-vectoren, geometrie en
woordbrede remberekening. Ook het opvallende `ADDQ.B` tussen woordbewerkingen
en het door `LSR.W/ADDX.W` overgedragen carry-bit blijven behouden.
De snelheid wordt volgens de oorspronkelijke signed grenzen 16–32 bijgesteld.
Bij afstand ≤ 32 wordt de doelpositie exact geschreven en loopt de actie
zonder extra yield door naar balclaim en het eerste wachtbeeld.

`0x6e5a` schrijft cameraparameters `0/0x100` en cameravlagbit 6. Het is geen
controllerbinding. Na `0x2b22a` bezit de speler de bal; de actie draait zijn
facing in stappen van vier naar de oorspronkelijke hoekrichting en roept
de werkelijke yielding idlehelper `0x15510` aan zolang de aankondiging loopt.
Die helper omvat ook de originele vermoeidheidsteller en tweeposevariant.

### Richten en daadwerkelijk gereed worden

Na het einde van de aankondiging initialiseert `0x108e4` de werkertaak
`0x1091a`: twaalf indicatorpunten, radius nul, en twee tellers gebaseerd op
de oorspronkelijke richttijd gedeeld door twaalf. De actor wacht op de
echte readinessbyte `0x41079d`; de host zet die niet op basis van een zelf
gekozen tijdstip.

AI gebruikt het bestaande `0x30460`-doel en de oorspronkelijke even
richtingshoek. Een menselijke actor gebruikt de knopbits en de
richtingstabel `0xdd5c`. De richting verschuift één byte-eenheid per
update en wordt tot ±31 rond de hoekrichting begrensd. Tijdens het
verplaatsen rond de bal kiest de code `0x10d24`; tijdens stilstand kiest
zij `0x15510`. De originele unsigned borrow bij de actor-timer en de
signed bytevergelijkingen voor het opladen blijven afzonderlijk behouden.

### Trap, release en echte reset

Er bestaan twee ROM-reeksen:

| Tabel | Poses | Draw/yield-intervallen | Release op draw |
|---|---:|---:|---:|
| `0xe3be` | 11 | 65 | 30 |
| `0xe3ec` | 10 | 59 | 24 |

Elke pose heeft een teller van zes, maar de eerste teller wordt vóór het
eerste beeld al verlaagd. Daarom zijn de aantallen 65 en 59. De tweede
reeks slaat pose-offset `0x18` over. Marker `0x8006` veroorzaakt de release
en wordt met `EXT.W` naar teller zes omgezet.

Het release-interval wist wedstrijdstatus 4, actoractie en pendingbit,
herstelt de camerastaat, registreert callback `0x168d6` opnieuw en lanceert
de bal. De actor blijft zijn resterende trapbeelden uitvoeren. Het einde
van de reeks wist actorbit 5, herstelt facing/bewegrichting, zet snelheid
nul en springt naar `0x14ba8`.

De release gebruikt de echte snelheidswoorden `0, 64, 40, 52` en, voor
menselijke spelers, de oorspronkelijke drie tabellen met 31
oplaadafstanden. De AI-/invoerrichting kiest de rechte of gekromde
bestaande bal-launchroutine. Een signed afstand boven `0x800` geeft geluid
`0x60`; anders `0x52`. Daarna wordt geluid `0xa8` gestopt. De directe
curve-ingangen voegen hier geen extra geluid `0x68` toe.

`SUBQ.W/BGT` moet volgens de originele conditievlaggen werken. Een teller
`0x8000` die naar `0x7fff` wrapt, mag niet als een gewone positieve
resterende teller worden geïnterpreteerd: de overflowvlag maakt dat de
code juist de volgende pose kiest. Ditzelfde onderscheid wordt ook voor
de indicator-tellers en krimpende radius getoetst.

## Richtmarkeringen en monitor

Werkertaak `0xe438` yieldt eerst één tick en leest dan telkens de echte
aankondigingsstatus. Na het wissen daarvan voert zij de toepasselijke
`0x3a1c2`-writes uit en eindigt bij `0xb18`. De conditionele VRAM-vulactie
van `0x1f8a` blijft een expliciet presentatie-event met het oorspronkelijke
adres en aantal.

Werkertaak `0x1091a` laadt een **signed controllerwoord in `A2`**. Dat
register is daar geen actorpointer. Zij tekent twaalf opeenvolgende
wereldpunten vanuit de hoekpositie. De lage controllerbyte wordt via
`ADD.B` verdubbeld; de hoge byte blijft behouden. Vervolgens voegt de
code `0x223` of `0x224` toe, afhankelijk van een signed vergelijking van
puntindex met het resterende aantal. De normale controllerwaarden
`−1, 0, 1, 2, 3` gebruiken de indicatorbeelden `0x221–0x22a`, alle met
renderwoord nul. Het zijn ronde richtmarkeringen.

De radius groeit met vier. Bij de update die 132 zou bereiken wordt hij
op 128 begrensd en wordt readinessbyte `0x79d` gewist. De markeringsketen
blijft daarna met haar oorspronkelijke tellers werken en krimpt na
uitschakelen terug. Elke getekende update levert twaalf afzonderlijke
requests met eigen wereld-XY. Een verborgen frame kan de radius toch
verlagen; de oorspronkelijke even/oneven framebyte beslist daarover.

## Beeldcontract en begrenzing

De aanloop gebruikt `0x10d7c`, het verplaatsen rond de bal `0x10d24` en de
trap `0x10dd6`. De eerste twee kiezen uit zes bases: drie LOD-waarden,
plus de drie vergrote varianten voor actorbyte 1 bit 5. Zij schrijven
`actor+0x58` en `actor+4` ook wanneer het beeld uiteindelijk wordt geclipt.

De facingkeuze van `0x10dd6` begint met `MOVEQ #16`, telt uitsluitend de
lage facingbyte op en schuift het woord vijf plaatsen. Een hoge
facingbyte mag de beeldkeuze dus niet beïnvloeden. Het clipvenster is
X `[-224,223]`, Y `[-112,255]`. De helperbeelden behouden renderwoord
`actor+0x20`; deze actie vraagt geen afzonderlijke schaduw of overlay.

De restartcore levert oorspronkelijke wereldposities en kandidaat-ID's.
Hij gebruikt de aparte, tegen ROM-instructies getoetste helpers
`powergoal_ai_restart_body` en `powergoal_ai_restart_walk_tick` om de
fasewrites en beeldselectie uit te voeren. Originele projectie/cachewrites
van `0x4580/0x4730` blijven een presentatiegrens; de host projecteert en
clipt de requests. De complete hoekschopfamilies en indicatorbeelden
staan in de [AI-atlasmetadata](../build/pwrgoal/ai-animations/atlases/atlases.json).
Het afzonderlijke [animatiebewijs](../build/pwrgoal/ai-animations/restart-sequence-validation.json)
bindt exportframes en oorspronkelijke/natuurlijke beeldkeuzes aan dit
restartreceipt. De native preview is geen volledige originele F3-renderqueue.

## Onafhankelijke natuurlijke waarneming

| Bewijs | Voltooide omvang | Wat wordt vergeleken? |
|---|---:|---|
| [Matchcapture 001](../captures/restart-corner-match-001/run.json) | 3 intervallen | Originele regelkeuze, wachtwoorden 1/30, actor/officialcallback en echte `0xb18`-uitgang. |
| [Matchcapture 002](../captures/restart-corner-match-002/run.json) | 3 intervallen | Tweede natuurlijke matchroute na gewone input; werkelijk geregistreerde andere speler. |
| [Actorcapture 002](../captures/restart-corner-actor-002/run.json) | 301 intervallen | Volledige `0xe810`-actie met 300 yields en echte `0x14ba8`-uitgang. |
| [Taakvolgorde 001](../captures/restart-corner-order-001/run.json) | 3.513 events | Oorspronkelijke framewoorden, taakslots, callbacks, announcement, monitor en aimworker over de complete hoekschop. |

De volledige actorcapture heeft deze concrete tijdlijn. Intervallen zijn
geteld vanaf de oorspronkelijke `0xe810`-ingang; dit zijn geen native-hostticks.

| Actorinterval | Gebeurtenis |
|---:|---|
| 1–85 | Aanloop met `0x10d7c`. |
| 86 | Exact doel bereiken, balclaim en eerste idlebeeld in dezelfde update. |
| 144 | Richtworker aanmaken en beginnen met richten. |
| 236 | Eerste trapbeeld uit de volledige reeks `0xe3be`. |
| 265 | Dertigste trapbeeld; echte release, geluid `0x60`, stop `0xa8`. |
| 300 | Laatste trapbeeld, pose-offset `0x50`. |
| 301 | Geen extra draw/yield; echte `JMP 0x14ba8`. |

De taakvolgordecapture begint bij framewoord `0x70fe`. In dat frame
passeren beide teamselectors en de balroutine voordat matchtaak `0x21`
status 4 afhandelt. De echte wachttijden van één en dertig ticks leveren
callbacks in frame `0x711d`; de corneractor start op zijn volgende
roosterbeurt, frame `0x711e`, dus 32 frames na de uitbal.

Na de bal ligt announcementtaak `0x25` op slot `0x40c178`, de monitor op
`0x40cd78` en de matchtaak op `0x40e378`. De monitor ziet de gewiste
aankondiging in frame `0x71ac`. In het volgende frame hergebruikt de
aimworker het vrijgekomen announcements-slot en voert hij na de bal
direct zijn eerste radiusstap `0→4` uit. Dit bewijst de benodigde
volgorde voor deze keten; de module implementeert geen algemene
oorspronkelijke taakallocator.

`restart-corner-actor-001` was een eerdere, na 208 intervallen afgebroken
opname. Zij blijft als historische poging in de overdracht aanwezig en
telt niet mee als een volledig actorbewijs.

## Exacte validatiescope

De [validator](../scripts/validate_restart.py) draait de ongewijzigde
oorspronkelijke MC68020-instructies onder Unicorn, met uitsluitend de
genoemde scheduler-, audio- en presentatiebodies als expliciete
eventgrenzen. Hij behoudt de oorspronkelijke registers en geneste stack
over `0x974` heen. De 28.600 gevallen omvatten onder meer 48 volledige
hoekschopactors, 96 volledige regelroutes en 96 complete richtworkers.

Per gericht interval worden de volledige 128 KiB WorkRAM vergeleken,
behalve de begrensde synthetische stack en twaalf bytes oorspronkelijke
projectiecache van de actor. Alle **816.993 oorspronkelijke writes**
worden met volledige toegangbreedte tegen de toegestane gebieden
gecontroleerd; het receipt bewaart ook adres/breedte-aantallen.
Geordende geluid-, scheduler-, callback- en draw-events, originele
wachtwoorden, live `A3/D7/A2` waar van toepassing, en echte externe
eindadressen worden apart vergeleken. Dit claimt geen identieke volgorde
van machine-store-instructies in de gecompileerde C.

Voor de natuurlijke matchintervallen worden 862 relevante WorkRAM-bytes
vergeleken; voor de volledige actor 1.099 bytes. Dat omvat de relevante
actor-, bal-, bezit-, regel- en audiotoestand. De input voor ieder volgend
interval bevat de echt gemeten wijzigingen door andere oorspronkelijke
tasks. Daarnaast worden per interval 2.046 gedeelde main-CPU-audiobytes
vergeleken. De twee consumer-cursorbytes op `0xc00482` behoren aan de
onafhankelijke audio-CPU en staan afzonderlijk in het receipt. Zij
worden niet als writes van deze actie opgeëist.

De receipt verifieert de inventories van alle vier complete captures en
bindt de definitieve C/header-, validator- en capturersources aan hun
SHA-256. De programmabron is de meegeleverde Power Goal 2.5O-ROM met
SHA-256:

```
3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
```

## Reproduceren en aansluiten

Vanuit de projectmap:

```bash
PYTHONPATH=../powergoal-deps python3 scripts/validate_restart.py
```

Nieuwe natuurlijke captures vereisen MAME 0.276 met de meegeleverde ROM,
afzonderlijke lege uitvoermappen en dezelfde debuggerondersteuning als
de bestaande captures. Bijvoorbeeld:

```bash
export LD_LIBRARY_PATH="$(pwd)/../mame-install/root/usr/lib/x86_64-linux-gnu"
python3 scripts/capture_restart.py \
  --mame ../mame-install/root/usr/games/mame \
  --kind match --out captures/restart-corner-match-new
python3 scripts/capture_restart.py \
  --mame ../mame-install/root/usr/games/mame \
  --kind corner --timeout 420 --out captures/restart-corner-actor-new
python3 scripts/capture_restart_order.py \
  --mame ../mame-install/root/usr/games/mame \
  --out captures/restart-corner-order-new
```

`--human` op de intervalcapturer herhaalt het bewaarde gewone inputscenario;
het injecteert geen gekozen RAM-toestand of CPU-registers. De
capture-inventaris bewaart de gebruikte capturerkopie, debuggeropdrachten,
configuratie, eventuele NVRAM-herkomst, snapshots en onbewerkte logs.

De host maakt de match-coroutine aan wanneer de oorspronkelijke
matchaanvraag beschikbaar wordt en tickt haar op de vastgestelde plek
na de bal. Geaccepteerde actorcallbacks gebruiken de bestaande
pendingreactiedispatch; uitsluitend actie 5 begint `powergoal_corner_tick`.
Taskallocaties voor `0xe438/0x1091a` krijgen eigen workerstate. Elk werkelijk
wachtwoord wordt gerespecteerd. Aankondigingstaak 25 gebruikt de bestaande
aankondigingsport, geen synthetische timer in deze module. De actuele
geïntegreerde tijdlijn en verdere grenzen staan in
[team-host.md](team-host.md) en het [teamreceipt](../build/pwrgoal/team-host/validation.json).
