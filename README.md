# Big Top Trapeze

A one-button circus climb. Hang on a swinging trapeze, let go at the perfect moment, and catch the next bar on the way up to the top of the tent. Canvas 2D drawing and synthesized sound; no external assets.

## Play

- **Hold Space** (or touch and hold) to swing. Each pass through the bottom pumps the swing a little higher.
- **Let go** to fly. Your speed and angle at release set the arc.
- **Press Space again** in mid-air to grab a bar when your hands are close to it. The bar glows when it is in reach.
- Catches at the edge of your reach add style points; perfect catches close to the bar in a row build a combo bonus. Height is your score.
- Catch the golden trapeze at the top of the tent for the finale and a bonus for every net you still have.
- Miss and you bounce off the safety net under the last bar you caught. You have three nets.
- For the first three catches, a dotted flight guide turns mint green and brackets a higher bar when releasing now and quickly holding again is predicted to catch it. Follow the RELEASE NOW cue, then press and hold to catch. After three catches, the timing is yours.
- Later bars sway harder, some hang higher (gold ropes and a star), and some ride along a wire with a clown on a unicycle.
- **C** adds a credit in credit mode (`?credits=1` in the browser, `--credits` on desktop; free play is the default). Each start costs one credit.
- A qualifying score opens a three-letter initials entry: tap to advance a letter, then hold for about 0.35 seconds to lock it. The entry finishes after 10 seconds without input.
- The top ten scores are saved on this machine. **HI SCORE** is visible during play.
- After 30 seconds on the title or game-over screen, attract mode cycles through the title, a live demo, high scores and the controls. Any press or **C** exits it without starting a game or using a credit.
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

`?test&seed=42` replays the same tent on every run and exposes `window.bigtop` for scripted captures; adding `&top=N` hangs the golden trapeze N bars up. The test hook can also show each attract page or open initials entry. `node scripts/capture.mjs <dev-server-url> <outdir> [width] [height]` plays a scripted run in installed Chrome and saves gameplay, initials, the updated high-score table, attract demo and how-to screenshots.

The simulation (`src/sim.ts`) is pure and deterministic: swing physics, flight, catch checks and seeded bar generation. `src/flow.ts` handles title, play, the finale, game over and restart, plus hit-stop and slow-motion timing; `src/render.ts` draws and runs the particle effects; `src/sound.ts` synthesizes every sound and the finale waltz with WebAudio; `src/main.ts` wires input.

Third-party notices ship in `third-party-notices/`.

## Windows download

When a release is available, download the `portable.exe` from the repository’s **latest** release for a no-install desktop run, or download `setup.exe` to install it. Both Windows builds are produced from the same checked release commit.

## Difficulty and balance

The twenty-bar climb is deliberately paced: the first five bars teach short, generous catches; the middle adds swaying, high and clown-rider bars; the final stretch widens gaps, speeds the clowns and tightens catch timing. The golden trapeze is still and fair. `npm run balance` runs deterministic multi-seed bots and prints the success, height, time and segment-difficulty summary used to tune the climb.
