# Scene format

A scene is one JSON object. Write only the moments where motion changes; the engine fills in every frame.

```json
{"dur":4,"bg":"lin 90 #12203a #35507a","el":[
 {"id":"ball","t":"circle","r":40,"x":200,"y":360,"fill":"#ff6b35","k":{"2":{"x":1000,"e":"back"}}},
 {"id":"title","t":"text","text":"Hello","size":90,"weight":700,"x":640,"y":140,"k":{"1":{"o":0},"1.4":{"o":1}}}
]}
```

**Top level:** `dur` seconds (at most 300) and `el` elements, back to front (both required, or `scenes`, see below), `size` [1280,720] (portrait: [1080,1920]), `fps` 60, `bg` paint or `{"0":"#000","2":"#fff"}`, `cam`, `defs`, `audio` local file path or built-in sound `{"music":"calm","sfx":{"0.5":"pop"}}` (music: calm upbeat tense; sfx: pop whoosh click ding thud rise, several at once as `["thud","ding"]`; `"vol":0.4` beside `music` sets its loudness, 0-1), `mblur` 0-1 motion blur (0.5 is film-like; slower to render).

**Elements** (`t`). Shapes and text are centred on `x`,`y`; origin is top left, y points down. `pts` and `d` are relative to `x`,`y`. Default `fill` is white, so give text on a light background a dark one.

| t | properties |
|---|---|
| circle | `r` |
| ellipse | `w h` |
| rect | `w h`, `cr` corner radius, `base` y of the bottom edge instead of `y` (chart bars), `left` x of the left edge instead of `x` (horizontal bars; `grow` then goes to the right) |
| line | `pts` [[x,y],...], `closed` (then `fill` works too); coloured by `stroke`. `"arrow":24` puts an arrowhead of that length at its end, also on an open `path` (a curved arrow: `"d":"M0 0Q150 -120 300 0"`); with `"in":"draw"` it travels with the tip |
| path | `d`: SVG path data or a shorthand: `circle 80` (radius), `ellipse 90 50`, `rect 200 100` (a third number rounds its corners), `ngon 6 80` (sides, radius), `star 5 100 45`, `heart 90`. Circles start at the top and run clockwise, so a progress ring needs only `trim`. Keying `d` morphs between any two shapes. With only a `stroke` it is hollow |
| text | `text` (`\n` for lines), `size` (default 48; under 24 is hard to read on a phone), `weight`, `font` sans/serif/mono/display, `anchor` l/c/r, `ls`, `italic`, `wrap` max width in px, `box` "24 16 #fff" = padding, corner radius and colour of a box behind the text that always fits it (buttons, labels, chat bubbles: with `"anchor":"l"` they line up on the left), `split` char/word with `stagger` seconds. Emoji are drawn in one colour. For words that change, use one text after another, each with `at`, `in` and `out` |
| group | `el` children, positioned relative to the group. `fill` and `stroke` on a group or `use` colour the children that set neither, and can be keyed; `sw`, `dash` and `cap` pass down too |
| use | `ref` a name in `defs`; `"defs":{"tree":[elements]}` |

**All elements:** `id` (keep it stable), `x y`, `s` scale, `sx sy`, `rot` degrees clockwise, `skew`, `px py` pivot for `rot`, `s`, `sx` and `sy`, measured from `x y` (default 0 0: the centre of a shape, but a group's own origin, so give a group the `x y` of its middle and place children around 0 0; a `line` or `path` turns about its `x y`; a 100px tall bar has its base at `"py":50`, a 200px wide lid its left hinge at `"px":-100`), `spin` degrees per second, `o` opacity, `fill`, `stroke`, `sw` stroke width, `dash` "12 8", `cap` line ends round (default) or flat, `trim` 0-1 draws a line or path on, `blur`, `shadow` "dx dy blur color", `glow` "size color" (any shape, text or group), `trail` 0-2: a tapering tail behind anything that moves, as long as its way in that many seconds (`"trail":0.2` for sparks, rockets, shooting stars), `clip`: only what lies inside this shape is drawn. It takes what `d` takes, around the element's own origin: on a group, `"clip":"rect 300 520 30"` is a phone screen whose list scrolls, a shaft in which doors slide apart, a window or a glass that fills. Keyed from `"circle 0"` to `"circle 750"` it opens like an iris (`1110` at 1920x1080 or 1080x1920). For a torch beam in the dark lay one black ring over the room and move it: `{"t":"path","d":"circle 1500","sw":2760,"stroke":"#000","x":300,"y":300}` leaves a hole of radius 120.
**Paint:** `#hex`, `#rrggbbaa`, `none`, `lin angle c1 c2 ...` (0 is left to right, 90 top to bottom, unlike CSS), `rad c1 c2 ...` from the middle outwards; end on `none` to fade out (soft light).

**Keyframes:** `"k":{"time":{changed props,"e":"ease"}}`. List only what changes; numbers, colours, gradients of the same kind (also in `bg`), `d` and `pts`, `glow`, `shadow` and `dash` all animate. `e` eases the move arriving at that key. Without `e`, motion starts and stops gently and flows through middle keys; use `"e":"lin"` for constant speed. A static value (`"x":200`) counts as a key at 0; otherwise a property holds its first key's value until then. So a single key at 5 changes the value slowly from 0 to 5; for a quick change at 5, key the old value first: `"fill":"#58f","k":{"5":{"fill":"#58f"},"5.3":{"fill":"#3d8"}}`.
**Eases:** `lin in out io in3 out3 expo back bounce elastic hold` (`hold` jumps when the key is reached).

**Fade to black at the end:** the last element, `{"t":"rect","w":1280,"h":720,"x":640,"y":360,"fill":"#000","depth":0,"in":"fade 7 1"}`.

**Enter and exit:** `"in":"pop 0.5 0.4"`, `"out":"fade 3 0.4"` = name, start (counted from the element's `at`), duration (default 0.5; `"fade 2"` starts at 2). Names: `fade pop rise drop left right zoom spin blur grow draw type` (`grow` rises from the base, for chart bars; `draw` animates `trim` for you, gently at both ends; `"type 1 1.5"` types a text letter by letter from 1 to 2.5 s; an ease can follow: `"draw 0.5 9 lin"` (from 0.5, lasting 9 s) keeps pace with a van whose `p` is keyed with `"e":"lin"`; `left` and `right` come in from that side and leave to it; `rise` always moves up, `drop` down). Hidden before `in` and after `out`; without `out` it stays. Both work on groups, so one preset moves or fades a whole group. Something made of parts, such as a plant, grows in one piece as a group with its origin at the base and `s` keyed from 0.05 to 1. With `split`, each piece follows in turn. Prefer these to keying `o` and `s` by hand.

**Gravity:** `"fall":{"floor":600,"bounce":0.7}` drops an element from its `y` at time 0 and bounces its underside on the floor line, with squash and stretch. Optional `g` 2400, `squash` 0.3. Delay the drop with the element's own `at` (add an `in` to hide it until then) and move it sideways with a parent group. Copies made by `rep` start at their own heights and land on the same floor (unless `rep` has `rot` or `s`).

**Throw:** `"fly":{"speed":700,"angle":-90,"spread":60,"g":900}` throws an element from its `x y` at time 0 (its `at`): `speed` in pixels per second, `angle` -90 is up, 0 right; `g` is gravity (0 for smoke that rises). With `rep`, each copy flies its own way within a fan of `spread` degrees in all and at its own speed: sparks, splashes, fireworks (`"spread":360`), confetti cannons. With `"trail":0.3` beside `fly` fireworks look right. For a burst use `spread`, not `rot` in `rep`, which would turn gravity too. `"turn":true` points it where it flies. Copies are hidden until they are thrown; add an `out` if they should burn out. Coins, dice or popcorn land and stay with `"floor":600,"bounce":0.4` in `fly` (the `y` of the ground or table top, where their underside lands). Turn them with `spin`: it stops on a flat side as they come to rest, while `rot` keys would go on turning them. Lava or a fountain that keeps going: `{"t":"circle","r":10,"x":640,"y":330,"fill":"#f61","loop":1.6,"fly":{"speed":750,"spread":50},"rep":{"n":40,"jit":[20,0,1.6]}}`; put the mountain in front of it, later in the list.

**Repeat:** `"rep":{"n":5,"x":120,"at":0.1}` draws n copies; copy i (from 0) is shifted by i × `x`/`y` and delayed by i × `at` seconds (it waits in view until then, unless it has an `in` or is thrown). Also `cols` for a grid, filled row by row with `x` between columns and `y` between rows, `rot` and `s` per copy about the parent's origin (for a ring, offset the element inside a group placed at the ring's centre), `jit` [x,y] random scatter (inside `rep`, like the others). Use it for rain, crowds, trees, stars. `jit` is plus or minus px, stable between renders and different for each element (group parts that belong together); a third value randomises the start by up to that many seconds. Steady rain: `{"t":"line","pts":[[0,0],[0,16]],"x":640,"y":200,"loop":0.8,"k":{"0":{"y":200},"0.8":{"y":600,"e":"in"}},"rep":{"n":50,"jit":[500,0,0.8]}}`.

**Copies with different values:** `rep.vals` lists one value per copy (so `n` is not needed), used instead of the element's own, so a whole chart takes three elements. With `n`, shorter lists repeat: confetti is `"rep":{"n":80,"jit":[600,0,2],"vals":{"fill":["#f80","#08f","#fff"]}}`.
```json
{"t":"rect","x":240,"base":600,"w":110,"cr":8,"in":"grow 0.3","rep":{"x":200,"at":0.15,"vals":{"h":[120,180,300],"fill":["#79c","#79c","#fb0"]}}},
{"t":"text","x":240,"size":32,"in":"fade 0.7","rep":{"x":200,"at":0.15,"vals":{"text":[12,18,30],"y":[450,390,270]}}},
{"t":"text","x":240,"y":640,"size":28,"rep":{"x":200,"vals":{"text":["Mon","Tue","Wed"]}}}
```
A pie is a circle with a stroke as wide as its radius is, twice over; `rot` is where each slice starts (the sum of those before × 360). A smaller `sw` makes a ring:
```json
{"t":"path","d":"circle 90","x":400,"y":380,"sw":180,"cap":"flat","in":"draw 0.3","rep":{"at":0.4,"vals":{"trim":[0.45,0.3,0.25],"rot":[0,162,270],"stroke":["#4cf","#f28","#fb0"]}}}
```

For cards and other groups, names starting with `$` fill placeholders anywhere inside the element:
```json
{"t":"group","x":260,"y":560,"in":"rise 0.5","rep":{"x":190,"at":0.15,"vals":{"$day":["Mon","Tue","Wed"],"$c":["#fd4","#fd4","#9bf"],"$deg":[24,23,15]}},"el":[
 {"t":"rect","w":170,"h":170,"cr":20,"fill":"#0b1d3a66"},{"t":"text","text":"$day","size":28,"y":-55},
 {"t":"circle","r":20,"fill":"$c"},{"t":"text","text":"$deg°","size":30,"y":55}]}
```

**Several scenes:** for longer videos, give `scenes` instead of `dur`. Each has its own clock from 0, its own `bg` (or the top-level one), normal coordinates, and `in`: how it replaces the scene before (default `fade 0.5`; the first one is there at once unless it has `in`; also `left right rise drop zoom blur`, or `cut`). `sfx` times count from the scene's start. `defs`, `audio` and `size` stay at the top level. A scene can have its own `cam`. Elements need no `out`. The video lasts as long as all scenes together. Top-level `el` is drawn over all scenes (a logo).
```json
{"audio":{"music":"calm"},"scenes":[
 {"dur":4,"bg":"#123","el":[{"t":"text","text":"Boil water","x":640,"y":360,"in":"rise 0.3"}]},
 {"dur":5,"bg":"#a63","in":"left 0.6","sfx":{"0":"whoosh"},"el":[{"t":"text","text":"Pour it","x":640,"y":360}]}]}
```

**Counters:** text `"{n} sold"` with `"n":0,"k":{"2":{"n":1200}}` counts up (or down) in whole numbers with commas; `{n:1}` shows one decimal. A score that jumps needs `"e":"hold"` in that key.

**Follow a path:** `"along":"M100 500Q640 100 1180 500"` (any path, also corners with `L`) with `p` keyed 0 to 1. An orbit round 640 360, clockwise from the top: `"x":640,"y":360,"along":"circle 200","loop":4,"k":{"0":{"p":0},"4":{"p":1,"e":"lin"}}` on a group with the planet, its name and its moons. `circle` takes the radius, `ellipse 600 200` (also in `d`) the full width and height, like a ring drawn with `"w":600,"h":200`. `"turn":true` faces the direction of travel. Draw vehicles and animals facing the way they move: for travel to the left, draw them facing right and mirror the group with `"sx":-1`. The path is added to `x y`, so leave those out when it uses screen coordinates. A long group leaves the line in curves, so let each wagon of a train follow the path itself, one behind the other: `"rep":{"n":4,"at":0.4}` on the wagon, with `"e":"lin"` for `p`. All copies wait and stop at the same point, so let the path begin and end outside the picture.

**Time helpers** work on every element, including `use` and `group`: `at` delays its whole timeline (keys, `in`, `out`, `fall`, children), `loop` then repeats that timeline every n seconds, `in` included, so put the entrance of something that beats or flickers on a group around it. Before `at` an element waits in view in its first state (add `"in":"fade 0 0.05"` to hide it until then), but a looping one stays hidden. Looping copies that `rep` delays are already under way at time 0, as in steady rain; to start them one after another, write them as separate elements, each with its own `at`. Key times count from `at` (and from the parent's `at`), so none may be later than `loop` (the last one usually equals it). Scenery that scrolls without end: `rep` with `"x":320` and one copy more than fills the frame, in a group with `"loop":2,"k":{"0":{"x":0},"2":{"x":-320,"e":"lin"}}`, so each round moves by exactly one copy. `show` [from,to] limits visibility and ignores the element's own `at` (a delay from `rep` or a parent does shift it), `osc` {"rot":[amplitude,period,phase,from,to]} adds a sway to the value or its keys (also `x`, `y`, `s` and other numbers; last three optional; `phase` 0-1 is a part of the period, the other times are seconds): a pendulum is a group at its pivot with `"osc":{"rot":[25,2]}`, and labels stay upright outside it.

**Camera** starts at the centre with zoom 1: `"cam":{"k":{"0":{"x":640},"5":{"x":1200,"s":1.3}}}`. `x y` is the point at screen centre, `s` zoom. To stop at a place, key it twice: `"3":{"x":2100},"5":{"x":2100}`. Make ground and scenery as wide and tall as everything the camera passes. `"follow":"earth"` keeps an element centred, even inside moving groups; key `f` from 0 to 1 to glide onto it: `"cam":{"follow":"earth","k":{"5":{"f":0,"s":1},"7":{"f":1,"s":3}}}`. On the top-level elements (of the video or of a scene), `depth` 1 (the default) moves with the world, 0.3 is distant scenery, 0 is pinned to the screen (titles). Scenery at `depth` 0.3 passes 0.3 times as fast, so a star field must be wider than the frame by 0.3 of the camera's way.
