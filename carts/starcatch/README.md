# Starcatch: Orbital Defense

A 320×240 top-down shooter with GTE-projected ships. Launch from the title
screen, fly into the sector in a depth-changing arrival animation, and destroy
twelve enemies before losing three lives.

## Controls

| Action | Keyboard | Controller |
| --- | --- | --- |
| Launch / retry | Space or X | A |
| Move | Arrow keys | Directional controls |
| Hold to fire | Space or X | A |
| Dash, after unlocking | Left Shift or C | Left bumper or B |

Three kills unlock a brief shielded dash; six unlock twin cannons. The enemy
aligns with the ship, visibly charges, then fires an aimed projectile. Twelve
kills clear the sector.

## Source files

- `scenes.lua`: the title, intro, play, victory and defeat scenes. Replacing a
  scene disposes its objects, including its projectile pool.
- `actions.lua`: the fire, dash and damage ActionEffects and their input
  actionstrings. Behavior Lens can edit the effect properties.
- `poses.lua`: the arrival, idle, recoil, damage, dash and burst timelines.
- `sentinel.lua`: the enemy's align → charge → fire Behaviour Tree.
- `milestones.lua`: the event-driven progression rules.
- `scene_renderer.lua`: submits retained GTE geometry through the shared World
  command list; text uses the existing font and text components.

Inspect `starcatch` and its scene actors through the Studio runtime tools, and
the submitted geometry through the GTE/GPU history.

## Build and test

Use **Studio: Build Cartridge**, target `starcatch`, debug, O3. Publication
does not replace the running cartridge; open the completed build to install
it. For an exported ROM in `dist`:

```sh
npm run build:cart -- starcatch --debug -O3
```

Then open `/studio.debug.html?rom=starcatch.debug.rom` on the existing server.

Guest test: `tests/carts/starcatch/starcatch_assert.lua`, also listed in
**Scenario Lab**. Its three cases play the game with keyboard input: arrival,
movement, firing, upgrades, victory, damage, defeat and retry.
See [Building and running a cart](../README.md).
