# Big Top Trapeze

A one-button circus climb. Hang on a swinging trapeze, let go at the perfect moment, and catch the next bar on the way up to the top of the tent. Canvas 2D drawing and synthesized sound; no external assets.

## Play

- **Hold Space** (or touch and hold) to swing. Each pass through the bottom pumps the swing a little higher.
- **Let go** to fly. Your speed and angle at release set the arc.
- **Press Space again** in mid-air to grab a bar when your hands are close to it. The bar glows when it is in reach.
- Catches at the edge of your reach add style points; perfect catches close to the bar in a row build a combo bonus. Height is your score.
- Catch the golden trapeze at the top of the tent for the finale and a bonus for every net you still have.
- Miss and you bounce off the safety net under the last bar you caught. You have three nets.
- For the first three jumps a faint dotted line shows where you would fly.
- Later bars sway harder, some hang higher (gold ropes and a star), and some ride along a wire with a clown on a unicycle.
- **C** adds a credit in credit mode (`?credits=1` in the browser, `--credits` on desktop; free play is the default). Each start costs one credit.
- **M** mutes. **F11** toggles fullscreen.
- Desktop only: `--fullscreen` starts fullscreen, **Escape** quits, and **holding C for two seconds** quits.

## Develop

Node 24 or newer and npm:

```sh
npm install
npm run dev              # Vite dev server
npm test                 # simulation and flow unit tests (vitest)
npm run typecheck
npm run build            # dist/index.html: one self-contained offline file
npm run electron:start   # desktop window
npm run electron:smoke   # build, launch Electron, play one real jump
npm run build:electron:win
npm run test:privacy
npm run test:notices
```

`?test&seed=42` replays the same tent on every run and exposes `window.bigtop` for scripted captures; adding `&top=N` hangs the golden trapeze N bars up. `node scripts/capture.mjs <dev-server-url> <outdir> [width] [height]` plays a scripted run in installed Chrome and saves title, swing, flight, catch, net, game-over, restart, near-miss and finale screenshots.

The simulation (`src/sim.ts`) is pure and deterministic: swing physics, flight, catch checks and seeded bar generation. `src/flow.ts` handles title, play, the finale, game over and restart, plus hit-stop and slow-motion timing; `src/render.ts` draws and runs the particle effects; `src/sound.ts` synthesizes every sound and the finale waltz with WebAudio; `src/main.ts` wires input.

Third-party notices ship in `third-party-notices/`.
