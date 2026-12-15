# Spelerreactie `0x16b66`: achterwaarts vallen, liggen en opstaan

De M9-module voert de oorspronkelijke reactie op **`0x016b66`** uit tot haar
echte sprong naar reset **`0x014ba8`**. De keten omvat de omgekeerde
bewegingsrichting, voorwaardelijk balverlies, zes valposes met een afzonderlijk
hoogteregister, grondschaduw, landingsgeluid, een variabele ligpauze en drie
opstaanposes. De gedeelde ingang **`0x016c16`** is eveneens uitvoerbaar en
getest. M10 voegt de direct gekoppelde **voorwaartse reactie `0x016ab2`**
toe aan dezelfde C-module; haar eigen contactcaller, afwijkende beweging,
tabellen en bewijs staan in [contact-action.md](contact-action.md). De
hieronder beschreven M9-scope en haar 15.994 regressiegevallen blijven
afzonderlijk behouden. Verdere spelerreacties houden hun expliciete ROM-ingangen.

De oorspronkelijke code ondersteunt de naam *achterwaartse val*: zij telt
`0x80` op bij de lage richtingsbyte en tekent vervolgens een hoogteboog.
Een verklaring als blessure, overtreding of specifieke spelregel is hiermee
niet aangetoond.

## Code, assembly en bewijs

| Bestand | Inhoud |
|---|---|
| [`logic/recovered_player_reaction.c`](../logic/recovered_player_reaction.c) | De volledige reactie en gedeelde lig-/opstaart in C |
| [`logic/recovered_player_reaction.h`](../logic/recovered_player_reaction.h) | Coroutine-state, render-/schaduw-/geluidsevents en callercontract |
| [`routine-map.json`](../build/pwrgoal/player-reaction/routine-map.json) | Exacte code- en dataintervallen, ROM-hashes en koppeling naar C |
| [`validation.json`](../build/pwrgoal/player-reaction/validation.json) | **15.994** vergelijkingen met originele instructies en **87** onafhankelijke MAME-intervallen |
| [`scripts/validate_player_reaction.py`](../scripts/validate_player_reaction.py) | Reproduceerbare instructie- en capturevergelijking |
| [`scripts/capture_player_reaction.py`](../scripts/capture_player_reaction.py) | Runner voor een natuurlijke originele reactie, zonder game-RAM-, register- of inputmutaties |
| [`captures/player-reaction-002/run.json`](../captures/player-reaction-002/run.json) | MAME-run, registers per interval, gebruikte scripts en artifact-hashes |
| [`captures/player-reaction-native-m8-boundary/provenance.json`](../captures/player-reaction-native-m8-boundary/provenance.json) | Afzonderlijke native M8-invoerfixture; dit is geen MAME-capture |

De [centrale assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html) voegt deze
routinekaart samen met de bestaande mappings voor dispatcher, balvrijgave,
beweging en beeldselectie. De oorspronkelijke code-intervallen van deze
module zijn `[0x016b66, 0x016c06)`, `[0x016c16, 0x016c6a)` en de gedeelde
animatiestaart `[0x017322, 0x017368)`. Eindadressen zijn exclusief; de woorden
tussen deze gebieden zijn afzonderlijke tabellen.

## Werkelijke ingang en callback

De oorspronkelijke spelerhandler **`0x0168d6`** zet `0xc000` in het
actorflagwoord en zoekt de hoogste pending bit in actor `+0x3c`. De tabel op
`0x0168fe` wijst **bit 2** toe aan `0x016b66`. Het indirecte `JSR` op
`0x016942` legt **`0x016948`** op de stack als terugkeeradres. Vier gerichte
instructievergelijkingen controleren pendingwoorden `4`, `5`, `6` en `7`:
bit 2 krijgt steeds voorrang op eventueel aanwezige bits 0 en 1, de actorflags
zijn gelijk en de gestapelde return is exact `0x016948`.

De bestaande `powergoal_receive_player_tick` bevat deze dispatch al. Bij een
externe uitkomst `0x016b66` geeft de host dezelfde actorupdate door aan
`powergoal_player_reaction_tick`; de ontvangstanimatie op `0x016994` wordt
daarbij niet uitgevoerd. De C-module begint dus bij de geselecteerde reactie,
na de dispatchwrites.

Het grondduel kan via `0x0051b6`/`0x00521a` een slachtoffercallback aanvragen.
Die code schrijft de reactionbit, actorflags en aanvallerpointer op `+0x82`,
en roept `0x000b8a` aan met het slachtoffer-ID. De oorspronkelijke
callbackfunctie zoekt het actor-ID in de taakslots, haalt de geregistreerde
handler uit het slot, wist de registratie en voegt de handler toe aan de
opgeslagen uitvoercontext. De slachtofferreactie gaat daardoor via de
oorspronkelijke taakuitvoering lopen; zij is geen recursieve aanroep binnen
de grondduelbody. De native host transporteert deze callbacks en onderbreekt
de bestaande actie van de betrokken actor. De volgorde tussen actors blijft
onderdeel van het [teamhostcontract](team-host.md).

**`0x016b66` leest de aanvallerpointer op `+0x82` zelf niet.** De pointer blijft
behouden; de reactie hangt af van de slachtofferstate. De natuurlijke capture
heeft hier zelfs nul. De gerichte tests veranderen de pointer tussen yields
en controleren dat de reactie dezelfde oorspronkelijke writes uitvoert.
Ook binnenkomende registers van de onderbroken actie worden niet als nieuwe
hoogte of snelheid hergebruikt: de reactie initialiseert haar eigen D4,
sequencepointers en tellers.

## Beweging, bezit en levende registers

De ingang doet in deze volgorde het volgende:

1. Schrijf snelheid **2** naar actor `+0x88`.
2. Lees kijkrichting `+0x5e`, tel **`0x80` bij uitsluitend de lage byte** op
   en schrijf het woord naar bewegingsrichting `+0x5c`.
3. Zet actorflag bit 7 en voer bestaande balvrijgave **`0x02b288`** uit.
4. Initialiseer **D4 = 1**, actor `+0x9a = 32` en posecounter `+0x58 = 0`.
5. Gebruik de posewoorden op `0x016c78`, de tellers op `0x016c6a` en de
   bodytabel op `0x016b5e`.

De richtingoptelling is een originele `ADDI.B`. Bij bijvoorbeeld facing
`0x1280` wordt de bewegingsrichting `0x1200`; de hoge byte blijft behouden.
`powergoal_release_ball` geeft alleen bezit vrij wanneer de balflags en
eigenaarpointer aan de oorspronkelijke voorwaarden voldoen. Een actor die
geen eigenaar is, verandert hiermee geen bezit. Het event `release_called`
betekent daarom dat de oorspronkelijke helper is aangeroepen, niet dat de
actor noodzakelijk de bal bezat.

**D4 is de levende hoogte van deze actie.** Tijdens de eerste pose blijft
D4 gelijk aan 1. Vanaf de volgende pose, zolang D4 niet nul is, voert de ROM
een woordoptelling uit:

```asm
016BA6: D86A009A         add.w   ($9a,A2), D4
016BAA: 6B06             bmi     $16bb2
016BAC: 596A009A         subq.w  #4, ($9a,A2)
```

Een negatief woordresultaat zet D4 op nul en vraagt geluid **`0x006d`** aan.
Anders vermindert de impuls op `+0x9a` met 4. Op het landingspad wordt die
impuls niet nogmaals verminderd. Nulhoogte stopt verdere hoogte-integratie.
Dit gebruikt 16-bit overflow en de signed negatieve test van de oorspronkelijke
instructies. Een vrije hostberekening met floats zou een ander contract zijn.

Daarna voert `0x016f38` de oorspronkelijke veldbeweging en grenzen uit. Pas
**na** die beweging schrijft de reactie D4 naar actorhoogte `+0x0a`, tekent
de body en vraagt de schaduw aan. De coroutine bewaart D4 afzonderlijk van
het actorrecord: een wijziging van `+0x0a` tussen yields vervangt het levende
register niet. Gerichte tests gebruiken verschillende waarden voor beide
en controleren de oorspronkelijke uitkomst.

## Poses, tekenposities en timing

Iedere oorspronkelijke `0x000974`-yield krijgt wachtwoord **1**. De tellers
worden met `DBRA` bijgewerkt: een tabelwoord 8 betekent negen uitgevoerde
updates, inclusief de update vóór de eerste decrement.

| Fase | Tabellen en helpers | Duur | Rendercontract |
|---|---|---|---|
| Achterwaartse val | Body `0x016b5e`; poses `0x016c78`; tellers `0x016c6a`; helper `0x0179c4` | **3 / 9 / 9 / 4 / 4 / 4**, samen **33** updates | Body gebruikt **XYZ na beweging**; schaduw `0x0177fa`, offset 0, gebruikt dezelfde XY op de grond. |
| Ligpauze | Body `0x016c06`; helper `0x017a3a` | Actorbyte `+0x46` **plus 1**, of **121** updates wanneer woord `0x410090 == 3` | Grondprojectie `0x004580` en schaalhelper `0x004716`; pose 0; geen aparte schaduwaanroep. |
| Opstaan | Body `0x016c0e`; tellers `0x016b48`; gedeelde helper `0x017322 → 0x017368` | **17 / 9 / 9**, samen **35** updates | Poses 0, 8, 16; body gebruikt **XY vóór beweging**, bewaard in D2/D3. |
| Afsluiting | `0x016c5a → 0x014ba8` | Geen extra yield | Flags worden gewist; caller hervat reset en dispatch dezelfde update. |

De normale hoogteboog begint met `1, 1, 1, 33, 61, 85, 105, …`, bereikt
**145** op valupdates 11 en 12 en landt met geluid `0x006d` op valupdate
**21**. De natuurlijke capture bevestigt deze 33 hoogtewaarden afzonderlijk.
Het validatierapport bewaart ze met helper, tabel, pose, XY, facing, schaduw
en geluid in `independent_mame.normal_fall_timeline`.

De vier oorspronkelijke detailbases zijn:

| Familie | Tabel | Vier basis-ID's |
|---|---|---|
| Val | `0x016b5e` | `0x0774`, `0x0f9c`, `0x0f9c`, `0x1664` |
| Liggen | `0x016c06` | `0x0754`, `0x0caa`, `0x0f7c`, `0x1644` |
| Opstaan | `0x016c0e` | `0x075c`, `0x0cb2`, `0x0f84`, `0x164c` |

Richting en pose worden volgens de oorspronkelijke beeldhelpers toegevoegd.
De [AI-animatiedocumentatie](ai-animation.md) en bijbehorende export houden
de graphic-ID's, richtingen, detailkeuzes en samengestelde beelden apart van
deze actielogica. De bodyhoogte wordt niet naar de grondschaduw gekopieerd.
De lighelper gebruikt bovendien `0x004716`; de XYZ-body en het opstaan
gebruiken hun eigen projectie-/schaalpad.

## Einde: reset in dezelfde update

Na het laatste opstaanyield keert de gedeelde animatiehelper terug. De
oorspronkelijke staart wist actor `+0x3c` volledig, wist bits 7 en 6 van het
actorflagwoord en springt rechtstreeks naar **`0x014ba8`**. De lagere pending
bits worden dus ook gewist; de dispatcher keert niet terug om ze alsnog in
de oude `0x016948`-context af te handelen.

`powergoal_player_reaction_tick` meldt `finished = 1` met
`continuation = 0x14ba8`, vóór de reset zelf. De host voert de bestaande
reset uit en gaat nog dezelfde spelupdate door naar de oorspronkelijke
buitenste dispatch. `0x014ba8` herstelt in de ROM eerst de stackpointer uit
A6 en initialiseert de normale actorstate. De standalone coroutine port
geen volledige oorspronkelijke schedulerstack.

De natuurlijke actie heeft 33 val-, 18 lig- en 35 opstaanyields: **86 yields**
en **87 vergelijkingsintervallen**, inclusief de afsluiting. De gerichte
M8-native grensfixture heeft dezelfde duur. Andere waarden van actorbyte
`+0x46` of de globale mode veranderen alleen de ligduur volgens het genoemde
contract.

## Getoetste grenzen

### Vergelijking met originele instructies

| Testgroep | Vergelijkingen |
|---|---:|
| Callbackdispatcher met pendingbits 2 en eventueel 0/1 | 4 |
| Alle lage facingbytes, hoge bytes en vier bezits-/balflagvarianten | 1.024 |
| Live D4, signed hoogte-/impulsgrenzen en posepoort | 576 |
| **96 volledige coroutines**, inclusief gedeelde ingang en wijzigingen tussen yields | 14.303 |
| Werkelijk bereikte M8-native grens, met originele instructies opnieuw uitgevoerd | 87 |
| **Totaal** | **15.994** |

De oracle voert de ongewijzigde reactie-, bewegings-, bezit- en tellerinstructies
uit. Alleen de benoemde render-, schaduw- en soundbodies worden door
eventgrenzen vervangen. Alle **128 KiB Work RAM** worden vergeleken, behalve
256 begrensde stack-scratchbytes en acht bytes voor de synthetische
return/argumentruimte. Originele write-adressen en breedtes worden gemonitord;
alle niet-stackwrites moeten binnen actor- of balstate vallen en hun
uiteindelijke payload komt met de C-state overeen. Dit is geen claim dat de
compiler dezelfde afzonderlijke geheugenstores in dezelfde volgorde genereert.

De tests vergelijken ook de volgorde en argumenten van release, geluid, body
en schaduw; echte yield-PC, wachtwoord en resetgrens; en het behouden D4.
De volledige ketens bewaren de originele stack, A1/A4-pointers en D6/D7-tellers
over yields. De inputfixture uit de M8-host is uitdrukkelijk native invoer;
haar instructiereplay is een andere bewijsvorm dan de natuurlijke capture.

### Onafhankelijke natuurlijke MAME-uitvoering

MAME 0.276 bereikt zonder gamewijzigingen actor **`0x412cc8`** op `0x016b66`.
De actor heeft pendingwoord `0x0004`, ligbyte 17, global mode 0 en gestapelde
return `0x016948`. De runner bewaart registers, Work RAM en gedeeld sound-RAM
vóór en na ieder interval; debuggerbreakpoints registreren de echte
body-/schaduw-/geluidsargumenten. De eerste twee intervallen hebben ook
instructietraces.

Alle **87 intervallen** vergelijken exact op **706 relevante Work RAM-bytes**
en **2.046 gedeelde soundbytes**. Dat omvat het volledige actorrecord behalve
de 12 projectiecachebytes op `+0x4c..+0x57`, het volledige balrecord en de
bestaande main-CPU-soundstate. De bestaande soundproducer verwerkt de echte
commandowrites; body en grondschaduw hebben identieke vastgelegde argumenten
als de C-module.

De twee bytes op **`0xc00482`** zijn een pointer van de onafhankelijk lopende
audio-CPU. Zij veranderen in deze opname op intervallen **21** en **73**.
De main-CPU-producer schrijft ze niet; de vergelijking vermeldt hun werkelijke
waarden en sluit ze expliciet uit van haar producerclaim. Originele
renderbuffers, projectiecache, schedulerstack en volledige F3-pixels of
gemixte audio blijven buiten deze subsystemvergelijking.

De capturemap `player-reaction-001` bewaart een eerdere mislukte start door
een relatief loaderpad; daarbij werd geen game uitgevoerd. Het voltooide
bewijs gebruikt uitsluitend **`player-reaction-002`**. De validator controleert
de volledige bestandsinventaris van die capture en registreert alle gebruikte
bron- en inputhashes. Een gewijzigde bron tijdens de test wordt afgewezen.

## Herhalen en integreren

Vanuit de projectmap:

```bash
PYTHONPATH=../powergoal-deps python3 scripts/validate_player_reaction.py
```

Een nieuwe natuurlijke capture gebruikt een nieuwe lege uitvoermap:

```bash
LD_LIBRARY_PATH=/absoluut/pad/naar/mame-libraries \
python3 scripts/capture_player_reaction.py \
  --mame /absoluut/pad/naar/mame \
  --out captures/player-reaction-new --frame 1000 --timeout 180
```

Geef die map daarna met `--capture` aan de validator. Het loaderpad moet
absoluut zijn, omdat MAME vanuit de geïsoleerde capturemap start.

Voor hostintegratie zijn `powergoal_player_reaction_begin` en
`powergoal_player_reaction_tick` voldoende. Geef de echte actor, ROM en
Q14-cosinuswoorden door; roep de tick één keer per oorspronkelijk yieldinterval
aan. Bewaar `render_helper`, `render_height` en het afzonderlijke schaduwverzoek
naast de bestaande player-events. De module doet zelf geen nieuwe inputlatch,
balloop of andere actorupdate. Een volgende callback kan deze coroutine
onderbreken volgens het bestaande hostcontract. Na `finished` hervat de host
`0x014ba8` dezelfde update. De volledige oorspronkelijke scheduler en andere
reactie-ingangen worden hierdoor niet stilzwijgend vervangen.
