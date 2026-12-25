# Caveman Field

A small WebXR game. Run through a grass field as a caveman, with a rock on your toolbar.

Open the page in a VR headset's browser and press **Enter VR**, or play on a computer.

| | VR | Keyboard |
| --- | --- | --- |
| Run | Push off the ground with your hands | WASD, Shift to sprint |
| Turn | Right stick | Mouse |
| Jump | Push down hard with both hands | Space |
| Take the rock | Grip slot 1 on the toolbar | 1 |
| Throw | Let go mid-swing | Click |
| Call it back | Grip slot 1 again | E |

Can't quite reach the ground? Pick **Long** under *Arm length in VR* on the start page.

The models and textures are rebuilt by `tools/remodel.py` (Blender's `bpy` and numpy) from the assets in the first commit.

Plain JavaScript with no build step: serve the folder with any static web server.
Add `?emulate` to the address to try the VR mode without a headset.

Uses [three.js](https://threejs.org) and Meta's [Immersive Web Emulation Runtime](https://github.com/meta-quest/immersive-web-emulation-runtime), both under the MIT licence (see `vendor`).
