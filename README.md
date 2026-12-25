# Caveman Field

A small WebXR game. Run through a grass field as a caveman, with a rock on your toolbar.

Open the page in a VR headset's browser and press **Enter VR**, or play on a computer.

| | VR | Keyboard |
| --- | --- | --- |
| Run | Push off the ground with your hands | WASD, Shift to sprint |
| Turn | Right stick | Mouse |
| Jump | Push down hard with both hands | Space |
| Take the rock | Grip it on the toolbar | 1 |
| Throw | Let go mid-swing | Click |
| Call it back | Grip its empty slot | E |

The models and textures are rebuilt by `tools/remodel.py` (Blender's `bpy` and numpy) from the assets in the first commit.

Hit a tree with the rock, held or thrown, to carve into its trunk until it falls. It drops logs, which hop onto your bar when you go near them.

When you publish a change, raise the build number (`?v=` and `Version`) in `index.html` so browsers don't mix old and new files.

Plain JavaScript with no build step: serve the folder with any static web server.
Add `?emulate` to the address to try the VR mode without a headset.

Uses [three.js](https://threejs.org) and Meta's [Immersive Web Emulation Runtime](https://github.com/meta-quest/immersive-web-emulation-runtime), both under the MIT licence (see `vendor`).
