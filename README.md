# Tabi Walk 旅ウォーク

Walk the Dec 15–29, 2026 Japan trip before you land. Every stop, time, price and note comes from the
trip doc (`src/data/itinerary-source.md`, "Verified Dec 2"); the game data is in `src/data/trip.js`.

**Play:** https://jjahn-source.github.io/tabi-walk/ (add it to your Home Screen for full screen).

## What's in it

- **The real city.** Buildings are Japan's official 3D city model (Project PLATEAU, MLIT, LOD2 shapes
  where published). Streets, footpaths, rail lines, parks, rivers, station exits (with exit numbers),
  crossings, traffic lights and shop names are OpenStreetMap. Ground height is GSI elevation.
  Nara has no PLATEAU model, so its buildings come from OpenStreetMap footprints.
- **Real routes.** Every walk in the trip is routed over the actual street network, and every ride
  starts and ends at a real station exit. Auto-walk (▶) follows the route for you.
- **Rides you play.** Stairs down, tap your Suica at the gate, the platform board, the train pulling
  in, the window view, transfers, the exit. Plus the Romancecar, the ropeway, the cable car, the
  pirate ship, buses, taxis, the flight in, and the Shinkansen with Mt. Fuji on the E side.
- **Pon the tanuki** reads you the doc's notes at each stop and nags you about every **Confirm**.
- **Persona-style day cards**, eki **stamp book**, **money** tally, **bookings** checklist,
  **to-confirm** list, small **minigames** (grill, black eggs, deer bows, no double dipping, Golden Gai
  seating, Sushi Yuu timing, kimono, the 24-hour challenge, teamLab).
- **Play together** (beta): everyone who joins the same trip code sees each other walking. Peer to
  peer through public relays (Trystero), no server or accounts.
- **During the trip:** the menu shows what's next in real Japan time with a Directions button.

## How it's built

```sh
npm install
npm run dev          # local game (uses a sample town until world data exists)
npm run world        # build world data (needs open internet; runs in GitHub Actions)
npm run build        # static site in dist/
```

- `tools/build-world.mjs` plans 400 m tiles around every stop, station and walk, then fetches
  PLATEAU 3D Tiles (decoding b3dm/glTF with Draco/meshopt), OpenStreetMap (Overpass) and GSI elevation,
  routes every walk with A* over the street graph, snaps stops to the matching named place, and writes
  `public/world/`.
- `.github/workflows/world.yml` runs it and publishes the result to the `world-data` branch.
- `.github/workflows/deploy.yml` builds the game with that data and deploys GitHub Pages.

## Credits

Buildings: Project PLATEAU, MLIT Japan (CC BY 4.0). Map data © OpenStreetMap contributors (ODbL).
Elevation: GSI Japan (国土地理院). Characters, sounds and art are original; brand logos and characters
are left out on purpose. The site is `noindex`; it includes booking details from the doc, so share the
link only with the group.
