---
name: create-video
description: Create an animated MP4 locally (motion graphics, explainers, kinetic typography, simple character scenes) by writing a compact keyframe scene. Use when the user asks for a video, animation, or motion graphic. Not for photorealistic footage.
---

1. Call the `scene_guide` tool (or read `SCENE.md` in the engine folder).
2. Write the scene with sparse keyframes. Aim for under 1,500 tokens: put repeated art in `defs`, use `osc` and `loop` for idle motion, and key only what changes. For a video of several parts, use `scenes` rather than working out start times yourself.
3. Check composition with `preview_video`, then look at the image. Without the MCP server: `node src/cli.js preview scene.json` in the engine folder, which prints the path of the picture; `times` lists its moments row by row.
4. Fix clipping, overlaps, timing and everything listed under `notes`, then call `create_video` (or `node src/cli.js render scene.json -o out.mp4`).
5. If the result has `notes`, they name problems that are hard to see in a preview, such as text that is cut off, covered or too close in colour to its background. Fix the scene and render again, unless the effect is intended.
6. Give the user the file path, and mention any note that is left.
