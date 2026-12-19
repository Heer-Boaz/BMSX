# Beelden van 2026 bewerken

De PNG's onder [res/img](../res/img/) zijn de bronbestanden. Bewerk bijvoorbeeld
[de eerste aanvoerder](../res/img/captains/0/captain_0_preview@palette8@atlas=members.png)
in een editor met geïndexeerde kleuren. Sla op als **geïndexeerde PNG**, met
dezelfde bestandsnaam. Bouw vanuit de reporoot:

```sh
npm run build:cart -- carts/2026
```

Dit is ook de werkwijze voor een compleet nieuwe tekening. Er is geen
vervangingslijst, aparte importopdracht of tweede versie van het beeld.
De PNG's zijn bronmateriaal, geen buildoutput. Controleer met `git status`
welke tekeningen je toevoegt of wijzigt. De eenmalige export bevat afbeeldingen
uit de originele ROM; bepaal vóór publicatie welke je mag delen.

## Welke afbeelding?

| Map in res/img | Inhoud | Ontwerpkader |
|---|---|---|
| `captains/0` t/m `captains/7` | `icon`, `preview`, `chosen` bij de keuze | 32×48, 64×96, 64×96 |
| dezelfde map | `idle`, `knockdown_0..2`, `hit_0..2` op het scorebord | 48×32 |
| dezelfde map | `win_0..2`, `loss_0..2` op de uitslagkaart | 48×32 |
| `coaches/0` t/m `coaches/2` | `kickoff`, `goal`, `two_down`, `concede`, `disappointed` | 80×80 |
| dezelfde map | `celebrate_0..2` | 80×112, 112×80 of 80×128 per trainer |
| `referee` | `wait_0..1`, `refused_0..3`, `accepted_0..1`, daarnaast de continue-tekst | portret 128×96 |
| `title` | patroon, logo, speler, jaartal, uitgever en tekstregels | patroon 96×32, logo 320×80 |
| `menu` | startteksten, credits, cijfers, selectiekoppen en bewegende achtergrond | achtergrondstrook 512×32 |
| `selection` | cursors, 1P/2P, vonken, aftellen, teksten voor de tweede speler en de loting | keuzevak 32×48, vlagcursor 48×32, vonk 32×32 |
| `selection/teams/0` t/m `selection/teams/39` | vlag en korte landnaam, gedeeld door de landenkeuze en de bekerloting | vlag 32×32, naam 32×8 |
| `result` | achtergronden: `opening` voor ronde 1 en 5, `round` voor de andere rondes | 320×224 |
| [finish](../res/img/finish/) | `result_player_1` t/m `4`: de grote voorgrondfiguren per ronde | 208×208, 240×224, 208×224, 144×224 |
| `finish` en `finish/scores` | spelersmarkeringen, SCORE/FOUL, TOTAL en de twee cijferreeksen | cijfers 16×16 en 16×32 |
| `finish` en `finish/watch` | PK/NORMAL, keuzerand, stopwatch en cijfers per kolom | keuze 96×16, klok 64×64 |
| `finish` | kampioenstekst, stadion en GAME OVER | 256×192, 320×224 en 288×48 |
| [announcements](../res/img/announcements/) | rondetitels, spelhervattingen, kaarten, hattricks, speciale schoten en strafschoppen | meestal 48 hoog |
| `announcements/score` | grote tussenstand en scheidingsteken | 64×80 |
| [hud](../res/img/hud/) | score, klok, spelerkaders, munten, letterblad en de inzoomende GOAL | score 32×48, klok 16×16, GOAL 240×96 |
| `hud/flags/0` t/m `hud/flags/39` | drie wapperende vlaggen per team | 48×16 per beeld |
| [shootout](../res/img/shootout/) | krachtmeter, spelerslabels, schiet- en keepershulp, pogingenbord | meter 32×144, vulling 16×112, bord 112×48 |
| [credits](../res/img/credits/) | aftiteling: koppen, namenblokken en uitgeverslogo | kop 256×32, namen 320 breed, logo 112×32 |

De portretkaders staan in [selection.lua](../video/selection.lua),
[scoreboard.lua](../video/scoreboard.lua), [full_time.lua](../video/full_time.lua)
en [illustrations.lua](../video/illustrations.lua). De cart schaalt de tekening
naar het kader. Een aanvoerder van 128×192 past dus in 64×96. Bij een afwijkende
verhouding wordt de afbeelding uitgerekt: gebruik transparante marges als je dat
niet wilt. De rechter speler gebruikt dezelfde bron gespiegeld. Houd de twee
scrollpatronen op hun aangegeven afmetingen: de bewegingsprogramma's bemonsteren
die stroken. De achtergrond van de uitslagkaart is één afbeelding, ook tijdens
het onthullen per band.

Voor de uitslag van ronde 1 en 5 bewerk je bijvoorbeeld
[de voorgrondfiguur](../res/img/finish/result_player_1@palette8@atlas=figure_1.png).
De figuur schuift als geheel voor de achtergrond. De combinatie van ronde en
figuur en de kaders staan in [video/result_card.lua](../video/result_card.lua).
De gedeelde [Timelines van de uitslag](../content/result_card.lua) bepalen
het onthullen, de beweging van de figuur en de scorepanelen, en de intrede
van de kampioenstekst. De tweede speler krijgt dezelfde beweging, iets later.

Een tekst die als geheel beweegt, zoals de gele kaart met twee regels, is
één PNG. De woorden van een speciaal schot bewegen los en zijn dus aparte
bestanden. Zie [content/announcements.lua](../content/announcements.lua)
voor de kaders van de spelmeldingen. De inzoomende
[GOAL op het veld](../res/img/hud/hud_goal@palette8@atlas=goal_zoom.png)
is een andere tekening dan `announce_goal` bij strafschoppen. Bij de krachtmeter
schuift `pk_power` van onderen in beeld. Je tekent dus één volle balk, niet
een reeks afzonderlijke standen.

Voor de aftiteling kun je bijvoorbeeld [de kop voor geluid](../res/img/credits/credit_sound@palette8@atlas=staff_headings_0.png)
en [de namen eronder](../res/img/credits/credit_sound_names@palette8@atlas=staff_sound_names.png)
afzonderlijk vervangen. Een namenblok is één PNG, ook als het meerdere regels
heeft. In [content/credits.lua](../content/credits.lua) bepaalt `section` welke
blokken bij een kop horen. Per blok zijn `y` en `h` de bovenkant en hoogte
op het scherm, `hold` de duur in spelticks en `gap` een eventuele pauze
vóór het blok. De eindfilm en muziek hebben een eigen looptijd; bij langere
teksten moet je daar dus ook rekening mee houden.

Voor de landenkeuze: [vlag en naam van team 19](../res/img/selection/teams/19/)
worden ook in de loting gebruikt. Het teamnummer is de sleutel, niet de
tekst op de afbeelding. In [content/selection.lua](../content/selection.lua)
staan de bijbehorende beeldnamen en de cursors voor één en twee spelers.

## Palet en teamkleuren

`captain_0_chosen@palette8@atlas=members.png` betekent:

- `captain_0_chosen` is de beeldnaam in [content/portraits.lua](../content/portraits.lua).
- `@palette8` behoudt de PNG-indices, ook bij identieke RGB-kleuren.
  PNG met 1, 2, 4 of 8 bits per index is bruikbaar. De GPU gebruikt 8 bits
  per pixel en BGR555. Transparantie is binair: alfa 0 is transparant.
- `@atlas=members` bundelt afbeeldingen die tegelijk in videogeheugen nodig
  zijn. Alle beelden in deze atlas gebruiken `@palette8`. Ze mogen verschillende
  paletten hebben. Gelijke hardwarepaletten delen een rij.

Gebruik index 0 voor transparantie. **Laat de editor het palet niet sorteren
of ontdubbelen.** Bij een dynamisch palet is de index de opdracht, niet de
kleur in de editor:

- Het icoon en de voorvertoning gebruiken het PNG-palet. De gekozen aanvoerder,
  de HUD en de uitslag gebruiken de kleuren van de betreffende speler:
  1–15 gezicht en haar, 16–24 verloop, 25–31 tenue.
- Trainer: 1–31 uit het team- en fadepalet. Elk land kiest een van drie
  tekeningen. De PNG toont een voorbeeldteam.
- De menustrook gebruikt 1–15 uit het per beeldlijn geschakelde palet.
- De vlaggen gebruiken hun eigen PNG-palet tot de speler bevestigt. Tijdens
  het donker worden schakelt het menu voor indices 1–31 naar de gedeelde
  vlagkleuren. Behoud dus de volgorde van de kleuren. De bewegende vlaggen
  op het scorebord zijn [drie andere tekeningen](../res/img/hud/flags/19/)
  met hun eigen PNG-paletten.
- `hud_font` is een vast letterblad van 160×32, met twintig kolommen van
  8×8. Houd de indeling en indices 0–15 vast. De statistieken gebruiken
  het PNG-palet, de spelersnaam gebruikt dezelfde letters in wit.
- De overige afbeeldingen, inclusief de scheidsrechter, gebruiken hun eigen
  PNG-palet. Bij deze beelden kun je ook de kleuren direct in de PNG veranderen.

Een groter bestand kost ruimte in de atlas, ook als het schermkader klein
blijft. De hele atlas moet tegelijk in het videogeheugen passen. Gebruik
voor een grote, incidenteel getoonde tekening desgewenst een eigen atlas:
verander alleen het deel na `@atlas=`, niet de beeldnaam. Houd animaties
bij elkaar en zet niet alle schermen in één atlas. De zeven rondetitels
hebben ieder een eigen atlas: er is steeds maar één titel nodig naast het veld.
Pas voor de timing de gedeelde Timelines aan:
[aanvoerders](../content/captain_reactions.lua), [trainers](../content/coach_reactions.lua)
en [scheidsrechter](../content/continue_referee.lua).

## Alleen als de originele PNG-bronnen ontbreken

Bestaat `res/img` al, sla deze stap dan over. De eenmalige extractie uit eigen
bronmateriaal staat los van de rombuilder. Gebruik bij een volledige installatie
`prepare_cart.py` met `--export-images`. Zijn audio en speldata al aanwezig,
dan volstaat met de project-Python en de eigen World-ROM:

```sh
uv pip install --python "$PY" -e tools/arcade pillow
"$PY" carts/2026/dev/tools/prepare_cart.py "$ROMS/intcup94.zip" --art-only --export-images
```

De export maakt een **nieuwe** map `res/img` en overschrijft geen bestaande
map. De oude bestanden `ic_faces.bin`, `ic_goal.bin`, `ic_flags.bin` en
`ic_staff.bin` zijn niet meer in gebruik. De speler- en veldsprites, de andere
opgebouwde spelgegevens en audio staan nog in `dev/generated`. Voor het
bewerken van de PNG's hoef je die niet opnieuw te maken.
