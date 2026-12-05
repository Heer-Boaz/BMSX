# Oorspronkelijke aankondigingen: GOAL, score, KICK OFF en CORNER KICK

`logic/recovered_announcement.c` voert de oorspronkelijke aankondigingstaak 25
uit als zelfstandige C-code. De module omvat de gewone ROM-teksten, de aparte
GOAL-presentatie, het scorebeeld, hun originele wachttijden, tilemapwrites en
de twee bijbehorende taak-7-programma’s. De aankondiging wist haar eigen
`0x410162` pas wanneer de oorspronkelijke afsluitcode wordt bereikt. Daardoor
kan de wedstrijdtaak op die werkelijke voltooiing wachten.

Dit is een reconstructie van dit taakprogramma en zijn concrete effecten.
De volledige oorspronkelijke taakplanner en F3-videohardware zijn nog geen
onderdeel van deze module. De host plant de yieldintervallen, videoqueue en
paletteworkers via expliciete, getoetste grenzen.

## Routes en oorspronkelijke timing

De aanvraag staat als signed word in `0x410162`. Het teken bepaalt de
schrijfrichting; het absolute ID selecteert de ROM-records. Een omgekeerde
schermrichting uit `0x40810a` beïnvloedt daarnaast de lijnscroll.

| Aanvraag | Oorspronkelijke route | Verloop |
|---|---|---|
| `±9` | `0x829a..0x8488` | KICK OFF: 2 startupdates, 40 binnenkomst, 60 wachten, 40 vertrek; 142 wachtupdates bij direct geaccepteerde eerste queueaanvraag |
| `±11` | `0x829a..0x8488` | CORNER/KICK op twee regels: dezelfde oorspronkelijke 2/40/60/40-timing, sound `0x0a`, echte afsluiting na142 wachtupdates |
| `±34` | `0x8498..0x8574` en gewone vertrekcode | Score: 2 startupdates, 12 voor het eerste getal, 8 voor het scheidingsteken, 22 voor het tweede getal en 40 vertrek; 84 wachtupdates |
| `±30` | `0x869c..0x8854` | Eigen GOAL-afbeelding, werkelijk paletteverloop en queuevoltooiing, 90 wachten, vervolgens 28 updates uiteenlopende lijnscroll; de totale duur hangt van de echte waitgates af |
| `31` | Gewone tekstroute | OWN GOAL uit de ROM; dezelfde gewone 40/60/40-route |
| `19`, `32`, `33` | Gewone tekstroute, ander fontword | SUDDEN DEATH, LOSS TIME en INJURY TIME zonder de tussenliggende 60 wachtupdates |
| `28`, `35` | Gewone tekstroute | GAME OVER en THANK YOU FOR PLAYING eindigen na de binnenkomst; de originele code voert geen gewone vertrekfase uit |
| `0` | `0x8296` | Taak beëindigen zonder een aankondiging te tekenen |

De tabel noemt getoetste aanvragen. Overige gewone tekstrecords worden door
hetzelfde oorspronkelijke tabelpad gelezen, maar hebben in deze suite geen
afzonderlijke volledige scenarioproef. Onbekende programmahervattingen blijven
herkenbaar als `external_entry`.

De C-state bewaart de plaats in de coroutine. `wait_ticks=60` betekent één
origineel verzoek aan `0x974` om zestig updates te wachten. Het is geen teller
die de C-code bij iedere willekeurige hostaanroep zelf verlaagt. De aanroeper
moet die wachttijd honoreren voordat hij `resume` opnieuw uitvoert.

## Oorspronkelijke tekens en tilemaps

De relatieve recordtabel staat bij `0x820a`. Records bevatten het geluidsword,
het aantal tekstrijen minus één en de voorwaartse/achterwaartse tekstgrenzen.
De regelposities en lijnscrollinstellingen komen uit de tabellen bij `0x827e`
en `0x8286`. Er worden geen nieuwe lettertypes, woordbreedtes of uitlijningen
voor de oorspronkelijke aankondiging bedacht.

Helper `0x8578` verwerkt de binnenkomende tekst. Een spatie en de smalle letter
I volgen een aparte tak: twee smalle tekens kunnen in één tekststap verschijnen.
De andere letters verplaatsen de schrijfpositie met de oorspronkelijke brede
stap. `0x85ec` wist de uitgaande kolommen als zes geordende longwrites per
tekstrij, verdeeld over drie tilemaprijen. De `±9`-cases toetsen beide richtingen
met de daadwerkelijke KICK OFF-tekst.

De hoekschopcaller `0xe810` geeft **decimaal `±11`** door aan `0x8256`
(hexadecimaal `±0x0b`). Het ROM-record op `0x8a18` bevat soundword `0x000a`
en de twee regels **CORNER** en **KICK**. Dit record gebruikt de bestaande
gewone aankondigingsroute volledig; er is geen extra announcemententry of
vervangende hosttekst nodig. De vier oorspronkelijke scenarioproeven combineren
beide tekens met beide schermoriëntaties. Ieder pad heeft83 coroutineaanroepen
en142 echte wachtupdates, inclusief de soundcall en het wissen van
`0x410162/0x410164` bij afsluiting.

De actor mag zijn benadering al voortzetten nadat `0x8256` de nieuwe tekst
heeft gestart. Hij wacht later op zijn werkelijke `0x410162`-veld; de
aankondigingsmodule maakt dit veld zelf nul. De aparte hoekschopcaller en
de task7-workers worden in de restartmodule gevalideerd. Hun taakvolgorde
wordt niet vervangen door een hosttimer voor tekstvoltooiing.

Fonthelper `0x5d5e` vertaalt de ASCII-byte via de ROM-map bij `0x5d1e` en de
pointertabel bij `0x5c7e`. Die pointers kunnen naar ROM én Work RAM verwijzen:
de smalle I gebruikt `0x410094`. Getallen en het scheidingsteken lopen via
`0x5daa`, inclusief de originele signed vergelijking en de bovengrens 99.

De gedeelde decoder `0x3664` leest de gecomprimeerde tilemaprecords. De port
behoudt herhaalde en oplopende tegelruns, de vier schrijf-/spiegelrichtingen,
het styleword en elke geordende 32-bit videowrite. De grote GOAL-afbeelding
komt rechtstreeks uit ROM-record `0x4923e`: 16 bij 8 cellen, geschreven vanaf
`0x6105c4` met styleword `0xc448`. Deze videowrites staan los van de sprite-
en keeperanimatieatlassen.

## GOAL en de echte voltooiingsvoorwaarden

ID 30 neemt een aparte codeweg voordat de gewone tekstpointers worden
opgebouwd. Hij wist eerst de oorspronkelijke tilemap- en lijnscrollgebieden
via `0x2cde`, wist twee displaywoorden in Work RAM en wacht één update.
Vervolgens vraagt hij taak 7 met entry `0x8878` aan. Die taak registreert
callback `0x88da` en vult de twee oorspronkelijke lijnscrollgebieden. De
volgende task25-hervatting signaleert taak 7 via `0xb8a`; de geregistreerde
callback laat het effect in de originele stappen van vier aflopen.

Na het tekenen van GOAL volgen de oorspronkelijke palettebewerkingen voor
groep `0x48`:

1. `0x3838` markeert de twee gebruikte groepen en vraagt de originele zwarte
   palettefill aan. Een volle videoqueue veroorzaakt een herhaalde wachtupdate.
2. `0x38f8` reserveert een van negen echte descriptors, schrijft bron en timing,
   verhoogt `0x40f546` en vraagt paletteworker 3 aan. De eerste overgang gebruikt
   bron `0x467b2` en parameter `0x00040010`.
3. `0x3b74` blijft wachten zolang de echte teller niet nul is. De afzonderlijk
   gereconstrueerde worker in `recovered_presentation.c` verlaagt die teller
   zelf bij voltooiing. Task25 doet dat niet.
4. De palettecopy uit `0x3c40` wacht op acceptatie én voltooiing. Daarna wordt
   de volgende originele paletteworker aangevraagd met `0x00020010`.
5. Taak 7 met entry `0x8858` reserveert zijn private 256 bytes en publiceert
   het signed adresverschil tot `0x410000` in `0x410164`. Na de originele
   wachttijd van 90 gebruikt task25 precies dat bufferadres.
6. De laatste paletteworker gebruikt bron `0x3bc0` en parameter `0x00080010`.
   De 128 lijnvertragingen komen uit de oorspronkelijke randomroutine
   `0x1fbe`; ook de wijzigingen van de gedeelde randomstate `0x40e860` blijven
   behouden. De 28 scrollyields en kolomwisacties worden geheel uitgevoerd.

Pas daarna bereiken `0x8480/0x8484` het wissen van aankondiging en gedeeld
bufferword. Taak `0x8858` ziet die nul op zijn volgende eigen hervatting en
eindigt. Een host mag deze grenzen niet vervangen door een geschatte totale
GOAL-timer.

## Publiek C-contract en events

De header bevat drie groepen functies:

- `powergoal_announcement_begin` en `powergoal_announcement_resume` voor task25;
- `powergoal_announcement_effect_begin`, `_effect_resume` en `_effect_signal`
  voor de twee task7-programma’s;
- `powergoal_announcement_draw_record` voor de oorspronkelijke tilemapdecoder.

De task25-state bevat zijn eigen 128 bytes private coroutinecontext. De
host reserveert daarnaast expliciet een 256-byte Work RAM-gebied voor taak
`0x8858` en geeft dat adres aan `begin` mee. Dit vervangt uitsluitend de
stackallocatie door de nog externe scheduler; de gepubliceerde pointer en het
gebruik van dat buffer blijven oorspronkelijk.

Resultaten bevatten geordende directe videowrites, videoqueueverzoeken,
geluidscalls, taakallocaties, callbacks en callbackregistratie. Een directe
write vermeldt adres, waarde, breedte en herhaling. Queueverzoeken noemen het
oorspronkelijke entryadres, bron of fillwaarde, bestemming, aantal en het
extern aangeleverde acceptatieresultaat. De header beschrijft elk eventveld.

`0x35f0` vult het opgegeven aantal **32-bit waarden**. `0x363e` vraagt de
uitvoerder `0x34a8` aan: die leest hetzelfde aantal **16-bit packed kleuren**
en schrijft per invoerword één **32-bit `0x00RRGGBB`-kleur**. De kanalen
worden via de oorspronkelijke lookup bij `0x34f8` geëxpandeerd. Een rauwe
bytecopy is hier onjuist. De host gebruikt hiervoor dezelfde getoetste helper
`powergoal_palette_expand_word` als de paletteworker. De 33 gerichte
uitvoerderproeven controleren ook de verplaatsing van bron- en doelpointers:
twee bronbytes en vier doelbytes per kleur.

De queuegrenzen verschillen bewust:

- De eerste tekstfill en palettefill/copy proberen opnieuw na een volle queue.
- Een mislukte gewone scrollupdate gaat naar de oorspronkelijke diagnostische
  entry `0x8640`. Die diagnose zelf is extern.
- De allerlaatste clear enqueue wordt volgens de ROM **niet gecontroleerd**.
  De aankondiging voert haar wisacties en afsluiting ook uit als deze queueaanvraag
  wordt geweigerd. Dat gedrag heeft een afzonderlijke differentiële proef.

De taak-7-schaalhelper controleert de beide queueuitslagen evenmin. De native
host moet daarnaast taakallocatie, callbackvolgorde en de echte kill-events
uit de wedstrijdmodule verwerken. Dat vormt nog geen algemene schedulerport.

## Vergelijkingsbewijs

Reproductie:

```bash
PYTHONPATH=../powergoal-deps python3 scripts/validate_announcement.py
```

`build/pwrgoal/announcement/validation.json` bevat **3.505 oorspronkelijke-
instructievergelijkingen**, met 103.624 waargenomen geheugenwrites en 37.215
geordende video-/eventvergelijkingen. De tellingen omvatten onder meer:

| Scope | Vergelijkingen |
|---|---:|
| Packed-palettequeue `0x34a8`, zwart/wit/R/G/B, gemengde words en aantallen | 33 |
| Gecomprimeerde tilemaprecords, inclusief alle 40 fontpointers en vier richtingen | 168 |
| Volledige KICK OFF-coroutines, beide richtingen en schermoriëntaties | 332 |
| Volledige CORNER/KICK-coroutines, `±11` en beide schermoriëntaties | 332 |
| Volledige scorecoroutines, inclusief enkele/dubbele cijfers en beide richtingen | 1.344 |
| Overige genoemde gewone teksten | 826 |
| Initialisatie-retry, interne queuefout en ongecontroleerde laatste clear | 183 |
| Taak-7-schaaleffect en bufferpublicatie/afsluiting | 138 |
| Lege aanvraag | 1 |
| Vier volledige GOAL-controllerpaden met expliciete palette-/queuewachten | 148 |

De controle vergelijkt de hele 128 KiB Work RAM buiten een begrensd synthetisch
stackgebied. De werkelijk gebruikte private context wordt daarnaast afzonderlijk
vergeleken: 52 bytes voor de gewone route en 128 bytes zodra de GOAL-lijnbuffers
zijn geïnitialiseerd. Ongeïnitialiseerde stackbytes krijgen geen fictieve
betekenis. Elke directe videowrite, queueaanvraag, externe eventparameter,
wachtduur en eind-/diagnosegrens wordt in volgorde gecontroleerd.
De C-bronnen, werkelijk gebruikte headers, validator en provenancehelper
worden vóór het compileren gehasht en na de volledige run opnieuw gecontroleerd;
het receipt bindt zo de testuitkomst aan de daadwerkelijk geteste bronbestanden.

De GOAL-controllerproef levert de completion van paletteworker 3 en de
bufferpublicatie door taak 7 identiek aan de originele en native kant aan.
De worker zelf heeft afzonderlijk oorspronkelijk-instructiebewijs in de
presentatiemodule; de opslagtaak en schaalcallback zijn hierboven afzonderlijk
getoetst. Deze aantallen worden niet nogmaals als een volledige scheduler-
vergelijking opgevoerd.

Daarnaast bewaart `captures/announcement-goal-draw-002` een echte MAME-call
`0x3664 → 0x86f0`, binnen een via gewone coin/start/selectie-input begonnen
wedstrijd. De gamecode en registers zijn niet aangepast. De C-decoder
reproduceert alle 128 oorspronkelijke longwrites van de GOAL-afbeelding;
de volledige 128 KiB tilemap-/lijn-RAMsnapshot en Work RAM buiten de 32-byte
registersavestack en returnslot zijn exact gelijk. De validatiereceipt houdt
MAME-snapshotbewijs en de geordende instructievergelijkingen apart.

`captures/announcement-kickoff-font-001` legt daarnaast de echte smalle I vast,
`0x3664 → 0x85ba`, met bron `0x410094` in Work RAM en styleword `0xc76c`.
Ook dat volledige tilemap-/RAMresultaat wordt tegen de C-decoder vergeleken.
Daarmee is de fontpointer naar dynamische RAM-data afzonderlijk gecontroleerd.

Dit bewijs betreft tilemapdata, timing en controlflow. Het is geen pixel-
vergelijking van de volledige GOAL-scène, geen volledige F3-renderer en geen
bewijs voor de complete oorspronkelijke taakvolgorde van een wedstrijd.
