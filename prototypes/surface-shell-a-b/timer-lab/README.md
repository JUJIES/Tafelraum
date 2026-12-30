# Timer study · standalone prototype

V2 opens in the Jade Precision workshop. Choose Ruhig, Balance or Dynamisch,
then adjust motion, refraction, controls and finish cues. The live profile
survives switching between designs for this session. Use Profil exportieren
and Laden to round-trip a version 2 JSON file. Only visual settings travel
with a profile. No lesson data or timer state is written. Test buttons replace
the current duration with 5, 10 or 30 seconds and start immediately.

The default Balance profile uses an 860 ms transition. It combines the Liquid Jade ring with the recessed
Precision dial. On start, the WebGL ring and engraved scale turn 135°
clockwise to twelve o’clock at the selected speed. The outer labels fade while the
digits stay upright and move to the centre. Pause reverses the movement. Reduced motion skips the transition.
Use 4 to return to this study. Escape shows the three original alternatives
Precision, Liquid Jade and Ambient on the same board. Which dial makes
time left easiest to read while teaching, and which animation distracts?
Keep TimerFace, touch targets, duration parsing and a single TimerRuntime
shared. Vary material, light, typography and motion. No archive or Room access.

Run `node timer-lab/build.mjs /absolute/path/timer.html` from the app with its
usual dependencies installed. Open the generated file offline. Use “10 s testen”
to see the transition and finish, “Shader” to compare SVG and WebGL, and the
expand icon to compare at presentation size. Check light/dark, keyboard input,
dragging, cancelled edits and reduced motion. The rate measures rendered
frames during playback, not GPU load. A physical board still needs a separate test.
