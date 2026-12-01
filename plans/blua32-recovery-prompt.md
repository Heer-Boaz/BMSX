# Startprompt: BMSX-herstel uitvoeren

Kopieer de onderstaande tekst naar een nieuwe conversatie met GitHub-toegang.

```text
Werk in https://github.com/Heer-Boaz/BMSX en voer het herstel volledig uit.

Lees na een verse fetch van origin/master:
- de actuele AGENTS.md en toepasselijke onderliggende AGENTS.md-bestanden;
- plans/blua32-recovery-plan.md;
- plans/blua32-host-baseline-audit.md;
- plans/blua32-recovery-status.md.

DOEL
De architectuurkeuze staat vast: gebruik commit
c6ce4c19cade0466a6879e2d218d0e53e15b7e83 als samenhangende productbasis.
Heaptoestand staat in guest-RAM; Tables, allocator en GC draaien in TS/C++,
met de bijbehorende Lua-bewuste CPU, compiler, JIT, IDE, hosts en tests.
Voer het werk uit. Stop niet bij een nieuwe audit of een nieuw voorstel.

SCOPE
Neem de toepasselijke correctheids- en optimalisatiewijzigingen uit de audit
mee, plus de onafhankelijke product/toolingselecties uit het herstelplan.
Filter iedere wijziging op haar daadwerkelijke baseline-owner en betekenis.
Neem gemengde commits niet blind integraal over. Houd compiler, runtime,
IDE, hosts, formaten, consumers en tests als één werkend geheel bij elkaar.
De baseline-featureverzameling plus de expliciet geselecteerde verbeteringen
vormen de opdracht; voeg geen nieuwe taal- of runtimefeatures toe.

Behoud onder meer de browser Canvas-softwarebackend met pixelregressie,
compacte debugsymbolen met alle readers, de launch/task-verbeteringen,
de passende inspectorcorrectie, de rominspectorverbetering en de
bestaande locatie van hardwaredocumentatie en bijbehorende toolpaden.

Behoud de opgeschoonde handleidingen van de actuele master, inclusief
verwijderingen, publicatieconfiguratie en bestaande PDF's. Neem geen
handleidingwijzigingen uit de oude baseline of het herstelwerk over,
herstel geen geschrapte passages en genereer geen nieuwe PDF's.
Implementatieverslagen, meetresultaten en voortgang horen in plans/,
niet in de handleiding.

UITVOERING EN BEHOUD VAN WERK
Controleer werkboom, branch en remote. Haal de benodigde Git-historie op.
Behoud alle bestaande gebruikerswijzigingen. Bouw de herstelversie in een
geïsoleerde werkboom vanaf de vastgelegde baseline en neem de actuele
AGENTS.md en herstelbestanden daarin over. Registreer branch, basis en
integratie-eigenaar in het statusbestand. Gebruik parallelle agents voor
werk dat onafhankelijk kan, met expliciete file- en contractownership.

Je hebt toestemming voor het noodzakelijke implementatiewerk, gerichte
tests, builds en commits. Vraag daarvoor niet opnieuw om bevestiging.
Commit regelmatig samenhangende tussenstanden en houd de voortgang bij.
Push checkpoints als daarvoor geautoriseerde toegang beschikbaar is.
Ontbrekende pushrechten mogen de uitvoering, validatie of lokale oplevering
niet blokkeren. Publicatie op origin/master is geen voorwaarde voor deze
opdracht. Een checkpoint is niet hetzelfde als een voltooide oplevering.

KWALITEIT EN VALIDATIE
Handhaaf de doelhardware-, geheugen-, eigenaarschaps- en taalregels in
AGENTS.md. Houd TS/C++ in pariteit. Geen wrappers, tweede runtime,
ABI-versioning of backwardscompatibility. Producenten en consumers van
een gewijzigd contract veranderen gezamenlijk; bouw artifacts opnieuw.

Gebruik uitsluitend de bestaande begrensde npm-testroutes of de beschreven
Windows-route. Verhoog of omzeil de geheugenlimiet niet. Test de gewijzigde
owners en hun toepasselijke regressies; voer de nodige integratievalidatie uit.
Hergebruik de bestaande Pietious-replay voor opbouw, spel en kamerwissels.
Rapporteer voltooid werk, echte gastcycli en hosttijd/deadlinegedrag met de
juiste betekenis. Start geen voorafgaande historische A/B/C-buildcampagne.
Presenteer oude meetcijfers of niet-uitgevoerde proeven niet als nieuw bewijs.

OPLEVERING
Lever de complete gecontroleerde eindtree op als een nieuwe voorwaartse
commit op een integratiebranch gebaseerd op de dan actuele master, met
behoud van geschiedenis en onverwante tussentijdse wijzigingen. Geen
force-reset naar de oude commit en geen blind vertrouwen op een gewone
merge van de baselinebranch. Als je publiceert, gebruik dan
expected-head/non-force-publicatie. Fetch daarna opnieuw en controleer
de remote commit en de volledige tree tegen de oplevering.

Werk de herstelstatus bij. Meld wat is hersteld, welke verbeteringen zijn
meegenomen, welke tests/meting daadwerkelijk zijn uitgevoerd, eventuele
concrete resterende beperkingen en de commit- en pushstatus. Houd grote
logs, ROMs en buildcaches buiten Git. Stop na deze herstelopdracht.
```
