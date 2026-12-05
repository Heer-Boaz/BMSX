# Beeldlogica van de twee hoge-balroutes

De routes `0x31c52` / `0x31c5a` en `0x31f16` / `0x31f1e` hebben eigen
lichaamshelpers, een oorspronkelijke grondschaduw en gedeelde herstelstaarten.
De namen in dit document volgen de code-ingangen. Een plausibele voetbalnaam
voor een pose is geen bewijs van de voorwaarden waaronder de spelcode haar kiest.
De actiecontroller staat in [recovered_high_ball.c](../logic/recovered_high_ball.c)
en het [actiebewijs](../build/pwrgoal/high-ball/validation.json).

De afzonderlijke beeldhelper staat in
[recovered_ai_animation.c](../logic/recovered_ai_animation.c), met de exacte
code-/databereiken en C-koppeling in de
[routinekaart](../build/pwrgoal/ai-animations/routine-map.json).
De [complete galerij](../build/pwrgoal/ai-animations/index.html) toont beide
families met alle oorspronkelijke detailkeuzes en het gedeelde herstel.

## Oorspronkelijke code en data

Alle eindadressen in deze tabel zijn exclusief.

| Functie of data | ROM-bereik | Betekenis |
|---|---|---|
| Eerste lichaamshelper | `0x31e82..0x31ef2` | XYZ-projectie, clip, schaalkeuze en lichaam; vraagt daarna de afzonderlijke grondschaduw aan |
| Eerste zeswoordtabel | `0x31ef2..0x31efe` | Drie gewone en drie vergrote LOD-slots |
| Tweede lichaamshelper | `0x321d0..0x32242` | Dezelfde projectie-/clipstructuur met een andere facing-offsettabel |
| Tweede facing-offsettabel | `0x32242..0x32252` | Acht woorden `0,6,6,12,18,24,30,30` |
| Tweede zeswoordtabel | `0x32252..0x3225e` | Drie gewone en drie vergrote LOD-slots |
| Grondschaduw | `0x177fa..0x17818` | Graphic `0x03d5`, renderwoord 0, afzonderlijke grondprojectie en achtergrondwachtrij |
| Hoogte-update | `0x31e70..0x31e82` | Signed woordaccumulator, rekenkundige halvering en impuls min drie |
| Eerste landingsduurwoorden | `0x31e08..0x31e12` | Twee count-/poseparen en terminator |
| Eerste initial-facingkaart | `0x31e12..0x31e22` | Acht oorspronkelijke richtingswoorden |
| Tweede herstel-facingkaart | `0x3218e..0x3219e` | Acht oorspronkelijke richtingswoorden |
| Eerste herstelduurwoorden | `0x32ed6..0x32ee8` | Vier count-/poseparen voor de staart vanaf `0x32e9a` |
| Tweede herstelduurwoorden | `0x32f30..0x32f42` | Vier count-/poseparen voor de staart vanaf `0x32ee8` |

De gedeelde vrijgaveroutines `0x32f42` en `0x32f92` horen bij bal-/actielogica.
Zij creëren hier geen afzonderlijke bodyfamilie. Hun bestaande reconstructie
blijft gekoppeld via de actiekaart; de beeldmodule voert geen vrijgave of
balbezitskeuze uit.

## Exacte beeldkeuze en projectiegrens

`powergoal_ai_high_ball_images` is een zuivere leesfunctie. Zij ontvangt het
actorrecord, ROM, de echte helperingang, LOD 0–2, de volledige oorspronkelijke
32-bit projectieschaal en geprojecteerde X/Y. De uitvoer bevat body-ID,
volledig renderwoord, oorspronkelijke schaduw-ID/woord, zichtbaarheid en de
schaal die de conversiehelper hoort te ontvangen. Zij schrijft geen RAM en
verplaatst geen actor.

| Helper | Gewone LOD 0 / 1 / 2 | Vergrote LOD 0 / 1 / 2 |
|---|---|---|
| `0x31e82`, tabel `0x31ef2` | `0x09c6 / 0x1261 / 0x1261` | `0x18da / 0x18da / 0x18da` |
| `0x321d0`, tabel `0x32252` | `0x08ee / 0x1136 / 0x1136` | `0x17e8 / 0x17e8 / 0x17e8` |

Een unsigned projectieschaal kleiner dan `0x20000` kiest `LOD + 3` en
verdubbelt de schaal vóór conversie `0x4730`. **Deze tak geldt ook bij LOD 0.**
De zes slots blijven bewaard, ook waar hun basiswoorden gelijk zijn. De term
vergrote tabel duidt deze oorspronkelijke schaal-/tabeltak aan; het native
broncomposiet kan op zichzelf juist kleiner zijn dan het andere bronbeeld.

Projectie `0x45fa` neemt actor X/Y en actorhoogte `+0x0a`. Haar teruggegeven
schaal bevat de oorspronkelijke hoogtecorrectie al. De bodyhelper bewaart
deze volledige schaal en vergelijkt haar met `0x20000`; zij past niet nog
een tweede hoogtecorrectie na de verdubbeling toe.

De clipvoorwaarde gebruikt unsigned 16-bit wraparound:

```c
((uint16_t)(projected_x + 224) < 448) &&
((uint16_t)(projected_y + 128) < 384)
```

Bij een mislukte test vervallen **zowel body als de daaropvolgende
schaduwaanvraag**. De originele code schrijft de twee projectiewoorden op
actor `+0x4c/+0x4e` altijd. De volledige bronschaal op `+0x54` wordt alleen
geschreven als de body zichtbaar is, vóór eventuele verdubbeling.
Actor `+0x50/+0x52` blijven ongewijzigd. De leesfunctie levert alleen de
selectie-uitkomst; de host bewaart deze afzonderlijke oorspronkelijke
cachepolicy.

De eerste helper telt `((facingWORD >> 4) & 12)` en het **letterlijke**
posewoord `+0x5a` bij de gekozen basis op. De tweede helper leest zijn
offsetwoord op `0x32242 + 2 * (facingWORD >> 5)` en telt hetzelfde
letterlijke posewoord op. Beide bewaren woordoverloop en het volledige
actor-renderwoord `+0x20`.

De body gaat eerst naar wachtrij `0x31a0`. De schaduw gebruikt daarna
`0x4580` / `0x4716` en `0x3220`, met dezelfde wereld-X/Y maar hoogte nul.
Ook tijdens de voorbereiding en landing op hoogte nul wordt deze originele
schaduw aangevraagd. Het gedeelde herstel gebruikt `0x1796e`, zonder deze
schaduw. Die helper telt de directe basis bij de afgeronde facing op:
`ADD.B 16` bewaart de hoge facingbyte, waarna `LSR.W 5` het woord verschuift.

## Complete referentietiming

De galerie bevat complete referenties **zonder vroeg balbezit**. De eerste
vier tekenupdates hebben hoogte nul. De hoogte-integrator levert daarna
29 niet-negatieve tekenhoogten met maximum **157**. De dertigste integratie
geeft signed hoogte −23; de code gaat in dezelfde interval door naar de
landing op nul en tekent die negatieve hoogte niet.

| Fase | Eerste familie | Tweede familie |
|---|---:|---:|
| Voorbereiding | 4 | 4 |
| Contactvenster | 14 | 8 + 8 |
| Overgang vóór mogelijke vrijgave | 3 | 3 |
| Fase na mogelijke vrijgave | 10 | 6 |
| Resterende vlucht | 2 | 4 |
| Landing | 2 + 7 | 6 |
| Gedeeld herstel | 20 + 8 + 6 + 10 | 20 + 10 + 6 + 10 |
| **Lichaamsaanvragen** | **86** | **85** |
| **Volgende interval met echte RTS** | **87**, op `0x32ed4` | **86**, op `0x32f2e` |

Vroeg contact kan een venster verkorten en de resterende vlucht verlengen.
De echte balvrijgave hangt van balbezit en de gekozen actievariant af. De
referenties krijgen daarom geen onterechte "bal vrij"-markering. De
oorspronkelijke actieproef vergelijkt alle **128 complete coroutines**:
32 scenario's voor ieder van de vier ingangen. De vier expliciete
mis-/afstandsgevallen bevestigen onafhankelijk de maximale referentietiming.

De acht galerijrichtingen zijn **invoerrichtingen**. De eerste familie
mapt die via de ROM naar facings `80,80,c0,00,00,00,40,80` (hex). De
tweede familie gebruikt `00,00,40,40,80,80,c0,c0` en verandert haar facing
opnieuw voor het gedeelde herstel. De atlas bewaart daarnaast alle acht
gewone directe helperrichtingen, ook combinaties die deze initialisatie
niet zelf selecteert.

Gedeeld herstel gebruikt directe bases `0x0f7c + 8 * pose`. De tweede
familie gebruikt voor herstelpose 0 en 1 eerst `0x1044 + 8 * pose`.
Er is daar geen LOD-tabel. In de capture is `DIRECT.POSE` het opgeslagen
actorwoord `+0x5a`; dat kan nog de oude bodypose bevatten. De daadwerkelijke
herstelpose zit in live D5 en blijkt uit `DIRECT.BASE`. Het sequencebewijs
koppelt herstel daarom aan die basis en de echte coroutinepose.

## Bewijs, zichtbare requests en native weergave

De nieuwe beeldinstructiesuite voegt **7.752 gevallen** toe aan alle 11.884
bestaande AI-beeldgevallen. De actuele suite heeft **19.636 gevallen**,
**139.446 oorspronkelijke writes** en **22.319 sprite-events**, met nul
onverwachte schrijftoegangen. Zij vergelijkt alle poses, facingbytes,
zeswoordkeuzes, renderwoorden, clipranden, volledige schaalgrenzen, ruwe
woordranden, zes rendererargumenten en de acht expliciete cachebytes.
De oorspronkelijke branches en instructies worden daarbij werkelijk
uitgevoerd; projectie en queues zijn benoemde externe grenzen.

[`validate_high_ball_sequences.py`](../scripts/validate_high_ball_sequences.py)
bindt **8.208 geëxporteerde framerecords**, de twaalf oorspronkelijke
selectorrows, alle **10.944 tekenupdates** van de 128 complete acties en
de volgende natuurlijke opnamen aan de originele beeldkeuzes:

| Natuurlijke opname | Werkelijke ingang | Intervallen | Lichaamsaanvragen | Zichtbare bodycalls | Zichtbare schaduwcalls |
|---|---|---:|---:|---:|---:|
| `high-ball-31f16-001` | `0x31f1e` | 86 | 85 | 52 | 39 |
| `high-ball-31c52-002` | `0x31c5a` | 87 | 86 | 45 | 42 |
| `high-ball-31f16-002` | `0x31f16` | 86 | 85 | 85 | 39 |

Dit zijn **259 intervallen en 302 echte queuecalls**. Door oorspronkelijke
clipping zijn 74 lichaamsaanvragen niet als sprite uitgevoerd. Alle
opnamebestanden worden tegen hun capture-inventaris gecontroleerd. De
onvoltooide poging `high-ball-31c52-001` blijft historisch materiaal en is
geen compleet sequencebewijs. De exacte ingang `0x31c52` is wel via de
oorspronkelijke instructies en de native keten gedekt.

De eerste opname gebruikt voor 52 bodycalls daadwerkelijk renderwoord 4.
Zeven unieke daarbij waargenomen composieten zijn
[apart geëxporteerd](../build/pwrgoal/ai-animations/high-ball-capture-images.html),
met hun volle renderwoord, native anker en RGBA-hash. Zij worden niet
omgezet naar woord 3. Het exportpalet blijft de vastgelegde bestaande
momentopname: deze kleurbeelden bewijzen geen gelijkheid met het toenmalige
live palet. De losse bestanden staan naast de galerij; hun paden zijn
relatief aan `ai-animations/`, niet aan `ai-animations/atlases/`.

De native host levert aanvullend **171 frames**, 85 en 86 voor de twee
scenario's, uit het actuele [teamrapport](../build/pwrgoal/team-host/validation.json).
De neutrale route kiest de vergrote tabel bij updates 2412–2427, de normale
tabel bij 2428–2431 en de vergrote tabel weer vanaf 2432. De beslissing
gebruikt de werkelijke volledige projectieschaal. De oude gecachete schaal
mag blijven staan wanneer de oorspronkelijke camera de body clipt.
De host vraagt voor zijn volledige veldweergave expliciet een kandidaat
met clipcoördinaten `(0,0)` op. Deze beelden zijn geen oorspronkelijke
zichtbaarheidscapture; die grens blijft afzonderlijk in het bewijs staan.

Het [sequence-rapport](../build/pwrgoal/ai-animations/high-ball-sequence-validation.json)
verbindt **281.378 atlas-/capturevariant-lookups** met actuele bron- en
invoerhashes. Deze gegevenskoppelingen tellen niet nogmaals als MC68020-tests.

## Assets en visuele grenzen

De twee families voegen **172 unieke IDs** toe. De complete AI-export heeft
nu **3.595 unieke IDs, 21.520 rendervarianten, 696 tijdreeksen** en zes
atlas-PNG's. Alle crops zijn bytegetrouw aan hun native composieten getoetst.
De zeven aanvullende woord-4-beelden staan buiten deze runtimeatlastelling.

De echte galerij-JavaScript heeft voor de twee nieuwe families **49.248
tekencontroles**, alle 86/85 updates over zes details, acht invoerrichtingen
en zes bodyrenderwoorden. Daarvan zijn 23.328 composities met lichaam en
grondschaduw. De volledige galerij telt 64.896 tekencontroles. De twee
nieuwe families krijgen een tekenblad van 560 pixels hoog zodat alle
oorspronkelijke composieten volledig passen. Hun native anker, oorspronkelijke
pixels en presentatievergroting blijven gelijk. Oude families behouden
hun bestaande tekenblad.

Wereldhoogte is afzonderlijke metadata en **geen pixeloffset**. De galerij
toont de oorspronkelijke composieten bij een vast presentatieanker. Zij
schat geen sprongbaan, camera, perspectiefschaal, paletwissel of F3-prioriteit.
De native client projecteert body en grondschaduw afzonderlijk. De
[M12-visuele review](../build/pwrgoal/ai-animations/m12-gallery-review.json)
legt de daadwerkelijk bekeken nieuwe PNG's vast; oudere beoordelingen
worden uitsluitend bij identieke volledige SHA256 overgenomen.

```bash
PYTHONPATH=../powergoal-deps python3 -m powergoal.ai_animations
PYTHONPATH=../powergoal-deps python3 scripts/validate_ai_animation.py
PYTHONPATH=../powergoal-deps python3 scripts/validate_high_ball_sequences.py
NODE_PATH=/pad/naar/node_modules node scripts/validate_ai_gallery.cjs
```

De sequencevalidator vereist actuele volledige actie-, team- en
beeldinstructierapporten. Hij weigert een ontwikkelrapport of verouderde
bronhash. De galerijcontrole gebruikt echte PNG-/canvasbewerkingen in een
Node-harness en claimt geen test van browserlayout.
