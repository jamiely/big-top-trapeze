Third-party notices — Big Top Trapeze

The game's code, canvas drawing and synthesized sound are original; the web
build bundles no third-party libraries, fonts, images or audio.

Desktop builds copy this directory outside ASAR to resources/third-party-notices
(Contents/Resources/third-party-notices on macOS), then add:
  LICENSE.electron.txt — Electron MIT license
  LICENSES.chromium.html — Chromium and bundled third-party notices
These two files come ONLY from the actual target runtime in the package output;
packaging fails if either is absent or empty. They do not apply to web-only builds.
Browser builds copy this directory to dist/third-party-notices.
This directory grants no license to the game's original code or assets.

Maintenance: when adding a dependency that ships in the build, add its exact
license text here. Run npm run test:notices and inspect an unpublished package
before release.
