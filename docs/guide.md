# Owlnest — full guide

🇫🇷 [Version française](guide-fr.md) · ← [Back to the README](../README.md)

- [Creating your home](#creating-your-home)
- [Drawing your home](#drawing-your-home)
- [Floors and stairs](#floors-and-stairs)
- [Look](#look)
- [Importing your floor plan](#importing-your-floor-plan)
- [Exploring your home](#exploring-your-home)
- [Scene navigation](#scene-navigation)
- [Anchors](#anchors)
- [Openings](#openings)
- [Effects](#effects)
- [Camera views](#camera-views)
- [Reactions](#reactions)
- [Environment](#environment)
- [Rendering and appearance](#rendering-and-appearance)
- [Keyboard shortcuts (edit mode)](#keyboard-shortcuts-edit-mode)
- [Full YAML reference](#full-yaml-reference)

---

## Creating your home

Click **Create my home** on the card, or **Create my home** in the plan editor. The home is built in front of you in 3D, furnished, with your real lights and devices already in the right rooms. Pick the way that suits you:

- **From my rooms**: Owlnest uses the areas of your Home Assistant, their floors and their lights. It does not know their sizes: give the surface of your home, or one measurement, and everything follows.
- **Describe it**: "A 70 m² flat with an open kitchen, two bedrooms, a bathroom and a balcony". Owlnest understands and draws by itself, without any AI and without sending anything. **Another layout** shows another layout.
- **From a photo** (**I have a photo of the plan** while no AI is connected): a floor plan, a scan, a screenshot or a sketch by hand. It takes an AI to read it: the one connected to your Home Assistant (Google Gemini, Claude, ChatGPT, Ollama), or the one you already use, by copy and paste. In that case a free account is enough.
- **Use an AI**: by copy and paste, or by talking to yours while the home appears on the card. See below.
- **Templates and blank page**: start from a studio, a flat or a house and push the walls, or draw everything yourself.
- **Paste a link**: a home drawn in the [online demo](https://mestrieesteban.github.io/ha-owlnest/?lang=en), or shared by someone. Paste it where you would describe your home.

Then check one measurement: change the width of a single room, and the whole home follows. You can also ask for a change in a few words ("add an office", "90 m²", "no garage"). Nothing is saved until you choose **Keep**, and everything can still be edited afterwards. For a first home, the card then shows **Edit my home**: walls, furniture, devices and look.

### Your devices come along

Owlnest looks at the area of each device in Home Assistant and puts it where you would look for it: the TV on its stand, the coffee machine in the kitchen, a shutter in front of its window, temperatures in their rooms. A door or a window with a sensor is linked to it, so it opens in 3D when it opens for real. Switch **My devices** off to start with lights only.

The machines Home Assistant knows of are drawn with the rest: a radiator in each heated room, under the window if it fits, the washer and the dryer, the bedroom TV, the fireplace, the aquarium.

If your home already has devices on it, they follow their room when you draw it again or ask for a change, and so do your saved viewpoints and door sensors.

### Sharing your home

In the plan, open **My home**, then **Share my home**. Your whole home fits in one link: anyone can open it in 3D in a browser, without installing anything, or paste it in their own card.

The link holds the walls, the furniture and the names of the rooms. Nothing from Home Assistant is in it: no device, no setting, and not the photo of your plan. The home is written after the `#` of the address, a part that browsers never send to the website.

### Using an AI

Tap the pencil, then **AI**: you will find **What you can ask**, with a sentence ready to tap for each thing, and four ways to do it, each with its steps in pictures. What is already done is marked **Done**.

**You never have to open your home to the internet.** It depends on who calls whom:

| Way | Home reachable from the internet? | Who it suits |
|---|---|---|
| Copy and paste with Claude, ChatGPT or Gemini | No | Everyone, even with a free account |
| AI connected to Home Assistant (Gemini, Claude, ChatGPT, Ollama) | No: Home Assistant calls it | Doing everything from the card: drawing, creating automations, asking questions |
| Tool installed on your computer, such as Codex or Claude Code | No: the computer talks to Home Assistant on your network | People who already use them |
| Claude or ChatGPT app or website, live | Yes, over https | Talking to the AI and watching the home change |

**The simplest, with nothing to open:** in the **AI** tab, choose **Draw from a photo**, or **Change my home** to write what should change. If no AI is connected, the card gives you two choices:

- **Connect an AI, once.** Create a key on the site of Google Gemini (it has a free plan), Claude or ChatGPT, then add it to Home Assistant. The card notices by itself and carries on with your photo. After that, everything happens on the card.
- **Copy and paste this time.** Tap ChatGPT, Claude or Gemini: the text is copied and the site opens. Add the photo, send, then paste the answer on the card. **Copy the photo** saves you from looking for it again, if your Home Assistant opens in https.

In every case, except with an AI running at home such as Ollama, the photo and the description go to the company behind the AI. What stays closed is the access to your Home Assistant.

### Talking live to Claude or ChatGPT

Your assistant can draw the home, change it and place your lights, through the MCP server built into Home Assistant. There is no key to buy. In the **AI** tab, open **I pay for Claude or ChatGPT**: the steps already in place are marked **Done**.

1. **Make your home reachable.** Their apps answer from the internet, even Claude's desktop app, so Home Assistant needs an https address that works from outside: Home Assistant Cloud, or your own domain name.
2. **Add the MCP server** in **Settings → Devices & Services → Add Integration → Model Context Protocol Server**. If it asks what to share, pick **Owlnest**. If you already have it, the card tells you when Owlnest is missing from it, and **Add Owlnest** puts it in without changing anything else (Home Assistant 2026.10 or later; before that, remove the server and add it again).
3. **Connect yours.** In the settings of Claude or ChatGPT, add a custom connector with the address shown on the card (`https://your-address/api/mcp`), then log in to Home Assistant with an administrator account.
4. **Talk to it, with your photo**: "Here is the floor plan of my home. Draw it in Owlnest."

<details>
<summary>Without the internet, with a tool on your computer</summary>

The tab **AI → I use Claude Code or Codex** prepares the line to copy, with the right address.

Do step 2, then give the tool the local address of Home Assistant. The computer has to be on the same network.

- **Codex**: `codex mcp add homeassistant --url http://homeassistant.local:8123/api/mcp`, then log in on the page that opens.
- **Claude Code** refuses to log in through that page on an http address. Create a long-lived access token in your Home Assistant profile, then: `claude mcp add --transport http homeassistant http://homeassistant.local:8123/api/mcp --header "Authorization: Bearer YOUR_TOKEN"`

This token has the same rights as your account: do not share it, and delete it when you no longer need it.

</details>

What it draws is only a proposal: it shows up on your card, and you keep it or not. It never changes a saved home by itself.

> The MCP server also lets the assistant use what you expose to Assist in Home Assistant. Choose what you share in **Settings → Voice assistants → Expose**.

---

## Drawing your home

<p align="center">
  <img src="../assets/draw.gif" alt="Starting from a template, adding a window and pushing a wall while the 3D follows" width="700" />
</p>

Click **Draw my home** on the card, or tap the pencil, then **Walls and rooms**. The plan is on the left, the 3D on the right; **Plan**, **Plan + 3D** and **3D** switch between them.

- **Start**: a blank page, a template (studio, one or two bedrooms, house, furnished), or **From a picture**: load a plan or a photo, set its scale by measuring one known length, and draw on top.
- **Room** (R): drag a rectangle. **Wall** (M): click point after point, type a length on the keyboard if you like, close on a corner to finish. **Boundary** (L): an invisible line that splits an open space into two rooms (an open kitchen and a living room).
- **Door** (P), **Window** (F), **Slider** (B), **Opening** (O): click a wall. Drag them along the wall; flip the hinge side or the side they open towards in their bubble.
- **Furnish** a room in one tap: select it and choose **Furnish this room**, or **Furnish every room** in **My home**. Doors stay clear and you can walk around. **Another layout** tries something else.
- **Furniture** (N): more than 200 pieces, by room. Drag one onto the plan; it snaps to walls and corners, and a small object dropped on a table rests on it (hold Alt to place freely). **My furniture** takes your own GLB or OBJ files. A lamp can be linked to a Home Assistant light: its shade lights up with it.
- **Select** (V): drag a wall, a corner, a door or a piece of furniture. A room on its own moves as a block. Double-click a room to rename it, right-click for more. **Eraser** (E) removes what you click.
- Select a room to set its floor (plain, wood, tiles, concrete, carpet), its colour and its wall colour.
- **My home**, with nothing selected: wall height and thickness, the picture to trace, and the Sweet Home 3D import.

Everything is saved as you draw; **Ctrl+Z** and **Ctrl+Y** undo and redo.

> Name your rooms like your Home Assistant areas: in **Devices**, **Place the devices of each room** then puts every light, sensor and switch of an area in the plan room of the same name.

### Shutters, blinds and curtains

A shutter, blind or curtain from Home Assistant, placed in a room, covers the nearest window and moves in 3D with the real one, at the right height. Owlnest knows roller shutters, slatted blinds, fabric blinds, curtains and awnings.

One motor for three windows, or a window that should stay bare? Tap the window in the plan, then choose in **Shutter, blind or curtains**: **Automatic**, a given device, or **None**.

Some motors never tell where they are. Owlnest then shows the last order that went through Home Assistant. An order given with the remote of the shutter is unknown to it.

### Devices come alive

The TV shows the artwork of the film and lights up the room, the laundry turns in the machine, the radiator glows when it heats, the robot vacuum does its round. Nothing to set: a device placed on its piece of furniture, or kept in the same area of Home Assistant, brings it to life. Touch the furniture to open the details of the device. That touch does not control anything.

- A piece of furniture follows the wrong device? Tap it in the plan and change **Comes alive with**.
- To stop everything, switch **Living devices** off in **Look → House**.
- When in doubt, nothing moves. A plug that is always on does not tell that the washer is running; its "running" sensor or its power does.
- The round of the robot is plausible, not exact: Home Assistant tells that it is working, sometimes in which room, never at which spot.
- Nothing moves on a modest tablet, to keep it smooth.

---

## Floors and stairs

<p align="center">
  <img src="../assets/floors.gif" alt="Adding a floor and a staircase, then switching floors on the card" width="700" />
</p>

- **Add a level** with **+** in the floor bar, at the top left of the plan. **Floor above** copies the walls and rooms of the level below; remove or move what changes. The level below shows as a dashed ghost so you draw right above it. Tap the active level to rename it.
- **Basement** goes under the ground, with the outer walls of the house. If you drew your basement first, tap the level you enter from and choose **This is street level**: the levels below go under the ground.
- **Stairs** (H): click where they start. In their bubble, choose the **shape** (straight, L-shaped, U-shaped, spiral), the side they **turn** to, the **width** (or the **radius** of a spiral) and the **slope** (gentle, normal, steep). The number of steps and the length follow from the height: steps are never taller than 20 cm. **Rotate** turns them a quarter, **Turn around** reverses the way up.
- The floor above gets an **opening** with a **railing**, open on the side where you arrive. On its plan, the opening is shown crossed out.
- On the card, the floor switch in the rooms bar moves between floors; the floors above the one you look at are hidden. A pitched roof shows on the top floor, with walls up.
- A room with low walls (under 1.3 m, like a balcony) stays open to the sky; a flat roof gets a parapet.

---

## Look

<p align="center">
  <img src="../assets/look.gif" alt="Trying house styles, then turning around the house with its roof" width="700" />
</p>

Pencil → **Look** gathers everything you see. **Show all options** adds the fine settings.

- **Ready-made styles**: light render, brick, timber, stone, modern, dark. One tap sets the facade, the plinth, the roof, the garden and the ground colour.
- **House**: facade colour and material (smooth, render, brick, timber, stone), a darker plinth, the roof (open to see inside, or pitched) and its covering (clay tiles, slate, zinc). These belong to the drawn home and apply to every floor.
- **Grounds**: a garden (none, a few trees, lush), the ground style (square, disc, podium, infinite, none), its colour and size, a transparent background.
- **Sky and light**: the sky, the sun and ambient intensity, exposure and shadows, then the real sun, the compass, the weather and the time simulation (see [Environment](#environment)).

The sky is **Automatic** by default: clear in sunny weather, a few clouds when it is partly cloudy (or with no weather entity), overcast when it rains or snows, white in the fog, and it follows day, dusk and night, with the moon and the stars. **Clear** and **Clouds** keep the same sky whatever the weather; **Dark studio** is a plain dark backdrop; **Simple** is the previous plain gradient.

---

## Importing your floor plan

[▶ Watch the import video](https://www.youtube.com/watch?v=4hBuNCvALFA) (2 min).

Drop your plan onto the card, or click **Import my floor plan** (demo banner, or the editor's **Settings** tab, with all options shown) and pick the files. The card accepts:

- the folder exported by **Sweet Home 3D** (**3D view → Export to OBJ format**), its files selected together, or a zip of it;
- a `.glb` file. A `.gltf` cannot be imported as is: export a `.glb` instead.

The conversion happens in your browser, textures included. The model is then sent to Home Assistant, stored in `config/owlnest/models/` and shown right away. Only administrators can import; the limit is 300 MB.

### Lightening a heavy plan

When a plan is heavy for a wall tablet (over 150 000 triangles, or textures larger than 1024 px), the card offers to lighten it before converting, and shows the expected gain:

- **very detailed small objects** (dishes, plants, taps) are simplified, within 1 % of their size;
- **large textures** are reduced to 1024 px.

Walls, floors, doors and windows are never touched, so openings and anchors stay exact. The option is unchecked by default; the card remembers your last choice.

### Doors and windows found for you

Sweet Home 3D names the hinges and the moving parts of its doors and windows. On import, the card turns each door and window into a ready-made opening: hinges on the right side, opening towards the inside of the home, sliding panels towards each other. Cupboard and appliance doors are left out. You only pick the sensor of each opening in the **Openings** tab.

If the scene already has openings, the card asks: **Keep mine**, **Add the new ones**, or **Replace**. Replacing keeps the sensor, name, colours and direction of every door or window that is still there, and removes the openings of the previous model. The same choice is in the **Openings** tab.

### Importing again

Drop your plan again after editing it in Sweet Home 3D: anchors, reactions, cards and camera views are kept, and the camera frames the new model. Importing over the demo house starts from a clean scene. An imported plan takes precedence over the card's `model_url`.

---

## Exploring your home

**Explore**, at the bottom of the card, offers other ways to look at your home and to live with it. It only lists what works in yours: no light moods without a lamp in place, no invisible view without a temperature or energy sensor. You can try all of them in the [online demo](https://mestrieesteban.github.io/ha-owlnest/?lang=en) before installing anything. The views that need walls and rooms require a home drawn as a plan: an imported `.glb` model has no walkthrough, invisible view, Christmas or 3D print.

### Walk through it

The camera comes down to the front door, the door opens and you are home, at eye level. Tap the floor to walk, a door to go through it, a staircase to take it. Arrow keys work too. Your devices stay live: you switch the living room on from the living room. **Guided tour** goes around by itself, and the camera next to it makes a video of it.

### Relive the day

The last 24 hours of your home in one minute: lamps come on, doors open, the sun crosses the sky, and each event shows up at its time. Drag along the time bar to reach a precise moment, or go back to previous days. Owlnest reads the history of Home Assistant, which keeps ten days by default. You can turn it into a video of about 25 seconds. Nothing is controlled meanwhile: this is the past.

### See tomorrow

The same time bar, past the present moment: the next 24 hours, then the whole day of tomorrow. Owlnest gathers what is already known: your automations that start at a given time or with the sun, the weather forecast, and your habits of the last eight days. The living room lights up around 6 pm, the shutters come down at sunset, the snow in the forecast covers the garden.

For each event, the bar tells where it comes from: "usually", or the name of the automation. An amber triangle marks the automations. Your Saturday is not your Monday, and Owlnest knows it.

This is a forecast: nothing is controlled. It needs at least two days of history, and when in doubt nothing moves.

### Talk to your home

**Talk**, at the bottom of the card, opens a field. Type or say what you want, and the house shows it.

- **Ask**: "Where is it the coldest?", "What is on?", "Will it rain?", "Is everything ok?", "I'm leaving".
- **Tell**: "Turn off the kitchen", "Close the bedroom shutters", "Set the office to 19 degrees". **Undo** puts everything back.
- **Create an automation**: "When the front door opens, turn on the entrance", "Every evening at 10 pm, turn everything off". The sentence becomes an automation, and you read it before choosing **Create**.
- **Move around**: "Show the bedroom", "Show me yesterday", "What will happen tonight?", "A cosy mood in the living room".

The card understands these sentences by itself, without any AI and without sending anything. It only acts when it understood every word.

**With an AI connected to Home Assistant**, you can also ask in your own words:

- **An automation in several steps**: "In the evening, if the TV is off, close the shutters, then turn off the living room five minutes later".
- **Ideas**: "Which automations would suit my home?"
- **A reaction of the screen**: "Show the entrance when the door stays open".
- **A change to the home**: "Add a bathroom next to the bedroom".
- **Help**: "Where do I change the colour of the walls?"

The AI suggests, and nothing happens without your agreement. The card checks that each device exists and can do what is asked, then writes by itself what will happen. Answer **yes**, or correct it: "make it 10 pm". The AI gets your sentence, the names and states of your rooms and devices, and the names of your automations. Creating an automation or a reaction requires an administrator account.

Without a connected AI, or when the request is not for it, the sentence goes to the assistant you chose in Home Assistant. Unlocking a door or opening the garage always asks for confirmation.

Browsers only give the microphone to https pages. Without https, the field works with the keyboard.

### Light moods

Cozy, Cinema, Reading, Sunset: the house lights up in 3D and your real lamps do not change. Pick a room, set the brightness, tap a lamp to leave it out. **Turn it on for real** sends the mood to your lamps, **Save** makes it a Home Assistant scene. You can preview your existing scenes in the same way.

### Automations

Your automations become arcs of light, from what triggers them to what they control. When one of them runs, a spark travels along its arc. Tap a device to see its automations, pause them or run them.

To create one, draw a line between two devices, or tap one and then the other. The sun, a time, comings and goings and your phone are at the top of the screen. The sentence writes itself: "When Front door opens, turn on Terrace wall light". Adjust it, choose **Try it** to see what it will do, then **Create**. It is a real automation, which you can open afterwards in the Home Assistant editor. **Ideas** suggests the ones you are missing, based on your devices. **Write it** opens the conversation: say when, then what. Creating one requires an administrator account.

### See the invisible

Heat, humidity, air, energy, presence, openings: each room takes the colour of what it measures. Drag along the curve of the last 24 hours and the house follows. One sentence sums it up: the room that loses its heat the fastest, the one to air out, what your home uses when nothing is running. Only the views you have sensors for are shown, and the sensors are sorted by their area in Home Assistant.

### Worth a look, and standby

**Worth a look** shows up at the top of the card when something deserves a glance: a water leak, a window open in the rain or just before it, a light left on when everybody is out, a low battery. When snow is on its way, **Watch it** shows it ahead of time. Tap the line to go there, or its button to sort it out. When everything is fine, nothing is shown.

For a wall tablet, pick a delay in **More → Customize the card → Standby**. The house turns slowly, with the time and the weather in large. A touch wakes it up, or a motion sensor if you choose one. That first touch does not control anything.

### Decorate for Christmas

Pencil → **Look** → **Christmas decorations**: string lights on the walls, a wreath on the front door, a snowman, and snow on the ground even when it is not snowing at your place. No device is needed. What you tick stays up until you untick it.

**The tree is a piece of furniture**: pencil → **Furniture**, search for "christmas" and put it wherever you like, in a room or in the garden. If yours is on a smart plug, link it like a lamp: both light up together.

### 3D print your home

A file ready for your 3D printer, with one piece per floor and the roof, to stack. Choose the size, your build plate, with or without furniture, full or low walls. **Download** gives a 3MF to open in Bambu Studio, PrusaSlicer or Cura; STL files are available too. Nothing needs supports. The weight shown is an estimate, your slicer will tell the real one.

---

## Scene navigation

| Action | Mouse | Touch |
|---|---|---|
| Orbit | Left-click + drag | One finger + drag |
| Zoom | Scroll wheel | Pinch |
| Pan | Right-click + drag | Two fingers + drag |

---

## Anchors

Anchors are interactive points placed in the 3D scene. Each anchor is linked to a Home Assistant entity.

<p align="center">
  <img src="../assets/devices.gif" alt="Placing every device in its room in one tap" width="600" />
</p>

### Supported domains

| Domain | Behavior | Visual |
|---|---|---|
| `light` | Creates a synchronized 3D light (color + brightness) | Light point with shadow |
| `switch` | On/off toggle | Switch icon |
| `sensor` | Displays real-time value | Label with value |
| `binary_sensor` | On/off indicator | Colored dot |
| `cover` | Reflects opening percentage | Progress indicator |
| `climate` | Mode indicator (heating/cooling) | Orange/blue based on action |
| `media_player` | Playing/paused indicator | Media icon |


### Light styles

For `light` entities, four styles are available:

| Style | Description |
|---|---|
| `point` | Omnidirectional light (classic bulb) |
| `spot` | Directed cone beam (recessed spotlight) |
| `beam` | Narrow focused beam (projector) |
| `mesh` | **Object shape**: one rectangular area light per selected GLB host (bounding-box approximation). Available only when at least one host object is selected. |

You can **enable several cast types at once** (e.g. point + mesh). Persist as `lightStyle` when only one type is selected, or `lightStyles: [...]` when several. Style, direction and the options below are set in the **light window** (edit mode: pick the light, then **Edit light…** in its sheet).

### Light modes, object and emissive

A light anchor can:

| Mode | How |
|---|---|
| **3D light only** | Cast a Point/Spot (default). No GLB object required. |
| **Emissive only** | Turn off “Cast 3D light” and pick mesh(es) on the model, the objects glow, no Point/Spot. |
| **Both** | Cast light and pick host mesh(es) for emissive glow. |

- **Object(s)**: optional unless you use emissive or the **object shape** cast style (then at least one). Pick on the model or in the object tree; **Ctrl+click** toggles meshes in/out of the selection (plain click replaces). Clear removes all (and falls back from `mesh` to `point`).
- **Emissive**: glow on **every** selected host using the **same colour** as the 3D light; strength slider; optionally linked to HA brightness.
- **Object shape (`mesh`)**: casts light as a rectangle fitted to each host’s bounding box (not a true arbitrary mesh light). Pose follows the hosts on rebuild; can be combined with point/spot/beam.
- **Anchor light to object**: when host(s) are set and a positional cast type is on (point/spot/beam), those lights snap to the **combined bounding-box centre** (static lamps). Mesh rects stay on each host.
- **Colour / intensity**: shared across **all** selected cast lights and the emissive; HA colour wins when present, else panel fallbacks.


### Interactions

- **Short tap** → Toggle the entity (turn light on/off, open/close cover…)
- **Long press** → Open the Home Assistant `more-info` panel for the entity

### Conditional visibility

Each anchor can be shown/hidden based on an entity's state:

> *Example: only show the bedroom temperature sensor when the door is open.*

In the editor, pick the device, then **Visibility → Condition visibility**, and **Show if…** or **Hide if…**.

### Advanced options

| Option | Description |
|---|---|
| `label` | Custom text displayed on the label |
| `icon` | Custom MDI icon (e.g. `mdi:thermometer`) |
| `precision` | Decimal places for sensors (e.g. `0` → "18", `1` → "17.6") |
| `lightIntensity` | Light intensity multiplier (default: 1) |
| `castLight` | Emit a 3D Point/Spot (`false` = emissive only) |
| `lightStyle` | Single cast type (`point` / `spot` / `beam` / `mesh`) |
| `lightStyles` | Several cast types at once (stored when more than one) |
| `lightMesh` / `lightMeshIndex` / `lightTriangle` | Single GLB host (legacy / when only one) |
| `lightMeshes` | Several GLB hosts `{ mesh, meshIndex?, triangle? }[]` (stored when more than one) |
| `emissiveLevel` | Max emissive intensity on the host(s) (default 0.8) |
| `linkEmissiveBrightness` | Scale emissive by HA brightness (default true when a host is set) |
| `attachLightToObject` | Place the 3D light at the combined host AABB centre |
| `lightColor` / `lightColorTemp` | Fallback colour (`#rrggbb`) / mireds for the Point/Spot and the emissive |

---

## Openings

<p align="center">
  <img src="../assets/openings.gif" alt="A door opening with its entity, handle and state colour included" width="600" />
</p>

Openings are pieces of your model (doors, windows, shutters, a dishwasher or oven door, a reclining sofa) that move when a Home Assistant entity opens or closes. Nothing is changed in the model file: swing, slide and extend detach the piece in the card; **Plays model animations** poses the nodes already stored in the GLB.

> Imported from Sweet Home 3D? Doors and windows are added for you, set up: see [Doors and windows found for you](#doors-and-windows-found-for-you). The steps below are for anything else.

### Adding an opening

1. Pencil → **Show all options** → **Openings** tab → **+ Opening**
2. Click the door, window or shutter on the model
3. Configure it in the panel that opens, use **Preview** to check the movement, then save the scene

The panel is a floating window: drag it by its header to see the model behind it, and keep orbiting while it is open. **Cancel** (or **Escape**) discards your changes, or removes an opening you just created. Opening another opening keeps the settings of the current one; leaving edit mode closes the panel.

### Choosing what moves

The **Object** tree lists the model's objects and groups, like Blender's outliner. Hover a row to highlight it in the view, click it to make it the moving piece: a group moves with everything inside it. The piece you clicked is revealed and selected when the panel opens; **Clicked piece** goes back to just that fragment of the mesh. Use the filter to search by name.

### Options

| Option | Description |
|---|---|
| **Name** | Shown in the Openings list and the panel header |
| **Entity** | Drives the movement. `cover` entities follow `current_position`; `cover`, `valve`, `lock`, `binary_sensor`, `switch`, `light`, `input_boolean`, `fan` and `group` are read as open/closed |
| **Movement** | **Swings** (door, casement window), **Slides** (roller shutter, sliding door), **Extends** (awning, blind, curtain — see below) or **Plays model animations** (Blender NLA tracks in the GLB — see below) |
| **Rotation** | Swings only. **Vertical** for a door, **Horizontal** for a dishwasher/oven door or a top-hung window |
| **Hinge side** | Which edge carries the hinges: one side / the other, or **Bottom** / **Top** for a horizontal rotation |
| **Opens towards** | Which side of the wall the leaf swings to. The model doesn't know where "inside" is, so preview and flip if needed |
| **Opening angle** / **Retracts towards** / **Travel** | Amplitude and direction of the movement |
| **Duration** | Animation length, in seconds |
| **Reverse** | For entities where "open" in Home Assistant means closed on screen |
| **Closed colour** / **Open colour** | Optional tint of the object in each state (**None** to disable). In between, the tint follows the movement |

To remove an opening, click its delete button in the Openings list, then click again within 3 seconds to confirm.

### Awnings, blinds and curtains (Extends)

An **Extends** opening shrinks the selected object along one direction towards a fixed edge. The model shows it **fully open**; closing it shrinks it towards the fixed edge. For an awning, select only the **fabric** in the Object tree, not the cassette or the arms: they are separate objects, so they don't get squashed.

When you switch to **Extends**, Owlnest measures the fabric: the horizontal edge along the wall, the direction that goes down and away from it, and its inclination. You can change all of this, and **↺ Detect again** puts the detected values back.

| Option | Description |
|---|---|
| **Shrinks along** | **Out from the wall** (awning, tilted by the inclination), **Vertical** (blind, curtain that lifts) or **Along the wall** (curtain that draws to the side). The detected axis is marked |
| **Inclination below horizontal** | Out from the wall only. 0° comes out flat, 90° hangs down the wall. By default, the inclination of the fabric |
| **Fixed edge** | The edge that does not move: at the wall / the top / one end by default, or the opposite edge |
| **Size when open** / **Size when closed** | Size along the axis at 100 % and 0 %, relative to the model. Defaults: 100 % and 0 %. Set a few percent when closed to keep a sliver of fabric visible |
| **Closed at** | **0 %** for a standard `cover` (100 % = fully open). **100 %** for a cover that reports the other way round. This is the same setting as **Reverse** |
| **Follows the moving edge** | Objects that move with the free edge without being stretched, such as the front bar of an awning. Objects that touch that edge are suggested automatically (★). They are highlighted in blue in the view, and take the state tint too |

A `cover` with `current_position` is shown at that position. A `cover` that does not report a position is shown fully open or fully closed.

> **Example**: in a model where each awning is made of `motor` (cassette), `tela` (fabric) and `extremo` (front bar, child of the fabric), select `tela` and choose **Extends**. The inclination is detected and `extremo` is suggested as a follower. Only the fabric shrinks: the bar slides up to the cassette.

> **Tip**: The hinge is placed on the edge of the piece's bounding box, not on the object's origin in Blender.

### Model animations (Blender NLA)

If the GLB contains glTF animations (Blender **NLA Tracks** enabled on export), an opening can **play those animations** instead of swinging, sliding or extending. The entity's position scrubs the clip: 0 % is the first keyframe, 100 % the last, and 40 % stays 40 % of the way — the same as a shutter. Pick one or more animations; they all move together.

This motion does not detach anything: the clips pose the nodes they already animate. The Object tree and the pieces that move with the opening are hidden; highlight and tint use the common parent of those nodes (the sofa, not the whole house). Duration defaults to the animation length so it plays at Blender's speed; you can still change it.

You can add several of these openings on the same object (one cover for the right recline, another for the left). A click only reopens an opening if it hits a node that opening actually animates — not the sofa as a whole.

If two openings are given clips that move the same node, the last one applied each frame wins. Prefer disjoint clip sets.

Export from Blender with **Animation → NLA Tracks**. Actions that start at frame 1 (not 0) are handled. three.js sanitises names (`tela.001` → `tela001`).

> **Example**: a reclining sofa exported as `Reclinar_Der`, `Reclinar_Izq`, `Cabezal_Der`, `Cabezal_Izq`. Bind the right-hand cover to `Reclinar_Der` and `Cabezal_Der`; both mechanisms follow that cover's position. A second opening with the left-hand cover and the two `*_Izq` clips leaves the right side alone.

---

## Effects

Effects tint or show/hide model objects from a Home Assistant entity, without moving them. They live in a separate scene list from openings.

### Adding an effect

1. Pencil → **Show all options** → **Effects** tab → **+ Effect**
2. Click the first object on the model (crosshair cursor, same as openings). Use the **Object** tree to pick a whole Blender object or group
3. Optionally add more targets (e.g. every radiator): **+ Click an object on the model**, or **Ctrl+click** (**⌘+click** on Mac) rows in the **Object** tree
4. Choose the type, link an entity. While the panel is open, the effect is shown **live** on the model; **Cancel** restores the previous state

| Type | Description |
|---|---|
| **Material** | Highlights the object(s) when the condition matches (e.g. radiators while `climate` reports `hvac_action: heating`). **Look**: **Fill** tints the whole surface (colour + glow); **Outline** draws coloured edges only |
| **Visibility** | Shows the object(s) when the condition matches, hides them otherwise (e.g. a person mesh when a presence sensor is on). Optional **Reverse** flips that |

**See through walls** draws the object (or its outline) on top while the effect is active (no depth test), so it stays readable behind walls, same idea as the editor highlight overlays.

**Duration** (optional) soft-fades the look when the condition turns on or off (tint, outline, see-through, and visibility opacity). Leave at 0 for an instant switch, the default for older scenes.

**Attribute** (optional) reads an entity attribute instead of the state, for climate, set `hvac_action` and select `heating` under **Active when**. Leave **Active when** empty to use Owlnest's default (on/off for the entity type, or any non-idle attribute value). If a value is missing from the suggested list, type it under **Add a value** (comma-separated allowed); custom entries are saved in `when` like the chips.

---

## Camera views

Camera views let you save viewpoints and navigate between them with smooth animation.

### Usage

1. Pencil → **Show all options** → **Views** tab
2. Position the camera where you want
3. Click **Save current view** and give it a name
4. The view becomes a button in the bar at the top of the card, after the rooms

In the **Views** tab you can **rename** a view (✎), **reorder** it (↑ / ↓), hide it from the bar, or delete it. The bar highlights the view you last flew to; if there are many views, swipe the bar horizontally to scroll.

<p align="center">
  <img src="../assets/rules.gif" alt="Camera views navigation" width="600" />
</p>

### Hidden views

A view can be marked as **hidden**: it won't appear in the navigation bar but remains available for reactions (e.g. "fly to the kitchen when motion is detected").

### Start view and lock

In **Settings → Camera and dots**:

- **Start view**: the view the card opens on, on every device. Without one, each device starts where it was left.
- **Start with the camera locked**: the camera does not move until you unlock it with **Unlock**, at the bottom of the card. Handy on a small screen or a slow tablet.


---

<a id="rules-engine"></a>

## Reactions

When something happens at home, or at a set time, the card shows the room or a message. A door opens: it shows the entrance. It is ten in the evening: it goes back to the whole home.

Reactions only change what the card shows. To switch a lamp on by itself, create an automation: **Explore**, then **Automations**. With a connected AI, **Describe it in one sentence** saves you from filling in the form.

### Start from an idea

**Edit**, then **Show all options**, then **Reactions**. The card offers ready-made ideas, with your own rooms and devices:

| Idea | What it needs |
|---|---|
| A leak, smoke or gas detector gives the alarm | that detector |
| A door or window opens | an opening sensor |
| A lamp has been left on for two hours | a lamp |
| Someone walks past a detector | a motion detector |
| Someone comes home | a person in Home Assistant |
| Every evening at 10 pm, go back to the whole home | nothing |

**Try it** shows the result right away. **Add** keeps the idea; tap it in the list to change it.

### Write your own

| Part | What you choose |
|---|---|
| **When** | A device changes, a reading crosses a limit, or a time |
| **Only if** (optional) | A device is in a given state, or the time is between two hours |
| **Then** | Show a room, show a message, make a device blink, go to a saved view, or send an order to Home Assistant (`light.turn_on`) |

If the card is in standby, a reaction wakes it up. Nothing fires while you are editing your home.

<p align="center">
  <img src="../assets/rules.gif" alt="The camera goes to the entrance when someone comes in" width="600" />
</p>

---

## Environment

A home you draw follows the real sun and the weather of your place by itself. For a home made with an earlier version, open **First steps** at the top of the editor and tap **The real sun**. You can also turn on **Follow the real sun** in **Look**, under **Sky and light**.

### Sun, moon and stars

In the morning and in the evening the walls turn golden and the shadows get longer, then the light turns blue little by little until night. In winter, the sun stays low and comes deep into the rooms. At night the stars come out and the moon rises where it really is, with its real phase. When it is almost full, it casts shadows in the garden.

While you draw your plan, it is always broad daylight.

### Where is north?

Home Assistant knows where the sun is, not which way your home faces. Turn the compass until N points north, as on a map: the sun then comes in through the right window, at the right time. The yellow dot is the sun right now, so a look outside is enough to check.

The compass is in **Look**, under **Sky and light**, and on the plan, above the zoom buttons. Both set the same thing.

| Sun mode | Description |
|---|---|
| **Showcase** | Soft, flattering light |
| **Realistic** | Less light from the sky, sharper contrasts |

In YAML, the sun is `sun_entity: sun.sun`, and `house_orientation` under `rendering` is the direction the top of the plan looks at, in degrees: `0` north, `90` east, `180` south, `270` west.

### Weather

The weather comes from `weather_entity`, for example `weather.home`:

| HA state | Visual effect |
|---|---|
| Sunny / Clear night | No effect |
| Cloudy | Soft light without sharp shadows, light haze |
| Rain | Rain particles, wet ground and puddles |
| Pouring | Heavy rain |
| Thunderstorm | Rain + lightning flashes |
| Snow | Snow particles, and the snow settles outside |
| Fog | A white veil that swallows the garden |
| Hail | Hail particles |
| Wind | Wind effect |

Fallen snow stays: it covers the garden, the roof, the top of the walls and the window sills, lasts as long as it freezes and melts when it gets milder. For this, Owlnest reads the last four days of your weather entity. At night, a lit window throws its light on the snow or the grass.


<p align="center">
  <img src="../assets/weather.gif" alt="Weather and sun effects" width="600" />
</p>

---

## Rendering and appearance

All rendering settings are in the editor, in the **Look** and **Settings** tabs. Tick **Show all options** first.

**Settings → My homes** keeps several homes, a cottage for instance. The three dots of a home let you rename, duplicate or download it.

| Setting | Description | Default |
|---|---|---|
| `shadows` | Enable shadow casting | `false` |
| `reflections` | Metals and mirrors reflect a procedural room instead of rendering black. Other materials are unchanged. | `false` |
| `reflection_intensity` | How strongly those metals and mirrors reflect the procedural room. `0` hides the reflection without turning the feature off. | `1` |
| `reflection_metalness` | Minimum metalness for a material to receive the reflection. Lower includes more surfaces. | `0.5` |
| `reflection_hdri` | Optional URL of an equirectangular .hdr reflected by metals and mirrors. Empty keeps the procedural room, with no download. A 1k file in `/config/www`, used as `/local/….hdr`, is enough. | |
| `exposure` | Global brightness (tone mapping) | — |
| `fog_density` | Ambient fog density | `0.018` |
| `transparent_background` | Transparent background (see-through to dashboard) | `false` |
| `sky` | Atmospheric sky | `false` |
| `sun_intensity` | Sun light intensity | `0.8` |
| `ambient_intensity` | Ambient light intensity | `0.7` |
| `light_occlusion` | Prevent sunlight entering through open roof | `none` |

### Ground styles

| Style | Description |
|---|---|
| `none` | No ground |
| `square` | Square plane |
| `disc` | Circular disc |
| `infinite` | Infinite plane |
| `podium` | Raised pedestal |

Ground color and scale are configurable via `ground_color` and `ground_scale`.

---

## Keyboard shortcuts (edit mode)

| Key | Action |
|---|---|
| **S** | Selection tool |
| **G** | Grab mode (free movement) |
| **X** / **Y** / **Z** | While moving (G): follow one axis only |
| **Ctrl+Z** | Undo |
| **Ctrl+Shift+Z** or **Ctrl+Y** | Redo |
| **R** | Aim |
| **A** | Add a device |
| **H** | Hide or show the selected device |
| **Ctrl+D** | Duplicate |
| **Delete** | Delete the selected device |

---

## Full YAML reference

Here are all available options:

```yaml
type: custom:ha-3d-floorplan
scene_id: my_home
model_url: /local/models/house.glb
```

> **Note**: Most of these options can be configured directly from the visual editor. YAML is only needed for initial setup (`scene_id` and `model_url`).
