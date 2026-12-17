# koi fish

A tiny digital koi pond for your desk. Koi swim, eat and grow, and react to
hand gestures over an APDS9960 sensor. The plan: a browser prototype first,
then an ESP32 with a rectangular screen in a 3D-printed enclosure.

## prototype

Open `prototype/index.html` in a browser. Drag on the pond to swipe, press and
hold still for 2 s to feed, tap to splash, or use the buttons and arrow keys.
It uses PixiJS, but only flat vector shapes, so the same drawing ports to an
ESP32 graphics library.
