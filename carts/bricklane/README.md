# Bricklane

A small 320x240 brick-breaker, created from an empty cart through Studio.
Clear six bricks without losing all three lives.

- **Left / right:** move the paddle.
- **Space:** serve; after winning or losing, reset to the ready screen.
- Paddle edges steer the ball. The top-left markers show cleared bricks;
  the top-right markers show remaining lives.

## Build

Build with **Studio: Build Cartridge** (`bricklane`, O3). In **Studio:
Build Jobs**, open the completed build. That window loads the published
BIOS/cart pair; it does not replace the original running machine or compile
newer drafts. For a normal exported ROM instead:

```sh
npm run build:cart -- carts/bricklane -O3
```

Then open `/studio.debug.html?rom=bricklane.rom` on the existing server.
See [Building and running a cart](../README.md) for the other commands.

## Test

`paddle_assert.lua` holds the scenario
`moves_paddle_releases_and_serves`: it holds right, releases it and
presses the touchpad button, then checks that the paddle moved, stopped and a game was
served. Open **Scenario Lab** and run it there; each run uses its own
machine. The scenario is read from the workspace, not the ROM.

Inspect the running game through its `bricklane` state table: phase, score,
lives, the ball and the six brick flags.
