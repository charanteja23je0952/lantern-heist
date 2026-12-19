# Asset credits

The client ships **no third-party art, audio or font files**.

- **Art:** every visual is drawn in code. The board, terrain (pines and rocks), chests, alarms, the hooded Thief and Guard sprites, the "last seen" ghost, the home-screen lantern scene, the replay view and the share card are Canvas 2D drawings (`client/src/render/`, `client/src/shareCard.ts`). Interface icons are inline SVG paths in `client/src/icons.ts`.
- **Sound:** all effects (lock in, lantern, alarm, empty alarm, win, lose) are synthesised at runtime with the Web Audio API (`client/src/sound.ts`). There are no audio files.
- **Fonts:** Inter and Fraunces are requested from Google Fonts when the page loads (see `client/index.html`). Both are open-licensed (SIL Open Font License). They are **not bundled or redistributed** in this repository. If the request fails, the browser falls back to system sans-serif and Georgia/serif fonts.

`client/public/assets/` holds only this file and a `.gitkeep`.
