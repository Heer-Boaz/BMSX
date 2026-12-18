# Contactsprong `0x32bd8` en slachtofferreactie `0x16ab2`

De M10-uitbreiding voert de in M9 werkelijk bereikte veldspeleractie
**`0x032bd8`** volledig uit. De actie zet een reactie bij de gekozen tegenstander
klaar, kan diens balbezit overnemen, tekent vier voorbereidingsupdates, maakt
een korte sprong met tien hoogtebeelden en tekent zes herstelupdates. Daarna
keert zij met de oorspronkelijke **`RTS` op `0x032cd6`** terug naar haar
aanroeper. De direct aangevraagde slachtofferreactie **`0x016ab2`** valt
voorwaarts, landt, ligt en staat op, tot haar echte reset-sprong naar
**`0x014ba8`**.

De naam *contactsprong* beschrijft de aantoonbare contactwrites en hoogteboog.
Een aanvullende betekenis als overtreding, specifieke voetbalregel of
blessure wordt hiermee niet afgeleid. Caller, registers, gehele actie,
slachtofferreactie en terugkeergrenzen zijn gekoppeld aan originele assembly.

## Code en uitvoeringsbewijs

| Bestand | Inhoud |
|---|---|
| [`logic/recovered_contact_action.c`](../logic/recovered_contact_action.c) | Volledige `32bd8`-actie, woordbeweging, directe bodyselectie en echte return |
| [`logic/recovered_contact_action.h`](../logic/recovered_contact_action.h) | Coroutine-state met levende D6/D7 en callback-/claim-/renderuitvoer |
| [`logic/recovered_player_reaction.c`](../logic/recovered_player_reaction.c) | Aanvullende ingang `16ab2` met bestaande gedeelde lig-/opstaart |
| [`routine-map.json`](../build/pwrgoal/contact-action/routine-map.json) | Oorspronkelijke code- en dataintervallen, bytehashes, C-functies en callers |
| [`validation.json`](../build/pwrgoal/contact-action/validation.json) | **19.140** instructievergelijkingen; **21 + 87** natuurlijke MAME-intervallen |
| [`scripts/validate_contact_action.py`](../scripts/validate_contact_action.py) | Oracle, volledige coroutines, gekoppelde native invoer en natuurlijke vergelijking |
| [`scripts/capture_contact_action.py`](../scripts/capture_contact_action.py) | Runner voor de oorspronkelijke actie of haar direct gekoppelde slachtoffer |
| [`captures/contact-action-002/run.json`](../captures/contact-action-002/run.json) | Natuurlijke contactsprong, echte callerstack en 21 intervallen |
| [`captures/contact-victim-001/run.json`](../captures/contact-victim-001/run.json) | Het slachtoffer van hetzelfde natuurlijke duel, 87 intervallen |
| [`captures/contact-action-native-m9-boundary/provenance.json`](../captures/contact-action-native-m9-boundary/provenance.json) | Native M9-grensfixture; expliciet geen MAME-capture |

De oude achterwaartse reactie behoudt haar eigen
[15.994 regressiegevallen en 87 natuurlijke intervallen](../build/pwrgoal/player-reaction/validation.json).
Die suite is opnieuw uitgevoerd op de uitgebreide bron. De beide bewijssets
hebben afzonderlijke scope: de nieuwe `16ab2`-ingang is geen impliciete claim
van het oude M9-rapport.

## Werkelijke ingang en terugkeeradres

De M9-teamhost bereikte `0x032bd8` met inputmasker 8 na **1.192 complete
updates**, bij actor **`0x4133c8`**. Zijn `+0x7a` wijst naar actor
**`0x4125c8`**, die ook eigenaar in `0x411b8a` is. Het slachtofferflagwoord
is `0x00c1`: de geteste beschermingsbit 5 van `+0x01` staat uit en bezitsbit 6
staat aan. Het globale matchwoord is nul. Dit is een vastgelegde native
invoertoestand, inclusief de eerder door de M9-host berekende projectiecache,
en vormt een reproduceerbare gerichte test.

De concrete route loopt door de verdediging: teambyte `+0x18` is niet nul,
actorstate `+0xbc` is `0x0130` en `+0xbe` is `0x0315ba`. De gedeelde
bewegingsstaart op `0x02fa86` voert facing, beweging en `0x0050f0`-contactkeuze
uit, waarna **`0x02fab0` naar `0x017aa4` springt**. Die router kan bij
selector 2 of 3 naar `0x032bd8` springen, op basis van teambyte `+0x19` of
de oorspronkelijke vergelijking van byte-statistieken en randombyte.
De bestaande `powergoal_ai_animation_route` bewaart die keuze.

`32bd8` initialiseert haar eigen D6/D7 en herlaadt de tegenstander uit
actor `+0x7a`. De eerder levende D0/D1/A0 van de router zijn geen verborgen
actieparameters. A2 is de actor; A5 is de oorspronkelijke werkstatebasis.

| Aanroeper | Oorspronkelijke stapeling en staart | Hervatten na `RTS32cd6` |
|---|---|---|
| Verdedigende AI | `2f7b2` roept `3127e` aan; beweging en contactrouter zijn staartsprongen | Return **`2f7b8`**, daarna `BRA2f77e`; dezelfde actorupdate, zonder keuzereset |
| Aanvallende AI | `2f7aa` roept `30c48` aan; dezelfde beweging/contactstaart | Return **`2f7b0`**, daarna `BRA2f77e`; dezelfde actorupdate |
| Menselijke beweging | `14c0c` doet `BSR14c18`; `14cc8` roept contacthelper `50f0` aan; `14cce` springt naar `17aa4` | Return **`14c10`**, daarna `BRA14bf0`; oorspronkelijke hoogteclear en eigenaardispatch dezelfde update |

De menselijke staart voert hierbij geen `14ba8`-reset uit. Ook een universele
AI-keuzereset hoort niet bij deze return. Andere attract-/actorprogramma's
houden hun eigen callercontract; een onbekende caller wordt niet op grond
van deze tabel vervangen.

De natuurlijke MAME-capture bereikt onafhankelijk actor **`0x4132c8`** met
tegenstander **`0x4126c8`**. Haar oorspronkelijke stack bevat daadwerkelijk
`0x02f7b8`, en de laatste capture stopt na de uitgevoerde `RTS` op dat adres.
Deze andere actors zijn geen herlabeling van de native M9-fixture.

## Contact, callback en balbezit

De ingang zet actorflag bit 5, snelheid `+0x88 = 0`, facing uit
bewegingsrichting `+0x5c`, actorhoogte nul en hoogteaccumulator `+0x9a = 0`.
Zij initialiseert **D6 = 20** en **D7 = 14**. Daarna leest zij de tegenstander
uit `+0x7a`.

Wanneer tegenstanderbyte `+0x01` bit 5 bevat, of het globale matchwoord op
`0x410090` niet nul is, wordt alleen het contactgedeelte overgeslagen. De
voorbereiding, sprong en herstel blijven lopen. Op het contactpad is de
oorspronkelijke volgorde:

1. Schrijf aanvallerfacing naar zowel `+0x5e` als `+0x5c` van het slachtoffer.
2. Zet `0xc000` in het slachtofferflagwoord, pendingbit **6** in `+0x3c` en
   de aanvallerpointer op slachtoffer `+0x82`.
3. Roep **`0x000b8a`** aan met het slachtoffer-ID uit `+0x22`.
4. Vraag geluid **`0x006a`** aan.
5. Test bezitsbit 6 van slachtofferbyte `+0x01`. Indien gezet: voer
   **`0x02b22a`** uit om de bal over te nemen en plaats bal-X/Y bij de
   aanvaller; de balrichting wordt diens `+0x5c`.
6. Teken het eerste voorbereidingsbeeld en yield met wachtwoord 1.

De balclaim gebruikt de bestaande, instructiegetoetste helper. Zij behoudt
de originele eigenaarflags, eigenaarpointer, bezitsgeschiedenis en
balvelden; ook het pad waarop de actor al eigenaar is blijft exact. Het
event `claim_called` betekent dat de oorspronkelijke helper is aangeroepen.
De actie laat de verdere balloop aan de oorspronkelijke taakvolgorde over.

De callback roept de valreactie niet recursief binnen de sprongfunctie aan.
`b8a` transporteert de geregistreerde handler naar de opgeslagen taakcontext
van het slachtoffer. Wanneer dat actorprogramma vervolgens loopt, selecteert
dispatcher `168d6` pendingbit 6 en komt via tabel `168fe` bij **`16ab2`**.
Het oorspronkelijke indirecte `JSR` legt **`16948`** op de stack. Lagere
pendingbits worden daarbij door bit 6 voorafgegaan.

De host onderbreekt alleen de continuation van het slachtoffer. De aanvaller
behoudt zijn eigen D6/D7 en loopt door. De native M9-fixture heeft het
slachtoffer eerder in de roster-volgorde dan de aanvaller; zijn nieuwe reactie
begint daardoor bij zijn volgende actorupdate. De module voegt zelf geen
algemene extra wachttijd toe.

## Sprongbeweging en echte yieldgrenzen

`0x032cd8` schrijft D6 naar actor `+0x04`, berekent de oorspronkelijke
Q14-richtingsdelta via `0x002062` en telt die met `ADD.W` op bij actor-X/Y.
Daarna telt zij D7 op bij het **woord** op `+0x9a`, doet **`ASR.W #1`** op
die accumulator en schrijft het resultaat als actorhoogte. Ten slotte neemt
D6 met 2 en D7 met 3 af. Beide levende registers worden over de originele
yields bewaard. Deze directe beweging roept geen extra veldbegrenzing aan.

```asm
032CEE: DF6A009A         add.w   D7, ($9a,A2)
032CF2: 302A009A         move.w  ($9a,A2), D0
032CF6: E240             asr.w   #1, D0
032CF8: 3540000A         move.w  D0, ($a,A2)
032CFC: 5546             subq.w  #2, D6
032CFE: 5747             subq.w  #3, D7
```

De rekenbreedte en signed negatieve landingstest zijn relevant bij wrapping,
negatieve impulsen en de laatste stap. De C-code bewaart het oorspronkelijke
16-bit resultaat en voegt geen floatingpointboog of geschatte duur toe.

Voor de normale, ononderbroken actie zijn de intervallen:

| Intervallen | Fase | Hoogte | Originele tekenaanvraag |
|---|---|---|---|
| 1–4 | Voorbereiding, actorpose `+0x5a = 3` | 0 | Grondbody `1796e`, directe basis `0x0f94`; geen schaduw |
| 5–14 | Sprong, actorpose 0 | `7, 12, 16, 19, 20, 19, 17, 14, 9, 2` | XYZ-body `17960`, directe basis `0x13d1`, daarna grondschaduw `177fa` |
| 15–20 | Herstel, actorpose 3 | 0 | Grondbody `1796e`, directe basis `0x0f94`; geen schaduw |
| 21 | Afsluiting | Geen extra beeld of yield | Eventueel balbit 3 wissen, daarna echte `RTS32cd6` |

**Interval 15 voert eerst nog een bewegingsstap uit.** De accumulator wordt
`0xfff5` en de rekenkundige halvering geeft hoogte `0xfffa` (−6). De negatieve
test bereikt de landingsstaart: snelheid en actorhoogte worden nul,
actorflag bit 5 wordt gewist en het eerste herstelbeeld volgt **dezelfde
interval**. Er is geen extra negatievehoogtebeeld of landing-yield.
De accumulator blijft `0xfff5`; D6/D7 eindigen als `0xfffe` en `0xffed`.

Voorbereiding en herstel gebruiken `SUBQ.W` gevolgd door `BMI`. Dat
verschilt van de DBRA-tabellen van de slachtofferreactie. De tests controleren
normale eindes en woorden rond `0x8000` en `0xffff`.

## Body, richting en grondschaduw

Beeldhelper **`0x032d02`** leest de oorspronkelijke actorpose. Bij pose nul
gebruikt zij basis `0x13d1` en `17960`; bij een andere pose gebruikt zij
`0x0f7c + (pose << 3)` en `1796e`. Voor de daadwerkelijke voorbereiding en
het herstel geeft pose 3 dus `0x0f94`.

Dit is een **directe basis**, zonder LOD-basistabel. Beide helpers voegen
de oorspronkelijke richtingindex toe: tel 16 op bij uitsluitend de lage
facingbyte, behoud de hoge byte en voer daarna `LSR.W #5` uit. Het
renderwoord blijft actor `+0x20`.

`17960` projecteert de actuele XYZ na de bewegingsstap. Vervolgens vraagt
`177fa` schaduwgraphic **`0x03d5`** aan op dezelfde XY op de grond, met
renderwoord nul. De body kan door zijn eigen cliptest buiten beeld vallen
terwijl de afzonderlijke schaduwaanroep nog steeds plaatsvindt. `1796e`
gebruikt grondprojectie en vraagt geen extra schaduw aan.

Native events bewaren daarom `render_helper`, `render_base`,
`render_height`, XY, facing en `shadow_requested`. Het gewone
`player.render_table` is voor deze directe beelden nul; de host mag dat
niet als een gewone loopanimatie interpreteren. De bijbehorende
[AI-animatie-export](ai-animation.md) en read-only imagehelper beheren de
graphic-ID's en samengestelde assets; wereldhoogte blijft runtime-invoer.

## Voorwaartse slachtofferreactie `0x16ab2`

De nieuwe ingang gebruikt dezelfde state- en eventstructs als de
[achterwaartse M9-reactie](player-reaction.md), maar behoudt haar eigen
oorspronkelijke verschillen:

| Onderdeel | `16ab2` voorwaarts | `16b66` achterwaarts |
|---|---|---|
| Eerste bewegingsrichting | Volledig facingwoord `+0x5e → +0x5c` | Lage facingbyte + `0x80`, hoge byte behouden |
| Bewegingssnelheid | Iedere valupdate opnieuw **16** | Ingang zet **2** |
| Bewegingshelper | **`16f30`**, beweging én facingcorrectie | **`16f38`**, beweging |
| Valbodytabel | **`16aaa`** | **`16b5e`** |
| Tellerdata | **`16b50`** | **`16c6a`** |
| Sprong naar ligstaart | `16b44 → 16c16`, zonder extra richtingswrite | Eerst facing terug naar `+0x5c`, daarna `16c16` |

De voorwaartse bodybases zijn `0x082a / 0x106c / 0x106c / 0x171a`.
De tellers `2, 8, 8, 3, 3, 3, 0xffff` betekenen **3 / 9 / 9 / 4 / 4 / 4**
updates: samen **33 valbeelden**, met de bestaande poses 0–5 op `16c78`.

Ook `16ab2` zet actorflag bit 7, roept voorwaardelijke balvrijgave `2b288`
aan, initialiseert **D4 = 1** en actorimpuls **32**, en bewaart D4 over
yields. De hoogtelus is dezelfde woordlus als de M9-reactie. De maximale
hoogte is **145** op valupdates 11 en 12; geluid **`0x006d`** hoort bij
landing op valupdate **21**. Het actorhoogteveld wordt pas na beweging uit
D4 geschreven. De aanvallerpointer `+0x82` blijft bewaard, maar is geen
gelezen parameter van deze reactie.

Daarna volgen dezelfde ligduur van actorbyte `+0x46` plus één, of 121 bij
globale mode 3, en **35 opstaanupdates**. De ligbody gebruikt grondhelper
`17a3a`; opstaan tekent via `17368` op de in D2/D3 bewaarde XY vóór de
beweging. Na opstaan worden pendingwoord `+0x3c` en actorbits 7/6 gewist.
De routine springt naar **`14ba8`**, zodat de oorspronkelijke `16948`-return
niet meer wordt uitgevoerd. Reset en dispatch behoren tot dezelfde update.

## Gerichte vergelijking met originele instructies

| Testgroep | Gevallen |
|---|---:|
| Contactguards, callback, geluid en bezitsclaim | 2.048 |
| Sprongbeweging, wrapping woorden en landing | 4.096 |
| Signed tellereindes en bezitstest bij return | 32 |
| 192 complete contactsprongen, inclusief bezitverandering tijdens herstel | 4.032 |
| Echte action-RTS en AI-/menselijke callerstaarten | 6 |
| Bit-6-dispatch naar `16ab2`, inclusief lagere pendingbits | 4 |
| Voorwaartse richting, eerste beweging en conditionele balvrijgave | 1.024 |
| Live D4, hoogte-/impulsgrenzen en facingcorrectie | 576 |
| 48 volledige voorwaartse reacties, inclusief wijzigingen tussen yields | 7.214 |
| Gekoppelde aanvaller/slachtoffer uit de native M9-grens | 108 |
| **Totaal** | **19.140** |

De oracle voert de originele spelinstructies uit. Callback-, body-, schaduw-
en geluidsbodies zijn benoemde uitvoergrenzen. Iedere oorspronkelijke write
wordt op adres en breedte gecontroleerd; alle **128 KiB Work RAM** worden
vergeleken buiten begrensde synthetische callstackruimte. Dat bewijst de
uiteindelijke payloads en eventvolgorde, niet dat de compiler dezelfde losse
machine-stores in dezelfde volgorde produceert.

Volledige coroutines behouden hun originele registers, stack en voortgang
over alle echte `974`-yields. De tests controleren wachtwoord 1, D6/D7 voor
de sprong en D4 voor de val. Gerichte randwaarden bewijzen rekenbreedte en
branches; zij beweren niet dat iedere willekeurige RAM-combinatie natuurlijk
in een wedstrijd voorkomt.

De gekoppelde M9-fixture laat beide coroutines op gedeeld RAM in de
roster-volgorde lopen. De aanvaller voltooit zijn 21 intervallen terwijl het
slachtoffer onafhankelijk verdergaat; diens reset volgt op buitenupdate 87.
Deze vergelijking voert alleen beide actorprogramma's uit. Andere actors en
de balloop zijn expliciete externe invoer, en deze native fixture wordt niet
als oorspronkelijke MAME-opname gepresenteerd.

## Natuurlijke MAME-captures

Beide capture-runs beginnen bij **exact hetzelfde oorspronkelijke duel**:
hun complete `contact_origin-workram.bin` heeft dezelfde SHA-256, gecontroleerd
in `natural_capture_pair` van het rapport. De runner wijzigt geen game-RAM,
ROM, CPU-registers of inputpoorten; alleen debuggerbreakpoints en temporaries
worden ingesteld. Natuurlijke taakupdates tussen intervallen komen uit de
opgeslagen vóór-snapshots.

| Capture | Gecontroleerde uitvoering | Work RAM per interval | Gedeelde soundproducerbytes |
|---|---|---:|---:|
| `contact-action-002` | 21 intervallen, actor `4132c8`, werkelijk return `2f7b8` | **1.102** | **2.046** |
| `contact-victim-001` | 87 intervallen, actor `4126c8`, stackedreturn `16948`, reset `14ba8` | **706** | **2.046** |

De actievergelijking omvat haar actorrecord buiten de 12 projectiecachebytes,
het volledige slachtoffer- en balrecord, bezitsgeschiedenis, eigenaarvelden,
het globale actieveld en main-CPU-soundstate. De slachtoffervergelijking
omvat actor-/balstate en soundstate. Body-, schaduw-, callback-, claim-,
release- en geluidsargumenten worden in oorspronkelijke volgorde vergeleken.

De twee bytes op **`0xc00482`** zijn de consumercursor van de onafhankelijk
lopende audio-CPU. Zij veranderen bij de aanvaller op interval 1; bij de
slachtoffercapture blijven zij gelijk. Het rapport bewaart de werkelijke
waarden en sluit deze twee bytes uit van de producerclaim. De overige
2.046 gedeelde bytes komen exact overeen met de bestaande soundproducer.
Projectiecache, oorspronkelijke schedulerstacks, renderpools, volledige
F3-pixels en gemixte audio blijven buiten deze subsystemclaim.

`contact-action-001` bewaart een eerdere loaderfout door een relatief
librarypad. Daarbij is geen spel uitgevoerd. Het voltooide natuurlijke
actiebewijs gebruikt `contact-action-002`. De validator controleert de
capture-inventarissen en bewaart de hashes van de werkelijk gecompileerde
bronnen, headers, validators en gebruikte invoerbestanden. Bronwijzigingen
tijdens de run worden afgewezen.

## Herhalen en integreren

Vanuit de projectmap:

```bash
PYTHONPATH=../powergoal-deps python3 scripts/validate_contact_action.py
PYTHONPATH=../powergoal-deps python3 scripts/validate_player_reaction.py
```

Nieuwe natuurlijke captures gebruiken ieder een lege uitvoermap:

```bash
LD_LIBRARY_PATH=/absoluut/pad/naar/mame-libraries \
python3 scripts/capture_contact_action.py \
  --mame /absoluut/pad/naar/mame \
  --kind action --out captures/contact-action-new

LD_LIBRARY_PATH=/absoluut/pad/naar/mame-libraries \
python3 scripts/capture_contact_action.py \
  --mame /absoluut/pad/naar/mame \
  --kind victim --out captures/contact-victim-new
```

Het loaderpad moet absoluut zijn: MAME start vanuit de geïsoleerde capturemap.
Geef de twee nieuwe mappen daarna aan de validator met `--action-capture`
en `--victim-capture`.

Voor hostintegratie:

- Start `powergoal_contact_action_begin` wanneer de bestaande contactrouter
  daadwerkelijk `32bd8` retourneert. Ga in dezelfde actorupdate verder naar
  `powergoal_contact_action_tick`; een voorafgaande gewone render-yield hoort
  daar niet tussen.
- Bewaar de oorspronkelijke AI-/menselijke caller. Verwerk callback, sound en
  claim in hun vastgelegde volgorde. De core heeft de oorspronkelijke
  slachtoffer- en bezitswrites al uitgevoerd; voer die niet nogmaals uit.
- Bewaar bodybasis, helper, hoogte en grondschaduw afzonderlijk. De nieuwe
  read-only imagehelper kiest de directe graphic-ID zonder een LOD-tabel te
  veronderstellen.
- Dispatch `receive.external_entry == 16ab2` naar de bestaande
  `powergoal_player_reaction_tick`, met de nieuwe ingang en ongewijzigd
  event-/statecontract. De reactiontick begint dezelfde slachtofferupdate
  waarin de pending dispatcher haar kiest.
- Bij `finished` met `32cd6` hervat de behouden caller dezelfde update.
  Bij slachtoffer-einde `14ba8` voert de host de bestaande reset en dispatch
  dezelfde update uit. Nieuwe onbekende actie-/calleradressen blijven expliciet.

De module reconstrueert hiermee beide betrokken actoracties. De algemene
taakplanner, volledige beeldqueue, camera, verdere duelvarianten en andere
pending reactietargets behouden hun eigen grenzen en bewijs.
