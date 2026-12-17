# HomeView Lab

A throwaway page that finds out what Safari on an Apple HomeView will put up with:
full screen, taps, typing, sound, storage, reloading itself, and whether the page
stays on screen when nobody is touching it.

Open the page on the device, follow the six steps, then leave it alone. It keeps a
log in `localStorage` and packs the results into a QR code you can scan with a phone.

## Files

- `index.html` is built from `src/` with `node tools/build.mjs`. No dependencies.
- `sw.js`, `manifest.webmanifest`, `ping.json` and the icons are served as they are.
- QR codes are drawn with [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)
  by Kazuhiko Arase (MIT), vendored in `src/vendor/`.

## Switches

- `?reset=1` wipes the saved state.
- `?m=ladder|lock|lockvid|none` picks the hands-off mode.
- `?pl=<seconds>` sets the stage length of the hands-off test (default 600).
