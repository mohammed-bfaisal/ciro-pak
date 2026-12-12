# Demo script

Length is about five minutes. The demo date and format are still unknown (spec Q-01), so this assumes a short live slot with a projector. Cut the camera step first if time is tight.

## Before going on stage

1. Start the backend and the dev server, then open the console in a fresh tab at the address ending in /#/console.
2. Confirm the top strip shows the Training badge and a score. If the backend is down the console plays the offline shift by itself, which is fine.
3. Turn sound on. Open the map at the Karachi view.
4. If showing the phone camera, follow docs/phone-camera.md and test one check beforehand.

## The run

1. Say what it is. One sentence, a 911 style dispatch console where AI suggests and the operator decides.
2. Wait for the first call card. Point at the live transcript and the extracted fields with their confidence numbers.
3. Press accept on the call card. The incident appears in the queue with its deadline ring.
4. Select the incident. Show the context panel and the suggestion with its plain language reason.
5. Press D to accept the suggestion. A unit glides along the route on the map.
6. Open the Camera tab and press Check cameras. Show the annotated frame, the verdict chip and press Matches the call. Say that every camera result goes to a human.
7. Let a second call arrive near the first. Show the merge suggestion rather than a duplicate card.
8. Point at the brief and the city pressure arrow in the top strip.
9. Open the report from the top strip. Show the score, the timeline of your choices against the AI, and the three coaching lines. Press Export PDF.

## If something breaks

1. Offline banner shows, carry on. The offline shift is the same story.
2. Camera tab says the service is not configured, skip step 6 and say it runs on a laptop CPU.
3. Blank map, reload the page once. The dev server must have been restarted after the latest changes.

## Claims to avoid

1. Do not say the fire detector is a trained model. It is a colour heuristic until the team picks a licensed model (camera-verification/models/LICENCES.md).
2. Do not say the unit mix numbers are real. They are starting priors (docs/unit-mix-review.md).
3. Do not say the demo cameras are live. They are labelled DEMO FRAME on screen.
