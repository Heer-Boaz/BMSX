# World 2.2O — inventaris vanuit de twee CPU-ROMs

De Power Goal-kaart met handmatig geselecteerde intervallen is geen kaart van
International Cup ’94. Begin voor een nieuwe route bij de eigen vectoren en
dispatchers van ’94, niet bij een gelijkend adres uit Power Goal.

Vanaf de repositoryroot, met Capstone 5.0.6 in de lokale Python-omgeving:

```sh
PYTHONPATH="$PWD/tools/arcade/src" npm run test:exec -- \
  .bmsx/powergoal/tools/bin/python carts/2026/dev/tools/assembly.py \
  /mnt/c/Users/boazp/Downloads/intcup94.zip --out .bmsx/intcup94/assembly
```

De chipcontrole en busvolgorde komen uit dezelfde manifestloader als de cart.
De hoofdprocessor begint op 000000; bij de 68000 staan de twee gevulde banken
vanaf c00000, niet op de file-offset 100000 (MAME: taito_en.cpp, device_reset
en en_sound_map). De resultaten blijven lokaal.

| Inventaris | 68020 main | 68000 sound |
|---|---:|---:|
| Bytes in de listing, teruggelezen en vergeleken met de ROM | 524288 | 262144 |
| Instructies via statische paden | 36062 | 985 |
| Unieke ingangen uit vectoren, tabellen, taken, boot en aanroepen | 1208 | 83 |
| Indirecte of niet gedecodeerde locaties | 90 | 7 |
| Niet ingedeelde intervallen | 307 | 38 |

27C62 zet 27C88 op de stack vóór de sprong naar de titelprinter. Vanaf
275CC telt de index 143 relatieve opdrachtwoorden tot en met 27C44.
Iedere opdracht staat op haar eigen adres in de matrix. Daarnaast staat
voor elk van de twaalf verschillende handlers de aanroep vanaf 27C90
in de matrix. Deze twee tellingen beschrijven opdrachtkeuze en indirecte
sprong, niet 155 uitgevoerde opdrachten. Ook de herhaalde retouradressen
van de lijn-, zoom- en paleteffecten zijn opgenomen. 27164, 27420, 27CA6,
27CB4, 27E4C, 27FAE en 27FFA hebben geen bekende actieve ingang.

De keepersectie 1101A–1363E bevat ook geïsoleerde code. 11634, 1210E en
12A58 volgen direct op RTS, RTS en BRA zonder inkomende verbinding uit de
bekende ingangen. De index volgt ook deze fragmenten (inclusief 13566 en
13584), maar maakt er geen oproep vanuit een actieve keeper van. De takken
staan als onbereikbaar in de matrix. 11C02 volgt zes adressen uit de zeven
LEA-instructies die A0 leveren aan 11AF0.

110B8 gebruikt drie relatieve woorden vanaf 110D2. Het eerste woord is
tegelijk de verplaatsing van BRA.W op 110D0. Alleen de twee afzonderlijke
woorden op 110D4 en 110D6 zijn data buiten de instructiestroom.

208CE hervat taak 28 op 206FA + D7.W. De 33 bereikbare faseopdrachten
leveren ook 210F6 en 211E8 op na de twee verschillende voetstappen.
De invoerlus bij 20D52 heeft geen aangetoonde ingang.

22E42 en 22FBE gebruiken D7 als woordafstand vanaf 22D88. De drie fasen
van de begeleiders en de vijf brancardfasen volgen uit acht MOVE.W-opdrachten.
Ook 257CA gebruikt D7, maar vanaf 2560A: de zeven fasen van taak 32
beginnen bij 25868. Er is geen gevolgde overgang naar 257D0 of 258D8.

De vier PC-relatieve LEA-instructies op 23C48, 23C52, 23C70 en 23C7A
leveren de A4-doelen voor de veertien indirecte aanroepen van taak 31.

De zes toewijzingen aan +78(A2) leveren de drie loopvarianten voor
2422E en 24344: 2417E, 24168 en 2512A.

24438–24447 en 244FE–24541 zijn kaart- en protesttabellen. C890 houdt
de vierde rode pose met teller 7FFF vast. 1B124–1B134 vervangt de taak
ruim vóór terugkeer; 24514 is daarom geen decoderstop.

9E6 en A56 vallen na het verwijderen van de oude taak door naar 9F0 en A60.
Beide allocators bewaren bij A12 het argument direct achter het startadres.
Bij handler DB4 (RTS) is dat argument zelf code. De index volgt 55 directe
registraties: 38 voor 07, 11 voor 08 en 6 voor 4E.

1BE22 leest de fase van elke selectieplaats, 1BE3E die van het gedeelde
bord. De index volgt 41 geschreven fasewoorden vanaf basis 1B234 en zes
retouradressen via PEA naar 1BE28. Daardoor is ook 1BCC6 → 1BDA0 bereikbaar.

De 33 aanroepen van AE8 schrijven de taakvector op +6. De index volgt de 29
PEA-adressen (ook de twee met een tussenliggende NOP). Vier PEA 0.w wissen
de vector en leveren geen nieuwe ingang. Het gaat onder meer om de terugkaatsing
uit het strafschopnet op 18EE4 en het einde van het juichen op 2C634.

21BBC leest 51 records vanaf 21CA6. De index volgt de laatste vier bytes
van ieder record naar de ingang voor 21C10, plus negen latere toewijzingen
aan objectveld +4. Voor coaches, doelpersoneel en reserves is +8(A6) een
relatieve fase, niet het objectadres. De zeven tabelwoorden op 10F12 zijn
langwoorden voor slot 21; de regiotest op 10F3C sluit ze in World uit.

De zes menuveldenreeksen vanaf 4E64, 4EF0, 50F2, 51EC, 5560 en 5630 bevatten
39 regels met 36 niet-nulle verwijzingen. 5D84 roept een tekenfunctie aan
na maskering op 24 bits; 5E24 roept een ongemarkeerde actie aan. De drie
nulwaarden sluiten het venster via 5E0E en zijn geen codeadressen.

CA64, CAB6, CB3E en CBCC springen via A4 naar code voor de actuele
sprongpose. De index volgt de veertien PC-relatieve toewijzingen afzonderlijk
(dertien verschillende doelen, B422 wordt gedeeld). Vanuit A884 komt ook de
tweede passingang A91E in beeld. Andere A4-tabellen met frameduren zijn data.

De zes effectingangen uit 77B4 en acht vervolgtoewijzingen aan het
eerste longword van een effectrecord staan in de index, net als de
geluidsdispatchers vanaf 1878 en 1A4E. Hun offsets tellen vanaf de
tabelbasis, niet vanaf de afzonderlijke slotadressen zoals bij 1AC70.
Een tabelpositie bewijst geen gebruik van het betreffende type.

- **.asm**: adres, originele bytes, herkomst en disassembly. Alleen `flow`
  volgt uit de gevonden ingangen, inclusief aangenomen terugkeer na aanroepen.
  `unknown` is een lineaire lezing tussen grenzen, ook van mogelijke data.
  Een geldig opcodepatroon bewijst geen uitvoering. Bijv. de verwijzingen op
  233c0 wijzen niet op een reeks functie-ingangen.
- **.entries.csv** groepeert verwijzers per ingang; **.edges.csv** geeft de
  andere richting inclusief sprongen. Geen impliciete doorval of returns.
  Meerdere ingangen kunnen dezelfde routine delen.
- **.open.csv** bevat ook indirecte sprongen waarvan al een tabel bekend is:
  de concrete registerwaarde is niet statisch bewezen. **.gaps.csv** geeft
  intervallen met exclusief einde. Controleer bij geïndexeerde PC-adressering
  de extensiewoorden; Capstone kan de PC als a16 of een negatieve verplaatsing
  als positief tonen. Gebruik dan de bytes, niet de afgedrukte operand.

## Eerste vergelijking met de cart

- **Gecorrigeerd — passontvangers.** 2e282/2e28a kiest via 2e292 voor
  2f7be (10 landenposities) of 305a4 (30). De loads op 2f7fc en 305e2
  gebruiken respectievelijk 2f7fe + 08a2 en 305e4 + 08c8. Beide gaan naar
  2e8ec. Daarom kiest team_data.py bij het packen de juiste directory,
  zonder tweede uitvoering van choose_receiver in attack_ai.lua. Gecontroleerd
  voor alle 40 × 10 × 8 keuzes door de PC-relatieve loads uit de ROM te
  volgen en de verpakte spelersindices met de oorspronkelijke offsets te vergelijken.
- **Gecorrigeerd — geel en hergroeperen.** 1ac88 gebruikt de geschaalde
  index 1 (woord op 1ac72) voor 1aec0. Tussen meldingen 6 en 7 kiest
  1afac de ploeg van de overtreder. 1afba/1afbc roept 17554 aan met 8.
  Via 23fb4 + 8×4 komt 1780a bij 2f0dc. Dezelfde index 1 kiest daar
  2f142: houd 0400 afstand tot de overtreding. De cart geeft de opdracht
  vanuit de kaart-Timeline en laat de spelers hun gewone formatie lopen.
- **Gecorrigeerd — vrije trap.** 2083a gebruikt het midden van het contact;
  17dd6 neemt pas later de begrensde plek over. Scheidsrechtertaak 208d4
  laat de arbiter bij 20948 naar de overtreder lopen, daarna op 17f90
  via 20a3c loodrecht op de schotlijn uitwijken. Beide gebruiken 20e8c.
  De bal ligt op tick 3121 klaar; 23e74 heft de blokkade op 3244 op.
- **Vergelijking — flank-shot.** In de World-opname gaan negen ploeggenoten
  op 2813 lopen, volgt de vrije trap op 3484 en scoort de VS op 3617.
  In de diagnostische replay kwamen de vijf balwoorden X/Y/Z, richting en
  snelheid op alle 1071 ticks van 2580 t/m 3650 overeen. De vaste speltest
  `flank_free_kick` in tests/discipline_assert.lua speelt de invoer vanaf
  de aftrap en controleert de hergroepering, trap en score.
- **Deels open — oriëntatie en looplijnen.** De CPU gebruikt vóór zijn
  opdracht weer be58 en de afgeronde richting op 2e788. Na de formatieloop
  kijkt de speler via 9d9e/9e9e naar de bal. Onderzoek nog de terugkeer
  na een duel (speler 1, tick 2783) en na de kaart (speler 12, 2998).
  De X-positie van de arbiter wijkt bij de kaart twee veldeenheden af
  en na het uitwijken één. De toevalsreeks loopt ook niet overal gelijk:
  controleer de bank op 3055 versus 3059. Geen volledige wedstrijdpariteit.
- **Open — resterende AI-verschillen.** Vergelijk 2f80c/305f2 voor balbezit
  en 2fc14/30a20 zonder bal. De gecorrigeerde directory bewijst niet dat de
  overige keuzes gelijk zijn. Controleer ook de drukvariant bij 2ed32.

De tellingen beschrijven de bron, niet het percentage geporteerde logica.
Een ontbrekende adresvermelding in Lua is geen bewijs van ontbrekend gedrag.

## Takkenmatrix

De twee lokale `*.branches.csv` vormen samen de eerste vier kolommen van
[takken.csv](takken.csv). Vergelijk deze sleutels na het uitbreiden van de
decoder; bewaar de beoordeling op de volledige sleutel, niet op regelnummer.
De matrix is de handmatig bijgehouden koppeling aan de cart, geen ROM-dump.

- Een voorwaardelijke sprong heeft een doel en een afzonderlijke doorval.
  DBcc onderscheidt ook de ware conditie van het verlopen van de teller.
- Aanroepen en returns hebben elk een eigen regel. De instructie na een
  aanroep is geen alternatieve keuze van de aanroeper. Vectoren, tabelposities
  en bekende taakstarts staan op het adres van hun verwijzing.
- Een indirecte sprong is één open plek, niet het bewijs dat alle mogelijke
  doelen al bekend zijn. Decoderstops zonder instructie staan in de open-index.
- `open` is nog niet beoordeeld. `gekoppeld` vereist eigenaar en effect;
  `ontbreekt` vereist een concreet verschil. `bord` en `uitgesteld` vereisen
  een reden en tellen niet mee als vertaling.
- `onbereikbaar` vereist een aangetoonde uitsluiting via de bekende ingangen. Controleer die opnieuw bij nieuwe ingangen. Deze routes tellen niet als vertaling.
- `geen_effect` is bereikbaar maar verandert geen speluitkomst. Noteer het bewijs, bijvoorbeeld een stopopdracht die voor dat type rechtstreeks terugkeert.
