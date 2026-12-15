# Balvrijgave naar een doelafstand

`logic/recovered_ball_launch.c` reconstrueert de oorspronkelijke routines
`0x2b01e` (trap), `0x2b0f0` (worp met beginhoogtecorrectie) en `0x30460`
(doelrichting/-afstand voor een hervatting). Ze worden gebruikt door de
keepervervolgen en de aftrap. De code gebruikt de oorspronkelijke Q14-/Q15-
tabellen, woordbreedtes en afronding; er is geen trigonometrieduplicaat in de host.

## Contract

| Routine | Invoer | Gevolg |
|---|---|---|
| `powergoal_kick_to_distance` | RAM, actor, hoek, afstand, snelheid, Q14-tabel | Bezit loslaten, curve wissen, doelpositie/looptijd berekenen, horizontale en verticale balsnelheid plaatsen |
| `powergoal_throw_to_distance` | Dezelfde invoer | Bezit loslaten, beginhoogte in de verticale impuls verwerken en een bestaande curve in de doelpositie behouden |
| `powergoal_release_target` | RAM, actor, programma-ROM, Q15-tabel | Oorspronkelijke state-/team-/randomkeuze naar hoek en afstand; geen RAM-mutaties |

De twee launchfuncties geven nul bij een normale return. Een ongeldige deling
geeft het exacte oorspronkelijke foutadres terug, met alle RAM-mutaties van
vóór die instructie behouden. Dit is een expliciete C-grens voor de CPU-exceptie;
de host mag zo'n fout niet als een succesvolle hervatting behandelen.

Geluid, taakvrijgave en het wissen van matchstate 5 staan in de keepercaller.
De launchfuncties zelf vragen geen geluid aan. Dezelfde balimpuls kan daardoor
ook vanuit de afzonderlijke aftrapcaller worden gebruikt.

## Oorspronkelijke rekenregels

De gewone looptijd is `unsigned16(afstand) / unsigned16(snelheid)`. De verticale
basisimpuls is deze looptijd maal `0xe000`, met 32-bit wrap. De worp telt daar
de gesigneerde deling van de negatieve beginhoogte, verschoven met 16 bits,
door de gesigneerde looptijd bij op. De combinatie van unsigned woorddeling
en signed lange deling blijft bewust behouden.

De oorspronkelijke lange deling kan bij `INT32_MIN / -1` overstromen. MAME
bevestigt dat het dividendregister dan behouden blijft; dit gedrag is in de
C-implementatie overgenomen. CPU-conditiecodes en overige registerclobbers
vallen buiten de publieke C-interface.

Bij een curve wordt de doelhoek aangepast met `looptijd >> 3`. Bij een negatieve
curve negeert de code uitsluitend de lage byte, net als de oorspronkelijke
`NEG.B`; de hoge byte blijft bestaan. De afstandscorrectie gebruikt een
arithmetische, gesigneerde shift. Juist zulke woord-/byteverschillen zijn in
de tests apart meegenomen.

De targetfunctie gebruikt matchstates 3, 4 en 5, teamrichting, subtype en de
bestaande randomwoorden. Haar fallback kiest een bestaande kandidaat uit de
teamlijst en gebruikt de al gereconstrueerde afstand-/richtingsfunctie.
Een geldige teamlijst is daarom een invoervoorwaarde. De routine verzint geen
ontvanger wanneer de omringende wedstrijdopstelling ontbreekt.

## Bewijs

[`validation.json`](../build/pwrgoal/ball-launch/validation.json) bevat
**6.387** begrensde vergelijkingen met de oorspronkelijke MC68020-code.
Vergeleken zijn alle 128 KiB Work RAM buiten 64 begrensde stackbytes en de
synthetische returnslot, de normale return-SP en de D0.w/D1.w-uitvoer van de
targetfunctie. Alle hoekbytes, flags, curvevarianten, gesigneerde randombytes,
statekeuzes en relevante afstand-/snelheid-/hoogtegrenzen zijn opgenomen.
Er zijn nul writes buiten de toegestane gebieden.

Van deze gevallen zijn 108 vergelijkingen expliciet **prefixcontroles** tot de
`DIVU.W` met nul als snelheid. Unicorn 2.1.4 veroorzaakt bij uitvoering van die
instructie zelf een host-SIGFPE. Het rapport claimt daarom geen uitgevoerde
CPU-exceptie voor die 108 gevallen. De 676 nul-looptijdgevallen bij de lange
deling bereiken wel het verwachte oorspronkelijke foutadres `0x2b12c`.

Er zijn daarnaast drie onafhankelijke MAME-controles:

| Capture | Wat is uitgevoerd | Resultaat |
|---|---|---|
| `ball-launch-kick-001` | Ongewijzigde echte aftrapcall `0x2b01e` → `0x107e6` | Alle RAM buiten de begrensde stack gelijk aan C |
| `ball-launch-throw-001` | Ongewijzigde echte call `0x2b0f0` → `0x320de` | Alle RAM buiten de begrensde stack gelijk aan C |
| `ball-launch-overflow-001` | Originele worpinstructies met expliciet ingestelde overflowinvoer | Het registerbehoud en alle RAM-effecten passen C |

De laatste capture is een synthetisch rekenrandgeval. D0, D1, D2 en balhoogte
zijn vóór de before-capture aangepast; de instructies zijn ongewijzigd.
De mutaties staan volledig in de receipt. Dit geval wordt niet als natuurlijke
spelsituatie of als extra Unicorn-geval geteld.

Opnieuw controleren, met de analyseafhankelijkheden geïnstalleerd:

```bash
python3 scripts/validate_ball_launch.py
```

De volledige keepercaller heeft eigen bewijs in [keeper.md](keeper.md).
De wedstrijdcontroller en aftrap hebben hun eigen contract in
[match.md](match.md). Een bewezen launchhelper bewijst op zichzelf geen
complete team-AI, taakplanner, camera of wedstrijdhervatting.
