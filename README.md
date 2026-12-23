# tritoone.com

Portfolio of Dang Huynh Minh Tri, senior mobile engineer (native Android and Flutter).

The page is a crossing: Kotlin on one bank, Flutter on the other, and a real-time
three.js model of a cable-stayed bridge between them, inspired by Ba Son Bridge in
Ho Chi Minh City. Scrolling moves the camera; messages cross the deck to show what
each project does.

## Run it

```bash
npm install
npm run dev        # local server
npm run build      # typecheck and build to dist/
npm run preview    # serve dist/
```

## How it is put together

- `index.html` holds all the content. It reads in full without JavaScript or WebGL.
- `src/main.ts` picks a version for the device and maps scroll position to the camera.
- `src/scene/` is the bridge, river, city and message traffic, loaded after the page.
- `public/stills/` are pictures rendered from the same scene. They stand in when WebGL
  is missing, the device is weak, or reduced motion is on.
- `scripts/stills.mjs` renders those pictures again after a scene change:
  `CHROMIUM=/path/to/chromium npm run stills`.

Add `?quality=full`, `mid`, `light` or `still` to the address to force a version.

Fonts: Archivo and JetBrains Mono, both under the SIL Open Font License.
