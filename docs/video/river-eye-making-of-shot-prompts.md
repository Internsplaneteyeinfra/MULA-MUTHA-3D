# RIVER.EYE — "The Making of a Living River Digital Twin"
## Shot prompts for a video generator (Veo / Sora / Runway / Kling)

Video generators make clips of about 5–10 s, so the 46 s film is cut into **7 shots**.
Each shot **starts on the last frame of the previous shot** (use the tool's *image-to-video* /
*first frame* option with the previous clip's last frame), so the result plays as one
continuous camera move.

**Do not generate the logo or any text with the video AI** — these tools misspell and distort
text. Render the shots clean, then add the PLANET.EYE AI eye logo, "RIVER.EYE" and the tagline
in an editor (After Effects / Premiere / DaVinci / CapCut) using the real logo file.

---

### Global style block — paste at the start of every shot prompt

> Ultra-realistic cinematic 3D architectural visualization, 16:9, 4K. The Mula–Mutha River in
> Pune, Maharashtra, India: a wide, calm, slightly turbid urban river with low green
> embankments, mid-rise Indian concrete apartment buildings along both banks, dense neem and
> rain-tree canopy. Physically based materials, global illumination, soft morning sunlight,
> light atmospheric haze, subtle dark-teal cinematic grade with natural greens. Smooth drone
> camera, no shake, no cuts. Digital effects are thin cyan geospatial lines and soft glows that
> sit on real surfaces — never neon, never cartoon.

### Global negative block — paste at the end of every shot prompt

> No text, no letters, no logos, no watermarks, no cartoon or low-poly models, no floating
> buildings, no objects popping in, no water above the terrain, no camera shake, no cuts,
> no fisheye, no oversaturated neon, no people close to camera.

---

### Shot 1 — The river world appears (0–6 s)

> [Global style] Opening aerial establishing shot. The camera glides forward at about 300 m
> altitude above the Mula–Mutha River at sunrise, the river winding through the frame from
> bottom-centre to the horizon. The riverbanks are bare, flat terrain — no buildings and no
> trees yet, only earth-coloured ground and the flowing river. The sky is clear with a soft warm
> glow; the grade slowly shifts toward dark teal. Empty space is left in the upper-centre sky
> (the logo is added later). Slow, steady forward motion.
> [Global negative]

*Post: fade the eye logo and "RIVER.EYE" (cyan glow) into the upper-centre sky from 2 s.*

### Shot 2 — The city rises (6–13 s)

> [Global style] Continue the same aerial move, descending to about 120 m over the right bank.
> A thin cyan wireframe grid sweeps across the bare ground, tracing the terrain. Concrete
> foundations push up out of the ground along both banks, then columns rise, floor slabs stack
> one by one, walls and windows fill in, and flat roofs close — 6 to 10 storey Indian apartment
> blocks growing upward from the real ground surface. Two tower cranes rotate and lift slabs.
> Light construction dust drifts. By the end, both banks are lined with complete buildings.
> [Global negative]

### Shot 3 — The riverbank comes alive (13–19 s)

> [Global style] The camera lowers to about 30 m and tracks along the left riverbank, buildings
> in the background. Grass spreads across the bare embankment like a wave. Saplings emerge,
> trunks grow upward, branches extend and leaves unfold into full green canopies of neem and
> rain trees along both banks; shrubs fill the gaps. Leaves move gently in the wind, soft
> shadows fall on the grass. Natural growth motion, nothing pops in.
> [Global negative]

### Shot 4 — The bridge is built (19–26 s)

> [Global style] The camera rises to a three-quarter aerial angle facing a traditional Indian
> stone-arch road bridge across the river (grey cut-stone masonry, six semicircular arches,
> solid piers with pointed cutwaters, flat deck with a low parapet railing). Build sequence:
> foundation blocks appear on both banks, stone piers rise out of the water, each arch closes
> stone by stone from the piers to the keystone, deck sections join across the arches, the
> parapet runs along the top. The finished bridge sits naturally in the city with reflections
> in the water.
> [Global negative]

### Shot 5 — The river comes alive (26–32 s)

> [Global style] The camera descends past the bridge to just above the water surface, looking
> downstream. Realistic flowing water with ripples and reflections of the trees and bridge. A
> thin cyan scan line travels under the surface, revealing a soft blue depth gradient of the
> riverbed. Small glowing particles drift downstream with the current. A row of small cyan
> markers lights up one after another along the river centreline into the distance. The water
> stays inside its banks.
> [Global negative]

### Shot 6 — Pollution detection (32–39 s)

> [Global style] Still low over the water. A faint brown-green discoloured plume drifts with the
> current near one bank — subtle and realistic, not a cloud. A cyan scanning beam sweeps across
> the surface; four corner brackets lock onto the plume; the plume area glows soft red-orange.
> A small marker rises above it and thin cyan light lines carry pulses of light from the plume
> up and to the right of frame (where a data panel is added later). Leave the upper-right third
> of the frame visually calm for the panel.
> [Global negative]

*Post: add a compact glass panel upper-right with five rows: BOD · COD · Nitrogen risk ·
Eutrophication · Coliform risk, each with an animated scanning bar. **No numbers** unless you
paste verified values from the app (RIVER REACH panel / JalNetra).*

### Shot 7 — The digital twin is complete (39–46 s)

> [Global style] The camera pulls back and rises smoothly to a high aerial overview of the whole
> completed river corridor: buildings on both banks, green trees, the stone-arch bridge, the
> flowing river. A thin cyan grid briefly sweeps along the entire river corridor and fades. Warm
> sunlight, calm. Hold the final wide shot for 2 seconds with open sky in the upper-centre.
> [Global negative]

*Post: "PLANET.EYE AI" small above, "RIVER.EYE" large with cyan glow, and the tagline
"SEE THE RIVER. UNDERSTAND THE FLOW. PROTECT THE FUTURE." beneath; brighten the eye logo.*

---

### Assembly checklist

1. Render each shot 2–4 times; keep the take with the steadiest camera and no popping.
2. Chain shots: last frame of shot N → first frame of shot N+1.
3. Cross-dissolve 6–8 frames at each join.
4. Add logo, title, panel and tagline in the editor (real logo file, exact spelling).
5. Grade the whole film together (same teal LUT) and export 3840×2160, 25 fps.
6. To use it as the app intro, export H.264 + WebM and replace the stored film file in
   `public/` (I can wire the new file in).
