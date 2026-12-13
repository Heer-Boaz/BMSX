# Doelpunt: oorspronkelijke taakvolgorde en echte gereedmeldingen

## Bewijs en afbakening

M13 bevat drie volledige, passieve opnamen van een oorspronkelijk doelpunt tot
de daadwerkelijke aftrapreturn. De ongewijzigde Power Goal-ROM draait in MAME.
De debugger legt registers, taakslots, yields, callbacks en enkele volledige
RAM-snapshots vast. Hij schrijft geen spel-RAM, ROM of CPU-registers.
`goal-order-001` gebruikt attractspel; `002` en `003` gebruiken de bewaarde
gewone coin/start/knopinvoer uit `mame/announcement_probe.lua`.

De [controle](../build/pwrgoal/goal-order/validation.json) herleest de logs,
vergelijkt ze met de geparste gebeurtenissen en controleert alle oorspronkelijke
bestands- en ROM-hashes. Hij controleert **99.539 gebeurtenissen** en
**2.543 volledige frames met taakvolgorde**. Dit voegt **nul** nieuwe
C-versus-MC68020-gevallen toe: het bewijst oorspronkelijke uitvoeringsvolgorde.
De routinevergelijkingen staan afzonderlijk bij
[doelpuntactors](goal-actor.md) en [keeperstate6/state10](keeper-state6.md).

| Opname | Gebeurtenissen | Volledige geordende frames | Begin → aftrapreturn |
|---|---:|---:|---|
| `captures/goal-order-001` | 35.265 | 899 | Framewoord 22537 → 23437 |
| `captures/goal-order-002` | 32.137 | 822 | Framewoord 2707 → 3530 |
| `captures/goal-order-003` | 32.137 | 822 | Framewoord 2707 → 3530 |

`003` is de primaire bron voor geregistreerde callbackadressen. Daar leest de
debugger bij `0xb7e` het daadwerkelijke stackargument `d@(sp+4)`. De eerdere
opnamen logden bij deze gebeurtenis alleen A0, het adres na de call; dat is geen
bewijs voor de callbackpointer. De originele scripts blijven per opname als
`capture-source.py` bewaard, inclusief dit verschil.

## De volledige natuurlijke keten

Onderstaande framewoorden horen bij opname `003`. Het zijn geen updateaantallen
van de nieuwe native oefening.

| Framewoord | Oorspronkelijke uitvoering | Betekenis |
|---:|---|---|
| 2707 | `0xca22` | De scoreprefix heeft score 0–1 en matchstate 2 geschreven. |
| 2738 | `0xf550`, `0x10344`, `0x10584` | De scorer en negentien andere veldspelers beginnen hun echte doelpuntcallback. |
| 3156 | `0xf670` → `0x1086e` → `0x10608` | De scorer vraagt de formatiecallbacks en begint zelf de terugkeer. |
| 3156–3157 | `0x10608` voor twintig veldspelers | Latere taakslots kunnen nog in hetzelfde frame draaien; eerdere slots pas het volgende frame. |
| 3347 | 21 aankomsten; resultwoord 0; `0xc92c` | De controller gaat pas verder nadat zowel formatie als resultaatpresentatie werkelijk gereed zijn. |
| 3490 | `0xc9aa` | De geregistreerde aftrapcallback wordt gevraagd. |
| 3491 | `0x10748` | De actor begint de oorspronkelijke aftrap. |
| 3530 | `0x14ba8` | De aftrap bereikt zijn echte reset; matchstate is 0, score blijft 0–1. |

De teller21 is al zichtbaar bij de wachtgebeurtenissen op3346; de controller
betreedt `0xc92c` op3347 met resultwoord0. De twintig veldspelers leveren
twintig aankomsten via `0x106b0`. De
scheidsrechter levert de eenentwintigste via `0x7172`. Alleen een teller op 21
zetten zou de oorspronkelijke beweging, animatie, draaiing en taakvolgorde
overslaan. De nieuwe C-modules verhogen de teller uitsluitend bij hun echte
aankomstinstructies.

## Registers en registraties zijn onderdeel van de logica

In de vastgelegde aanroepen krijgen alle negen medespelers bij `0x10344`
**D6 = 80** mee. De eerste actie-10-beslissing leest soms D6.b zonder het eerst
te overschrijven. De host bewaart daarom de daadwerkelijk bekende vorige
rendererwaarde. Het getal wordt niet als algemene beginwaarde voor elke taak
ingevuld. Gewone renderer `0x156f0` schrijft de relevante `MOVEQ #$50,D6`
vóór zijn cliptest; meerdere andere renderpaden behouden het register.
Latere doelpuntloophelpers laten een uit de animatiefase afgeleide D6 achter.

De geregistreerde oorspronkelijke adressen omvatten onder meer `0x168d6`
voor veldspelers, `0x1bedc` voor keepers, `0x70e0` voor de scheidsrechter,
`0xc636` voor overslaan en `0x10748` voor aftrappen. Een geaccepteerd
callbackverzoek onderbreekt de taak volgens deze registratie. Het is geen
algemene oproep om een veldspelerreset uit te voeren.

Voor de keeper is dat verschil concreet: state10 begint in deze opname op
2709, wacht via `0x1e018` en eindigt na 639 inner calls door het werkelijk
gevraagde callback. De controller vraagt dat op frame 3347, nadat de keeper
zijn beurt al heeft gehad. Pas op 3348 bereikt de keeper `0x1bedc`. Met
actor+3d bit0 uit gaat deze ingang naar `0x1bdf8`; met bit0 aan dispatcht hij
de actietabel via `0x55e0`. Er bestaat hier geen door de host te verzinnen
eindtimer.

## Wat de resultaatpresentatie werkelijk doet

Na selectors, veldspelers, keepers en bal draaien de bereikte postbaltaken
volgens hun oorspronkelijke taakslots: scheidsrechter 24, aankondiging 25,
toegewezen workers en resultaatpresentatie, en daarna wedstrijdcontroller 21.
Het taak-ID is geen sorteersleutel; de opname controleert de slotvolgorde.

In `003` bevat resultaataak 2b onder meer yields na `0x9e3e`, `0x9ef0`,
`0x9ed8` en `0x9f4a`. **`0x9f6c` wist werkelijk het woord op `0x4106c4`.**
Taak 2c doorloopt onder meer `0x43268`, `0x3816`, `0x43456` en `0x43492` en
vraagt de callback `0x9ef6` van taak 2b. De opname bewaart deze aanwijzingen
voor het volgende reconstructiewerk. Deze programma's zijn nog geen volledige
C-implementatie.

De native proef bewaart hun startverzoeken en het echte resultaatwoord
`0x0304`. Dat woord wordt niet kunstmatig gewist om een wachtlus te passeren.
Hetzelfde geldt voor de zichtbaarheidspoort bij `0xf570`: de vaste capturecamera
kan de scorer buiten beeld houden. De bestaande, oorspronkelijk geregistreerde
oversla-route `0xc636` blijft wel bruikbaar. Die plaatst de spelers via zijn
eigen code en begint vervolgens de aftrap; dat is een afzonderlijke originele
route, geen bewijs dat de automatische resultaatpresentatie al is uitgevoerd.

## Herhalen vanuit alleen deze ZIP

De reeds opgenomen logs en hashes controleren:

```bash
python3 scripts/validate_goal_task_order.py
```

Een nieuwe natuurlijke opname maken, met een geïnstalleerde MAME en een nieuwe
lege uitvoermap:

```bash
python3 scripts/capture_goal_order.py --mame /pad/naar/mame \
  --out captures/goal-order-nieuw --gameplay --frame 1000
```

Gebruik de omgevingsinstructies in [handoff.md](handoff.md) voor de meegeleverde
referentieversie en bibliotheekpaden. Het script bewaart zijn invoer, eigen
bronkopie, debuggerprogramma, logs en volledige snapshots. Een mislukte of
afgebroken opname blijft als zodanig herkenbaar en vervangt geen volledig bewijs.

De oorspronkelijke M12-native grenssituaties zijn bovendien uit hun eigen
meegeleverde C-bronnen opnieuw te bouwen met
`reference/native-m12-boundaries/reproduce.py`. Die historische native
reproductie is apart gelabeld en vormt geen MAME-bewijs. Geen van deze stappen
vereist een oud ZIP-bestand of de vorige chat.
