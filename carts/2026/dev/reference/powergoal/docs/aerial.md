# Vier oorspronkelijke staande luchtbalacties

De nieuwe module [recovered_aerial.c](../logic/recovered_aerial.c) voert de
vier oorspronkelijke ingangen `0x3225e`, `0x32266`, `0x3226e` en `0x32276`
volledig uit tot hun echte `RTS` op `0x323f4`. Zij delen één actieprogramma;
de variantbyte op actor `+0x8a` kiest de zijde en de schot-/passvariant.
De actor springt in deze code niet omhoog: zijn body en schaduw gebruiken
de grondprojectie. Andere sprong-, kopbal- en tacklefamilies blijven eigen,
nog afzonderlijk te reconstrueren routines.

De [routinekaart](../build/pwrgoal/aerial/routine-map.json) koppelt alle zes
publieke C-functies rechtstreeks aan hun oorspronkelijke code, ROM-tabellen
en [validatiebewijs](../build/pwrgoal/aerial/validation.json). De centrale
[assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html) neemt deze kaart op.
`powergoal_aerial_begin` is herkenbaar als hostadapter: alleen het nieuwe
C-hervatpunt wordt daarmee geïnitialiseerd; game-RAM blijft ongewijzigd.

## Codekaart

| C-contract | Oorspronkelijke code | Betekenis |
|---|---|---|
| `powergoal_aerial_tick` | `0x3225e..0x323f6`, `0x32436..0x32472` | Vier actie-ingangen, zes poses, echte wachttellers, balplaatsing, vrijgave en herstel |
| `powergoal_aerial_contact` | `0x32416..0x32436`, gedeeld `0x31bd6..0x31bf2` | Opvangvenster en oorspronkelijke bezits-/balwijzigingen |
| `powergoal_aerial_pass` | `0x32f42..0x32f92`, `0x2b0d2..0x2b0f0` | Curvekeuze, geluiden en bestaande hoogtegecorrigeerde launch |
| `powergoal_aerial_shot` | `0x32f92..0x32fe2` | Curvekeuze, geluiden en bestaande schotberekening |
| `powergoal_aerial_attack_return` | `0x3110e..0x3111e`, `0x3125e..0x31270`, `0x3127c..0x3127e` | De twee gelijkwerkende aanvallende terugkeerpaden |

Alle eindadressen in intervallen zijn exclusief. Helpers zoals integergeometrie,
bezitsgeschiedenis, goal-angle-aanpassing en launch blijven de bestaande,
afzonderlijk geteste implementaties gebruiken. De module past hun werking niet aan.

## Het oorspronkelijke actieprogramma

Bij binnenkomst schrijft het spel variantbyte 0, 1, 2 of 3, zet actorflag 5,
wist snelheid en neemt de gekozen richting over als facing. Teller `+0x58`
en pose `+0x5a` blijven in de oorspronkelijke RAM-velden. De nieuwe state
bewaart alleen het coroutinehervatpunt.

| Pose | Aantal getekende updates | Gedrag |
|---|---:|---|
| 0 | 0–14 | Wachten op de bal; na ieder body-/schaduwbeeld wordt het opvangvenster gecontroleerd |
| 1 | 3 + 2 | Drie updates bal op het oorspronkelijke zijwaartse offsetpunt, vervolgens eventuele vrijgave en twee updates vervolgbeeld |
| 2 | 7 | Herstelverplaatsing met snelheid 10 |
| 3 | 5 | Dezelfde oorspronkelijke herstelverplaatsing |
| 4 | 5 | Dezelfde oorspronkelijke herstelverplaatsing |
| 5 | 12 | Actorflag 5 gewist, laatste staande pose, daarna echte return |

De eerste fase eindigt zodra de bal bezeten is, ook wanneer een andere speler
hem bezit. Het bestaan van een bezitssituatie betekent dus niet automatisch
dat deze actor gaat passen of schieten: alleen zijn eigen bezitbit 6 beslist
dat op het oorspronkelijke vrijgavemoment. Een gemiste actie loopt eveneens
via zijn gewone herstel en return.

Het contactvenster gebruikt een **unsigned** afstand van maximaal `0xf0`, een
**signed** balhoogte van maximaal `0x220`, een vrije bal en matchstate nul.
De bestaande claimroutine op `0x2b22a` verwerkt eigenaar en geschiedenis.
Vervolgens zet deze actie balflag 3 en wist bal- en verticale snelheid.

De twee oorspronkelijke tabellen op `0x32472` en `0x3247a` bevatten vier
detailbasissen per zijde. Iedere pose heeft acht richtingen. De lichaamstekenaar
`0x179d0` wordt gevolgd door een **afzonderlijke grondschaduw** via `0x177fa`.
Beide events bewaren hun echte wereldpositie. De velden voor pose, facing en
renderwoord zijn bij de yield nog gelijk aan hun waarde tijdens de drawcall;
dat is expliciet in de validator gecontroleerd.

## Curves en geluid

Beide launchwrappers gebruiken de zestien woorden op `0x32fe2`. Een negatieve
tabelwaarde levert een rechte bal op. Voor een geldige richting bepaalt het
lage byteverschil met de schotrichting de curve: 1–127 kiest `1`, 129–255 kiest
`0xff`, en 0 of 128 blijft recht.

De pass gebruikt de oorspronkelijke hoogtegecorrigeerde afstandsberekening
van `0x2b0f0`. De schotvariant gebruikt de bestaande vaste snelheid en ruwe
verticale fixed-pointwaarde via `0x2afa6`. Bij een gebogen bal vraagt de
wrapper een geluid aan en doet de launch dat opnieuw. Daarom bewaart de
reconstructie **twee aanroepen van hetzelfde geluid** voor een curve, tegenover
één voor een rechte bal: `0x68` voor de pass, `0x69` voor het schot. Dat is een
werkelijk verschil in de oorspronkelijke aanroepvolgorde.

## Een return heeft een caller

De voltooide actie meldt `finished=1` met marker `0x323f4`. Die marker benoemt
de oorspronkelijke uitgevoerde `RTS`; hij schrijft geen universele volgende
AI-state voor. De host bewaart welke caller de actie gestart heeft:

| Caller | Oorspronkelijk vervolg |
|---|---|
| Buitenste AI-selector `0x2fb9a` | Selectorstaart `0x2fe7e` levert D0 = −1; `0x2f79a` gaat via `0x2f778` naar reset `0x2f98a` en vervolgens terug naar `0x2f77e` |
| Aanvallende call `0x310fa` of `0x31256` naar `0x2fb6a` | Na D0 = −1 schrijven `0x3110e` of `0x3125e` actor `+0x28 = 0xffffff00` en `+0xc2 = 0xffff`; daarna gewone return naar de buitenste aanvalslus, zonder choice-reset |
| Attractdispatcher `0x150a8`, tabel `0x151b2` | De actie keert rechtstreeks terug naar `0x14bfe`, dat naar `0x14bf0` springt |

Dit onderscheid is nodig omdat een identieke actiebody door verschillende
spelprogramma's wordt hergebruikt. Een verkeerde universele reset zou de
beslissingen na de actie veranderen. De twee aanvallende staarten zijn daarom
afzonderlijk tegen beide oorspronkelijke ingangen vergeleken.

## Uitvoeringsbewijs

De suite heeft **24.331 geslaagde oorspronkelijke-instructievergelijkingen**:

| Groep | Gevallen |
|---|---:|
| Staand opvangvenster, signed hoogte en unsigned afstand | 252 |
| Passcurve en hoogtecorrectie | 4.096 |
| Schotcurve en ruwe impuls | 4.096 |
| Exacte prefix vóór oorspronkelijke nuldivisorfout | 15 |
| Beide aanvallende returnstaarten | 256 |
| Opeenvolgende actie-intervallen van alle vier varianten | 15.616 |

De geïsoleerde vergelijkingen controleren alle 128 KiB Work RAM buiten
256 bytes begrensde call-stackruimte en acht synthetische stack-/retourbytes.
De oorspronkelijke instructies voor beweging, beslissingen, timers, contact
en balvrijgave blijven ongewijzigd. Alleen de benoemde sound- en renderbodies
worden vervangen door een boundary die argumenten vastlegt en terugkeert.
Body, schaduw, claim en geluid worden in hun werkelijke volgorde vergeleken.
Iedere yield gebruikt de echte ingang `0x974` en wachtwaarde 1.

Een bekende Unicorn 2.1.4-limiet is signed long-division overflow
`INT32_MIN / -1`: de emulatorhost crasht daarop. De fixtures vermijden die
ene combinatie; de gebruikte aanpassing is in het rapport geteld. De
onderliggende launchcode heeft al apart bewijs voor die overflow met echte
MAME-instructies in `captures/ball-launch-overflow-001`. De nuldivisorcases
worden tot de precieze foutinstructie vergeleken, zonder een vervangende
snelheid of vliegtijd te kiezen.

### Onafhankelijke daadwerkelijke MAME-actie

De nieuwe capture `captures/aerial-standing-001` observeert een natuurlijk
bereikte actie in attract-mode. Zij wijzigt geen game-RAM, ROM, CPU-registers
of inputpoorten. De volledige begin- en eind-RAM, het gedeelde geluidsgeheugen,
registers, debuggercommando's, render-/geluidsaanroepen en hashes zijn bewaard.

| Waarneming | Uitkomst |
|---|---|
| Actie | `0x3225e`, actor `0x4124c8` |
| Intervallen | 43, waarvan 42 met body en schaduw |
| Balclaim | Interval 8 |
| Schotvrijgave | Interval 12, geluid `0x69` |
| Poseaantallen | 8 / 5 / 7 / 5 / 5 / 12 |
| Werkelijke eindreturn | `0x14bfe` |
| RAM-vergelijking | 856 expliciet beschreven actie-/geluidsbytes per interval |
| Gedeeld geluidsgeheugen | Alle 2.048 bytes per interval |

Ook alle oorspronkelijke body-/schaduwargumenten en hun timing zijn exact
gelijk. De smallere RAM-scope van deze echte capture sluit rendercache
actor `+0x4c..+0x57`, spritequeue/allocatie en schedulerstack uit. Dat zijn
afzonderlijke renderer-/schedulercontracten. Deze 43 echte intervallen worden
niet opnieuw bij de 24.331 gevarieerde instructiegevallen opgeteld.

## Herhalen

Vanuit de projectmap, met de analyseafhankelijkheden geïnstalleerd:

```bash
python3 scripts/validate_aerial.py
```

Een nieuwe natuurlijke capture gebruikt een nieuwe lege uitvoermap:

```bash
python3 scripts/capture_aerial.py --mame /pad/naar/mame \
  --out captures/aerial-standing-new
```

De capture is gemaakt met MAME 0.276. Een afwijkend MAME-pad of aanvullende
libraryloaderconfiguratie hoort bij de lokale installatie, niet bij de
spelstate. De validator gebruikt de meegeleverde capture en heeft MAME niet
nodig om deze bewijsbestanden opnieuw te vergelijken.
