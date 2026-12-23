# ElectricSound

Prototyping synthetic engine sound for electric vehicles, from motor whine to acceleration feedback

## What it is

ElectricSound uses GPS tracking to measure how fast you're going and how hard you're accelerating, calculates the throttle you'd be giving a real engine, and pairs it with a live engine sound that revs, shifts and crackles as you drive.

- **Accurate speed tracking**: reads your speed straight from GPS and smooths it between updates, so the engine stays in step with your speedometer.
- **18 cars to pick from**, including the Porsche 911 GT3, Lamborghini Huracán, Ferrari 812 Superfast and Bugatti Chiron, each with its engine and exhaust specs.
- **Test drive mode**: try any car with on-screen gas and brake pedals, no GPS needed.

## Keyboard shortcuts

On a computer, once the engine is running:

| Key | What it does |
| --- | --- |
| ↑ or W | Gas (Test drive) |
| ↓ or S | Brake (Test drive) |
| R | Hold to rev |
| [ or ] | Previous or next car (works with the engine off too) |

On keyboards where `[` and `]` need AltGr or Option (German, French, Spanish, Italian and others), those combinations work, and so do the two keys to the right of P, whatever is printed on them (ü and + on a German keyboard).

## Purpose

ElectricSound is meant as a fun way to enjoy EVs. Electric cars are quick, smooth and quiet; this adds the soundtrack. Pick a flat-six, a V10 or a V12 and hear it sing every time you pull away from a light.

## First Issue

1. GPS updates once a second, therefore the site predicts speed in between. When acceleration stops, the prediction keeps climbing. Known as the Overshoot.
2. **Tested** on 60 drives (30 real + 30 simulated)
   - hard 4.5 s
   - brisk 9 s
3. Results for each prediction value:

   | Value | Lag while accelerating | Overshoot hard + quick lift | Overshoot hard + normal lift | Overshoot brisk + normal lift | Wobble |
   | --- | --- | --- | --- | --- | --- |
   | 1.2 s | 0.08 s | 8.3 mph | 5.1 mph | 2.5 mph | none (±0.4 mph) |
   | 0.8 s | 0.10 s | 7.3 mph | 4.3 mph | 2.1 mph | none (±0.5 mph) |
   | 0.6 s | 0.16 s | 5.3 mph | 2.9 mph | 1.4 mph | yes (±1 mph) |

4. **Legend**
   - Value: Amount of seconds the browser predicts speed in between GPS updates (`MAX_LEAD` in `js/gps-filter.js`)
   - Lag: How far behind your real speed the sound runs while accelerating
   - Overshoot: Speed the sound goes up to a second after acceleration stops, because the prediction thinks the car is still speeding up
   - Wobble: Amount at which the speed jitters during hard acceleration. ±0.4 mph is normal GPS and can't be heard. ±1 mph means the speed pauses and jumps every second, which is why the driver would hear revs pulsing.

## Results

The 3 values were tested 1.2, 0.8, 0.6 to see how far the overshoot would cut.

0.8 s cuts the overshoot by 12-16%, and causes no wobble. That is the value the app uses.

## Running it locally

```sh
npm start        # serves the site at http://localhost:4173 (needs Python 3)
```

GPS drive needs a phone and an https address; Test drive works on any computer.

## Tests

The GPS speed filter lives in `js/gps-filter.js` so it can be tested without a browser or a car.
`tests/drive-sim.js` "drives" it with simulated once-a-second GPS fixes, and `tests/gps-filter.test.js`
checks cruising, parked jitter, signal loss and the overshoot results above.

The virtual gearbox lives in `js/drivetrain.js`. `tests/drivetrain.test.js` drives every car in the garage
and checks that full throttle only upshifts, cruising never hunts between gears, lifting off holds the
gear, the rev limiter holds the redline, and EVs show P/D and never pop.

In GPS drive there are no pedals, so `Drive.gpsStep` (also in `js/drivetrain.js`) works out how hard a real
engine would be working from the filter's speed and acceleration. `tests/gps-throttle.test.js` checks that
parking or braking closes the throttle, a hard pull opens it fully, cruising at 70 mph takes more than at
30 mph, and the throttle never jumps or leaves 0–1.

The garage itself lives in `js/cars.js`. `tests/cars.test.js` checks that every car has a unique id, a
colour, specs for the car panel, a gearbox and sound model that agree on the engine type and redline, and
a silhouette that draws without any broken numbers.

The engine sound itself comes from `js/engine-dsp.js`. `tests/engine-dsp.test.js` renders every car and
measures the result: every sample is a real number within ±1, engines play at their firing frequency
(rpm ÷ 120 × cylinders) and EVs at their whine formula, no car is much louder than another, Stop engine
fades out instead of clicking, and gearshift pops can be heard.

The keyboard shortcuts are decided in `js/keys.js`. `tests/keys.test.js` checks every key, that Ctrl and ⌘
shortcuts stay with the browser, that the volume slider keeps only its arrows, that holding `]` loads one car,
and that `[` and `]` work on German, French and Spanish keyboards.

If a phone call or another app pauses the sound mid-drive, `js/audio-keeper.js` brings it back.
`tests/audio-keeper.test.js` checks that it retries when you return to the page or tap, and never wakes a
stopped engine.

```sh
npm test         # needs Node 18+, nothing to install
```

A test marked `# TODO` is a known weakness that is written down but not fixed yet.



