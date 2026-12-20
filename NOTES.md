# Engineering notes

## Why vector interpolation is the default, not RIFE

The original idea was to render 1-2 keyframes a second and let RIFE invent the frames in between. It was tested on all five benchmarks (`iter-0`, mode `rife`) and it does not hold up:

- RIFE only sees pixels. If a ball bounces between two anchors, nothing in the images says so. In the ball benchmark the ball was missing or at the wrong height in the frames we checked.
- RIFE is trained on neighbouring video frames, where things move a little. Anchors half a second apart are far outside that.
- It was also slower: 10-17 s a clip, against 1-3 s for vector mode.

The scene already says what moves where, so the engine interpolates that description and renders every frame exactly. The LLM still writes only sparse keyframes, so the token saving is the same.

RIFE remains available as `hybrid`: real renders at half the frame rate, RIFE fills the other half. Motion between those frames is small, so it looks close to vector mode, but it is slower on every benchmark. It is there for comparison and for future scenes that are expensive to draw.

SSIM is not a useful judge here. Sparse RIFE scored 0.995 against vector mode on a clip where the ball was missing in places, because the background dominates the score. Look at frames instead.

## Findings worth remembering

- **Font families:** resvg registers `ariblk.ttf` as "Arial", not "Arial Black". Asking only for "Arial Black" silently falls back.
- **Font loading:** resvg reloads fonts for each image, so each frame names only the files it needs. A test checks that this draws the same pixels as loading them all.
- **Native crash:** resvg panics and ends the whole process when an element with a filter (glow, blur, shadow) is several canvas widths off screen. Just outside the frame is fine. The engine leaves out anything off screen, and each MCP render runs in its own process so a crash cannot take the server down. Found by `npm run fuzz`.
- **Boxed glow:** filter areas sized as a percentage of the element cut large glows into a square. The engine now sizes them from the blur radius. Two trial agents reported this independently.
- **Before the first key:** a property with no static value holds its first key's value. The earlier rule (drift from the default) made elements appear before their entrance.
- **GPU order:** on this laptop Vulkan lists the built-in Radeon 780M first. RIFE took 6.8 s there and 3.3 s on the RTX 5070, so the engine picks the discrete GPU. Thread settings made no measurable difference.
- **Colour:** frames are converted and tagged as BT.709. Extracting stills with ffmpeg needs `in_color_matrix=bt709`, or colours look shifted in the JPEG even though the video is right.

## Limits

- Motion graphics, explainers and stylised scenes only. It cannot make photorealistic footage.
- Emoji are drawn in one colour, because the renderer does not support colour emoji fonts.
- Text in joined or right-to-left scripts is drawn correctly but cannot be animated letter by letter.
- Built-in audio is simple synthesis. It was checked for level, timing and clipping, not judged by ear.
- Only tested on Windows 11. The macOS and Linux font paths and RIFE downloads are untested.
