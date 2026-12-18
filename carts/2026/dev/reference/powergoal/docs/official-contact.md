# Scheidsrechterreacties — oorspronkelijke `71ea` en `738a`

> **Bronpakket:** grote afgeleide uitvoer en volledige historische rapporten/captures
> zijn niet allemaal meegeleverd. Hun identiteit en bronbindingen staan in
> [het compacte bewijsregister](../evidence/index.json). Zie
> [rebuild-from-rom.md](rebuild-from-rom.md) en [resume-evidence.md](resume-evidence.md)
> voor automatisch opbouwen en de vereisten van volledige bewijsherhaling.

De scheidsrechtergrens uit M15 is nu vertaald tot de echte gedeelde reset
`0x6fa8`. De nieuwe module bevat de draaiende reactie `0x738a`, haar afzonderlijke
route met twee beelden vanaf `0x74c4`, de direct verwante reactie `0x71ea` en
hun gedeelde val-, grond- en opstaancode. Alle oorspronkelijke tabellen en
integerbreedtes blijven behouden. De module voorspelt geen onbekende spelregel
op basis van een vermoedelijke betekenis van een veld.

De concrete bronketen staat in
[routine-map.json](../build/pwrgoal/official-contact/routine-map.json), met
originele byte-adressen, exclusieve code-/data-einden, SHA-256 per ROM-bereik,
callercontext en rechtstreeks gekoppelde C-functies. De offline
[assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html) toont de oorspronkelijke
instructies en opcodes naast de bijbehorende C-code. Het
[validatierapport](../build/pwrgoal/official-contact/validation.json) bindt
**6.742 oorspronkelijke-instructiegevallen** en de afzonderlijke natuurlijke
MAME-opname aan hun daadwerkelijk gebruikte bronbestanden.

## 1. De echte caller en callbackvolgorde

De scheidsrechter is actor `0x413ac8`, met taak-ID `0x24`. Balcontactroutine
`0x2ac0e` roept op `0x2ac62` service `0xb8a` aan. Die service kan uitsluitend
een werkelijk geregistreerde callback accepteren. Bij weigering neemt de
oorspronkelijke `BCS` op `0x2ac68` de afwijzingsroute. Bij acceptatie is de
registratie verbruikt voordat het contact de hoek, snelheid en actorflags
publiceert. De officiële callback draait pas in het latere taakslot.

| Stap | Originele plaats | Betekenis voor de reconstructie |
|---|---|---|
| Contactaanvraag | `2ac5e..2ac68` | Taak `24`, echte acceptatie/weigering van `b8a` |
| Contactdata | `2ac6e`, `2ac74` | Schrijf actor `+24` en `+26` ná acceptatie |
| Pending reactie | `2ac8a`, `2ac9c` | Zet de bijbehorende actorflag |
| Dispatch | `70e0..7106`, tabel `70a0` | `BFFFO` kiest de eerste gezette bit van het volledige WORD |
| Route `4000` | tabelslot 1 | `71ea` |
| Route `2000` | tabelslot 2 | `738a` |

De dispatcher bewaart de prioriteit in actor `+3c`. Bij dezelfde prioriteit
of zonder pending bit registreert hij `70e0` opnieuw en keert hij terug naar
de onderbroken voortzetting. De host mag die bestaande coroutine dan niet
vervangen. Bij een nieuwe reactie neemt de handler de voortzetting over.

## 2. Wat `738a` werkelijk doet

De eerste instructie zet byte `0x410150`. Daarna wordt de eigenaarpointer op
`0x411b8a` gevolgd. Het is de **signed BYTE** op eigenaar `+4a`, vergeleken met
32, die samen met bit 0 van balbyte `0x413b48` tussen twee routes kiest. Die
bytes worden niet achteraf hernoemd tot een veronderstelde voetbalregel.

### Draaiende route

Wanneer eigenaar `+4a` signed maximaal 32 is en balbit 0 vrij is, volgt
geluidsaanvraag **`0x80`**. De ingangssnelheid komt uit official `+26`.
Een subtiel detail is de clamp:

```text
0073b4  0c470020  CMP.W  #$20,D7
0073b8  6a02      BPL    $73bc
0073ba  7e20      MOVEQ  #$20,D7
0073bc  de47      ADD.W  D7,D7
```

Dit is een test van het teken van de gewrapte aftrekking; het is geen gewone
signed `max(speed,32)`. De validator behandelt onder meer `8000..801f`, waar
dat verschil zichtbaar wordt. Het hogere WORD van D7 blijft behouden wanneer
de `MOVEQ` niet wordt uitgevoerd.

De draaifase gebruikt de hoge byte van actor-WORD `+38`. `phase_high & 7`
wordt met **`ADD.B`** bij de lage byte van de tabelbasis op `0x7384` geteld.
Na iedere echte `974`-yield telt de routine D7.low bij de WORD-fase op,
vermindert D7.low met één en vergelijkt die signed met 24. De laatste fase
kiest vervolgens de vierhoekrichting, loopsnelheid 6 en verticale snelheid
16, waarna `0x7434` naar de gedeelde `0x7258` springt.

### Afzonderlijke route met twee beelden

De alternatieve ingang `0x74c4` vraagt geluid **`0x94`** aan. De tabel op
`0x743e` bevat count/pose-paren. Voor elke pose worden twee oorspronkelijke
graphics achter elkaar op hetzelfde anker gevraagd: `base + pose` en
`base + pose + 15`. De volgorde en beide lagen blijven behouden.

Deze route levert **319 yields met twee beelden**. Daarna stelt zij facing
`0xc0` en D5 op 18 en springt naar het gedeelde opstaan op `0x7318`.
Er wordt geen verzonnen valtraject of landinggeluid tussen gevoegd. Met de
37 opstaanyields zijn het **356 yields**, gevolgd door de echte resetgrens.

## 3. De direct verwante ingang `71ea`

Deze route haalt snelheid uit official `+26 >> 2`, met minimum 8. De
contacthoek uit `+24` wordt vergeleken met de lage byte van bewegingshoek
`+2e`. `SUB.B`, `NEG.B` en de aparte overflowafhandeling van `0x80` bepalen
de oorspronkelijke draai-/beeldvariant. Een resterende hoge hoekbyte blijft
onder meer bij de oorspronkelijke `LSR.B` bestaan.

De verticale snelheid komt uit de vier WORDs op `0x71c4`:
**32, 37, 42, 48**. De index gebruikt bits van dezelfde eigenaarbyte `+4a`.
Daarmee komt `71ea` in dezelfde val- en herstelcode als de draaiende route.

## 4. Gedeelde beweging, timing en herstel

`0x7c44` gebruikt official-hoek `+2e` en snelheid `+30`. De originele Q14-
cosinustabel op `0x228a` levert via `MULS.W`, `ASL.L #2` en `SWAP` de twee
WORD-delta's. De 32-bit productoverflow en de 16-bit positieoverflow blijven
exact behouden. Deze official-mover schrijft geen spelerssnelheid naar `+4`.

Tijdens de vlucht is D7.high de fase-increment, berekend uit `65536 / vz`.
D7.low bevat een unsigned fasetabelgrens; A3 wijst naar de huidige pose.
Na iedere beweging wordt de verticale snelheid bij hoogte `+0a` opgeteld.
De echte `ADD.W/BLE` gebruikt `N xor V`: alleen naar het gewrapte teken van
de opgeslagen hoogte kijken zou bij overflow het verkeerde pad kiezen.

Een zichtbare airborne body wordt via `71cc` en `7bd6` gevraagd. De
grondschaduw `0x3d5`, renderwoord nul, is een **afzonderlijke** `3220`-aanvraag
na een eigen grondprojectie. Een weggeclipte body onderdrukt die schaduw niet.
Bij de landing volgt geluid **`0x8e`**, hoogte en verticale snelheid worden
gewist en er beginnen **180 grondupdates**. De horizontale snelheid wordt
met de originele signed WORD-test afgebouwd.

Vanaf `7318` worden snelheid nul, bewegingshoek gelijk aan facing en alleen
de oorspronkelijke flagbits gewist. De opstaantabel op `71aa` produceert
**37 yields**. De eerste duration 8 wordt vóór de eerste pose afgeteld en
geeft daarom zeven draws. Daarna volgen telkens zes draws. De bijzondere
waarde `0x8006` is geen eindmarker: `EXT.W D7` maakt er count 6 van,
`7340..734a` registreert callback `70e0`, en `734c` wist byte `410150`.
De laatste zes draws kunnen dus door een nieuwe echte callback worden
onderbroken. De nulmarker daarna leidt naar **`6fa8`**, zonder RTS.

De bestaande `powergoal_goal_actor_tick` voert op `6fa8` in dezelfde update
de originele reset uit: stackbasis herstellen, callback registreren,
officialflags en de twee globale bytes wissen en het doel op de bal zetten.
Daarna loopt de normale officialtaak verder op `6fd0`.

## 5. Exacte native M15-invoer

`captures/native-m15-boundaries/neutral-at-boundary-workram.bin` is een
native fixture. Hij is nadrukkelijk geen oorspronkelijke MAME-opname.
De geaccepteerde callback en eerdere taakslotwrites zijn daarin al gebeurd.
De actie begint met flags `2000`, hoek `00fe`, snelheid `0013` en ingang
`738a`. De oorspronkelijke-instructievergelijking levert:

| Fase | Aantal yields | Voortzetting na `974` |
|---|---:|---|
| Draaien | 41 | `73f6` |
| Vlucht | 16 | `72c4` |
| Grond | 180 | `7304` |
| Opstaan | 37 | `7380` |
| Echt vervolg | geen extra yield | `6fa8` in interval 275 |

Geluid `80` valt in interval 1, geluid `8e` in interval 58 en callback-
herregistratie in interval 269. In de native teamhost worden de **274 yields
op updates 4278..4551** uitgevoerd; update **4552** hervat de normale
officialloop. De rechts-proef bereikt later ook echt `71ea`: 259 yields
op **7549..7807**, normale hervatting op **7808**. Zie het gerichte
[M16-hostrapport](../build/pwrgoal/m16-host/validation.json).

## 6. Natuurlijke MAME-opname en afbakening

De ongewijzigde MAME-opname
[official-contact-005](../captures/official-contact-005/run.json) bereikt
`71ea` zelfstandig vanuit attractmode. Er zijn **266 opeenvolgende
intervallen**, inclusief de echte laatste `6fa8`-grens. De opgenomen route
gebruikt de verticale variant 48 en heeft 265 yields. De opname wijzigt geen
spel-RAM, ROM of CPU-registers.

De aparte vergelijking controleert het volledige 256-byte officialrecord,
bytes `410150..151`, D5/D6/D7/A3, iedere oorspronkelijke yield/returnlocatie,
de werkelijke callbackregistratiewrite en de audio-producer-RAM/shared bytes.
Alle **115 zichtbare spriteaanvragen** zijn ook vergeleken op graphic-ID,
renderwoord, geprojecteerde X/Y, D4 en A0. De oorspronkelijke projectie
`45fa/4580/4730` wordt daarbij expliciet als invoer voor de vertaalde
clip/cache-adapter uitgevoerd. Dat is geen claim dat de hele F3-renderer of
de projectie nu als nieuwe C-module is teruggewonnen.

De eerdere pogingen `001..004` blijven compleet bewaard. `001` liep vast
vóór de trace-trigger en bereikte de tijdslimiet. `002` en `003` bereikten
de frame-1000-trigger en het `738a`-breakpoint, maar geen ingang vóór hun
180-secondenlimiet. Voor die pogingen is geen volledig onderzocht frame-
eindpunt vastgesteld. `004` verifieert de begrenzing op frame 1200 zonder
actiehit. Het succes van `005` is uitsluitend bewijs voor de werkelijk
bereikte `71ea`-route. De specifieke ingang `738a` blijft onafhankelijk
gedekt door de oorspronkelijke-instructiesuite en de native uitvoering.

## 7. Assets en visuele controle

De [beeldgalerij](../build/pwrgoal/official-contact/gallery.html) bevat
**238 verschillende originele graphic-ID's**, uitsluitend renderwoord nul.
Zij omvat beide val-/opstaanvarianten, alle vier richtingen, de acht
draaibeelden en de vijftien gepaarde alternatieve poses. De ruwe tabellen,
count/pose-woorden en groepsindeling staan in
[animations.json](../build/pwrgoal/official-contact/animations.json).

De incrementele exporter voegt eigen atlaspagina's toe en houdt alle
bestaande 23.074 croprecords en twaalf oude PNG-pagina's exact intact.
De nieuwe officialpagina's blijven gescheiden van de gelijktijdig toegevoegde
64 front-ball-ID's met zes renderwoorden. De globale manifest bevat daarna
23.696 records voor 4.381 verschillende IDs.

Het [exportbewijs](../build/pwrgoal/official-contact/animation-validation.json)
en [galerijbewijs](../build/pwrgoal/official-contact/asset-review-validation.json)
controleren alle 238 RGBA-crops, oorspronkelijke ankers en alle achttien
galerijkeuzes met de daadwerkelijk geleverde JavaScript. Alle elf
contactbladen zijn daarna rechtstreeks
[visueel bekeken](../build/pwrgoal/official-contact/visual-review.json).
De canvascontrole is geen browserlayouttest. Het vaste capturepalet en de
statische inventaris vervangen de timingproeven niet.

## 8. Gericht opnieuw uitvoeren

```bash
python3 scripts/validate_official_contact.py
python3 -m powergoal.m16_reaction_animations
node scripts/review_m16_reaction_assets.cjs
```

De eerste opdracht controleert standaard ook de bewaarde natuurlijke
opname `official-contact-005`. Een nieuwe natuurlijke opname vereist een
nieuwe, lege uitvoermap:

```bash
python3 scripts/capture_official_contact.py \
  --out captures/official-contact-next --entry 0x71ea \
  --max-frame 18000 --timeout 180
```

De runner bewaart mislukte of onderbroken pogingen als zodanig. Een nieuwe
capture is geen vereiste om een bestaande bronvaste opname opnieuw met C te
vergelijken. Na wijzigingen aan code of bewijs moet de assemblyviewer vanuit
de actuele routinekaart opnieuw worden opgebouwd.
