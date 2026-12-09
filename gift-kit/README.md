# Pocket Field Guide Gifts

Make a little outing for one person. Each edition has places, interest notes, a public starting point, routes, bookmarks and iPhone sharing. The included Melbourne Sketchbook takes an afternoon drawing walk from Flinders Street Station. Each of its two buildings has a source and a sketch prompt.

## Make one from a phone

Copy the brief below into a chat with this starter attached. A recipient can open the finished guide from one web link.

```text
Make a small field-guide gift using this starter.
For [recipient or nickname], around [area].
Start directions from [public station, park or landmark].
They love [interest]. Look for [a detail that will delight them].
They’re comfortable with [walking distance, stairs, surfaces, breaks].
The mood should be [quiet / playful / adventurous / your own words].

Check each place and its public arrival point. Write one thing to notice at
each stop. Include a short route, an easy alternative, and the relevant
visitor links. Make a fresh edition with its own share link.
```

## Build a gift

1. Unzip the starter. Edit **guide.json** in a text editor. Change the title, initials, area, origin, places and interest prompts.
2. On a computer with Python 3.8 or later, run these commands in the unzipped folder. The builder uses the standard library.

```sh
python3 build.py
python3 -m http.server 8000 --directory site
```

3. Open **http://localhost:8000/** in a browser on that computer. To preview the bundled Melbourne example before editing, serve **runtime** in place of **site**.
4. For the final build, pass the public folder URL that will host the gift. Then upload the contents of **site/** to that folder on your static host or within an existing GitHub Pages publishing branch. The following URL is illustrative.

```sh
python3 build.py --url https://example.org/gifts/sketch-walk/
```

A new folder and URL for each recipient keep old gifts and bookmarks available. The builder includes artwork, icons, share metadata and offline files. A custom cover becomes the gift’s share preview. Sending the published HTTPS link exposes native sharing in supported browsers. The guide and its artwork are cached after the first online visit on HTTPS. Directions and visitor websites need a connection.

## What to edit in guide.json

| Field | What it changes |
| --- | --- |
| `name` | The cover, app title and share sheet. A recipient name is optional. |
| `guide.monogram`, `guide.region`, `guide.subtitle` | Initials, area and the invitation on the cover. |
| `guide.notesLabel`, `notesHeading`, `noteHeading`, `notesSourceLabel` | Interest-specific labels in the guide, glossary and cards. |
| `origin.label`, `origin.mapQuery`, `origin.travelMode` | The public starting point for directions. Use a complete address or named landmark. Modes are walking, driving, bicycling and transit. |
| `places` | One entry per stop. Use a stable lowercase ID, a category, a source URL and a **destination** describing the usable entrance or car park. |
| `places[].note`, `noteSource` | What to notice, and an optional HTTPS source for that detail. For example, add a sketch prompt, an artist’s technique or a bird call. |
| `guide.categoryOrder`, `guide.notesFilter` | Filter names. The optional notes filter also collects places with an interest note. |
| `routes` | Optional outings. List one to four public place IDs in visiting order. The builder generates directions from the origin, including waypoints. |
| `notes` | Optional glossary entries with `term`, `description` and an optional `source`. |
| `cover`, `guide.heroAlt` | Optional local PNG, JPEG or WebP photo you can share, and its brief description. Give `cover` a path relative to the JSON. The generated illustration is the default. |
| `guide.skin` | Set to `"sunset"` to carry your cover photo behind the whole guide, with warm tinted glass for controls and text. Omit this field for the illustrated layout. |

For a site with restricted access, set `restricted` to `true` and give it an HTTPS `map` location link. Leave it out of route stops. A place can also have an `extra` link with an `extraLabel`, such as current trail conditions.

**Quick phone check:** Open one stop, tap **Details → Share place**, send it to yourself and open the received link. The same stop should expand. Tap **Directions** and check both the public origin and the entrance. Bookmark it, reload, then tap **Saved**.

In the source repository, **gift-kit/build.py** reads the shared app files from **../gifts/**. In the downloadable starter, **runtime/** contains the complete Melbourne example and the same field-guide code. The optional `--out` argument builds a new edition into a separate folder.

## Refresh the starter ZIP

Run inside **gift-kit/** in the source checkout, or inside an unpacked starter. This rebuilds the ready-to-open example and includes the current app code and type styling.

```sh
python3 build.py --package Pocket-Field-Guide-Starter.zip
```
