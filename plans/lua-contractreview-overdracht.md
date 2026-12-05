# Overdrachtsprompt — BMSX-contractreview, 5 december 2026

## Opdracht voor de nieuwe conversatie

Werk direct in `/home/boaz/BMSX` op **master**. Hervat het doel
**BMSX-contractreview**; als deze nieuwe conversatie nog geen goal heeft,
maak van onderstaande opdracht een goal. Ga aan het werk, lever niet alleen
een nieuw plan.

Loop de tests en hun productie-eigenaars langs. Verwijder garanties die
geen gastobservatie beschermen en herstel onjuist geërfd Lua-gedrag bij de
eigenaar. **Lua 5.5 is de taal- en bibliotheeknorm**, behoud de expliciete
BLua32-extensies. Volg bij gelijke semantiek het concrete mechanisme in
`third_party/luajit/`, pin `b82d612fe6d4d9901e63cb9fb9d7ddd201b03180`.
Vraag steeds: *waarom moet dit?* Een identieke uitvoering, private bytes of
een groene oude test zijn geen antwoord. Neem de BLua- en BIOS-compiler,
beide interpreters en de JS- en native JIT mee waar ze het gedrag bezitten;
houd TS/C++ in pariteit. Ook opcodes zijn herzienbaar. Geen versie- of
compatibiliteitslaag, aparte branch/werkboom, handleidingwijziging of push.
Behandel performance als gevolg van goed eigenaarschap, niet als reden om
verkeerde semantiek te behouden. Registreer een gemeten regressie ook als
het LuaJIT-mechanisme toch de juiste keuze is.

Lees eerst `AGENTS.md`, [de testreview](unit-test-contract-review.md) en
[de tijdelijke kosten- en beslisnotities](lua55-complexity-review.md).
Begin met `git status --short --branch`, `git log -5 --oneline` en de
actuele eigenaar; pas geen oudere patch toe. Bij overdracht:

- Laatste **codecommit** op lokale master: `8f58c76ff451bbb125c314358cca6545672f94bc`.
  De commit met deze prompt komt daar direct na. Alle werk van deze beurt
  zit in Git; er is niet gepusht. De lokale `origin/master`-referentie
  stond op `a694d67d1`; dit is geen verse controle van de server.
- Laat de ongetrackte `BMSX-code-006f1aef5-to-866bf5fbe.patch` en
  `plans/bmsx_luajit_arm_comparison.html` ongemoeid. Ze zijn geen te
  hervatten wijziging. Er is geen stash of tweede checkout nodig.
- De oorspronkelijke start bij `GETUP` en de gemeten herhaalde guards en
  exits voor open captures **is al uitgevoerd**: `04c044825`, `706843f1f`,
  `d98832c08`, met
  [gegenereerde ARM-code en tegenproef voor wisselende closures](lua55-complexity-review.md#open-capture-follow-up-the-call-guard-belongs-to-a-snapshot-not-an-opcode).
  Ook numerieke for, `table.concat` in één doorgang, float round-trip en
  beschermde error-objecten zijn geen blanco onderwerpen meer. Gebruik de
  ledger voor de precieze scope; herhaal niet de hele oude audit.

## Eerste open punt: `error(bericht, level)`

**Keuze van de gebruiker:** neem ook bij BIOS-`load` bronregels op, zoals
LuaJIT bij een functieprototype doet, als dat de gewone hostuitvoering niet
of nauwelijks duurder maakt. Extra **gast-RAM en gastcycli** zijn geen
bezwaar. Geen per-instructie bronregeladministratie, geen debuglookup op het
normale CALL-/JIT-pad. Deze keuze gaat over diagnostiek; het is geen
herinvoering van gasttarieven voor GC of oude byte-/slotboekhouding.

1. Reproduceer eerst het huidige gat: `local e={}; local ok,v=pcall(error,e,{})`.
   BMSX ving `e`, terwijl PUC het ongeldige tweede argument afwijst. Bij
   een **geldig** niveau moet hetzelfde tabelobject juist wél behouden
   blijven. Bouw voort op `1d20050a3`; ga niet de reeds gerepareerde
   `pcall`-overdracht dupliceren.
2. Lees PUC [`luaB_error`](https://www.lua.org/source/5.5/lbaselib.c.html#luaB_error)
   en [`luaL_where`](https://www.lua.org/source/5.5/lauxlib.c.html#luaL_where);
   in de pin `lj_parse.c:bcemit_INS,fs_prep_line,fs_fixup_line`,
   `lib_base.c:error`, `lj_err.c:luaL_where` en
   `lj_debug.c:lj_debug_frame,lj_debug_line`. De parser legt de regels bij
   het prototype; pas een fout/debugvraag vertaalt een bestaande PC naar
   een regel. Bij het benoemde proefchunk `@levels.lua` gaven beide
   referenties de errorregel op niveau 1, de aanroepregel op 2 en alleen
   het bericht op 0/99. Bij gestript bytecode gaf PUC alleen het bericht,
   de pin ook `stripped:0:`: kopieer dat laatste niet.
3. Begin in `machine/bios/base.lua` (directe binding), de `Error`-case in
   `machine/{ts,cpp}/machine/cpu/`, en de bestaande frame- en
   callsite-PC-eigenaars. Debug-ROMs hebben al een gepakte directory; zie
   `machine/bios/shell/source_location.lua:resolve`. BIOS `load` heeft
   parserlocaties, maar `machine/bios/compiler/{bytecode,linker}.lua`
   publiceren nog geen regeltabel. Bepaal bronpositie en levensduur bij
   emitter/prototype, niet bij iedere activatie. Let op prefixes,
   optimalisatie/inlining en de **echte** aanroepplaats bij een builtin;
   print niet zomaar de laatst gepubliceerde interpreter-PC.
4. Vervang tests van toevallige fouttekst door gerichte observaties: slecht
   niveau ook bij niet-string object, identiteit bij geldig niveau,
   stringbericht met en zonder beschikbare locatie, juiste regel van twee
   verschillende aanroepen. Voer dezelfde Lua in via ROM en BIOS `load`,
   incl. de gewone execution backends. Bewijs de prijs apart: compile/load,
   errorpad en normaal pad zonder fout. Documenteer wat daadwerkelijk
   nodig was in de kostennotities. **Er is nog geen implementatie van dit
   level-/bronregelwerk in het checkpoint.**

## Laatste afgeronde stap en bewijs

- `8f58c76ff`: `string.gmatch` respecteert `init` en de vorige
  eindpositie; `gsub("abc","","_")` geeft `"_a_b_c_",4`; false/nil bij
  vervanging laten de bronbytes staan. Één BIOS-matcher met posities en
  captureparen; geen tweede matcher in de CPU. Zie
  [oude belofte → nieuwe proef](unit-test-contract-review.md#pattern-search-iteration-and-replacement)
  en [PUC/LuaJIT, kosten en codegrootteregressie](lua55-complexity-review.md#string-patterns-match-byte-positions-not-intermediate-strings).
- `3247ebdaa`: beide test-runners krijgen vóór uitvoering een watchdog
  passend bij de gekozen verzameling. Geen verandering aan gastbudget,
  prijslijst of verplicht eindpunt per grant.
- Gecontroleerd: de nieuwe [Lua-proef](../tests/fixtures/lua_pattern_matches.lua)
  op binary32 PUC 5.5.1, beide BMSX-compilers op O0/O3, TS-interpreter en
  JS, ARM32 scalar en native-enabled onder QEMU; ook echte stop/eigen
  herstel. Frameconformance: 37 cases op O0/O3; tabeliteratie: 13 cases;
  BIOS-floatpariteit: 47 veldvectoren plus getaltekst; zes machinesuites:
  61/61, twee native CTests: 2/2. Herbouwde patrooncart en headless
  BIOS-builtins geslaagd. Geen nieuwe spel- of fysieke Mini-meting.
- Reproduceer zo nodig via de gewone testgate:
  `npm run test:frame-evaluation-parity -- --case pattern_matches`;
  batch zonder `--case`. ARM-invoer:
  [`pattern_words.lua`](../tests/benchmarks/luajit_compare/fixtures/pattern_words.lua)
  met `--bios-libs`, acht warmups, [vergelijkingsharnas](../tests/benchmarks/luajit_compare/README.md).
  De getallen en methode staan in Git; de ruwe, niet-gecommitteerde
  tussenbestanden in `/tmp/bmsx-goal-patterns` zijn niet nodig om te
  hervatten. Herbouw alleen wat het volgende gewijzigde contract raakt.

## Verder na de diagnostiek

Houd de eerdere prioriteiten aan. Een nog te toetsen / te corrigeren
geërfde operatie is optellen van numerieke strings met de
standaardstringbibliotheek (niet gelijkstellen aan bitoperatoren). Houd
ontbrekende 5.5-features apart van een bestaande operatie met een fout
contract. Blijf logische versus fysieke heapquota en de overblijvende
gegenereerde stringpaden behandelen als afzonderlijke beslisvragen, niet
als automatisch bewezen bugs.

Per bevinding: **oude assertion → werkelijke gastobservatie → aangepaste
eigenaar → onafhankelijke proef.** Gebruik de voorgeschreven
`npm test -- …` / `npm run test:*` / `npm run test:exec -- …`; inspecteer
echte gegenereerde code en vergelijk gelijke invoer waar relevant. Laat
meetresultaten geen nieuwe contracten worden. Sluit het doel pas af als
de testinventaris en betrokken productie-/compilatiepaden verantwoord zijn
en geen bevestigde onterechte garanties meer openstaan. Bij overdracht telt
de brede bestandsfilter in de ledger 1.125 tests; dat zijn **geen** 1.125
inhoudelijk afgetekende bestanden. De laatste groene suites bewijzen dat
evenmin.
