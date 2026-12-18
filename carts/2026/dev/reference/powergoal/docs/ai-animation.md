# Animaties bij veldspeler-AI, contact en hervattingen

`logic/recovered_ai_animation.c` reconstrueert de oorspronkelijke keuze tussen
loop- en contactbeelden, aanvullende looptellers, de tweelaagse contactanimatie
en de body-/schaduwkeuze van de staande luchtbalactie en de complete contactactie vanaf `0x32bd8`. De exports bevatten
ook de oorspronkelijke grondduel- en opstaareeksen en de val-, lig- en
opstaabeelden van beide slachtofferreacties voor de aparte actiecontrollers.
M11 voegt de oorspronkelijke aanloop-/richthelpers, beide hoekschopreeksen
en de afzonderlijke hervattingsmarkeringen toe. M12 voegt de twee complete
hoge-balroutes met eigen XYZ-/clip-/schaalkeuze en gedeeld herstel toe; zie
[de volledige beeld- en assemblykoppeling](high-ball-animation.md).
M13 voegt de oorspronkelijke `0x10d52`-looponderlaag, officialhelpers
`0x7b76`/`0x7ba2`, acht gedekte doelpuntbeeldprogramma’s en het directe
aftrapwachtbeeld `0x11b8` toe; zie [doelpuntbeelden en assembly](goal-animation.md).
ROM-tabellen en byte-/wordoverflow blijven behouden. De camera, spritewachtrij
en paletweergave zijn afzonderlijke onderdelen.

De module is op **25.248 gevallen** met de oorspronkelijke MC68020-instructies
vergeleken. **178.724 writes** en **26.330 spriteverzoeken** zijn gecontroleerd,
met nul onverwachte schrijftoegangen. Het rapport staat in
`build/pwrgoal/ai-animations/original-instruction-validation.json`.

## C-functies en broncode

| C-functie | Oorspronkelijke code | Contract |
|---|---|---|
| `powergoal_ai_animation_route` | `0x17aa4..0x17baa`, met aparte dispatchtabellen | Kiest de oorspronkelijke teken-/contactingang en bewaart de writes naar `+0xfd` en `+0x60` |
| `powergoal_ai_animation_tick` | `0x15634`, `0x1563c`, `0x156f0`, `0x32d26`, `0x32ddc`, `0x32e78` | Eén update met pose, fase, contactteller en eventueel geluidsevent |
| `powergoal_ai_contact_action_images` | `0x32d02..0x32d26`, `0x17960..0x179c4`, `0x177fa..0x17818` | Directe pose-ID en facing; XYZ-body met grondschaduw bij posewoord nul, anders grondbody zonder schaduw; geen RAM-writes of LOD-tabel |
| `powergoal_ai_contact_offset` | `0xdad4..0xdb1a` | Offset uit detailniveau, richting, lichaamsfase en schaalwoord |
| `powergoal_ai_aerial_images` | `0x3244e..0x32470`, `0x179d0..0x17a38`, `0x177fa..0x17814` | Oorspronkelijke body-/schaduwargumenten; projectie, projectiecache en wachtrijen blijven externe grenzen |
| `powergoal_ai_high_ball_images` | `0x31e82..0x31ef2`, `0x321d0..0x32242`, schaduw `0x177fa..0x17818` | Leesfunctie voor beide eigen zeswoordselectors, letterlijke pose, volledige bronprojectieschaal, gezamenlijke body-/schaduwclip en oorspronkelijke renderwoorden |
| `powergoal_ai_restart_body` | `0x10dd6..0x10e0a` | Directe basis plus afgeronde lage facingbyte; volledig renderwoord en oorspronkelijke cliptest; geen writes of yield |
| `powergoal_ai_restart_walk_tick` | `0x10d24..0x10d4c`, `0x10d52..0x10d70`, `0x10d7c..0x10dc8`, gedeeld `0x10dd6..0x10e0a` | Oorspronkelijke zes- of driewoordselector, fase en snelheidskopie vóór clipping; `0x10d52` negeert keeperbit5; de levende D6-uitvoer blijft afleidbaar uit de geschreven fase |
| `powergoal_ai_official_tick` | `0x7b76..0x7b94`, `0x7ba2..0x7bd4`, `0x7bec..0x7c24` | Vroege clip vóór writes; officialfase `+0x36`, snelheid `+0x30`, lage facingbyte `+0x2d`, renderwoord0 en zichtbare cache `+0x28/+0x2a` |

De exacte codebereiken, tabellen, gedeelde C-helper en expliciete grenzen staan
in `build/pwrgoal/ai-animations/routine-map.json`. De gewone loopfase wordt
gedeeld met `powergoal_walk_animation_tick`, waarvan het instructiegebied
`0x17116..0x1716e` eerder afzonderlijk is gereconstrueerd.

`0x17aa4` ontvangt de selector van nabijheidsroutine `0x50f0`. Het andere
actorrecord is de oorspronkelijke A0-pointer; in de normale keten komt die
uit actor `+0x7a`. Een pending byte op `+0xfd` wordt gewist en selecteert met
zijn teken een contactlaag. Zonder die byte wordt een niet-nulle `+0x60`
verminderd en een bijzondere loopfase gekozen. De andere beslissingen behouden
hun signed-byteverschuivingen en randomvergelijkingen. Als de echte code
`0x32bd8` kiest, voert de aparte [contactactiecontroller](contact-action.md) die vervolgactie uit; deze animatiemodule levert haar oorspronkelijke beeldargumenten.

## Beeldfamilies

| Familie | Bron | Fase en timing |
|---|---|---|
| Gewoon lopen | `0x156f0`, `0x17116` | Snelheidsafhankelijke fase via de bestaande loophelper |
| Contact, twee zijden | `0x15634`, `0x1563c` | Bewegend lichaam plus laag met eigen `+0xae/+0xaf`-fase en `+0xb2`-teller van twaalf updates |
| Bijzondere loopfase | `0x32d26` | Unsigned snelheid min een achtste en een zestiende; minimale tussenwaarde tien; fasegrens `0x40` |
| Langzame loop | `0x32ddc` | `max(1, snelheid >> 2)` bij de fase; fasegrens `0x50` |
| Formatiehouding | `0x32e78` | Eén basispose met acht richtingen |
| Lob-/pasvoorbereiding | `0x15788`, duurwoorden `0x14fda` | Vier poses, `2/1/1/3` updates |
| Lob-/pasuitzwaai | `0x15780`, duurwoorden `0x15944` | Zeven poses, `3/3/5/3/3/3/3` updates |
| Grondduel | `0x15b10`, duurwoorden `0x15b96`, caller `0x1761a` | Zes poses met `3/3/4/17/6/6` updates |
| Opstaan na grondduel | `0x15caa`, duurwoorden `0x15cc0`, caller `0x15cb2` | Twee poses met `7/7` updates |
| Complete contactactie | `0x32bd8`, beeldhelper `0x32d02` | Vier start-, tien sprong- en zes herstelupdates; directe bases `0x0f94` / `0x13d1`, alleen tijdens de sprong een grondschaduw |
| Voorwaartse valreactie na contact | `0x16aaa`, duurwoorden `0x16b50`, posewoorden `0x16c78`, caller `0x16ab2` | Zes poses met `3/9/9/4/4/4` updates; deelt daarna lig- en opstaareeks |
| Valreactie na een treffer | `0x16b5e`, duurwoorden `0x16c6a`, posewoorden `0x16c78`, caller `0x16b66` | Zes poses met `3/9/9/4/4/4` updates; body op oorspronkelijke hoogte, schaduw op de grond |
| Blijven liggen | `0x16c06`, caller `0x16c16` | Eén pose; actorbyte `+0x46` plus één update, of 121 updates bij globalwoord `+0x90 == 3` |
| Opstaan na de val | `0x16c0e`, duurwoorden `0x16b48`, caller `0x16c48` | Drie poses met `17/9/9` updates |
| Staande luchtbalactie, twee zijden | `0x32472`, `0x3247a`, caller `0x3244e` | Zes poses met maximaal `14/5/7/5/5/12` updates; vroeg balbezit kan de eerste pose verkorten of overslaan |
| Aanloop naar hervattingspunt | `0x10d7c`, zes bases op `0x10d70` | Woordgewrapte fase plus `snelheid >> 3`, unsigned grens 80; voorbeeldcyclus 40 updates bij snelheid 20 |
| Rondstappen bij richten | `0x10d24`, zes bases op `0x10d18` | Dezelfde fasestaart met andere oorspronkelijke veldspelerbases; bit 5 kiest de drie keeperbases |
| Hoekschop, eerste trapreeks | Bases `0xe3b8`, count-/posewoorden `0xe3be` | Elf poses, 65 tekenupdates; vrijgave op tekenupdate 30 |
| Hoekschop, tweede trapreeks | Bases `0xe3b8`, count-/posewoorden `0xe3ec` | Tien poses, 59 tekenupdates; vrijgave op tekenupdate 24 |
| Hoge-balroute `0x31c52` / `0x31c5a` | Helper `0x31e82`, tabel `0x31ef2`, herstel `0x32e9a` | Complete referentie van 86 tekenupdates zonder vroeg balbezit; daarna echte RTS op interval 87 |
| Hoge-balroute `0x31f16` / `0x31f1e` | Helper `0x321d0`, tabellen `0x32242` / `0x32252`, herstel `0x32ee8` | Complete referentie van 85 tekenupdates zonder vroeg balbezit; daarna echte RTS op interval 86 |

| Doelpuntlooponderlaag | `0x10d52`, drie bases `0x10d4c` | Zelfstandige bewegende onderkant; faseklok als `0x10d7c`, bovenlaag komt uit het actorprogramma |
| Scheidsrechter stilstaan/lopen | `0x7b76`, `0x7ba2`, bases `0x7b66` / `0x7b94` | Eigen actorvelden en vroege clip; 40-updatevoorbeeld bij snelheid20, uitsluitend renderwoord0 |

De lob-/pas-, luchtbal-, grondduel- en valreactiefamilies zijn assets voor de afzonderlijke
actiecontrollers; deze animatiemodule voert zelf hun balrelease of keuzes niet uit.


### Hervatting: aanloop, richten en de echte hoekschopreeksen

De drie LOD-bases voor de eindtrap zijn `0x09dc`, `0x0d62` en `0x1281`.
De tabel op `0xe3be` bevat poseoffsets `0x00, 0x08, …, 0x50`; de tabel op
`0xe3ec` slaat `0x18` over. Alle durationwoorden zijn 6, met `0x8006` als
vrijgavemarker. De eerste counter wordt vóór het eerste tekenen verlaagd:
de volledige reeksen zijn dus **5 + 10 × 6 = 65** en **5 + 9 × 6 = 59**
tekenupdates. De marker geeft vrij op **30** of **24**. De daaropvolgende
interval springt naar reset `0x14ba8`. Aanloop, richtduur, gekozen reeks en
de werkelijke balvrijgave horen bij de afzonderlijke hervattingscontroller.

De bodyhelper `0x10dd6` begint met `MOVEQ 16,D1`, telt uitsluitend actorbyte
`+0x5f` op en verschuift het woord vijf bits. Daardoor wordt de **hoge
facingbyte genegeerd**. De eerdere helpers rond `0x179d0` bewaren die byte
juist bij hun byte-optelling. Het graphic-ID is de woordgewrapte som van de
door de caller geleverde basis en deze richting. Actorwoord `+0x20` wordt
volledig behouden; de helper voegt geen spiegelbit, hoogtevariant, geluid,
baloverlay of grondschaduw toe.

De zichtbaarheidstest op `0x10dee` gebruikt de oorspronkelijke unsigned
woordvoorwaarden `(x + 224) < 448` en `(y + 112) < 368`, beide na 16-bit
wraparound. `powergoal_ai_restart_body` krijgt deze originele geprojecteerde
X/Y expliciet. De native host kan `(0,0)` gebruiken om een **beeldkandidaat**
voor zijn volledige veldweergave op te vragen. Dat is geen bewijs dat de
originele cliptest bij de echte camera ook een sprite vroeg. De oorspronkelijke
projectie, cachewrites en daadwerkelijke zichtbaarheid blijven afzonderlijk.

De twee aanloop-/richthelpers hebben deze volledige selectietabellen:

| Helper | LOD 0/1/2, gewone tak | LOD 0/1/2, actorbyte `+1` bit 5 |
|---|---|---|
| `0x10d7c`, tabel `0x10d70` | `0x0abe / 0x0df2 / 0x1381` | `0x1dad / 0x1ea9 / 0x2124` |
| `0x10d24`, tabel `0x10d18` | `0x0bfa / 0x0eb2 / 0x152c` | `0x1dad / 0x1ea9 / 0x2124` |

Beide tellen `snelheid >> 3` bij het oude fasewoord, met 16-bit overflow.
Een unsigned resultaat van 80 of hoger wordt nul. Vervolgens maskeren zij
de lage fasebyte met `0xf8`, kiezen het beeld en kopiëren de snelheid naar
actor `+4`. **Deze writes vinden ook bij een geclipte body plaats.**
De cliptest komt pas daarna. Er wordt geen voetstaplogica uit een andere
loophelper ingevoegd. De viewer toont één cyclus van 40 updates bij de
expliciete voorbeeldsnelheid 20; dat is geen vaste totale aanloopduur.

Alle 264 mogelijke hoekschop-ID's en alle zes bases van beide loophelpers
zijn geëxporteerd voor de zes ondersteunde bodyrenderwoorden. De bestaande
wachtposes van `0x15510`, met tabellen `0x15500`, `0x15508` en `0x15564`,
waren al compleet aanwezig, inclusief hun vierde vergrote basis. Daarvoor
wordt geen fictieve nieuwe animatiefamilie toegevoegd.

De nieuwe originele-instructietoetsen tellen **3.820 gevallen**, bovenop alle
8.064 behouden M10-gevallen: 1.536 lage-byte/facinggevallen, 1.728 fase-/
selectorgevallen, 300 oorspronkelijke clipranden en 256 ruwe woordgevallen.
De drie hoge facingbytes, alle lage hoekbytes, beide zeswoordtabellen,
woordoverloop en fasewrites buiten beeld worden vergeleken. Alle zes
oorspronkelijke spriteargumenten worden bij de grens van `0x31a0` vastgelegd.

### Hervattingsmarkeringen zijn afzonderlijke sprites

Werker `0x1091a` tekent twaalf afzonderlijke wereldpunten. De oorspronkelijke
projectie `0x4580`, verdubbelde schaal en conversie `0x4716` bepalen hun
rendererargumenten. Deze requests gebruiken renderwoord **0**, sortwoord
**0** en geen bodycliphelper `0x10dee`.

De beeldkeuze bewaart het controllerwoord, verdubbelt alleen zijn lage byte
met `ADD.B`, en telt `0x223` of `0x224` op. Het segmentnummer ten opzichte
van de **signed** teller `0x410798` kiest het alternatief. Bij een negatief
gecached controllerwoord leest de werker de controller van de huidige eigenaar
opnieuw voor volgende punten; het huidige punt gebruikt nog het oude woord
in D0. Ook deze volgorde blijft behouden. Voor AI-controller `0xffff`
levert dit `0x221/0x222`; controllers 0–3 gebruiken `0x223..0x22a`.
Deze tien originele beelden staan alleen in atlaswoord 0 en in de
[afzonderlijke indicatorgalerij](../build/pwrgoal/ai-animations/restart-indicators.html).
Het zijn kleine ronde markeerpunten: lichte/donkere paren in magenta, rood,
blauw, geel en groen, met het oorspronkelijke anker `(8,8)` in 16 × 16 pixels.
Zij zijn geen bodyframes, baloverlays of schaduwen. De galerij toont de twee
alternatieven naast elkaar; die plaatsing is geen oorspronkelijke wereldpositie.
De hervattingscontroller bewaart de twaalf echte punten en hun timing.

### Staande luchtbalactie en oorspronkelijke schaduw

De vier actie-ingangen `0x3225e`, `0x32266`, `0x3226e` en `0x32276` bewaren hun
modus in actorbyte `+0x8a`. Bit 1 kiest de bodytabel op `0x32472` of `0x3247a`;
de actiecontroller bewaart de zes pose-indices in actorwoord `+0x5a`.
De oorspronkelijke `0x179d0` telt daarbij acht beelden per pose en de afgeronde
kijkrichting op. LOD 0 gebruikt altijd het eerste tabelwoord. Bij LOD 1 of 2
kiest een oorspronkelijke projectieschaal kleiner dan `0x20000` het vierde
tabelwoord. Alle vier bases zijn geëxporteerd; de gallery noemt die laatste
keuze **3 (vergrote tabel)**.

Na het bodyverzoek voert `0x177fa` een afzonderlijk schaduwverzoek uit met
graphic-ID `0x3d5` en renderwoord 0. Beide routines lezen dezelfde actuele
actorpositie op `+6/+8` en projecteren op de grond; er is geen aanvullende
wereld- of pixeloffset. Het beeldanker van de schaduw komt uit zijn eigen
oorspronkelijke composietrecord. Het schaduwverzoek blijft ook bestaan als de
body geclipt is. De oorspronkelijke aanroepvolgorde is body, daarna schaduw;
de schaduw gebruikt de afzonderlijke achtergrondwachtrij. De gallery en de
vereenvoudigde host tekenen daarom de schaduwlaag vóór de bodylaag.

De nieuwe functie is bewust een **gedeeltelijk renderercontract**: hij levert
de oorspronkelijke beeldargumenten. Hij schrijft de twaalf oorspronkelijke
projectiecachebytes op `+0x4c..+0x57` niet terug en voert geen F3-wachtrij of
projectieberekening uit. De assemblykaart vermeldt die grens bij de functie.
De actiecontroller in [aerial.md](aerial.md) bepaalt beweging, bezit, balrelease
en pose-/wachttellers. Het uitlezen van de beelden verandert die tellers niet.

De aanvullende 2.496 vergelijkingen toetsen alle vier modi, zes poses,
richtingsafronding, zichtbaarheid, drie detailniveaus, de vergrotingskeuze en
wordoverflow. Alle oorspronkelijke body-/schaduwargumenten en hun
aanroepvolgorde komen overeen. De maximale previewroute heeft 48 updates.
De echte MAME-actie in `captures/aerial-standing-001` heeft door contact tijdens
de voorbereiding 42 tekenupdates met poseaantallen `8/5/7/5/5/12`; het
afzonderlijke actierapport bewaart de volledige begin-/eindstates en events.

### Grondduel: glijactie en opstaan

De hoofdfase van `0x15b18` gebruikt zes poses via `0x1761a` en renderer
`0x179d0`. Tabel `0x15b10` bevat de bases `0x0b66`, `0x143e`, `0x143e`,
`0x1a28`; twee detailniveaus gebruiken dezelfde oorspronkelijke basis.
Actorwoord `+0x58` is hier de pose-index, die de caller met acht vermenigvuldigt.
De duurwoorden op `0x15b96` geven `3/3/4/17/6/6` getekende updates: 39 totaal.

De opstaareeks via `0x15cb2` gebruikt `0x17322`/`0x17368` met bases
`0x0764`, `0x0cba`, `0x0f8c`, `0x1654` op `0x15caa` en de twee duurwoorden
op `0x15cc0`: zeven updates per pose. De pose-offset staat daar in actor
`+0xa4` als nul of acht. Beide renderers bewaren dezelfde oorspronkelijke
byte-afronding van facing en de vierde basis bij de oorspronkelijke vergrotingskeuze.

**De hoofdactie tekent de positie na bewegen; opstaan tekent de positie vóór
bewegen.** De actie-events bewaren daarom de tekenpositie afzonderlijk van de
actorpositie aan het einde van een update. Geen van deze twee callers tekent
een afzonderlijke grondschaduw. De oorspronkelijke stofverzoeken op `0x52be`
blijven effect-events; de gallery voegt geen eigen stof- of schaduwlaag toe.
De complete contact-, bewegings- en geluidsketen wordt door de aparte
actiecontroller bepaald. De gallery toont de oorspronkelijke pose-inhoud en
tabelduur; hij voert die spelbeslissingen niet opnieuw uit.

### Valreactie: twee projecties en een echte hoogtecurve

De reactie vanaf `0x16b66` gebruikt de vier bases `0x0774`, `0x0f9c`,
`0x0f9c`, `0x1664` op `0x16b5e`. De posewoorden `0,1,2,3,4,5` worden met
acht vermenigvuldigd. De zes duurwoorden leveren **33 getekende updates**.
De bodyrenderer `0x179c4` leest actor X/Y én hoogte en gebruikt projectie
`0x45fa`, gevolgd door schaalomzetting `0x4730`. Daarna tekent `0x177fa`
graphic `0x3d5`, renderwoord nul, met dezelfde X/Y maar **hoogte nul** via
grondprojectie `0x4580` en omzetting `0x4716`.

De oorspronkelijke bodyhoogte zit tijdens de coroutine in register D4 en
wordt voor het tekenen naar actor `+0x0a` gekopieerd. D4 begint op één.
De eerste pose slaat de hoogte-update over. Vanaf de tweede pose telt de
routine het woord op `+0x9a` erbij op; dat woord begint op 32 en neemt per
niet-negatieve stap met vier af. Een negatief resultaat maakt D4 nul en
vraagt geluid `0x6d` aan. Daarna blijft de hoogte nul. De geëxporteerde 33
hoogtewoorden bereiken **145**; de landing valt op update **21**.

De ligpose gebruikt bases `0x0754`, `0x0caa`, `0x0f7c`, `0x1644` via
`0x17a3a`: grondprojectie en `0x4716`. De gallery toont deze vaste pose één
update en vermeldt de variabele werkelijke ligduur apart. Opstaan gebruikt
bases `0x075c`, `0x0cb2`, `0x0f84`, `0x164c` via `0x17368`, met de
tekenpositie van vóór de beweging. Liggen en opstaan hebben geen afzonderlijk
schaduwverzoek.

**Wereldhoogte is geen pixeloffset.** De metadata bewaart `world_height`
los van `pixel_dx/pixel_dy`; die pixeloffsets zijn hier nul. De gallery toont
oorspronkelijke composietankers zonder zelf een wereldprojectie te schatten.
Een host moet body en grondschaduw elk op hun eigen hoogte projecteren. Bij
de keeper kan bovendien tegelijk een aparte baloverlay bestaan; één gedeeld
overlayveld is daarvoor onvoldoende.

[`validate_ai_sequences.py`](../scripts/validate_ai_sequences.py) koppelt
de exports aan drie natuurlijke, ongewijzigde MAME-opnamen:
`captures/player-reaction-002`, `captures/contact-action-002` en
`captures/contact-victim-001`. De
[controle](../build/pwrgoal/ai-animations/sequence-validation.json) bevestigt
**3.424 geëxporteerde framerecords**, **192 getekende capture-updates**
(86 achterwaartse reactie, 20 contactactie en 86 voorwaartse reactie), alle
hoogtewoorden, beide landingsgeluiden op interval 21 en **4.248 verbindingen
van captureposes naar de toepasselijke bases en zes renderwoorden**.
De aparte [reactiecontrole](../build/pwrgoal/player-reaction/validation.json)
en [contactcontrole](../build/pwrgoal/contact-action/validation.json) bewijzen
de oorspronkelijke rendererargumenten en actiecode. Dit zijn
gegevens-/capturekoppelingen; ze tellen niet opnieuw als instructietestgevallen.

### Contactactie en gekoppelde voorwaartse val

`0x32d02` leest het volledige actorwoord `+0x5a`. Bij nul is de directe
bodybasis `0x13d1`; helper `0x17960` projecteert de actor met hoogte en
`0x177fa` vraagt de afzonderlijke grondschaduw aan. Bij elk niet-nul woord
is de basis de word-wrappende som `0x0f7c + (pose << 3)`; helper `0x1796e`
projecteert dan alleen de grondpositie en vraagt geen schaduw aan.
De oorspronkelijke `ADD.B 16` en `LSR.W 5` ronden facing af met behoud van
de hoge byte. Deze route heeft **geen detailtabel of vergrotingskeuze**.
Ook als de body wordt geclipt, blijft een aangevraagde sprongschaduw bestaan.

De echte contactcontroller kiest posewoord 3 voor vier startupdates en zes
herstelupdates: basis `0x0f94`. De tien sprongupdates gebruiken posewoord nul
met wereldhoogten **7, 12, 16, 19, 20, 19, 17, 14, 9, 2**. De elfde
bewegingsstap berekent signed hoogte −6, maar tekent die niet; in dezelfde
interval gaat de code door naar herstel op hoogte nul. De gallery bewaart
alle twintig originele tekenupdates en de afzonderlijke hoogtemetadata.
Zij voegt geen geschatte sprongprojectie of vervangende schaduw toe.
De **1.536 aanvullende originele-instructietests** vergelijken direct-ID-keuze,
alle facingbytes, raw woordgrenzen, renderwoorden, clipping, body-/schaduwvolgorde
en de XYZ-argumenten die naar de oorspronkelijke projectiehelper gaan.

De gekoppelde slachtofferreactie vanaf `0x16ab2` gebruikt de vier bases
`0x082a`, `0x106c`, `0x106c`, `0x171a` op `0x16aaa`. De duurwoorden op
`0x16b50` zijn opnieuw `2,8,8,3,3,3,-1`; de zes posewoorden blijven op
`0x16c78`. De 33 hoogtewoorden zijn dezelfde als bij `0x16b66`, inclusief
hoogtepunt 145 en landing op interval 21. De beweging en facing verschillen:
het nieuwe pad kopieert de bestaande facing naar de bewegingsrichting en
gebruikt de eigen voorwaartse bewegingsroutine. De aparte actiecontroller
behoudt die beslissing. Na deze val deelt het pad de oorspronkelijke lig-
en opstaareeksen vanaf `0x16c16`; de export dupliceert die families niet.

### Twee lagen bij contact

De contactcode tekent eerst het lichaam met basisreeks `0x1562c`. Helper
`0xdad4` leest daarna per detailniveau en richting twee signed bytes voor de
huidige lichaamsfase. De lage/hoge byte van het schaalwoord past de X-/Y-offset
afzonderlijk aan; een nulcomponent laat de offset ongeschaald.

De uitvoer bevat maximaal twee beelden, elk met graphic-ID en pixeloffset.
**Die offsets zijn vóór de oorspronkelijke schermspiegeling.** De atlassen
hebben `screen_flip=true`; trek beide offsets van het uiteindelijke schermanker
af. De viewer doet dit. De zichtbaarheidspoort van het lichaam onderbreekt de
contactcaller niet: de tweede laag en haar teller gaan dan nog steeds door.
Ook dit afwijkende geval is met de oorspronkelijke instructies vergeleken.

## Assets en viewer

Open `build/pwrgoal/ai-animations/index.html`. De viewer toont detailniveau,
richting, renderwoord en de afzonderlijke lagen. Er zijn **768 tijdreeksen**,
gegenereerd met de C-animatiekern of de ROM-duurwoorden. De contactactie gebruikt de directe beeldhelper en haar oorspronkelijke 4/10/6-fasen. De voorbeeldsnelheid
is twintig. Bij contact omvat de reeks 240 updates, zodat lichaamsfase en
contactfase weer op dezelfde combinatie uitkomen. Dit zijn viewer-beginwaarden;
de gamekern gebruikt actuele snelheid en tellers.

De zes atlassen ondersteunen `0`, `3`, `6`, `0x8000`, `0x8003` en `0x8006`.
Renderwoord nul is nodig voor de ongekozen spelers van de menselijke ploeg,
zoals vastgelegd in de oorspronkelijke selectie-capture. Zij bevatten
**4.013 verschillende graphic-ID's / 22.678 rendervarianten**. De verzameling
van de 26 tijdreeksenfamilies en aanvullende doelpunttabellen bevat 3.175 ID's;
losse bestaande loop-, opvang- en aftrapondersteuning vult de runtimeatlas aan.
De 270 official-ID's en tien indicator-ID's bestaan alleen in renderwoord nul.
De telling is **3.733 × 6 + 270 + 10**; voor deze losse markeringen en officials
worden geen extra kleur-/spiegelvarianten verzonnen. De 148 veldspelersbeelden
uit de doelpuntprogramma's omvatten ook het directe wachtbeeld `0x11b8`.
De deelverzamelingen overlappen; zij zijn geen optelbare nieuwe animatietotalen.

Alle 22.678 PNG-uitsneden zijn bytegetrouw vergeleken met hun gedecodeerde
composietbeeld. De tien losse indicator-PNG's zijn bovendien aan hun
oorspronkelijke atlaspixels en ankers gekoppeld. Verder zijn 361.248 verwijzingen vanuit tijdreeksen naar de
zes renderwoorden gecontroleerd. Metadata, recordadressen, tegellijsten,
ankers en beeldhashes staan in `atlases/atlases.json` onder dit overzicht.

De daadwerkelijke gallery-JavaScript is daarnaast uitgevoerd met een kleine
DOM-harness en echte PNG-/canvasbewerkingen: **76.560 tekengevallen**, waaronder
**26.640 composities met twee lagen** (864 contactoverlay, 1.152 staande luchtbal, 1.152 valreactie, 144 complete-contactactie en 23.328 nieuwe hoge-balbeelden), slagen.
De vier valreactiefamilies hebben samen 1.920 tekencontroles met afzonderlijke
hoogtemetadata en ongewijzigde native beeldankers. Ook de 1.152 grondduel-/opstaabeelden
worden over alle vier detailbases als één bodylaag gecontroleerd. De complete
contactactie heeft 336 tekencontroles, waaronder alle fasegrenzen en 144
body-/schaduwcomposities, met één vaste directe-ID-detailkeuze. De twee nieuwe
loopfamilies hebben 1.728 tekencontroles over alle zes bases. De hoekschopreeksen
hebben 6.192 controles, waaronder de eerste en laatste update van iedere pose,
alle LOD-/richting-/renderwoordcombinaties en **288 vrijgavemarkeringen** op
precies de oorspronkelijke update 30 of 24. De twee nieuwe hoge-balreferenties
hebben 49.248 controles over iedere update en bewaren de oorspronkelijke
invoer-/herstelfacing, alle zes bodytabelslots en de aparte wereldhoogte. Hun
tekenblad is 560 pixels hoog zodat ook de volledige herstelcomposieten passen.
De doelpuntlooponderlaag heeft daarnaast 5.760 tekencontroles; official
idle/walk samen 5.904, steeds met het oorspronkelijke renderwoord nul.
De zeven extra waargenomen woord-4-composieten staan apart en veranderen de
zes runtimeatlasvarianten niet. Alle combinaties van actie,
detailniveau, richting en renderwoord zijn gecontroleerd, evenals de eerste,
middelste en laatste fase en de afspeel-/pauzeknop. `gallery-validation.json`
beschrijft die controle; de bijbehorende contact- en lobbeelden zijn ook
visueel nagekeken. Dit is geen test van browserlayout of browsercompatibiliteit.

## Vergelijkingsgrenzen

De routertests voeren de oorspronkelijke bytes uit en stoppen bij de echte
vervolgingang. De animatietests leveren projectie-uitvoer aan op `0x4580` en
`0x4730`, verzamelen sprites op `0x31a0` en geluiden op `0x1886`, en stoppen
op yield `0x974` met wachtwoord één. De nieuwe luchtbalbeeldtests voeren de
hele caller `0x3244e` met bodyroutine `0x179d0` en schaduwroutine `0x177fa` uit
tot de oorspronkelijke return. De contactbeeldtests voeren de complete
`0x32d02` met `0x17960`/`0x1796e` uit; `0x45fa` is de expliciete
XYZ-projectiegrens en haar inkomende wereldcoördinaten worden apart vergeleken. `0x4716` en `0x3220` zijn daarbij de expliciete
grenzen voor schaduwschaal en achtergrondwachtrij.

De M12-hoge-balbeeldgevallen vergelijken daarbovenop de oorspronkelijke
cachewrites op `+0x4c/+0x4e` en `+0x54`, inclusief hun zichtbaarheidspoort en
het ongewijzigd blijven van `+0x50/+0x52`. De volledige `0x45fa`-bronschaal
wordt vóór verdubbeling getoetst, ook op de LOD-0-tak. Het afzonderlijke
[sequencebewijs](../build/pwrgoal/ai-animations/high-ball-sequence-validation.json)
bindt alle 128 originele acties, drie natuurlijke opnamen en 171 native
beeldkandidaten aan de atlas; de [subsystemdocumentatie](high-ball-animation.md)
maakt oorspronkelijke zichtbaarheid, native kandidaten en galerijweergave expliciet.

Alle 128 KiB RAM wordt vergeleken, buiten 128 bytes begrensde stackruimte en
het synthetische retouradres. Animatiegevallen laten bovendien de twaalf
externe projectiecachebytes op actor `+0x4c..+0x57` buiten de gelijkheidsclaim.
Alle graphic-ID's, renderwoorden, offsets, geluiden en animatiewrites worden
wel vergeleken. Volledige F3-projectie, wachtrijprioriteit, paletwissels en
zichtbare volledige scènes worden hiermee niet als gereconstrueerd aangemerkt.

```bash
PYTHONPATH=../powergoal-deps python3 scripts/validate_ai_animation.py
python3 -m powergoal.ai_animations
python3 scripts/validate_ai_sequences.py
python3 scripts/validate_restart_animations.py
python3 scripts/validate_goal_sequences.py
node scripts/validate_ai_gallery.cjs
node scripts/validate_goal_gallery.cjs
```

De sequencecontrole vereist de actuele, geslaagde rapporten van
`scripts/validate_player_reaction.py` en `scripts/validate_contact_action.py`,
met de drie oorspronkelijke capture-inventarissen. Het actuele visuele
assetbewijs staat in `build/pwrgoal/ai-animations/m13-gallery-review.json`.
De M13-review omvat **68 beelden**: dertien nieuw rechtstreeks bekeken,
55 eerdere inspecties uitsluitend behouden na volledige PNG-SHA256-gelijkheid.
De M8–M12-reviews blijven historisch bewaard. De nieuwe index- en capturegalerij
worden in [het doelpuntbeeldcontract](goal-animation.md) afzonderlijk beschreven.

De aparte hervattingssequencecontrole vereist het definitieve, bronactuele
rapport `build/pwrgoal/restart/validation.json` en de huidige originele
beeldhelpertoets. Zij vergelijkt 6.816 nieuwe voorbeeldframes, alle twaalf
zeswoordselecties, 264 unieke hoekschop-ID's, 128 bestaande idle-ID's en de
afzonderlijke indicatorselectie met de atlas. De complete natuurlijke capture
`restart-corner-actor-002` levert 301 intervallen en 300 zichtbare beelden:
85 aanloop-, 136 wacht-, 14 richtstap- en 65 trapbeelden. Alle beelden worden
uit hun eigen oorspronkelijke LOD, fase, facing en opgeslagen projectieschaal
herleid; ook de vergrote wachtbasis wordt zo gecontroleerd. De 1.214 bestanden
uit de capture-inventaris worden opnieuw gehasht.

In die opname liggen de trapbeelden op interval 236–300, de vrijgave op 265
(trapupdate 30) en de eindsprong naar `0x14ba8` op 301. De korte 59-reeks
heeft afzonderlijk oorspronkelijk instructiebewijs en wordt niet als tweede
natuurlijke opname gepresenteerd. Evenmin wordt de afzonderlijke opname van
taakvolgorde als pixelbewijs voor alle twaalf markeringen gebruikt. Deze
sequence-/assetcontroles voegen geen MC68020-gevallen toe aan de kerntotalen.

Dezelfde assetcontrole bindt **48 complete, origineel vergeleken trapreeksen**
(40 lange en acht korte) met samen **3.072 tekenupdates** aan de literal
posewoorden en atlassen. Verder controleert zij **2.048 oorspronkelijke
indicatorgevallen**: 1.707 met twaalf aanvragen en 341 met de oorspronkelijke
tekenonderdrukking, samen 20.484 wereldpunten. De 18.005 aanvragen binnen het
AI-/vier-controllerdomein verwijzen naar de tien geëxporteerde beelden.
De overige 2.479 aanvragen blijven expliciete ruwe woord-/overflowtoetsen;
daarvoor worden geen extra speelbare controllers of beeldfamilies bedacht.


## M13: doelpuntbeelden en official

Het [doelpuntsequencebewijs](../build/pwrgoal/ai-animations/goal-sequence-validation.json)
bindt 24 oorspronkelijke actortraces met 19.669 kandidaatverzoeken aan de
ROM-tabellen en atlas. De 96-updatewaarnemingen van de doorlopende actie-12-
en actie-14-routes blijven begrensde observaties, geen verzonnen eindpunten.
De afzonderlijke natuurlijke scoreropname heeft **593 achtereenvolgende
updates**, 832 kandidaten en **712 werkelijk ingediende sprites**. Daarvan
vormen updates139–378 de240 oorspronkelijke tweelaagse beelden;379–418
zijn de40 loopbeelden erna. De formatie bereikt op593 de echte eindsprong.

De [capturegalerij](../build/pwrgoal/ai-animations/goal-capture-gallery.html)
bewaart de oorspronkelijke volgorde en relatieve projectiepixels. De
onderlaag is bewust een onderlichaam; de bovenkant wordt apart toegevoegd.
De [pose-index](../build/pwrgoal/ai-animations/goal-image-index.html) toont
alle LOD-keuzen van de acht gedekte programma's en het directe wachtbeeld.
De [eigen gallerycontrole](../build/pwrgoal/ai-animations/goal-gallery-validation.json)
vergelijkt100 native pose-uitsneden en alle593 capture-updates, met240
samengestelde beelden en121 updates zonder oorspronkelijke spriteaanvraag.

De5.612 aanvullende instructiegevallen testen de drie LOD-bases van10d52,
alle facingbytes, fase-/snelheidswrites en de late clip. De officialgevallen
testen juist de vroege clip en het ongewijzigd blijven van de actorvelden
bij een verborgen beeld. De helper schrijft de echte official eenmaal bij;
een leesbare kandidaat voor de vaste veldweergave komt uit een voorafgaande
kopie. De levende D6-uitvoer, actorvelden en afwijkende cachecontracten staan
met exacte assemblybereiken in [goal-animation.md](goal-animation.md).
