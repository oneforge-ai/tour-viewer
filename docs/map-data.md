# The data of the maps

The page draws land and borders below the points of a scene. The outlines are in `index.html`, in the constant `OUTLINES`. The page loads no map from a server.

## The source

The outlines come from [Natural Earth](https://www.naturalearthdata.com/), scale 1:110 million, from the repository [nvkelso/natural-earth-vector](https://github.com/nvkelso/natural-earth-vector). The commit is `ca96624a56bd078437bca8184e78163e5039ad19`, and its file `VERSION` holds `5.2.0-pre`.

| File in the folder `geojson` | Use | sha256 |
|---|---|---|
| `ne_110m_land.geojson` | land | `9e0729ee253ca7d7a5c4ae9395fb1902264c5377c52e224d13dd85010e2835d9` |
| `ne_110m_admin_0_boundary_lines_land.geojson` | borders of countries | `d42479fd79552cca4eec7f85fcdca717a790d29ff06be7676f1af0568c6d3f7c` |
| `ne_110m_admin_1_states_provinces_lines.geojson` | borders of states and provinces | `f204e94d5c4d16c6ce4b59ecb50e264bd95c22b9138d8a994c010c222e186aad` |

The address of a file is `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/<commit>/geojson/<file>`.

## The licence

Natural Earth is in the public domain. Its [terms of use](https://www.naturalearthdata.com/about/terms-of-use/) say: "No permission is needed to use Natural Earth."

The repository of the data has a licence file. This is the file at the commit of the data: https://raw.githubusercontent.com/nvkelso/natural-earth-vector/ca96624a56bd078437bca8184e78163e5039ad19/LICENSE.md

Its first line is "# Everything here is public domain." It also says: "You may use the maps in any manner, including modifying the content and design, electronic dissemination, and offset printing." And: "No permission is needed to use Natural Earth. Crediting the authors is unnecessary."

## How to make the outlines

Download the three files into one folder. Then run:

    node tools/outlines.mjs <folder>

The script checks the sha256 of each file, and it prints the constant `OUTLINES`. Each coordinate is a whole number of hundredths of a degree. The first pair of a line is a position (longitude, latitude), and each next pair is the step from the pair before it. The sign `|` is between two lines.

To check that `index.html` holds the same outlines:

    OUTLINE_SOURCES=<folder> node test/map.mjs

## Limits

- The outlines are made for a map of the world. On a map of a city, a border can be some kilometres from its real place.
- The land has no lakes, and small islands are absent, for example Malta, Bahrain, Barbados, and Guam. A map of such an island shows only points and water.
- The borders of states and provinces are only those that the source file holds.
