# Na een redding gaat de wedstrijd verder

De Amerikaanse keeper kan de bal vastpakken, draaien en op een actie van 1P
wachten. **B / C** gooit, **A / X** trapt uit; met de richting erbij kun je
mikken. Zonder knop volgt een uittrap. De Franse keeper kiest zelf. De camera
blijft op het veld, de veldspelers kiezen opnieuw positie en de wedstrijd
loopt door zonder Start. Dit is rechtstreeks BLua32, geen opgeslagen
redding, afgespeelde trace of tweede aftrap.

## Wat uit 2.2O komt

| MC68020, wereldversie | Eigenaar in de cartridge | Wat er gebeurt |
|---|---|---|
| `81ea..8210`, `7b90`, `11fba..12040` | `match.possession`, `keeper_save.lua`, `ball.lua` | Twee ingangen: de **baltaak** kent de bal toe aan een bereikbare keeper en voltooit nog zijn stap; bij een **sprong** stopt de keeper de baltaak op de aanraking zelf. De bewaarde fracties van X/Y/Z zijn bij het wekken nog aanwezig. |
| `1217e..124de`, `135c6..13624` | `keeper_service.lua`, `keeper_motion.lua`, `keeper_pose.lua` | Hoog opvangen met uitglijden, laag opscheppen, landen met bal, draaien naar het veld. De draai werkt op het oorspronkelijke woord: de Franse keeper publiceert kort `0100`, niet `00`. |
| `11d04`, `12374`, `12472`, `1298c`, `2f7a` | `keeper_pose.lua`, `keeper.publish`, `video/pitch.lua` | De oorspronkelijke tabelbyte bepaalt voor/achter/weg voor de handbal. Draaien kan vier composieten hebben, waarvan de bal op eigen diepte ligt. Losse bal en gehouden bal worden niet dubbel getekend. |
| `124de..12726`, `12854..12a34`, `852a`, `846a` | `keeper_service.lua`, `kick.lua`, `ball.lua` | Twee wachtprogramma’s: de bal in de handen houden of in de wereld op de grond laten stuiten en terugpakken. Knop uit de vorige commandobyte, richting uit de actuele. Een uittrap laat de bal eerst vallen: het is geen handworp met een grotere snelheid. |
| `2f0dc`, `2f1d2`, `173ac/1780a → 13640`, `17a6c` | `formation.lua`, `field_task.lua`, `relations.lua`, `match.lua` | De twintig veldspelers kiezen bestemmingen uit eigen rol, ploeg, stopplaats en toevalswoord, en lopen er met hun fractionele bewegingsregisters naartoe. Een lopende reactie mag later aansluiten. |
| `16bb4..16e1a` | `video/camera.lua` | Volg de keeper tijdens bezit en verschuif naar het veld bij de hervatting. De hoogte van een bal in de hand is niet de X/Y van een dribbelende speler. |

**Opslag.** `prepare_cart.py` leest de originele bytes voor richting en
laagvolgorde rechtstreeks uit het hoofdprogramma. De nieuwe tabel is 130
bytes. De 170 extra geadresseerde composieten delen tegelpixels; alle
22.421 unieke 16×16 pentegels staan in ROM, niet tegelijk in VRAM. De
bestaande cache blijft 1.024 tegels / 256 KiB. Per beeld sorteert de
renderer maximaal één extra diepte-item voor de handbal. Geen grote
previewatlas of nieuwe framebuffer. Een tweede generatie uit dezelfde
ROM is voor alle zeven bestanden bytegelijk; kosten, hashes en tests
staan in de [meetstaat](https://github.com/Heer-Boaz/BMSX/blob/39745211a14c33091defa13b48068daf427c4817/carts/intcup94/_ignore/plans/2026-12-05-uitworp-meting.json).

## Welke vergelijking wat bewijst

De MAME-[F3-driver](https://github.com/mamedev/mame/blob/master/src/mame/taito/taito_f3.cpp)
is de bron voor de 2.2O-set en de ROM-banen. De
[debugger](https://github.com/mamedev/mame/blob/master/src/emu/debug/debugcpu.cpp)
observeert op de instructiegrens. `KEEP` leest de oorspronkelijke registers
bij publicatie, `DRAW` de werkelijk aangeboden composieten, `BALL` de
publicatie van de wakker geworden baltaak. Een ontbrekende `BALL` is dus niet
een verloren meting of drie coördinaten die nul worden.

| Originele route (ticks hex) | Bal ontvangen / sprong | Uitvoering van de beslissing | Weer gewoon spel |
|---|---:|---|---:|
| VS, hoge bal, B recht of B omhoog | `e21` | `e82` worp, `e96` los | `ea8` |
| Dezelfde hoge bal, A omlaag | `e21` | `e82` aanloop, `e86` laten vallen, `e9e` schoppen | `ebe` |
| Dezelfde hoge bal, geen knop | `e21` | `f59` aanloop, `f5d` laten vallen, `f75` schoppen | `f95` |
| VS, lage bal, geen knop | `19c4` | stuiten tijdens wachten; `1afb` aanloop, `1aff` laten vallen, `1b17` schoppen; terug de rechthoek in lopen | `1b41` |
| VS, Franse volley; gecontroleerde vangproef | schot `c51`, vangt op `c63` | landen, `cd5` worp, `ce9` los | `cfb` |
| Frankrijk vangt een Amerikaans schot | `e07` | CPU wacht, kiest op `ecb` een worp, `edf` los | `ef1` |

- Zes van de zeven opnamen gebruiken vanaf koude start alleen munt, Start en
  knoppen. Alleen de **sprongproef** schrijft één voorafgaand toevalswoord
  (`3` op `11ff8` bij `c63`). De natuurlijke uitkomst van datzelfde schot is
  de eerder vergeleken **parering**. Er wordt geen uitkomst, pose, snelheid
  of vervolgpositie in de spelcode gezet.
- In de gastvergelijking komen alleen de ingangsregisters en controllerinvoer
  uit de opname. Twee lange wachtroutes krijgen ook het eerste gedeelde
  toevalswoord en de momenten van respectievelijk 6 en 18 trekkingen door
  **andere** taken. De keeper berekent al zijn eigen beslissingen. Bij de
  lage vangbal is zijn live loopsnelheid 24 in plaats van 23: Frankrijk heeft
  daar al gescoord. Dit is geen bewijs voor een geïntegreerde scoreberekening.
- De oorspronkelijke meting vergeleek 1.577 scenarioticks, **inclusief** gedeelde aanlopen:
  keeper-XYZ, richtingswoord, stilstand, scroll X/Y, aantal/identiteit van
  de aangeboden lagen, bal-XYZ, verticale snelheid, richting, grondsnelheid,
  vlaggen en wel/niet geschorste baltaak. De gasttest controleert nu de
  vangbal, het moment van uitgooien of uittrappen uit de tabel, de richting
  en snelheid van de bal en het loslaten door de keeper. De laag- en
  cameracontrolesommen van de analyse zijn geen testvoorwaarde.
- Apart: 20 door BLua32 berekende opstellingsdoelen, 1.137 bewegingsstappen en
  19 aankomsten exact vergeleken (de twintigste loopt nog bij de hervatting).
  De twee volledige gastintegraties beginnen zonder invoerfixture: echte
  knoppen veroorzaken de aanval, de vangbal en de hervatting, ook voor de CPU.
- In de **native** Libretro-core met de WSL-host zijn onder meer gericht
  uitgooien, de automatische Amerikaanse uittrap, de automatische **Franse
  uittrap** en doelpunten op beide doelen bekeken. De Franse uittrap in deze
  speelroute hoeft niet gelijk te zijn aan de worp in de afzonderlijke
  MAME-route. Geen claim van een volledig gelijke wedstrijd na de eerder
  bewezen onderschepping op `b42`.

## Opnieuw uitvoeren

Met een eigen legale `intcup94.zip`, de actuele BMSX-checkout en MAME:

```sh
python3 carts/2026/dev/tools/prepare_cart.py "$ROMS/intcup94.zip"
npm run build:cart -- carts/2026
npm run build:cart -- carts/2026 --debug
for s in distribution service regroup keeper attack opposition restart duel flight reaction boot kickoff; do
  npm run test:exec -- node dist/host_headless_tooling.debug.js --debug \
    --test "carts/2026/tests/${s}_assert.lua" 2026 || exit 1
done
# Gebruik een NIEUWE lokale uitvoermap per opname. Voor de Franse vangbal:
O="$PWD/.bmsx/intcup94/nieuwe-franse-keeper"
npm run test:exec -- python3 carts/2026/dev/tools/capture_match.py \
  --mame "$MAME" --rom-dir "$ROMS" --route flank --trace-service france --out "$O"
python3 carts/2026/dev/tools/service_digests.py "$O"
```

De andere opnamen gebruiken `--route right --trace-service high|low|air`
en de handelingen hierboven met `--service-release throw|kick|timeout` en
`--service-aim neutral|up|down`. De hoge, rechte worp levert ook de
opstellingsvergelijking. Voor de native controle: gebruik de software-host
[zoals bij de onderschepping](onderschepping.md) met
`throw_frames.json`, `punt_frames.json`, `france_punt_frames.json`,
`stoppage_frames.json`, `opposition_frames.json`, `duel_frames.json` of
`kickoff_frames.json`. Neem originele beelden, RAM-dumps of speelbare ROMs
niet in Git op.

## Vervolg vanaf deze uitworpmeting: het doelpunt

**Bijgewerkt:** [Doelpunten, de twee coachreacties en de volgende aftrap](doelpunt.md) bevat de inmiddels uitgevoerde vergelijking en de huidige hervatinstructies. Hieronder staat het uitgangspunt van de eerdere meting.

Er is nu een **afzonderlijke koude 2.2O-opname** van de eerste Franse goal én
de originele coachreacties. Reproduceer met `--route right --trace-goal`
in het bovenstaande MAME-commando. Alleen de fysieke inputs uit de oude
rechterroute worden bediend; de 4.051 gemeenschappelijke `frames.csv`-rijen
zijn identiek aan de langere opname van de lage vangbal.

1. Op tick `13b8` (MAME-frame 5284) scoort speler `410468` bij het
   positieve doel. `7dbe → 7dcc → 1ac50` geeft stopreden **3** uit;
   `1ac92` springt werkelijk naar **`16e28`**. Dat is het startpunt voor
   de doelpunttaak, niet de type-4-keeper of een volledige matchreset.
2. De originele beelden laten op frame **5344** het grote GOAL zien, op
   **5374/5404** twee afzonderlijke coachportretten onderin, op **5494** de
   stand **0–1**, daarna de vierende spelers. Die portretten zijn niet de
   twee acteurs naast het veld. De probe bewaart ook sprite-aanroepen op
   vier tijdstippen, maar identificeert nog niet de producent van de
   coachportretten. Koppel die eerst aan hun eigen script/graphics in
   `intcup94`; vervang ze niet door een Power Goal-scène.
3. De bal wordt weer in het midden gezet op `16b0`; de goalvlag is weg
   op `16c2`. `17a6c` hervat op **`17b1`**. Op **`17b2`** is de VS in
   balbezit (`40f568`, vlaggen `8000`); op `17ea` verovert Frankrijk de
   bal. Zo zijn score, selectie, camerahervatting en het eerste balcontact
   na de goal onafhankelijk te toetsen. Nu wacht de BMSX-cart hier nog op
   Start, net als bij uitballen. Start is geen originele vervolgtaak.
4. Ook het eerdere algemene wedstrijdverschil direct na `b42` is nog open.
   Controleer bij de keeper de wachtticks vóór een sprong (`11cec`) en
   contact met bijzondere schoten onafhankelijk; zeven hervattingen zijn
   geen bewijs voor iedere combinatietak. Oorspronkelijke inworpen,
   hoek-/doelschoppen, klok en stand, overige tegenstanders/toernooi,
   eindscène, geluidseffecten, stemmen en muziek horen bij de uiteindelijke
   cartridge; ze zijn niet geleverd met dit meetpunt.
