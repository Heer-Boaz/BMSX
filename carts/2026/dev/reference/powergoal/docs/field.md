# Veldgrenzen, doellijn, net en score

`logic/recovered_field.c/.h` reconstrueert drie samenhangende onderdelen uit de
geverifieerde Power Goal2.5O-ROM. De native host gebruikt ze bij een schot,
keeperreactie en de uitkomst. Ze gebruiken oorspronkelijke integerwaarden en
ROM-tabellen; er is geen nieuwe benadering van de goalgeometrie toegevoegd.

## Functies en grenzen

| C-functie | Oorspronkelijke code | Contract |
|---|---|---|
| `powergoal_field_boundaries` | `0x2b2aa` met statepublicatie `0x5514` | Veldzones, paal/latcontact, doel/net, uitbal en geordende externe events |
| `powergoal_update_ball_relations` | `0x2b924` | Actuele en voorspelde balhoek/-afstand voor 22 actors en beide nearest-four-lijsten |
| `powergoal_begin_goal_award` | `0xc9ca` tot `0xca22` of `0xcc30` | Gewoon/eigen doelpunt, oorspronkelijke score- en persoonlijke tellers, vrijgave en gedeelde writes |

Alle functies werken op het volledige 128 KiB Work RAM. De team-, actor- en
controllerpointers moeten geldig zijn. De code is een onderzoekskern voor
vertrouwde oorspronkelijke gamedata, geen parser voor willekeurige bestanden.

De scorefunctie stopt vóór de call naar `0x2c6fe`. Die routine bereidt het
tekenen van de score in video-RAM voor; de eerdere omschrijving als spelerupdate
was onjuist. De twee eindadressen en de gekozen actor/team/own-goal-indicatie
staan in de teruggegeven structuur. Het vervolg staat nu in de afzonderlijke
[wedstrijdmodule](match.md), met expliciete presentatie- en callbackevents.

## De oorspronkelijke veldgeometrie

De hoofddoellijnen liggen op X=−7168 en X=7168. De bal wordt beoordeeld ten
opzichte van de opening Y=3328..4864 en de hoogte 640; de binnenzijde van de
palen ligt op Y=3376..4816 en de onderkant van de lat op hoogte 592. De exacte
inclusieve/exclusieve vergelijkingen staan in C en zijn aan beide kanten van
iedere grens getest. Deze getallen zijn game-eenheden, geen echte meters.

De routine maakt onderscheid tussen een bal binnen het veld, contact met het
doelframe, een bal binnen het doel/net en een bal buiten het veld. Hij wijzigt
balflags, snelheid, richting en verticale impuls met dezelfde word- en
long-bewerkingen als de originele instructies. De 16 waarden van de netdiepte
komen rechtstreeks uit ROM `0x2b8ec`; ook de oorspronkelijke hoogtekeuze,
reflecties, afremming en incidentele registerhergebruikseffecten blijven behouden.

Een doelpunt publiceert matchstate 2 via `0x5514` wanneer de oorspronkelijke
voorwaarden gelden. Een uitbal vraagt state 4. De matchstate moet daarvoor nog0
zijn; voor de actieve wedstrijd test de routine ook het oorspronkelijke veld
`0x410158`. De host kent geen doelpunt toe op basis van een browsercoördinaat.

Een gewone score verhoogt de oorspronkelijke teamteller en, waar toepasselijk,
de actor- en controllertellers. Het eigen-doelpuntpad gebruikt de andere
teamrecord. De host roept deze prefix precies eenmaal aan bij de overgang naar
state 2. Herhaalde netupdates voegen geen extra doelpunten toe.

## Externe events

De kern geeft de oorspronkelijke calls in volgorde terug:

| Event | Betekenis en integratie |
|---|---|
| Sound | Commandonummer voor de afzonderlijk gereconstrueerde geluidsdispatcher |
| Task allocation | Oorspronkelijke taakaanvraag met ID en entry; de host heeft nog geen algemene taakallocator |
| Match wake | Wake-aanvraag voor wedstrijdtaak0x21; de oorspronkelijke statewrites zijn al uitgevoerd |
| Net draw | Aanvraag van `0x2b752` of `0x2b806`; de oorspronkelijke netcompositor is nog open |

De eenvoudige preview tekent het veld en doel zelf. De bal volgt wel de
teruggewonnen netberekeningen. De losse net- en deeltjeseffecten zijn geen
volledige oorspronkelijke weergave.

## Balrelaties

`0x2b924` doorloopt de 11 actors van beide teams. Hij berekent actuele hoek en
afstand op actor+0x70/+0x72, voorspelde waarden op+0x74/+0x76 en de gesorteerde
nearest-four-lijsten in de teamrecords. Dezelfde selectievoorwaarden en
behouden oude lijstentries worden gebruikt. De uiteindelijke nabijheidsflag
blijft behouden, inclusief de oorspronkelijke grens van0x300.

Dit is een gegevensvoorbereiding voor selectie en AI. Hiermee is nog geen
volledige automatische spelersselectie of team-AI gereconstrueerd. De host
selecteert zijn bestuurbare speler nog expliciet.

## Bewijs

`build/pwrgoal/field/validation.json` bevat 4.572 vergelijkingen met de
ongewijzigde MC68020-routines, buiten de expliciet aangegeven externe calls:

| Onderdeel | Gevallen | Gast-RAM-schrijfoperaties |
|---|---:|---:|
| Veld/doel/net | 3.292 | 24.239 |
| Balrelaties | 768 | 270.339 |
| Scoreprefix | 512 | 5.372 |

Alle 128 KiB RAM wordt vergeleken, behalve 128 begrensde call-stackbytes en de
synthetische returnslot. De tests controleren ook de volgorde en argumenten
van sound/task/net-events en de exacte eind-PC/SP. Er waren geen onverwachte
writes. Willekeurige randgevallen bewijzen reken- en controlflowovereenkomst;
ze zijn geen claim dat iedere combinatie in een normale wedstrijd voorkomt.

Daarnaast vergelijkt `mame-validation.json` de volledige balrelatieroutine met
een echte, ongewijzigde MAME-uitvoering uit `captures/field-relations-001`:
entry `0x2b924`, return `0x2a4f2`, SP+4 en volledige RAM-overeenkomst buiten de
begrensde stack. De doel- en scoreprefix hebben oorspronkelijke-instructiebewijs
en gekoppelde hosttests; er wordt geen echte MAME-doelpuntenvergelijking geclaimd.

## Opnieuw uitvoeren

```bash
python3 scripts/validate_field.py
```

Deze controle heeft de analyseafhankelijkheden uit `requirements-analysis.txt`
en een C11-compiler nodig. Hij vergelijkt ook de meegeleverde MAME-capture.
Nieuwe passieve captures kunnen met `scripts/probe_field.py` worden gemaakt;
raadpleeg `--help` voor het MAME-pad, ROM-directory en de soorten breakpoint.
De scripts bewaren geïsoleerde configuratie, RAM, registers, commandoregel en
hashes. Een attract-mode zonder actieve match kan geen normale scoreprefix
opleveren; een timeout wordt niet als succesvolle capture geregistreerd.
