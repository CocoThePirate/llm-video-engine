---
name: create-video
description: Create an animated MP4 locally (motion graphics, explainers, kinetic typography, simple character scenes) by writing a compact keyframe scene. Use when the user asks for a video, animation, or motion graphic. Not for photorealistic footage.
---

1. Read `SCENE.md` in the engine folder (or call the `scene_guide` tool).
2. Write the scene with sparse keyframes. Aim for under 1,500 tokens: put repeated art in `defs`, use `osc` and `loop` for idle motion, and key only what changes.
3. Check composition with `preview_video`, then look at the image. Without the MCP server: `node src/cli.js preview scene.json`.
4. Fix clipping, overlaps and timing, then call `create_video` (or `node src/cli.js render scene.json -o out.mp4`).
5. Give the user the file path and mention any `notes` in the result.
