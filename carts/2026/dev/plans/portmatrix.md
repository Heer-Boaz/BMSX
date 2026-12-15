# World 2.2O → 2026 | portmatrix

| Controle | Bereik | Uitkomst |
|---|---|---|
| CPU-index | main 798, sound 83 ingangen | Index ≠ gecontroleerde functies |
| Landen-AI | 40 dispatchposities | 10 × 2F7BE, 30 × 305A4 |
| Zonder bal | 2FC14–3009F ↔ 30A20–30EAB | 315/315 gedecodeerde instructies gelijk na herleiding van sprongdoelen; geen tweede Lua-routine nodig |
| Veldtaken | 23FB4–2400B | 22 posities, 19 verschillende ingangen |
| Geluid | C00000–C3FFFF | Inhoudelijke vergelijking nog open |

## Ontbrekend of afwijkend

| Prio | ROM | Voorwaarde | Verschil met de cart | Eigenaar |
|---|---|---|---|---|
| P1 | 2F936 / 3071C | Pass zonder directe druk | Grens rol 3 versus 2; cart gebruikt altijd 3 | attack_ai.lua · decide |
| P1 | 2F978 / 3075E | Dribbel richting ontvanger binnen E00 | Zelfde verschil; rol 3 van de tweede groep loopt niet richting ontvanger | attack_ai.lua · start_carry |
| P1 | 2F834–2F8AC / 3061A–30692 | Eerste balcontact op middenveld | Cart sluit passen altijd uit. ROM laat de beslisroute toe bij ronde-index 2: klok & 3 = 0; 3: klok & 3 ≠ 0; 4–5: klok & 7 ≠ 0; 6: klok & F ≠ 0; 7: altijd | attack_ai.lua · decide |
| P1 | 2F994–2FA16 / 30780–30802 | Ronde ≥ 2, afstand ≤ 240 + 8 × (niveau + tegendoelpunten), hex basis | Alleen 2EC14 aanwezig; selectie 2ED32 ontbreekt | attack_ai.lua · start_carry |
| P1 | 2ED32–2EDC2 | Korte dribbel onder druk | Tweede verdediger binnen 300 + 8 × (niveau + tegendoelpunten), hex basis; 49/64 stuurwaarden van 2EDC4 verschillen van 2ECB2; +2 per loopstap ontbreekt | prepare_cart.py · geometry.lua · positioning.lua |
| P1 | 2F926–2F932 → 2E954 | Ronde ≥ 4, druk, ontvanger en eerste verdediger in dezelfde richting | Geen zoekslag door drie alternatieven op afstand 300–800 buiten beide gedekte richtingen | attack_ai.lua · decide |
| P1 | 2EA24–2EA50 | Alternatief gevonden | Teamcursor +1 en pass zonder normale lange-passkeuze ontbreken | attack_ai.lua · pass |
| P1 | 2E9D4–2EA20 | Geen alternatief | Geen gerichte pass naar het doel met bereik 1500 en snelheid 34 + ronde (decimaal) | attack_ai.lua · attack.lua |
| P1 | 1B14A–1B178 | Na rode kaart | Tweede oproep 17554 vóór de vertrekpauze ontbreekt; alleen geel activeert regroup_defence | restart_sequence.lua · departure/disperse |
| P2 | 9D9E → 9E9E / BC4A | Na duel of vrijgave kaart | Flank-shot: kijkrichting wijkt af bij speler 1 vanaf 2783 en speler 12 vanaf 2998 | footballer.lua · discipline.lua |
| P2 | 20948 / 20A3C | Scheidsrechter | X wijkt 2 veldeenheden af bij de kaart, 1 na uitwijken | referee/movement.lua |
| P2 | 23334 | Bank, flank-shot | RNG-wijziging op 3055 in plaats van 3059; oorzaak open | touchline.lua |
| P2 | 86AA–86FA / 870E | Titel zonder munt | Landenloting aanwezig, geen overgang naar demonstratiewedstrijd | cabinet.lua · cup.lua |
| P2 | 3077A / 309B2 / 309EA / 30A04 | Tweede AI, 1B11 ≠ 0 in attract | Omzeilt korte dribbel en selecteert AEA6 bij bepaalde schoten; niet als betaalde spelregel invoeren | cabinet.lua · attack_ai.lua |

## Bereikbaarheid eerst vaststellen

| ROM | Selectie | Cart | Bewijsgrens |
|---|---|---|---|
| 2F8C0 / 306A6 | Spelersbyte +1A = 0 of 3 | Geen uitsluiting van drukberekening | +1A was FF in alle 22 slots van drie flank-shot RAM-opnamen |
| 30000 / 30E0C | +1A = 1 | Rechtstreeks BE58 → B352 ontbreekt; sliding zelf bestaat | Producent +1A open |
| 2F312–2F324 | +1A = 2, open spel | Tweede X-tabel 2F35A wel ingepakt, niet geselecteerd; 11/12 waarden verschillen | Producent +1A open |
| A8D6–A900 | +1A = 5 | Afzonderlijke passvariant niet aangetoond | Producent +1A open |
| 18032–18040 | 2914 ≠ 0 | Afwijkende wachtteller niet teruggevonden | Producent 2914 open |

## Veldtaken | 24016

| Slot (decimaal) | ROM | Cart | Status |
|---|---|---|---|
| 0 | 9D9E | footballer.lua | Deels · terugkeer na contact |
| 1–2 | 24448 | discipline.lua · card_reactions.lua | Aanwezig · kaartreactie |
| 3–5 | 24542 | discipline.lua · card_reactions.lua | Aanwezig · protest |
| 6 | 245F4 | card_exit.lua | Aanwezig · vertrek |
| 7 | 247A0 | discipline.lua · release | Deels · kijkrichting |
| 8 | 1780A | formation.lua · restart_sequence.lua | Deels · oproep na rood |
| 9 | 17840 | field_restart.lua | Aanwezig · ingooi |
| 10 | 17AE8 | field_restart.lua | Aanwezig · hoekschop |
| 11 | 17E9E | footballer/free_kick.lua | Deels · teller 18032 |
| 12 | 1810C | footballer/free_kick.lua | Aanwezig · muur |
| 13 | 173D4 | celebration/defeated.lua | Aanwezig · verliezende partij |
| 14 | 24AC6 | rules/celebration.lua · celebration/lead.lua | Aanwezig · vieringskeuze |
| 15 | 25426 | celebration/support.lua | Aanwezig · groepsloop |
| 16 | 251C6 | celebration/ | Varianten afzonderlijk controleren |
| 17 | 174DC | Wachten op 27D1 | Toewijzing open |
| 18 | D174 | footballer/assistance.lua | Aanwezig · ploeggenoot helpt |
| 19 | 19444 | game/discipline.lua | Aanwezig · hervatting na strafschop |
| 20 | 25044 | celebration_motion.lua | Deels · Y-begrenzing aanwezig, overige takken open |
| 21 | 2548A | Loopdoel 1100,1500 | Toewijzing open |
