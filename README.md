# Exosky

See the night sky from thousands of real planets around other stars, draw your own constellations, and save or print a star chart.

**Open it: https://priyanshu-iron.github.io/Exosky/**

![The night sky from TRAPPIST-1 e, with our own Sun circled among the stars](docs/screenshot.png)

## What it does

- Choose from every confirmed exoplanet with a known distance. Search by name, or filter by size, distance and star type.
- Travel there and watch the stars shift as your viewpoint moves.
- Tap a star for its name, type, distance and brightness, both there and from Earth.
- See how Earth's constellations are pulled out of shape, and find our own Sun.
- Draw and name constellations. They are kept in your browser, separately for each planet.
- Save the view as a PNG, or save or print a chart of the whole sky.

Drag to look around and scroll or pinch to zoom. With a keyboard, use the arrow keys, `+`, `-` and Enter.
Links include the planet, so you can share one: `https://priyanshu-iron.github.io/Exosky/#Kepler-186%20f`

## Run it

Built with React and Three.js. You need Node.js 20 or newer.

```
npm install
npm start         # http://localhost:3000/Exosky
npm test
npm run deploy    # build and publish to GitHub Pages
```

## Data

| Source | Used for |
| --- | --- |
| [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/) (`pscomppars`) | Planets |
| [ESA Gaia DR3](https://www.cosmos.esa.int/gaia) | Star distances, and stars that look bright from elsewhere |
| [HYG 4.4](https://codeberg.org/astronexus/hyg) (CC BY-SA 4.0) | Bright stars and star names |
| [Stellarium](https://stellarium.org/) modern sky culture (CC BY-SA 4.0) | Constellation lines |

The files in `public/data` are derived from these and shared under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

`npm run data` downloads everything again and rebuilds them, which takes about five minutes. Of roughly 670,000 catalogue stars it keeps those that reach magnitude 6.5, the naked-eye limit, from Earth or at least one known planet. The app needs no server.

The published site loads these files through [jsDelivr](https://www.jsdelivr.com/), which serves them from this repository, and falls back to GitHub Pages. Push data changes before running `npm run deploy`, so the CDN can find them.

## How accurate is it?

- Star maps are made from Earth and miss faint stars. Skies within about 500 light-years are close to complete. Beyond that stars go missing, and beyond about 3,000 light-years most do. The app says so when it applies.
- Dust between the stars is ignored.
- The planet's own sun is left out, as if it were night. Very close companion stars are left out with it.
- Nobody knows how these planets are tilted, so the sky is drawn with Earth's north up.

## Code

- `scripts/`: download and build the data
- `src/lib/astro.js`: positions, brightness and colour
- `src/lib/skyEngine.js`: Three.js rendering and input
- `src/lib/chart.js`: the printable chart
- `src/components/`: the interface
