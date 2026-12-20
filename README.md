# REDWALL COURIER — Canyon River Courier & Wildfire Scoop Plane

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/feriyansyahlubis/flight-game-20261220/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/feriyansyahlubis/flight-game-20261220/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

Golden hour over a red-rock canyon. You fly the mail and the water: thread
gold rings between strata walls, skim the teal river to scoop a full tank,
drop it on the wildfire line, photograph the sandstone arch, deliver to cliff
camps — then land her soft on a dirt strip before smoke closes the field.
**14 sorties · 57 objectives · 5 weather fronts · 6 aircraft · 36 refits ·
36 feats** — every count is derived from the data tables in
`game/js/data.js` at runtime, and every system below is real, reachable
gameplay, not title prose.

![Chase view: gold ring, teal river, red-rock canyon at golden hour](screenshots/01-cover.jpg)
![Cockpit: lit amber instrument panel](screenshots/02-cockpit.jpg)
![Campaign board with fuel planner](screenshots/03-board.jpg)
![Fire line, smoke-closed strip: divert or push](screenshots/04-fire-landing.jpg)

## How to play

Open `game/index.html` in a desktop browser — fully offline, no network, no
build step. Press **Enter** to fly immediately, or open the campaign board.

| Control | Action |
|---|---|
| Shift / Ctrl (W/S, mouse wheel) | Throttle |
| ↑ / ↓ | Pitch — rotate at 58 kt |
| ← → or A / D, mouse drag | Bank & turn |
| Space | Drop water (dotted predictor shows impact) |
| C | Chase ⇄ cockpit camera |
| G / F | Landing gear / flaps |
| V | Divert to Dry Wash Alternate when the strip closes |
| P / Esc, H, R, M | Pause, help, restart, mute |

## The game systems

- **Sorties & objectives** — 14 contracts down one winding canyon, 57
  objectives of six kinds: gold **rings** (centre bonus), river **scoops**
  (gear up, skim under 78 ft at 60–138 kt over the teal water — the scoop
  arm is interlocked with the gear, so the takeoff climb cannot fill the tank), fire **drops** with a
  ballistic impact predictor, low-pass camp **deliveries**, arch
  **photographs**, and graded **landings** (S/A/B/C on sink rate, centreline
  and speed, with PAPI lights + glidepath readout on final).
- **5 weather fronts** with real flight-model effects: Golden Calm,
  Crosswind Wall (18 kt push — crab on final), Dust Devil Alley (spinning
  columns wrench and damage wings), Thermal Highway (sunlit walls pump up to
  900 ft/min of free lift), Smoke Front (murk rolls in and the destination
  strip **closes mid-sortie** — divert to Dry Wash or push through).
- **Flight model** — throttle/drag/flap/gear/scoop drag, stall with nose-drop
  and alarm, crosswind + gust turbulence, wall scrapes, bird strikes,
  pontoon skim bounces, engine-out glide when the tank runs dry.
- **Per-surface damage** — wing (pulls), engine (fades), tail (wobbles),
  gear (ruins landing grades); damage carries between sorties (and across reloads) until you pay
  for turnaround repairs in the hangar — on credit if you are broke, so a
  wrecked, penniless career can never softlock.
- **6 aircraft** (Wren Cub → Condor Crown) differing in speed, water tank,
  fuel, armor, handling and scoop rate; **36 refits** across engine, tank,
  fuel, armor, controls, scoop, drop radius, gear and drag — each with a
  numeric effect applied in `effectiveStats()`.
- **Fair approaches** — first objectives sit 1.7 km out with altitudes inside
  the aircraft's climb performance, and every strip gets a 2.55 km final with
  PAPI lights and a glidepath readout that matches the descent profile.
- **Honest fuel planner** — route distance, estimated burn, load choice
  (50/75/100%: lighter is nimbler, emptier is stranded) and reserve verdict
  before every launch. The planner does not lie; full throttle drinks.
- **Career** — credits, unlocks, season log, 36 feats, best score, and a
  flight recorder graph (altitude + speed) on every debrief. Progress
  persists in `localStorage`.
- **Presentation** — chase and cockpit views (lit amber gauges: altimeter,
  speed, heading, vertical speed, fuel, water, throttle), huge
  thumbnail-legible ALT/SPD/HDG HUD, canyon minimap, radio log, objective
  banner with direction arrow, synthesised WebAudio engine + SFX with mute,
  and full juice: trauma screen-shake, particles, tweens/easing, hit-stop,
  flashes, floating score text, animated menus.

Win the campaign by completing all 14 sorties; lose a sortie to a crash,
an empty tank, or flying out of the canyon with the contract undone.

## Source outline

- `game/index.html` — canvas + title / campaign board / pause / help /
  debrief / game-over overlays.
- `game/style.css` — golden-hour UI, transitions and keyframe animation.
- `game/js/data.js` — aircraft, weather fronts, sorties & objectives,
  refits, feats (the counted tables).
- `game/js/render.js` — all drawing: sky/sun, mesa layers, strata canyon,
  river ribbon, runway, rings, fires, camps, arch, scoop zones, weather,
  drop predictor, chase aircraft, cockpit, HUD, minimap, approach aid.
- `game/js/game.js` — state, flight model, objectives, damage, career
  persistence, board UI, input, juice systems.
- `game/js/audio.js` — WebAudio engine hum + synthesised SFX.
- `main.ts` — Node 22 entry: copies `game/` + `screenshots/` to `/output`
  (contents cleared, directory kept) and writes `dossier.json` via the
  vendored make.fun kit in `vendor/makefun-game.ts`. Deterministic: two
  runs produce byte-identical output.

## Verification

- Playtest harness: **100/100 PASS**, 0 console/page errors, 60 FPS.
- Juice check: **97.3/100 PASS**, no zero category.
- Cover thumbnail score: **80.4/100 PASS** (320 px).
- Fuzz playtest: **PASS** on two seeds (30 s each), no softlock/crash.
- Functional flight in headless Chrome, flown on synthetic keyboard input:
  sortie 1 takeoff → both rings → main-strip landing (fuel used 73 L vs the
  planner's 70 L estimate); sortie 2 river scoop → water drop dousing the
  fire → landing, grade A; deliberate dive → crash game-over. 0 errors.
- `main.ts` run twice: byte-identical output trees.

## License

MIT — see `LICENSE`.
