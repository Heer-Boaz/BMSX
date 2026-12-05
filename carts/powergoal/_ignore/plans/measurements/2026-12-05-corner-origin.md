# Original corner for the next playable port

The BMSX parry replay already awards the attacking team a corner. **The following is original arcade evidence, not a feature claim for the cartridge.** Three fresh read-only MAME 0.285 runs observe the same naturally reached CPU corner from the supplied 2.5O program. No input, RAM or register edits. It is not necessarily the same attacking move as the BMSX parry. All three raw receipts and their listed artifact hashes were checked.

| Original game-frame word | Observation |
|---|---|
| `70fe` | Both team selectors (`2bef6`), then the ball (`2a410`), then the match (`557c → d160`). The match releases the old ball owner and waits **1**, not 30. At `70ff` it issues sound `71` and waits **30**. At `711d` callbacks `15` and `24` issue, in that order. |
| `711e` | 32 game frames after the out, actor `412fc8` enters `e810` with stacked caller `16948`, controller word `ffff`. It starts walking from `176e,15db`; it is not placed at the corner flag. Announcement task `25/829a` and monitor task `7/e438` also run after the ball. |
| `7173` | Actor interval 86: `2b22a` claims the ball. The actor is at `1c1a,1d9a`, distinct from the placed ball at `1bc0,1d40`. |
| `71ad` | After the announcement, aim `7/1091a` reuses its **slot** `40c178`, not the monitor slot `40cd78`. It advances to radius 4 in this frame. The actor takes its first facing-adjustment sidestep here. |
| `7226` | Actor interval **265**; draw **30 of 65** of the long kick sequence `e3be` (first kick draw on interval 236, last on 300). The original issues `60` and calls `2b01e` with angle `00ae`, distance `0d40` and speed `0028`. The draw in the issuing interval uses base `0a04`; the kick is not at the start or end of the sequence. |
| `724a` | Actor interval **301**: ordinary `14ba8`. The three separate match-slot intervals end at `0b18`; they are not the 301 actor intervals. The independent task-order run logged **3,513** events. |

Reproduce from the [keeper measurement’s local setup](2026-12-05-keeper.md#reproduce). The inherited drivers expect the licensed ROM in `$ref/roms/`. Output directories must be new.

```sh
for kind in match corner; do
  npm run test:exec -- "$py" "$ref/scripts/capture_restart.py" --mame "$MAME" --kind "$kind" --out "$out/restart-$kind-mame"
done
npm run test:exec -- "$py" "$ref/scripts/capture_restart_order.py" --mame "$MAME" --out "$out/restart-order-mame"
```

Local `run.json` SHA-256 receipts: match `cdaae8e5e6a077f9c56211b40069f2612509095f8b47698ae88fd2eb46baf25d`, taker `e14667d213eeea14b7df6be7fa857e582897f81d4212a609be1d4ec56f3b06de`, order `0b5efcbc9b934ddd39ccf88322009fdee9f7215bbd28d68ebeb0c84319314a23`. Receipts include paths; on another machine compare frame data and event fields, not just receipt hashes.

Use `_ignore/reference/logic/recovered_restart.c`, the before/after inputs, actual callback stack and task order for the next BLua32 differential. Also cover P1 choice/timeout and the shorter kick sequence separately: this natural CPU corner does not exercise all of them. Trace the receiving fielder after the kick; the observation ending at `14ba8` does not prove that first reception.

## Bewaard ontwikkelcheckpoint vóór de vergelijking met International Cup '94

De hoekschopnemer, richttaak, aankondiging, schottabellen en aansluitende balvlucht zijn nu in de Power Goal-werktak aanwezig, niet in de eerder uitgeleverde Windows-ROM. De 2.5O-ROM liep in een verse MAME 0.285-run na de vrijgave op tick 7226 nog 73 opeenvolgende balslots tot de eerste nieuwe aanname bij 31bb0 op 726f (hoogte 0263, speler 4130c8). Recept: `_ignore/tools/capture_corner_flight.py`; de dump is referentie, geen cartridge-invoer. Er is nog geen volledige differentiële controle van de BLua32-corner en die specifieke luchtaanname. De tussentijdse debug/releasebuild slaagde; van de vijf integratiegevallen in boot_assert liepen vier groen, de vangbal met precies die invoertiming niet. Dit is dus geen nieuwe gevalideerde speelrelease. De versiegebonden routines blijven hier als vergelijkingsmateriaal voor '94.
