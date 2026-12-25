# Khuizzz brand

Chosen by Martin on 2026-12-24 from three directions, four typefaces, and four layouts. The app has the name, logo, icon,
colors, and desert scenes. The intro follows in K-007 in the [backlog](BACKLOG.md).

**Idea:** a speech bubble wearing a cowboy hat, at dusk in the desert. The bubble stands for the class discussion, which is what makes this quiz different.
No guns, alcohol, or gambling images, because schools use it.

## Files

| File | Use |
|---|---|
| [`logo.svg`](../design/brand/logo.svg) | Main logo, on the orange sky or another mid-tone color |
| [`logo-on-light.svg`](../design/brand/logo-on-light.svg) | On white or another light background |
| [`logo-on-dark.svg`](../design/brand/logo-on-dark.svg) | On black or another dark background |
| [`icon.svg`](../design/brand/icon.svg) | App icon and browser tab, readable down to 16 px |
| [`intro.html`](../design/brand/intro.html) | Working prototype of the intro. Open it through a local server; `?t=3` freezes it at 3 seconds |

In the app, `web/src/Logo.tsx` draws the logo for light and dark mode, and `web/public/` holds the icons. Change them together with the files above.

## Rules

- **Name:** Alfa Slab One (SIL Open Font License), only for the name Khuizzz. In the logo files it is already outlines, so no font has to load.
- **All other text:** the system font, with Inter elsewhere, so phones still feel like an app.
- **Placement:** the name always sits inside the bubble, with the hat centered on top. The tagline goes below, outside the bubble.
- **Name or word:** Khuizzz is the product. "Kuis" in the app text means the activity, such as "Kuis selesai".
- **Tagline:** "The smartest draw in the West.", always in English.
- **Where the theme appears:** the desert scene is for joining, the lobby, the leaderboard, the final result, the question editor, and the quiz settings. Question, answer, confidence, and
  discussion screens use only the colors and stay plain.

## Colors

Scene and logo:

| Sky | Sun | Far mesa | Middle ground | Near ground | Cactus | Hat and name | Bubble | Hat band | Icon |
|---|---|---|---|---|---|---|---|---|---|
| `#f08a2c` | `#ffd27a` | `#b3431a` | `#7a2a14` | `#4b1a0f` | `#2d0f09` | `#3b130a` | `#fff3df` | `#ffb84d` | `#e2701d` |

In dark mode the sun has almost set: sky `#8f2f14`, sun `#b3431a`, far mesa `#5e1f0f`, a cream tagline, and the hat from `logo-on-dark.svg`.
`web/src/Desert.tsx` draws the scene. On the join page and in the lobby on phones, it shows less on small phones, and nothing on very small phones or
phones held sideways, so the form and text stay in view.

## Scenes

| Screen | Phone | Projector |
|---|---|---|
| Join | The logo in front of the sun | Not used |
| Lobby | A campfire, for waiting together | The QR code, code, and names on a signboard with two posts |
| Leaderboard after a question | None, only the player's own rank | A strip of desert above the list. The question beside it stays plain |
| Final result | The score on the sky, with the answers on a plain sheet below | The top three on rocks, the winner in front of the sun |

- **First place wears the hat** from the logo: in the leaderboard, on the rocks, and on the winner's phone. Nobody wears it before
  someone has points. It never replaces the rank number or the word "Peringkat".
- Text on the scene is always on the sky or the sun, where it has enough contrast, never in front of a mesa, the ground, or a cactus. Longer text goes on a
  plain sheet or board.
- The scenes do not move.

Interface, using the names in `web/src/index.css`:

| | `surface` | `tile` | `ink` | `mute` | `line` | `accent` | `good` | `bad` | `on-accent` | `bar` |
|---|---|---|---|---|---|---|---|---|---|---|
| Light | `#f5eeea` | `#ffffff` | `#2c1710` | `#6a5148` | `#dccbc2` | `#8a3f00` | `#1a7533` | `#c1221a` | `#ffffff` | `#eadfd8` |
| Dark | `#1a0f0b` | `#2f1d16` | `#ffffff` | `#c9b3a9` | `#543a2f` | `#ffb35c` | `#45d468` | `#ff7a70` | `#1a0f0b` | `#4a332a` |

- Text has a contrast of at least 4.5:1 on `surface` and `tile`, and so does the text on `accent` buttons
  (`on-accent`). `bar` is the background of a button in the control bar while the mouse is over it.
- Answer letters are `accent` badges, the same on phones and the projector, and so are the last five seconds of a countdown.
- Green and red mean only right and wrong. The accent is close to red, so a wrong answer always has an icon and a word too.
  The red pixel heart in the intro is the one exception.

## Intro

The sun rises, a tumbleweed knocks the letters out of the sand, the bubble lifts them, and a thrown hat lands on top. Then the tagline appears, followed by
"built with AI and ♥ by MCT", with the heart and MCT built from pixels. It lasts about 7 seconds and ends on the join form.

- It plays **once a day on each device**, and only when someone opens the address directly. Players who scan the QR code go straight to the form.
- "Lewati", a tap, or Escape skips it. With reduced motion, it does not play.
- It has no host setting, because the app does not know the host when the page opens.
- The join form must never wait for it: if the intro fails, the form simply appears.
