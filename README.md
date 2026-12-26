<p align="center">
  <img src="assets/logo.svg" alt="Owlnest" width="120" />
</p>

<h1 align="center">Owlnest</h1>

<p align="center">
  <strong>A 3D floorplan for Home Assistant.</strong><br />
  Your lights and devices in a model of your home, with an editor to place them.
</p>

<p align="center">
  <a href="https://github.com/MestrieEsteban/ha-owlnest/releases/latest"><img src="https://img.shields.io/github/v/release/MestrieEsteban/ha-owlnest?style=flat-square&color=6C63FF" alt="Latest release" /></a>
  <a href="#installation"><img src="https://img.shields.io/badge/HACS-Integration-41BDF5?style=flat-square" alt="HACS integration" /></a>
  <a href="https://github.com/MestrieEsteban/ha-owlnest/issues"><img src="https://img.shields.io/badge/status-beta-orange?style=flat-square" alt="Beta: feedback welcome" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/MestrieEsteban/ha-owlnest?style=flat-square&color=22C55E" alt="MIT license" /></a>
</p>

<p align="center">
  <a href="https://mestrieesteban.github.io/ha-owlnest/?lang=en"><img src="https://img.shields.io/badge/%E2%96%B6%20Try%20the%20live%20demo-6C63FF?style=for-the-badge" alt="Try the live demo" height="40" /></a>
</p>

<p align="center">
  <a href="https://mestrieesteban.github.io/ha-owlnest/?lang=en"><strong>▶ Live demo</strong></a> ·
  <a href="#installation">Install</a> ·
  <a href="#quick-start">Try it</a> ·
  <a href="docs/guide.md">Full guide</a> ·
  <a href="https://www.youtube.com/watch?v=_MbcDL5JaTE">Video demo</a> ·
  <a href="README-FR.md">Français</a>
</p>

<p align="center">
  <a href="https://www.youtube.com/watch?v=_MbcDL5JaTE">
    <img src="https://img.youtube.com/vi/_MbcDL5JaTE/maxresdefault.jpg" alt="Watch the Owlnest video demo" width="700" />
  </a>
</p>

Owlnest is a Home Assistant card that displays your home in 3D. Lights in the model follow your actual lamps: on/off, colour and brightness. You can also place sensors and have doors or shutters move with their entity's state.

**Your home in 3D, in a minute.** Start from your Home Assistant rooms, a photo of your floor plan or a single sentence: the home is built in front of you, furnished, with your real lights in the right rooms. Then push walls, add floors and pick a style, right in the card. No Blender, no model to make anywhere else. Already have a Sweet Home 3D file? Drop it on the card and it becomes an editable plan.

<p align="center">
  <img src="assets/lights.gif" alt="Lights turned on from Home Assistant tiles light up their rooms in the 3D home at dusk" width="800" />
</p>

## Why Owlnest?

3D floorplan solutions for Home Assistant rely on static Blender renders: one image per light state, a new render for every colour or condition. Nothing interactive, nothing alive.

I wanted something else: real-time 3D lights, a visual editor, weather, animations. Everything I wished I could find. And I thought others might be looking for the same thing, so I shared it.

A demo house is included so you can try the card with your own lights before making a model of your home.

> **Beta:** the project is still in development. There are bugs, and settings may change. If something goes wrong, you can report it in the [issues](https://github.com/MestrieEsteban/ha-owlnest/issues).

## Features

| Feature | Details |
|---|---|
| Create | Your home from your Home Assistant rooms, a sentence, a photo of your plan, or a chat with Claude or ChatGPT. It comes furnished, with your lights and devices in place. |
| Share | Your whole home in one link: it opens in 3D in any browser, and can be pasted in another card. |
| Draw | A plan editor in the card: rooms, walls, doors, windows, open-plan boundaries, templates, a picture to trace over, and more than 200 pieces of furniture. |
| Floors and stairs | Several floors stacked in 3D, basements included; straight, L, U or spiral stairs, with an opening and a railing upstairs. |
| Look | Ready-made house styles, facades (render, brick, timber, stone), a pitched roof, a garden, and a sky that follows the weather and the time of day. |
| Import | Drop a Sweet Home 3D file (`.sh3d`, or its OBJ export) or a `.glb` on the card. Doors and windows are found and set up for you. |
| Lights | On/off, brightness and colour synchronized with `light.*` entities. |
| Doors and windows | Swinging, sliding, tilt-and-turn, extending, or playback of animations in the GLB. |
| Shutters, blinds and curtains | The shutter comes down in front of the right window together with the real one. Nothing to set. |
| Living devices | The TV shows the artwork of the film and lights up the room, the laundry turns, the radiator glows, the robot vacuum does its round. |
| Sensors | Values displayed wherever you place their anchors. |
| Controls | Tap an anchor to control the device, hold it to open its details. The action depends on the entity type. |
| Reactions | A door opens, a leak is found, it is 10 pm: the card shows the room or a message. Ready-made ideas for your own devices. |
| Weather and sun | The light follows the sun of your place, from dawn to golden hour, then the moon and the stars. Rain, snow that settles on the ground, fog and storms come from your weather entity. |
| Worth a look, and standby | A window left open before the rain, a forgotten light, a low battery: the card tells you. On a wall tablet, standby shows the time and the weather. |
| Walls | Walls up with the roof, cutaway, ghost walls or walls down. |
| Navigation | Mouse, touch, a rooms bar to fly to a room, and saved viewpoints. |

Anchors support `light`, `switch`, `sensor`, `binary_sensor`, `cover`, `climate` and `media_player`. The interface is available in English and French.

## Explore your home

<p align="center">
  <img src="assets/explore.webp" alt="Six views of the same house: walking in the living room, tomorrow at 6 pm, a sunset mood, the heat of each room, automations as arcs of light, and the house ready to be 3D printed" width="800" />
</p>

The **Explore** button of the card opens other ways to look at your home and to live with it. You can try them in the demo before installing anything.

| View | What it does | |
|---|---|---|
| **Walk through it** | The front door opens and you walk in your home, at eye level. | [Try it](https://mestrieesteban.github.io/ha-owlnest/?lang=en&show=visit) |
| **Relive the day** | The last 24 hours in one minute, sun included. | [Try it](https://mestrieesteban.github.io/ha-owlnest/?lang=en&show=replay) |
| **See tomorrow** | Your automations, the forecast and your habits, ahead of time. | [Try it](https://mestrieesteban.github.io/ha-owlnest/?lang=en&show=tomorrow) |
| **Talk to your home** | "Where is it the coldest?", "Close the shutters". Without any AI, and nothing is sent. | [Try it](https://mestrieesteban.github.io/ha-owlnest/?lang=en&show=talk) |
| **Light moods** | Try a light in 3D before turning it on for real. | [Try it](https://mestrieesteban.github.io/ha-owlnest/?lang=en&show=moods) |
| **Automations** | Arcs of light show what triggers what. Link two devices to create one. | [Try it](https://mestrieesteban.github.io/ha-owlnest/?lang=en&show=autos) |
| **See the invisible** | Heat, humidity, air, energy and presence, room by room, over 24 hours. | [Try it](https://mestrieesteban.github.io/ha-owlnest/?lang=en&show=layers) |
| **Living devices** | A film in the living room, at night, shutters closed. | [Try it](https://mestrieesteban.github.io/ha-owlnest/?lang=en&show=alive) |
| **3D print** | A file ready for your printer, floor by floor. | [Try it](https://mestrieesteban.github.io/ha-owlnest/?lang=en&show=print) |
| **Christmas at home** | String lights, a wreath and snow to tick, a tree to put wherever you like. | [Try it](https://mestrieesteban.github.io/ha-owlnest/?lang=en&show=christmas) |

[The guide of each view →](docs/guide.md#exploring-your-home)

## With an AI

Owlnest works entirely without AI. If you connect one to Home Assistant (Google Gemini, Claude, ChatGPT, or Ollama at home), you can ask for things in your own words, in **Talk**.

| You want to | You say, for example |
|---|---|
| **Draw your home** | A photo of the floor plan, a screenshot or a sketch is enough. |
| **Change the drawn home** | "Add a bathroom to the plan" |
| **Create an automation** | "In the evening, close the shutters, then turn off the lights five minutes later" |
| **Get ideas** | "Which automations would suit my home?" |
| **Set up a moment** | "We are going to watch a film" |
| **Make the screen react** | "Show the room on the screen when a door stays open" |
| **Ask a question** | "Which room should be heated first?" |
| **Find a setting** | "Where do I change the colour of the walls?" |

**The AI suggests, you decide.** The card checks that each device exists, writes what will happen and waits for your agreement. An automation created this way is a real Home Assistant automation.

**To connect it**: the pencil, then **AI**, then **Connect an AI**. You need a key, created once, and Gemini has a free plan. The key stays in Home Assistant, and your home does not have to be open to the internet.

**What is sent**: your sentence, the names and states of your rooms and devices, the names of your automations, and the photo of the plan if you give one. With Ollama, everything stays at home. Simple sentences, such as "Close the shutters", are understood by the card and nothing is sent.

To draw without connecting anything, copy and paste works with ChatGPT, Claude or Gemini. [The AI guide →](docs/guide.md#using-an-ai)

## In action

Every clip below was recorded in a real Home Assistant, with its demo devices.

<table>
  <tr>
    <th colspan="2">Create your home in one sentence</th>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="assets/create.gif" alt="Typing a sentence, then the home builds itself in 3D, furnished, with its lights" width="800" /></td>
  </tr>
  <tr>
    <td colspan="2">Write what your home looks like: it is drawn and furnished in front of you, without any AI. <a href="docs/guide.md#creating-your-home">Creation guide →</a></td>
  </tr>
  <tr>
    <th colspan="2">Draw your home</th>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="assets/draw.gif" alt="Starting from a template, adding a window, pushing a wall and changing a floor in the plan editor while the 3D follows" width="800" /></td>
  </tr>
  <tr>
    <td colspan="2">Start from a template or a blank page, add doors and windows, push walls, pick floors. The 3D follows as you draw. <a href="docs/guide.md#drawing-your-home">Plan guide →</a></td>
  </tr>
  <tr>
    <th>Floors and stairs</th>
    <th>A style in one tap</th>
  </tr>
  <tr>
    <td><img src="assets/floors.gif" alt="Adding a floor and a staircase, then switching floors on the card" width="400" /></td>
    <td><img src="assets/look.gif" alt="Trying ready-made house styles, then turning around the house with its roof" width="400" /></td>
  </tr>
  <tr>
    <td>Add a floor and place stairs: the floor above gets its opening. <a href="docs/guide.md#floors-and-stairs">Floors guide →</a></td>
    <td>Brick, timber, stone or render, a roof and a garden. <a href="docs/guide.md#look">Look guide →</a></td>
  </tr>
  <tr>
    <th>Your devices, room by room</th>
    <th>Doors and windows</th>
  </tr>
  <tr>
    <td><img src="assets/devices.gif" alt="Placing every Home Assistant device in the room of the same name in one tap" width="400" /></td>
    <td><img src="assets/openings.gif" alt="A front door opening and closing in 3D when its Home Assistant toggle changes" width="400" /></td>
  </tr>
  <tr>
    <td>One tap places the devices of each Home Assistant area in the plan room of the same name. <a href="docs/guide.md#anchors">Devices guide →</a></td>
    <td>A door, a window or a shutter moves with its entity. <a href="docs/guide.md#openings">Openings guide →</a></td>
  </tr>
  <tr>
    <th>Rooms, views and reactions</th>
    <th>Weather, sky and night</th>
  </tr>
  <tr>
    <td><img src="assets/rules.gif" alt="Flying to rooms from the rooms bar, then a motion sensor bringing the camera to the entrance" width="400" /></td>
    <td><img src="assets/weather.gif" alt="Clouds, rain, dusk and night over the 3D house, with lit windows" width="400" /></td>
  </tr>
  <tr>
    <td>Fly to a room in one tap. The card can go to the entrance by itself when someone walks in. <a href="docs/guide.md#reactions">Reactions guide →</a></td>
    <td>The sky follows your weather entity and the sun. At night, lit rooms glow from outside. <a href="docs/guide.md#environment">Environment guide →</a></td>
  </tr>
</table>

<p align="center">
  <a href="https://mestrieesteban.github.io/ha-owlnest/?lang=en"><img src="https://img.shields.io/badge/%E2%96%B6%20Try%20the%20live%20demo-6C63FF?style=for-the-badge" alt="Try the live demo" height="40" /></a>
</p>

## Installation

**Requires Home Assistant 2024.1 or later.** Owlnest installs as an integration and includes its Lovelace card. The card is registered automatically.

### With HACS

The fastest way: these two buttons open your own Home Assistant on the right page. [▶ Watch the installation video](https://www.youtube.com/watch?v=iBREyrejHSo) (1 min 30).

[![Open your Home Assistant instance and open the Owlnest repository in HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=MestrieEsteban&repository=ha-owlnest&category=integration)

[![Open your Home Assistant instance and add the Owlnest integration.](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=owlnest)

1. Click the first button, confirm adding the repository, then **Download**.
2. **Restart Home Assistant**.
3. Click the second button and confirm.
4. Force-reload your browser with **Ctrl+Shift+R** (**Cmd+Shift+R** on macOS).

<details>
<summary><strong>Without the buttons</strong></summary>

1. In **HACS**, open **⋮ → Custom repositories**.
2. Add `https://github.com/MestrieEsteban/ha-owlnest` and select **Integration** as the category.
3. Search for **Owlnest** in HACS and download it.
4. **Restart Home Assistant**.
5. Go to **Settings → Devices & Services → Add Integration**, search for **Owlnest** and confirm.
6. Force-reload your browser with **Ctrl+Shift+R** (**Cmd+Shift+R** on macOS).

</details>

> Choose the **Integration** category in HACS. The card is bundled inside the integration; there is no separate card download or Lovelace resource to add.

<details>
<summary><strong>Manual installation</strong></summary>

1. Download the source archive of the [latest release](https://github.com/MestrieEsteban/ha-owlnest/releases/latest).
2. Copy its `custom_components/owlnest/` folder into your Home Assistant `config/custom_components/` directory, including the `frontend/` folder.
3. Restart Home Assistant.
4. Add **Owlnest** from **Settings → Devices & Services → Add Integration**.
5. Force-reload your browser.

The card and demo model are included in the integration folder.

</details>

## Quick start

### Try the included demo house

After installation, edit a dashboard and add a **Manual** card:

```yaml
type: custom:ha-3d-floorplan
scene_id: owlnest_demo
```

Without a `model_url`, Owlnest loads the included house. Click a **+** marker on a lamp or the television and choose one of your Home Assistant entities. The link is saved automatically.

Try toggling a linked light. You can also drag to orbit, scroll to zoom, or use touch gestures to explore the house.

### Create your own home

1. On the card, click **Create my home**.
2. Start from your Home Assistant rooms, describe your home in a sentence, or show a photo of its plan. It is built in 3D, furnished, with your lights and devices in place. [What each way needs →](docs/guide.md#creating-your-home)
3. Check one measurement, ask for a change if you like, then choose **Keep**.

You can also draw it before installing anything: the [online demo](https://mestrieesteban.github.io/ha-owlnest/?lang=en) gives you a link to paste in your card.

### Or draw it yourself

1. Tap the pencil, then **Draw my home**. Start from a template, a blank page or a picture to trace.
2. Draw rooms with one drag, add doors and windows on the walls, push walls to the right size.
3. Add a floor or a basement from the floor bar, and stairs with the **Stairs** tool.
4. Name the rooms like your Home Assistant areas, then in **Devices**, choose **Place the devices of each room**.
5. In **Look**, pick a style. Everything is saved as you go.

### Already have a Sweet Home 3D file?

[▶ Watch the import video](https://www.youtube.com/watch?v=4hBuNCvALFA) (2 min). Drop your `.sh3d` file on the card: it becomes an editable plan with its walls, rooms, doors, windows, furniture and every level. The OBJ export (**3D view → Export to OBJ format**, as a folder, files or zip) still works and keeps the model exactly as drawn. Importing requires an administrator account. [Import guide →](docs/guide.md#importing-your-floor-plan)

<details>
<summary><strong>Using a GLB made elsewhere (Blender…)</strong></summary>

You can drop a `.glb` onto the card in the same way. To serve it yourself instead, place it in `config/www/models/` and set it in the card:

```yaml
type: custom:ha-3d-floorplan
scene_id: my_home
model_url: /local/models/house.glb
```

A plan imported from the card takes precedence over `model_url`.

</details>

**Editing tip:** in the plan, letters pick the tools (**R** room, **M** wall, **P** door, **F** window, **H** stairs, **N** furniture). In the 3D editor, press **G** to move a selected device, then **X**, **Y** or **Z** to constrain movement to an axis.

## Documentation

| Topic | Guide |
|---|---|
| Create your home from your rooms, a sentence, a photo or a chat | [Creating your home](docs/guide.md#creating-your-home) |
| Draw rooms, walls, doors and furniture | [Drawing your home](docs/guide.md#drawing-your-home) |
| Add floors and stairs | [Floors and stairs](docs/guide.md#floors-and-stairs) |
| Pick a style, a roof, a garden and a sky | [Look](docs/guide.md#look) |
| Import a Sweet Home 3D plan or a GLB | [Importing your floor plan](docs/guide.md#importing-your-floor-plan) |
| Walk in, relive a day, see tomorrow, talk to your home, print it | [Exploring your home](docs/guide.md#exploring-your-home) |
| Navigate with mouse or touch | [Scene navigation](docs/guide.md#scene-navigation) |
| Configure devices, labels and visibility | [Anchors](docs/guide.md#anchors) |
| Animate doors, shutters or GLB animations | [Openings](docs/guide.md#openings) |
| Tint or show/hide objects from entities | [Effects](docs/guide.md#effects) |
| Save viewpoints and move between them | [Camera views](docs/guide.md#camera-views) |
| Make the view react to entity states | [Reactions](docs/guide.md#reactions) |
| Connect the sun and weather | [Environment](docs/guide.md#environment) |
| Adjust shadows, exposure and the scene's appearance | [Rendering and appearance](docs/guide.md#rendering-and-appearance) |
| Find shortcuts or card configuration | [Keyboard shortcuts](docs/guide.md#keyboard-shortcuts-edit-mode) · [YAML reference](docs/guide.md#full-yaml-reference) |

## Troubleshooting

<details>
<summary><strong>“Custom element doesn't exist: ha-3d-floorplan”</strong></summary>

Check that Owlnest was downloaded as an **Integration** in HACS, then restart Home Assistant and add it in **Settings → Devices & Services**. Force-reload the browser afterwards.

If the repository was added under another category, remove that HACS entry and add it again as **Integration**. For a manual installation, check that `custom_components/owlnest/frontend/ha-3d-floorplan.js` is present.

</details>

<details>
<summary><strong>My model doesn't appear</strong></summary>

If you dropped your plan on the card and it says the integration does not accept imports, update Owlnest in HACS and restart Home Assistant.

If you serve the model yourself, check that `config/www/models/house.glb` is accessible at `/local/models/house.glb` on your Home Assistant instance. The filename and `model_url` must match. For GLTF, keep any referenced textures and binary files accessible at their relative paths too.

If the file is accessible but still fails to load, check the browser console for the loading error.

</details>

<details>
<summary><strong>A light doesn't respond, or changes aren't saved</strong></summary>

For lights, check that the anchor is linked to the intended `light.*` entity and that the entity is available in **Developer Tools → States**.

For saving, check that the Owlnest integration is active and that a scene is selected with a `scene_id`. The editor's save indicator reports whether changes have been saved. Check the browser console for WebSocket errors if saving fails.

</details>

<details>
<summary><strong>The scene runs slowly, or the scale looks wrong</strong></summary>

In **Settings → Performance**, lower the quality level, and turn on **Show performance** to see how the device keeps up. For an imported model, reduce its polygon count and texture sizes.

Models can use metres, centimetres or inches: distance-dependent effects adapt to the model's overall size. If objects are out of proportion within the model, correct them in your 3D software before exporting.

</details>

## Contributing

To report a bug or suggest a feature, [open an issue](https://github.com/MestrieEsteban/ha-owlnest/issues). For bugs, include your Home Assistant and Owlnest versions, steps to reproduce the problem and any browser errors.

To work on the code, see [DEVELOPMENT.md](DEVELOPMENT.md) for local setup, testing and the Home Assistant development workflow. That guide is currently in French.

## License and credits

[MIT](LICENSE) · Esteban Mestrie.

The included demo house and the furniture catalogue use the [Furniture Kit](https://kenney.nl/assets/furniture-kit) by [Kenney](https://kenney.nl) and the [Ultimate Home Interior](https://quaternius.com/packs/ultimatehomeinterior.html) pack by Quaternius, all released under CC0.
