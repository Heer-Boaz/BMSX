# De speler onder de gele/rode kaart of de score

Het kleine paneel is geen namenlijst uit het selectiemenu. Op de World 2.2O schrijven precies twee aanroepers de vier regels van de FIX-laag. De releasecart tekent de tekens uit de ROM in plaats van een hostfont.

| Origineel | Gedrag en BLua32-eigenaar |
|---|---|
| `20986 → 2a148` | `game/card_scene`: pas als de scheidsrechter de overtreder heeft bereikt en de kaart optilt. Geel wist bij `1afc8` (249 ticks na de beslissing), rood bij `1b14e` als de speler van het veld af is. Niet bij de fluit, de eerste letters of het starten van de uitloopmuziek. |
| `17118 → 2a148`, `171da → 2a252` | `game/score`, `game/goal_restart`: na **GOAL**, twee ticks vóór de opdracht aan de grote score. Wissen als de viering vrijgegeven is en de maker terug is van achter de doellijn, vóór de 60 ticks voor de middenstip. Een pass over de juiste doellijn volgt deze route; een eigen doelpunt niet. |
| `2a2aa..2a312`, `24fe`, `d0fc..d10e` | `game/player_info` en `game/card_scene`: landafkorting uit déze landentabel (bijv. HOL), rugnummer `11−rol`, eigen bytes `+18/+19` voor goals en overtredingen. Een vaste captain houdt de geselecteerde persoonsnaam, ook als de joystick iemand anders bestuurt. Japan heeft eigen varianten. Bij rood voor een aftrapper wisselt de bezetting van zijn vaste veldrecord: nieuwe rol/naam, niet de persoonlijke tellers van de vervanger. |
| `2a148..2a248`, `31356` | `dev/tools/team_data.py`, `score_art.py`, `video/player_info`: 40 landen × 11 rollen, 16 captainvelden, originele spaties, `No.`, `SCORE:` en `FOUL:`. Gouden tekst en witte naam, inclusief zwarte contour. De kast schrijft eenmalig: de gegevens veranderen niet door een latere overname of inputwissel. |

**Kosten.** 6.062 bytes rechtstreeks adresseerbare cartdata. Het letterbeeld vult een ongebruikt stuk (160×32 texels) van de bestaande HUD-textuur. Geen nieuwe VRAM-pagina, geen fontupload tijdens het tonen. Eén herbruikbare lijst van maximaal 121 GPU-woorden (484 bytes), opgebouwd per publicatie, niet per beeld. De vier rijen liggen boven de veldactoren. De [latere dubbele-hattrickproef](hattrick.md) laat zien waar de grote PF-letters dit paneel bedekken. Referentie voor de betekenis van de oorspronkelijke karakter- en paletwrites: [MAME F3-video](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3_v.cpp).

**Uitvoeringsbewijs.** De [meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-spelerspaneel-meting.json) onderscheidt twee ongemodificeerde kastwedstrijden van de geforceerde Japanse naam-/byteproef. In de eerste wedstrijd verschenen zes overtreders, waaronder F.ATKINS en V.SHEBE. In de tweede verscheen N.MONLO (Frankrijk, nr. 7, één goal en nul fouten) van `145b` tot `1686`; de BLua32-vergelijking controleert elke tick inclusief het wissen. Op de gewone WSL-release zijn voor A.CORIA en V.SHEBE alle **1.264 en 1.270** dekkende pixels vergeleken met MAME, zonder verschuiven. De Japanse naam met `SCORE:255` / `FOUL:100` komt in de gastbeeldtest op **1.604/1.604**. Dit is geen vergelijking van de hele onderliggende wedstrijd.

Op dezelfde release ging één credit zonder state-injectie door zeven gewonnen wedstrijden; alle vlaggen en eindscores zijn uit het videobeeld gecontroleerd. De kampioensfoto is **71.680/71.680** pixels gelijk. Het gesproken “YOU ARE SUPER HERO” is vergeleken via de publieke stereocallback met de oorspronkelijke DAC (correlatie 0,9990 over 1,35 s). Ook de twee cartspelers en vier virtuele hostpads zijn opnieuw uitgevoerd. **115 gasttests in 34 suites.** Op WSL bedroeg de gemiddelde tijd per `retro_run` in dezelfde kaartenroute 0,647 ms vóór en 0,678 ms na de wijziging; p99 in beide gevallen in de 1-ms-emmer, maximum na wijziging 2,460 ms; geen frame boven de periode. Geen fysieke Mini-meting.

### Zelf herhalen

Gebruik een verse privémap per kastopname, met dezelfde MAME/SDL-omgeving als bij [de kaartmuziek](kaartmuziek.md#zelf-herhalen). `P` is de gereconstrueerde World-hoofdprogrammaregio. De bronstanden onder metingen leggen niets vast in de build.

```sh
S=carts/2026/dev/tools
for mode in cards goal; do
  npm run test:exec -- "$PY" "$S/capture_player_info.py" --mame "$MAME" --rom-dir "$ROMS" --out "$W/$mode" --route "$mode"
  npm run test:exec -- "$PY" "$S/player_info_pixels.py" "$W/$mode" --program "$P"
done
npm run test:exec -- "$PY" "$S/capture_player_info.py" --mame "$MAME" --rom-dir "$ROMS" --out "$W/japan" --route goal --japan-captain
npm run test:exec -- node dist/host_headless_tooling.debug.js --debug --test carts/2026/tests/player_info_assert.lua --capture-dir "$W/guest" 2026
npm run test:exec -- "$PY" "$S/player_info_pixels.py" "$W/japan" --expect panel-1-on --screen "$W/guest/frame_00001.png"
```

Voor de releasevergelijking: gebruik de fysieke `kaartmuziek-input.json.gz` uit [de vorige meting](kaartmuziek.md), met extra screenshots op frames 1460, 1628 en 2396; vergelijk resp. met `--expect panel-2-on`, `--clear` en `--expect panel-3-on` uit de World-kaartenroute. Voor de beker: [dezelfde host/PCM-procedure](selectiemuziek.md), nu met `spelerspaneel-beker-input.json.gz`, PCM van `frame_72942.png` tot `frame_73180.png` en de nieuwe meetstaat. ROM, geluidsopnamen en schermafdrukken blijven privé.
