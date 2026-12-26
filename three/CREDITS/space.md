# Space: sources

Everything below is NASA public-domain material (no NASA endorsement implied; insignia, flags and wordmarks removed) or CC0.

| Used for | Source | URL | Licence |
|---|---|---|---|
| `earth_day` | Blue Marble Next Generation with topography and bathymetry, September 2004, NASA Earth Observatory (Reto Stöckli) | https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/september/world.topo.bathy.200409.3x21600x10800.jpg | NASA, public domain |
| `earth_cloud` | VIIRS / Suomi NPP Corrected Reflectance (True Colour), 2020-09-21, NASA GIBS (clouds separated from the ground by us) | https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi layer `VIIRS_SNPP_CorrectedReflectance_TrueColor` | NASA, public domain |
| `cloud_detail` | MODIS / Terra Corrected Reflectance (True Colour), 2019-07-15 and 2020-01-20, NASA GIBS | same service, layer `MODIS_Terra_CorrectedReflectance_TrueColor` | NASA, public domain |
| `earth_night` | VIIRS Black Marble 2016, NASA GIBS | same service, layer `VIIRS_Black_Marble` | NASA, public domain |
| `earth_water` | MODIS Water Mask, NASA GIBS | same service, layer `MODIS_Water_Mask` | NASA, public domain |
| `moon_color`, `moon_height`, `moon_slope_*`, `moon_detail` | CGI Moon Kit (LRO LROC colour, LOLA elevation 64 px/degree), NASA Scientific Visualization Studio | https://svs.gsfc.nasa.gov/4720/ | NASA, public domain |
| `stars.bin`, `milkyway` | Deep Star Maps 2020 (Hipparcos-2, Tycho-2, Gaia DR2 star data), NASA Scientific Visualization Studio; `stars.bin` measures positions, brightness and colour of 20,000 stars from the 8K map | https://svs.gsfc.nasa.gov/4851/ | NASA, public domain; star data ESA/Gaia/DPAC |
| `station.glb`, crew modules and docking ports on the ships, `mat/gw_*` | Gateway Lunar Space Station 3D model, NASA 3D Resources (surfaces aged, agency wordmark on the arm painted out) | https://science.nasa.gov/3d-resources/gateway-lunar-space-station/ | NASA, public domain |
| crease detail in `mat/sc_mli_n`, `mat/sc_foil_n` | Foil002, Foil003, ambientCG | https://ambientcg.com/view?id=Foil002 , https://ambientcg.com/view?id=Foil003 | CC0 1.0 |
| AgX curve in `src/space/shaders.ts` | three.js (after Google Filament) | https://github.com/mrdoob/three.js | MIT |

Everything else (ships, tiling hull textures, markings, atmosphere) is made by the scripts in `two/tools/space/`.
