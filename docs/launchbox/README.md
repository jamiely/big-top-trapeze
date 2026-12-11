# Big Top Trapeze media

`node scripts/launchbox-media.mjs --ref .` captures deterministic gameplay from this checkout and writes LaunchBox-compatible media here. `SOURCE.txt` identifies the captured commit. The folders and `<Title>-01` filenames mirror LaunchBox's arcade media layout; copy `Images/` and `Videos/` into the corresponding media folders to use them.

The capture needs installed dependencies, Google Chrome (Playwright's `chrome` channel), and ffmpeg for the 30-second silent H.264 gameplay snap. It records real Space-key play at 1050 × 1680: the performer is in flight among the trapezes above the crowd. `--art-only` recomposes the logo and posters from the current gameplay still without recapturing it.
