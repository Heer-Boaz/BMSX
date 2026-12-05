# Keeperafweer, herstel en terugkeer naar de oorspronkelijke dispatch

M8 vervolgt de werkelijk bereikte keepergrens **`0x2162e`**. De bal wordt
afgeweerd met de oorspronkelijke hoek-, snelheids- en hoogteberekening.
Daarna voert de keeper zijn oorspronkelijke herstelbeweging, opstaan en
state9-terugloop uit. Deze uitbreiding is onderdeel van
`logic/recovered_keeper.c`; de publieke `powergoal_keeper_tick`-API blijft
dezelfde.

M9 bouwt hierop voort met de afzonderlijke duikcaller`0x1cc36`: dezelfde
afweerhelper is daar onderdeel van een eigen vangst-/afweerkeuze en
hersteltiming. Dat nieuwe contract, de oorspronkelijke overgangsrequests
en239 extra MAME-intervallen staan in [keeper-reaction.md](keeper-reaction.md).
Dit document en zijn105-interval capture blijven het bewijs voor de
oorspronkelijke M8-afweerketen.

De [routinekaart](../build/pwrgoal/keeper-deflect/routine-map.json) koppelt
de nieuwe helper en zijn interne plaatsings-/tellerhelpers aan hun exacte
ROM-bytes. De volledige continuation staat daarnaast bij
`powergoal_keeper_continue` in de [assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html).
De concrete referentie blijft de aangeleverde Power Goal 2.5O-ROM met
SHA256 `3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.

## De afweerhelper is synchroon

`powergoal_keeper_deflect(ram, actor, context, program)` vertegenwoordigt
**`0x2162e..0x2176e`**, inclusief de bestaande balhelper **`0x2b1b8`**.
De oorspronkelijke routine eindigt met een echte RTS; zij is geen nieuwe
coroutine en bevat geen animatiewachttijd. A2, A6 en het bestaande RAM bepalen
haar invoer. Zij vereist geen verborgen inkomende D-registerwaarde.

De helper vraagt geluid **`0x89`** aan, wist actorbezitbit6, schrijft de actor
als laatste balcontact op `0x411b8e` en zet actorflag5. Daarna kiest hij de
oorspronkelijke afweerparameters:

| Voorwaarde | Hoek | Afstand | Snelheid |
|---|---|---:|---:|
| Contextbyte `+0x32` niet nul | Actorwoord `+0xf0`, met lage byte −15 + (`seed & 31`) | `0xa00` | 24 + (`seed & 15`) |
| Context `+0x32 == 0`, unsigned mode `+3 < 0x41` | Originele team-/richtingbranches met byte-wrap | `0x700` | 32 + (`seed & 7`) |
| Context `+0x32 == 0`, unsigned mode `+3 >= 0x41` | Teamhoek 0/128, lage byte −31 + (`seed & 63`) | `0x400` bij signed balsnelheid ≤24, anders `0x600` | 24 + (`seed & 7`) |

`seed` is exact de bestaande byte op **`0x408115`**. De reconstructie voegt
geen randomgenerator toe. De eerste tak bewaart het hoge byte van actorwoord
`+0xf0`, omdat het origineel eerst een woord laadt en daarna `SUB.B` en
`ADD.B` uitvoert. De gewone lage tak verplaatst de bal eerst naar actor-XY en
actorhoogte +`0x300`. De andere twee takken behouden hun inkomende balpositie.
Bij `context+32 == 0` wordt bovendien het oorspronkelijke woord op `0x410836`
naar16 geschreven.

Vervolgens vraagt de helper geluid **`0x6b`** aan en voert hij de reeds
gereconstrueerde `powergoal_deflect_ball` uit. Daardoor blijven doelpositie,
Q14-snelheidscomponenten, vluchttijd, verticale impuls, balflags en
curve-reset exact aan dezelfde ROM-instructies gekoppeld.

## De caller bepaalt wanneer het herstel begint

De gewone keepercallers vragen vooraf geluid **`0x6f`** aan en wissen
contextbyte `+0x32`. Hun vervolg is niet uniform:

| Callsite → return | Oorspronkelijke route | Begin herstel |
|---|---|---|
| `0x1c474 → 0x1c478` | Bewegingsfase, contextflag37 | Volgende update |
| `0x1c4a8 → 0x1c4ac` | Bewegingsfase, oorspronkelijke random-/baltimergrens | Volgende update |
| `0x1c5fa → 0x1c5fe` | Wachtfase, contextflag37 | Dezelfde update |
| `0x1c628 → 0x1c62c` | Wachtfase, oorspronkelijke random-/baltimergrens | Dezelfde update |
| `0x1c854 → 0x1c858` | Ready-fase, contextflag37 | Volgende update |
| `0x1c978 → 0x1c97c` | Catch-ingang, contextflag37 | Dezelfde update |

De eerste, tweede en vijfde route schrijven `actor+de = 0x1cbd0` en keren
terug. De overige routes springen rechtstreeks naar **`0x1cbd0`**. De C-code
bewaart dit onderscheid met `deflect_immediate`; een universele extra yield
zou de timing en de eenmalige balplaatsing veranderen.

## Herstel, poses en terugloop

Ingang **`0x1cbd0`** reset de animatietellers en selecteert via **`0x20800`**
de oorspronkelijke afweertabel. De selector bewaart de originele byteoptelling
van de kijkhoek, teamkeuze, richtingsvertakking en LOD. Helper **`0x21770`**
plaatst de vrije bal één keer op de gekozen richtingsafhankelijke offset.
De X-begrenzing is symmetrisch rond beide doelen; de tabel op **`0x217be`**
bevat acht X/Y-paren. Daarna wordt de actorhoogte nul.

De lus op **`0x1cbea`** tekent de expliciete bodypose via **`0x22996`**,
vraagt grondschaduw **`0x3d5`** met renderwoord0 aan en verplaatst de keeper
met de oorspronkelijke Q15-routine op snelheid16. De veldbegrenzing volgt
dezelfde oorspronkelijke routine als de andere actorbeweging.

Body en schaduw horen bij dezelfde XY vóór de verplaatsing. De body gebruikt
de al door de buitenste keeperloop gecachte projectie; de schaduw gebruikt
grondhoogte0. De C-eventsoort **`POWERGOAL_KEEPER_GROUND_SHADOW = 9`** bewaart
graphic-ID in `id` en wereld-X/Y in `p1/p2`. Projectie **`0x4580/0x4716`**
en de achtergrondallocator **`0x3220`** blijven renderergrenzen. Er wordt
geen extra projectie in het actie-RAM geschreven.

Zonder overname van balbezit worden dertig herstelupdates getekend.
Wanneer een andere actor de bal bezit, voert **`0x21872`** de oorspronkelijke
extra tellerverhoging van drie uit en verlaagt contextwoord `+0x26` vanaf
signed4 met vier. De gewone lus telt daarna zelf één update bij. Dit kan
het herstel eerder beëindigen.

Vanaf **`0x1cd94`** worden geluid **`0x6d`**, de juiste opstaantabel via
**`0x20ec8`** en de oorspronkelijke terminale animatieflag uitgevoerd.
Deze fase heeft geen grondschaduwverzoek. De terminale vlag vraagt state9
aan; de echte dispatcher kiest vervolgens **`0x1de34`**.

State9 behoudt de oorspronkelijke contact-, schot- en losse-balbeslissingen,
berekent zijn doel via `0x22a86/0x4ea8` en loopt met actorstat `+0xfa` terug.
Bij het bereiken van de oorspronkelijke afstandsgrens kiest hij state1 of
de bestaande menselijke keeperroute. Er wordt geen hostreset uitgevoerd.
Een nieuwe losse-bal- of duikbeslissing blijft een eigen expliciet
vervolgadres wanneer die routine nog niet is gereconstrueerd.

De interne bewegingstaart **`0x1dff4`** ontvangt levende `D0.w` uit de direct
voorafgaande geometriecall. Die caller heeft exact hetzelfde woord al naar
actor `+0x5e` geschreven; de C-code gebruikt dat bewezen opgeslagen woord.
Een willekeurige losse resume op `0x1dff4` wordt niet aangeboden zonder dit
registercontract.

## Uitvoeringsbewijs

[Het nieuwe validatierapport](../build/pwrgoal/keeper-deflect/validation.json)
bevat **9.172 geslaagde vergelijkingsgevallen**:

| Groep | Gevallen |
|---|---:|
| Alle256 seedbytes, beide teams en vijf modegrenzen | 2.560 |
| Gerichte tak met hoge hoekbytes en byte-wrap | 1.792 |
| Oorspronkelijke caller- en updategrenzen | 192 |
| Volledige afweer-/opstaanreeksen over teams, richtingen en LOD | 2.832 |
| Bezitsovername, signed tellers en woordgrenzen | 420 |
| State9-beslissingen en oorspronkelijke branches | 1.200 |
| Doorlopende afweer tot opnieuw uitgevoerde normale dispatch | 176 |

De vergelijking controleert alle128KiB Work RAM, behalve256 begrensde
call-stackbytes en het synthetische retourwoord. Ook de oorspronkelijke
RTS/SP, alle toegestane write-adressen en geordende geluid-, body- en
schaduwevents worden gecontroleerd. De beslissingen, beweging, balberekening,
body-interpreter en originele projectie-instructies worden in de oracle
ongewijzigd uitgevoerd. Alleen de benoemde externe sound/task/effect/queue-
bodies zijn door RTS vervangen.

### Onafhankelijke natuurlijke MAME-actie

`captures/keeper-deflect-001` is een ongewijzigde MAME-run vanuit lege NVRAM,
zonder invoer- of geheugeninjectie. Keeper **`0x412dc8`** bereikt de
wachtfasecaller met return **`0x1c62c`**. De capture omvat de afzonderlijke
afweerhelper en **105 opeenvolgende keeperintervallen**, tot state9 zijn
oorspronkelijke volgende state aanvraagt.

De native vergelijking bevestigt per interval **922 afgebakende Work-RAM-
bytes**, waaronder het volledige actorrecord, de58-byte keepercontext,
balrecord, contact-/doelvelden en de betrokken soundstate. Daarnaast komen
alle **2.048 bytes gedeeld sound-RAM** overeen na uitvoering van de bestaande
native soundproducer. De soundreeks bevat `0x89`, `0x6b` en `0x6d`.

Alle **34 oorspronkelijke bodyverzoeken** en **30 grondschaduwverzoeken**
hebben dezelfde argumenten en timing. Andere bodyupdates zijn door de echte
zichtbaarheidspoort geclipt. De afzonderlijke rendererqueue, achtergrond-
VRAM-allocator en scheduler-stack worden niet als gereconstrueerde actie-RAM
opgevoerd. Deze capture bewijst geen volledige schermpixel- of audiomixgelijkheid.

## Opnieuw uitvoeren

```bash
PYTHONPATH=/pad/naar/analysis-deps python3 scripts/validate_keeper_deflect.py
```

Voor een nieuwe onafhankelijke capture:

```bash
python3 scripts/capture_keeper_deflect.py \
  --mame /pad/naar/mame --out captures/keeper-deflect-new
PYTHONPATH=/pad/naar/analysis-deps python3 scripts/validate_keeper_deflect.py \
  --capture captures/keeper-deflect-new
```

Gebruik een nieuwe lege uitvoermap. Het capturepakket bewaart debugger-
commando's, registergrenzen, RAM vóór/na iedere interval, gebruikte scripts,
runargumenten en checksums. De compilerafhankelijkheden worden vóór de
validatie gehasht en na afloop opnieuw gecontroleerd.
