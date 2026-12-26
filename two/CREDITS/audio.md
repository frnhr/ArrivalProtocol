# Sound

Everything in `src/audio/bank.ts` is synthesised when the game starts. Four short recordings come from NASA; they are cut and
filtered by `tools/audio/assets.sh`. None contains speech.

| File | From | Credit | Used for |
|---|---|---|---|
| `public/assets/audio/pump.mp3` | [Sounds of Perseverance Mars Rover Driving, Sol 16 (16 minutes)](https://science.nasa.gov/resource/sounds-of-perseverance-mars-rover-driving-sol-16-16-minutes/), 13:24 to 13:50: the rover stands still, only its cooling pump runs | NASA/JPL-Caltech | machines of a ship with air |
| `public/assets/audio/knocks.mp3` | [Sounds of Perseverance Mars Rover Driving, Sol 16 (90 second highlights)](https://science.nasa.gov/resource/sounds-of-perseverance-mars-rover-driving-sol-16-90-second-highlights/), eight knocks of wheels and suspension | NASA/JPL-Caltech | the hull knocking, a shot into a wall |
| `public/assets/audio/strain.mp3` | the same recording, 0:34 to 0:50: the suspension under load | NASA/JPL-Caltech | the structure during an engine burn |
| `public/assets/audio/juno.mp3` | [Audio of Juno's Ganymede Flyby, PIA25030](https://science.nasa.gov/photojournal/audio-of-junos-ganymede-flyby/), 0:04 to 0:22 | NASA/JPL-Caltech/SwRI/Univ of Iowa | very faint, inside the radio hiss |

Use follows the [NASA media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/) and the
[JPL image use policy](https://www.jpl.nasa.gov/jpl-image-use-policy/): free to use with credit, no endorsement implied, no logos.
