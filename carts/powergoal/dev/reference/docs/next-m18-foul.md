# Volgende grens na M18: overtredingstaak `cdf0`

**Contextoverdracht, 5 december 2026.** De neutrale native route passeert nu
de oude `16142`-grens en voert het echte contact en de overtredingsbeslissing
uit. Daarna bereikt taak `21` matchstate 3 en de nog niet vertaalde ingang
**`0xcdf0`**. Dit document is een werkbrief met originele code/data-grenzen;
het voegt geen C-implementatie of uitvoeringsbewijs voor `cdf0` toe.

## Wat de nieuwe native checkpointparen aantonen

Beide snapshots bewaren **6.835 volledig voltooide updates** en stand 0–2.
Het eerste paar is vlak vóór de volgende poging; het tweede paar staat op
de onbekende grens. De poging heeft al de contact-/matchwrites uitgevoerd
en telt niet als volledig voltooide update. Er is geen rollback.

| Moment | Exacte invoer |
|---|---|
| Vóór poging | [RAM](../captures/native-m18-boundaries/neutral-before-next-attempt-workram.bin) en [snapshot](../captures/native-m18-boundaries/neutral-before-next-attempt-snapshot.json) |
| Op `cdf0` | [RAM](../captures/native-m18-boundaries/neutral-at-boundary-workram.bin) en [snapshot](../captures/native-m18-boundaries/neutral-at-boundary-snapshot.json) |

Elk RAM-bestand is 131.072 bytes. De bij deze overdracht gelezen identiteiten:

| Bestand | SHA-256 |
|---|---|
| `neutral-before-next-attempt-workram.bin` | `c7d76d7eb2abc8e11906a642ab1bb72f23c9b9b49b16dbad7008b7b3e3820a46` |
| `neutral-at-boundary-workram.bin` | `6d3ca47c51e3ef3dfbb8c7aae601387bd091e60a5d5dc8fafe8cd25183c812b8` |
| `neutral-before-next-attempt-snapshot.json` | `70ce2e159608d274c8a080b99f1804df59843b34f15832b27dd76622bed59eab` |
| `neutral-at-boundary-snapshot.json` | `6a82e8abf9193e076edcc6c452c12796d93ac555782b0c2a7306a0b19211d5db` |

De actieve nabijheidsactie behoort aan **`412ec8`**; de getroffen speler is
**`412cc8`**. De laatste volledige update bevatte het eerste fase-2-beeld
van `16142`. In de volgende poging hervat `17858`, voert `51ce` de treffer
uit en accepteert `7d98` de overtreding. De snapshot meldt geluid `6c` en
de actieve matchtaak op `cdf0`, met component 4.

| RAM/context | Vóór poging | Op onbekende grens | Gevolg |
|---|---|---|---|
| `410090` WORD | `0000` | `0003` | De oorspronkelijke matchstate is gewijzigd. |
| `410140` LONG | `00000000` | `ffffffff` | Aanvaller heeft geen niet-negatieve controllerindex. |
| `410144` / `410148` LONG | beide nul | `00412ec8` / `00412cc8` | Aanvaller en slachtoffer voor `cdf0`. |
| `41014c` / `41014e` WORD | beide nul | `19c8` / `0b53` | Oorspronkelijke plaats van de overtreding. |
| `4106d6` WORD | `0001` | `0000` | Oorspronkelijke gewiste/afgeleide vlag. |
| `4107a2` / `4107a3` BYTE | `00` / `00` | `00` / `19` | Penalty-selector nul; gepubliceerde X-highbyte van aanvaller. |
| Aanvaller `+00` / `+0a` WORD | `a101` / `0001` | gelijk | De actie is nog niet opgeruimd. |
| Aanvaller `+96` BYTE / `+a6` LONG | `00` / nul | `ff` / `00412cc8` | Contact bewaart het echte doel. |
| Slachtoffer `+00` WORD | `00c1` | `c0c1` | Oorspronkelijke reactieflags. |
| Slachtoffer `+3c` WORD / `+82` LONG | nul | `0008` / `00412ec8` | Pending reactiebit 3 en aanvallerpointer. |
| Slachtoffer `+5c` / `+5e` WORD | `00a0` / `00a0` | `0000` / `0080` | Facing-copy en BYTE-omkering uit `51ce`. |
| `413a34` BYTE | `ff` | `23` | `2c7ba`-timer in het tegenoverliggende teamrecord. |

De ownerpointer `411b8a` blijft op dit moment `412cc8`; ball-WORD `413b48`
is `8010`. `cdf0` heeft zijn eigen loslaatcall nog niet uitgevoerd.
De aanvaller bewaart `entry=16142`, `continuation=17858`, posecursor
`sequence=161ac`, countcursor `counts=161a4`, D6=3 en D7.low `000a → 0009`.
`d7_known_mask=0000ffff`; de hoge helft blijft onbekend. De behouden
AI-returnketen is `3035e → 31644`.

Deze native velden zijn coroutine-adapters. Zij zijn geen originele
CPU-registerdump of volledige taakstack. In het bijzonder is de D7 van de
speler **geen** invoerregister van de afzonderlijke matchtaak `21`.
Inactieve goalcontexten en de oude cornercontext mogen evenmin als
startcontext voor `cdf0` worden gebruikt. De nieuwe `restart.kind=0` staat
voor de regel-dispatch; de eerdere hoekschopgegevens zijn historisch.

## Oorspronkelijke ingang van taak 21

`7d98` gaat bij acceptatie via `5514`. Die helper schrijft state 3 en roept
`aee` met argument `0021` aan. De taakdispatch op `557c` leest het
matchstate-WORD `410090`, vergelijkt gesigneerd met 8 en springt via de
LONG-tabel op `555c`. Entry 3 is letterlijk `0000cdf0`.

| Data, eind exclusief | Breedte | Letterlijke waarden |
|---|---:|---|
| `555c..557c` | 4 | `b18,c858,c9ca,cdf0,d160,d3f2,b0dc,1131a` |
| `5590..55e0` | 4 | `14ba8,dd90,e1de,e452,10f0e,e810,ebb6,ef80,f348,f550,10344,1044e,10584,10608,106be,faa2,b3d2,b56c,ba18,bc12` |

De tweede tabel hoort bij de actorreactie `55e0`: die wist pending bit 0
en gebruikt actor `+3e` als index. `cdf0` vraagt in zijn body onder meer
actorstates 1, 2 en 3 aan. De concrete handlers zijn daardoor `dd90`,
`e1de` en `e452`; alleen het aanvragen daarvan bewijst nog niet dat de
helpers of bijbehorende animaties al zijn vertaald.

## De eerste echte wait wacht op de nog actieve aanvaller

De body begint met de geluidverzoeken `3` en `87`, schrijft een aantal
match-/timerbytes en zet ballbit 3. Op `ce1a` wordt A2 de huidige balbezitter;
`ce1e` roept de bestaande loslaathelper `2b288` aan. Daarna laadt de body:

```text
ce24: A2 = LONG[410144] = aanvaller 412ec8
ce28: A3 = LONG[410140] = ffffffff in deze fixture
ce2c: A0 = A2
ce2e: JSR d400 ; echte return ce32
```

`d400` keert pas terug als de eerste BYTE van A0 niet negatief is én diens
hoogte-WORD niet groter dan nul is. Anders gaat de helper naar `d3f6`,
wacht één update via `d3fa → 974` en hervat op **`d3fe`**.
De huidige aanvaller heeft BYTE `a1` en hoogte 1. De originele body zal
dus eerst deze wait bereiken zolang andere taken niets aan die twee
voorwaarden veranderen.

De eigen `16142`-taak moet intussen zijn resterende beelden uitvoeren.
De normale finish wist bit 7/5 en de hoogte pas na de 21 hoofd- en 7
idle-yields. Een vervolgimplementatie mag deze wait niet oplossen door
de speler direct te resetten of zijn flags te wissen. Een originele
scheduler-/callbackwijziging kan het verdere verloop beïnvloeden; dat
moet als afzonderlijke input of echte uitvoering zichtbaar blijven.

## Verdere body: concrete reconstructiepunten

Na `d400` publiceert `cdf0` de cameravolgactor, stelt cameradoelen in,
verhoogt actor-/team-/eventtellers en wacht op de announcementhelper
`8276`. Het vraagt een callback voor actor `413ac8`/ID `24` aan en vraagt
voor de aanvaller state 1 aan. De body zet daarbij opnieuw actorbit 7.

`5098` selecteert een lijst andere actors. `ce9c MOVE.W D0,D7` bewaart
alleen de lage tellerhelft; de hoge D7 blijft die van **de matchtaak**.
De geselecteerde actorpointers worden op de originele stack gepusht en
op `d090` in omgekeerde volgorde teruggehaald. Zij krijgen eerst state 2
en later state 0 via de echte callback-ID's. De lijstlengte en deze
stackvolgorde horen bij de nieuwe native continuation.

De body heeft een gewone tak en een variant vanaf `cfd4`, gekozen door
de oorspronkelijke gesigneerde team-/actortellervergelijkingen. Beide
hebben echte waits en announcement-/callbackhandshakes. De huidige
aanvaller `+30` en diens team `+0a` zijn beide nul. Zonder tussenkomende
taakwrites verhoogt `ce40` de eerste naar 1 en wordt de gewone tak gekozen;
dit is een afleiding uit RAM plus assembly, geen uitgevoerde `cdf0`-trace.

De gedeelde staart vanaf `d068` herstelt actors, begrenst de opgeslagen
plaats en kiest op BYTE `4107a2` tussen:

- Een directe `BNE.L` naar **`10e50`** bij niet-nul: aparte penaltyroute.
- De gewone route: teamteller op victimteam `+10`, `5070`-selectie,
  een nieuwe actorpointer in `4106d8`/`41012a`, nogmaals `d400`,
  state-3-callback en uiteindelijk taakexit `b18`.

De huidige `4107a2=0` voorspelt de gewone tak alleen zolang die input
niet door een andere originele taak wordt gewijzigd. Het doel van de
volgende stap is eerst een exacte `cdf0`-coroutine met de relevante
worker-/announcementgrenzen; de penaltyroute blijft een eigen omvang.

## Veilige code- en datagrenzen voor de exporter

Alle onderstaande eindadressen zijn exclusief en liggen op een
instructiegrens. `cdf0..d15c` bevat uitsluitend code en eindigt na de
`JMP b18` op `d158`. Het volgende `d15c JMP b18` is een afzonderlijk
aangrenzend stubje en is niet nodig voor deze body.

| Codebereik | Betekenis en begrenzing |
|---|---|
| `cdf0..d15c` | Complete nog niet vertaalde overtredingstaak, inclusief beide teller-/announcementtakken en gewone staart. |
| `557c..5590` | Matchstate-dispatch met memory-indirect LONG-JMP. |
| `55e0..55f0` | Actor pending-bit-0-dispatch. **Vanaf `55f0` begint data.** |
| `d3f6..d40c` | `d400` actor-ready-helper met achterwaartse wait en echte RTS. |
| `d438..d44c` | Voorwaardelijk geluid `a8`. |
| `d458..d4c6` | Speciale effect-/audio-/presentatiezijtak. **Vanaf `d4c6` begint data.** |
| `6e68..6e76`, `6ec0..6ec8` | Cameradoelwoorden plus gedeelde flag-6-staart. De tussenliggende routines zijn aparte code. |
| `8252..827e` | Announcement-start `8256` en echte wait `8276`, inclusief de nul-return `8252`. **Vanaf `827e` begint data.** |
| `2b288..2b2aa` | Bestaande balloslating; de volgende helper begint op `2b2aa`. |
| `5098..50f0` | Lijstselectie; de voorafgaande geometrie/afstandslus op `503a` is een apart gedeeld hulpmiddel. |
| `5514..5530`, `7d64..7eaa` | Reeds vertaalde ingang/context uit de near-actionkaart; geen nieuw CDF0-bewijs. |

De data `555c..557c` en `5590..55e0` blijven apart van de code. Behandel
`827e`, `d4c6` of de relatieve doelen van een tabel niet als automatisch
ontdekte C-functies. De genoemde ranges kunnen opnieuw uit de geverifieerde
maincpu-ROM worden gedisassembleerd; een oude Ghidra-database is niet nodig.

## Benodigde grenzen voor de volgende oracle

De body roept `1886`/`1a4e` aan voor geluid, `b8a` voor callbacks,
`aee` voor de worker op taak `2c`, `8256`/`8276` voor announcementtaak `25`,
`5098`/`5070` voor spelerselectie en `52be` voor een bijzondere effecttak.
De extra route `d458` gebruikt onder andere `1be2`, `3790`, `3ac0`, `3b74`,
`9a2`, `2cfe`, `2dbe`, `2c76a` en `8204`. Die afhankelijkheden moeten
expliciet worden gekozen als reeds bewezen helper of als uitvoergrens;
een helper overslaan zonder de gevolgen te beschrijven is geen volledige
routinevergelijking.

Behoud task-21-registers en de echte geneste returns over iedere wait.
Vergelijk behalve eigen actor-RAM ook beide teams, alle geselecteerde
actorrecords, ball ownership, matchflags en de callback-/soundvolgorde.
Varieer onbekende registers. Gebruik de compacte M18-invoerparen en de
ROM als reproduceerbare basis; grotere MAME-tussenopnamen kunnen tijdelijk
worden gemaakt en na vergelijking tot identiteiten en kleine deltas worden
teruggebracht. Dit document claimt nog geen natuurlijke MAME-`cdf0`-opname.
