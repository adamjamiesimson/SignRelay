# The experience: the relay line

SignRelay carries a word from a hand to another person. One line does that work
everywhere: it is driven by tracked movement, leads from the camera to a
suggested word, and ends in the transcript.

## Rules

- **Dashed is suggested, solid is added.** Nothing is solid until a person adds it.
- **Colour means live.** `--signal-*` appears only on things that are happening
  now. Everything else is ink on paper, in both themes.
- **The camera and the current word come first.** Voice, camera status, theme,
  data and model details are in Settings; editing appears on a selected word.
- **Say what is known.** Demonstrations, examples and illustrations are labelled
  as such. A suggestion is always a question until it is added.
- **Motion never competes with recognition.** Page snapshots (View Transitions)
  run only while no camera is running. With reduced motion, nothing moves.

## Where things are

| Part | File |
| --- | --- |
| State, camera and recognition wiring | `components/translator-experience.tsx` |
| Camera, strip, transcript, signs, history, settings | `components/workspace/` |
| Introduction (view) and its steps (logic) | `components/workspace/guide.tsx`, `lib/onboarding.ts` |
| Drawn hand and line | `components/figure/`, `lib/hand-figure.ts`, `lib/motion-trace.ts` |
| Tokens and controls, public pages, workspace | `app/globals.css`, `app/site.css`, `app/workspace.css` |

The recogniser, personalisation and trackers are used through their existing
interfaces. New recognition states belong in `lib/recognition-status.ts`; the
strip shows whatever that returns.

## The introduction

It is the real translator, uncovered one part at a time. It runs until it has
been finished once, keeps its place in `signrelay.introduction.v1`, and can be
left at any step. A denied or missing camera leads to a path that uses labelled
examples, which are removed at the end and never saved. Practice words are in
`PRACTICE`; an ASL practice word needs a drawing in `lib/hand-figure.ts`.

## Screens

The figure in these pictures is a drawing used as camera input, and the
suggestions were injected. They show layout, not recognition.

![Start page, light](experience/desktop-light-home.webp)
![Workspace, light](experience/desktop-light-work.webp)
![Workspace, dark](experience/desktop-dark-work.webp)
![Introduction, desktop](experience/introduction-desktop.webp)
![Introduction, phone](experience/introduction-mobile.webp)
![Phone, dark](experience/mobile-dark.webp)
