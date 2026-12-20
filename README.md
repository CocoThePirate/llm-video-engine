# llm-video-engine

Claude writes a short description of a scene with a few keyframes. Your computer turns it into a smooth 60 fps MP4. No paid APIs, no uploads.

It makes motion graphics, explainers, animated text, charts and simple character scenes. It does not make photorealistic video.

A typical 5-8 second clip is a few hundred tokens of JSON and renders in 1-3 seconds at 720p60 on an RTX 5070 laptop. Motion blur (`mblur`) draws several pictures for each frame, so such a clip takes three to five times as long. See [BENCHMARKS.md](BENCHMARKS.md).

## Install

You need [Node.js](https://nodejs.org) 22 or newer and [ffmpeg](https://ffmpeg.org) on your PATH.

### As a Claude Code plugin

The shortest way. Type these in Claude Code:

```
/plugin marketplace add CocoThePirate/llm-video-engine
/plugin install llm-video-engine@llm-video-engine
```

Then restart Claude Code and ask for a video. Videos are saved in a folder `llm-videos` in your project, unless you name another place.

### From source

Needed for Claude Desktop, the command line and the `hybrid` and `rife` modes:

```
git clone https://github.com/CocoThePirate/llm-video-engine
cd llm-video-engine
npm install
npm test
```

Optional, about 430 MB, only needed for `hybrid` and `rife` modes:

```
npm run install-rife
```

## Use it from Claude (from source)

### Claude Code

Open this folder in Claude Code and approve the `llm-video-engine` server when asked. It is already configured in `.mcp.json`, and the `create-video` skill comes with it.

To use it from every project, run this once with the full path to this folder. It needs the `claude` command, which the desktop app does not add to your PATH; if it is missing, [install the Claude Code CLI](https://code.claude.com/docs) or use the Claude Desktop steps below.

```
claude mcp add --scope user llm-video-engine -- node "C:\path\to\llm-video-engine\src\mcp.js"
```

### Claude Desktop

Open **Settings > Developer > Edit Config**, add this to `claude_desktop_config.json`, then restart Claude Desktop:

```json
{
  "mcpServers": {
    "llm-video-engine": {
      "command": "node",
      "args": ["C:\\path\\to\\llm-video-engine\\src\\mcp.js"]
    }
  }
}
```

If the file already has an `mcpServers` section, add only the `llm-video-engine` entry to it.

Then ask for something like: *"Make an 8 second video explaining how rain forms, with calm music."*

### Tools

| tool | what it does |
|---|---|
| `scene_guide` | returns the scene format |
| `preview_video` | renders a few moments into one small JPEG |
| `create_video` | renders the MP4 and returns its path and timings |

Replies contain paths, numbers and short notes only, never image or video data. Notes point out problems Claude cannot see, such as text that runs off the frame, overlaps other text, is covered or is too close in colour to its background, an element that never appears, or ground that ends where the camera goes.

## Use it from the command line

```
node src/cli.js preview benchmarks/ball.json
node src/cli.js render benchmarks/ball.json -o ball.mp4
```

If a render is killed, for example by closing Claude in the middle of one, hidden files named `.lve-...` can stay beside the output. The next render into that folder removes them.

## The scene format

[SCENE.md](SCENE.md) is the full guide. A bouncing ball with squash and stretch:

```json
{"dur":3,"bg":"#1b2a4a","el":[
 {"id":"ball","t":"circle","r":50,"x":640,"y":130,"fill":"#ff6b35","fall":{"floor":600,"bounce":0.7}}
]}
```

Longer videos, up to five minutes, are made of several `scenes`, each with its own clock, background, camera and transition; see `examples/flight.json`.

## Modes

| mode | how frames are made | when to use it |
|---|---|---|
| `vector` (default) | every frame is drawn from the interpolated scene | always, unless you are experimenting |
| `hybrid` | half the frames are drawn, RIFE fills in the rest | comparison; slower on every benchmark so far |
| `rife` | RIFE works from 2 frames a second | shows why sparse neural interpolation fails on large motion |

If RIFE is missing or fails, the engine uses vector mode and says so in `notes`. [NOTES.md](NOTES.md) explains the choice.

## Disk use

Vector mode streams frames straight to ffmpeg and writes no image files. RIFE modes use a temporary folder in `interpolated/` that is deleted after each render, even on failure. Scenes whose images could need more than 20 GB (for example over 80 s at 720p60, or 9 s at 4K60) use vector mode instead. The engine refuses to render with less than 5 GB free.

## Known problems

The open ones are listed at the end of [NOTES.md](NOTES.md#open-issues). It has only been tested on Windows 11.

## Layout

- `src/scene.js` scene validation and drawing, `tween.js` easing and keyframes, `path.js` shapes and morphing, `presets.js`, `physics.js`, `fonts.js`, `colors.js`, `glow.js`, `audio.js`
- `src/readable.js` finds text that cannot be read, `raster.js` parallel rendering, `pipeline.js` video output, `mcp.js` and `cli.js` entry points
- `examples/` finished scenes to copy from: bar charts (upright and lying), a pie chart, a history of flight in four scenes, a vertical quiz, a sorting algorithm, an erupting volcano, a line chart, a flow chart with arrows, a phone chat with bubbles that fit their text, a rain explainer, a planet tour, a weather report, a rocket launch and a vending machine (cut-off windows, things that land)
- `.claude-plugin/` the plugin, `.claude/skills/` its skill
- `benchmarks/` test scenes and timing history, `scripts/` benchmark, report, fuzzer (`npm run fuzz -- 60 1`: seconds, seed) and RIFE installer

## License

[MIT](LICENSE)
