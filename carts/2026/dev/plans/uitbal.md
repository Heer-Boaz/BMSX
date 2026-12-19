# Doorvoetballen na een uitbal — World 2.2O
De speelbare VS–Frankrijk-wedstrijd loopt na een gewone uitbal door. De laatste aanraking bepaalt wie ingooit, een hoekschop neemt of een doeltrap krijgt. Als 1P neemt de VS zelf: richt met de pijltjes, gebruik X of C na de aankondiging, of wacht. De Franse nemer beslist zelf. De tijd staat stil tot de vrijgave; score en resterende tijd blijven behouden. **Start is geen wedstrijdreset meer.** Voor doelpunten en de volgende aftrap blijft [de doelpuntvergelijking](hervatting.md) gelden.

## De keten van de kast naar de cart
| World 2.2O op de MC68020 | BLua32 en bewijs |
|---|---|
| `7abe/7ac6, 7cb4..7cf6, 7eb4..7f2c → 1ac50/17578` | `match.lua` onthoudt de eerste overschreden lijn, maar laat de bal doorrollen en tegen de buitenrand of een veldmedewerker terugkaatsen. Geen veldcontact zolang de uitvlag staat. Bij een bal over de lijn tijdens een keeperuittrap beslist de controller pas nadat de keeper zelf klaar is. |
| `175a4..1779c, 177b0..17808` | `set_piece.lua` plant na 30 ticks de taak. De ingooier/cornernemer is de tweede speler op gekwadrateerde afstand indien die binnen 0x500 staat; anders de eerste. Alleen beschikbare veldspelers doen mee, bij gelijkstand beslist de slotvolgorde. De camera, opstelling, scheidsrechter en de aankondiging blijven lopen. |
| `2e752, 2f0dc, 13640/13738, 1780a` | `field_task.lua, formation.lua, set_piece_actor.lua`: naar de opstellingspositie lopen met de oorspronkelijke fractiewoorden. Aankomst zet het actorrecord op de stip zonder de lopende rekenregisters af te ronden. Dat verschil verandert het **doel van de inworp**. De veldspeler en keeper delen deze positieroutine. |
| `8578, 17840..17aa8, 17ae8..17c4c/17c84, 8460/846a` | `field_restart.lua`: de ingooier draagt de bal als apart samengestelde pose. Na vrijgave volgt de worp **negen ticks later**; een corner wordt juist op de vrijgavetick getrapt. Aparte timing, richting, palet en tekenvolgorde, niet alleen een andere tekst bij dezelfde pass. |
| `1303c..13248, 11360..113d8` | `keeper_goal_kick.lua, keeper.lua`: bal klaarleggen, wachten/richten, eventueel aanlopen, trappen. De doeltrap is niet de al eerder overgezette uittrap uit de handen. De keeper leest twee opeenvolgende toevalswoorden om de X- en Y-coördinaten van zijn pass te kiezen. |
| `20a98/20ae0 → 20e8c/2161c; 23b70` | `referee.lua` laat de scheidsrechter naar de zijlijn of hoekvlag lopen en wijzen. `score_art.py` pakt de drie oorspronkelijke letterprogramma’s; `scoreboard.lua` schuift die over het veld. Geen MAME-beeldjes in de spelloop. |

Als uitvoeringsvergelijking zijn [Google Research Football: Referee::Process en PrepareSetPiece](https://github.com/google-research/football/blob/master/third_party/gfootball_engine/src/onthepitch/referee.cpp) (beslissen versus uitvoeren) en de [MAME F3-driver](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3.cpp) bestudeerd. Voor de beslissingen, timers en animaties hierboven is de **eigen ’94-programma-ROM** de bron; de Power Goal-port is geen adreskaart van deze versie.

## Vijf gewone wedstrijden op de kast
Alle getallen in deze tabel zijn hexadecimale **gameticks**, geen videoframes. Koude start in MAME 0.285 met munt, landkeuze en gewone fysieke knoppen. De debugger leest alleen. De spelers zijn nulgebaseerd binnen het team; slot 10 is de keeper.

| Invoerroute | Onderbreking | Nemer begint | Bal geplaatst | Spel vrij | Bal los | Eerste nieuwe bezitter in MAME |
|---|---:|---|---:|---:|---:|---|
| touch-far | aa7 | ac6 FRA 8 | aec | b5f | b68 | ba8 FRA 5 |
| touch-us, geen knop | d9e | dbd VS 5 | e0f | f0a | f13 | f54 VS 7 |
| touch-aim, rechts + B | d9e | dbd VS 5 | e0f | e2a | e33 | e74 VS 4 |
| corner | **c89** over de achterlijn tijdens de Amerikaanse keeperservice; **d03** hoekschop | d22 FRA 1 | d71 | dbb | dbb | e09 VS 7 |
| wide-shot | e1c | e3b FRA 10 | e46 | eec | eec | f51 FRA 3 |

**Wat overeenkomt:** vanuit de waargenomen invoer van de betreffende taken vergelijkt `setpiece_assert.lua` de selectie, de aanlooprecords per tick, balplaatsing, vrijgave, het berekende doel en zes opeenvolgende vluchtstappen (32-bit X/Y/Z en verticale snelheid, koers, snelheid en vlaggen). De test vergelijkt ook de direct ingediende composietnummers en paletten van de worp en de getekende aanloopbeelden van de keeper. Voor de CPU-proef zijn de andere spelers en het toevalswoord vóór de eigen beslissing invoer; de test levert **geen** balbaan of vrijgavetijd aan de cart. Apart controleert een regeltest de spiegeling van beide achterlijnen en beide laatste aanrakende teams.

**Wat niet overeenkomt:** op de ononderbroken verre-zijlijnroute, met alleen het gemeten woord voor de aftrap en de joystick, kloppen uitbal, selectie, overheadpositie, vrijgavetick en worptick. Al op `a83` leest de BMSX-versie voor de Franse veldspeler in slot 1 een extra opstellingswoord (eerste RNG-verschil). Later mikt de ingooier twee hoekeenheden anders: `cc` in plaats van `ce`; de eerste ontvangst komt op `ba7` in plaats van `ba8`. Dit verschil wordt niet met extra RNG-lezingen of een opgenomen toestand weggepoetst. Bij de doeltrap gebruikt `131c2 → 7548` bovendien D1 uit de vorige F3-sprite-invoeging, en op de schoptick uit de afstandsrangschikking. De losse facing van de keeper tijdens deze aanloop is nog niet registergelijk (`ee5`: cart 00, kast f8); het getekende beeld gebruikt de eerder vastgelegde hoek en de geteste balvlucht is wel exact. De vergelijkingen zijn geen pixelbewijs voor het volledige veld, alle poses of alle cameraframes.

## Herhalen uit de eigen ZIP
Gebruik een lege uitvoermap:
```sh
S=carts/2026/dev/tools
O="$PWD/.bmsx/intcup94/eigen-uitbal"; mkdir -p "$O"
python3 "$S/prepare_cart.py" "$ROMS/intcup94.zip"
npm run build:cart -- carts/2026
npm run build:cart -- carts/2026 --debug
for r in touch-far touch-us touch-aim corner wide-shot; do
  npm run test:exec -- python3 "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" \
    --route "$r" --trace-out --out "$O/$r" || exit 1
done
python3 "$S/setpiece_digests.py" "$O"/{touch-far,touch-us,touch-aim,corner,wide-shot}
for s in setpiece restart distribution keeper regroup; do
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug --test "carts/2026/tests/${s}_assert.lua" 2026 || exit 1
done
```
De vier nieuwe fysieke Libretro-invoeren zijn `throw_in_frames.json`, `throw_aim_frames.json`, `corner_frames.json` en `goal_kick_frames.json` onder de carttests. Gebruik de [instructies voor de native speler](onderschepping.md) met een eigen uitvoermap. VS laat zich bij de Amerikaanse inworp sturen én wacht zonder knop; de Franse corner kan op deze cart doorlopen tot 0–1 en een nieuwe Amerikaanse aftrap. De [meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-uitbal-meting.json) onderscheidt deze runs van oudere metingen. De cart bewaart één onderbreking en één nemertaak, niet een opname per tick. Het beeld blijft de bestaande tegelcache en twee framebuffers gebruiken.

## Gespeeld met het uitgeleverde bestand
In de debugcart slagen **54 ’94-scenario’s**; vier vergelijkingen met Power Goal slagen op de Power Goal-cart zelf. De elf gegenereerde bestanden zijn na een tweede extractie uit de eigen ZIP bytegelijk (samen 7.499.880 bytes). De releasecart is 7.814.254 bytes. De 25.508 unieke pentegels staan in ROM; de cache in VRAM houdt er 1.024. De bekende VRAM-toewijzingen tellen nog steeds op tot 1.282.944 bytes, zonder uitlijngaten of andere BIOS-toewijzingen; geen piekgeheugenmeting.

De native speler, core, BIOS en release-ROM zijn vanuit de uitgeleverde speelmap gestart. Met alleen fysieke toetsinvoer zijn vijf routes gespeeld: Franse inworp, Amerikaanse inworp met richting en pasknop, Franse doeltrap, Franse corner tot 0–1 en een Amerikaanse goal tot 1–0. Beide teams hebben daarna de aftrap van de tegenpartij doorlopen. De Franse corner is ook **met beeldtempo onder WSLg** herhaald: 1.277 gemeten frames na 285 opwarmframes; voor `retro_run` p99 **3 ms**, maximum **5,067 ms**, geen budgetoverschrijdingen, gemiste deadlines of weggevallen presentaties. De negen opgeslagen schermbeelden zijn bytegelijk aan de ongepaceerde run. Dit is de softwarecore op WSL met een verborgen Wayland-venster en zonder audio, geen meting op de SNES Mini. De map `bewijs-uitbal/` bij de privé-speelkopie bevat de nieuwe beelden; de oudere beelden ernaast horen bij de vorige meting.

**Vervolg:** volg van de Franse veldspeler `410168` de beslissing vlak vóór `2f1d2` op `a83` op de verre-zijlijnroute. Vergelijk ook de zeldzame hoekschopvertakking `17c4e → 17c6a → 17c9a` (o.a. herneming), het aflopen van de wedstrijdklok en het doorspelen naar de volgende wedstrijd. Coaches, het toernooi-einde inclusief **YOU ARE SUPER HERO**, stemmen, effecten en muziek blijven onderdeel van het einddoel; een fluitmoment in een trace is nog geen hoorbare fluit op BMSX.

Het eindsignaal en de inmiddels speelbare betaalde herkansing staan in [de vergelijking bij 00:00](eindsignaal.md).
