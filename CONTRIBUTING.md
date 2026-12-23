# Contributing to Bloodstream of Japan

Thank you for your interest in improving **Bloodstream of Japan**!

## Ways to Help / 手伝えること
1. **Improve Route Accuracy**: Add intermediate lat/lng points to match real railway curves and bus corridors.
2. **Add New Regions**: Create a new JSON file in `data/` (e.g., `nagoya.json`, `fukuoka.json`, `sapporo.json`).
3. **GTFS Integration**: Help build a lightweight script that converts ODPT/GTFS data into our JSON format.
4. **UI / Performance**: Optimize rendering speed or improve mobile layout.

## Adding a Region (`data/<region>.json`)
Each region JSON follows this structure:
- `titleEn` / `titleJa`: Display title
- `cameras`: Preset camera views (`center`, `zoom`, `pitch`, `bearing`)
- `terminals`: Major hub stations for zoom-in pulse & labels
- `lines`: Railway line definitions (`id`, `cat`, `color`, `stations`, etc.)
- `busHubs`: Coordinates for generating the background bus network mesh
- `busRuns`: Paths to `data/buses/*.json` files (real timetables or estimated frequencies); used instead of `airportBuses` and `busHubs`
- `busCredits`: Credits for those files, shown in the menu and the map corner
