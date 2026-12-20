# Engineering notes

## Why vector interpolation is the default, not RIFE

The original idea was to render 1-2 keyframes a second and let RIFE invent the frames in between. It was tested on all five benchmarks (`iter-0`, mode `rife`) and it does not hold up:

- RIFE only sees pixels. If a ball bounces between two anchors, nothing in the images says so. In the ball benchmark the ball is missing about halfway between some anchors (frames 14 and 74) and clearly too high in others (frame 44).
- RIFE is trained on neighbouring video frames, where things move a little. Anchors half a second apart are far outside that.
- It was also slower: 10-17 s a clip, against 1-3 s for vector mode.

The first test was partly unfair: the anchors were drawn at slightly wrong times, so some of the height errors were ours. Measuring RIFE with a moving dot showed that output frame i sits at input position i * inputs / outputs. With that corrected, and one extra anchor so the last half second no longer freezes, the ball still goes missing, so the conclusion stands.

The scene already says what moves where, so the engine interpolates that description and renders every frame exactly. The LLM still writes only sparse keyframes, so the token saving is the same.

RIFE remains available as `hybrid`: real renders at half the frame rate, RIFE fills the other half. Motion between those frames is small, so it looks close to vector mode (median 53 dB PSNR on the planets example, 43 dB before the timing fix), but it is slower on every benchmark. It is there for comparison and for future scenes that are expensive to draw.

SSIM is not a useful judge here. Sparse RIFE scored 0.995 against vector mode on a clip where the ball was missing in places, because the background dominates the score. Look at frames instead.

## Findings worth remembering

- **Font families:** resvg registers `ariblk.ttf` as "Arial", not "Arial Black". Asking only for "Arial Black" silently falls back.
- **Font loading:** resvg reloads fonts for each image, so each frame names only the files it needs. A test checks that this draws the same pixels as loading them all.
- **Memory:** resvg's native memory is only freed when Node returns to its event loop, and every read of `image.pixels` copies the whole picture. Test loops that ignored this reached tens of GB and used up the memory of the whole PC. The fuzzer now pauses after every case and stops itself at 2 GB. Ordinary rendering was not affected, because its workers return to the event loop after each frame. Motion blur draws 8 moments per frame and now pauses between them: 4K with blur peaks at 6.3 GB instead of 9.1 GB, with identical pictures.
- **Font switching:** when one fallback font holds every character of a line, resvg draws the whole line in it. A bold title with a star lost its bold, and serif text with an arrow turned sans. Lines are now split by what the font file really contains (its cmap table).
- **Measuring text in batches (dropped):** loading the fonts once for many strings sounded faster, but was 3 times slower for a Japanese paragraph and 2 times for an English one, because far more text is measured than is needed. One by one, a Japanese caption takes 0.9 s and an English paragraph 0.13 s.
- **Wide glows:** a blur holds no fine detail, so glows of radius 8 and up are computed at 6 pixels per radius and scaled up. Planets renders 36% faster and weather 18%. At 4 pixels per radius the difference started to show. Only blurs of 8 real pixels and up use this (in previews the filter is faster), within 64 MB per frame, because resvg unpacks the picture again for every copy.
- **Text outlines:** even with few fonts, loading them was over half the cost of a frame with text. Text seen twice is now converted to outlines once and reused, which made the example scenes 30-60% faster. Text that changes every frame is left alone, because converting it would not pay.
- **Colour names:** resvg draws names it does not know as black without an error, so scenes are checked against the full CSS list and only hex reaches it.
- **RIFE timing, looping, pivots, notes:** two independent reviews found 24 bugs that the tests had missed, most of them wrong pictures without any error. Each has a regression test in `tests/review.test.js` or `tests/review2.test.js`.
- **Native crash:** resvg panics and ends the whole process when an element with a filter (glow, blur, shadow) is several canvas widths off screen. Just outside the frame is fine. The engine leaves out anything off screen, and each MCP render runs in its own process so a crash cannot take the server down. Found by `npm run fuzz`.
- **Layers:** the reason behind most of those crashes: resvg draws a group with opacity or a filter on its own layer, which starts at the group's far edge, and panics when something inside lies more than two frames from that edge, even if it is in view. Oversized layers are now cut to the visible part.
- **Extreme sizes:** resvg also crashes on huge shapes, and a blur under a strong zoom once asked for 427 GB of memory. Single values are limited, filter areas are cut to the visible part, and shapes above ten million pixels are left out.
- **Check the checker:** the first fuzzer's random numbers repeated after about 10,000 draws, so its long clean runs kept testing the same scenes. The replacement found three more native crashes in under a minute.
- **RIFE input format:** RIFE turns PNGs with an alpha channel into noise. Give it RGB.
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
