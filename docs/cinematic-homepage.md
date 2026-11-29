# Cinematic homepage and onboarding

The homepage in `components/landing.tsx` offers Start signing, Take the tour and a quick language picker. The full-screen tutorial in `components/onboarding-tour.tsx` hosts one active chapter at a time. The language cylinder and searchable picker use the workspace language registry and availability checks. The reviewed candidate, transcript and personal-sign controls in the tutorial use disposable practice state.

## Rendering and motion

| Experience | Implementation |
| --- | --- |
| Opening | A brief CSS polygon wipe and line accompany tutorial entry. Named view transitions carry the heading and stage between chapters and the skip control stays available. |
| Particle hand | A lazy WebGL point renderer uses a deterministic 3D hand surface, MediaPipe landmark order and a shared particle buffer. Pointer and touch impulses apply damped displacement. Show 21 landmarks morphs the tutorial hand into the joint model. |
| Device sequence | The practice pipeline rotates a CSS-perspective device with stacked physical surfaces. Its controls take a fixed candidate through review, transcript editing, copying and speech. |
| Tracking reveal | A low-resolution Canvas 2D solver advects velocity and dye, applies viscosity and pressure projection, and uses dye opacity to composite two aligned WebP layers. The Show landmarks button works independently of the solver. |
| Language cylinder | CSS perspective positions DOM cards around a cylinder. Native scroll adds a small tilt. A damped rotation responds to drag, touch and keyboard. The selected language remains available in the existing search interface. |
| Personal-sign recorder | A damped spring pinches the practice recorder skin when the user advances through recording steps. The controls and their hit areas stay fixed. |

The particle budget starts below the device ceiling and adjusts to frame timing. Capable desktop devices can reach 150,000 points. Coarse pointers are capped at 20,000. Constrained devices and unavailable WebGL receive the WebP poster. The canvas backing resolution also scales down when frame times rise. Context loss switches to the poster while the renderer waits for restoration.

The WebGL and fluid modules load near their scenes. Intersection and visibility handlers suspend frames outside the viewport or in a hidden tab. Entering the workspace unmounts the presentation, cancels its scheduled frames and releases its listeners and canvas resources. Motion preference follows the operating system, with a pause control for the current tab session. No packages were added.

## Illustrations

- `public/art/particle-hand.webp` is an original point-cloud render of the same deterministic pose as the WebGL renderer.
- `public/art/signing-study.webp` was generated with built-in ImageGen using a cinematic landscape portrait prompt. It depicts a South Asian adult facing the camera with an unobstructed open palm near her chest, natural skin, a charcoal shirt, a dark forest-green studio background and subtle emerald rim light. The prompt calls for five anatomically correct visible digits and excludes lettering, overlays and any claimed translation.
- `public/art/signing-landmarks.webp` is the same still with a hand-authored, aligned 21-joint overlay and an illustrative motion path. The device transcript and tracking views are illustrative.

<details>
<summary>ImageGen source prompt</summary>

Photorealistic editorial portrait asset for a dark, premium sign-language recognition research website. Landscape 3:2 composition. A young adult South Asian woman with dark hair loosely tied back, natural skin, wearing a charcoal black crew-neck top, looks directly toward the camera, framed from the waist to just above her head with generous room around her shoulders, her right hand held with a naturally open palm toward the viewer near her upper chest, fingers gently spaced, her other hand relaxed below at torso height. The readable palm and all five anatomically correct digits must be fully visible with no occlusion or overlap with the face. The open palm is a still frame in a signing demonstration with no specific sign or translation claimed. Warm natural skin tone, rich black and very dark forest green studio backdrop, subtle emerald rim light only on the edge, soft warm key light, authentic eye contact, calm confident expression. Sophisticated cinematic fashion photography, clarity throughout hand and face, subtle grain. Center the torso at x=52%, open palm around x=66% or x=35% depending on hand orientation. No graphics, no overlays, no lettering, no UI, no logos, no watermark.

</details>

The tutorial transfers the chosen language to the workspace and keeps the camera off. Start signing opens the tutorial for first visits and opens the workspace for returning visitors. The workspace help control replays the tutorial. Clearing local data removes the saved language and tutorial status. The motion preference lasts for the tab session.

## Verification

Run the normal typecheck, unit tests, lint, worker build, repository asset checks and Firebase export. Serve the export with `npm start`, then run the Chromium smoke check with the browser executable and local origin.

```sh
node tests/cinematic-browser-smoke.mjs /path/to/chromium http://127.0.0.1:3000/
```

Rendering references include [MDN WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices), [MediaPipe hand landmark order](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker), and [the GPU Gems fluid simulation chapter](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-38-fast-fluid-dynamics-simulation-gpu).
