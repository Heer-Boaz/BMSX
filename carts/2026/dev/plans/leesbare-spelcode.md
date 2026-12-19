# Wie beslist wat op het veld?

Dit is de ingang voor het aanpassen van de game, niet een tweede spelmodel voor de editor. Er is één speler per veldslot en één keeper per ploeg. Beide zijn gewone BLua32-objecten. De bestaande display-, invoer- en audiovoorzieningen blijven in gebruik; voor het spelgedrag zijn geen Timeline, FSM, BT, WorldObject-register of componenten ingevoerd.

## Waar bewerk ik een actie?

| Vraag | Eigenaar (paden vanaf de cartmap) | Oorspronkelijk aanknopingspunt |
|---|---|---|
| Wie pakt wie vast? Op welke tick komen ze los? | `actors/footballer/grappling.lua` (staande worp en bewegende greep) en `hit_reactions.lua` (vlucht en landing): werper en tegenstander delen alleen tijdens de greep hun anker. De werper volgt daarna zelf door; de tegenstander heeft zijn eigen vlucht en landing. In `content/grapples.lua` staan de twee gekoppelde houdingen en hun duur, per richting. | B490/B550, B566/B61E, C442, C8C0, CA18 |
| Mag die pose al iemand raken? | `actors/footballer/duels.lua`, `challenges.lua` en `hit_reactions.lua` onderscheiden contact, balverovering en letsel. `content/contact_poses.lua` beschrijft sprong, sliding, grondreactie en herstel. De eerste zichtbare slidingpose is nog geen treffer. | 7622/7692, B352, BB24, BEE4, C028, C51A |
| Wanneer trapt een speler de bal werkelijk? | `game/kick.lua` doet de uitgifte van de trap; de gewone schotpose en de pass hebben ieder een eigen reeks in `content/action_timing.lua`. Bij kopballen en sommige volleys staat `kick=true` op de raakpose in `content/aerial_poses.lua`; het raakmoment hangt dus niet meer af van het nummer van de afbeelding. | A64C, A66A/A69E, A9CA, AD98, B100, B288, C7FA |
| Wat beslist de keeper? | `actors/goalkeeper/goalkeeper.lua` is de ingang: positie op zijn boog, onderschepping, oppakken, doeltrap, reactie op een tegengoal en verdedigen bij een penalty. Binnen dezelfde actor horen `saves.lua` (kiezen en afmaken van een redding), `distribution.lua` (uitworp, uittrap), `goal_kick.lua` (doeltrap), `power_shots.lua` en `penalties.lua`. De keeperstrips staan in `content/goalkeeper_poses.lua`. | DB22/110D4, 1174A, 12002, 1217E, 12CBC, 1303C, 1324C, 188CE |
| Is dat ook de keeper bij de strafschoppen? | `game/penalties.lua` wijst de **keeper van de verdedigende ploeg** en eventueel een betalende controller aan. Die keeper duikt in zijn eigen penaltycoördinaten. De serie beslist over de doellijn, scores, beurtwisseling en winnaar, en verplaatst hem niet op het gewone veld. | 18B30, 18D1A, 18EC6, 2CCB0, 2D3B2 |
| Hoe hervat het spel nadat de bal uit is? | `rules/restarts.lua` bepaalt de hervatting en de ploeg. `game/set_piece.lua` wijst de nemer aan. De wedstrijd geeft de trap of inworp vrij, niet het scorebord. De Timeline in `content/restart_presentation.lua` geeft het moment van aanwijzing, de stem en het einde van het bord aan. `actors/footballer/field_restart.lua` voert de corner of inworp uit; de keeper neemt zelf de doeltrap. Bij een inworp blijft de speler na het fluitsignaal eigenaar van de animatie: `content/throw_in.lua` geeft met `release_throw` de bal vrij. | 17578, 177B0, 23D7E |
| Wie neemt de vrije trap en wie vormt de muur? | `rules/restarts.lua` bepaalt muurgrootte, wachttijd en korte/lange trap. `game/free_kick.lua` kiest de nemer en verdedigers. De FSM `field_restart` in `actors/footballer/field_restart.lua` deelt aanloop, draaien en uitzwaai met de andere hervattingen. `actors/footballer/free_kick.lua` bepaalt wanneer de muur staat en hoe de nemer richt en trapt. De tijdelijke aanloopplek van de nemer (`mark_x`, `mark_y`) staat los van zijn doel in het open spel (`aim_x`, `aim_y`). | 75B8, 17DD6, 17F78, 18084 |
| Wanneer wordt er gefloten of een kaart getoond? | Een speler meldt een specifieke overtreding aan `match.referee:judge_contact(...)`. Bewerk zicht, plaats van de overtreding, kaartbeleid en strafschopbeslissing in `rules/officiating.lua`. Niet elke val wordt gezien. `game/discipline.lua` telt de overtredingen van speler, ploeg en controller. `content/restart_presentation.lua` bepaalt wanneer FOUL, de kaart, EXIT en de aankondigingen van spelhervattingen in beeld komen en wanneer de stem klinkt. `game/restart_sequence.lua` wacht bij rood op de protesterende spelers en het vertrek van de bestrafte speler. `actors/referee/officiating.lua` koppelt de beslissing aan het fluiten, naderen en tonen van de kaart; `movement.lua` bepaalt de looplijn. In `content/referee_poses.lua` staan de houdingen en de momenten waarop de scheidsrechter fluit en zijn voet neerzet. `actors/footballer/discipline.lua` bepaalt de looproutes en reacties van spelers. `content/card_reactions.lua` bevat de animaties voor geel, rood, protest en struikelen. | 2071A, 20926, 214DA, 2157A, 1ACA2/1AF34, 24448 |
| Wie viert een doelpunt, met wie en hoe lang? | `rules/celebration.lua` kiest de viering en de reacties van beide coaches. In `content/goal_routines.lua` staan de rollen en camera per viering. `game/goal_actors.lua` verdeelt de rollen. `actors/celebration/lead.lua` voert de route van de maker uit. `actors/celebration/duet.lua` coördineert de partner en de ontmoeting. In `content/celebrations.lua` staan de houdingen, sprongen, handattributen en het aantal rondes. De beweging terug naar de aftrap begint zodra de laatste clip afloopt. | 247B6, 248AC, 24B28, 24DDE, 2505C |
| Wanneer wordt er na een doelpunt afgetrapt? | De wedstrijd-FSM in `game/goal_sequence.lua` wacht op de afronding van het schot, de viering, de terugkeer van de maker en de opstelling. De spelerrollen bepalen of er een langere toegift is, onafhankelijk van het gekozen muziekbestand. `video/goal_camera.lua` volgt de viering en beweegt in 64 stappen terug naar de middenstip. `game/goal_restart.lua` bewaakt de volgorde van veldspelers, bal en wedstrijd. | 16E4E, 17176, 1724C, 1729A, 25554 |
| Wie heeft de bal? | `services/possession.lua` beslist over een gewone balovername in veldslotvolgorde. Een losse onderschepping, een gevangen schot en een toewijzing bij een spelhervatting schrijven verschillende bal- en historiebits. De bal mag na het veldslot een vangactie aan de keeper doorgeven, maar speelt zijn volgende beurt niet vooruit. | 7A8A, 7B90, 81EA, 8578, 12002 |

`actors/footballer/footballer.lua` bezit de beurt van de veldspeler: eerst de lopende actie hervatten, dan pas een nieuwe opdracht van speler of AI. `game/match.lua` blijft de wedstrijdklok en de oorspronkelijke volgorde van de 22 spelers, officials en bal bepalen. `match.teams[side].goalkeeper` en het elfde veldslot van dat team verwijzen naar **hetzelfde object**. Het beeld leest de ingediende houdingen; tekenen mag de spelers niet bewegen. De huidige teamkeuze bepaalt de keeperstatistieken ook bij later bijbetalen.

### Twee voorbeelden voor een parodie

* Verander bij `east.throw.paired` in `content/grapples.lua` alleen de eerste `hold=5` in `hold=12`. De werper én zijn tegenstander houden die houding dan zeven ticks langer vast. Bij stock laten ze op tick 15 los; na die wijziging op tick 22. De westelijke greep hoeft niet mee te veranderen.
* Een ander beeld voor het raakmoment van een kopbal? Verander de `pose` van de kopbalcel met `kick=true`. Een ánder raakmoment? Verplaats `kick=true` naar de bedoelde cel. Dit zijn verschillende ontwerpbeslissingen. De bal krijgt nog steeds zijn snelheid van de kicklogica; het beeld speelt geen baltrace af.

Duren zijn gameticks, geen displayframes. Richting, woordoverflow, oorspronkelijke kastrandomness en het nummer van de eerste composite in de atlas blijven van belang. `action_timing.lua` gebruikt kleine afzonderlijke, alleen-lezen reeksen; een nul sluit één reeks af. De meerledige houdingen zijn gedeelde inhoud, niet opnieuw aangemaakte tabellen per beurt. De balspin is de enige beeldlookup uit het voormalige `ic_animation.bin` die de extractor nog schrijft (`ic_ball_spin.bin`). Pas dus niet een samengestelde binaire animatieblob aan om een speler langer te laten liggen.

## Grens van deze omzetting

Dit maakt niet iedere oorspronkelijke routine ineens auteurscode. Met name delen van de positiekeuze van de AI, de individuele doelpuntvieringen, coaches en eindfilms en de muziek-/spraaksequencers hebben nog hun specifieke ROM-tabellen en compacte toestanden. Hun referentiedocumenten onder deze map blijven geldig voor de gemeten bronstand; oude bestandsnamen verwijzen naar die meting. Er is geen nieuwe frameworklaag omheen gelegd.

Als structuurreferentie zijn [de beurt van een speler in Google Research Football](https://github.com/google-research/football/blob/master/third_party/gfootball_engine/src/onthepitch/player/player.cpp#L272-L306), [de eigenaar van de ploegopstelling](https://github.com/google-research/football/blob/master/third_party/gfootball_engine/src/onthepitch/team.cpp#L70-L94) en [DOOMs afzonderlijk benoemde houdingen en acties](https://github.com/id-Software/DOOM/blob/master/linuxdoom-1.10/info.c#L280-L287) bekeken, naast de spelers van Pietious en Nemesis S in deze repository. Ze bepalen niet de voetbalregels: daarvoor blijft de World-ROM de referentie.

## Hoe is gedragsbehoud gecontroleerd?

De [meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-07-leesbare-spelcode-meting.json) onderscheidt drie verschillende proeven:

- **Pas één regel aan.** In een aparte testcart is de eerste oostelijke greephouding zeven ticks verlengd. De ongewijzigde referentietest werd alleen voor oost rood. Met tick 22 als nieuwe verwachting slaagden alle acht contactproeven, inclusief vlucht, landing en de ongewijzigde westelijke worp. De spelcart heeft nog steeds de oorspronkelijke duur.
- **Speel zeven wedstrijden met dezelfde knoppen op dezelfde gameticks.** Van munt tot terugkeer naar de titel waren alle 85.819 knopmaskers en alle 85.819 lopende controlesommen gelijk vóór en na de omzetting. Na elke voltooide tick tellen wedstrijdklok, fase, toevalswoord, balpositie en -vlaggen, stand, en voor alle 22 spelers positie op het veld, kijkrichting en drie beeldlagen mee. De finale van díe route eindigde 3–0. Dit is een vergelijking met de voorgaande BLua32-cart, niet 85.819 nieuwe MAME-metingen en niet een vergelijking van alle geluidssamples. De stock-cart slaagt daarnaast voor alle 138 bestaande en toegevoegde gastcases in 38 suites.
- **Speel de release via de fysieke knoppen van de Libretro-host.** In de kaarten/vrije-trappen-, tweespeler-, Hyper-schot/keeper- en strafschoppenroutes zijn respectievelijk 25, 6, 21 en 2 schermafbeeldingen bytegelijk aan vóór de omzetting. De *historische* bekeropname op hostframenummers is niet volledig beeldgelijk: in ronde vier kwam dezelfde korte X-puls bij de invoer van de wedstrijd één tick eerder binnen. De bestanden met die oorspronkelijke invoer zijn niet vervangen. De [nieuwe opname](../replays/leesbare-spelcode-beker-input.json.gz) speelt de release vanaf één munt door alle zeven wedstrijden (finale 5–0), het oorspronkelijke YOU ARE SUPER HERO-scherm, de aftiteling en terug naar het titelscherm. Zij bevat alleen knoppen en opnameverzoeken, geen stand, zaad of spelerposities.

Het [offline tick-replayprogramma](../tools/replay_cup_ticks.lua) neemt alleen de [vastgelegde knoppen](../replays/beker-spelticks.bin.gz) als invoer. Het stapt via `world.update()` door zeven wedstrijden. De VS winnen achtereenvolgens met 5–0, 4–0, 1–0, 2–0, 1–0, 4–0 en 3–0. De proef controleert per ronde ook de tegenstander, en na afloop de titel en de terugkeer zonder krediet. De oudere controlesommen hierboven zijn geen testvoorwaarde.

### De speltickproef herhalen

Vanuit de repo-root met gegenereerde `2026`-resources en een gebouwde WSL-host/core.
De rompacker krijgt de alternatieve ingang en het uitgepakte knopbestand in
het geheugen, zonder tweede cartmap of kopie van de resources. Alleen de
normale release en de proef-ROM in `dist/` worden gebouwd. De host leest
een loos event uit een geheugenbestand voor ongepaceerde uitvoering.

```bash
set -eo pipefail
npm run build:cart -- carts/2026
npm run test:exec -- node --import tsx - <<'JS'
const {readFileSync:read}=require('fs'), {gunzipSync}=require('zlib'), {resolve}=require('path');
const {prepareRomInputs,RomInputFile}=require('./scripts/rompacker/build_inputs.ts'),{compileCart}=require('./scripts/rompacker/compile.ts'),{collectCartSourceFiles}=require('./scripts/rompacker/cart_source_files.ts');
(async()=>{
const projectRoot='carts/2026',sourceFiles=collectCartSourceFiles([projectRoot]).filter(x=>!x.endsWith('_assert.lua')),allLibraryFiles=collectCartSourceFiles(['cartlib']);
const inputs=await prepareRomInputs([projectRoot+'/res'],[...sourceFiles,...allLibraryFiles],{kind:'filesystem'});
const tape=resolve(projectRoot+'/res/ic_test_buttons.bin'),main=resolve(projectRoot+'/cart.lua');
inputs.resourceFiles.push(tape);inputs.resourceFiles.sort()
inputs.files.set(tape,new RomInputFile(tape,gunzipSync(read(projectRoot+'/dev/replays/beker-spelticks.bin.gz')),0));
inputs.files.set(main,new RomInputFile(main,read(projectRoot+'/dev/tools/replay_cup_ticks.lua'),0));
const {captureLuaLibraries,indexLuaLibraryFiles}=require('./scripts/rompacker/lua_inputs.ts')
const modules=indexLuaLibraryFiles(allLibraryFiles,process.cwd())
const libraries=captureLuaLibraries(sourceFiles,{modules,scenarios:[],testRoots:[]},file=>inputs.files.get(resolve(file)))
await compileCart({inputs:{...inputs,libraries},sourceFiles,scenarioSourceFiles:[],recipe:{debug:false,optLevel:3,projectRoot}},'dist','ictickprobe',read("dist/system/bmsx-bios.rom"),()=>{});
})();
JS
npm run test:exec -- python - <<'PY' 2>&1 | grep 'CUP TICK REPLAY OK'
import os,json
f=os.memfd_create('host',0)
events=[{"frame":24999,"event":{"type":"button","deviceId":"keyboard:0","code":"KeyX","down":False}}]
os.write(f,json.dumps(events).encode())
os.environ.update(SDL_VIDEODRIVER='dummy',SDL_RENDER_DRIVER='software')
os.execv('build-libretro-host-wsl/bmsx_libretro_host',('bmsx_libretro_host --core build-libretro-wsl/libretro_bmsx.so dist/ictickprobe.rom --backend software --video sdl --hidden-window --system-dir dist/system --no-audio --rewind off --max-frames 25000 --timing-report --input-timeline /proc/self/fd/'+str(f)).split())
PY
```

De gemeten ROM groeide met circa 15 KiB; de twee houdingen van een greep, hun tijden en de keeperstrips worden één keer gedeeld, niet elke veldtick gekopieerd. In twee ongepaceerde WSL-softwaremetingen van dezelfde 1.446 hostframes rond de eerste kaarten bleef de nieuwe cart voor iedere aanroep binnen de displayperiode. Zie de meetstaat voor gemiddelde, p99 en maximum van beide ROMs. Dit is geen Mini-, browser- of audiolatencymeting.

## Aanvullende eigenaarsaudit

- **Bal — actor.** `actors/ball/ball.lua` bezit positie, snelheid, zwaartekracht, stuiteren, spin, meelopen met de voet en loskomen. `match.ball` is de enige speelbal. De wedstrijd (of de actieve scène) plant de beurt; `services/possession.lua` bepaalt wie hem kan opeisen en houdt de bezitsgeschiedenis bij. `game/goal_line.lua` beslist over de lijnen; de bal kent geen score. [Google Research Football](https://github.com/google-research/football/blob/master/third_party/gfootball_engine/src/onthepitch/ball.cpp) is een structuurreferentie: `Ball::Process` bezit beweging, terwijl teambezit daarvan gescheiden blijft.
- **Doelnet — WorldObject.** `actors/goal_net.lua` bezit contact en terugslag. `content/net_deformation.lua` koppelt poses, duur en verschuiving aan vier inslagsterktes.
- **Bank en achterlijn.** De coach en wisselspeler hebben eigen prefabs en toestanden in `actors/bench.lua`. Pas hun bewegingen aan in `content/sideline.lua`; de afzonderlijke close-ups staan in `content/coach_reactions.lua`. De medewerkers achter het doel gebruiken dezelfde animatiebank. Hun reacties en balcontact staan in `actors/attendant.lua`, hun projectie en beurtvolgorde in `game/goal_line.lua`.
- **Viering en spelhervatting — acteurs hergebruiken.** `game/goal_actors.lua` animeert bestaande spelers; `game/set_piece_actor.lua` selecteert een nemer én voert bewegen en richten uit. Laat de scène de volgorde en selectie houden en geef de uitvoerende voetballer de beweging. Voor de eindfilms gebruikt `actors/celebration/finale.lua` dezelfde spelers en keepers, zonder tweede veldselectie.
- **Geen veldactors:** kabinet, beker, stand en regels blijven regie/speltoestand. Camera, publiek en de meeste velddeeltjes zijn presentatie of een effectpool. Audio heeft een eigen tijdsbasis. Een eigen bestand of animatie is op zichzelf geen reden voor een WorldObject.
