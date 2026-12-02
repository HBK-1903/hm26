# Audio asset provenance

The following small crowd recordings are distributed locally so they work without a network. They are CC0 1.0; the original authors and sources are recorded here even though attribution is not required by that license. The three reaction WAVs are the already trimmed/faded files, without further edits, from [`ObadiahF/golf-sim`](https://github.com/ObadiahF/golf-sim/tree/0097478aabfa8030f762b292df382170b4f29f93/Golf-sim/Assets/GolfSim/Game/Audio/CC0), whose `SOURCES.txt` identifies the licenses and edits.

| File | Original title and author | Original source | License |
| --- | --- | --- | --- |
| `public/assets/match/atmosphere/crowd_roar_1.wav` | crowd roar.WAV — jonsept | https://freesound.org/s/449915/ | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `public/assets/match/atmosphere/crowd_ooh_1.wav` | Group Ooh 1 — CHallSmith | https://freesound.org/s/870650/ | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `public/assets/match/atmosphere/crowd_applause_1.wav` | R19-34-Golf Crowd Applauds.wav — craigsmith | https://freesound.org/s/479967/ | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `public/assets/match/atmosphere/stadium-bed.wav` | Millerntor Stadium Crowd Reaction Mood Waves 01 / Sound Of Sankt Pauli — itmightgetloud | https://freesound.org/people/itmightgetloud/sounds/829456/ | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |

The stadium bed comes from the 12-second `cheer_loop.ogg` in [`joepio/godot-crowd-sound` at 27122565f12c4da4f3f33968886e27fe03f9eaf4](https://github.com/joepio/godot-crowd-sound/blob/27122565f12c4da4f3f33968886e27fe03f9eaf4/addons/crowd_sound/samples/CREDITS.md). That project's credits describe its source trim and processing; we additionally downmixed to mono, resampled to 22.05 kHz, crossfaded 1.2 seconds at the loop seam and encoded 16-bit WAV for browser compatibility.

The `male-*` files in `public/assets/transfer/voice/` are newly generated Turkish speech, using the two voices selected in this session. They are bundled with the app; no user dialogue or career data is sent to a speech service during gameplay. Earlier transfer recordings are retained unchanged.
