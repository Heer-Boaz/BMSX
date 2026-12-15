# Originele assembly rechtstreeks naast de reconstructie

> **Bronpakket:** grote afgeleide uitvoer en volledige historische rapporten/captures
> zijn niet allemaal meegeleverd. Hun identiteit en bronbindingen staan in
> [het compacte bewijsregister](../evidence/index.json). Zie
> [rebuild-from-rom.md](rebuild-from-rom.md) en [resume-evidence.md](resume-evidence.md)
> voor automatisch opbouwen en de vereisten van volledige bewijsherhaling.

**Stand: M17, 2026-12-05.** De twee scorers `10296` en `10118` zijn nu
gekoppeld aan hun oorspronkelijke instructies, duur-/posetabellen, echte
callbackaanroepen en actuele C-blokken. Hun nieuwe suite vergelijkt 8.320
gevallen, waaronder de volledige ketens tot de werkelijke formatieaankomst.
De eerdere M16-official- en voorwaartse veldactiemappings blijven beschikbaar.
De actuele aantallen staan in [HANDOFF.json](../HANDOFF.json) en
[de exportvalidatie](../build/pwrgoal/rebuilt-assembly/validation.json). Historische
mijlpalen hieronder bewaren de toenmalige scope. Zie ook
[goal-actor.md](goal-actor.md), [camera.md](camera.md),
[goal-result.md](goal-result.md), [keeper-state6.md](keeper-state6.md) en
[goal-host.md](goal-host.md), [keeper-route.md](keeper-route.md) en
[field-action.md](field-action.md), [official-contact.md](official-contact.md)
en [front-ball.md](front-ball.md), plus [scorer-variants.md](scorer-variants.md).

Open **[de assemblyviewer](../build/pwrgoal/rebuilt-assembly/index.html)**. Die bevat de
oorspronkelijke MC68020-instructies, hun bytes, de gekoppelde C-definities,
ROM-tabellen en compacte attestaties van de concrete validatierapporten in één
zelfstandig HTML-bestand. Originele rapporthashes, scopes en gewijzigde
historische bronbindingen blijven zichtbaar; grote tracearrays zijn weggelaten.
Een webserver, externe JavaScriptbibliotheek of verbinding met internet is voor
dit overzicht niet nodig.

De kaart vormt voortaan een vast onderdeel van de reconstructie. Een benoemd
spelgedrag of een ROM-adres in een commentaar is onvoldoende om een precieze port
te beoordelen: ook de feitelijke instructies, de geteste grenzen en de versie
van de C-bron moeten beschikbaar blijven.

De actuele M17-export bevat **303 records**, waaronder alle **171 publieke
corefuncties**, met **16.193 unieke oorspronkelijke instructies**, **58.912
unieke opcodebytes**, **325 tabelreferenties** en **102 handmatig geverifieerde
blokannotaties**, gekoppeld aan **38 bronbestanden**. Het
[actuele validatierapport](../build/pwrgoal/rebuilt-assembly/validation.json) legt
de totalen en bronhashes vast. Gedeelde staarten kunnen in
meerdere records staan; de instructie- en bytetotalen tellen iedere locatie
één keer. De 13 nieuwe blokannotaties wijzen precies de gewijzigde
scorerlogica aan. De [ledger](../evidence/index.json) bewaart de oude
uitvoeringsclaims bij hun oorspronkelijke bronhashes en importeert afzonderlijk
het actuele scorerbewijs. Zijn geselecteerde totaal telt 617.789 historische
cases en 8.320 nieuwe cases elk éénmaal; asset-, host-, client- en bytecontroles
vergroten dat aantal niet. Zes oude rapporten hebben gewijzigde huidige
bronbindingen en blijven expliciet historisch.

## Nieuwe M17-koppelingen

| Gedrag | Oorspronkelijke assembly/data | Concrete C-koppeling |
|---|---|---|
| Bewegende scorer met drie rondes | Body `[0x10296, 0x1032c)`, WORD-programma `[0x10262, 0x1028c)` | Nieuwe cases in `powergoal_goal_actor_tick`; de eerste aftelling gaat vóór het eerste beeld, drie rondes leveren 285 beelden, daarna de bestaande veertig-update-staart. |
| Fase, richting en overlay | `[0x102ce, 0x1031a)`, beeldbases `[0x1025c, 0x10262)` | Hoge fasebyte vóór `ADDI.W 02aa`; afzonderlijke lage-byte-richting en looponderbeeld vóór de overlay. |
| Doelverschuiving en richtingsfallback | `[0x10118, 0x1017a)` | De twee gepakte doelwoorden verschuiven afzonderlijk met Q14. Actorbyte `5d` kiest de variant of rechtstreeks `ff0e`; die fallback herhaalt geen benadering. |
| Getagde duur-/posewoorden | Loader `[0x1017a, 0x10192)`, LONG-programma `[0x100b4, 0x10118)` | Echte gemarkeerde `JSR`-adressen, bewaarde returnstack, D5-pose en D7-duur; zeven callbacks binnen 162 body-intervallen. |
| Eigen bodyhoogte en afzonderlijke schaduw | `[0x10192, 0x101f4)`, beeldbases `[0x100ae, 0x100b4)` | Lage fasebyte en unsigned `LSR.W`; bij fase nul is body-D4 nul terwijl actorhoogte ongemoeid kan blijven. Schaduw `03d5` volgt via een afzonderlijke grondprojectie. |
| Werkelijke callbacks | `[0x101f4, 0x10202)`, `[0x1023a, 0x1025c)`, `[0xfd40, 0xfd4e)` | Snelheid, fase, D6, geluiden `89`/`74` en echte `RTS`; ongebruikte naburige callbacks worden niet geclaimd. |
| Werkelijk A3 na de selector | `[0xf5c4, 0xf5cc)` | `ADDA.W` verandert A3 vóór de indirecte sprong. Historische native selectoradressen `f470/f474` worden alleen bij expliciete oracle-import omgezet naar `10118/10296`. |

Alle details staan in de kleine
[scorerkaart](../build/pwrgoal/scorer-variants/routine-map.json), inclusief
code-/datahashes en twaalf specifieke C-casegroepen. De geïntegreerde viewer
voegt dertien gecontroleerde blokankers toe; één groep is verder uitgesplitst.
De 8.320 gevallen omvatten 5.474 intervallen in elf complete ketens en 2.846
gerichte randgevallen. De oorspronkelijk onbekende D6-invoer wordt met vier
willekeurige registerwaarden vergeleken; de historische fixture wordt niet
achteraf als een bekende fysieke registerdump behandeld.

De nieuwe natuurlijke scorerrecorder gebruikt gewone spelinput en bewaart
kleine gehashte verschillen per geheugenregio. De twee tot dusver begrensde zoekpogingen
hebben geen complete natuurlijke uitvoering van deze ingangen opgeleverd.
De instructietests met native begininvoer en de huidige native speelproef
blijven daarvan afzonderlijke bewijssoorten.

## Nieuwe M16-koppelingen

| Gedrag | Oorspronkelijke assembly | Gereconstrueerde C en bewijs |
|---|---|---|
| Officialcallback kiest de werkelijke reactie | Dispatcher `[0x70e0, 0x7108)`, callbackaanvraag `0x2ac62`, flagwrites daarna | Bestaande `powergoal_goal_official_dispatch` en de [officialkaart](../build/pwrgoal/official-contact/routine-map.json); de callback wordt pas in de latere officialslot verwerkt. |
| Twee officialreacties met gedeeld herstel | `[0x71ea, 0x7384)`, `[0x738a, 0x7438)`, `[0x74c4, 0x7520)` | `powergoal_official_contact_tick`; eigen geluiden, poses, levende A3/D5/D7, echte yields en terugkeer naar de gedeelde `0x6fa8`-staart. |
| Officialbeweging en beeldreeksen | `[0x7c44, 0x7c60)`, `[0x71cc, 0x71ea)`, `[0x735c, 0x7378)` | Helpers `move` en `draw_sequence`; originele Q14-beweging, twee D5-helften en letterlijke duur-/posewoorden. |
| Officialclip en zichtbare projectiecache | `[0x7bd6, 0x7bea)`, `[0x7c08, 0x7c24)` | `powergoal_official_contact_project`; afwijzing slaat de cachewrite over, schaduw blijft een afzonderlijk beeldverzoek. |
| Vier voorwaarts gerichte balacties | `[0x31810, 0x3198e)`, `[0x319ce, 0x31bb0)` | `powergoal_front_ball_tick`; staan en springen, passen en schieten, eigen houdposes, herstelduur en echte RTS-grenzen. |
| Contact, beweging en vasthouden | `[0x31bb0, 0x31bf2)`, `[0x31bf2, 0x31c1a)`, vier houdblokken vanaf `0x31882/0x318c2/0x31a76/0x31abe` | Helpers `contact`, `move` en `hold_position` in de [veldactiekaart](../build/pwrgoal/front-ball/routine-map.json); unsigned afstand, afzonderlijk gewrapte signed hoogtegrenzen en oorspronkelijke X/Y-tabellen. |
| Eigen vrije balbaan en beeldkeuze | `[0x318f8, 0x31944)`, `[0x31af8, 0x31b44)`, `[0x31c1a, 0x31c4a)`, `[0x179c4, 0x17a3a)` | `launch` en `powergoal_front_ball_images`; directe ongecurveerde vrijgave, verschillende verticale impulsen en vier originele beeldbases. |
| De echte selector- en AI-caller | Returns `0x2fc24/0x2fc2e/0x2fc70/0x2fc7a`, selector `0x2fe7e`, AI-staarten `0x31100/0x3125c` | `powergoal_aerial_attack_return`; het concrete vorige grensgeval gebruikt de geneste aanvallende caller en voert geen choice-reset uit. |

### Registers, vlaggen en code/data-grenzen

De M16-blokannotaties leggen enkele niet-uitwisselbare instructies expliciet
vast. De impulsclamp op `0x73b8` gebruikt **BPL na CMP.W**. Daarom kijkt de
tak alleen naar het teken van de gewrapte aftrekking; een gewone signed
minimumsnelheid zou bij waarden rond `0x8000` iets anders doen. De landing op
`0x728e` gebruikt juist **BLE na ADD.W**, inclusief de overflowvlag. De pose
bij `0x73e0` komt uit de **hoge byte** van het fasewoord op actor+38 en wordt
met **ADD.B** bij de beeldbasis opgeteld.

De staande veldactie leest of wijzigt de binnenkomende D6/D7 niet. De
schothoekhelper gebruikt die registers intern met een volledige MOVEM-save
en -restore. De bewaarde native M15-invoer voor actor `0x4132c8` vermeldt
D6.w = 80 als bekend; D7 blijft onbekend en wordt niet achteraf als nul
bestempeld. De springende ingangen definiëren D6 en D7 zelf voordat hun
bewegingshelper de registers leest. Dit verschil staat zowel bij de
coroutine als bij de echte selector-/callerreturns.

De houdtabellen `[0x3198e, 0x319ae)` en `[0x319ae, 0x319ce)` en de
beeldbases `[0x31c4a, 0x31c52)` zijn afzonderlijke **data**. De laatste groep
bevat exact `115a, 115a, 115a, 180c`. De official gebruikt eveneens
afzonderlijke basis-, impuls- en duur-/posetabellen op
`[0x717a, 0x71cc)`, `[0x7384, 0x738a)` en `[0x7438, 0x74c4)`.
Geen van die tabelbytes telt als uitgevoerde of vertaalde instructie.

De routinekaarten en receipts onderscheiden originele-instructietests,
eventuele natuurlijke MAME-opnamen en native grensinvoer. Een native RAM-dump
wordt door heruitvoering in een CPU-orakel geen natuurlijke MAME-opname.
Een begrensde capture die de bedoelde ingang niet bereikt, vergroot het
bewezen uitvoeringsbereik niet.

De twee toen bereikte scorergrenzen, `10296` en `10118`,
kregen een [afzonderlijke M16-werkbrief](next-scorer-context.md) met zeven
bytegecontroleerde MAME-listings, exacte tabellen en hervatbare native
fixtures. De extra 255 instructies en 820 bytes in die werkbrief zijn
toen **externe context** en telden niet als gereconstrueerde C in de
M16-totalen. De M17-kaart neemt alleen de daadwerkelijk vertaalde delen over;
code die al in een andere mapping stond, wordt in de unieke totalen niet
nogmaals geteld. De huidige native grenzen zijn `16142` en `fe08`; zie de
[volgende werkbrief](next-m17-boundaries.md).

## Eerdere M15-koppelingen

De historische M15-export bevatte 289 records, 166 publieke corefuncties,
15.564 unieke instructies, 56.724 unieke opcodebytes, 304 tabelreferenties,
73 blokannotaties en 36 bronbestanden. Zijn bronhashcontrole bevatte 43
bewijsrapporten met 834 bronbindingen. Deze aantallen beschrijven de
bewaarde M15-versie; de actuele export en bronhashcontrole staan hierboven.

| Gedrag | Oorspronkelijke assembly | Gereconstrueerde C en bewijs |
|---|---|---|
| Keeper vraagt state5 aan | Caller `[0x1c23a, 0x1c29c)`, aanvraag `0x1c28c`, echte RTS `0x1c29a` | Bestaande `powergoal_keeper_continue`, nu ook met het concrete M14-grensgeval gekoppeld aan de [keeperroutekaart](../build/pwrgoal/keeper-route/routine-map.json). |
| De volgende dispatcher kiest de ingang | `[0x1be9a, 0x1bed0)`, state5-pointer op `0x1bf04` | `powergoal_keeper_tick`; de vorige continuation `0x1c29c` wordt pas bij de volgende update door `0x1d85e` vervangen. |
| Losse bal benaderen en contact afhandelen | `[0x1d85e, 0x1d914)`, bewegingsstaart `[0x1da62, 0x1daac)` | `powergoal_keeper_route_continue`; animatie vóór contact, originele stateverzoeken en echte RTS-grenzen. |
| Benaderingsgebied | `[0x22b32, 0x22bb6)` plus human/AI-helper `0x1fa98` | `chase_area`; signed moeilijkheid en Y-grenzen, gewrapte magnitude en unsigned X-grenzen. |
| Keeperreactie state7 | `[0x1dd96, 0x1de34)`, programma's `[0x21e94, 0x21f14)` | `powergoal_keeper_route_continue`; side/LOD-keuze en terugkeer naar de oorspronkelijke state1-dispatch. |
| Beide veldactie-ingangen en gedeeld herstel | `[0x3271a, 0x32894)`, `[0x32ee8, 0x32f30)` | `powergoal_field_action_tick`; D6-snelheid en latere A3/D5-herstelstate blijven over de echte yields bewaard. |
| Beweging, contact en balpositie | `0x32906/0x3290c`, `[0x328b4, 0x328e6)`, `[0x327c2, 0x327ea)` | De helpers `move`, `contact` en `hold_position` in de [veldactiekaart](../build/pwrgoal/field-action/routine-map.json). |
| Vrijgave en eigen beeldkeuze | `[0x327f6, 0x32848)`, `[0x32924, 0x32996)` | `launch` gebruikt de echte ongecurveerde ingangen `0x2afa6/0x2b0e2`; `powergoal_field_action_images` bewaart de zes bases en eigen richtingoffsets. |
| Werkelijke terugkeer naar de AI | RTS `0x32f2e`, selectorreturn `0x2fe7e`, aanvallende staarten `0x3110e/0x3125e` | Bestaande `powergoal_aerial_attack_return`, opnieuw gekoppeld aan de concrete veldactie en haar oorspronkelijke callerbewijs. |

### Bytebewerkingen veranderen niet automatisch het hele woord

De nieuwe bloklinks benadrukken twee verschillende oorspronkelijke regels.
De keeper gebruikt `ADDI.B` gevolgd door `LSR.W`: alleen de optelling beperkt
zich tot de lage byte. De veldactie gebruikt `SUB.B`/`ADDI.B`/`LSR.B`, waarna
de tabeladresberekening alsnog het volledige gesigneerde indexwoord gebruikt.
Deze gevallen zijn rechtstreeks gekoppeld aan de C-casts en oorspronkelijke
instructies. Een normale achtbit-index of een woordbrede optelling zou hier
andere ROM-bytes kiezen.

De veldactie heeft afzonderlijke datablokken op `[0x32894, 0x328b4)`,
`[0x328e6, 0x32906)` en `[0x32996, 0x329b2)`. De laatste groep bevat zowel
richtingoffsets als zes beeldbases. Het herstelprogramma op
`[0x32f30, 0x32f42)` is eveneens data. Deze bytes worden nergens als
vertaalde instructies opgevoerd.

De native grensinvoer blijft herkenbaar als invoer uit onze C-proef.
De natuurlijke MAME-opname van de veldactie betreft ingang `0x3271a`;
beide ingangen, inclusief `0x32722`, hebben daarnaast oorspronkelijke
instructievergelijkingen. Een capturepoging die een ingang niet bereikt,
wordt niet als bewijs voor die ingang geteld. De precieze scopes en
captureaantallen staan in de subsystemreceipts.

## Eerdere M14-koppelingen

| Gedrag | Oorspronkelijke assembly | Gereconstrueerde C en bewijs |
|---|---|---|
| Cameravolger, taak 8 | Hervatten `0x6dfc`, opdrachtlus `0x6b3e`, hoofdgebied `[0x6b3e, 0x6e10)` | `powergoal_camera_follow_tick`; levende A2/A6-context en commandohandlers blijven gekoppeld aan de [camerakaart](../build/pwrgoal/camera/routine-map.json). |
| Versnellen en afremmen | `[0x6e10, 0x6e5a)` | `follow_acceleration`; BYTE-optelling en signed WORD-overflow hebben een afzonderlijke ASM/C-blokannotatie. |
| Projectietaak 6 | `[0x445e, 0x456a)`, rijen vanaf `0x47d0` | `powergoal_camera_projection_tick`; gedeeltelijke rijvernieuwing, integercoëfficiënten en videowrites zijn begrensd en getest. |
| Camera-settle, taak 36 | `[0x6e76, 0x6ea0)` | `powergoal_camera_settle_begin/tick`; de teller daalt alleen wanneer beide oorspronkelijke camerawoorden voldoen. |
| Resultaatpaneel 2b en detailtaak 2c | Paneel `[0x9dda, 0x9f74)`, detail vanaf `0x4324c`, callback `0x9ef6` | `powergoal_goal_result_resume`; de [resultaatkaart](../build/pwrgoal/goal-result/routine-map.json) bevat ook de exacte tile-, tekst-, naam-, vlag- en palethelpers. |
| Glijdende scorer | `[0xff04, 0xff96)` en `[0xffa6, 0xfff8)` | `powergoal_goal_actor_tick`; A4 wisselt van `0xffa6` naar `0xffbc`, met originele A3/D5/D6/D7 en tellersemantiek. |
| Glij- en finaletabellen | Bases `[0xfed6, 0xfedc)`; count/pose `[0xfedc, 0xff04)`; finale `[0xff96, 0xffa6)` | De [doelpuntkaart](../build/pwrgoal/goal-actor/routine-map.json) onderscheidt deze bytes van uitvoerbare code en koppelt ze aan de volledige actorvergelijking. |

De nieuwe camerakern heeft 12.624 originele-instructiegevallen en 823
consecutieve natuurlijke MAME-frames. Beide resultaattaken hebben 3.385
gevallen en 378 natuurlijke intervallen. De uitgebreide doelpuntkern heeft
29.195 gevallen. De 593 natuurlijke scorerintervallen betreffen de eerdere
variant `f7a0`; de nieuwe `ff04`-route heeft volledige instructie- en native
integratievergelijkingen. Dit onderscheid blijft in de bewijslinks zichtbaar.

De native adapters `team_camera_*` en `team_goal_result_*` staan afzonderlijk
in de kaart. Zij verbinden de teruggewonnen routines aan de lokale host;
er wordt geen oorspronkelijke ROM-body aan een adapter toegekend.

## Bestanden

| Bestand | Gebruik |
|---|---|
| [`build/pwrgoal/rebuilt-assembly/index.html`](../build/pwrgoal/rebuilt-assembly/index.html) | Zoeken, assembly naast C, volledige C-module, tabellen, bewijs en downloads |
| [`powergoal-recovered.asm`](../build/pwrgoal/rebuilt-assembly/powergoal-recovered.asm) | Alle huidige oorspronkelijke listings, gegroepeerd naar C-contract; gedeelde intervallen kunnen terugkomen |
| [`routine-map.json`](../build/pwrgoal/rebuilt-assembly/routine-map.json) | Huidige machineleesbare ingangen, exacte code-/data-intervallen, calls/branches, bronhashes en bewijsverwijzingen |
| [`routine-map.csv`](../build/pwrgoal/rebuilt-assembly/routine-map.csv) | Compacte actuele tabel voor zoeken en sorteren in andere gereedschappen |
| `build/pwrgoal/rebuilt-assembly/routines/` | Afzonderlijk `.asm`-bestand per gekoppelde huidige routine/contract |
| [`disassembler-receipt.json`](../build/pwrgoal/rebuilt-assembly/disassembler-receipt.json) | Huidige MAME-uitvoer, geverifieerde instructieaantallen, opcodebytes en hashes van de listings |
| [`validation.json`](../build/pwrgoal/rebuilt-assembly/validation.json) | Actuele dekking en integriteitscontroles; geen nieuwe historische uitvoeringstest |
| [`evidence/index.json`](../evidence/index.json) | Exacte rapportidentiteiten, oorspronkelijke en actuele bronhashstatus, expliciete suiteselectie en historie |
| [`source-hash-audit.json`](../build/pwrgoal/assembly/source-hash-audit.json) | De ongewijzigde historische M16-audit van 45 rapporten/885 bindings, geen nieuwe M17-bronaudit |
| [`tools/export_assembly.py`](../tools/export_assembly.py) | Reproduceerbare export en bytecontrole |
| [`tools/assembly_catalog.py`](../tools/assembly_catalog.py) | Expliciete koppelingen en begrensde codegebieden van de eerdere modules |
| [`tools/assembly_annotations.py`](../tools/assembly_annotations.py) | Handmatig gecontroleerde koppelingen van instructieblokken aan C-regels |

De nieuwere AI-, selectie- en hostonderdelen leveren hun eigen
`routine-map.json`; de export voegt die samen. De volledige gekoppelde C-broncode
en compacte bewijsattestaties zijn ook in de HTML opgenomen. De zelfstandige
HTML blijft daardoor leesbaar wanneer hij los van de projectmap wordt geopend;
de grote oorspronkelijke tracearrays blijven weggelaten.

## Een routine terugvinden

Zoek op gedrag, C-functienaam, instructie of ROM-adres. Voorbeelden:

| Gedrag | Oorspronkelijke ingang | C-koppeling |
|---|---|---|
| Richting uit de controllerbits | `0x014d14` | `powergoal_decode_player_direction` |
| Snelheid opbouwen of afremmen | `0x014c4c`, helper `0x014ff8` | `powergoal_update_player_speed` |
| Kijkrichting aanpassen | `0x0170b0` | `powergoal_player_facing` |
| Vaste loopfase en graphic-ID | `0x01660c` | `powergoal_run_animation_tick` |
| Bal bezitten/vrijgeven | `0x02b22a`, `0x02b288` | `powergoal_claim_ball`, `powergoal_release_ball` |
| Balstap en voorspelde posities | `0x02ad4e`, `0x02ace4` | `powergoal_step_ball`, `powergoal_update_ball` |
| Automatische menselijke selectie | `0x02bef6` | `powergoal_selection_tick` |
| Aanvallende veldspeler-AI | `0x030c48` | `powergoal_ai_attack` |
| Verdedigende veldspeler-AI | `0x03127e` | `powergoal_ai_defend` |
| Formatieanker | `0x033002` | `powergoal_ai_formation_target` |
| Werkelijke AI-pass | onder meer `0x0157b8` | `powergoal_ai_actions_tick` |
| Vier staande luchtbalacties | `0x03225e`, `0x032266`, `0x03226e`, `0x032276` | `powergoal_aerial_tick` |
| Aanvallende terugkeer na de luchtbalactie | `0x03110e`, `0x03125e` | `powergoal_aerial_attack_return` |
| Grondduel met contact, beweging en herstelposes | `0x015b18` | `powergoal_ground_action_tick` |
| Contactactie met sprong, balovername en callerreturn | `0x032bd8`, echte `RTS` op `0x032cd6` | `powergoal_contact_action_tick` |
| Levende snelheid/impuls en contactvluchthoogte | `0x032cd8` | Private helper `move` in de contactactiemodule |
| Rechtstreekse body-/schaduwkeuze voor de contactactie | `0x032d02`, helpers `0x017960`/`0x01796e`/`0x0177fa` | `powergoal_ai_contact_action_images` |
| Slachtofferreacties: voor-/achterwaartse val, ligpauze en opstaan | `0x016ab2`, `0x016b66`, gedeelde staart `0x016c16` | `powergoal_player_reaction_tick`, met afzonderlijke mappings per ingang |
| Keeperafweer en oorspronkelijke balbaan | `0x02162e` | `powergoal_keeper_deflect` |
| Keeperbeelden voor afweer en opstaan kiezen | `0x020800`, `0x020ec8` | `powergoal_keeper_select_animation` |
| Duikende keepervangst/afweer en held-vervolg | `0x01cc36` en bijbehorende continuations | `powergoal_keeper_continue` |
| Duikpositie voorspellen en toelaten | `0x01fa2e`, `0x022b32` | Private helper `dive_position_allowed` |
| Tabelgestuurde positie van de vastgehouden bal | `0x01fcda` | Private helper `ball_offset_table` |
| Keeperbeelden voor duikvangst en opstaan met bal | `0x020312`, `0x020d2c` | `powergoal_keeper_select_animation` |
| Keeper-sprongafweer, hoogtetabel en matchstate-afhankelijke eindtak | `0x01cfc6`, lus `0x01cfd4` | `powergoal_keeper_continue`, gedeeltelijke M10-mapping |
| Gewone/gerichte sprongbeelden en contextflag kiezen | `0x021514` | Private keeperhelper `jump_select` |
| Aftrap met oorspronkelijke posetiming | `0x010748` | `powergoal_match_kickoff_tick` |
| Geluidscommando starten | `0x001886` | `powergoal_sound_start` |

Een adres in een listing kan naar een andere gekoppelde routine of tabel
worden gevolgd. Als de kaart daar geen code heeft, meldt de viewer dat. Hij
vervangt een onbekend doel niet door een aangenomen functie. Niet elk getal in
een instructie is bovendien een codepointer: het kan ook een RAM-adres,
masker, constante of datareferentie zijn.

## Concreet voorbeeld: richtingkeuze

De oorspronkelijke body op `0x014d14` luidt in de MAME-weergave:

```asm
014D14: 302A 0028       move.w  ($28,A2), D0
014D18: 0240 000F       andi.w  #$f, D0
014D1C: 3200            move.w  D0, D1
014D1E: 0C40 000F       cmpi.w  #$f, D0
014D22: 6708            beq     $14d2c
014D24: 303B 02CE       move.w  (-$32,PC,D0.w*2), D0
014D28: 3540 005C       move.w  D0, ($5c,A2)
014D2C: 4E75            rts
```

Dit is direct gekoppeld aan:

```c
void powergoal_decode_player_direction(uint8_t ram[POWERGOAL_WORKRAM_BYTES],
                                      uint32_t address) {
    uint8_t *a=actor_at(ram,address);
    const unsigned index=r16(a+0x28)&15u;
    if(index!=15u) w16(a+0x5c,input_angles[index]);
}
```

`A2` wijst in deze routine naar de actor. Het inputwoord op `+0x28` wordt
big-endian gelezen; de lage vier bits zijn de huidige richtingsbits. Index 15
verandert de opgeslagen richting niet. De tabeltoegang gebruikt nadrukkelijk
`D0.w*2`, omdat de tabel uit woorden bestaat. De zestien oorspronkelijke woorden
op `0x014cf4` zijn als data opgenomen, met exacte bytes en hash. De C-code
heeft geen behoefte aan de scratchkopie naar D1 als afzonderlijke output;
het geteste contract vergelijkt de relevante geheugenwrites. Dat verschil in
interface staat los van de bewaarde spelwerking.

In de viewer kun je afzonderlijk klikken op **Invoerwoord en masker**,
**Neutrale richting behouden** en **ROM-tabel met index ×2**. De bijbehorende
instructies en C-regels worden tegelijk gemarkeerd. Deze blokannotaties zijn
handmatig gecontroleerd; ze zijn geen automatische line-by-line decompilatie.

## Een register kan deel van het spelcontract zijn

In de verdedigende AI gebruikt `0x031602` D2 dat is achtergelaten door de
formatieroutine op `0x033002`:

```asm
031602: 0642 1400       addi.w  #$1400, D2
031606: 0C42 2800       cmpi.w  #$2800, D2
03160A: 6502            bcs     $3160e
```

Er staat hier geen nieuwe load van de actor-X. De C-API ontvangt daarom
`formation_d2` expliciet. De bijbehorende drempelkeuze is in C:

```c
d1=(uint16_t)(((uint16_t)(formation_d2+0x1400u)<0x2800u)?60u:63u);
```

Ook over een yield kan een register belangrijk blijven. In een aanvullende
passroute bewaart de ROM een controller-/abilitypointer in A4 over een extra
wachtupdate. De actionstate bewaart diezelfde pointer. Hij wordt na de wacht
niet opnieuw uit een inmiddels gewijzigde selectie afgeleid. Het
[actierapport](../build/pwrgoal/ai-actions/validation.json) bevat hiervoor
gerichte interleaved scenario's.

Deze voorbeelden laten zien welk soort informatie nodig is om ook de minder
zichtbare beslissingen precies te reproduceren: breedte, overflow, signedness,
live registers, timing en de werkelijke control-flowgrens.

## De aanroeper bepaalt wat na een actie gebeurt

De vier staande luchtbalacties eindigen allemaal met de oorspronkelijke
`RTS` op `0x0323f4`. De actie meldt die grens aan de native host. De host
bewaart daarnaast waar de actie vandaan kwam:

| Aanroeper | Vervolg na de actie |
|---|---|
| Buitenste selector via `0x02fb9a` | `0x02fe7e` levert D0 = −1; de buitenste lus loopt via `0x02f79a` en `0x02f778` naar keuze-reset `0x02f98a`. |
| Aanvallende call op `0x0310fa` of `0x031256` | De staart op `0x03110e` of `0x03125e` schrijft uitsluitend actor `+0x28 = 0xffffff00` en `+0xc2 = 0xffff`, en keert terug. |
| Attractdispatcher `0x0150a8` | De onafhankelijke MAME-capture keert rechtstreeks terug op `0x014bfe`; deze dispatcher zit nog niet in de teamhost. |

De nieuwe blokannotatie **Aanvallende terugkeer bewaart de overige AI-keuzes**
verbindt de twee identieke oorspronkelijke writeblokken aan de C-helper.
Beide ondersteunde hostpaden hervatten nog in dezelfde spelupdate. Het
[luchtbalrapport](../build/pwrgoal/aerial/validation.json) controleert de
actie én beide aanvallende returnstaarten. De
[teamtijdlijnen](../build/pwrgoal/team-host/validation.json) bewaren per actie
de gekozen caller. Dit voorkomt dat de host na iedere luchtbalactie onterecht
een extra AI-reset uitvoert.

## M8: grondduel, keeperafweer en drie nieuwe blokannotaties

De [grondduelkaart](../build/pwrgoal/ground-action/routine-map.json) koppelt
ingang `0x015b18` en de gedeelde beweging-, contact- en herstelstaarten aan
`powergoal_ground_action_tick`. De
[keeperafweerkaart](../build/pwrgoal/keeper-deflect/routine-map.json) onderscheidt
de synchrone helper `powergoal_keeper_deflect` op
`[0x02162e, 0x021770)` van de callers en herstelcontinuations in
`powergoal_keeper_continue`. Alle onderstaande intervallen hebben een
exclusief eindadres.

### Grondduel eindigt via reset of de echte RTS

Deze blokannotatie verbindt `[0x015b8c, 0x015b96)` aan de einddispatch van
`powergoal_ground_action_tick`. De
[oorspronkelijke listing](../build/pwrgoal/assembly/routines/ground_action.powergoal_ground_action_tick.asm)
bevat:

```asm
015B8C: 4A2A009E         tst.b   ($9e,A2)
015B90: 6600F016         bne     $14ba8
015B94: 4E75             rts
```

De test leest uitsluitend de **byte** op actor `+0x9e`. Niet nul leidt naar
reset `0x014ba8`; nul voert de echte `RTS` op `0x015b94` uit. De C-coroutine
meldt deze afzonderlijke grenzen. Een woordtest op `+0x9e` zou ook de volgende
byte laten meetellen en daardoor een andere route kunnen nemen.

Voor de aangesloten verdediging kwam de actor via de `JMP` op `0x0316fa`.
De oorspronkelijke return loopt daarom via `0x02f7b8` naar `0x02f77e`, zonder
keuze-reset en zonder extra yield. De teamhost bewaart die caller en hervat in
dezelfde update. De menselijke caller blijft een expliciete externe route.
Het [grondduelrapport](ground-action.md) beschrijft het volledige contract;
de [teamtijdlijn](../build/pwrgoal/team-host/validation.json) controleert onder
meer de terugkeer in update 1007.

### Caller bepaalt dezelfde of volgende update

De twee oorspronkelijke blokken `[0x01c478, 0x01c482)` en
`[0x01c5fe, 0x01c602)` zijn gekoppeld aan de keuze `deflect_immediate` in
`powergoal_keeper_continue`. Beide callers hebben net helper `0x02162e`
uitgevoerd, maar hun vervolg verschilt:

| Terugkeer uit de afweerhelper | Oorspronkelijk vervolg | Gevolg voor de herstelactie |
|---|---|---|
| `0x01c478` | Schrijf `0x01cbd0` naar actor `+0xde`, daarna `RTS` | Begin in de volgende spelupdate. |
| `0x01c5fe` | Spring rechtstreeks naar `0x01cbd0` | Begin nog in dezelfde spelupdate. |

De [gekoppelde assembly](../build/pwrgoal/assembly/routines/keeper_deflect.powergoal_keeper_continue.asm)
en het [keeperafweercontract](keeper-deflect.md) tonen ook de overige callers.
Een uniforme wachtupdate na iedere afweer zou de eerste herstelpose en de
bijbehorende beweging voor een deel van de callers een update verschuiven.
De blokannotatie koppelt daarom de oorspronkelijke callerstaarten aan de
beslissing in C, naast de aparte mapping van de afweerhelper zelf.

### Afweerhoek behoudt de hoge byte

Deze annotatie verbindt `[0x02164c, 0x021672)` aan de hoek-, afstand- en
snelheidsberekening in `powergoal_keeper_deflect`. In de tak met keepercontext
`+0x32 != 0` leest `MOVE.W` het schothoekwoord op actor `+0xf0`. Daarna voeren
`SUBI.B #15` en `ADD.B` uitsluitend op de lage byte de correctie
`−15 + (seed & 31)` uit. `seed` is de bestaande RAM-byte op `0x408115`.
De hoge byte van de hoek blijft behouden, ook wanneer de lage byte overloopt.
Bij hoek `0x1200` en seed nul wordt het resultaat bijvoorbeeld `0x12f1`;
een aftrekking op het volledige woord zou `0x11f1` opleveren.

Hetzelfde blok kiest afstand `0x0a00` en snelheid `24 + (seed & 15)`.
De [afweerlisting](../build/pwrgoal/assembly/routines/keeper_deflect.powergoal_keeper_deflect.asm)
maakt de verschillende operandbreedtes zichtbaar. Het
[uitvoeringsbewijs](../build/pwrgoal/keeper-deflect/validation.json) bevat
gerichte gevallen voor hoge hoekbytes en het omklappen van de lage byte.

### Keeperbeeldselectie blijft een apart contract

`powergoal_keeper_select_animation` koppelt de afweerselector
`[0x020800, 0x020a78)` en de herstelselector met code-intervallen
`[0x020ec8, 0x020ee2)`, `[0x020ee4, 0x020f58)` en
`[0x020f5a, 0x020fbc)` aan de oorspronkelijke beeldkeuze. Deze intervallen staan
afzonderlijk in de [centrale routinekaart](../build/pwrgoal/assembly/routine-map.json)
en de [selectielisting](../build/pwrgoal/assembly/routines/powergoal_keeper_select_animation.asm).
De selector kiest de bodysequentie op actor `+0xe6`; beide nieuwe ingangen
behouden de baloverlaypointer op `+0xf6`. Afweerselector `0x020800` schrijft
daarnaast de oorspronkelijke richtingwaarde naar `+0xec`. Pose-aftelling en
tekenen lopen via afzonderlijke, eveneens gekoppelde animatiehelpers.
De [keeperanimatiedocumentatie](keeper-animation.md) beschrijft de precieze
team-, richting- en detailkeuzes en hun eigen instructievergelijkingen.

## Behouden bewijs uit M9: slachtofferreactie en duikende keeper

De [spelerreactiekaart](../build/pwrgoal/player-reaction/routine-map.json)
koppelt `[0x016b66, 0x016c06)`, `[0x016c16, 0x016c6a)` en de gedeelde
opstaart `[0x017322, 0x017368)` aan `powergoal_player_reaction_tick`.
De natuurlijke capture komt via de echte callbackdispatcher `0x0168d6`
binnen. De gestapelde return is `0x016948`; de actie verlaat die context
uiteindelijk met een sprong naar reset `0x014ba8`.

De [keeperreactiekaart](../build/pwrgoal/keeper-reaction/routine-map.json)
voegt de duik-, vang-, afweer- en held-overgangen toe aan de reeds grotere
`powergoal_keeper_continue`. Het M9-record is daarom expliciet een
**gedeeltelijke mapping van die C-functie**: de nieuwe codegebieden zijn
`[0x01cace, 0x01cbd0)`, `[0x01cc36, 0x01ce90)` en
`[0x01ceb0, 0x01cfc6)`. De offsettabel op `0x01ce90..0x01ceb0` blijft data.
Gedeelde helpers zoals `contact_window`, `dive_position_allowed`,
`ball_offset_table` en `dive_height` hebben hun eigen afgebakende records.

De zes nieuwe blokannotaties leggen de volgende beslissingen rechtstreeks
naast hun C-regels. De titels en intervallen komen uit
[`tools/assembly_annotations.py`](../tools/assembly_annotations.py).

| Blokannotatie | Originele code, einde exclusief | Betekenis voor de reconstructie |
|---|---|---|
| **Valhoogte blijft bewaard over yields** | `[0x016b9c, 0x016bbe)` | D4 bewaart de hoogte afzonderlijk van actor `+0x0a`. De woordoptelling en signed negatieve test bepalen landing en geluid `0x6d`. |
| **Ligduur telt de lage byte inclusief nul** | `[0x016c16, 0x016c2e)` en `[0x016c3a, 0x016c48)` | `MOVEQ 0` plus `MOVE.B` leest actorbyte `+0x46` zonder tekenuitbreiding. Tekenen/yield vindt vóór `DBRA` plaats: byte + 1 updates, of 121 bij globale mode 3. |
| **Slachtofferreactie eindigt met een echte reset-sprong** | `[0x016c5a, 0x016c6a)` | Pendingwoord `+0x3c` en flagbits 7/6 worden gewist. De sprong naar `0x014ba8` vervangt de oude dispatcherreturn; reset en nieuwe dispatch horen bij dezelfde actorupdate. |
| **Voorspelling telt precies33 woordstappen** | `[0x01fa66, 0x01fa72)` | Teller `0x20` met `ADD.W` vóór `DBRA` geeft 33 positiedelta's. De C-vermenigvuldiging bewaart hetzelfde resultaat modulo 65.536, zonder de echte actorpositie te veranderen. |
| **Vangst bepaalt dezelfde of volgende opstaanupdate** | `[0x01cd6c, 0x01cd94)` | Vanaf unsigned teller 30 bewaart een gemiste vangst vervolg `0x01cd94` en retourneert. Bij balbezit springt de code dezelfde interval naar `0x01ceb0` en vraagt opnieuw body-/balbeelden aan. |
| **Oorspronkelijke X-clamp is asymmetrisch** | `[0x01fcfe, 0x01fd1c)` | De ROM begrenst de berekende magnitude maar schrijft alleen bij negatieve oorspronkelijke X terug. Positieve X boven `0x1c00` blijft staan; de C-code behoudt dat gedrag. |

### Een ROM-read kan over de bedoelde tabel heen gaan

De keeperhoogtegegevens op `[0x022820, 0x02285c)` bevatten dertig woorden.
Op teller 30 leest de oorspronkelijke instructie daadwerkelijk het
aangrenzende **opcodewoord `0x1b40` op `0x02285c`**. De reconstructie bewaart
die read; zij voegt geen geschatte nulhoogte of tabelbegrenzing toe. De kaart
registreert dit apart als `adjacent_opcode_read`, zodat het opcodewoord niet
als een bedoelde eenendertigste tabelwaarde wordt voorgesteld. De volledige
natuurlijke vangcapture heeft dit op interval 31 waargenomen.

In dezelfde overgang kan de actorhoogte inmiddels zijn veranderd terwijl de
body nog de eerder gecachte projectie gebruikt. Ook kunnen in één interval
twee body-/balparen en een grondschaduw worden aangevraagd. De C-events en
instructievergelijking bewaren alle requests. De atlaspreview toont het
laatste bodybeeld en de laatste baloverlay met een afzonderlijke schaduwlaag;
zij is geen volledige reconstructie van de F3-renderqueue.

### Uitvoeringsbewijs en historische M9-grenzen

De [spelerreactieproef](../build/pwrgoal/player-reaction/validation.json)
bevat **15.994** instructievergelijkingen en **87** natuurlijke MAME-intervallen.
De [keeperreactieproef](../build/pwrgoal/keeper-reaction/validation.json)
bevat **31.479** instructievergelijkingen en drie natuurlijke opnames met
**94, 48 en 97 intervallen**, samen **239**. De originele callback-, return-,
yield- en stategrenzen worden daarbij expliciet vergeleken.

De geïntegreerde teamketen kwam in M9 uit bij keeper **`0x01cfc6`**, actor
`0x412dc8`, na **1.912 complete updates** zonder toetsen en veldspeler
**`0x032bd8`**, actor `0x4133c8`, na **1.192** met menselijke beweging.
Deze twee ingangen zijn in M10 gereconstrueerd en geïntegreerd. Hun oude
grensstates blijven als expliciet gelabelde native invoerfixtures bewaard;
zij zijn geen oorspronkelijke MAME-opnames. De actuele grens ligt verder
en verschilt per scenario, zoals hieronder beschreven.

## M10: contactactie, voorwaartse val en keeper-sprongafweer

M10 voegt **zeven kaartrecords** en **negen blokannotaties** toe. De
[contactactiekaart](../build/pwrgoal/contact-action/routine-map.json),
[AI-beeldkaart](../build/pwrgoal/ai-animations/routine-map.json) en
[keepersprongkaart](../build/pwrgoal/keeper-jump/routine-map.json) bewaren de
oorspronkelijke codegebieden, tabelgrenzen, callercontracten en bewijsverwijzingen.
Een van de zeven records is uitsluitend een native initializer; de overige
records zijn oorspronkelijke bodies, helpers of afgebakende delen van een
grotere C-functie.

| Nieuw kaartrecord | Originele code, einde exclusief | Koppeling en grens |
|---|---|---|
| `contact_action.powergoal_contact_action_begin` | Geen ROM-body | Native coroutine-initialisatie; uitdrukkelijk als `host-adapter` gemarkeerd. |
| `contact_action.powergoal_contact_action_tick` | `[0x032bd8, 0x032d26)` | Contactvoorwaarden, callback, balovername, voorbereiding, vlucht, herstel en de echte callerreturn. |
| `contact_action.move` | `[0x032cd8, 0x032d02)` | Oorspronkelijke woordbeweging met levende D6/D7 en hoogteaccumulator. |
| `contact_action.powergoal_player_reaction_tick` | `[0x016ab2, 0x016b48)`, `[0x016c16, 0x016c6a)`, `[0x017322, 0x017368)` | Voorwaartse val plus gedeelde lig-/opstaart; gedeeltelijke mapping naast het behouden M9-record. |
| `ai_animation.powergoal_ai_contact_action_images` | `[0x032d02, 0x032d26)`, `[0x017960, 0x0179c4)`, `[0x0177fa, 0x017818)` | Begrensde body-/schaduwselectie met de oorspronkelijke projectie-ingangen en rendererargumenten. |
| `keeper_jump.jump_select` | `[0x021514, 0x02162e)` | Bodytabel en contextbyte `+0x32` uit balhoek, team, seed en LOD. |
| `keeper_jump.powergoal_keeper_continue` | `[0x01c714, 0x01c75a)`, `[0x01cfc6, 0x01d062)` | Echte ready-caller, spronglus, contactafweer, herstel en matchstate-eindtak; gedeeltelijke mapping. |

### Contact: dezelfde hoogtewoorden, onafhankelijke taken

De aanvaller tekent vier voorbereidingsupdates, tien vluchtupdates en zes
herstelupdates. Daarna voert `RTS 0x032cd6` zijn echte gestapelde return uit.
In de onafhankelijke MAME-capture is dat `0x02f7b8`; de branch daar vervolgt
`0x02f77e` zonder choice-reset. Het menselijke callercontract is afzonderlijk
gekoppeld: return `0x014c10`, daarna `0x014bf0`, eveneens zonder reset
`0x014ba8`. De nieuwe native coroutine bewaart deze caller in plaats van
voor elke actie dezelfde algemene reset te gebruiken.

De contactcallback plant pendingbit 6 op de slachtoffertaak. Dispatcher
`0x0168d6` kiest daardoor `0x016ab2`; de slachtofferactie wordt niet genest
binnen de aanvaller uitgevoerd. De voorwaartse variant kopieert de volledige
kijkrichting naar de bewegingsrichting en schrijft vóór iedere `0x016f30`
opnieuw snelheid 16. De achterwaartse ingang `0x016b66` houdt haar eigen
richting- en bewegingscontract. Beide delen de lig-/opstaart en eindigen met
de sprong naar reset `0x014ba8`, waardoor hun gestapelde callbackreturn
`0x016948` niet wordt uitgevoerd.

De beeldhelper leest het volledige posewoord. Pose nul kiest de letterlijke
basis `0x13d1`, XYZ-projectie via `0x017960` en grondschaduw `0x3d5`.
Een andere pose kiest woordgewrapt `0x0f7c + (pose << 3)` met grondprojectie
via `0x01796e`, zonder schaduw. De facingcorrectie is `ADD.B 16` gevolgd
door `LSR.W 5`: de hoge facingbyte blijft bij de optelling behouden. Voor
deze actie bestaat geen LOD-basistabel. De eigenlijke voorwaartse val heeft
die wel: `[0x016aaa, 0x016ab2)` bevat bases `0x082a/0x106c/0x106c/0x171a`.
De oorspronkelijke counters op `0x016b50` leveren 3/9/9/4/4/4 updates;
de posewoorden op `0x016c78` leveren de zes opeenvolgende valbeelden.

### Negen aanvullende koppelingen van instructieblok naar C

De volgende titels zijn rechtstreeks terug te vinden als blokannotatie in de
viewer. De codegebieden zijn gekoppeld aan actuele C-regels en bronhashes.

| Blokannotatie | Originele code, einde exclusief | Bewaarde beslissing |
|---|---|---|
| **Hoogte ontstaat uit een gewrapt woord en ASR.W** | `[0x032cee, 0x032cfc)` | `ADD.W` werkt actor `+0x9a` modulo 65.536 bij; de signed `ASR.W` bepaalt actorhoogte. |
| **D6 en D7 blijven levend over tekenupdates** | `[0x032cfc, 0x032d00)` | Horizontale snelheid vermindert per beweging met 2, verticale impuls met 3. De volledige registerwoorden overleven de yield. |
| **Landing begint het herstel in dezelfde interval** | `[0x032c80, 0x032cc8)` | Beweging komt vóór de signed hoogtetest. Een negatieve hoogte leidt direct naar herstelhoogte nul en het eerste herstelbeeld, zonder extra yield. |
| **De echte RTS bewaart de oorspronkelijke caller** | `[0x032cc8, 0x032cd8)` | Ballflag 3 wordt alleen bij actueel bezit gewist. De return op `0x032cd6` bewaart de AI-/menselijke caller. |
| **Voorwaartse val kopieert de volledige kijkrichting** | `[0x016ab2, 0x016ab8)` | `MOVE.W` kopieert `+0x5e` naar `+0x5c`; de lage hoekbyte wordt hier niet omgekeerd. |
| **Elke voorwaartse valupdate herstelt snelheid16** | `[0x016afe, 0x016b08)` | De letterlijke snelheid 16 wordt vóór iedere beweging/facing-update opnieuw geschreven. |
| **Teamafhankelijke vergelijking gebruikt een gewrapte byte** | `[0x021518, 0x02152c)` en `[0x02158c, 0x021596)` | Team 0 vergelijkt de aangepaste hoek unsigned; team 1 vergelijkt signed. De hoge hoekbyte doet niet mee. |
| **Bestaande randombyte kiest de gerichte animatie** | `[0x0215f4, 0x02162c)` | Alleen `seed & 7 == 0` behoudt de gerichte keuze. De helper schrijft contextbyte `+0x32` en de bodypointer, zonder nieuwe randomwaarde op te vragen. |
| **Matchstate kiest tussen onmiddellijk opstaan en echte return** | `[0x01d02a, 0x01d050)` | Vanaf unsigned teller 24 start matchstate 0 dezelfde interval het opstaan; een andere matchstate vraagt state 1 en voert een echte `RTS` uit. |

### Sprongafweer: selector, tabelgrens en gecachte projectie

De private keeperhelper `jump_select` implementeert de echte selector
`0x021514`. Team 0 test `((balhoek + 32) & 255) < 64` als unsigned byte;
team 1 test de gewrapte byte `balhoek - 32` signed op `>= 64`.
De gerichte keuze blijft alleen behouden als de bestaande seedbyte op
`0x408115` aan `seed & 7 == 0` voldoet. De helper schrijft zowel actorpointer
`+0xe6` als keepercontextbyte `+0x32`. Zij blijft daarom onderdeel van de
keeperlogica; het is geen zuivere grafische lookup zonder speleffect.

LOD 0 kiest de eerste tabel van iedere variant; de overige LOD-waarden
kiezen de tweede. De exacte datagebieden blijven afzonderlijk in de kaart:

| Sprongvariant | LOD 0 | Overige LOD | Inhoud per tabel |
|---|---|---|---|
| Gewoon | `[0x021f74, 0x021f80)` | `[0x021f80, 0x021f8c)` | Twee frame-/durationparen plus sentinel; volledige animatiecyclus 28 + 6 updates. |
| Gericht | `[0x021f8c, 0x021fac)` | `[0x021fac, 0x021fcc)` | Zeven paren plus sentinel; volledige cyclus 2 + 2 + 6 + 11 + 4 + 3 + 3 updates. |

Dit zijn de oorspronkelijke animatiecycli. De sprongactie zelf heeft haar
eigen teller en kan de cyclus eerder verlaten. Haar hoogtegegevens staan op
`[0x0227e6, 0x022816)`: precies **24 woorden**, met hoogste waarde **432**.
Op teller 24 leest de oorspronkelijke lus eerst nog headerwoord **`0x000e`
op `0x022816`**, vóór de eindtest. De kaart bewaart die read afzonderlijk
als `adjacent_header_read`. Het is geen bedoelde vijfentwintigste waarde
van de hoogtecurve en evenmin het opcodewoord van de oudere duikreeks.

De body kan de vóór de beweging berekende projectie blijven gebruiken
terwijl de actuele actorhoogte al is veranderd. De grondschaduw heeft een
eigen anker op hoogte nul. Bij de geteste overgang naar opstaan blijft
daarom nog een body op gecachte hoogte 69 met grondschaduw staan, terwijl
actorhoogte nul is. De volgende update tekent de body op nul zonder
schaduw. De renderargumenten en hun volgorde worden apart getoetst; de
spritequeue wordt niet vervangen door één vereenvoudigde actorhoogte.

### Uitvoering, assets en huidige grenzen

De [contactactieproef](../build/pwrgoal/contact-action/validation.json)
bevat **19.140** oorspronkelijke-instructiegevallen. Een natuurlijke
aanvalleropname heeft **21 intervallen**, waarvan 20 tekenupdates en een
echte return; de gekoppelde slachtofferopname heeft **87 intervallen**.
De oorspronkelijke Work RAM bij hun gezamenlijke contactmoment heeft een
geverifieerd identieke hash. De aparte native M9-grensfixture blijft als
native invoer gelabeld. De eerder bewezen achterwaartse reactie is opnieuw
getoetst tegen haar actuele C-bron.

De [sprongafweerproef](../build/pwrgoal/keeper-jump/validation.json) bevat
**32.369** instructiegevallen, inclusief **12.288** combinaties voor de
selector. Twee natuurlijke MAME-opnames hebben **53 en 26 intervallen**,
samen **79**, met alle zes ruwe spriteargumenten en de originele eventvolgorde.
De tweede opname bewijst de eindtak bij matchstate 4: interval 25 vraagt
alleen nog een schaduw en state 1, interval 26 voert de nieuwe state uit.

De grafische keten is afzonderlijk toetsbaar: **1.536** nieuwe originele
instructiegevallen voor de contactbeeldhelper, **1.584** voor de
voorwaartse valtabel in de host en **296** voor de vier keeperanimatietabellen.
Samen met de twee nieuwe actiesuites zijn dat **54.925** extra gevallen;
de [complete M10-stand](../build/validation-summary.json) telt **426.311
gevallen in 32 suites**, met behoud van de eerdere scopes. Het
[AI-sequencebewijs](../build/pwrgoal/ai-animations/sequence-validation.json)
koppelt 192 natuurlijke tekenupdates aan 4.248 atlaslookups; het
[keeper-sequencebewijs](../build/pwrgoal/keeper-animations/atlases/sequence-validation.json)
bindt alle 12.288 selectierijen aan de geëxporteerde tabellen. Pixel-/anker-
en galerijcontroles blijven aanvullend bewijs, zonder claim van volledige
F3-schermgelijkheid.

In de historische M10-teamproef begon
de inputloze keeper-sprongafweer op 1913 en het opstaan op 1937. De keten
eindigt na **1.938 complete updates met een echte uitbal**, matchstate 4,
`external_entry = 0` en `external_actor = 0`. Dit was toen een onuitgevoerde
regelhervatting, geen onbekende spelerfunctie; M11 voert de corner nu uit. Met rechts vasthouden
start de contactactie op 1193, hervat de aanvaller zijn caller op 1213 en
voltooit het slachtoffer reset/AI op 1279. Daarna loopt de keten door tot
keeper **`0x01e364`**, actor **`0x412dc8`**, na **1.655 complete updates**.
Deze vervolgbody was in M10 nog extern; M11 reconstrueert de normale
benadering, opvang en echte overgang naar vasthouden. De meetpunten en presentatielimieten staan
uitgewerkt in [native-preview.md](native-preview.md).

## M11: cornerhervatting en hoge-balopvang

M11 voegt **19 kaartrecords** en **acht inhoudelijke blokkoppelingen** toe.
De nieuwe publieke API’s bestaan uit zes restartfuncties en twee oorspronkelijke
beeldhelpers. Initialisatie en hostplanning blijven expliciet als adapters
benoemd; hun C-definities krijgen geen fictieve oorspronkelijke ROM-body.

| Gedrag / kaart | Oorspronkelijke ingang of staart | Gereconstrueerde C |
|---|---|---|
| Hoge-balbenadering en claim | `0x1e364`, loop `0x1e384`, caller `0x1c1ae` | `powergoal_keeper_continue` |
| Opvang, beeldvrije RTS en held-init | `0x1e5ac`, `0x1e5f6`, `RTS 0x1e5fe`, `0x1e60a` | `powergoal_keeper_continue` |
| Eén-byte facingcorrectie bij opvang | `0x1fa78` | `approach_turn` |
| State4-regelkeuze en cornertaak | `0x557c`, `0xd160`, `0xd2a8` | `powergoal_restart_match_tick` |
| Tien afstanden meten, uit eerste negen selecteren | `0x503a`, `0x5070` | `nearest` in `recovered_restart.c` |
| Werkelijke callback naar action5 | `0x168d6`, `0x55e0`, `0x1693e` | bestaande `powergoal_match_dispatch_reaction` |
| Complete corneractor | `0xe810` tot `JMP 0x14ba8` | `powergoal_corner_tick` |
| Wachten op einde van echte aankondiging | `0xe438`, `0xe442` | `powergoal_restart_worker_tick` |
| Richtpunten, radius, countdown en readiness | `0x108e4`, `0x1091a`, `0x10922` | `aim_start`, `powergoal_restart_worker_tick` |
| Oorspronkelijke balrelease en geluid | `0x109ee` | `kick`, bestaande balrelease-/geluidsfuncties |
| Cornerloop-/posebeelden | `0x10d24`, `0x10d7c`, `0x10dd6` | `powergoal_ai_restart_walk_tick`, `powergoal_ai_restart_body` |

### Contracten die de blokannotaties zichtbaar maken

**De keeper tekent vóór contact en beweging.** Het blok `0x1e384..0x1e3f6`
vraagt de body op de huidige wereldpositie aan en voert daarna contact en
beweging uit. De native controle op update 1656 bewaart zowel tekenpositie
`(6730,3704)` als nieuwe actorpositie `(6715,3725)`. Deze twee posities zijn
geen onderling uitwisselbare snapshots.

**De opvang heeft 29 beeldparen en daarna een echte return zonder nieuw beeld.**
De teller begint op 30 en wordt vóór tekenen verlaagd. Het nulgeval schrijft
`0x1e60a` en retourneert op `0x1e5fe`; alleen de volgende keeperdispatch voert
de held-init uit. De bytecorrectie `0x1fa78` bewaart de hoge facingbyte.

**De matchtaak verzint geen retry of officialvoorwaarde.** `0xd306..0xd356`
bevat sound `0x71`, wait 30, de actorbusy-/hoogtecheck en callbacks. De carry na
`0xb8a` wordt door deze oorspronkelijke caller niet getest. De host accepteert
de actorcallback uitsluitend bij werkelijke registratie van `0x168d6`; de
officialaanvraag blijft zichtbaar als niet geaccepteerd.

**De trapreeks verlaagt D7 vóór het eerste beeld.** De tabellen geven **65 of
59 tekenupdates**, met vrijgave op respectievelijk beeld **30 of 24**. De
signed `SUBQ.W/BGT`-semantiek bewaart ook overflow bij `0x8000 → 0x7fff`.
De releasemarker gebruikt `EXT.W`: `0x8006` wordt 6. Vrijgave maakt matchstate
nul en registreert de callback opnieuw; de actor blijft zijn uitzwaai tekenen
tot de echte reset. Dit is rechtstreeks aan de C-teller en tablepointer gekoppeld.

**Richtpunten hebben originele byte-/woordrekenregels.** De 32e radiusstap
bereikt 128; de 33e bereikt 132, klemt terug naar 128 en wist pas dan de
niet-gereedflag. A2 is hier een controllerwoord. `ADD.B` verdubbelt alleen zijn
lage byte; de signed puntenteller kiest de lichte/donkere ronde marker.
De tien beelden `0x0221..0x022a` gebruiken renderwoord 0. Het zijn afzonderlijke
wereldpunten in de hostweergave; de oorspronkelijke F3-sortering en dynamische
schaal worden daarmee niet volledig gereconstrueerd.

### Uitvoeringsbewijs en toenmalige M11-grenzen

De [keeperbenadering](../build/pwrgoal/keeper-approach/validation.json) heeft
**21.942 oorspronkelijke-instructiegevallen** en twee natuurlijke herhalingen
van **98 intervallen**. De [corner](../build/pwrgoal/restart/validation.json)
heeft **28.600 gevallen**, twee natuurlijke matchopnamen van **3 intervallen**,
een complete actoropname van **301 intervallen** en een onafhankelijke
volgordecapture met **3.513 events**. De bijbehorende
[sequencecontrole](../build/pwrgoal/ai-animations/restart-sequence-validation.json)
koppelt alle **300 werkelijk aangevraagde actorbeelden** aan ROM en atlas:
85 aanloop-, 136 wacht-, 14 richt- en 65 trapbeelden.

De native neutrale tijdlijn neemt de corner, laat de bal los op **2234** en
voert reset plus AI uit op **2270**. De volgende echte grens is **`0x31f16`**,
actor `0x4132c8`, na **2.411 complete updates**. Met input8 loopt de nieuwe
keeperbenadering door tot een andere speler **`0x31c52`**, actor `0x412fc8`,
na **1.701 complete updates** bereikt. Deze twee actiebody’s zijn nog niet
geport. Keeper-mode2 `0x1ec66`, andere uitbalregels, officialbeweging, de
algemene scheduler, oorspronkelijke bewegende camera en volledige audio-engine
blijven afzonderlijke grenzen. Het historische M11-project telde **481.005
instructiegevallen in 34 suites**; dit is geen voltooiingspercentage.

## Wat een koppeling wel en niet bewijst

De kaart koppelt alle huidige publieke corefuncties aan een originele body of
een expliciete classificatie als native adapter. Interne helpers en gedeelde
staarten zijn waar relevant eveneens opgenomen. Een C-functie kan meerdere
oorspronkelijke ingangen samenvoegen. Een coroutine kan zijn verdeeld over
`begin`, `tick` en expliciete state. Andersom kan een oorspronkelijke staart
door meerdere C-functies worden gedeeld.

Daarom worden de volgende zaken afzonderlijk vermeld:

- **Routinecontract:** ingang, relevante argumenten/registers, bereik en
  originele vervolg- of returngrens.
- **Code en data:** getoonde instructies tegenover ROM-tabellen en pointers.
  Eindadressen van intervallen zijn steeds exclusief.
- **Reconstructie:** actuele C-definitie, module, aliases/interne helpers en
  SHA256 van de bronversie.
- **Uitvoeringsbewijs:** specifieke testgroepen, vergeleken state/events,
  eventuele uitgesloten stack-/rendergebieden en onafhankelijke MAME-captures.
- **Hostkeuzes:** expliciete coroutine-slots, eventtransport, scenario-opzet,
  camera-import bij het eerste doelpunt, vereenvoudigde weergave/LOD en nog
  externe gamepaden.

De oudere routinekaart volgt direct bereikbare control-flow binnen handmatig
afgebakende gebieden. Indirecte doelen worden niet op basis van plausibiliteit
ingevuld. Deze traversal is een hulpmiddel om de relevante code te verzamelen;
de gedragsclaim komt uit het specifieke C-contract en de uitvoeringstests.

De centrale `.asm` is een leesbare onderzoekslisting met byteadressen en
metadata. Hij is **geen** teruggevonden originele Taito-broncode, en ook geen
claim dat het gehele spel al tot een opnieuw assembleerbare bronboom is
teruggebracht. Automatische Ghidra-pseudocode blijft afzonderlijk gemarkeerd
als voorlopig.

## Bytecontrole en herhaalbaarheid

Alle adressen slaan op het eerste, gevulde 1 MiB van de gedecodeerde main-CPU-ROM
voor Power Goal 2.5O. Die image heeft SHA256:

```text
3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
```

De export weigert een andere ROM. MAME maakt de getoonde MC68020-listings.
Iedere weergegeven opcodebyte wordt terugvergeleken met de ongewijzigde
ROM-image. De voor begrensde control-flow gebruikte Capstone-instructielengtes
worden bovendien vergeleken met MAME. De weergegeven assemblertekst komt uit
MAME, zodat onder meer volledige PC-relatieve indexering zichtbaar blijft.

Verder controleert de export dat alle C-symbolen bestaan, instructiestarts niet
conflicteren, tabellen geen afgebakende instructies doorsnijden en
expliciete rapportattestaties beschikbaar zijn. Deze integriteitscontroles zijn aanvullend
op de daadwerkelijke oorspronkelijke-instructievergelijkingen; ze vervangen
die niet.

Opnieuw genereren vanuit de projectmap:

```bash
. ../powergoal-tools/env.sh
python3 tools/export_assembly.py --mame /pad/naar/mame \
  --out build/pwrgoal/rebuilt-assembly --evidence-index evidence/index.json
```

Hiervoor zijn de analyseafhankelijkheden uit `requirements-analysis.txt`, de
ROM en MAME nodig. De pinned installer zet de huidige omgeving standaard in
`../powergoal-tools`; `env.sh` selecteert de juiste launchers. Eerder gemaakte MAME-listings worden
alleen hergebruikt nadat hun bytes opnieuw zijn gecontroleerd. Gebruik
`--force-disassembly` om de listings opnieuw te laten maken.

Bij iedere volgende reconstructiestap hoort dezelfde keten: concrete originele
instructies → verklaard register-/RAM-contract → C-implementatie → vergelijking
met originele uitvoering → integratie. De projectinstructies leggen dit nu
expliciet vast.

## M12: beide hoge-balfamilies tot hun echte RTS

De [hoge-balkaart](../build/pwrgoal/high-ball/routine-map.json) voegt de
complete ingangen `0x31c52/0x31c5a` en `0x31f16/0x31f1e` toe, met de
gedeelde integrator, contactstaarten, balplaatstabellen en herstel. Het
[bijbehorende bewijs](../build/pwrgoal/high-ball/validation.json) omvat
**25.569 oorspronkelijke-instructiegevallen**, waaronder **128 volledige
actiecoroutines**, en afzonderlijk **259 opeenvolgende natuurlijke
MAME-intervallen**. De [subsystemdocumentatie](high-ball.md) beschrijft de
exacte scope; [high-ball-captures.md](high-ball-captures.md) bewaart de
oorspronkelijke callers en het onderscheid tussen complete en onderbroken
opnamen.

| Gedrag | Oorspronkelijke intervallen of ingangen | C-record |
|---|---|---|
| Twee volledige families met schot-/passingangen | `31c52/31c5a`, `31f16/31f1e`; herstel `32e9a/32ee8`; echte RTS `32ed4/32f2e` | `high_ball.powergoal_high_ball_tick` |
| Levende D7, gewrapte hoogteaccumulator en `ASR.W` | `31e70..31e82` | `high_ball.integrate` |
| Signed hoogtevensters, afstand en oorspronkelijke claim | `31e42..31e70`, `3219e..321d0`, gedeeld `31bd6..31bf2` | `high_ball.contact` |
| Verschillende baloffsets tijdens vasthouden en vóór vrijgave | `31d00..31d28`, `31ff2..3201a`, `3206c..32090` | `high_ball.hold_position` |
| Variantwoord, inputbits en launchparameters | `31d44..31d92`, `32090..320de` | `high_ball.launch` |
| Oorspronkelijke custombodyselectie, schaal en gekoppelde schaduwclip | `31e82`, `321d0` | `powergoal_ai_high_ball_images`, in de afzonderlijke AI-animatiekaart |

`powergoal_high_ball_begin` blijft herkenbaar als native state-adapter
zonder eigen oorspronkelijke gamebody. De pass- en schotberekeningen
`32f42/32f92` verwijzen naar de reeds gekoppelde `powergoal_aerial_pass`
en `powergoal_aerial_shot`; er wordt geen tweede implementatie van de
balvlucht aan dezelfde instructies toegeschreven.

### Zeven aanvullende gecontroleerde blokannotaties

De nieuwe annotaties in
[assembly_annotations.py](../tools/assembly_annotations.py) koppelen
concrete instructiegrenzen aan letterlijke C-ankers. De export weigert
de koppeling zodra een grens of anker niet meer bestaat.

| Blok in de viewer | Precieze uitleg |
|---|---|
| **Levende D7 en gewrapte accumulator bepalen de hoogte** | `31e70..31e80`: eerst `ADD.W`, daarna `ASR.W`, vervolgens `SUBQ.W #3,D7`. De C-state bewaart D7 over yields en berekent geen vervangende host-parabool. |
| **Een byteshift behoudt de hoge indexbyte** | `31d00..31d28`: `ADDI.B #0x90` en `LSR.B #5` laten de hoge byte staan; de volgende geïndexeerde `MOVEM.W` gebruikt gesigneerde `D0.w*4`. |
| **Variantwoord en inputbits kiezen de echte launchparameters** | Beide oorspronkelijke callsites geven de exacte snelheid, afstand en ruwe verticale longword aan `32f42/32f92`; sound en bezitclear behouden hun oorspronkelijke volgorde. |
| **Body en voorwaardelijke schaduw gaan vóór de claim** | Alle drie contactlussen roepen de hoogte-integrator en bodyhelper aan vóór de contacthelper. Een claim verandert dus niet achteraf het al aangevraagde beeld. |
| **Hoogte nul tekent nog vóór de echte landing** | Alleen de negatieve `TST.W/BMI`-tak vraagt sound `74` aan. In de normale reeks heeft interval 33 al hoogte nul; interval 34 neemt pas de echte landingsbranch en tekent onmiddellijk het eerste herstelbeeld. |
| **Herstelpose blijft in D5 en de reload tekent onmiddellijk** | De oorspronkelijke teller wordt vóór de tabelreload verlaagd. A3/D5 blijven levend; de oude actorpose op `+5a` wordt niet als herstelpose hergebruikt. De twee tabellen leveren 20/8/6/10 en 20/10/6/10 beelden. |
| **De sentinel voert RTS uit naar de bewaarde caller** | `32ecc..32ed6` en `32f26..32f30` wissen uitsluitend actorbyte0-bits 7/5 en voeren de echte return uit. De host behoudt de caller en voegt geen reset `14ba8` of extra yield toe. |

Alle vier selectorreturns bereiken `2fe7e`, dat D0 = −1 retourneert.
De buitenste selector kan vervolgens de bestaande choice-reset kiezen.
De beide daadwerkelijk vastgelegde native scenario's en alle complete
natuurlijke opnamen gebruiken de **geneste aanvallende caller**. Daar
schrijven `3110e/3125e` alleen input `ffffff00` en `+c2=ffff` voordat
de AI dezelfde update hervat. De bestaande annotatie bij
`powergoal_aerial_attack_return` blijft daarom ook voor deze nieuwe
actie-ingangen van betekenis.

De native M11-grensinvoeren worden niet als oorspronkelijke MAME-uitvoering
gepresenteerd. Hun aparte
[historische callerproef](../reference/native-m11-caller/README.md) kan uit
de meegeleverde M11-bronnen opnieuw worden gebouwd. De originele actiebytes,
live registers, yields en callers hebben daarnaast het eigen
MC68020-/MAME-bewijs in de nieuwe hoge-balreceipt. De actuele totale omvang
van de samengevoegde kaart blijft vastgelegd in
[rebuilt-assembly/validation.json](../build/pwrgoal/rebuilt-assembly/validation.json).
