# Oorspronkelijke beelden bij doelpuntreacties en de scheidsrechter

De M14-beelduitbreiding bewaart de oorspronkelijke lagen, tabellen,
renderwoorden en registers bij de gedekte doelpuntprogramma’s. Zij voegt de
nu werkelijk bereikte variant `0xff04`, haar beide slidebeeldsets en de
afzonderlijke herstelcallback `0xffbc` toe aan de eerdere M13-dekking. De
[beeldindex](../build/pwrgoal/ai-animations/goal-image-index.html) toont de
oorspronkelijke poses en hun ROM-adressen. De
[reekscontrole](../build/pwrgoal/ai-animations/goal-sequence-validation.json)
koppelt deze beelden aan de uitgevoerde actorprogramma’s. Een los beeld of
een duurtabel is daarbij geen bewijs dat een volledige spelactie is
gereconstrueerd.

De gedekte tabelprogramma’s zijn `0xf6f2`, `0xf7a0`, `0xff04` met `0xffbc`, actoractie 10 vanaf
`0x10344`, de oorspronkelijke veldspeler- en keeperkeuzen van actoractie 12
vanaf `0x10584`, en de scheidsrechterbeelden bij bewegen, wachten en het
signaal vanaf `0x7a64`. Andere doelen van de selector bij `0xf550` blijven
afzonderlijke oorspronkelijke programma’s. De algemene actorcontroller
bepaalt beweging, duur, callbacks en de overgang naar formatie en aftrap.

## C naast de oorspronkelijke assembly

De beeldhelpers staan in
[`recovered_ai_animation.c`](../logic/recovered_ai_animation.c) en het
[headerbestand](../logic/recovered_ai_animation.h). Hun exacte code- en
datagrenzen, opcodehashes en vergelijkingsgroepen staan in de
[routinekaart](../build/pwrgoal/ai-animations/routine-map.json) en de
[assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html).

| C-functie of contract | Oorspronkelijke code | Verantwoordelijkheid |
|---|---|---|
| `powergoal_ai_restart_walk_tick`, ingang `0x10d52` | `0x10d52..0x10d70`, gedeeld `0x10da2..0x10e0a` | Drie LOD-bases, loopfase en snelheid vóór de late cliptest |
| `powergoal_ai_restart_body` | `0x10dd6..0x10e0a` | Basis plus afgeronde lage facingbyte, volledig actor-renderwoord en originele cliptest |
| `powergoal_ai_contact_offset` | `0xdad4..0xdb1c` | Oorspronkelijke geschaalde pixeloffset voor een afzonderlijke bovenlaag |
| `powergoal_ai_official_tick` | `0x7b76..0x7b94`, `0x7ba2..0x7bd4`, `0x7bec..0x7c24` | Eigen officialfase, vroeg clippen en zichtbare cache op `+0x28/+0x2a` |
| Direct officialbeeld | `0x7bd6..0x7bea`, clip `0x7c08..0x7c24` | Reeds berekende graphic-ID, renderwoord nul en dezelfde zichtbare officialcache |
| Direct slidebeeld `0xff04` | `0xff0e..0xff96`, controles `0xffa6..0xffbc` | Levende D5-offset en spiegelbit; direct `0x31a0`-verzoek zonder onderlaag of cachewrite |
| Herstelcallback `0xffbc` | `0xffbc..0xfff8` | Twee poses via `0x10dd6`, daarna direct naar `0xf5f0` |

Het directe officialbeeld wordt door de actorcontroller en host als een afzonderlijk
direct beeldverzoek bewaard. Zij voegt geen facingoffset toe. De
`official_tick`-API accepteert alleen `0x7b76` en `0x7ba2`.

De echte instructievergelijking bevat **25.248 gevallen**, waaronder **5.612
nieuwe gevallen** voor `0x10d52` en de officialbeelden. De nieuwe gevallen
controleren alle facingbytes, alle drie LOD’s, teller- en snelheidsgrenzen,
de originele clipranden, de volledige zes spriteargumenten en de relevante
RAM-writes. De eerdere M12-gevallen behouden hun volgorde en randomreeks.
Zie de [instructiereceipt](../build/pwrgoal/ai-animations/original-instruction-validation.json).

## Onderlaag en zelfstandige bovenlaag

`0x10d52` kiest de drie woorden op `0x10d4c`: `0x0c4a`, `0x0f02` en
`0x157c`. Anders dan `0x10d24` en `0x10d7c` gebruikt deze helper geen extra
drie bases voor actorbyte `+1`, bit 5.

De helper schrijft eerst de oorspronkelijke fase:

```text
phase = WORD(old_phase + (speed_word >> 3))
if unsigned phase >= 80: phase = 0
pose_offset = (phase & 0xff00) | (phase & 0x00f8)
```

Hij schrijft de fase naar `+0x58` en kopieert snelheid `+0x88` naar `+4`.
Deze writes vinden ook plaats wanneer de latere cliptest het lichaam niet
tekent. De gedeelde staart laat **D6 = `pose_offset >> 2`** achter, met een
nulhoogwoord. De eerste `MOVEQ #80,D6` is dus niet de uiteindelijke
registerwaarde. Actoractie 10 leest de overgebleven lage D6-byte in haar
volgende interval; haar eerste interval erft D6 van de onderbroken taak.

De goalcaller kan na deze onderlaag `0xdad4` uitvoeren en een tweede,
zelfstandig geclipt beeld aanbieden. Een geclipte onderlaag betekent niet
dat de bovenlaag verdwijnt. De offset is geïndexeerd met de actuele,
reeds bijgewerkte fase en gebruikt de lage en hoge byte van het oorspronkelijke
D4-schaalwoord voor respectievelijk X en Y. Een nulcomponent laat de
betreffende signed-byte-offset ongeschaald. De andere componenten volgen
de oorspronkelijke `MULS.W`/`ASR.W #8`-bewerkingen.

Dit zijn **geprojecteerde pixels**. Bij de gebruikte `screen_flip=true`
atlas wordt de offset van het uiteindelijke schermanker afgetrokken.
Wereldhoogte en wereldposities worden afzonderlijk geprojecteerd.

## Tabellen en werkelijk getelde updates

[`goal_animations.py`](../powergoal/goal_animations.py) leest de ROM-woorden
en controleert de oorspronkelijke instructies die hun bases aanwijzen.
Full-format PC-relative instructies worden daarbij ten opzichte van hun
werkelijke PC berekend. De displacement die sommige disassemblers als
operand tonen, is geen absoluut tabeladres.

| Programma | Basistabel | Count/pose-tabel | Eerste tabeldoorgang |
|---|---|---|---:|
| Scorervariant `0xf6f2` | `0xf6da`: driemaal `0x11d2` | `0xf6e0` | 57 draws |
| Scorervariant `0xf7a0` | `0xf788`: `0x09a2/0x0d4a/0x122f` | `0xf78e` | 23 draws |
| Scorervariant `0xff04` | `0xfed6`: driemaal `0x1375` | `0xfedc..0xff04` | 111 draws tot eerste callback; volledige slide 321 |
| Herstelcallback `0xffbc` | `0xff96`: driemaal `0x0f7c` | `0xff9c..0xffa6` | 15 draws, daarna vervolg |
| Actoractie 10 | `0x1032c`: dezelfde drie bases | `0x10332` | 23 draws |
| Actoractie 12, veldspeler | `0x10546`, `0x10540` of `0x1053a` | `0x10552` | 23 draws |
| Actoractie 12, keeper | `0x1054c`: driemaal `0x2232` | `0x10552` | 23 draws |
| Officialsignaal `0x7a64` | `0x7a38`: driemaal `0x2537` | `0x7a3e` | 79 draws, daarna vervolg |

De tabellen van `0xf6f2`, `0xf7a0` en actie 10 bevatten een relatieve lus naar hun eerste
count/pose-paar. De actie-12-tabel springt naar haar laatste paar: na de
eerste doorgang blijft die pose in doorgangen van zeven updates staan,
tot de oorspronkelijke taakvervanging plaatsvindt. Een tabeldoorgang van
23 updates is daarom niet de duur van de volledige actie.

`0xf6f2` gebruikt offsets `0/1/2/1` zonder facingoptelling. Zijn bovenste
renderwoord komt uit het levende D5-register. `0xf7a0` en actie 10 gebruiken
offsets `0/8/16/8` en de facingoptelling van `0x10dd6`. Bij actie 12 kiest
de originele randomvermenigvuldiging een van drie veldspelerparen of het
enige keeperpaar; alle drie LOD-aliaswoorden blijven bewaard.

Het officialsignaal gebruikt poses `0/1/2/3/4/5/2/1/0`. Het gemarkeerde
duurwoord `0x8028` wordt met `EXT.W` op de lage byte omgezet naar 40 en
vraagt geluid `0x71` aan op tekenupdate 22. De eerste geladen teller wordt
vóór het eerste beeld verlaagd: samen zijn dit 79 tekenupdates. Daarna
volgt de oorspronkelijke overgang naar `0x6fa8`.

## De gecontroleerde slide en herstelcallback

De [nieuwe slidegalerij](../build/pwrgoal/ai-animations/goal-slide-gallery.html)
toont de 336 opeenvolgende beeldverzoeken van `0xff04` en `0xffbc` voor alle
acht oorspronkelijke richtingsproeven. De onderliggende
[gegevens](../build/pwrgoal/ai-animations/goal-slide-images.json) zijn gekoppeld
aan de complete instructietraces in de
[actorreceipt](../build/pwrgoal/goal-actor/validation.json). Aanloop en
formatie blijven in die volledige traces staan; de galerij toont alleen
de slide en het herstel op een vast oorspronkelijk beeldanker.

`0xff0e` rondt uitsluitend de lage facingbyte af. Richtingsindex 2 schrijft
6 in het lage woord van D5. Richtingsindex 0 of 1 wist bit 31; index 3–7
zet dat bit. Buiten index 2 blijft het lage D5-woord behouden. Het is nul
na de normale `0xf550`-initialisatie; de extra randproeven controleren ook
andere levende registerwaarden. Het uiteindelijke beeld is
`WORD(base + pose + D5.w)` en het renderwoord komt uit de hoge helft van D5.
De twaalf oorspronkelijke IDs `0x1375..0x1380` zijn voor alle zes
AI-renderwoorden geëxporteerd.

De count/pose-tabel bevat echte controleovergangen:

| Deel | Oorspronkelijke gegevens | Werkelijk aantal beelden |
|---|---|---:|
| Eerste doorgang | `8:0, 12:1, 8:2, 60:3, 8:2, 8:1, 4:4, 4:5` | 111 |
| Terugsprongen | Woord `0xfff6` op `0xfefc` roept de levende A4-callback `0xffa6` aan; terug naar `0xfef4` | 29 × 7 |
| Laatste slidepose | De dertigste callback wijzigt A4 naar `0xffbc`; daarna het positieve paar `8:2` op `0xfefe` | 7 |
| Herstel | Woord `0x8000` op `0xff02` roept de nieuwe A4-callback aan; `0xff9c` bevat `8:16, 8:24, 0` | 7 + 8 |

Dat geeft **321 slidebeelden en 15 herstelbeelden**. De eerste teller van
een geladen doorgang wordt vóór het eerste beeld verlaagd. `0xfff6` en
`0x8000` zijn hier geen algemene eindmarkeringen: de levende callback
bepaalt hun betekenis. De veldteller op `0x410778` en de oorspronkelijke
A3/A4/D5/D7-waarden blijven over iedere yield behouden.

De slide beweegt eerst de actor en verlaagt vervolgens het oorspronkelijke
snelheidswoord met `0x00c0`; een negatieve signed uitkomst wordt nul.
Zij projecteert en dient daarna één beeld direct bij `0x31a0` in. Er is
geen `0x10d52`-onderlaag, `0xdad4`-offset, schaduw of write naar de
actorprojectiecache. Het herstel beweegt de actor niet, gebruikt de
gewone facingoptelling van `0x10dd6` en leest opnieuw actor `+0x20` als
renderwoord. Daardoor kan de spiegeling op die overgang terecht veranderen.

Na de vijftiende herstelpose volgt direct `0xf5f0`, met de oorspronkelijke
geluid-stopverzoeken, taakgebeurtenissen en formatiecallbacks. De 40 updates
van `0xf5d8` horen bij andere gedekte scorervarianten en worden hier niet
toegevoegd. Alle acht volledige originele proeven eindigen met echte
formatie-aankomst en `0x14ba8`; hun totale duur varieert van 497 tot 581
intervallen door de oorspronkelijke aanloop en formatiebeweging.

## Scheidsrechter: eigen velden en vroege clip

| Gegeven | Veld of regel |
|---|---|
| Facing | lage byte `+0x2d`; `MOVEQ 16`, `ADD.B`, `LSR.W #5` |
| Bewegingsrichting | woord `+0x2e`; behoort aan de actorcontroller |
| Loopsnelheid | woord `+0x30` |
| Loopfase | woord `+0x36` |
| Idle-bases | `0x7b66`: `0x243d/0x24cd/0x25ff` |
| Loopbases | `0x7b94`: `0x2445/0x24d5/0x2589` |
| Renderwoord | Altijd nul |
| Zichtbare projectiecache | `+0x28/+0x2a` |

De cliptest gebruikt wrapping unsigned woorden: `(x+224)<448` en
`(y+112)<368`. Zij wordt vóór de fasewrite, idle-snelheidswrite en
projectiecache uitgevoerd. Een verborgen official behoudt die bytes.
De looproute laat D6 wel altijd op 80 staan; de idleroute bewaart D6.

De host past `official_tick` eenmaal toe op de echte actor met echte
projectiecoördinaten. Een extra kandidaat voor de vaste veldweergave komt
uit een kopie van de actor **vóór** deze aanroep. Hierdoor wordt de fase niet
tweemaal verhoogd. De pure beeldhelper neemt de randomkijklogica van
`0x7b30` niet over; tijdens matchstate 2 is die oorspronkelijke gate niet
actief.

De 264 idle-/loop-ID’s en zes signaal-ID’s worden alleen met het
oorspronkelijke renderwoord nul aan de AI-atlas toegevoegd. De keeperposes
`0x2232..0x2249` staan in de keeperatlas. Zij zijn gewone actie-12-beelden
en worden niet ten onrechte als `0x228e2`-countdown/graphic-tabellen verwerkt.

Actoractie 14 heeft daarnaast het directe aftrapwachtbeeld `0x11b8`, geladen
op `0x106ea`. Vanaf `0x10700` wordt dat beeld iedere update opnieuw aangeboden,
zonder facing- of LOD-optelling. Het renderwoord komt uit actor `+0x20`;
teamflag 1 voegt bit 15 toe. De echte geregistreerde callback `0x10748`
beëindigt deze wachtlus. Alle zes bestaande AI-renderwoorden bevatten dit
originele beeld.

## Grenzen van deze beeldcontrole

De atlassen bewaren originele composietpixels, tegellijsten, ankers en
renderwoorden uit het vastgelegde palet. De vaste veldweergave van de
native pilot is een presentatielaag. De in M14 herstelde
[camera](camera.md) en [resultaattaken](goal-result.md) hebben hun eigen
instructie- en capturebewijs; een atlasgalerij is geen uitvoering daarvan.
De volledige F3-spriteprioriteit en replaytaken vallen buiten deze beeldcontrole.
De bronrapporten onderscheiden de echte MAME-opnamen, oorspronkelijke
instructievergelijkingen, native hosttijdlijnen en visuele inspecties.

De bestaande `0x179d0`-route heeft een ander cachecontract dan de nieuwe
looponderlaag. Zij schrijft `+0x54` en `+0x52` alleen bij een zichtbare body.
Bij clip schrijft zij nog D2/D3/D4 naar `+0x4c/+0x4e/+0x50`; D4 is daar het
levende invoerregister, omdat de schaalconversie dan niet is aangeroepen.
Deze route bevat zelf geen fasewrites. Een tweede animatie-update uitvoeren
alleen om een plaatje te kiezen zou het oorspronkelijke actorprogramma
veranderen.


## Complete reeks- en pixelbinding

De [reekscontrole](../build/pwrgoal/ai-animations/goal-sequence-validation.json)
bindt de finale **29.195 originele actorgevallen** en **25.248 beeldhelpergevallen**
zonder die tellingen opnieuw op te tellen. De 32 bewaarde actortraces bevatten
23.984 kandidaatverzoeken, waarvan 3.744 updates met een losse bovenlaag. De
beëindigde scorervarianten en de begrensde96-updatewaarnemingen van doorlopende
actorlussen blijven afzonderlijk herkenbaar in het rapport.

Voor `goal-actor-scorer-002` worden alle2.385 geïnventariseerde bestanden
opnieuw gehasht. De593 opeenvolgende updates bevatten832 kandidaten en712
echt ingediende sprites. Iedere daadwerkelijke aanvraag wordt aan alle zes
ruwe argumenten, haar plaats in de oorspronkelijke volgorde, native RGBA-hash,
volledig renderwoord en atlasanker gekoppeld. De240 tweelaagse updates liggen
op139–378; daarna volgen40 gewone loopbeelden op379–418 en echte formatie tot
de eindsprong `0x14ba8` op593. Dit is de natuurlijke variant `0xf7a0`, niet
een MAME-opname van de nieuwe `0xff04`-variant. Voor `0xff04` bindt de
reekscontrole alle 2.688 slide-/herstelverzoeken uit acht complete
oorspronkelijke instructietraces, inclusief pose, richting, spiegeling,
ongewijzigde fase, cachecontract en directe overgang naar formatie.

De M13-native route bleef door haar toen vaste camera bij `0xf570` wachten.
Dat is historische context. De actuele M14-integratie gebruikt de herstelde
camera en resultaattaken en bereikt de automatische tweede aftrap.
De [teamreceipt](../build/pwrgoal/team-host/validation.json) blijft de bron
voor die afzonderlijke native tijdlijn; de sequencebinding controleert
ook de echte result-clear, 21 aankomsten en twee voltooide aftrappen.

De [pose-index](../build/pwrgoal/ai-animations/goal-image-index.html) bevat 160
pose-/LOD-/D5-rijen uit tien programma's en de losse `0x11b8`-literal. De
[capturegalerij](../build/pwrgoal/ai-animations/goal-capture-gallery.html) speelt
alle593 werkelijk opgenomen updates af en bewaart de121 updates zonder
spriteaanvraag. Zij centreert de eerste laag en gebruikt de oorspronkelijke
relatieve projectiepixels voor de tweede. Native crops zijn zichtbaar3×
vergroot; de oorspronkelijke F3-schaalconversie en volledige camera worden
hier niet geclaimd. De [gallerycontrole](../build/pwrgoal/ai-animations/goal-gallery-validation.json)
voert de drie echte JavaScriptpagina's uit, controleert 160 native RGBA-uitsneden,
alle 712 natuurlijke aanvragen en alle 2.688 slide-/herstelverzoeken. Zij
toetst ook de richtingskeuze en afspelen/pauzeren; de nieuwe slidegalerij
gebruikt de exacte bestaande kloksnelheid uit de atlasmetadata.

Het historische [M13-visuele rapport](../reference/reviews/graphics-m13/m13-gallery-review.json)
legt 68 toen bekeken of exact door SHA behouden beelden vast. De
[index-contactsheet](../build/pwrgoal/ai-animations/gallery-goal-program-index.png)
maakt de bedoelde partials expliciet: scorer- en teammatebovenlagen staan los
van de bewegende onderlaag. De natuurlijke tweelaagse voorbeelden tonen hun
werkelijke combinatie. De nieuwe
[slidepose-contactsheet](../build/pwrgoal/ai-animations/gallery-goal-slide-poses.png)
toont alle twaalf IDs met beide spiegelingen; de
[richtings-contactsheet](../build/pwrgoal/ai-animations/gallery-goal-slide-directions.png)
toont de concrete acht richtingsproeven. De actuele onafhankelijke
[clientreview](../build/pwrgoal/native-preview/canvas-review.json) en de
teamreceipt bevatten de geïntegreerde veldbeelden en timing. Zij blijven
presentatie- en integratiebewijs naast de oorspronkelijke instructie- en
MAME-opnamen.

Het actuele [M14-visuele rapport](../build/pwrgoal/ai-animations/m14-gallery-review.json)
omvat **70 PNG’s**: de drie gewijzigde of nieuwe doelpuntafbeeldingen zijn
rechtstreeks bekeken; 67 eerdere beoordelingen zijn uitsluitend behouden
na een exacte volledige SHA256-match met zowel het gearchiveerde M13-rapport
als de daarbij bewaarde PNG. Ook de drie natuurlijke `0xf7a0`-voorbeelden
zijn volledig identiek gebleven. De nieuwe overzichtsbladen tonen complete
crops met ruimte voor de labels; zij wijzigen geen oorspronkelijke pixels.

Reproductie na de bestaande assetexport en definitieve kernrapporten:

```bash
PYTHONPATH=../powergoal-deps python3 -m powergoal.ai_animations
PYTHONPATH=../powergoal-deps python3 scripts/validate_ai_sequences.py
PYTHONPATH=../powergoal-deps python3 scripts/validate_restart_animations.py
PYTHONPATH=../powergoal-deps python3 scripts/validate_high_ball_sequences.py
PYTHONPATH=../powergoal-deps python3 scripts/validate_keeper_sequences.py
PYTHONPATH=../powergoal-deps python3 scripts/validate_keeper_state6_sequences.py
PYTHONPATH=../powergoal-deps python3 scripts/validate_goal_sequences.py
NODE_PATH=/path/to/node_modules node scripts/validate_ai_gallery.cjs
NODE_PATH=/path/to/node_modules node scripts/validate_keeper_gallery.cjs
NODE_PATH=/path/to/node_modules node scripts/validate_goal_gallery.cjs
```

De gerichte sequencecontroles worden na het voltooien van de atlasexport
uitgevoerd, zodat ook de definitieve packing-receipt in de afhankelijke
bewijzen wordt gebonden. De visuele review is een afzonderlijk vastgelegd
inspectieresultaat en wordt niet automatisch als bekeken aangemerkt door
een export- of canvascommando.
