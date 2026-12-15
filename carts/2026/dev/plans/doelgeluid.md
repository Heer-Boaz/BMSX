# Wat de kast na een doelpunt laat horen

De eerste roep en het muziekstuk zijn **twee beslissingen**. In International Cup '94 World is `7d` geen muziek maar een lange *goooal* in twee articulaties. Een even teamgoal krijgt eerst *goal goal* met echo (`7e`), en pas 30 oorspronkelijke spelticks na het GOAL-commando de lange roep. Een doelpunt uit een SUPER- of HYPER-schot heeft zijn eigen *super goal* met echo (`7f`), zonder die vervolgkreet. Een eigen doelpunt verhoogt de stand, maar krijgt geen van deze drie stemmen en geen van de twee doelpuntdeuntjes. Het net en het publiek zijn afzonderlijke geluiden.

| Oorspronkelijke World-code | Uitvoerbare vertaling |
|---|---|
| `12cbc/12ec8 → 411d4a`, `16e42..16ec4` | `special_keeper.lua` onthoudt de treffer vóór het wissen van de balbits; `score.award` herkent ook een directe passage met bit `0100/0200`. De kant van de doellijn, de laatste aanraking en de pariteit van de **nieuwe teamstand** zijn drie verschillende gegevens. |
| `16fd2..17022`, `170e8..17100` | De stadionbeslissing loopt naast de omroeper. De timeline in `content/goal_presentation.lua` meldt `goal_call` op frame 30 na de vrijgave door de veldtaken, niet 30 ticks na de lijnpassage. `game/goal_presentation.lua` start die stem alleen bij een even ploegscore zonder supershot. |
| `24ae6 / 24c88 / 24ec6 / 24f22` | `goal_actors.lua`: de maker kiest normaal muziek `54`; de late voorsprong, het rijtje of een **geslaagde** partnerviering kiest `79`. Niet blind uit het schottype, het doelpuntnummer of een aangevraagde maar mislukte partneranimatie afleiden. |
| `17176..171c2`, `1724c`, `1729a..172da` | `goal_restart.lua`: begin als zowel het grote scorebord als de veldviering gereed zijn, vóór het wachten op de terugkerende maker en de 60-tickpauze. Alleen de tweede fanfare houdt nog 90 ticks vóór KICK OFF. Aftrapbevestiging geeft de muziekkanalen vrij; de eerste roep hoeft niet klaar te zijn om de muziek te starten. |
| `7f948`; EN-dirs `c20008/c2d9ae`, lezer `c1475e/c14884` | `en_score.py` / `en_music.py`: EN `04/0e` heten **HAT!GOAL*1 / HAT!GOAL*2** (188 BPM, zeven instrumentpartijen); `12/13/14` zijn tweestemmige VOICE-sequensen (120 BPM). De noot, aanslag, gate, buigingen en het tempo komen uit World. De twee articulaties van `7d` liggen 736 EN-pulsen uit elkaar; de echo van `7e/7f` heeft een eigen aanslag en release. |

**Eigendom en kosten.** Een bouwproef geeft één geprogrammeerde noot tegelijk aan de EN-firmware. De originele samplewoorden en de zo verkregen instrumentinstellingen leveren stereopatches; er wordt geen opgenomen DAC-mix, muziekfrase of wedstrijdtrace in de cart geplakt. De gesproken woorden komen uit de oorspronkelijke spraaksamples. De timing komt uit het liedprogramma met één afzonderlijk gemeten aanloop per eenmalige sequens. De lange eerste roep omvat ook het herhaalde, gefilterde deel. Bij drukke akkoorden worden uitsluitend **gelijktijdige** inzetten samengevoegd — eerst binnen dezelfde partij, daarna alleen waar anders meer dan acht vastgehouden toetsen overlappen. Niet twee opeenvolgende noten, niet een maat. Een reeds losgelaten staart mag plaatsmaken voor een nieuwe aanslag. Bronreferentie voor register- en boardgedrag: [MAME: Taito Ensoniq mapping en stereo-uitgangen](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_en.cpp) en [ES5505: registerwrites, oscillator en filters](https://github.com/mamedev/mame/blob/master/src/devices/sound/es5506.cpp).

De BLua32-conductor leest noot- en seekwoorden rechtstreeks uit cart-ROM en programmeert de bestaande APU. De twee conductors houden alleen vaste slot-, gain- en klokruimte bij (14 en 2 slots capaciteit); geen nootobjectallocaties per tick. Tijdens de eerste roep: veldeffecten 0–7, lange roep 8/9, aparte hoofdstem en echo 10/11, tribunes 12–15. Tijdens de fanfare: muziek 0–7, eventueel nog de lange roep 8/9, veldeffecten 10/11, dezelfde tribunes. Zo kan de klap tegen het **achternet** de hoofdstem van SUPER GOAL niet afbreken. De score heeft geen eigen framebuffer, VRAM-upload, of resident PCM-bank.

## Wat in de speelbare release is vastgesteld

* Bij zes oorspronkelijke kastproeven klopten **alle** geselecteerde EN-pakketten op keuze, volume en stop: 8 bij de eerste goal, 12 bij de tweede, 8 bij de late voorsprong, 0 bij de eigen goal, 8 bij SUPER en 8 bij HYPER. De speciale F3-voorbeelden kiezen niet eens dezelfde muziek: SUPER kreeg `79`, HYPER `54`.
* Vier onafhankelijke koudstarts met normale toetsinvoer (beker, twee spelers tegen elkaar, SUPER, HYPER) doorlopen dezelfde beslissingen in de cart. In de HYPER-wedstrijd staat er achtereenvolgens **1–0, 1–1 en 2–1**: de Amerikaanse speler brengt de bal in eigen doel zonder scorersroep of fanfare; zijn ploeg scoort later wél met HYPER. De zichtbare schotnamen zijn rechtstreeks met World vergeleken: SUPER 5.061/5.061, HYPER 4.739/4.739 en SHOOT tweemaal 4.786/4.786 dekkende beeldpunten. Alle 26 aangevraagde beelden waren identiek in de bijbehorende volumemeetkopieën.
* De APU kreeg de **109 respectievelijk 188** geordende inzetten van de twee fanfares; ook hun stopgroepen zijn aan de bus gezien. De lange roep en de vroege echo kunnen tegelijk klinken. Bij `7d/7e/7f` correleert de eerste gesproken aanzet van de release, na aftrek van exact dezelfde wedstrijd zonder die roep, met de echte DAC op respectievelijk **0,9997 / 0,9938 / 0,9978**. Ook de tweede articulatie en de uitklank zijn op dezelfde uitlijning vergeleken. Dit zijn géén correlaties van de hele stadionmix. De fanfares zijn evenmin bitidentiek: de tijdsafhankelijke spectra van de speelbare muziek lopen in de gemeten vensters van circa 0,65 tot 0,88, met duidelijk slechtere verschoven controles. De [meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-07-doelgeluid-meting.json) scheidt de losse kanalen, de gewone veldmix en de controlegeluiden.
* Twee volledige opbouwen uit de privé-ROM: 102 bestanden bytegelijk. De verpakte cart is 20.134.108 bytes, 2.702.318 bytes meer dan vóór deze vijf programma’s; dit is ROM, geen extra resident RAM. De software-Libretro-host op WSL mat rond de SUPER-aanloop, treffer en aftrap 1.067 ongepacete presentaties, p99 in de 2-ms-bak en maximaal 3,981 ms, nul over de frameperiode (~20,1 ms). Geen fysieke Mini-, mobiel- of luidsprekermeting.
* **124 gasttests in 36 suites.** Op de stock release: vier SDL-poorten met twee cartspelers, coöp en versus; de selectie met vier muzieklussen, geel, rood, EXIT en de vrije trap. Met één credit zijn alle zeven bekerwedstrijden afgemaakt, met **4–0 tegen Spanje** in de finale. Het SUPER HERO-beeld was 71.680/71.680 pixels gelijk aan World; de gesproken eindzin correleerde over 1,35 s op 0,9989 met de arcade-DAC.

## Onafhankelijke metingen herhalen

Werk privé met de eigen World-ROM. Zie [kaartmuziek](kaartmuziek.md) voor de `PY`, `MAME`, `ROMS` en stock WSL/Libretro-opstelling. Onderstaande paden voor MAME zijn absoluut; `W` is een lege privédirectory, `S` de absolute map `carts/2026/dev/tools`. Exporteer eerst dezelfde SDL/QT-instellingen. Eerst de echte 68020-beslissingen en pakketten aan de geluidsprocessor:

```sh
for route in odd even late own super hyper; do
  extra=(); case "$route" in super|hyper) extra=(--factory-nvram "$W/odd/intcup94/eeprom");; esac
  npm run test:exec -- "$PY" "$S/capture_goal_audio.py" --mame "$MAME" --rom-dir "$ROMS" \
    --route "$route" --out "$W/$route" "${extra[@]}" || exit 1
done
npm run test:exec -- "$PY" "$S/goal_audio_reference.py" "$W"
```

Normaal en SUPER gebruiken de schakelaars van de kast (SUPER: originele operatorinstelling). Drie gecontroleerde variaties wijzigen uitsluitend het vorige ploegentotaal, de klok of de laatste aanraking. Voor HYPER wordt alleen de gekozen variant bij de ontvangen pass gewijzigd; de keeper, het doelpunt en de EN blijven gewoon uitvoeren. **Op de releasecart** gebruiken óók SUPER en HYPER uitsluitend fysieke invoer. De vier kleine `doelgeluid-{cup,versus,super,hyper}-input.json.gz` in `dev/replays` zijn standalone invoer vanaf koudstart; ze bevatten geen speltoestand, audiotijden of beelden.

Voor onafhankelijke DAC-referenties: maak zoals bij kaartmuziek één `note54`, `note79`, `note7d`, `note7e`, `note7f` met `probe_sound.lua`; bijvoorbeeld `IC94_COMMANDS=7f IC94_END_FRAME=1910` en `-wavwrite "$W/note7f/original.wav"`. Voor elke native route: pak de gzip uit als `input.json` in zijn eigen map en neem de publieke callback (`libretro_pcm.gdb`, `output.raw`) en APU-bus (`menu_bus.gdb`, `commands.csv`) van de release op. Afzonderlijke runs gebruiken privémeetkopieën van diezelfde ROM: alleen de nootvolumes van respectievelijk de lange roep, de twee echo-sequensen of de twee fanfares staan op nul. Geen wijzigingen in het spel of de uitlijning van de ROM. Vergelijk ook de beelden op alle aangevraagde presentaties.

```sh
# Nieuwe privébestanden; geen meting schrijft in de speelbare ROM.
npm run test:exec -- tsx "$S/music_gain_control.ts" dist/2026.rom "$W/shout.rom" goal_call
npm run test:exec -- tsx "$S/music_gain_control.ts" dist/2026.rom "$W/echo.rom" even_goal super_goal
npm run test:exec -- tsx "$S/music_gain_control.ts" dist/2026.rom "$W/fanfare.rom" goal goal2
# Na identieke hostinvoer met release en meetkopie:
npm run test:exec -- "$PY" "$S/compare_goal_audio.py" "$W" "$W/n-super" special goal2 \
  --echo-control "$W/n-super-echo/output.raw" --fanfare-control "$W/n-super-fanfare/output.raw"
npm run test:exec -- "$PY" "$S/compare_goal_audio.py" "$W" "$W/n-versus" goal_call goal even goal_call goal \
  --shout-control "$W/n-versus-shout/output.raw" --echo-control "$W/n-versus-echo/output.raw" \
  --fanfare-control "$W/n-versus-fanfare/output.raw"
```

**Vervolg uitgevoerd:** [strafschoppenmuziek, eindfluit en de beslissing bij twee spelers](strafschopmuziek.md). Daar staan ook de originele bronlocaties, de zes speelbare routes en de volgende ingang bij de winstkaart (55).
