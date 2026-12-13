# Oorspronkelijke pass-, schot- en omkeeracties

De veldspeler-AI kan zijn gekozen pass, lob, grondschot en omkeeractie nu
daadwerkelijk uitvoeren. `logic/recovered_ai_actions.c` volgt de oorspronkelijke
voorbereiding, balvrijgave, animatietellers en terugkeer naar de bovenliggende
spelertaak. De module vraagt geen synthetische knoppen aan de menselijke
controller. Zij gebruikt de actorvelden die de originele AI heeft gekozen.

De eerste echte aftrapontvanger is onafhankelijk gevolgd: de bestaande
AI-vergelijking bewijst vijftien dribbelintervallen en de keuze voor `0x157b8`.
De aanvullende MAME-opname bewijst de daaropvolgende **31 actie-intervallen**:
zeven voorbereidende tekenupdates, vrijgave bij interval acht, in totaal dertig
tekenupdates, en vervolgens de oorspronkelijke eindgrens `0x14ba8`.

## Code, assembly en bewijsmateriaal

- [`recovered_ai_actions.c`](../logic/recovered_ai_actions.c) en
  [`recovered_ai_actions.h`](../logic/recovered_ai_actions.h) bevatten de
  actiecoroutines en expliciete vervolgstate.
- [`routine-map.json`](../build/pwrgoal/ai-actions/routine-map.json) koppelt
  iedere relevante C-functie aan originele ingangen, exacte assemblybereiken,
  gedeelde codestaarten, ROM-tabellen en testgroepen. Deze kaart voedt de
  centrale viewer met de echte MAME-assembly naast de C-bron.
- [`validate_ai_actions.py`](../scripts/validate_ai_actions.py) en
  [`validation.json`](../build/pwrgoal/ai-actions/validation.json) bevatten
  de reproduceerbare instructievergelijking en resultaten.
- [`ai-lob-action-001/run.json`](../captures/ai-lob-action-001/run.json)
  bewaart de onafhankelijke MAME-run, registers, captures en checksums.
- [`ai.md`](ai.md) beschrijft de eerdere aanvallende keuzes en beweging;
  [`player-control.md`](player-control.md) beschrijft de gedeelde menselijke
  controller- en bewegingsroutines.

## Ondersteunde originele ingangen

| Ingang | Oorspronkelijke actie | Voorbereiding | Vervolg na afloop |
|---|---|---|---|
| `15442` | AI-omkeerbeweging | Vier poses, ieder drie yields | RTS naar de gewone AI-lus |
| `15790` | Korte afstandspass | Geen voorbereidingsreeks | `14ba8` |
| `157a6` | Pass met pakket `00230900` | Originele passvoorbereiding indien vereist | `14ba8` |
| `157b0` | Pass met pakket `00260e00` | Originele passvoorbereiding indien vereist | `14ba8` |
| `157b8` | Pass met reeds gekozen snelheid/afstand | Originele passvoorbereiding indien vereist | `14ba8` |
| `159d4` | Kort grondschot | Geen voorbereidingsreeks | `14ba8` |
| `159ea` | Middelsterk grondschot | Originele schotvoorbereiding indien vereist | `14ba8` |
| `159f4` | Sterk grondschot | Originele schotvoorbereiding indien vereist | `14ba8` |

De pakketten zijn letterlijke combinaties van actorwoorden `+8a` en `+8c`.
Hun betekenis verschilt per actie. Bij de afstandspass zijn het horizontale
snelheid en doelafstand; bij het grondschot worden zij gebruikt voor verticale
impuls en horizontale snelheid. De API vermengt deze contracten niet.

Bij de langere pass wordt de voorbereiding overgeslagen wanneer actorbyte
`+90` al gezet is; het oorspronkelijke woord wordt dan gewist. Het grondschot
heeft dezelfde soort route via byte `+94`. Een korte pass of kort grondschot
gaat rechtstreeks naar vrijgave. De testcases omvatten beide routes.

## Timing komt rechtstreeks uit de ROM

De gemeenschappelijke reeks `0x17322` leest signed woordtellers uit de ROM.
Door de oorspronkelijke `DBRA`-volgorde duurt een pose met teller nul één
yield, en een pose met teller twee drie yields. De volgende pose wordt pas
ingelezen nadat die reeks is voltooid. De negatieve terminator beëindigt de
reeks zonder een extra kunstmatige wachttick.

| Reeks | Grafische basistabel | Tellertabel | Woorden vóór de terminator | Aantal yields |
|---|---|---|---|---:|
| Passvoorbereiding | `15788` | `14fda` | `1, 0, 0, 2` | 7 |
| Passuitzwaai | `15780` | `15944` | `2, 2, 4, 2, 2, 2, 2` | 23 |
| Grondschotvoorbereiding | `159cc` | `15af8` | `1, 1, 1, 2` | 9 |
| Grondschotuitzwaai | `159c4` | `15b02` | `2, 6, 4, 4, 4, 4` | 30 |

Een volledige pass met voorbereiding heeft daardoor dertig tekenupdates en
een afzonderlijke afsluitende resume. Wanneer de voorbereiding eindigt, wordt
snelheid `+88` nul voordat de vrijgave en eerste uitzwaaipose in **hetzelfde
interval** worden uitgevoerd. Een rechtstreeks gekozen korte actie behoudt
de oorspronkelijke snelheid acht. De host voegt hier geen nieuwe snelheid
of tick aan toe.

Iedere bewegende pose gebruikt de wereldpositie van vóór de beweging als
renderanker. De beweging en facing-update wijzigen ondertussen de werkelijke
actorpositie. Dit ogenschijnlijk kleine volgordedetail is meegenomen in de
vergelijking van alle renderargumenten.

De AI-omkeeractie bewaart de beginrichting in `+98`, draait de bewegingsrichting
een halve slag en verhoogt de snelheid volgens de originele signed en
unsigned vergelijkingen. Na twaalf tekenupdates eindigt zij met een
bytecorrectie van `0x80`. De vergelijkbare menselijke omkeeractie gebruikt
op haar eindpad `0x78`; de twee eindpaden zijn afzonderlijk behouden.

## Balvrijgave, kromming en geluid

De passhelper `0x15886` leest de bestaande richtingsinvoer, plaatst de bal op
de originele offset van 64 wereldeenheden en voert de afstandsafhankelijke
lancering van de bal uit. Hij kiest geluidsopdracht `0x51`, `0x52` of `0x60` op basis
van het exacte parameterpakket. De byteverschillen tussen kijkrichting en
bewegingsrichting bepalen de oorspronkelijke krommingsroute.

Daarvoor is een expliciete `powergoal_curved_kick_to_distance`-ingang toegevoegd
aan de bestaande module voor balvrijgave. De originele ingangen `0x2b004` en
`0x2b00c` zetten curve `FF` respectievelijk `01` en springen naar de gedeelde
staart `0x2b022`. De bestaande gewone ingang `0x2b01e` wist de curve. Een
gewone passhelper aanroepen en vervolgens pas het curvevlaggetje herstellen
zou het oorspronkelijke doelpositie verkeerd berekenen; de gekozen curve moet
al tijdens de afstandscorrectie aanwezig zijn.

De grondschothelper `0x15a54` is als precieze publieke ingang uit de bestaande
spelercode gehaald. Hij gebruikt de eerder herstelde doelhoekberekening
`0x303ba`, de oorspronkelijke lancering van het grondschot en alle oorspronkelijke
geluidsaanvragen. De menselijke controller blijft dezelfde helper gebruiken.

Balvrijgave vindt alleen plaats als de oorspronkelijke bezit-/matchvoorwaarde
toelaat. De follow-through blijft wel lopen wanneer de actor inmiddels geen
bal meer heeft. Ook deze niet-schietende route is gevalideerd.

## Exacte aansluiting op selectie en bovenliggende taken

`powergoal_ai_actions_begin` initialiseert alleen de expliciete hostcontinuation.
Iedere `powergoal_ai_actions_tick` loopt daarna tot de volgende **echte** yield,
eindgrens of nog externe actie. De gebeurtenis bevat dezelfde renderparameters
en geluidsopdrachten als de bestaande speler-API, plus:

- `yielded=1` voor een oorspronkelijke yield met wachttijd één;
- `finished=1` met vervolg `14ba8` of `2f77e` wanneer de actie eindigt;
- `player.external_entry` voor een onvoltooide bijzondere spelactie;
- `fault_entry` voor een ongeldige rekenvoorwaarde die ook de oorspronkelijke
  code zou laten falen, zoals deling door nul bij snelheid nul.

De host voert de einddispatch in hetzelfde interval uit. Bij `14ba8` horen
de oorspronkelijke resetwrites en de daaropvolgende keuze tussen menselijke
controller en AI. Bij een AI-omkeeractie is de terugkeer een gewone RTS; de
normale AI-lus wordt hervat zonder die resetwrites.

Ook voor reeds lopende menselijke acties is deze scheiding nodig. De selector
kan actorbit7 veranderen terwijl een schot- of omkeerreeks bezig is. De nieuwe
`powergoal_player_tick_to_dispatch` stopt daarom na een grondschot op `14ba8`
en na een menselijke omkeeractie op `14bf0`, vóór de buitenste dispatch. De
bestaande `powergoal_player_tick` behoudt zijn eerdere contract. De nieuwe
`powergoal_player_idle` begint precies op `14cd4`: hij kopieert of decodeert
geen knoppen, zodat AI-idle geen menselijke invoer hoeft te veinzen.

## Bijzondere passbonus blijft een expliciete grens

Actorbyte `+8e` bit1 kan na vrijgave een extra vaste pose en yield activeren.
Daarna kan het origineel de bijzondere handlers `aef6`, `aefe` of `af12`
aanroepen. De voorbereiding, vaste pose, yield en voorwaarden zijn vertaald;
de bodies van die drie handlers blijven expliciet extern. De testcases
vergelijken hun exacte ingangsadres en geheugen vóór de aanroep. Er wordt
geen geslaagde bonus of condition-code-resultaat verzonnen.

Het originele register `A4` bewaart het controller-ability-adres over deze
extra yield. Dat adres blijft ook in de C-continuation bewaard. Een later
gewijzigde actorindex `+6e` mag de reeds lopende actie niet stilzwijgend aan
een andere controller koppelen. Een gerichte testcase wijzigt die index in
de echte ruimte tussen twee yields en controleert de behouden `A4`-betekenis.

## Wat de vergelijking precies bewijst

De instructiesuite vergelijkt het volledige 128 KiB werk-RAM buiten 256 bytes
begrensde stackruimte en acht synthetische stack-/retourbytes. Alle writes
worden op hun volledige bytespan gecontroleerd. De enige vervangen bodies
zijn de afzonderlijke renderers en de geluidsdispatcher; hun exacte
aanroepargumenten worden geregistreerd. De keuze-, beweging-, animatietiming-
en instructies voor balvrijgave blijven ongewijzigd. De test stopt bij de echte
scheduler-yield en hervat diens aanroeper zonder andere taken te simuleren.

De aanvullende MAME-opname draait de echte game met de originele renderers
en scheduler tussen de intervallen. Daar worden per interval **718 bytes
actie-, bal-, lanceer- en geluidsstate** en **alle 2.048 bytes gedeeld
geluids-RAM** vergeleken. De actor wordt volledig vergeleken behalve zijn
twaalf bytes projectiecache `+4c..57`. ROM-grafiekbasis, pose, duur en afgeleide
graphic-ID komen overeen. De echte spritequeue, allocatie en schedulerstack
zijn niet onderdeel van deze actieclaim. De geluidsaanvraag wordt in deze
vergelijking door de afzonderlijk herstelde geluidsdispatcher uitgevoerd.

De bestaande regressies blijven groen: 22.521 spelergevallen, 6.387
gevallen voor balvrijgave en 16.971 AI-keuze-/bewegingsgevallen. De nieuwe
actiesuite en haar precieze telling staan in het gekoppelde validatieverslag.
Dit bewijst een complete pass-/schot-/omkeerketen binnen de ondersteunde
contracten; de overige luchtacties, tackles, bonusbodies en de volledige
F3-renderer blijven afzonderlijk werk.

```sh
PYTHONPATH=../powergoal-deps python3 scripts/validate_ai_actions.py
```
