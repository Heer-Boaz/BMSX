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
| Instructies via statische paden | 27809 | 985 |
| Unieke ingangen uit vectoren, tabellen, boot en aanroepen | 777 | 83 |
| Indirecte of niet gedecodeerde locaties | 80 | 7 |
| Niet ingedeelde intervallen | 302 | 38 |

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
- **Open — geel en hergroeperen.** Volg 1ac88 via woord 1ac72 naar 1aec0.
  Tussen de meldingen 6 en 7 kiest 1afac de ploeg van de overtreder en
  1afba/1afbc roept 17554 aan met 8. Via 23fb4 + 8×4 komt 1780a bij
  2f0dc. In de flank-shot-opname bewegen ploeggenoten al tijdens de kaart
  (tick 2813). Vergelijk de opstelling vóór hervatting met
  content/restart_presentation.lua en actors/footballer/footballer.lua.
  Toets daarna ook plaatsing van de bal en de uitkomst van het schot.
- **Open — oriëntatie bij een overtreding.** In dezelfde route wijkt de
  kijkrichting al vóór de kaart af. Vergelijk 2e788 en be58 met het richten
  van spelers die niet trappen. Houd dit los van de hergroepering.
- **Open — resterende AI-verschillen.** Vergelijk 2f80c/305f2 voor balbezit
  en 2fc14/30a20 zonder bal. De gecorrigeerde directory bewijst niet dat de
  overige keuzes gelijk zijn. Controleer ook de drukvariant bij 2ed32.

De tellingen beschrijven de bron, niet het percentage geporteerde logica.
Een ontbrekende adresvermelding in Lua is geen bewijs van ontbrekend gedrag.
