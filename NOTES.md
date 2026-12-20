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
- **Font switching:** when one fallback font holds every character of a line, resvg draws the whole line in it. A bold title with a star lost its bold, and serif text with an arrow turned sans. Lines are now split by what the font file really contains (its cmap table). Borrowing single letters looks bad inside words, so a text whose letters a font lacks (Vietnamese in Georgia) is set in the matching sans as a whole.
- **Measuring text in batches (dropped):** loading the fonts once for many strings sounded faster, but was 3 times slower for a Japanese paragraph and 2 times for an English one, because far more text is measured than is needed. One by one, a Japanese caption takes 0.9 s and an English paragraph 0.13 s.
- **Wide glows:** a blur holds no fine detail, so glows of radius 8 and up are computed at 6 pixels per radius and scaled up. Planets renders 36% faster and weather 18%. At 4 pixels per radius the difference started to show. Only blurs of 8 real pixels and up use this (in previews the filter is faster), within 64 MB per frame, because resvg unpacks the picture again for every copy. The filter lays the glow down twice; doing that in the small picture, and cutting off its empty surroundings, made a glowing line of split text 4.7 times faster again. Crop the finished picture: computing the blur on a smaller canvas changes it. Steeply skewed shapes keep the exact filter: the renderer blurs in screen directions, the small picture in the shape's own.
- **Text outlines:** even with few fonts, loading them was over half the cost of a frame with text. Text seen twice is now converted to outlines once and reused, which made the example scenes 30-60% faster. Outlines are stored without their position, because a word beside a counter moves as the number gets wider.
- **Counters:** a number that changes every frame loaded fonts for every drawing, and with motion blur 8 times a frame, which also kept the workers waiting for each other (5.5 of 12 busy). Digits never change shape, so a text with numbers is now put together from outlines of its digits and the stretches between them, with the kerning of each neighbouring pair measured once. A test compares widths and pixels with the font in every face. Spacing so tight that a character has no width left is an exception, because resvg then leaves that character out.
- **Colour names:** resvg draws names it does not know as black without an error, so scenes are checked against the full CSS list and only hex reaches it.
- **RIFE timing, looping, pivots, notes:** two independent reviews found 24 bugs that the tests had missed, most of them wrong pictures without any error. Each has a regression test in `tests/review.test.js` or `tests/review2.test.js`.
- **Native crash:** resvg panics and ends the whole process when an element with a filter (glow, blur, shadow) is several canvas widths off screen. Just outside the frame is fine. The engine leaves out anything off screen, and each MCP render runs in its own process so a crash cannot take the server down. Found by `npm run fuzz`.
- **Layers:** the reason behind most of those crashes: resvg draws a group with opacity or a filter on its own layer, which starts at the group's far edge, and panics when something inside lies more than two frames from that edge, even if it is in view. So layers start less than half a frame outside the picture, and nothing further out than that is kept. Boxes of turned or skewed shapes are larger than the shapes, so every see-through element that reaches half a frame outside gets a limit, and turned groups get theirs in screen coordinates. The fuzzer missed this for a long time, because it rarely wrapped a scene in a large see-through group and drew no letters. It now does both.
- **Extreme sizes:** resvg also crashes on huge shapes, and a blur under a strong zoom once asked for 427 GB of memory. Single values are limited, filter areas are cut to the visible part, and shapes above ten million pixels are left out.
- **Check the checker:** the first fuzzer's random numbers repeated after about 10,000 draws, so its long clean runs kept testing the same scenes. The replacement found three more native crashes in under a minute.
- **Crashes are not enough:** the fuzzer only noticed crashes, so a wrong picture could pass. Every fifth case now also draws the frame without the shortcuts (text outlines, small glow pictures) and compares. The first run found the skewed glows above within a minute, which the hand-written tests had missed.
- **Test the limits of tests:** a limit on how many pixels may differ proves little by itself. A test now checks that text a twentieth of a pixel off would exceed it.
- **Landing of groups:** a falling group lands on the parts that are seen before it first touches the floor and for at least a third of the time after. Looking only at time 0 let a leg that popped in late sink through the floor; looking only at the moment of landing did the same with a blinking light, and left a group hovering above its own puff of dust.
- **Turned glows:** the small glow picture also differed visibly from the exact filter for turned groups with uneven scale, or with a shadow inside. Those use the exact filter now.
- **Files in use:** Windows cannot replace a file that a player has open. The finished render used to be thrown away at that last step; it is now saved beside the old one as `name-2.mp4`, with a note.
- **Process numbers are reused:** a test that looked for leftover processes by parent number once listed Steam, whose parent had ended long ago. A child must also have started after its parent. Never stop processes found by parent number alone.
- **Text nobody can read:** a small model wrote ten scenes from the guide alone. All were valid, but one had white text on cream and one a number behind a heart, which the model could not know. Some moments (8 to 24, by length) are now drawn with and without their text and compared, beside the encoding: about 0.1 s for ordinary scenes full of text, 1.4 to 2.5 s for the heaviest ones tried (40 glowing circles, 60 huge texts). No new moment is started after 4 s, or 1.5 s in a preview. Over 43 scenes it named the four with such a problem and no others. Brightness decides first; a difference in one colour channel alone let white on light blue pass.
- **Several scenes:** asked for a 30 s video, a small model built each scene as a group with a full-size rectangle, coordinates around the centre and start times worked out by hand. `scenes` does that arithmetic. In sliding transitions only the contents move and the background fades in place; moving both left a strip of the old scene at the edge.
- **Hard cuts and RIFE:** RIFE melts the two scenes around a cut together (6.5 dB against the exact picture, up to half a second in `rife` mode). The frames between the two source pictures around a cut are therefore drawn, not interpolated; the worst frame is now 46.8 dB in `hybrid` and 32.9 dB in `rife` mode. Vector mode never had this problem.
- **Camera per scene:** it moves the elements of its scene and leaves the background and the other scenes alone. Checked by drawing 42 scenes both alone and as the second of three scenes: no visible difference in 1,161 pairs of frames.
- **Scenery that ends too soon:** in a small model's city video the road and the lawn ended inside the picture while the camera passed. Shapes that span the frame and reach its edge are now followed while the camera moves, and a note says when an end shows. It named those two and nothing in the other camera scenes tried.
- **Length limit:** 300 s, tested with a 299 s video of 46 scenes at 720p60: 73 s to render, 3 GB of memory at most, sound and picture equally long. The total number of pixels may not exceed two minutes of 4K at 120 fps, so that no render runs into the 30-minute time limit. The RIFE modes still refuse more than 20 GB of temporary images.
- **Split text** is placed letter by letter; each letter now keeps the kerning to the one before it ("To", "AV"), as in text that is not split.
- **See-through stops in gradients:** a bare `none` takes the colour beside it, but `#f800` keeps its own orange. Treating both alike made a light jump to its new colour in one frame.
- **RIFE input format:** RIFE turns PNGs with an alpha channel into noise. Give it RGB.
- **Boxed glow:** filter areas sized as a percentage of the element cut large glows into a square. The engine now sizes them from the blur radius. Two trial agents reported this independently.
- **Before the first key:** a property with no static value holds its first key's value. The earlier rule (drift from the default) made elements appear before their entrance.
- **GPU order:** on this laptop Vulkan lists the built-in Radeon 780M first. RIFE took 6.8 s there and 3.3 s on the RTX 5070, so the engine picks the discrete GPU. Thread settings made no measurable difference.
- **Colour:** frames are converted and tagged as BT.709. Extracting stills with ffmpeg needs `in_color_matrix=bt709`, or colours look shifted in the JPEG even though the video is right.

## Limits

- Text that starts to leave before its last letter has arrived is not checked for readability, because it is never there as a whole.
- Split Japanese and Chinese text that is right-aligned sits about 1.5 px off compared with text that is not split.
- A wide blur inside a see-through group with a glow of its own can look slightly different from the exact filter (measured: 0.4% of values, by at most 35 of 255; one case in about 9,800 random scenes).
- The shadow of a group is lost when its children lie more than about half a frame outside the picture, even if the shadow itself would reach into it. Set the shadow on the children instead. Drawing them would risk the native crash described above.
- Motion graphics, explainers and stylised scenes only. It cannot make photorealistic footage.
- Emoji are drawn in one colour, because the renderer does not support colour emoji fonts.
- Text in joined or right-to-left scripts is drawn correctly but cannot be animated letter by letter.
- Built-in audio is simple synthesis. It was checked for level, timing and clipping, not judged by ear.
- Only tested on Windows 11. The macOS and Linux font paths and RIFE downloads are untested.
