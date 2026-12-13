# Oorspronkelijke veldspeler-AI: keuzes en beweging

`logic/recovered_ai.c` reconstrueert de oorspronkelijke rolinitialisatie,
bewegingshelpers en aanvallende beslissingen van Power Goal 2.5O. De routines
lezen de originele ROM-tabellen en actuele actor-, team- en balrecords. Zij
voegen geen nieuwe pass-, schot- of loopheuristiek toe.

De code is vergeleken met **16.971 oorspronkelijke instructiegevallen**, met
ongewijzigde instructies en nul onverwachte schrijftoegangen. Daarnaast zijn
**16 echte MAME-intervallen** van de eerste aftrapontvanger vergeleken: vijftien
keer dribbelen en daarna de oorspronkelijke keuze voor passactie `0x157b8`.
Alle werk-RAM buiten 256 bytes begrensde stackruimte en vier retourbytes matcht;
het gedeelde geluids-RAM verandert in deze beslissingsintervallen niet.

## Bronnen en rechtstreeks gekoppelde assembly

- [`recovered_ai.c`](../logic/recovered_ai.c) en
  [`recovered_ai.h`](../logic/recovered_ai.h): leesbare routines en contracten.
- [`routine-map.json`](../build/pwrgoal/ai/routine-map.json): per C-functie de
  oorspronkelijke ingangen, exacte codebereiken, tabellen, externe grenzen en
  bijbehorende testgroepen. Eindadressen van de bereiken zijn exclusief.
- [`validate_ai.py`](../scripts/validate_ai.py) en
  [`validation.json`](../build/pwrgoal/ai/validation.json): uitvoerbare vergelijking.
- [`ai-attack-movement-001/run.json`](../captures/ai-attack-movement-001/run.json):
  oorspronkelijke registers, captures, emulatorconfiguratie en checksums.

De centrale assemblyviewer gebruikt deze routinekaart voor de koppeling tussen
C en de echte MAME-disassembly. De bron-ROM is dezelfde vastgelegde versie als
in de overige subsystemen; de SHA-256 wordt vóór iedere instructietest getoetst.

## Oorspronkelijke dispatch

Vanaf `0x14bf4` kiest de originele taak de menselijke controller uitsluitend
wanneer actorbyte `+1` bit7 aan staat en matchstate nul is. Een controllerbinding
op `+0x6a` of een index op `+0x6e` is op zichzelf onvoldoende. De overige
normale veldspelers komen bij `0x2f758` terecht.

`0x2f758` kiest de rolbyte uit een tabel met 43 teamrijen van tien spelers.
`0x2f98a` initialiseert de AI-continuation en twee positie-offsets uit de
originele randomstate, en verhoogt die randomstate met `0x6543`.

De hoofdroute `0x2f77e` laadt het teamrecord opnieuw. Tijdens normaal spel kan
zij teruggaan naar de menselijke controller, een bijzondere actie kiezen,
het formatiedoel bijwerken en daarna de aanvallende of verdedigende routine
kiezen. Teambyte `+0x18` onderscheidt de kant die het laatst balbezit had van de
andere kant; hij is geen aanduiding voor menselijke versus computerbesturing.
De selector reconstrueert het bijwerken van deze teamvelden afzonderlijk.

De formatiedoelen en verdedigende keuzes staan in `recovered_ai_support.c`.
Deze module verzorgt de aanvallende route en de gedeelde beweging.

## Wat de routines terugwinnen

| Adressen | Gedrag |
|---|---|
| `2f758`, `2f98a` | Rol, beslissingsstate, randomoffsets en initialisatie |
| `2fab6`, `2fae8` | Twee verschillende oorspronkelijke snelheidsberekeningen |
| `2f9c6..2fb3c` | Naar een punt lopen, bal volgen, snelheid kiezen, draaien en veldbeweging |
| `50f0..51b4` | Afstand tot een nabije tegenstander, verdringing, snelheidsbeperking en actieselector |
| `2fe82`, tabel `2feae` | Hoekafhankelijke afstandsgrens om een schot te overwegen |
| `2fece..2ff96` | Schothoek en sterkte op basis van positie, keeper en randomstate |
| `2ff98`, `2ffcc` | Voorzetgebied en oorspronkelijke richting/afstand |
| `30012..30152` | Tabelgestuurde passontvanger, passafstand en vooruitgerichte pass |
| `30154..3025e` | Tegenstanders vermijden en richting aanpassen bij veldranden |
| `302e0..30334` | Draaien met veertien hoekeenheden naar de opgeslagen richting |
| `30336`, `2fb9a`, `2fb6a` | Voorwaarden en exacte keuze van contact-/luchtacties |
| `30c48..3127c` | Aanvallende beslissingen, wachttellers en opeenvolgende AI-continuations |

Snelheid wordt bewust niet met één algemene interpolatie berekend. `2fab6`
gebruikt unsigned vergelijkingen en een stap van ten minste één; `2fae8`
gebruikt een signed verschuiving en zijn eigen begrenzingsvolgorde. Ook de
byte-overflow bij hoeken en stats blijft behouden.

Een subtiel oorspronkelijk detail in `0x30012` blijft eveneens behouden: de
fallback kan de nog levende ROM-tabelpointer lezen wanneer de eerste kandidaat
ongeldig was. Deze toegang wordt niet vervangen door een aannemelijker
teammate-record. De vergelijking omvat de echte ROM- en RAM-lezingen.

## Acties, grenzen en continuations

`powergoal_ai_action` bevat het oorspronkelijke vervolgadres en de relevante
wordargumenten. Een nuladres betekent een echte RTS; het is geen extra tick.
Een bewegingsadres wordt door `powergoal_ai_move` uitgevoerd, dat eindigt bij
de oorspronkelijke teken-/idlegrens of een afzonderlijke spelactie.

Het teruggeven van bijvoorbeeld `0x157b8`, `0x15442` of een tackle-entry
betekent dat die handler is gekozen, niet dat hij al uitgevoerd is. De
gekoppelde actiemodule verzorgt de aangesloten pass-, grondtrap- en omkeerreeksen.
Overige acties blijven expliciete externe grenzen. Renderers, scheduler-yields,
balloop en de keuzevolgorde tussen actors blijven afzonderlijke onderdelen.
De volledige oorspronkelijke pass na deze beslissingen, inclusief de dertig
tekenupdates, vrijgave en einddispatch, staat met aparte instructie- en
MAME-vergelijkingen beschreven in [`ai-actions.md`](ai-actions.md).

De oorspronkelijke aanvallende state leeft in actorvelden `+0xbc` (familie),
`+0xbe` (vervolgingang), `+0xba` (wachtteller) en `+0xd8` (opgeslagen richting).
De gereconstrueerde beslisser hervat die velden rechtstreeks. Een `entry=0`
kan betekenen dat de originele bovenliggende lus in dezelfde update opnieuw
moet beslissen; de host mag daar geen kunstmatige wachttick invoegen.

## Validatie en grenzen

De suite varieert alle 43 rolrijen, de twee teamzijden, afstands- en
hoekgrenzen, byte-/word-overflow, hoge en lage snelheden, nabije tegenstanders,
passontvangers, randomwaarden, rolafhankelijke doelkeuze, aanvallende
continuations en bijzondere actievoorwaarden. Hij vergelijkt het volledige
128 KiB werkgeheugen buiten de begrensde synthetische stackruimte, relevante
retourwoorden en de oorspronkelijke volgende ingang. Alle writes worden op
hun volledige bytespan gecontroleerd.

De MAME-opname gebruikt echte game-uitvoering zonder geïnjecteerde registers
of game-RAM. De intervallen starten bij `0x30c48`, nadat de oorspronkelijke
formatietaak al heeft gelopen, en eindigen vóór de renderer of de gekozen
passactie. Dit bewijst deze beslissings-/bewegingsketen, geen volledige game,
geen volledige rendering en geen volledige AI-actiecatalogus.

```sh
PYTHONPATH=../powergoal-deps python3 scripts/validate_ai.py
```
