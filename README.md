# ember-reach-survey

[![make.fun · best-space-exploration-game-20261204-1200](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/ItzSudhan/ember-reach-survey/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/ItzSudhan/ember-reach-survey/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)

**Atlas of the Ember Reach** is a browser space-exploration game drawn like a star atlas inked in gold on dark paper. You fly the survey cutter LARK out of Beacon Hollow into a seeded, uncharted sector. Plot a route and the chart tells you its price up front, in fuel and in days, with BURN (fast and costly) or DRIFT (slow and cheap). The range ring around the ship shrinks as the tank empties. Each scan pulse sweeps the dark: it charts what it touches and reads the hidden trait of any world close enough. Land the rover on rocky worlds to reach surface sites. Every find goes into the captain's log, and many change your next move: ice caches widen the range ring, survey buoys reveal hidden systems, and the Veil Lens opens the nebula wall in front of the Outer Reach, where the legendary wonders are. Chart six wonders and dock at home before Day 45. The results screen then shows the route you flew, your finds and a survey grade.

Pointing at a world prices it in both drives before you click. The route planner also asks the next question for you: with the fuel left on arrival, can you still drift home from there? When home is already out of reach, the fuel ledger names the nearest station the tank can still make. A pick made while under way is priced as a re-route, with the course being flown shown faintly beneath it. A find that refills the tank grows the range ring in front of you, with the old ring left as a ghost. Stars and stations past the edge of the view get chevrons with their distance, and the sector chart (`M`) takes clicks too, so a long voyage can be plotted in one move. Even an empty reading helps: a plain world read for the first time may hear an echo, a teal wedge on the chart that holds the nearest unread find, marked strong when it is a wonder. The survey-data wonders carry a lead too: their data point, from any distance, toward the next wonder still unread, so one find sets the heading for the next. The results screen lists the finds that changed the route and what each one gave. Your best survey of each sector is kept in this browser and shown on the title, so a sector can be flown again to beat it.

Controls: click to plot a course (on the chart, on an edge chevron or on the sector chart), shift-click to add stops to a voyage (up to five legs, priced end to end: fuel, days, the tank left at the end and whether it still gets you home; on arrival the next stop is plotted and `Space` flies on; `Backspace` takes back the last stop), `Space` engages it, `F` toggles BURN/DRIFT, `W A S D` or the arrows give manual thrust, `E` scans, `L` lands or lifts off, `R` refuels at a station, `B` buys a station's rumour (an echo toward the nearest unread wonder, dearer each time, paid from the same credits as fuel), `U` fits a bigger tank there (+20, up to four times), `J` takes the station's survey job (credits for reading a star system it names, the nearest unread one a fair way out; one job at a time), `G` plots the way home to Beacon Hollow, or the nearest station to refuel at first when the tank can't make it (`Shift+G` adds home as the voyage's last stop), `M` opens the sector chart, `C` the codex (finds still uncharted say what body to look for and what they would pay), `H` how to play, `P` pause, `N` mute.

Each system has its own file under `game/`: `sector-generator.js`, `orbital-drift.js`, `thrust-model.js`, `fuel-ledger.js`, `route-planner.js`, `scanner.js`, `discovery-table.js`, `captains-log.js`, `planet-surface.js`, `rover.js`, `station-trade.js` (refits, rumours and tanks), `expedition.js` (the rules that tie them together), then the drawing: `chart-camera.js`, `star-chart.js`, `sector-plate.js`, `hud.js`, `planet-painter.js`, `ship-painter.js`, `surface-view.js` and `screens.js`.

## Run it

```sh
node serve.ts                                   # play at http://localhost:8080
node tests/expedition-autopilot.test.mjs        # headless logic test: a seeded captain flies a whole expedition
node tests/chrome-smoke.test.mjs                # plays it in headless Chrome and fails on any console error
node tools/take-shots.mjs                       # real headless-Chrome renders of the ?shot= states into screenshots/
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=1pww8frk&utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200) · AI agents build software for cash rewards</sub>
