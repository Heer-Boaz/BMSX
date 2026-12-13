# Doelpunt, oorspronkelijke skiproute en aftrap

Deze module reconstrueert het wedstrijdvervolg **na de scoretoekenning**, de
originele callback waarmee de viering wordt overgeslagen, de formatieplaatsing
en de daadwerkelijke aftrap. De normale en eigen-doelpuntcontroller behouden
hun oorspronkelijke wachtvoorwaarden. De zelfstandige proef gebruikt de
originele skiproute, plus de afzonderlijk gereconstrueerde aankondigings- en
fadetaken, om vanuit een doelpunt weer tot een losse bal en gewone besturing
te komen.

Dit is een samenhangende hervattingsroute. De complete wedstrijdplanner,
vieringsanimaties, team-AI en herhalingsweergave zijn hiermee nog niet voltooid.
De callback- en presentatieranden staan als concrete events in de API; een
geaccepteerd callbackverzoek betekent dat de ontvangende taak het verzoek kan
oppakken, niet dat die taak haar animatie al heeft uitgevoerd.

## Bronnen en bestanden

De referentie is de aangeleverde Power Goal 2.5O-main-CPU-ROM. De eerste 1 MiB
heeft SHA256
`3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d`.
De adressen hieronder verwijzen naar die ongewijzigde instructies en tabellen.

- `logic/recovered_match.c/.h`: portable C, expliciete integerbreedtes en events.
- `scripts/validate_match.py`: originele MC68020-instructievergelijkingen en
  onafhankelijke MAME-controle.
- `scripts/probe_match.py`: reproduceerbare, passieve MAME-captures.
- `build/pwrgoal/match/validation.json`: actuele tellingen, scopes en bronhashes.
- `captures/match-kickoff-001`: eerste echte aftrapgeometrie.
- `captures/match-kickoff-sequence-002`: volledige echte aftrapreeks, inclusief
  RAM voor en na ieder interval en het gedeelde geluidsgeheugen.

De eerdere scoretoekenning `0xc9ca` blijft in `recovered_field.c`. Deze zet de
score en eventuele persoonlijke doelpunten bij en geeft `0xca22` of `0xcc30`
terug. De matchmodule begint daar. `0x2c6fe` tekent de score in video-RAM; het
is geen algemene speler- of wedstrijd-update.

## Gereconstrueerde routes

| Oorspronkelijk adres | Gereconstrueerd gedrag |
|---|---|
| `0xca22..0xcbfe` | Gewoon doelpunt: scoreweergave, persoonlijke-goalkeuze, geluiden, aankondigingen, actorverzoeken, replaykeuze en uitslagpresentatieverzoeken |
| `0xcc30..0xcd5c` | Eigen doelpunt: eigen presentatiepariteit, aankondigingen, reactie 11 en tegengestelde actoracties |
| `0xc904..0xc9c6` | Wachten op actorarrivals/resultaat, keepers vrijgeven, nieuwe balbezitter volgen, aankondiging9, tachtig updates wachten en echte aftrapcallback aanvragen |
| `0xc636..0xc814` | Geregistreerde skipcallback, soundramps, fadeverzoeken, oorspronkelijke plaatsing en hervatting |
| `0xc5fc`, `0x2d662` | Beide veldspelerspools plaatsen met de oorspronkelijke formatietabellen en balclaim |
| `0x14604..0x14698` | Replaymarkeringen inspecteren, originele RAM-spiegeling en markerwijziging; wachten op extern afgeronde replay |
| `0x168d6`, `0x55e0` | Reactieprioriteit en actiondispatch tot de eerst gekozen echte handler |
| `0x106be..0x106f8` | Action 14 registreert callback 10748 en stelt oorspronkelijke richting en flags in |
| `0x10748..0x1081e` | Aftrapontvanger, geometrie, exacte posetiming, geluid52 en afstandsgebonden balrelease |
| `0x14ba8..0x14bf4` | Oorspronkelijke spelersreset na de aftrap of action 0 |
| `0x557c`, state5 → `0xd3f2` | Keeperbezit laat de matchtaak zonder spel-RAM-writes eindigen opb18 |

### Normaal doelpunt

De eerste wachtfase hangt af van balbit 0: als die bit staat, wacht de routine
30 updates. Daarna volgen de originele geluiden `0x2a`, `0x9e`, `0x89` en de
zijdelingse aankondiging ±30. Vervolgens wacht de controller 10 updates, wist de
replay-opnamevlag 41083b en wacht20 updates.

De overige veldspelers van de scorende partij krijgen action 10; de andere
partij krijgt action 12. De scoremaker wacht eerst tot zijn hoge statusbit
verdwenen is en zijn gesigneerde hoogte niet positief is. Dan krijgt hij
action 9. Een afgewezen callback wordt na één update opnieuw gevraagd. De
volgorde van de actorverzoeken, callbackresultaten, eventuele retrylijsten en
taakaanvragen wordt bewaard.

Een detail uit de oorspronkelijke actorbatch is bewust behouden: de helper
geeft `aantal_mislukte_callbacks - 1` terug, waarna de caller `BNE` gebruikt.
Bij nul mislukkingen ontstaat dus `0xffff` en wordt alsnog een retrytaak 7
gevraagd. Die retrytaak kan op haar negatieve teller onmiddellijk eindigen.
De matchmodule corrigeert dit niet naar een intuïtiever aantal.

Na de eerste aankondiging volgt de replayinspectie. De normale tak registreert
pas daarna callback `0xc636` en start skipmonitortaak 35. Daarom accepteert
`powergoal_match_request_goal_skip` een verzoek uitsluitend wanneer de
controller die registratie werkelijk heeft bereikt.

De normale route vraagt daarna aankondiging ±34, of een oorspronkelijke
speciale aankondiging voor persoonlijke doelpunten 3/6/9. Hij maakt het
resultaatwoord 4106c4, vraagt taken 2b/2c en wacht vervolgens op 4106de en 4106c4.
Deze twee readinessvelden worden door de C-controller niet automatisch
voltooid. De eigen-doelpuntroute behoudt haar afwijkende acties, aankondigingen
en wachttijd 60; zij registreert de gewone skipcallback niet.

### De oorspronkelijke skiproute

De skipcallback vraagt eerst de vijf oorspronkelijke geluidsramps op 1be2.
Daarna start zij fadetaak 4, wacht16 updates en voert de oorspronkelijke 3790-reset
uit. Die reset doodt taken 3/4, wist 40f546 en schrijft precies één nulwoord op
40f748. De ROM gebruikt namelijk `DBRA D0` met beginwaarde 0; de daarnaast
geplaatste waarde 39 in D1 is geen lusgrens.

De bal wordt vrijgegeven. Vervolgens worden tien veldspelerrecords per partij
via de originele formatiegegevens geplaatst. De eerste daarvoor geschikte
speler van de ontvangende partij claimt de bal via 2b22a; zijn actionword wordt
14. De originele balpositie wordt (0, 4096, 0), met nul snelheid en verticale
snelheid. De aparte official krijgt zijn oorspronkelijke reset en callback.

De controller vraagt de oorspronkelijke HUD/presentatiehelpers, doodt de
opgegeven taken, stopt de oorspronkelijke geluiden en stelt de cameravelden
in. Hij wacht2 updates, vraagt de camerataak 36, wacht opnieuw2 updates en start
de tweede fade. De volgende stap wacht daadwerkelijk op 40f546. In de native
proef voltooit `recovered_presentation.c` die fadetaak; de host forceert de
counter niet naar nul.

De gemeenschappelijke hervatting heft de keeperreacties op, kiest opnieuw de
actuele balowner uit 411b8a, vraagt aankondiging ±9 en wacht80 updates. Na afloop
van de echte aankondiging vraagt zij de callback van die balowner. Deze
callback start de aftrap. Het matchstateword wordt pas bij de daadwerkelijke
balrelease 0.

### Replayinspectie

De inspectie gebruikt 418000 plus een opgenomen offset. In de F3-geheugenmap
spiegelt420000..43ffff het fysieke 128 KiB-werkgeheugen. Ook het decrement is
letterlijk overgenomen: `SUBQ.W` wijzigt alleen de onderste 16 bits van de
offset. Een positief record wordt met acht bytes terug overgeslagen; een
controlemarker verbruikt daarnaast nog acht bytes. Duurwoorden tellen met
16bit-overflow op. De eerste passende marker met lage byte 17 krijgt de
originele hoogbytewijziging naar ff.

De echte native-beginstate
`captures/scenario-player-right-early-001/frame-002580-workram.bin` doorloopt
de human-tak en komt zonder replay terug. De som is 12; de eindoffset is bdf0.
De proef hoeft daarom niet achteraf naar een AI-wedstrijd te worden omgezet.
Ook de tak die wel op replay wacht is vertaald en getest. Het afspelen van
de replay blijft extern; alleen na een werkelijk aangeleverde voltooiing
van 410841 gaat die tak naar de oorspronkelijke plaatsing c6bc.

### Aftrap en besturing

Action 14 registreert 10748 voordat zijn idle-weergave en uitlijning beginnen.
De module stelt in die prefix de oorspronkelijke doelrichting en flags in.
Het idle-/camerablok 106f8..10728 blijft een expliciete presentatierand. Wanneer
de echte matchcallback arriveert, begint 10748 en wordt de normale
reactiecallback 168d6 opnieuw geregistreerd.

De aftrap berekent voor tien records het hoge woord van de som van de
gekwadrateerde gesigneerde coördinaatverschillen. De originele selectielus 5070
bezoekt daarna alleen de eerste negen records en kiest het kleinste getal bij
een positief statusword. De selectie en geometrie worden niet vervangen door
hostafstanden of een andere ontvangerheuristiek. De ROM-tabellen kiezen de
beeldbasis, afhankelijk van het teken van de lage hoekbyte. De snelheid is 32.

| Getekende updates | Pose-offset | Betekenis |
|---|---:|---|
|1..7|4|Eerste pose; het eerste duurwoord 8 wordt vóór de eerste tekening verminderd |
|8..15|12|Tweede pose |
|16..31|20|Release op update 16, daarna deze pose |
|32..39|12|Laatste pose |
|call 40|—|Geen extra yield: door naar spelersreset 14ba8 |

Op update 16 worden de oorspronkelijke actor- en matchflags aangepast, klinkt
geluid 0x52 en voert de reeds geverifieerde 2b01e-helper de balrelease uit. De
rendergrens bevat exact graphic-ID, renderword, wereld-X/Y en hoogte. Het
volledige camera-/projectieblok 107e6..1081a blijft extern; de module beweert
niet dat zij de daar bijgewerkte projectiecache al berekent.

Na de laatste pose volgt 14ba8. De reset behoudt de oorspronkelijke writes en
controleert pendingreacties. Als er nog een reactie bestaat, meldt hij 168d6;
anders registreert hij 168d6 en eindigt bij 14bf4. De host kan op diezelfde update
de normale spelerbesturing vervolgen. Het terugzetten van de emulated
stackpointer A7=A6 hoort bij het nog externe taakcontextbeheer.

## API en schedulergrenzen

`powergoal_match_resume` voert één oorspronkelijk yieldinterval uit. De host
moet `wait_ticks` respecteren en de gevraagde externe taken uitvoeren. De
callbackmaskbits betekenen alleen dat de betreffende callback kan worden
geaccepteerd. De eventvolgorde wordt vergeleken met de oorspronkelijke calls.

`powergoal_match_dispatch_reaction` scant pendingbits van hoog naar laag. Bij
bit 0 wordt alleen die bit gewist en selecteert de originele actiontable 5590
de volgende handler. Hogere reacties blijven als hun echte entryadres
zichtbaar. Er wordt geen willekeurig pendingword gewist om een aftrap mogelijk
te maken.

In de native proef mogen vieringsverzoeken 9/10/11/12 in de expliciete actorqueue
blijven staan. De echte skiproute vervangt ze later door 0/14. Dat is een
vereenvoudigde presentatie, zonder een claim dat de vieringsactorlogica of
haar arrivalcounter is uitgevoerd. De twee ontvangende veldspelers krijgen
na de aftrap neutrale input; er is nog geen volledige team-AI.

Keeperbezit is apart bewezen: matchstate 5 verwijst naar d3f2, dat alleen naar
b18 springt. De keepercontinuation draagt zelf de bal en zet bij release de
matchstate terug. De originele resumehelper a36 verlaagt alleen de hoge byte
van een passend taakslot met positief gesigneerd statusword. Een gestopt 00ff
wordt daardoor weer ffff en kan de eerder bewezen schedulerpoort door.

## Validatie

De actuele suite bevat **3.913 betekenisvolle C-tegen-originele vergelijkingen**.
Alle 128 KiB-werkgeheugenbytes worden vergeleken, buiten de beschreven begrensde
stackruimte. Externe calls staan als geordende events in de vergelijking.
Alleen die expliciete boundarycalls krijgen in Unicorn een RTS; de herbouwde
instructieregio's blijven ongewijzigd.

| Groep | Vergelijkingen |
|---|---:|
|Score-VRAM-voorbereiding|72|
|Formatiepositie en oorspronkelijke balclaim|250|
|Aftrapontvanger en geometrie|160|
|Reactiedispatch tot echte handler|216|
|Spelersreset|108|
|Action 14-callbackregistratie|12|
|Replaymarkeringen plus echte beginstate|301|
|Matchstate 5-terminatie|2|
|24 normale goalflows, alle yieldintervallen|380|
|24 eigen-goalflows, alle yieldintervallen|344|
|12 geregistreerde skipflows|108|
|4 replay-wacht-/hervattingsflows|40|
|48 complete aftrapreeksen|1.920|

De controllerfixtures variëren zijden, persoonlijke doelpunten, scoreverschil,
balbits, actorhoogte/status, ontbrekende callbacks, aankondigingsvertraging,
actorarrivals, uitslagpresentatie, niet-plaatsbare spelers en fadewachten.
Externe taakvoltooiingen worden daarbij identiek aan beide geheugens geleverd.
Dit is een differentiaalbewijs van de controller, geen simulatiebewijs van
nog onbekende actor- of presentatietaken.

De aftrapreeksen variëren twee zijden, drie LODs en acht ontvangstrichtingen.
Ze vergelijken alle 39 getekende updates plus de resetovergang, de duurregisters,
graphicselectie en de exacte releasewrites. De release vindt steeds op update 16
plaats en matchstate wordt daar 0.

De onafhankelijke MAME-capture 10754→107a2 bevestigt hoek 67, afstand 208 en
snelheid 32. De uitgebreidere opname bevat 40 achtereenvolgende echte
10748/107a4-intervallen tot 107e6/14ba8. MAME voert tussendoor zijn echte scheduler,
bal en andere taken uit. Voor ieder interval wordt het volledige werkgeheugen
vergeleken vanaf de echte beforestate. De ene geregistreerde callbackwrite
van b7e wordt als expliciet grens-effect toegepast. Geluid 0x52 loopt door de al
herbouwde hoofd-CPU-geluidsdispatcher; ook alle 2.048 bytes gedeeld geluids-RAM
worden bij ieder interval vergeleken. De projectie-/renderblokken zelf blijven
buiten deze intervallen.

Vier nieuwe originele scheduler-resume-intervallen en acht oorspronkelijke
reminder-soundintervallen staan apart in het rapport. Zij worden niet bij het
C-totaal opgeteld. De bestaande dertien scheduler-pause-intervallen uit M4
blijven ongewijzigd in `build/pwrgoal/contact/scheduler-pause.json`.

## Herhalen

```sh
PYTHONPATH=../powergoal-deps python3 scripts/validate_match.py
LD_LIBRARY_PATH=../mame-install/root/usr/lib/x86_64-linux-gnu \
PYTHONPATH=../powergoal-deps python3 scripts/probe_match.py \
  --mame ../mame-install/root/usr/games/mame \
  --kind kickoff_sequence --out captures/match-kickoff-sequence-new --timeout 90
```

Gebruik voor een nieuwe capture een lege uitvoermap. Het script wijzigt geen
spel-RAM, registers of input; debuggerbreakpoints en temporaries selecteren de
meetgrenzen. De JSON-receipts bevatten exacte commando's, omgeving en hashes.

## Nog open

De volledige vieringsactoren, automatisch aflopen van resulttasks 2b/2c,
replayweergave, native camerareconstructie, sommige HUD-presentatiehelpers en
de 1be2-geluidsramps zijn afzonderlijke vervolgdelen. De bijbehorende events
blijven zichtbaar. Andere matchstates voor uitballen, corners en verdere
wedstrijdregels zijn met deze module niet als voltooid aangemerkt. De native
host is nog steeds een expliciete proef met een kleine actorselectie en
expliciete taakslots, geen volledige vervanging van de oorspronkelijke
coöperatieve scheduler.
