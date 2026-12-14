# Cartlib-bevindingen uit 2026

Dit bestand houdt vragen voor de **gedeelde bibliotheek** bij. De spelregels
en volgorde van veldbeurten horen bij de cart. Zie ook de
[migratie](plans/cartlib-migratie.md). Paden naar cartlib zijn vanaf de reporoot.

## 1. Directe FSM-input en EventEmitter gescheiden

`speler.state_machines:dispatch('slide')` bereikt uitsluitend `on`.
Een emissie bereikt uitsluitend `listen`. Voor een listener betekent geen
emitter de eigen emitter; `emitter=false` betekent ongefilterd. Dezelfde
naam kan via beide routes worden aangeboden zonder dubbele aflevering.
De actieve kinderen, concurrente toestanden en ouders delen de transitiecode.

De veldspelers ontvangen directe inputs. Bij de keepers blijven `collect`
en `power_contact` expliciete listeners: ActionEffects zendt deze events
uit. De wedstrijd luistert onder meer naar de cues uit de presentatietracks.

Meting op 14 december 2026: debugcart vóór (`9260ab6e4`) en met de
FSM-wijziging (`b6f373a1b` plus cartmigratie). Na veldintro via
`tests/field_entry.players(cup.new(19,0,0),6,1,3,0)` de lengtes van de
EventEmitter-abonnementslijsten per FSMComponent opgeteld:

| Componenten | Voor | Na |
|---|---:|---:|
| 20 veldspelers | 560 | 0 |
| 2 keepers | 16 | 4 |
| Wedstrijd | 22 | 19 |

Dit telt geen andere abonnees en meet geen tijd of heapgebruik.

## 2. Gedeelde Timelines — ondersteuning bestaat, gebruik is omslachtig

Deel poses, vluchtbanen en het gecompileerde programma. Deel de **afspeelkop**
alleen tussen acties die elkaar uitsluiten, niet tussen spelers. Twee spelers
kunnen dezelfde worp op verschillende momenten beginnen. Tijdens de greep
bepaalt één afspeelkop beide houdingen, daarna vliegt de geraakte speler op
zijn eigen klok. Een gelijktijdig onafhankelijk effect heeft eigen voortgang.

`cartlib/timeline/program.lua` hergebruikt een programma voor dezelfde definitie.
`timeline_component:register` maakt per eigenaar en id een afspeelinstantie.
Sinds `644a400da` zijn ook de FSM-instructies en voltooiingsacties gedeeld.
Dat staat los van de afspeelinstantie per eigenaar en id.
Een privé-Timeline in iedere FSM-toestand reserveert dus ook ruimte voor
inactieve toestanden. In `actors/footballer/duels.lua` staat één
definitie op de FSM-root. De toestanden kiezen via `play_options.params` en
`frame_count` hun gedeelde poses en eindpunt. `on_finished` bepaalt de overgang.
Dit werkt zonder wijziging van cartlib, maar de cart moet zelf de langste
reeks bepalen en de pose van de gekozen reeks bemonsteren.

De tussenversie met 25 kanalen per speler piekte op 1.686.512 bytes, de
versie met één kanaal en 29 actiefasen op 1.397.472 bytes (TS, 6.000 fysieke
frames, per beeld bemonsterd). Dit is **geen** geïsoleerde besparingsmeting:
ook de BIOS en het aantal acties verschilden. Onderzoek bij meer gebruikers
of afzonderlijk benoemde clips één expliciet afspeelkanaal kunnen kiezen
zonder eigen selectielogica en met behoud van inspectie in Studio.

## 3. Klok, veldvolgorde en levensduur — geen ontbrekende scheduler

* Net als bij `nemesis_s` is VBlank de bron. De gekozen beeldmodus van
  2026 geeft één spelstap per VBlank. Er is geen aparte voetbalplanner nodig.
  Handmatige fysieke Timelines lopen in de beurt van hun eigenaar. Een
  vrijgelaten speler die al aan de beurt was, beweegt pas de volgende tick.
* De wereld houdt aangemelde scènes in leven. Een lokale Lua-variabele laten
  vervallen is geen despawn. Twee proeven hielden ieder acht complete velden
  tegelijk vast en liepen bij het aanmelden van listeners uit het geheugen.
  Ze sluiten nu elke onafhankelijke variant met `m.scene:dispose()`. Dit
  bewijst geen lek in de emitter; het is een levensduurkwestie bij de aanroeper.

## 4. Toestand, tags en veldbeurten — drie verschillende taken

De actieve FSM-toestand **doet** het werk via `update`. Een opdracht als
`goal_kick` wijst de keeper één keer aan. Hij krijgt daarna geen herhaalde
opdracht om zijn eigen toestand op te zoeken. De actieve deelstaat verzorgt
de aanloop en de Timeline-overgang naar de uitzwaai geeft de bal vrij.

De FSM beheert de levensduur van een **toestand**. In `saves.lua` heeft
de ouder van afzet, vlucht en landing één tag: `keeper.save_committed`.
Een nieuwe landingsvariant valt daar automatisch onder. Naderen en op de
lijn wachten vallen erbuiten. Een Timeline kan een korter venster binnen
een animatie met een `tag`-track openen en sluiten. Geen van beide moet
per tick door de aanroeper worden bijgehouden.

De **toelating van een actie** hoort bij die actie. In `handling.lua` staan
de twee Action Effects van de keeper. Hun `blocked_tags` verschillen:
een doeltrap blokkeert oppakken, baluitgifte blokkeert een krachtschot,
en tijdens een ingezette redding zijn beide geblokkeerd. De bezitservice
test de contactruimte en probeert de actie, zonder zelf tags te lezen.
Weigert de keeper de losse bal, dan mag de volgende speler hem nog pakken.
Bij acceptatie wijzigt de handler eerst het balbezit. Het effect meldt
`collect` aan de FSM en de keeper verwerkt de vangst op zijn volgende beurt.
Dit zijn echte emittermeldingen, anders dan de lokale opdrachten in §1.

De **volgorde** is van de wedstrijd. Net als het vluchtsysteem in
`nemesis_s` selecteert `game/session.lua` met `active_definition_view` de
objecten die de wereld rechtstreeks moet bijwerken. Alleen de sessie start
een simulatiestap. De wedstrijd geeft de spelers in hun eigen beurt dezelfde
gameplayklok. Registreer niet ook `fsm_system.gameplay_tick` of
`bt_system.tick`: dan bewegen spelers buiten hun beurt, ook bij stilstaand
spel. De bekerreplay gebruikt hetzelfde sessiesysteem.

## 5. Spelsituatie waarnemen is iets anders dan een actie toelaten

`actioneffect_component:trigger` toetst `required_tags` en `blocked_tags`
op de **eigenaar** van het effect. De spits mag ook schieten wanneer de
keeper nog kan reageren. Hier is geen blokkade van een actie: de AI kiest
tussen een schot, een pass en verder dribbelen. De positie en de ingezette
redding van de tegenstander zijn waarnemingen bij die keuze. De spits
leest daarom de openbare tag van de keeper, niet diens deelstaten. Er is
geen kopie op de spits en geen effect dat alleen een vraag beantwoordt.

In `content/finishing.lua` staan de schothoek, afstand, doelvakken en de
richtingsvoordelen voor direct schieten na een redding. In de aanvalstest
lokt een hoog schot de sprong uit. Het oude veld `k.mode` werd niet meer
gelezen. In een aparte vergelijking met de voorgaande cart gaven 128
situaties bij elk van drie dribbeltijden dezelfde keuzes en baluitkomsten,
zowel tegen een vrije keeper als tijdens een redding.

## Twee wijzigingen zonder de keepercode te bewerken

* **Eerder uitkomen:** in `content/goalkeeper_tactics.lua` bepaalt
  `challenge.start` vanaf welke afstand tot de middenlijn de keeper de
  baldrager aanvalt. De Behaviour Tree houdt de taak actief binnen het
  ruimere gebied `pursuit`. Bij verlies van de baldrager kiest de selector
  nog in dezelfde beurt tussen de pass afdekken en de doelboog bewaken.
  Bij de reeks x = 0x1600, 0x1700, 0x1600, 0x1100, 0x1600 was het tempo
  1×, 2×, 2×, 1×, 1×. Met alleen de grens van 0x1700 naar 0x1500 werd
  dat 2×, 2×, 2×, 1×, 2×.
* **Aarzelen vóór de doeltrap:** zet in `content/goalkeeper_actions.lua`
  vooraan in `goal_kick.run_up` een extra pose
  `{hold=7,value={pose=0,stride=false}},`. Bij de bestaande uitbal uit
  `wide_shot` veranderde het schotmoment van 3820 naar 3827. De keeper
  stond bij beide schoten op (−6033, 2496) en de balsnelheid bleef 48.
  `stride=true` zou de keeper juist ook tijdens die extra poses verplaatsen.

Beide varianten zijn alleen in het geheugen opgebouwd en in de native
speler gedraaid. De cart bevat de oorspronkelijke spelkeuzes.
