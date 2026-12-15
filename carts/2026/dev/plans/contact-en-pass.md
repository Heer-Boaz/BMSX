# Wanneer de scheids fluit en wie een passgoal krijgt

**World 2.2O, 6 december.** Een speler die op zijn knieën valt is op zichzelf geen vrije trap. De vorige cart kon wel de heel korte greep uitvoeren, maar negeerde meerdere oorspronkelijke ingangen voor een duel. De port voert nu ook de twee korte A-sprongen, de gerichte B-aanloop met greep, de springende B-trap en de staande B-slag uit. Dit zijn andere ingrepen dan een sliding op de bal. Op het toetsenbord zijn arcade-A en -B respectievelijk **X en C**.

| Originele instructies | BLua32 en waarneming |
|---|---|
| `a370..a438 → b3ec/b454`, `ca84/cb0c`, `b422 → 7622`, `bee4 → c646` | `field_task`, `field_combat`, `reaction`: richting ten opzichte van de tegenstander, sprong, projectie, verlies van balbezit en kniereactie. Op de natuurlijke A-route waren er 24 bezoeken aan de kniereactie en geen toegekende overtreding. Geen nepfluitje op de animatie. |
| `bece → b490/bb24`, `b566 → cc2e/cc90`, `b666 → ca18` | `relations`, `field_combat`, `grapple`: de tien actieve tegenstanders worden in slotvolgorde onderzocht. De baldrager is niet per se het slachtoffer. De greep test na het tonen van de gemarkeerde pose; de slag test meteen. De springende B-trap test met **−128**, niet +128 (`MOVEQ`). Originele poseprogramma’s en beide spriteafstanden komen uit de ROM. |
| `c3fc`, `c4aa → c524/c53e → 2071a`, `1aca2`, `1af34/1b000`, `215a6 → 1898` | `reaction`, `referee`, `card_scene`: de greep meldt bij vrijlaten; de springende trap bij **landen**, niet bij de eerste botsing. Een gemist incident geeft geen kaart. De beslissing, de scheidsrechtersanimatie, het fluitsignaal en de latere aankondigingen zijn aparte gebeurtenissen. De controller telt de bestrafte overtredingen; het hoeft niet drie keer dezelfde speler te zijn. |
| `a9b4 → 8460 → 846a`, `16e78..16fb6`, `173d4`, `24ac6` | `kick`, `ball`, `score`, `goal_actors`: de tik tegen de bal klinkt ook bij een vergeefse pass. Alleen de speler in het laatste-balcontactrecord mag de passvlucht schrijven. De gepasseerde doellijn bepaalt de teamscore, het laatste balcontact de persoonlijke toekenning. Het type trap is geen eigendoelpuntvlag. |

### Uit drie verschillende uitvoeringen

- **Koude originele kast, alleen schakelaars.** De gerichte B-trap begint op klok `A5B`, raakt de tegenstander op `A63`, en wordt bij diens landing gezien op `A74`. Geel op `A74`; het hoorbare commando `22` volgt op `A80` (12 gameticks later). Daarna FOUL, YELLOW CARD, FREE KICK. De derde bestrafte overtreding van deze invoerroute levert rood op. Bij de A-proef doet de scheids niets bij de kniereactie. Zonder opname kunnen we niet vaststellen welke van deze of andere onderbrekingen de speler zag.
- **Gerichte vergelijking met dezelfde oorspronkelijke pass.** Twee fixtures veranderen bij de fysieke P1-pass alleen de beginpositie van de bal en het richtpunt: vanaf `e620/0c20` over de negatieve doellijn en vanaf `19e0/0c20` over de positieve. Dezelfde VS-speler, hetzelfde pascommando, zelfde snelheid. De ROM kiest op klok `A66` respectievelijk 1–0 en een gewone viering, of 0–1 en een eigen doelpunt. Op `A85` begint de bijbehorende taak voor diezelfde speler. De derde fixture geeft de tegenstander het balbezit vóór de passafgifte: de ROM keert bij `8470` terug zonder een vlucht te schrijven. De BLua32-tests vergelijken de balwoorden, score, persoonlijke credit, animatie en cameradoel. Er is niet vastgesteld dat dit betwiste contact de oorzaak van de gemelde spelsituatie was.
- **Betaalde Libretro-release, alleen fysieke controllerinvoer.** Op de passroute scoort VS-slot 5 rechtstreeks met C: 1–0, één persoonlijke goal, viering 3 en de camera bij die speler. In dezelfde scène kunnen spelers van de **tegenpartij** wel degelijk neerknielen. De veldreplay doorloopt geel, geel, rood, uit het veld, vrije trap en hervatting met tien spelers. Bij het tweede incident is het springende slachtoffer van B-effect 9 rechtstreeks aan de bestrafte speler gekoppeld. De drie replays bevatten alleen schakelaars en opnamemarkeringen. Een afzonderlijke betaalde run haalt opnieuw zeven overwinningen.
- **Geluid met het publiek aan.** De gestopte veldreplay levert het fluitje aan de publieke PCM-callback van de core, niet alleen aan een commandolog. De ruwe correlatie met het geïsoleerde originele fluitje is 0,7068; die haalt de drempel van 0,9 voor een *geïsoleerd* effect niet. Zelfs de originele **kastmix** haalt hier slechts 0,8100. In de frequentieband die uit het originele sample alleen volgt (3–4 kHz, 99,4% van zijn energie) zijn die waarden 0,9701 en 0,9995. De geschatte amplitudeverhoudingen zijn 0,961 en 1,002. Geen kanaal gedempt en het fluitje niet kunstmatig versterkt. Geen uitspraak over het luidsprekervolume van een host.

### Kosten en vervolg

De release beslaat 12.429.780 bytes, 162.030 meer dan bij de vorige meting. De spritegegevens blijven ROM-resident; de extra poses delen dezelfde vier tegelcachepagina’s en framebuffer. De DBRA-programma’s gebruiken 166 extra ROM-bytes. Detectie tijdens een slag of sprong bestrijkt maximaal tien veldspelers; het bestaande spelersregister en het lopende programma dragen de toestand. Geen verzameling treffers of allocatie per geteste speler. Er is geen nieuwe Mini-frametijdmeting gedaan.

### Neutrale B op middellange afstand (World 2.2O)

`actors/footballer/duels.lua` volgt `a3de..a480`: tien spelers scannen vanaf de voorgestelde stap, afstandskwadraat in [0x9000, 0xc4000), stick neutraal. De hoek is die van de tegenstander naar de uitdager minus de kijkrichting van de tegenstander, afgerond op acht richtingen. De CPU komt hier via dezelfde invoer binnen.

| Hoek | Aanval | Reactie op de eigen spelersbeurt |
|---|---|---|
| 128, even veldklok | B6EA, greep van achteren | C366, afremmende val |
| 128, oneven veldklok | B822, optillen zonder verticale greeptest | C2D8, lange ligpauze; B8D0 blijft een tweede laag in het tenue van de tegenstander tekenen |
| 32 of 224 | B980, na vier beurten bereik toetsen | C5A8, struikelen in de looprichting of C646 bij stilstand |
| 64, 96, 160 of 192 | B9D8, zijgreep | C184, vasthouden en loskomen |
| 0, aanvoerder en niveau ≥8 of oneven klok bij aanvoerder | BADA, slag | C0DA, drie sprongen; D130/D174, ploeggenoot komt helpen |

Greeptest: `grappling.lua` gebruikt de halve open intervallen [-384,384) en [-192,192), plus de kijkrichting. Een geweigerde greep leidt tot de gewone slag BB24. De gedeelde poseprogramma's staan in `content/grapples.lua` en `content/contact_poses.lua`. De reacties staan in `hit_reactions.lua` en `assistance.lua`. De drie extra EN-opdrachten zijn los in MAME gemeten met `probe_sound.lua`, `IC94_COMMANDS='35 36 57'` en `IC94_END_FRAME=790`. Genereer beeld én geluid opnieuw met `prepare_cart.py`, niet alleen met `--art-only`.

`tests/contact_assert.lua` controleert balverlies, herstel, verplaatsing, hulp en de twee grenzen van de horizontale greep. `tests/discipline_assert.lua` volgt drie overtredingen met een rode kaart en toetst de hervatting aan de plaats van de overtreding. Een aparte overtreding in het strafschopgebied controleert rood, de penalty en de aftrap na het doelpunt. Dit zijn cartproeven, geen framevergelijking van de vijf situaties met MAME.

### Afremmen bij een kapbeweging

2FEB8 bewaart de looprichting na een achtervolging. 2FE2A..2FE66 vergelijkt daarmee de nieuwe richting naar de balbezitter als geen duel is ingezet. Tot en met afstand 512 is de marge 16 hoekeenheden, daarna tot en met 1024 is ze 32. Buiten de marge volgt 2EFCA: vijf stappen met snelheidsverschil −2 tot −10 en één stilstaande beurt vóór de volgende aanzet. Zie `off_ball_ai.lua` en `positioning.lua`. De twee kapbewegingen in `tests/positioning_assert.lua` vergelijken de verplaatsing bij afstand 768 en 1152.

### Verdedigend koppen en behandeling op het veld

- A382 en 2FD6A kiezen B2A6 vóór de grondactie. De dichtstbijzijnde CPU-verdediger springt vanaf ronde 2 op afstand ≤160 bij balhoogte 256..768. Voor de A-knop gelden afzonderlijke voorwaarden. De sprong begint zonder balbezit. 8216..8256 toetst het hoogteverschil; B302 sluit na een treffer een tweede aanraking uit. CF10/8520 geven de bal snelheid 36 zonder extra lift. Zie `off_ball_ai.lua`, `duels.lua`, `services/possession.lua` en `tests/clearance_assert.lua`.
- 20842..20870 telt waargenomen overtredingen van beide ploegen samen binnen −4608 ≤ midden-X < 4608, zolang de getroffen ploeg meer dan zes veldspelers heeft. Vanaf 20 gebruikt alleen de landing bij C53E het resultaat. C548 houdt de speler op de grond; 1AFCE en 1B0E4 onderbreken de kaartprocedure voor 1AD98.
- `game/treatment.lua` voert de twee verzorgers (22D88), de vijf lagen van de brancard (22FC4..2308B) en de uitloop (231CE) uit binnen de hervattings-FSM. Na vertrek gaan de vaste aftraptaken via de bestaande D0C6-rolwisseling naar een overgebleven speler. De teller begint opnieuw. Genereer de privé-assets met de volledige `prepare_cart.py` voor de kopbalposes, verzorgers, `ic_stretcher.bin` en EN-muziek 67.
- `tests/treatment_assert.lua` en `tests/treatment_screen_assert.lua` beginnen met 18 of 19 eerdere overtredingen en laten de landing beoordelen. Ze controleren de bezetting na geel en rood, muziek en de hervatting. Geen bewijs voor twintig overtredingen via uitsluitend spelersinvoer of voor beeld- en geluidsgelijkheid per frame met MAME.

Open blijven verdere AI-ingangen. Voor een afwijkende passgoal: leg doellijn, laatst aangeraakte speler en ploeg, cameradoel en wel/geen GOAL-letters op de oorspronkelijke én de BMSX-tick vast; een losse kniepose onderscheidt de situaties niet.

[Meetgegevens met bronstand, beeldvensters en replayhashes](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-06-contact-en-pass-meting.json). Codebasis voor de onafhankelijke uitvoering: [MAME: Taito F3 en World-ROM-definitie](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3.cpp). De beslissingen hierboven komen uit de uitvoering van het eigen World-programma, niet uit de driver.

### Herhalen

Maak de cart met de eigen World-zip zoals in [de bestaande kaartmeting](kaarten-en-vrije-trappen.md). Vanuit de repo-root, met lege submappen onder `$O`:

```sh
T=carts/2026; S=$T/dev/tools
for move in a b; do
  npm run test:exec -- "$PY" "$S/capture_discipline.py" --mame "$MAME" --rom-dir "$ROMS" \
    --challenge "$move" --wav --out "$O/f3-$move"
done
for goal in regular own contested; do
  npm run test:exec -- "$PY" "$S/capture_match.py" --mame "$MAME" --rom-dir "$ROMS" \
    --route pass --pass-fixture "$goal" --out "$O/f3-pass-$goal"
done
for case in contact pass_credit; do
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug --test "$T/tests/${case}_assert.lua" \
    --capture-dir "$O/test-$case" 2026
done
mkdir -p "$O/card"
gzip -dc "$T/dev/replays/contact-field-input.json.gz" > "$O/card/input.json"
H=(dist/bmsx_libretro_host.wsl --core dist/libretro_bmsx.so dist/2026.rom --backend software
   --video sdl --hidden-window --system-dir dist/system --no-audio --rewind off --crt-postprocessing off --dither off)
npm run test:exec -- env SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software IC94_PCM="$O/card/output.raw" \
  IC94_PCM_START_CAPTURE=frame_02866.png IC94_PCM_STOP_CAPTURE=frame_02926.png \
  gdb -batch -x "$S/libretro_pcm.gdb" --args "${H[@]}" --input-timeline "$O/card/input.json"
# $O/note22 is de geïsoleerde MAME-probe (probe_sound.lua, IC94_COMMANDS=22).
npm run test:exec -- "$PY" "$S/compare_field_whistle.py" "$O/note22" "$O/f3-b/field.wav" "$O/card/output.raw"
```

De wedstrijdtest vraagt nu om een echte open-handredding, niet om de eerste willekeurige onderbreking na een Franse trap. De roulettescreenshot vermeldt de aanvraag- én presentatietick: vergelijk de **na presentatie** gelogde klok met `capture_cup.py --roulette-timeout` en `cup_pixels.py --roulette-tick <timer>`. Zo blijft de volledige pixelvergelijking geldig als het scherm één korte stand overslaat.

## Doorlopen bij een losse bal (World 2.2O)

- `2e382..2e4fa`: zolang de pass nog een voorspelde landing heeft, gebruiken de ontvangers de landingsrang. Daarna tellen de afstanden tot de bal zelf. De eerste loper krijgt +4, de eerste geschikte ondersteuner uit rang 2–4 +3. `2ef68` vergelijkt bij balbezit met de balrichting, bij verdedigen met de richting van het eigen doel. `2e5ae → 2e6b0` snijdt de baan af zonder de vertraging van een formatieloop.
- `2e43c..2e48a`: bij een stilstaande bal krijgt de dichtstbijzijnde menselijke speler ruimte. Als die uitgeschakeld of te ver weg is, komt alleen de eerste beschikbare CPU-ploeggenoot in aanmerking.
- `2e332 / d532 / d5fa`: de primaire ontvanger blijft tijdens de sprint buiten de automatische controllerselectie. Werkelijk balbezit krijgt wel direct voorrang. Na de aanvallende loopactie volgt één extra rustbeurt ten opzichte van `30084`.
- MAME-vergelijking met `capture_match`: 488 bemonsterde veldspelerposities op de schotroute en 222 posities van de Amerikaanse onderschepper (slot 5, ééngebaseerd) op de rechtsroute komen overeen. Dit bewijst geen volledige wedstrijdpariteit: op de rechtsroute verschilt de toevalsreeks al rond tick 2841 en later wijken andere spelers af. De fysieke keeperproef neemt een toegekende vrije trap met C en toetst een Franse bal, vangst, besturing en gerichte uitworp; ze is geen MAME-replay.

## Zicht van de scheidsrechter en omschakeling (World 2.2O)

Op de rechtsroute met de betaalde USA-aftrap zat het eerste afwijkende toevalsgetal niet in een spelersroutine. Een schrijftap op `40e85c` liet op tick 2841 de terugkeer naar `20cc6` zien, vóór de spelers hun formatiedoelen bepalen. Dit is de afweging van de scheidsrechter om opzij te stappen. Niet corrigeren door de toevalsreeks apart door te schuiven.

- `20e28 / 20eda → 6760 → 208c2`: tijdens kijken, draaien en volgen wordt de volgende stap beïnvloed door de vorige projectie. De halve registers die bij de volgende SWAP de fractie leveren bevatten de fractie van de geprojecteerde X en nul voor Y. De cart berekent dit tijdens de wedstrijd, onafhankelijk van tekenen. De aparte aanloop naar een dader of de zijlijn heeft een eigen bewegingscontract. De positie en kijkrichting van de official komen op de gemeten route vanaf tick 2580 t/m 2942 overeen. De gedragsproef laat hem zelf meelopen en beoordeelt een contact op de flank.
- `30064 → 2ee44 → 30084`: de laatste verdediger maakt de observatiepauze af, ook bij balwinst. Eindigt de dekking door balwinst, dan volgt dezelfde rust als na een verdedigende achtervolging. De toevalsreeks komt nu op deze route t/m tick 2883 overeen.

## Balaanname en herovering (World 2.2O)

Op tick 2882 onderschept de vijfde Amerikaan de bal. `7bce..7bf2` vraagt bij een bewegende bal de actie aan. De schrijftap op `410b70` toont op tick 2883 de terugkeer naar `c20c`: de bal staat vóór de afstandsbepaling op de speler. Zie `c1e2..c2d2` voor bezit, hoogte, invoer en controllerkeuze en `c2d4 / c7fa..c834` voor acht beurten bij neutrale invoer. Op tick 2883 meet de zesde speler daardoor afstand 397 i.p.v. 539, zodat hij op 2884 nog uitwijkt en niet al een formatiedoel kiest. De packer neemt de acht richtingen voor drie hoogtes mee in beide detailniveaus (`355..36c`, +`6e6`). Genereer ze via de reguliere `prepare_cart.py --art-only` met de lokale ROM.

`services/possession` meldt de bewegende bal aan de voetwerk- en positioneringsmachines. De ontvanger verwerkt de aanname pas op zijn eigen beurt, na de controllerkeuze. Bij een pass of schot kan hij meteen doorspelen. Zonder actieknop blijft de gekozen hoogte acht beurten zichtbaar op de bestaande fysieke kick-Timeline. Een stilstaande bal start deze actie niet.

Bij de Franse herovering op tick 2919 is de bal al in bezit. `2e712 → 2e7a0` laat de wachtende verdediger dan zijn bestaande draai afmaken, zonder dat hij zijn voeten blijft richten op de rollende bal. Na de reactietijd volgt bij balwinst `2fe20 → 30084`.

## Balverlies en de eerste redding (World 2.2O)

- `7ade / 7bfe / 7c2a → 81ea`: na de eerste aanname mag de tegenpartij in dezelfde balbeurt één keer het kleinere contactvak betwisten, vóór de eerste dribbelstap. Dit is geen herhaalde zoeklus en geldt niet voor een bal in de handen van de keeper.
- `7c2a → c646`: bij afpakken van een bal in bezit valt de vorige baldrager zonder om te draaien. De bestaande slachtofferreactie en controllerkeuze volstaan. Dit contact op zich is geen overtreding. Op de rechtsroute verliest de vijfde Amerikaan op 2919 de bal, op 2921 bestuurt P1 de negende. Hierdoor schermt de Fransman op 2957 af tegen de juiste speler: loopdoel 0, kijkrichting 52, balrichting 16. De dribbelroutine zelf is niet gewijzigd.
- `2e4f2 → 2f7d0 → 2f7b2`: na het loslaten van de achtervolging bij een vrije bal eerst de formatiestap afmaken. Direct opnieuw sprinten sloeg op 3169 een toevalsgetal over. Op 3171 weert de Amerikaanse keeper het schot nu af van snelheid 54 en richting 1 naar snelheid 27 en richting 109. Ook de gewone redding gebruikt geluid 20h (`1207a`).

## Controllerwissel, tweede redding en uittrap (World 2.2O)

- `d778..d78c → 2fc2e..2fc76`: MOVEQ wist de carry, MOVEA en de beide SUBA's wijzigen die niet. BCS slaat de 22h dus niet over, ook niet bij balbezit van de eigen ploeg. De schrijftap op veld +A6 bevestigt dit bij alle acht wissels van 2673 t/m 3191. De zevende Amerikaan verliest de besturing op 3191 en verbruikt zijn eerste wachtbeurt pas op 3312. Daardoor kiest hij niet voortijdig een formatiedoel. Op 3361 weert de keeper het tweede schot af met snelheid 27 en richting 153.
- `11486..114ac / 1151e..11538`: de voorspelling dat een schot het doelvlak raakt sluit passdekking uit, ook na de onderscheppingspoging. Het afzonderlijke bereik van een redding op korte afstand bepaalt dit niet. Op 3617 gaat de keeper terug naar de boog, pakt de bal en behoudt richting 154.
- `17500..17548 → 1780a`: bij hergroeperen onderbreekt de opdracht het gewone voetenwerk. Op 3618 loopt de Franse schutter al terug, de neergehaalde Amerikaan hervat pas op 3709. De keeper trapt zonder invoer uit op 3957.

## Uittrap, looplijnen en overdracht van de joystick (World 2.2O)

- `2f07e..2f0a0`: bij een vrije pass en een niet-negatieve resterende vluchttijd wordt ook de formatie gekozen op basis van de bestemming. Dit is inclusief de nulbeurt (BMI); de twee ontvangende lopers in `2e398` gebruiken BLE. Na de Amerikaanse uittrap kiest speler 6 op 3990 een doel bij (324,3786). Daardoor gaat de joystick op 4041 van 9 naar 5, niet naar 6.
- `bdce / 2e6a0..2e6b4`: bij het hervatten blijft de volledige doelrichting staan. De Fransman in veldslot 12 staat op 3988 met kijkrichting 16 en doelrichting 19. De nieuwe richting 22 valt nog binnen de tolerantie van drie. Het verschil van twee veldeenheden bij aankomst bepaalt of hij de bal op 4261 nog vóór de stuit kan aannemen.
- `d96e / c230..c29e / d986`: tijdens de primaire loopactie is een rechtstreekse wissel naar de nieuwe balbezitter geblokkeerd. De ontvanger gebruikt bij zijn aanname al de invoer van de verst verwijderde medespeler met joystick (gelijke afstand: laatste poort). De poort neemt hem bij de volgende peiling over, ook als hij direct doorspeelt. De veldopname toont balwinst op 4065, aanname op 4066 en wissel van speler 5 naar 7 op 4067. De aparte coöpproef controleert een directe pass met twee joysticks op één ploeg.

## Uitwijken van de scheidsrechter en de Franse openingstreffer

- `21082 → 21266 / 215d8 → 2147e`: ook bij het hervinden van het evenwicht en bij een gebaar blijft de projectie doorlopen. De camera beweegt terwijl de scheidsrechter stilstaat. Bij de volgende veldbeurt vervangt `208c2` alleen het gehele deel van X; het breukdeel uit `6760` blijft staan.
- Op 4150 begint de scheidsrechter op (4331,3461) met X-fractie 1104 en stapt naar (4321,3464), niet (4322,3464). Op 4416 draait hij naar de bal zonder de loting voor een gebaar in `20c60`. Daardoor dribbelt Frankrijk op 4450 door (snelheid 34, richting 144). Op 5048 gaat de bal het Amerikaanse doel in, met de treffer op naam van veldslot 16.

Betaalde USA–Frankrijk-rechtsroute, MAME 0.285 tegen BLua32: alle gehele X/Y/Z-woorden, snelheid en richting van de bal gelijk op de 2781 opeenvolgende ticks 2580 t/m 5360. De toevalsreeks komt overeen van 2661 t/m 5360. De regressieproef controleert de dribbel en de toegekende openingstreffer.

## Scheidsrechter bij een doelpunt en de volgende aftrap

- `16e68 → 20b96 / 20e8c`: de scheidsrechter loopt vanaf de volgende veldbeurt naar de middencirkel. De lijnloop en deze terugkeer gebruiken dezelfde stap van 36 en dezelfde draai van acht. `21750 / 21778` trekken de doelrichting van de kijkrichting af; bij precies een halve draai neemt de hoek dus toe.
- `17274 → 20bc8 / 21588`: de aftrap na een doelpunt gebruikt net als de openingsaftrap de fluitanimatie. De scheidsrechter volgt de bal alweer terwijl de aankondiging nog in beeld staat.
- USA–Frankrijk, MAME 0.285: X, Y en kijkrichting van de scheidsrechter gelijk op 5040–6066, inclusief vertrek op 5049, aankomst op 5180 en hervatting van het volgen op 6052. Balwoorden X/Y/Z, snelheid en richting gelijk op 2580–6121; toevalsreeks gelijk op 2661–6065.

## Balwinst na de 0–1 en tweede Franse aanval

- `d778..d78c → 2fc38`: ook het verplicht overdragen van de joystick bij de aftrap schrijft 34 naar de wachttijd van de vorige speler. Op 5811 verliest veldslot 10 de joystick. Op 6066 staat hij nog stil, draait naar de bal en verbruikt de eerste wachtbeurt. De teller op +86 verklaarde het verschil niet: de wachttijd staat op +a6.
- `2e252..2e262`: bij de terugkeer in het veld initialiseert de veldspeler de draaicorrectie met neutrale draairichting en de werkelijke kijkrichting. De doelrichting op +42 blijft onafhankelijk daarvan. Een juichpose bepaalt de vorige looprichting dus niet.
- MAME 0.285, betaalde USA–Frankrijk-rechtsroute: X/Y/Z-woorden, snelheid en richting van de bal gelijk op 2580–6499 en toevalsreeks gelijk op 2661–6499. Frankrijk verovert de bal op 6122, bedient veldslot 15 op 6249 en schiet op 6488.

## Keepers na een pass, een doelpunt en een losse bal

- `11afc / 11bb2 / 11cd6`: ook het wachten vlak vóór de sprong stopt zodra de pass is aangenomen. Op 4066 stapt de Franse keeper van de lijn in plaats van de rest van de vlucht af te wachten.
- `113d8 → 1174a / 117a6`: de boog gebruikt de hoge scorebytes, de loopsnelheid en de vertraging bij passdekking het volledige doelsaldo. Na de 0–1 zijn de snelheden VS/Frankrijk 24 en 23 en de vertragingen 0 en 14. Bij de aftrap geldt het vorige schot niet als een nieuwe trap. De Amerikaanse keeper staat op 6500 op (6002,3668) en pareert op 6501, richting 103, snelheid 27.
- `11422 / 11486 / 115ce`: de vlucht volgen en het doelvlak raken zijn afzonderlijke beslissingen. De keeper komt uit voor een losse bal in zijn zone. Vanaf afstand 0x300 laat hij de bal aan een beschikbare verdediger uit de achterste vijf binnen 0x400. Bij een snel schot legt hij het snijpunt eenmaal vast (`112ae`); bij het rechtstreeks najagen van de bal geldt geen stopafstand (`1133a`). Op 6596 verovert hij de bal, op 6935 trapt hij uit.
- De centrale Super uit de cartproef wordt nu gepareerd. Voor de drie rechtstreekse doelpunten en netbeelden staat de aanvoerder dichter bij het doel en de keeper uit het midden. Dit zijn afzonderlijke spelscenario’s, geen extra ROM-metingen.
- Betaalde USA–Frankrijk-rechtsroute, MAME 0.285 tegen BLua32: alle gehele X/Y/Z-woorden, snelheid en richting van de bal gelijk op 2580–6960. Toevalsreeks en X/Y/kijkrichting van beide keepers gelijk op 2661–6960. De opname eindigt tijdens de uittrap; verleng de opname voor de volgende vergelijking.

## Joystickovername en tweede Amerikaanse uittrap

- World 9d9e → 9dc4: bij de automatische overname van een AI-loper begint de joystick bij de kijkrichting. Op 7011 neemt P1 de speler in veldslot 6 over met richting 128, niet diens loopdoel 129. Na het loslaten op 7046 loopt hij horizontaal; de afwijking van één eenheid in Y per stap leidde eerder tot een andere beslissing op 7070 en ander balbezit op 7412.
- 9ebe → 2e252 en terugkeer na hergroeperen: start de draaicorrectie vanuit de huidige pose, zonder de volledige looprichting af te ronden. Dit corrigeert onder meer de eerste passen van veldslots 8 en 10 op 6978.
- 11ad4 / 11b1e..11b50: voor de staande vangbal (11c08) bij een schuin schot begint de keeper naar het schot te draaien wanneer de benodigde draaistappen de resterende looppassen bereiken. Op 7950–7958 draait de Amerikaan tijdens zijn aanloop; op 7961 vangt hij de bal. Op 8410 bereikt de volgende uittrap opnieuw veldslot 3.
- MAME 0.285, betaalde USA–Frankrijk-rechtsroute: gehele balwoorden X/Y/Z, richting en snelheid gelijk op 2580–8788. Op 2661–8625 zijn de toevalsreeks, alle 22 X/Y-posities en beide keeperkijkrichtingen gelijk. De veldspelers kijken soms nog anders vóór 5910. Van 5910 tot en met 8625 komen ook alle kijkrichtingen overeen.
- Vervolg: op 8626 één extra trekking in de cart (62636 in de ROM, 62759 in de cart). Op 8789 begint de pass met hoogte 28 tegenover 25, op 8820 volgt een eerdere aanraking in de cart. De verlengde opname dekt tot 9960.

## Volgorde van de veldtaken en conditie

- Schrijftap op 40e85c, World 2.2O: op 8278 trekt de scheidsrechter eerst 8cb1 (terugkeer 20cc6), daarna bankspeler 6 d4ba (23334). Bij omgekeerde volgorde is de rust negen beurten korter. De bankspeler start pas op 8635, niet 8626. De Franse pass op 8789 begint met hoogte 28; de VS neemt hem op 8824 aan. Ook bij een doelpunt gaat de scheidsrechter vóór de zijlijn en de achterlijn.
- DB0E / DBC0: iedere veldspeler begint met 240, plus het zevende byte van de toetredende aanvoerder. De afboekingen zijn individueel. BCB0 / BCBE gebruikt om de 32 veldkloktikken één eenheid na een gewone stap of houding. De opstellingswacht (3BEC → 3C28), onderbrekingen, afgeschermde passen en acties met eigen timing verbruiken deze beurt niet. C674 rekent na opstaan 32 af als het spel loopt. Op nul verliezen lopen en dribbelen elk twee eenheden snelheid.
- De Amerikaanse verdediger in veldslot 9 staat op 4281, 4946, 6565 en 7848 op. Op 8768 raakt hij uitgeput: van 28/25 naar 26/23. De twee eenheden verschil per stap vanaf 8815 bepalen wanneer hij het volgende duel bereikt. De keeper verovert de bal op 8980 en zijn uittrap bereikt de aanvoerder op 9428.
- BC00 / BB68 / C998: bij lage conditie kan een stilstaande speler buiten het directe duel op adem komen. Positie en veldklok bepalen de start zonder trekking. De vijf tekeningen duren 9, 9, 9, 9 en 15 beurten. Joystickinput of voor de AI een nabije bal breekt de beweging af. Veldslot 8 rust op 9831–9881 en loopt weer op 9882. Frankrijk schiet op 9937; de VS vangt op 9949.
- Bouw de lokale spelersbank opnieuw met de bestaande prepare_cart.py-pipeline: de vijf combinaties van benen en bovenlichaam en de twee uitgeputte houdingen worden in beide beeldformaten uit de eigen ROM gepakt. Geen extra tekenlagen tijdens de wedstrijd.
- Controle met MAME 0.285 op dezelfde betaalde USA–Frankrijk-rechtsroute: alle 2866 conditiemutaties van de veldspelers (tick, speler en resterende waarde) gelijk tot en met 9960, inclusief de tweede uitputting op 9600. Gehele balwoorden X/Y/Z, snelheid en richting gelijk op 2580–9960. Alle 22 X/Y-posities, beide keeperkijkrichtingen en de toevalsreeks gelijk op 2661–9960. Ook alle veldspelerkijkrichtingen gelijk vanaf 5910; eerdere verschillen blijven open. Volgende ingang: na de redding op 9949, voorbij de huidige opname.

## Kijkrichting tot het eindsignaal

- Bij een balaanname hervat de CPU na de aannamepose via 9EBE → 2E252. De correctie op een wisseling van draairichting begint bij de huidige pose. Bij een pass naar een medespeler onthoudt 2EA5E–2EA64 de inkomende richting vóór de draai. Schrijftaps op +8E/+8F en +06: op 3147 behoudt speler 15 richting 192; op 4459 herneemt speler 16 richting 96, niet 64.
- 2EEA0 schrijft de bal als doelwit van de verdediger die zijn doel afschermt. De afstand en de lopende zoektocht naar de dichtstbijzijnde tegenstander blijven staan. AA2C gebruikt dezelfde draaibeweging voor bal en tegenstander. Na de besturingswissel blijft speler 10 op 4601 naar 224 kijken, in plaats van naar de vorige tegenstander te draaien.
- 2E712 leest bij een doelpunt de richting van vóór de laatste balstap. De geïsoleerde vieringsproef publiceert die richting nu ook bij de overdracht. Geen verwachte uitkomst gewijzigd. Bij thuiskomst na de viering begint de veldtaak (174D0 → 9D9E) meteen; de eerste draai naar de bal hoeft niet tot de volgende beurt te wachten.
- World 2.2O, MAME 0.285, betaalde VS–Frankrijk-rechtsroute: alle 7895 vergelijkingen van gehele balcoördinaten X/Y/Z, richting en snelheid gelijk (2580–10474). Alle 171908 vergelijkingen van X/Y en kijkrichting van 22 spelers gelijk, evenals de toevalsreeks (2661–10474). Het veld stopt op 10475. De wedstrijdproef speelt door tot de eindstand 0–1. Dit bewijst geen andere inputroutes, subpixelpariteit of identieke tekeningen.

## VS–Frankrijk: omhoog in plaats van rechts

World 2.2O, MAME 0.285. Dezelfde betaalde start, 0x908e bij veldintrede. Houd vanaf 0xA65 tot exclusief 0xAA1 omhoog ingedrukt, verder geen input. De blijvende wedstrijdproef in attack_assert.lua controleert speluitkomsten, niet de interne toestanden.

- 2F7E8: een ploeg met een menselijke speler gaat bij balbezit zonder toegewezen joystick nog naar de formatieroutine. Na de verovering op 3914 volgt één positiestap voordat de besturing overgaat. Frankrijk neemt over op 4088.
- 126F6 → 12706: de keeper kiest de volgende wachthouding vóór het toetsen van zijn tijdslimiet. Op 4733 trekt hij EE0A en begint zijn uittrap in dezelfde beurt.
- 2EC80 gebruikt bit nul van de hoge byte van het bestaande toevalswoord. Met 7516 wijkt de Fransman op 6304 uit naar richting 64. 2EC48–2EC78 gebruikt vanaf ronde drie ook de hoek van de tweede verdediger binnen bereik. Deze latere rondes zijn niet door deze opname gedekt; de afzonderlijke krappe uitwijkroute 2ED32 blijft te onderzoeken.
- 11CEC controleert ook na de laatste wachthouding het balcontact. Op 6953 gaat de eerste parering daardoor vooraf aan de sprongstap. Tweede parering op 7175. 2FB86 leest de hoge klokbyte op 7208: draaien en schieten op 7218, geen korte volley. Bij gelijktijdige aanraking van zij- en achternet op 7244 leest 2C798 de snelheid ná 7E8C: 31, dus terugslag 15 op 7247.
- D754 wisselt nog van speler terwijl de bal het net raakt (7241). Een speler uit een duel of onder joystickbesturing volgt via 9E9E de bal rechtstreeks, ook na een besturingswissel. Daardoor blijven de wachttijden van de verdedigers en de beurtvolgorde van de markeringen bij de aftrap correct.
- BE94 en 76E0: een draaiende volley sluit markering niet uit. De Franse aanvaller wordt op 8394 en 8400 door verdedigers gevolgd, behoudt de bal en schiet op 8409. 17080–170BE wacht op een bezette spelerstaak, niet op het uitspelen van de schotanimatie. De maker begint zijn viering op 8455. De derde aftrap volgt op 9324.
- Eindsignaal 11497, 0–3. Gehele balwoorden X/Y/Z, richting en snelheid gelijk op alle 8917 ticks van 2580–11496. Toevalswoord en alle 194392 spelersmetingen (X/Y en richtingsbyte) gelijk op 2661–11496. De hoge byte van het richtingswoord is bij 243A8 een afzonderlijke hoek voor de cirkelbeweging, niet de kijkrichting. Ook de eerdere rechtsroute opnieuw gelijk tot en met 10474. Geen uitspraak over alle inputvarianten, afzonderlijke animatiebeelden of subpixels.

Volgende vergelijking: flank-shot. De eerste verkennende BLua32-invoer met dezelfde vaste verschuiving als bij rechts gaf op 3500 X = −1882, tegen −2014 in MAME na een vrije trap. Controleer eerst op welk speelmoment de schakelaars binnenkomen tijdens de onderbreking. In de ROM vertrekt de bal op 3484 met snelheid 44, volgt de aanname op 3548 en het schot op 3586. De VS scoort op 3617. Dit is niet de toetsenbordproef voor de Franse aftrap: die dribbelt nu verder door voor het schot, binnen hetzelfde tijdsbudget en met ongewijzigde verwachtingen.
