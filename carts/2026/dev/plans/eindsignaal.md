# Wat de kast bij 00:00 doet — International Cup ’94, World 2.2O

De eerste USA–Frankrijk-wedstrijd heeft nu een eindsignaal. Bij verlies kan 1P meteen opnieuw spelen door een credit te gebruiken. Er is geen terminaltekst over het veld. **Toetsenbord:** pijlen, X en C voor het spel, **5** voor een munt en **1** voor 1P Start. **Pad:** D-pad, A/B, rechterschouderknop voor de munt, Start voor 1P Start. Select blijft de modifier van de Libretro-host; het is geen betrouwbare afzonderlijke muntschakelaar. Een munt speelt niet automatisch door, en Start tijdens de wedstrijd reset niets.

## Van programma naar beeld

| Eigen Wereld-ROM (68020) | Wat de cart uitvoert |
|---|---|
| `1dc46 / 1e17e / 1e1da / 1df7e`, `c646 / c032` | `score.lua` leest het expressieprogramma van de geselecteerde speler: vier duren en vier beeldnummers. Neutraal en twee slachtofferreacties zijn aangesloten op de veldtaken. Het onderste kader, de rode **1P**, het blauwe ongebruikte paneel en **CREDIT**, **INSERT COIN**, **PUSH START** komen uit de PF/FIX-tegels. De vlaggen, cijfers en speeltijd gebruiken hun eigen bestaande ROM-letterbeelden. |
| `3c76 → 972 / 3cb0 / 3cb6`, `2362a / 23b70` | De tick ná de nulstand stopt het veld; speler, bal en camera worden niet doorbewogen door de presentatietaken. Zeven gameticks na het stoppen volgt opdracht 0E (**TIME UP**). Na 131 ticks beslist de stand over winst of een continue-aanbod. |
| `e5e2 / ea88 / e6c0 / e716 / e984`, `9a42 / eac0 / f6a4` | De coach heeft een wachtcyclus van 170 en 50 ticks. Het horloge start met BCD **20:00:66**; iedere gewone tick trekt 167 tienduizendsten af, een nieuwe actieknopdruk één hele seconde. De kleine horlogecijfers zijn andere FIX-tekens mét horizontale flip. De gele regel **INSERT COIN TO CONTINUE** is geen met een vergelijkbaar font gezette tekst: de extractor leest het originele PIC-bitprogramma, inclusief kleurregisters en verticale vervolgpunten. |
| `e732 / ea96 / 3e14 / 281c8 / 29c30 / 23e80` | Geen continue: vier eigen coachbeelden (de eerste drie elk vijf ticks), daarna het stadion en de inschuivende **GAME OVER**-letters. De drie stadionstroken worden met hun eigen palet rond het midden gespiegeld. |
| `fdc / 12e0 / 1e46a / e774 / eaae / 3b36 / 3c40` | De muntteller stopt bij negen. Een geaccepteerde Start kost één credit. De coach houdt de eerste pose 120 ticks, de tweede 20 en krijgt een derde. De nieuwe wedstrijd begint 198 ticks na acceptatie; 312 ticks na de nieuwe wedstrijdingang komt de bal vrij. Er staat weer 0–0 en 1:30, zonder de vrijlopende veldklok of RNG op het oude openingswoord te zetten. |
| `e860 / e8a6 / e912` | Na een **betaald gelijkspel** verschijnen de oorspronkelijke **PK**- en **NORMAL GAME**-labels en het met de keuze verplaatste FIX-kader. Een nieuwe verticale druk wisselt de optie; de actieknop bevestigt. Na 600 keuzeticks zonder bevestiging kiest de kast de actieve optie. NORMAL GAME komt terug in open spel; de PK-instructie-ingang is **nog geen gespeelde strafschoppenserie**. |
| `1f932 / 1fb56 / 1fcd0 / 1fdda / 1ff00 / 20092` | Bij winst komt geen continue-aanbod. De cart bouwt de eerste uitslagkaart uit veertien PF-stroken, zes spritecomposieten en de originele **SCORE / FOUL / TOTAL**-glyphs. Spelersfoto en schuifpaneel hebben onafhankelijke 16.16- en 10.6-bewegingen. De PF-scroll volgt twee publicaties achter de 1P-sprite. Een persoonlijk doelpunt volgt bij een geschoten bal de speler die bij het loslaten bestuurd werd (`8472 / 8532 → 17024..17054`), niet de huidige 1P-marker en niet elk doelpunt voor de VS. |

Voor de interpretatie van FIX zijn [MAME: charlayout](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3.cpp) en [get_tile_info_text](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3_v.cpp) gebruikt: bits 8 en 15 zijn spiegels, niet een ander fontnummer. [Google Research Football: Referee](https://github.com/google-research/football/blob/master/third_party/gfootball_engine/src/onthepitch/referee.cpp) is een structuurvergelijking voor de wedstrijdonderbreking, geen bron voor deze timers of regels. Alle beschreven beelden en beslissingen komen uit de ’94-ROM; Power Goal is bij deze versiespecifieke coach- en resultatenbeelden geen vervanger.

## Twee verschillende soorten bewijs

* **Echte wedstrijden.** MAME 0.285 start koud met munt en landkeuze. Op de gewone rechter-joystickroute eindigt de wedstrijd op 0–1. Zonder nieuwe munt volgen 1.200 horlogepublicaties; met losse actiedrukken zijn dat er 164. Op de BMSX-release leidt de Franse corner met uitsluitend fysieke invoer tot **0–2**. De ene native run laat de tijd aflopen tot GAME OVER. De andere gebruikt 5 en 1 en speelt de nieuwe aftrap daadwerkelijk uit. Dit zijn niet dezelfde wedstrijd: de gehele speltoestand, RNG-stroom en eindstand van beide machines zijn niet gelijk verklaard.
* **Gecontroleerde eindstanden.** Voor de twee zeldzamere ingangen zet de MAME-proef uitsluitend de beide doelpuntenwoorden bij `3c7c`; de cartproef zet bij een echte gestarte wedstrijd de klok en eindstand. Geen van beide krijgt de volgende scène, timerstand, letterbeelden of animatieframes aangeleverd. De 31 fotoverplaatsingen en 31 paneelverplaatsingen bij winst zijn register voor register vergeleken. **GAME OVER** op native Libretro en de **winstkaart** op de headless BMSX zijn elk voor **alle 320 × 224 actieve pixels** gelijk aan het betreffende stilstaande MAME-beeld, vergeleken in BGR555. Voor de normale HUD klopt iedere ondoorzichtige pen van het geteste P1-paneel (1.380) en het rechterpaneel met INSERT COIN (1.468). Dit zegt niet dat elke overgang of het hele veld pixelgelijk is.
* **Gerichte speelproeven.** Voor de Franse vangbal, Amerikaanse redding en Amerikaanse goal zijn joystickroutes opnieuw gespeeld. Nu de arcade-klok op de eerste VBlank ná de eerste presentatie wordt gestart, bepaalt de duur van het uploaden van de eerste HUD niet meer zijn fase tegenover de invoerbemonstering. De drie betreffende fysieke scenario’s gebruiken nieuwe stuur-/schotmomenten; hun eisen aan vangbal, terugslaan, 1–0 en Franse aftrap zijn niet afgezwakt. De aparte vergelijkingen met 68020-waarden gebruiken dezelfde verwachtingen als voorheen.
* **Kosten.** Zeven herhaaldelijk getoonde veldportretten, beide kastpanelen en de letters staan als penrechthoeken op de bestaande HUD-textuur. Die gebruikt nu ook de laatste 64 regels van de 256×256-pagina. Geen nieuwe texturepagina, losse font-renderer, per-frametoewijzing of telkens opnieuw samengestelde tekst. De overige portretten, het stadion en de scorekaart gebruiken dezelfde cache van 1.024 tegels als het veld. Bij de continue wordt alleen de veldlaag gemoduleerd (5/8); vlaggen, FIX en coach behouden hun eigen kleur. Zie de [meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-eindsignaal-meting.json) voor de opslag, de begrensde VRAM-toewijzingen en de daadwerkelijk gedraaide tests.

## Reproduceren zonder de beelden te verspreiden

De cart bevat geen opgenomen speeltoestanden. Gebruik een eigen World 2.2O-set en aparte, lege uitvoermappen:

```sh
S=carts/2026/dev/tools
O="$PWD/.bmsx/intcup94/eigen-eindsignaal"; mkdir -p "$O"
python3 "$S/prepare_cart.py" "$ROMS/intcup94.zip"
npm run build:cart -- carts/2026
npm run build:cart -- carts/2026 --debug
for input in none skip retry credit; do
  npm run test:exec -- python3 "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" \
    --route right --trace-full-time --continue-input "$input" --out "$O/loss-$input" || exit 1
done
# Alleen deze drie vergelijkingen zetten de eindstand; de bovenstaande niet.
for pair in win:none draw:normal draw:retry; do
  npm run test:exec -- python3 "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" \
    --route right --trace-full-time --result-fixture "${pair%:*}" --continue-input "${pair#*:}" --out "$O/${pair%:*}-${pair#*:}" || exit 1
done
python3 "$S/full_time_digests.py" "$O"/{loss-none,loss-skip,loss-retry,win-none,draw-normal,draw-retry}
for n in full_time result_screen; do
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug --test "carts/2026/tests/${n}_assert.lua" \
    --capture-dir "$O/guest-result" 2026 || exit 1
done
```

Draai `full_time_frames.json`, `continue_frames.json` en `credit_panel_frames.json` volgens de [native instructies](onderschepping.md), met `--crt-postprocessing off --dither off`. Kopieer alleen de input-JSON naar de privé-uitvoermap waarin de native host de submap `screenshots` mag aanmaken. De pixelproef gebruikt Pillow en neemt, in volgorde, de MAME-verliesmap, MAME-winstmap, native-verliesmap, headless-capturemap en het eigen `ic_goal.bin`. Geef daarnaast `--credit-panels "$O/loss-credit" "$O/native-krediet"` voor de controle van **CREDIT 01** en **PUSH START** (elk het hele binnenvlak met letters, 736/736 pixels).

**Overdracht:** volg voor de volgende ronde de originele keuze op `20092 → 20108` (eerste landentabel en selectie), niet een tweede kopie van Frankrijk. Voor PK is op een getimede standaardkeuze `3ee6` bij veldklok `2dba` waargenomen. De cart houdt bij deze nog ontbrekende controllers het laatste bewezen beeld vast; na GAME OVER start hij ook nog geen attract-loop. De scanline-/paletovergangen, andere expressies en overtredingen, alle landen en hun eigen teamkleuren, zeven rondes, het **YOU ARE SUPER HERO**-einde en het hoorbare geluid/de muziek zijn geen bewezen dekking. Ook het eerdere RNG-verschil bij de [zijlijn](uitbal.md) is nog open.

**Meetomvang:** 64 ’94-scenario’s en vier gerichte Power Goal-vergelijkingen slagen. Beide ongepaceerde native speelroutes eindigen met exit 0. De volledige gepaceerde WSLg-herkansing leverde alle acht beelden bytegelijk aan de ongepaceerde run; na 285 opwarmframes telde de host 8.267 gemeten frames, `retro_run` p99 **2 ms**, maximum **8,125 ms**, nul budgetoverschrijdingen, gemiste deadlines of weggevallen presentaties. De aanroep eindigde met status 143 ná het timingrapport en de core-deinitialisatie; dit is geen geslaagde afsluitproef. Een afzonderlijke korte WSLg-run sloot wél met 0 af. Deze gegevens gaan over de WSL-softwarecore, niet over een Mini of een audiopad.

**Vervolg:** [titel, munt/start, strafschoppen en de eerste originele geluiden](titel-strafschoppen-geluid.md). Dit vervangt de eerdere stop bij de PK-keuze en de constatering dat de cart volledig stil is; landkeuze, verdere rondes en muziek blijven open.
