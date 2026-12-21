/* Road, Rail & Transit network authoring, planar connected road graph (4-way & T-junctions + BFS pruning),
   GPU mesh building (9-float UV-mapped polygons), 14 architectural building archetypes,
   organic dispersed multi-district city generator with 8 presets & 8 sliders,
   dedicated Airport, Train Station/Railyard, Port/Marina/Ferry/Naval, Mall, Stadium, Industrial Park & Dam generators,
   and A* Intercity Highway / Rail / HSR / Over-water Ferry network routing. */
(function (global) {
  'use strict';

  const ROAD_CLASSES = {
    highway:   { label: 'Highway / Motorway',   width: 0.028, minPx: 1.4, classId: 0, z: 5,   shieldPrefix: 'V-' },
    arterial:  { label: 'Primary / Arterial',   width: 0.019, minPx: 0.9, classId: 1, z: 4,   shieldPrefix: 'R-' },
    collector: { label: 'Secondary / District', width: 0.013, minPx: 0.6, classId: 2, z: 2 },
    local:     { label: 'Local Street',         width: 0.0085, minPx: 0.4, classId: 3, z: 1 },
    rail:      { label: 'Mainline Railway',     width: 0.012, minPx: 1.1, classId: 4, z: 4.5 },
    hsr:       { label: 'High-Speed Rail',      width: 0.015, minPx: 1.3, classId: 5, z: 5.2, shieldPrefix: 'HSR-' },
    metro:     { label: 'Urban Metro / LRT',    width: 0.011, minPx: 0.9, classId: 6, z: 4.8 },
    ferry:     { label: 'Ferry / Sea Lane',     width: 0.014, minPx: 1.3, classId: 7, z: 0.5, waterOnly: true },
    canal:     { label: 'Canal / Waterway',     width: 0.032, minPx: 1.4, classId: 8, z: 0.8 }
  };

  const DISTRICT_ZONES = {
    financial:   { zoneId: 6,  label: 'Financial / Skyrise Core',   density: 0.99 },
    highrise:    { zoneId: 6,  label: 'High-Rise Towers (skyscrapers on plazas)', density: 0.9 },
    cbd:         { zoneId: 6,  label: 'Downtown / CBD',             density: 0.96 },
    historic:    { zoneId: 2,  label: 'Historic / Old Town',        density: 0.82 },
    midrise:     { zoneId: 1,  label: 'Midtown / Mixed Urban',      density: 0.72 },
    commercial:  { zoneId: 10, label: 'Commercial / Retail & Malls',density: 0.78 },
    asian:       { zoneId: 3,  label: 'High-Density Transit',       density: 0.88 },
    residential: { zoneId: 7,  label: 'Residential / Suburbs',      density: 0.36 },
    industrial:  { zoneId: 5,  label: 'Industrial / Logistics',     density: 0.65 },
    port:        { zoneId: 4,  label: 'Port / Waterfront',          density: 0.70 },
    civic:       { zoneId: 8,  label: 'Civic / Campus',             density: 0.48 },
    transit:     { zoneId: 5,  label: 'Transit / Rail Quarter',     density: 0.72 },
    airport:     { zoneId: 9,  label: 'Airport Complex',            density: 0.25 }
  };

  const CITY_PRESETS = {
    us_metro:        { label: 'American Metropolis (NYC / Chicago)',       style: 'grid',       irregularity: 0.48, imperfection: 0.52, density: 0.78, sprawl: 0.68, greenery: 0.35, historic: 0.20, industrial: 0.40, sizeScale: 1.05 },
    us_sunbelt:      { label: 'Sunbelt Sprawl (LA / Houston)',             style: 'grid',       irregularity: 0.62, imperfection: 0.42, density: 0.44, sprawl: 0.92, greenery: 0.32, historic: 0.08, industrial: 0.42, sizeScale: 1.15 },
    euro_historic:   { label: 'European Historic (Paris / Prague)',        style: 'european',   irregularity: 0.68, imperfection: 0.72, density: 0.76, sprawl: 0.35, greenery: 0.45, historic: 0.85, industrial: 0.25, sizeScale: 0.95 },
    east_asian:      { label: 'East Asian Transit Metro (Tokyo / Seoul)',  style: 'asian',      irregularity: 0.58, imperfection: 0.46, density: 0.92, sprawl: 0.55, greenery: 0.28, historic: 0.18, industrial: 0.38, sizeScale: 1.10 },
    port_maritime:   { label: 'Maritime Port City (Rotterdam / Seattle)',  style: 'coastal',    irregularity: 0.72, imperfection: 0.58, density: 0.66, sprawl: 0.50, greenery: 0.35, historic: 0.35, industrial: 0.68, sizeScale: 1.00 },
    planned_capital: { label: 'Planned Capital (DC / Canberra)',           style: 'radial',     irregularity: 0.38, imperfection: 0.28, density: 0.60, sprawl: 0.48, greenery: 0.72, historic: 0.30, industrial: 0.15, sizeScale: 1.00 },
    nordic_coastal:  { label: 'Nordic Waterfront (Stockholm / Oslo)',      style: 'organic',    irregularity: 0.78, imperfection: 0.66, density: 0.54, sprawl: 0.42, greenery: 0.75, historic: 0.45, industrial: 0.22, sizeScale: 0.90 },
    industrial_rail: { label: 'Industrial Rail Hub (Pittsburgh / Osaka)',  style: 'industrial', irregularity: 0.64, imperfection: 0.60, density: 0.64, sprawl: 0.48, greenery: 0.22, historic: 0.25, industrial: 0.88, sizeScale: 1.00 }
  };

  /* Vennsa's cities as described in the Scrapbook ("Major Vennsan Cities"). cfg = the generator's sliders,
     features = what the description adds on top (river crossings, transit, landmarks, names). Matched by name. */
  const CITY_PROFILES = {
    'kalon city': {
      summary: 'Megacity on Kalon Bay: a "Pacific New York", Tokyo/Melbourne mix of skyscrapers and alleys full of small businesses, one of the Pacific’s busiest automated ports, a city-wide subway (KMTN) and Grand Kalon Station (ACEN).',
      cfg: { cityPreset: 'us_metro', cityStyle: 'grid', citySize: 'megacity', irregularity: 0.45, imperfection: 0.42, density: 0.97, sprawl: 0.55, greenery: 0.3, historic: 0.2, industrial: 0.5, sizeScale: 1.1, includeStation: true, includeMetro: true, includePiers: true, includeAirport: false },
      features: { alleys: true, transit: { kind: 'subway', lines: 5, name: 'KMTN', stopEvery: 1.1 }, stationName: 'Grand Kalon Station', portName: 'Port of Kalon', cbdName: 'Kalon One District' }
    },
    'fairmont': {
      summary: 'Oldest mainland city, far inland in the south: agricultural roots, then the rail and industrial heart of the country (San Diego / Denver). South Central Station, the largest in Vennsa, with the radial RIR commuter rail; Star Plaza and The Star Mall.',
      cfg: { cityPreset: 'industrial_rail', cityStyle: 'grid', citySize: 'metro', irregularity: 0.55, imperfection: 0.5, density: 0.78, sprawl: 0.7, greenery: 0.35, historic: 0.35, industrial: 0.78, sizeScale: 1.05, includeStation: true, includeMetro: false, includePiers: false, includeAirport: false },
      features: { commuterRail: 7, commuterName: 'RIR', stationName: 'South Central Station', mallName: 'The Star Mall', cbdName: 'Star Plaza' }
    },
    'new providence': {
      summary: 'The split city across the River Fosse (Boston / Philadelphia, colonial), with supertalls in the inner city on both banks, a vast network of drawbridges, the NPLN streetcar/light rail ("the Zipper") on its own bridges, Providence Station and the Fosse River Ferry and water taxis.',
      cfg: { cityPreset: 'euro_historic', cityStyle: 'european', citySize: 'city', irregularity: 0.55, imperfection: 0.62, density: 0.86, sprawl: 0.42, greenery: 0.42, historic: 0.75, industrial: 0.3, sizeScale: 1.15, includeStation: true, includeMetro: true, includePiers: true, includeAirport: false },
      features: { splitCore: true, bridgeSpacing: 0.42, bridgeWord: 'Drawbridge', transit: { kind: 'tram', lines: 3, name: 'NPLN', stopEvery: 1.0 }, ferryStops: 6, ferryName: 'Fosse River Ferry', stationName: 'Providence Station', cbdName: 'Providence Center', eastCoreName: 'East Bank' }
    },
    'santa clara': {
      summary: 'Southwest, near the coast: rotundas and neoclassical buildings around the circular Grand Rotunda plaza, a 200 m height cap, terraced rooftops and murals, docks, fisheries and shipyards below the escarpments, the SPEA light rail and the underground Grand Rotunda Station.',
      aliases: ['concord', 'new jameson'],
      cfg: { cityPreset: 'euro_historic', cityStyle: 'european', citySize: 'city', irregularity: 0.6, imperfection: 0.6, density: 0.74, sprawl: 0.45, greenery: 0.3, historic: 0.6, industrial: 0.55, sizeScale: 1.05, includeStation: true, includeMetro: true, includePiers: true, includeAirport: false },
      features: { noFinancial: true, rotunda: true, rotundaName: 'Grand Rotunda', transit: { kind: 'tram', lines: 2, name: 'SPEA Light Rail', stopEvery: 0.9 }, stationName: 'Grand Rotunda Station', cbdName: 'Grand Rotunda' }
    },
    'monterey': {
      summary: 'Southeast, inland: sprawling and car-dependent (Los Angeles / Phoenix / Atlanta) with no single downtown, several cores separated by the MMHS freeway grid, strip malls, the small Tempo Glide light rail and Monterey Station out on the edge with big car parks.',
      cfg: { cityPreset: 'us_sunbelt', cityStyle: 'grid', citySize: 'metro', irregularity: 0.62, imperfection: 0.42, density: 0.42, sprawl: 0.95, greenery: 0.3, historic: 0.05, industrial: 0.55, sizeScale: 1.0, includeStation: true, includeMetro: true, includePiers: false, includeAirport: false },
      features: { cores: 5, coreNames: ['North Central', 'Studio District', 'Aviation Row', 'Eastside Plaza', 'Southgate'], freewayGrid: 2.6, freewayPrefix: 'MMHS', freewayShield: 'M', transit: { kind: 'tram', lines: 1, name: 'Tempo Glide', stopEvery: 1.0, reach: 0.55 }, stationEdge: true, stationName: 'Monterey Station', cbdName: 'North Central' }
    },
    'yorktown': {
      summary: 'Southern tip on the Pacific (formerly Duson): 1930s boardwalks, art deco and some of the oldest buildings and factories in the country, a beach-resort and casino economy, naval museums, the Duson Metro (old subway plus a suspended railway to the port) and Yorktown Station on the ocean.',
      aliases: ['duson'],
      cfg: { cityPreset: 'port_maritime', cityStyle: 'coastal', citySize: 'city', irregularity: 0.6, imperfection: 0.5, density: 0.62, sprawl: 0.45, greenery: 0.4, historic: 0.75, industrial: 0.5, sizeScale: 0.95, includeStation: true, includeMetro: true, includePiers: true, includeAirport: false },
      features: { boardwalk: true, boardwalkName: 'Yorktown Boardwalk', transit: { kind: 'subway', lines: 2, name: 'Duson Metro', stopEvery: 1.0 }, stationCoast: true, stationName: 'Yorktown Station', cbdName: 'EDA District', portName: 'Yorktown Harbour' }
    },
    'port veridia': {
      summary: 'The only large port city on Harper Island (Singapore / Taipei / Miami): skyscrapers over tropical art deco, coastal waterways and marinas, the Purple Strip avenue, the elevated CART monorail and beaches; Joint Point Command next door.',
      cfg: { cityPreset: 'port_maritime', cityStyle: 'coastal', citySize: 'small', irregularity: 0.65, imperfection: 0.5, density: 0.9, sprawl: 0.4, greenery: 0.5, historic: 0.45, industrial: 0.35, sizeScale: 1.0, includeStation: false, includeMetro: true, includePiers: true, includeAirport: false },
      features: { boardwalk: true, boardwalkName: 'Veridia Beach Walk', mainStreet: 'Purple Strip', transit: { kind: 'monorail', lines: 2, loop: true, name: 'CART', stopEvery: 0.7, reach: 0.7 }, portName: 'Port Veridia Harbour', cbdName: 'Lumina District' }
    }
  };
  const cityProfile = name => {
    const n = String(name || '').trim().toLowerCase();
    if (!n) return null;
    if (CITY_PROFILES[n]) return { key: n, ...CITY_PROFILES[n] };
    for (const [k, v] of Object.entries(CITY_PROFILES)) if ((v.aliases || []).includes(n)) return { key: k, ...v };
    return null;
  };

  const INFRA_TYPES = {
    airport_intl:  { label: 'International Airport',      cat: 'air',   icon: 'plane',   minK: 0.4 },
    airport_reg:   { label: 'Regional Airfield',          cat: 'air',   icon: 'plane',   minK: 2.2 },
    airbase:       { label: 'Military Airbase',           cat: 'air',   icon: 'jet',     minK: 0.6 },
    station_main:  { label: 'Central Train Station',      cat: 'rail',  icon: 'train',   minK: 1.2 },
    station_local: { label: 'Metro / Commuter Stop',      cat: 'rail',  icon: 'metro',   minK: 6.5 },
    railyard:      { label: 'Freight Railyard',           cat: 'rail',  icon: 'yard',    minK: 3.5 },
    port_major:    { label: 'Deepwater Container Port',   cat: 'sea',   icon: 'anchor',  minK: 0.8 },
    marina:        { label: 'Yacht Marina',               cat: 'sea',   icon: 'sail',    minK: 4.5 },
    ferry_term:    { label: 'Ferry Terminal',             cat: 'sea',   icon: 'ferry',   minK: 2.0 },
    dam:           { label: 'Hydroelectric Dam',          cat: 'water', icon: 'dam',     minK: 2.2 },
    naval_base:    { label: 'Naval Base / Shipyard',      cat: 'sea',   icon: 'naval',   minK: 0.8 },
    lighthouse:    { label: 'Coastal Lighthouse',         cat: 'sea',   icon: 'light',   minK: 4.0 },
    mall:          { label: 'Shopping Mall Complex',      cat: 'civic', icon: 'mall',    minK: 4.5 },
    stadium:       { label: 'Sports Stadium / Arena',     cat: 'civic', icon: 'stadium', minK: 2.8 },
    ind_park:      { label: 'Logistics / Warehouse Park', cat: 'ind',   icon: 'factory', minK: 4.0 }
  };

  const POLY_KIND_MAP = {
    park: 0, pier: 3, runway: 4, taxiway: 5, terminal: 6,
    breakwater: 7, container: 8, marina: 9, dam: 10, plaza: 11,
    house: 12, skyscraper: 13, warehouse: 14, mall: 15, parking: 16, stadium: 17, silo: 18,
    apron: 19, aircraft: 20, hangar: 21, crane: 22, ship_container: 23, bulk: 24, carlot: 25,
    tower: 26, drydock: 27, boat: 28, ship_tanker: 29, ship_cargo: 30, ship_naval: 31, ship_ferry: 32,
    park_pond: 33, park_path: 34, sports_field: 35, woodland: 36, botanical: 37,
    courtyard: 38, civic_hall: 39,
    hospital: 56, school: 57, church: 58, hotel: 59, factory: 60, power_plant: 61,
    parking_garage: 62, supermarket: 63, townhouse: 64, modern_office: 65, fire_police: 66, greenhouse: 67,
    building: 2
  };
  /* default fill per feature kind (a polygon without its own colour) */
  const KIND_COLORS = {
    park: [0.24, 0.39, 0.20], woodland: [0.16, 0.28, 0.13], botanical: [0.23, 0.42, 0.21],
    park_pond: [0.16, 0.34, 0.38], park_path: [0.67, 0.63, 0.55], sports_field: [0.22, 0.49, 0.20],
    plaza: [0.68, 0.65, 0.58], pier: [0.65, 0.64, 0.60], runway: [0.16, 0.17, 0.19], taxiway: [0.30, 0.31, 0.32], apron: [0.50, 0.50, 0.48],
    terminal: [0.68, 0.71, 0.75], mall: [0.74, 0.73, 0.71], warehouse: [0.72, 0.73, 0.75], silo: [0.82, 0.83, 0.84],
    hangar: [0.66, 0.68, 0.70], aircraft: [0.80, 0.16, 0.14], crane: [0.78, 0.22, 0.16], bulk: [0.45, 0.22, 0.15],
    tower: [0.70, 0.72, 0.74], ship_container: [0.16, 0.22, 0.34], ship_tanker: [0.50, 0.14, 0.12],
    ship_cargo: [0.20, 0.24, 0.20], ship_naval: [0.46, 0.49, 0.52], ship_ferry: [0.90, 0.91, 0.93], boat: [0.92, 0.92, 0.90],
    house: [0.52, 0.39, 0.33], townhouse: [0.56, 0.45, 0.38], courtyard: [0.62, 0.50, 0.42],
    skyscraper: [0.34, 0.40, 0.48], modern_office: [0.42, 0.50, 0.58], hotel: [0.58, 0.56, 0.54],
    civic_hall: [0.76, 0.73, 0.67], hospital: [0.84, 0.85, 0.86], school: [0.66, 0.48, 0.40],
    church: [0.68, 0.64, 0.58], fire_police: [0.68, 0.66, 0.64], supermarket: [0.74, 0.72, 0.70],
    factory: [0.54, 0.55, 0.57], power_plant: [0.48, 0.50, 0.52], parking_garage: [0.56, 0.56, 0.54],
    parking: [0.26, 0.27, 0.29], greenhouse: [0.66, 0.80, 0.78], building: [0.58, 0.56, 0.52]
  };
  const PARK_TYPES = {
    pocket:         { label: 'Pocket Park (Small)',       cat: 'small', defaultSize: 'small' },
    plaza:          { label: 'Civic Plaza / Square',      cat: 'small', defaultSize: 'small' },
    playground:     { label: 'Neighborhood Park & Court', cat: 'small', defaultSize: 'small' },
    sports:         { label: 'Sports & Rec Field',        cat: 'small', defaultSize: 'medium' },
    garden:         { label: 'Community / Formal Garden', cat: 'small', defaultSize: 'small' },
    city_park:      { label: 'City / Central Park',       cat: 'large', defaultSize: 'large' },
    botanical:      { label: 'Botanical Gardens',         cat: 'large', defaultSize: 'large' },
    waterfront:     { label: 'Waterfront Promenade Park', cat: 'large', defaultSize: 'medium' },
    sports_complex: { label: 'Regional Sports Complex',   cat: 'large', defaultSize: 'large' },
    nature_reserve: { label: 'Nature Reserve / Woodland', cat: 'large', defaultSize: 'large' }
  };
  const PARK_STYLES = {
    park:         { label: 'City / Lawn Park' },
    woodland:     { label: 'Woodland / Nature Reserve' },
    botanical:    { label: 'Botanical Garden' },
    plaza:        { label: 'Civic Plaza / Square' },
    sports_field: { label: 'Sports Field / Pitch' },
    park_pond:    { label: 'Park Pond / Lake' },
    park_path:    { label: 'Park Walkway / Trail' }
  };
  const BUILDING_TYPES = {
    house:          { label: 'Detached House',           hw: 0.0055, hh: 0.0060 },
    townhouse:      { label: 'Rowhouse / Townhouse',     hw: 0.0110, hh: 0.0055 },
    courtyard:      { label: 'Courtyard Apartment Block',hw: 0.0180, hh: 0.0160 },
    building:       { label: 'Mid-Rise Apartment/Office',hw: 0.0140, hh: 0.0110 },
    skyscraper:     { label: 'Skyscraper / Glass Tower', hw: 0.0160, hh: 0.0150 },
    modern_office:  { label: 'Modern Stepped Office',    hw: 0.0180, hh: 0.0140 },
    hotel:          { label: 'Hotel / Resort Tower',     hw: 0.0160, hh: 0.0120 },
    mall:           { label: 'Retail / Shopping Center', hw: 0.0260, hh: 0.0160 },
    supermarket:    { label: 'Supermarket / Big-Box',    hw: 0.0220, hh: 0.0140 },
    civic_hall:     { label: 'Civic Hall / Museum',      hw: 0.0200, hh: 0.0140 },
    hospital:       { label: 'Hospital / Medical Center',hw: 0.0240, hh: 0.0160 },
    school:         { label: 'School / University',      hw: 0.0240, hh: 0.0160 },
    church:         { label: 'Cathedral / Church',       hw: 0.0150, hh: 0.0110 },
    fire_police:    { label: 'Fire / Police Station',    hw: 0.0130, hh: 0.0095 },
    warehouse:      { label: 'Warehouse / Logistics',    hw: 0.0280, hh: 0.0160 },
    factory:        { label: 'Manufacturing Factory',    hw: 0.0280, hh: 0.0180 },
    power_plant:    { label: 'Power Plant / Substation', hw: 0.0240, hh: 0.0160 },
    silo:           { label: 'Storage Silo / Tank',      hw: 0.0080, hh: 0.0080 },
    parking_garage: { label: 'Multi-Story Parking',      hw: 0.0180, hh: 0.0130 },
    parking:        { label: 'Surface Parking Lot',      hw: 0.0220, hh: 0.0140 },
    stadium:        { label: 'Sports Arena / Stadium',   hw: 0.0360, hh: 0.0280 },
    greenhouse:     { label: 'Conservatory / Greenhouse',hw: 0.0160, hh: 0.0100 },
    terminal:       { label: 'Transit Terminal / Hall',  hw: 0.0240, hh: 0.0120 },
    hangar:         { label: 'Aircraft Hangar',          hw: 0.0220, hh: 0.0150 }
  };
  function mulberry32(a) {
    let t = a >>> 0;
    return function () {
      t += 0x6D2B79F5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash2(x, y) {
    let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  /* ---------- Urban fringe: cities thin out instead of stopping at a hard line ----------
     e = distance from the centre / footprint radius at that angle (1 = the footprint edge). Development starts
     thinning at FRINGE_IN and is gone by FRINGE_OUT; in between, a clumpy noise field decides which patches are
     built up, so the edge breaks into straggling streets, ribbon development along the roads out, and isolated
     clusters. fringeP(e) is the share of land still built up, and it falls off evenly across the whole band.
     A city stores { x, y, r: footprint radii (72 angles), s: noise seed } as city.fringe. */
  const FRINGE_IN = 0.72, FRINGE_OUT = 1.9, FRINGE_N = 72;
  const smooth01 = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  function fringeRadiusAt(fr, th) {
    let t = th / (Math.PI * 2); t -= Math.floor(t);
    const n = fr.r.length, f = t * n, i0 = Math.floor(f) % n, w = f - Math.floor(f);
    return fr.r[i0] * (1 - w) + fr.r[(i0 + 1) % n] * w;
  }
  function fringeE(fr, x, y) {
    const dx = x - fr.x, dy = y - fr.y;
    return Math.hypot(dx, dy) / Math.max(0.05, fringeRadiusAt(fr, Math.atan2(dy, dx)));
  }
  const validFringe = fr => !!(fr && fr.r && fr.r.length >= 8 && isFinite(fr.x) && isFinite(fr.y));
  /* how far from its centre a city's streets and buildings can reach */
  function cityReach(city) {
    const base = (city.radius || 5) * 1.35;
    if (!validFringe(city.fringe)) return base;
    let m = 0; for (const r of city.fringe.r) if (r > m) m = r;
    return Math.max(base, m * FRINGE_OUT + 0.15);
  }

  function segDistSq(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    if (l2 < 1e-10) return (px - ax) ** 2 + (py - ay) ** 2;
    let t = ((px - ax) * dx + (py - ay) * dy) / l2;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    return (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2;
  }

  function pointInTriStrict(p, a, b, c) {
    const d1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const d2 = (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0]);
    const d3 = (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0]);
    return d1 > 1e-12 && d2 > 1e-12 && d3 > 1e-12;
  }

  /* ear-clipping triangulation for simple (possibly concave) polygons; returns flat index triples */
  function triangulate(ptsIn) {
    const pts = [];
    for (const p of ptsIn) {
      const q = pts[pts.length - 1];
      if (!q || Math.abs(q[0] - p[0]) > 1e-7 || Math.abs(q[1] - p[1]) > 1e-7) pts.push(p);
    }
    if (pts.length > 2) { const a = pts[0], z = pts[pts.length - 1]; if (Math.abs(a[0] - z[0]) < 1e-7 && Math.abs(a[1] - z[1]) < 1e-7) pts.pop(); }
    const n = pts.length;
    if (n < 3) return { pts, tris: [] };
    let area = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) area += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    const idx = [];
    for (let i = 0; i < n; i++) idx.push(i);
    if (area < 0) idx.reverse();
    const tris = [];
    let i = 0, stall = 0;
    while (idx.length > 3) {
      const m = idx.length;
      if (stall > m) { for (let k = 1; k < m - 1; k++) tris.push(idx[0], idx[k], idx[k + 1]); return { pts, tris }; }
      const i0 = idx[(i + m - 1) % m], i1 = idx[i % m], i2 = idx[(i + 1) % m];
      const A = pts[i0], B = pts[i1], C = pts[i2];
      const cr = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
      let ear = false;
      if (Math.abs(cr) < 1e-12) { idx.splice(i % m, 1); stall = 0; continue; }
      if (cr > 0) {
        ear = true;
        for (let k = 0; k < m; k++) {
          const j = idx[k];
          if (j === i0 || j === i1 || j === i2) continue;
          if (pointInTriStrict(pts[j], A, B, C)) { ear = false; break; }
        }
      }
      if (ear) { tris.push(i0, i1, i2); idx.splice(i % m, 1); stall = 0; }
      else { i = (i + 1) % m; stall++; }
    }
    if (idx.length === 3) tris.push(idx[0], idx[1], idx[2]);
    return { pts, tris };
  }

  function snapToRoads(x, y, roads, snapDist) {
    let bestD = snapDist, bx = x, by = y, snapped = false;
    for (let ri = 0; ri < roads.length; ri++) {
      const pts = roads[ri].pts;
      if (!pts || pts.length < 2) continue;
      for (let i = 0; i < pts.length; i++) {
        const d = Math.hypot(pts[i][0] - x, pts[i][1] - y);
        if (d < bestD * 0.85) { bestD = d; bx = pts[i][0]; by = pts[i][1]; snapped = true; }
      }
      for (let i = 1; i < pts.length; i++) {
        const ax = pts[i - 1][0], ay = pts[i - 1][1], cx = pts[i][0], cy = pts[i][1];
        const dx = cx - ax, dy = cy - ay, l2 = dx * dx + dy * dy;
        if (l2 < 1e-8) continue;
        let t = ((x - ax) * dx + (y - ay) * dy) / l2;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const px = ax + t * dx, py = ay + t * dy;
        const d = Math.hypot(px - x, py - y);
        if (d < bestD) { bestD = d; bx = px; by = py; snapped = true; }
      }
    }
    return { x: +bx.toFixed(4), y: +by.toFixed(4), snapped };
  }

  function splitPolylineAt(pts, idx) {
    if (!pts || idx <= 0 || idx >= pts.length - 1) return null;
    return [pts.slice(0, idx + 1), pts.slice(idx)];
  }

  function buildRoadLabels(roads) {
    const out = [];
    for (const R of roads) {
      if (!R.pts || R.pts.length < 2) continue;
      let len = 0; const cum = [0];
      for (let i = 1; i < R.pts.length; i++) { len += Math.hypot(R.pts[i][0] - R.pts[i - 1][0], R.pts[i][1] - R.pts[i - 1][1]); cum.push(len); }
      if (len < 0.10) continue;
      const mid = len * 0.5; let idx = 1;
      while (idx < cum.length - 1 && cum[idx] < mid) idx++;
      const a = R.pts[idx - 1], b = R.pts[idx], segL = (cum[idx] - cum[idx - 1]) || 1, t = (mid - cum[idx - 1]) / segL;
      const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      out.push({ id: R.id, kind: R.kind, name: R.name || '', shield: R.shield || '', x, y, angle, len });
    }
    return out;
  }

  const mkRectPts = (ox, oy, ux, uy, nx, ny, hl, hw) => [
    [+(ox - ux * hl - nx * hw).toFixed(4), +(oy - uy * hl - ny * hw).toFixed(4)],
    [+(ox + ux * hl - nx * hw).toFixed(4), +(oy + uy * hl - ny * hw).toFixed(4)],
    [+(ox + ux * hl + nx * hw).toFixed(4), +(oy + uy * hl + ny * hw).toFixed(4)],
    [+(ox - ux * hl + nx * hw).toFixed(4), +(oy - uy * hl + ny * hw).toFixed(4)]
  ];

  /* Local-frame layout builder: u runs along the main axis, n across it; boxes become world polygons on emit. */
  function makeLayout() {
    const items = [], lroads = [], occ = [];
    const L = {
      items, lroads,
      rect(kind, name, u, n, hl, hw, rot = 0, extra = null) {
        const it = Object.assign({ kind, name, u, n, hl, hw, rot }, extra || {});
        items.push(it);
        return it;
      },
      road(kind, name, pts) { lroads.push({ kind, name, pts }); },
      /* axis-aligned (local frame) occupancy so optional buildings never land on top of each other */
      claim(u, n, hl, hw) { occ.push([u - hl, u + hl, n - hw, n + hw]); },
      free(u, n, hl, hw, pad = 0.008) {
        for (const o of occ) if (u + hl + pad > o[0] && u - hl - pad < o[1] && n + hw + pad > o[2] && n - hw - pad < o[3]) return false;
        return true;
      },
      bbox() {
        let u0 = 1e9, u1 = -1e9, n0 = 1e9, n1 = -1e9;
        const acc = (u, n) => { if (u < u0) u0 = u; if (u > u1) u1 = u; if (n < n0) n0 = n; if (n > n1) n1 = n; };
        for (const it of items) {
          const c = Math.cos(it.rot), s = Math.sin(it.rot);
          for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) acc(it.u + c * it.hl * a - s * it.hw * b, it.n + s * it.hl * a + c * it.hw * b);
        }
        for (const r of lroads) for (const p of r.pts) acc(p[0], p[1]);
        return { u0, u1, n0, n1 };
      },
      emit(ox, oy, ang, prefix, cityId) {
        const Ux = Math.cos(ang), Uy = Math.sin(ang), Nx = -Uy, Ny = Ux;
        const toW = (u, n) => [ox + Ux * u + Nx * n, oy + Uy * u + Ny * n];
        const parks = items.map((it, i) => {
          const [wx, wy] = toW(it.u, it.n);
          const c = Math.cos(it.rot), s = Math.sin(it.rot);
          const ax = Ux * c + Nx * s, ay = Uy * c + Ny * s;
          const out = { id: `${prefix}_${i}`, cityId, kind: it.kind, name: it.name, pts: mkRectPts(wx, wy, ax, ay, -ay, ax, it.hl, it.hw) };
          if (it.color) out.color = it.color.map(v => +v.toFixed(3));
          if (it.uvScale) out.uvScale = it.uvScale.map(v => +v.toFixed(2));
          return out;
        });
        const roads = lroads.map((r, i) => ({ id: `${prefix}_r${i}`, cityId, kind: r.kind, name: r.name, pts: r.pts.map(([u, n]) => toW(u, n).map(v => +v.toFixed(4))) }));
        return { parks, roads, toW };
      }
    };
    return L;
  }

  const AC_TYPES = {
    wide:     { hl: 0.045, hw: 0.041 },
    narrow:   { hl: 0.026, hw: 0.024 },
    regional: { hl: 0.016, hw: 0.015 },
    ga:       { hl: 0.0055, hw: 0.0065 },
    fighter:  { hl: 0.010, hw: 0.0068 }
  };

  function generateAirport(opts) {
    const {
      cx, cy, radius = 4.6, cityId = null, cityName = 'Vennsa',
      tier = 'intl', angle = null, windDeg = 270, connectTo = null,
      land, sdfBil, elevL, EW, EH, W, H, seed = 101, findSite = false, avoid = null, connect = true
    } = opts;
    const rng = mulberry32((seed * 7919 + Math.round(cx * 131) * 3 + Math.round(cy * 71)) >>> 0);
    const pick = a => a[Math.floor(rng() * a.length) % a.length];
    const isLand = (x, y) => x >= 2 && y >= 2 && x < W - 2 && y < H - 2 && (sdfBil ? sdfBil(x, y) > 0.55 : !!land[Math.floor(y) * W + Math.floor(x)]);
    const elevAt = (x, y) => elevL ? elevL[Math.max(0, Math.min(EH - 1, Math.floor(y * 0.5))) * EW + Math.max(0, Math.min(EW - 1, Math.floor(x * 0.5)))] : 128;

    const intl = tier === 'intl', base = tier === 'airbase', reg = !intl && !base;
    const sz = intl ? 0.85 + rng() * 0.55 : base ? 0.85 + rng() * 0.35 : 0.7 + rng() * 0.5;
    const rwHL = (intl ? 1.5 : base ? 1.3 : 0.62) * sz;
    const rwHW = reg ? 0.017 + rng() * 0.007 : 0.026 + rng() * 0.010;
    const layout = intl ? pick(['single', 'parallel_close', 'parallel_wide', 'parallel_wide', 'cross', 'triple'])
      : base ? pick(['single', 'parallel_close', 'cross']) : pick(['single', 'single', 'cross']);
    let termStyle = intl ? pick(['linear', 'piers', 'piers', 'satellite', 'ushape']) : base ? 'base' : 'compact';

    /* surface & roof palettes: each airport gets its own mix */
    const ASPH = [0.15, 0.16, 0.18], ASPH2 = [0.23, 0.235, 0.245], CONC = [0.52, 0.52, 0.50], CONC2 = [0.58, 0.56, 0.52];
    const rwCol = pick([ASPH, ASPH, ASPH2, CONC]);
    const twCol = rwCol === CONC ? CONC2 : pick([ASPH2, ASPH, [0.36, 0.36, 0.37]]);
    const apCol = pick([CONC, CONC2, [0.47, 0.47, 0.46], [0.62, 0.61, 0.58]]);
    const roofCol = pick([[0.86, 0.87, 0.89], [0.62, 0.68, 0.76], [0.74, 0.72, 0.68], [0.55, 0.63, 0.62], [0.72, 0.58, 0.46], [0.48, 0.52, 0.58]]);
    const roofDark = roofCol.map(v => v * 0.82);
    const LIV = [[0.80, 0.16, 0.14], [0.12, 0.28, 0.62], [0.10, 0.46, 0.42], [0.92, 0.58, 0.12], [0.22, 0.22, 0.26], [0.55, 0.18, 0.48], [0.85, 0.85, 0.88], [0.10, 0.55, 0.75]];
    const homeLivery = pick(LIV);
    const livery = () => rng() < 0.4 ? homeLivery : pick(LIV);

    const Lo = makeLayout();
    const apronUV = (hl, hw) => ({ color: apCol, uvScale: [hl * 2 / 0.012, hw * 2 / 0.012] });

    /* ---- Runways, blast pads, parallel taxiways, end connectors & rapid exits ---- */
    const tOff = (intl ? 0.15 : base ? 0.13 : 0.09) + rng() * 0.03;
    const twHW = Math.max(0.010, rwHW * 0.55);
    const rws = [{ u: 0, n: 0, hl: rwHL, rot: 0, ts: 1 }];
    const addParallel = sp => rws.push({ u: (rng() - 0.5) * rwHL * 0.3, n: -sp, hl: rwHL * (0.75 + rng() * 0.2), rot: 0, ts: 1 });
    const addCross = () => {
      const rot = (rng() < 0.5 ? -1 : 1) * (0.55 + rng() * 0.45), hl = rwHL * (0.5 + rng() * 0.25);
      rws.push({ u: (rng() < 0.5 ? -1 : 1) * rwHL * (0.35 + rng() * 0.25), n: -Math.abs(Math.sin(rot)) * hl - rwHW * 2, hl, rot, ts: 1 });
    };
    if (layout === 'parallel_close' || layout === 'triple') addParallel(tOff * 0.62 + rwHW * 2 + 0.11 + rng() * 0.05);
    if (layout === 'parallel_wide') addParallel(0.55 + rng() * 0.3);
    if (layout === 'cross' || layout === 'triple') addCross();
    const P = (r, du, dn) => [r.u + du * Math.cos(r.rot) - dn * Math.sin(r.rot), r.n + du * Math.sin(r.rot) + dn * Math.cos(r.rot)];
    rws.forEach((r, ri) => {
      const num = String(((Math.round(((windDeg + r.rot * 57.3) % 360 + 360) % 360 / 10) + 35) % 36) + 1).padStart(2, '0');
      const [ru, rn] = P(r, 0, 0);
      Lo.rect('runway', `${cityName} Runway ${num}${rws.length > 1 ? ['L', 'R', 'C'][ri] || '' : ''}`, ru, rn, r.hl, rwHW, r.rot, { color: rwCol });
      for (const e of [-1, 1]) {
        const [bu, bn] = P(r, e * (r.hl + 0.032), 0);
        Lo.rect('taxiway', 'Blast Pad', bu, bn, 0.03, rwHW * 0.95, r.rot, { color: ASPH2 });
      }
      const to = ri === 0 ? tOff : tOff * 0.62;
      const [tu, tn] = P(r, 0, to * r.ts);
      Lo.rect('taxiway', `Taxiway ${String.fromCharCode(65 + ri)}`, tu, tn, r.hl * 0.97, twHW, r.rot, { color: twCol });
      for (const e of [-1, 1]) {
        const [cu, cn] = P(r, e * r.hl * 0.965, to * r.ts * 0.5);
        Lo.rect('taxiway', 'Runway Entry', cu, cn, to * 0.5, twHW, r.rot + Math.PI / 2, { color: twCol });
      }
      const nEx = r.hl > 1.0 ? 2 : 1;
      for (let k = 0; k < nEx; k++) for (const e of [-1, 1]) {
        const a = Math.PI / 6;
        const [eu, en] = P(r, e * r.hl * (0.12 + 0.3 * k + rng() * 0.08), to * r.ts * 0.5);
        Lo.rect('taxiway', 'Rapid Exit', eu, en, to * 0.5 / Math.sin(a), twHW * 0.9, r.rot - e * r.ts * a, { color: twCol });
      }
      if (ri > 0 && r.rot === 0) {
        /* crossing links between the far runway's taxiway and the main runway */
        for (const e of [-1, 1]) {
          const lu = r.u + e * r.hl * 0.55, n0 = r.n + to, n1 = -rwHW;
          Lo.rect('taxiway', 'Crossing Taxiway', lu, (n0 + n1) / 2, Math.abs(n1 - n0) / 2, twHW, Math.PI / 2, { color: twCol });
        }
      }
    });
    for (const it of Lo.items) if (it.rot === 0) Lo.claim(it.u, it.n, it.hl, it.hw);

    /* ---- Passenger apron & terminal complex ---- */
    const apN0 = tOff + twHW + 0.04;
    let apD = intl ? 0.18 + rng() * 0.07 : base ? 0.12 + rng() * 0.06 : 0.075 + rng() * 0.035;
    if (termStyle === 'satellite') apD = 0.30 + rng() * 0.05;
    const apHL = intl ? (0.45 + rng() * 0.3) * sz : base ? (0.32 + rng() * 0.2) * sz : (0.15 + rng() * 0.1) * sz;
    const apU = (rng() - 0.5) * rwHL * 0.35;
    const apN1 = apN0 + apD;
    Lo.rect('apron', `${cityName} Terminal Apron`, apU, apN0 + apD / 2, apHL, apD / 2, 0, apronUV(apHL, apD / 2));
    Lo.claim(apU, apN0 + apD / 2, apHL, apD / 2);
    const tD = intl ? 0.05 + rng() * 0.035 : base ? 0.03 : 0.024 + rng() * 0.01;
    const acMix = () => intl ? (rng() < 0.32 ? 'wide' : 'narrow') : reg ? (rng() < 0.25 ? 'narrow' : 'regional') : 'fighter';
    const plane = (type, u, n, rot, col) => {
      const t = AC_TYPES[type];
      Lo.rect('aircraft', type === 'fighter' ? 'Fighter' : 'Aircraft', u, n, t.hl, t.hw, rot, { color: col || livery() });
    };
    /* a row of nose-in stands along a building face; dir = +1 when the nose points to +n */
    const standRow = (u0, u1, faceN, dir, occupied = 0.8, mix = acMix) => {
      let u = u0;
      while (u < u1) {
        const type = mix(), t = AC_TYPES[type];
        if (u + t.hw * 2 > u1) break;
        const cu = u + t.hw, cn = faceN - dir * (0.008 + t.hl);
        if (rng() < occupied) {
          plane(type, cu, cn, dir > 0 ? Math.PI / 2 : -Math.PI / 2);
          if (type !== 'fighter' && type !== 'ga') Lo.rect('terminal', 'Jet Bridge', cu + t.hw * 0.3, faceN - dir * 0.008, 0.009, 0.0026, Math.PI / 2, { color: roofDark });
        }
        u += t.hw * 2 + 0.012;
      }
    };
    /* stands along a pier running in n: planes on both sides, noses toward the pier */
    const standCol = (pu, n0, n1, pierHW) => {
      for (const side of [-1, 1]) {
        let n = n0;
        while (n > n1) {
          const type = acMix(), t = AC_TYPES[type];
          if (n - t.hw * 2 < n1) break;
          if (rng() < 0.82) plane(type, pu + side * (pierHW + 0.008 + t.hl), n - t.hw, side > 0 ? Math.PI : 0);
          n -= t.hw * 2 + 0.012;
        }
      }
    };
    let tHL = apHL * 0.85, termN = apN1 + tD / 2;
    if (termStyle === 'piers') {
      const nP = Math.max(2, Math.min(4, Math.floor(apHL * 1.6 / 0.24)));
      if (apHL * 1.6 / nP < 0.2) termStyle = 'linear';
      else {
        tHL = apHL * 0.78;
        Lo.rect('terminal', `${cityName} Terminal`, apU, termN, tHL, tD / 2, 0, { color: roofCol });
        const pierLen = apD * 0.72, pierHW = 0.008;
        for (let k = 0; k < nP; k++) {
          const pu = apU - apHL * 0.8 + (k + 0.5) * (apHL * 1.6 / nP);
          Lo.rect('terminal', `Pier ${String.fromCharCode(65 + k)}`, pu, apN1 - pierLen / 2, pierLen / 2, pierHW, Math.PI / 2, { color: roofCol });
          standCol(pu, apN1 - 0.006, apN1 - pierLen, pierHW);
        }
      }
    }
    if (termStyle === 'satellite') {
      tHL = apHL * 0.62;
      Lo.rect('terminal', `${cityName} Terminal`, apU, termN, tHL, tD / 2, 0, { color: roofCol });
      standRow(apU - tHL, apU + tHL, apN1, 1, 0.75);
      const nS = apHL > 0.55 ? 2 : 1, satN = apN0 + apD * 0.42;
      for (let k = 0; k < nS; k++) {
        const su = nS === 1 ? apU : apU + (k === 0 ? -1 : 1) * apHL * 0.48, sHL = Math.min(0.16, apHL * (nS === 1 ? 0.5 : 0.36));
        Lo.rect('terminal', `Satellite ${k + 1}`, su, satN, sHL, 0.017, 0, { color: roofCol });
        Lo.rect('terminal', 'Concourse Link', su, (satN + apN1) / 2, (apN1 - satN) / 2, 0.004, Math.PI / 2, { color: roofDark });
        standRow(su - sHL, su - 0.01, satN - 0.017, 1, 0.85, () => 'narrow');
        standRow(su + 0.01, su + sHL, satN - 0.017, 1, 0.85, () => 'narrow');
        standRow(su - sHL, su - 0.01, satN + 0.017, -1, 0.85, () => 'narrow');
        standRow(su + 0.01, su + sHL, satN + 0.017, -1, 0.85, () => 'narrow');
      }
    }
    if (termStyle === 'ushape') {
      tHL = apHL * 0.82;
      Lo.rect('terminal', `${cityName} Terminal`, apU, termN, tHL, tD / 2, 0, { color: roofCol });
      const wingLen = apD * 0.62;
      for (const e of [-1, 1]) {
        Lo.rect('terminal', 'Terminal Wing', apU + e * (tHL - 0.012), apN1 - wingLen / 2, wingLen / 2, 0.012, Math.PI / 2, { color: roofCol });
      }
      standRow(apU - tHL + 0.03, apU + tHL - 0.03, apN1, 1, 0.85);
    }
    if (termStyle === 'linear') {
      Lo.rect('terminal', `${cityName} Terminal`, apU, termN, tHL, tD / 2, 0, { color: roofCol });
      standRow(apU - tHL, apU + tHL, apN1, 1, 0.82);
    }
    if (termStyle === 'compact') {
      tHL = 0.06 + rng() * 0.06;
      Lo.rect('terminal', `${cityName} Terminal`, apU, termN, tHL, tD / 2, 0, { color: roofCol });
      standRow(apU - apHL * 0.9, apU + apHL * 0.9, apN1, 1, 0.6);
    }
    if (termStyle === 'base') {
      tHL = apHL * 0.9;
      /* flight-line hangars behind the apron, fighters lined up in front of them */
      const nH = 2 + Math.floor(rng() * 3), hHW = 0.04 + rng() * 0.012, hHL = Math.min(0.07, tHL / nH * 0.42);
      for (let k = 0; k < nH; k++) Lo.rect('hangar', 'Squadron Hangar', apU - tHL + (k + 0.5) * (tHL * 2 / nH), apN1 + hHW, hHL, hHW, 0, { color: pick([[0.52, 0.55, 0.50], [0.60, 0.62, 0.64], [0.46, 0.50, 0.46]]) });
      termN = apN1 + hHW;
      for (let row = 0; row < 2; row++) standRow(apU - tHL, apU + tHL, apN1 - row * 0.03, 1, 0.7, () => 'fighter');
      /* hardened aircraft shelters in dispersed clusters beyond the apron ends */
      for (const e of [-1, 1]) {
        const nS = 3 + Math.floor(rng() * 4);
        for (let k = 0; k < nS; k++) {
          const su = apU + e * (apHL + 0.08 + k * 0.05), sn = apN0 + 0.02 + (k % 2) * 0.05;
          if (!Lo.free(su, sn, 0.016, 0.013)) continue;
          Lo.rect('hangar', 'Aircraft Shelter', su, sn, 0.015, 0.012, 0, { color: [0.48, 0.50, 0.44] });
          Lo.rect('taxiway', 'Shelter Link', su, (tOff + sn) / 2, (sn - tOff) / 2, 0.005, Math.PI / 2, { color: twCol });
          Lo.claim(su, sn, 0.016, 0.013);
        }
      }
    }
    Lo.claim(apU, termN, tHL, tD / 2 + 0.01);

    /* ---- Cargo, maintenance, GA & support facilities (only where they fit) ---- */
    if (intl || rng() < 0.3) {
      const cHL = (intl ? 0.12 + rng() * 0.1 : 0.07) * sz, cu = apU + apHL + 0.05 + cHL, cn = apN0 + apD / 2;
      if (Lo.free(cu, cn, cHL, apD / 2) && cu + cHL < rwHL) {
        Lo.rect('apron', 'Cargo Apron', cu, cn, cHL, apD / 2, 0, apronUV(cHL, apD / 2));
        Lo.claim(cu, cn, cHL, apD / 2 + 0.06);
        const nW = intl ? 1 + Math.floor(rng() * 3) : 1;
        for (let k = 0; k < nW; k++) Lo.rect('warehouse', 'Air Cargo Centre', cu - cHL + (k + 0.5) * (cHL * 2 / nW), apN1 + 0.03, cHL / nW * 0.86, 0.026, 0, { color: pick([[0.70, 0.72, 0.74], [0.62, 0.64, 0.68], [0.76, 0.74, 0.70]]) });
        standRow(cu - cHL, cu + cHL, apN1, 1, 0.7, () => intl ? 'wide' : 'narrow');
      }
    }
    if (intl ? rng() < 0.75 : rng() < 0.35) {
      const nH = intl ? 2 + Math.floor(rng() * 3) : 1, hHL = intl ? 0.045 + rng() * 0.02 : 0.025, hHW = intl ? 0.04 + rng() * 0.012 : 0.022;
      const mHL = nH * (hHL + 0.012), mu = apU - apHL - 0.05 - mHL, mn = apN0 + apD / 2;
      if (Lo.free(mu, mn, mHL, apD / 2) && mu - mHL > -rwHL) {
        Lo.rect('apron', 'Maintenance Apron', mu, mn, mHL, apD / 2, 0, apronUV(mHL, apD / 2));
        Lo.claim(mu, mn, mHL, apD / 2 + 0.06);
        const hc = pick([[0.62, 0.66, 0.72], [0.70, 0.71, 0.72], [0.44, 0.52, 0.62], [0.78, 0.78, 0.76]]);
        for (let k = 0; k < nH; k++) Lo.rect('hangar', 'Maintenance Hangar', mu - mHL + (k + 0.5) * (mHL * 2 / nH), apN1 + hHW - 0.01, hHL, hHW, 0, { color: hc });
        if (rng() < 0.7) plane(intl ? 'wide' : 'narrow', mu, apN0 + apD * 0.35, Math.PI / 2);
      }
    }
    if (reg || (intl && rng() < 0.3)) {
      /* general-aviation corner: T-hangars and light aircraft */
      const gu = apU + (rng() < 0.5 ? -1 : 1) * (apHL + 0.14), gn = apN0 + 0.05;
      if (Lo.free(gu, gn, 0.1, 0.05)) {
        Lo.rect('apron', 'General Aviation Apron', gu, gn, 0.1, 0.045, 0, apronUV(0.1, 0.045));
        for (let k = 0; k < 4; k++) Lo.rect('hangar', 'T-Hangar', gu - 0.075 + k * 0.05, gn + 0.062, 0.02, 0.016, 0, { color: [0.74, 0.74, 0.72] });
        for (let k = 0; k < 6; k++) if (rng() < 0.7) plane('ga', gu - 0.08 + k * 0.032, gn - 0.012 + (k % 2) * 0.02, Math.PI / 2 + (rng() - 0.5) * 0.4);
        Lo.claim(gu, gn + 0.02, 0.1, 0.075);
      }
    }
    const place = (hl, hw, tries) => {
      for (const [u, n] of tries) if (Lo.free(u, n, hl, hw)) { Lo.claim(u, n, hl, hw); return [u, n]; }
      return null;
    };
    const lsN = termN + tD / 2 + 0.02;
    const tw = place(0.009, 0.009, [[apU + tHL + 0.04, lsN + 0.02], [apU - tHL - 0.04, lsN + 0.02], [apU + apHL + 0.03, apN0 + 0.02], [apU, apN0 - 0.025]]);
    if (tw) Lo.rect('tower', 'Control Tower', tw[0], tw[1], 0.008 + rng() * 0.003, 0.008 + rng() * 0.003, 0, { color: [0.72, 0.74, 0.76] });
    const fs = place(0.016, 0.011, [[-rwHL * 0.45, tOff + 0.05], [rwHL * 0.45, tOff + 0.05], [0, tOff + 0.05], [-rwHL * 0.7, apN0 + 0.03]]);
    if (fs) Lo.rect('terminal', 'Fire & Rescue Station', fs[0], fs[1], 0.015, 0.01, 0, { color: [0.64, 0.26, 0.22] });
    const nT = 3 + Math.floor(rng() * 4);
    const ff = place(0.012 * nT + 0.01, 0.03, [[apU + apHL + 0.2, lsN + 0.06], [apU - apHL - 0.2, lsN + 0.06], [rwHL * 0.6, apN1 + 0.06], [-rwHL * 0.6, apN1 + 0.06]]);
    if (ff) for (let k = 0; k < nT; k++) {
      const r = 0.009 + rng() * 0.006;
      Lo.rect('silo', 'Fuel Tank', ff[0] - 0.012 * nT + k * 0.024 + 0.012, ff[1] + ((k % 2) - 0.5) * 0.026, r, r, 0, { color: [0.80, 0.81, 0.80] });
    }

    /* ---- Landside: curbside road, garages, surface lots, rental lots & the access loop ---- */
    const lsDepth = intl ? 0.2 + rng() * 0.08 : 0.1;
    const lsU0 = apU - tHL - 0.04, lsU1 = apU + tHL + 0.04, lsN1 = lsN + lsDepth;
    Lo.road('collector', `${cityName} Airport Departures`, [[lsU0, lsN + 0.008], [lsU1, lsN + 0.008]]);
    if (!base) {
      const nG = intl ? 1 + Math.floor(rng() * 2) : 0;
      for (let k = 0; k < nG; k++) {
        const gw = Math.min(0.09, tHL * 0.4);
        Lo.rect('terminal', 'Parking Garage', apU + (nG === 1 ? 0 : (k ? 1 : -1) * tHL * 0.45), lsN + 0.05, gw, 0.026, 0, { color: [0.44, 0.45, 0.47] });
      }
      const nLots = intl ? 2 + Math.floor(rng() * 3) : 1 + Math.floor(rng() * 2);
      const lotW = (lsU1 - lsU0) / nLots;
      for (let k = 0; k < nLots; k++) {
        const lu = lsU0 + (k + 0.5) * lotW, hl = lotW * 0.44, hw = (lsDepth - (nG ? 0.1 : 0.04)) * 0.42;
        const ln = lsN1 - hw - 0.012;
        if (hw < 0.012) continue;
        if (rng() < 0.3) Lo.rect('carlot', 'Rental Car Lot', lu, ln, hl, hw, 0, { color: [0.27, 0.28, 0.30], uvScale: [hl * 2 / 0.0036, hw * 2 / 0.012] });
        else Lo.rect('parking', 'Long-Stay Parking', lu, ln, hl, hw, 0, { color: [0.26, 0.27, 0.29] });
      }
      if (intl && rng() < 0.7) Lo.rect('terminal', 'Airport Hotel', lsU1 + 0.04, lsN + 0.06, 0.03, 0.02, 0, { color: [0.70, 0.66, 0.60] });
    } else {
      for (let k = 0; k < 4; k++) Lo.rect('terminal', 'Barracks', lsU0 + 0.05 + k * 0.07, lsN + 0.05, 0.025, 0.012, 0, { color: [0.66, 0.62, 0.54] });
    }
    Lo.road('collector', `${cityName} Airport Loop`, [[lsU0, lsN + 0.008], [lsU0, lsN1], [lsU1, lsN1], [lsU1, lsN + 0.008]]);
    const entrance = [apU, lsN1];

    /* perimeter service road + the airfield district around everything */
    const bb = Lo.bbox(), mg = 0.05;
    Lo.road('local', 'Airport Perimeter Rd', [[bb.u0 - mg, bb.n0 - mg], [bb.u1 + mg, bb.n0 - mg], [bb.u1 + mg, bb.n1 + mg], [bb.u0 - mg, bb.n1 + mg], [bb.u0 - mg, bb.n0 - mg]]);

    /* ---- Site selection over the full footprint ---- */
    const baseAng = angle != null ? angle : ((windDeg * Math.PI) / 180 + (rng() - 0.5) * 0.35);
    const footprintOk = (tx, ty, a) => {
      const ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
      for (let i = 0; i <= 10; i++) for (let j = 0; j <= 5; j++) {
        const m2 = mg + 0.05, u = bb.u0 - m2 + (bb.u1 - bb.u0 + 2 * m2) * i / 10, n = bb.n0 - m2 + (bb.n1 - bb.n0 + 2 * m2) * j / 5;
        const x = tx + ux * u + nx * n, y = ty + uy * u + ny * n;
        if (!isLand(x, y) || (avoid && avoid(x, y))) return false;
      }
      return true;
    };
    let ax = cx, ay = cy, bestAng = baseAng;
    if (findSite) {
      let bestScore = -1e9, found = false;
      const half = Math.hypot(bb.u1 - bb.u0, bb.n1 - bb.n0) * 0.5;
      for (const dm of [0.7, 1.0, 1.35, 1.8, 2.4]) {
        for (let a = 0; a < 24; a++) {
          const th = (a / 24) * Math.PI * 2, dist = radius + half * dm;
          for (const da of [0, 0.3, -0.3, 0.6, -0.6]) {
            const ang = baseAng + da;
            const tx = cx + Math.cos(th) * dist, ty = cy + Math.sin(th) * dist;
            if (!footprintOk(tx, ty, ang)) continue;
            const e0 = elevAt(tx, ty);
            const eDiff = Math.abs(elevAt(tx + Math.cos(ang) * rwHL, ty + Math.sin(ang) * rwHL) - elevAt(tx - Math.cos(ang) * rwHL, ty - Math.sin(ang) * rwHL)) + Math.abs(e0 - 128) * 0.3;
            const sc = 30 - eDiff - dm * 4 - Math.abs(da) * 6 + rng() * 2;
            if (sc > bestScore) { bestScore = sc; ax = tx; ay = ty; bestAng = ang; found = true; }
          }
        }
      }
      if (!found) return { parks: [], roads: [], districts: [], infra: [], ax: cx, ay: cy, entrance: null };
    }

    const uid = `${seed}_${Math.round(ax * 100)}_${Math.round(ay * 100)}`;
    const em = Lo.emit(ax, ay, bestAng, `ap_${uid}`, cityId);
    const parks = em.parks, roads = em.roads, districts = [], infra = [];
    const ux = Math.cos(bestAng), uy = Math.sin(bestAng), nx = -uy, ny = ux;
    const bcU = (bb.u0 + bb.u1) / 2, bcN = (bb.n0 + bb.n1) / 2, [dcx, dcy] = em.toW(bcU, bcN);
    districts.push({
      id: `ap_dist_${uid}`, cityId, name: `${cityName} Airfield`, zone: 'airport', style: 'airport', ground: true,
      pts: mkRectPts(dcx, dcy, ux, uy, nx, ny, (bb.u1 - bb.u0) / 2 + mg + 0.03, (bb.n1 - bb.n0) / 2 + mg + 0.03)
    });

    const cleanCode = String(cityName || 'VNS').replace(/[^A-Za-z]/g, '').toUpperCase();
    const code = (cleanCode.slice(0, 3) || 'VNS').padEnd(3, 'X');
    const apKind = intl ? 'airport_intl' : base ? 'airbase' : 'airport_reg';
    const label = base ? `${cityName} Air Base` : `${cityName} ${intl ? 'Intl' : 'Regional'} (${code})`;
    const [ix, iy] = em.toW(apU, termN);
    infra.push({ id: `inf_ap_${uid}`, cityId, kind: apKind, name: label, code, x: +ix.toFixed(3), y: +iy.toFixed(3) });

    const [ex, ey] = em.toW(entrance[0], entrance[1]);
    if (connect && (connectTo || findSite)) {
      let tx, ty;
      if (connectTo) { tx = connectTo[0]; ty = connectTo[1]; }
      else {
        /* stop at the city's edge instead of driving straight through its streets */
        const d = Math.hypot(ex - cx, ey - cy) || 1;
        tx = cx + (ex - cx) / d * radius * 0.9; ty = cy + (ey - cy) / d * radius * 0.9;
      }
      roads.push({ id: `ap_rd_${uid}`, cityId, kind: 'arterial', name: `${cityName} Airport Pkwy`, pts: [[+tx.toFixed(4), +ty.toFixed(4)], [+ex.toFixed(4), +ey.toFixed(4)]] });
    }

    return { parks, roads, districts, infra, ax, ay, entrance: [ex, ey] };
  }

  function generateTrainStation(opts) {
    const {
      cx, cy, cityId = null, cityName = 'Vennsa', tier = 'main',
      angle = 0, seed = 101
    } = opts;
    const ux = Math.cos(angle), uy = Math.sin(angle), nx = -uy, ny = ux;
    const uid = `${seed}_${Math.round(cx * 100)}_${Math.round(cy * 100)}`;
    const parks = [], roads = [], infra = [];

    const nTracks = tier === 'railyard' ? 8 : tier === 'main' ? 6 : 3;
    const trLen = tier === 'railyard' ? 0.65 : tier === 'main' ? 0.42 : 0.24;
    const trSp = 0.016;
    const throat0 = [+(cx - ux * (trLen + 0.22)).toFixed(4), +(cy - uy * (trLen + 0.22)).toFixed(4)];
    const throat1 = [+(cx + ux * (trLen + 0.22)).toFixed(4), +(cy + uy * (trLen + 0.22)).toFixed(4)];
    for (let t = 0; t < nTracks; t++) {
      const off = (t - (nTracks - 1) * 0.5) * trSp;
      const p0 = [+(cx - ux * trLen + nx * off).toFixed(4), +(cy - uy * trLen + ny * off).toFixed(4)];
      const p1 = [+(cx + ux * trLen + nx * off).toFixed(4), +(cy + uy * trLen + ny * off).toFixed(4)];
      roads.push({ id: `st_tr_${uid}_${t}`, cityId, kind: 'rail', name: `${cityName} Station Track`, pts: [throat0, p0, p1, throat1] });
    }

    if (tier === 'railyard') {
      parks.push({ id: `ry_ap_${uid}`, cityId, kind: 'taxiway', name: `${cityName} Intermodal Yard`, pts: mkRectPts(cx, cy, ux, uy, nx, ny, trLen * 0.9, nTracks * trSp * 0.65) });
      parks.push({ id: `ry_ct_${uid}`, cityId, kind: 'container', name: 'Freight Containers', pts: mkRectPts(cx + nx * 0.11, cy + ny * 0.11, ux, uy, nx, ny, trLen * 0.55, 0.045) });
      parks.push({ id: `ry_sh_${uid}`, cityId, kind: 'terminal', name: 'Freight Depot', color: [0.64, 0.65, 0.67], pts: mkRectPts(cx - nx * 0.11, cy - ny * 0.11, ux, uy, nx, ny, 0.22, 0.032) });
      infra.push({ id: `inf_ry_${uid}`, cityId, kind: 'railyard', name: `${cityName} Freight Yard`, x: +cx.toFixed(3), y: +cy.toFixed(3) });
    } else {
      const shL = tier === 'main' ? 0.20 : 0.11;
      const shW = nTracks * trSp * 0.6 + 0.014;
      parks.push({ id: `st_pl_${uid}`, cityId, kind: 'plaza', name: `${cityName} Station Plaza`, pts: mkRectPts(cx - nx * (shW + 0.04), cy - ny * (shW + 0.04), ux, uy, nx, ny, shL * 1.1, 0.04) });
      parks.push({ id: `st_sh_${uid}`, cityId, kind: 'terminal', name: `${cityName} Train Shed`, color: [0.70, 0.74, 0.78], pts: mkRectPts(cx, cy, ux, uy, nx, ny, shL, shW) });
      const kind = tier === 'main' ? 'station_main' : 'station_local';
      infra.push({ id: `inf_st_${uid}`, cityId, kind, name: tier === 'main' ? `${cityName} Central Station` : `${cityName} Metro`, x: +cx.toFixed(3), y: +cy.toFixed(3) });
    }

    return { parks, roads, infra, sx: cx, sy: cy, throats: [throat0, throat1], dir: [ux, uy] };
  }

  function generatePort(opts) {
    const {
      cx, cy, radius = 4.6, cityId = null, cityName = 'Vennsa',
      tier = 'port_major', angle = null, sdfBil, seed = 101, maxDist = null, noSpur = false, spurTo = null
    } = opts;
    const rng = mulberry32((seed * 4099 + Math.round(cx * 97) * 5 + Math.round(cy * 53)) >>> 0);
    const pick = a => a[Math.floor(rng() * a.length) % a.length];
    const empty = { parks: [], roads: [], infra: [], districts: [] };
    let bx = cx, by = cy, sx = 1, sy = 0;

    if (sdfBil) {
      let bestCoast = null, bd = 1e9;
      const lim = maxDist != null ? maxDist : radius + 8;
      for (let a = 0; a < 32; a++) {
        const th = (a / 32) * Math.PI * 2;
        for (let d = 0.2; d < lim; d += 0.3) {
          const tx = cx + Math.cos(th) * d, ty = cy + Math.sin(th) * d;
          if (sdfBil(tx, ty) <= 0.05) { if (d < bd) { bd = d; bestCoast = { x: tx, y: ty, th }; } break; }
        }
      }
      if (!bestCoast) return empty;
      bx = bestCoast.x; by = bestCoast.y;
      /* seaward normal from the coast distance field, averaged over a wider stencil so small coves don't flip it */
      let gx = 0, gy = 0;
      for (const r of [0.4, 0.9, 1.6]) { gx += sdfBil(bx + r, by) - sdfBil(bx - r, by); gy += sdfBil(bx, by + r) - sdfBil(bx, by - r); }
      const gl = Math.hypot(gx, gy);
      if (gl > 1e-4) { sx = -gx / gl; sy = -gy / gl; }
      else { sx = Math.cos(bestCoast.th); sy = Math.sin(bestCoast.th); }
    } else if (angle != null) {
      sx = Math.cos(angle); sy = Math.sin(angle);
    }

    /* local frame: u runs along the coast, n points out to sea (n > 0 is water) */
    const ang = Math.atan2(-sx, sy);
    const Ux = Math.cos(ang), Uy = Math.sin(ang), Nx = -Uy, Ny = Ux;
    const toW = (u, n) => [bx + Ux * u + Nx * n, by + Uy * u + Ny * n];
    const sea = (u, n) => !sdfBil || sdfBil(...toW(u, n)) < -0.02;
    const Lo = makeLayout();
    const uid = `${seed}_${Math.round(bx * 100)}_${Math.round(by * 100)}`;
    const CONC = pick([[0.55, 0.55, 0.53], [0.60, 0.59, 0.56], [0.50, 0.51, 0.50], [0.57, 0.55, 0.51]]);
    const apron = (name, u, n, hl, hw, col = CONC) => Lo.rect('apron', name, u, n, hl, hw, 0, { color: col, uvScale: [hl * 2 / 0.014, hw * 2 / 0.014] });
    /* moor a line of ships along a quay face running in u (n = face line, ships seaward of it) */
    const berth = (s0, s1, face, kind, name, hlR, hwR, cols, fill = 0.85) => {
      let u = s0 + 0.02;
      while (u < s1) {
        const hl = hlR[0] + rng() * (hlR[1] - hlR[0]), hw = hwR[0] + rng() * (hwR[1] - hwR[0]);
        if (u + hl * 2 > s1) break;
        const cu = u + hl, cn = face + 0.006 + hw;
        if (rng() < fill && sea(cu, cn) && sea(cu - hl * 0.9, cn) && sea(cu + hl * 0.9, cn) && sea(cu, cn + hw)) {
          Lo.rect(kind, name, cu, cn, hl, hw, rng() < 0.5 ? 0 : Math.PI, { color: pick(cols) });
        }
        u += hl * 2 + 0.02 + rng() * 0.03;
      }
    };
    const SHIP_HULLS = [[0.14, 0.20, 0.34], [0.50, 0.13, 0.11], [0.12, 0.13, 0.15], [0.18, 0.34, 0.30], [0.30, 0.32, 0.36]];
    const parks = [], roads = [], infra = [];
    let reserve = null, landPt = null, railPt = null, blvd = null;

    if (tier === 'port_major') {
      const sizeMul = 0.8 + rng() * 0.5;
      const qHL = (0.7 + rng() * 0.5) * sizeMul, yD = 0.42 + rng() * 0.2, qN = 0.06;
      /* reclaimed terminal platform, its seaward edge is the quay wall */
      apron(`${cityName} Port Terminals`, 0, (qN - yD) / 2, qHL, (yD + qN) / 2);
      Lo.rect('pier', 'Quay Wall', 0, qN - 0.006, qHL, 0.007);

      const nT = 2 + Math.floor(rng() * 3);
      const pool = ['container', 'bulk', 'tank', 'roro', 'general'];
      const types = ['container'];
      while (types.length < nT) {
        const t = pick(pool);
        if (t !== 'container' && types.includes(t)) continue;
        if (t === 'container' && types.filter(x => x === 'container').length >= 2) continue;
        types.push(t);
      }
      for (let i = types.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [types[i], types[j]] = [types[j], types[i]]; }
      const wts = types.map(t => (t === 'container' ? 1.4 : 1) * (0.7 + rng() * 0.6)), wsum = wts.reduce((a, b) => a + b, 0);
      let s = -qHL;
      types.forEach((type, ti) => {
        const w = qHL * 2 * wts[ti] / wsum, s0 = s + 0.015, s1 = s + w - 0.015, sc = (s0 + s1) / 2, sw = s1 - s0;
        s += w;
        if (ti > 0) Lo.rect('taxiway', 'Terminal Fence Lane', s0 - 0.015, (qN - yD) / 2, (yD + qN) / 2 * 0.98, 0.006, Math.PI / 2, { color: [0.36, 0.36, 0.37] });
        if (type === 'container') {
          const blockD = 0.04 + rng() * 0.012, lane = 0.016 + rng() * 0.006;
          const nb = Math.max(1, Math.round((sw - 0.04) / (0.12 + rng() * 0.05))), bw = (sw - 0.04) / nb;
          for (let n = -0.07; n - blockD > -yD + 0.06; n -= blockD + lane) {
            for (let b = 0; b < nb; b++) {
              const hl = bw / 2 - 0.008;
              Lo.rect('container', 'Container Stacks', s0 + 0.02 + (b + 0.5) * bw, n - blockD / 2, hl, blockD / 2, 0, { color: [0.55, 0.55, 0.53], uvScale: [hl * 2 / 0.0175, blockD / 0.0045] });
            }
          }
          const nc = Math.max(2, Math.floor(sw / (0.06 + rng() * 0.03)));
          const crCol = pick([[0.78, 0.20, 0.16], [0.16, 0.34, 0.62], [0.86, 0.86, 0.84], [0.90, 0.55, 0.12], [0.22, 0.50, 0.30]]);
          for (let k = 0; k < nc; k++) Lo.rect('crane', 'Ship-to-Shore Crane', s0 + (k + 0.5) * sw / nc, qN - 0.01, 0.058, 0.011, Math.PI / 2, { color: crCol });
          berth(s0, s1, qN, 'ship_container', 'Container Ship', [0.12, 0.21], [0.022, 0.032], SHIP_HULLS);
        } else if (type === 'bulk') {
          const pc = pick([[0.11, 0.11, 0.12], [0.46, 0.22, 0.15], [0.78, 0.66, 0.42], [0.56, 0.55, 0.52], [0.86, 0.78, 0.24]]);
          const nRows = 2 + Math.floor(rng() * 2), rowD = (yD - 0.16) / nRows;
          for (let r = 0; r < nRows; r++) {
            const rn = -0.1 - r * rowD - rowD / 2, nPile = 1 + Math.floor(rng() * 3), pl = sw / nPile;
            for (let k = 0; k < nPile; k++) Lo.rect('bulk', 'Stockpile', s0 + (k + 0.5) * pl, rn, pl * (0.36 + rng() * 0.1), rowD * (0.3 + rng() * 0.1), 0, { color: pc.map(v => v * (0.9 + rng() * 0.2)) });
            Lo.rect('pier', 'Conveyor', sc, rn + rowD / 2, sw * 0.48, 0.0028, 0, { color: [0.62, 0.62, 0.60] });
          }
          Lo.rect('pier', 'Conveyor', sc + sw * 0.2, (qN - 0.1) / 2, (0.1 + qN) / 2, 0.0028, Math.PI / 2, { color: [0.62, 0.62, 0.60] });
          for (let k = 0; k < 1 + Math.floor(rng() * 2); k++) Lo.rect('crane', 'Ship Loader', s0 + sw * (0.3 + k * 0.4), qN - 0.008, 0.045, 0.008, Math.PI / 2, { color: [0.88, 0.70, 0.16] });
          berth(s0, s1, qN, 'ship_cargo', 'Bulk Carrier', [0.13, 0.2], [0.022, 0.03], [[0.22, 0.26, 0.20], [0.40, 0.12, 0.10], [0.12, 0.14, 0.18], [0.36, 0.30, 0.24]]);
        } else if (type === 'tank') {
          apron('Tank Farm Bund', sc, -0.04 - (yD - 0.1) / 2, sw / 2 - 0.01, (yD - 0.12) / 2, [0.45, 0.46, 0.43]);
          const tr = 0.016 + rng() * 0.012, sp = tr * 2 + 0.016;
          const cols = Math.max(1, Math.floor((sw - 0.03) / sp)), rows = Math.max(1, Math.floor((yD - 0.14) / sp));
          for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
            if (rng() < 0.12) continue;
            const rr = tr * (0.75 + rng() * 0.35);
            Lo.rect('silo', 'Storage Tank', s0 + 0.015 + (c + 0.5) * ((sw - 0.03) / cols), -0.06 - (r + 0.5) * sp, rr, rr, 0, { color: pick([[0.84, 0.85, 0.86], [0.78, 0.79, 0.78], [0.70, 0.72, 0.70]]) });
          }
          const ju = sc, jl = 0.18 + rng() * 0.16;
          if (sea(ju, qN + jl) && sea(ju, qN + jl * 0.5)) {
            Lo.rect('pier', 'Tanker Jetty', ju, qN + jl / 2, jl / 2, 0.005, Math.PI / 2);
            Lo.rect('pier', 'Jetty Head', ju, qN + jl, 0.07, 0.012);
            const thl = 0.14 + rng() * 0.08, thw = 0.024 + rng() * 0.008;
            if (sea(ju, qN + jl + 0.02 + thw) && sea(ju - thl, qN + jl + 0.02 + thw) && sea(ju + thl, qN + jl + 0.02 + thw)) {
              Lo.rect('ship_tanker', 'Tanker', ju, qN + jl + 0.018 + thw, thl, thw, rng() < 0.5 ? 0 : Math.PI, { color: pick([[0.50, 0.13, 0.11], [0.16, 0.30, 0.24], [0.12, 0.13, 0.15], [0.28, 0.30, 0.34]]) });
            }
          } else berth(s0, s1, qN, 'ship_tanker', 'Tanker', [0.12, 0.18], [0.022, 0.03], [[0.50, 0.13, 0.11], [0.16, 0.30, 0.24]]);
        } else if (type === 'roro') {
          const nL = 2 + Math.floor(rng() * 3), ld = (yD - 0.14) / nL;
          for (let k = 0; k < nL; k++) {
            const hl = sw / 2 - 0.02, hw = ld * 0.4;
            Lo.rect('carlot', 'Vehicle Storage', sc, -0.07 - (k + 0.5) * ld, hl, hw, 0, { color: [0.28, 0.29, 0.31], uvScale: [hl * 2 / 0.0036, hw * 2 / 0.012] });
          }
          if (rng() < 0.6) Lo.rect('terminal', 'Car Terminal Deck', s1 - 0.06, -yD + 0.06, 0.05, 0.035, 0, { color: [0.48, 0.50, 0.52] });
          berth(s0, s1, qN, 'ship_ferry', 'Ro-Ro Carrier', [0.1, 0.16], [0.02, 0.028], [[0.86, 0.86, 0.88], [0.20, 0.32, 0.56], [0.70, 0.18, 0.16]]);
        } else {
          const nW = 2 + Math.floor(rng() * 3), ww = sw / nW;
          const wc = pick([[0.72, 0.73, 0.75], [0.62, 0.64, 0.68], [0.70, 0.62, 0.52], [0.56, 0.62, 0.66]]);
          for (let k = 0; k < nW; k++) Lo.rect('warehouse', 'Transit Shed', s0 + (k + 0.5) * ww, -0.09 - 0.035, ww * 0.42, 0.035, 0, { color: wc.map(v => v * (0.94 + rng() * 0.1)) });
          for (let k = 0; k < 2; k++) Lo.rect('crane', 'Harbour Crane', s0 + sw * (0.25 + k * 0.5), qN - 0.012, 0.03, 0.006, Math.PI / 2 + (rng() - 0.5) * 0.8, { color: [0.86, 0.66, 0.16] });
          berth(s0, s1, qN, 'ship_cargo', 'General Cargo Ship', [0.07, 0.12], [0.014, 0.02], SHIP_HULLS);
        }
      });

      /* breakwaters (with lights at the tips), sometimes a detached outer mole */
      const armLen = 0.32 + rng() * 0.3;
      for (const e of [-1, 1]) {
        const au = e * (qHL + 0.06), rot = Math.PI / 2 + e * (0.22 + rng() * 0.15);
        const mu = au + Math.cos(rot) * armLen / 2, mn = qN + Math.sin(rot) * armLen / 2;
        if (!sea(mu, mn) || !sea(au + Math.cos(rot) * armLen, qN + Math.sin(rot) * armLen)) continue;
        Lo.rect('breakwater', 'Harbour Breakwater', mu, mn, armLen / 2, 0.016, rot);
        Lo.rect('tower', 'Harbour Light', au + Math.cos(rot) * armLen, qN + Math.sin(rot) * armLen, 0.007, 0.007, 0, { color: e > 0 ? [0.78, 0.18, 0.16] : [0.18, 0.56, 0.24] });
      }
      if (rng() < 0.45 && sea(0, qN + armLen + 0.08) && sea(-qHL * 0.5, qN + armLen + 0.08) && sea(qHL * 0.5, qN + armLen + 0.08)) {
        Lo.rect('breakwater', 'Outer Mole', 0, qN + armLen + 0.08, qHL * 0.55, 0.016);
      }

      /* landside: gate, port authority, rail sidings and the harbour boulevard */
      Lo.rect('terminal', 'Port Gate', (rng() - 0.5) * qHL, -yD + 0.03, 0.03, 0.012, 0, { color: [0.70, 0.70, 0.66] });
      const nTr = 4 + Math.floor(rng() * 3), railN = -yD - 0.045, trHL = qHL * (0.6 + rng() * 0.25);
      apron('Port Rail Yard', 0, railN - (nTr - 1) * 0.007, trHL + 0.03, nTr * 0.0075 + 0.012, [0.42, 0.39, 0.35]);
      for (let t = 0; t < nTr; t++) Lo.road('rail', `${cityName} Port Sidings`, [[-trHL, railN - t * 0.014], [trHL, railN - t * 0.014]]);
      const blvdN = railN - nTr * 0.014 - 0.05;
      Lo.road('arterial', `${cityName} Harbour Blvd`, [[-qHL - 0.12, blvdN], [qHL + 0.12, blvdN]]);
      Lo.rect('terminal', `${cityName} Port Authority`, qHL * 0.7, blvdN + 0.03, 0.035, 0.018, 0, { color: [0.66, 0.62, 0.56] });
      reserve = { u: 0, n: (blvdN + qN) / 2, hl: qHL + 0.08, hw: (qN - blvdN) / 2 };
      landPt = [0, -yD * 0.55]; railPt = [0, railN]; blvd = [[-qHL - 0.12, blvdN], [qHL + 0.12, blvdN]];
      infra.push({ kind: 'port_major', name: `${cityName} Port`, at: [0, 0.1] });
    } else if (tier === 'naval_base') {
      const qHL = 0.45 + rng() * 0.3, yD = 0.3 + rng() * 0.1, qN = 0.05;
      apron(`${cityName} Naval Yard`, 0, (qN - yD) / 2, qHL, (yD + qN) / 2, [0.52, 0.53, 0.52]);
      Lo.rect('pier', 'Quay Wall', 0, qN - 0.006, qHL, 0.007);
      const nP = 3 + Math.floor(rng() * 3), grey = [[0.46, 0.49, 0.52], [0.40, 0.43, 0.46], [0.52, 0.54, 0.56]];
      for (let k = 0; k < nP; k++) {
        const pu = -qHL * 0.8 + (k + 0.5) * (qHL * 1.6 / nP), pl = 0.22 + rng() * 0.18;
        if (!sea(pu, qN + pl * 0.6)) continue;
        Lo.rect('pier', `Pier ${k + 1}`, pu, qN + pl / 2, pl / 2, 0.009, Math.PI / 2);
        for (const e of [-1, 1]) {
          if (rng() < 0.3) continue;
          const big = rng() < 0.12, hl = big ? 0.15 : 0.05 + rng() * 0.05, hw = big ? 0.03 : 0.010 + rng() * 0.006;
          if (hl * 2 > pl) continue;
          const su = pu + e * (0.009 + 0.006 + hw), sn = qN + 0.02 + hl;
          if (sea(su, sn)) Lo.rect('ship_naval', big ? 'Aircraft Carrier' : 'Warship', su, sn, hl, hw, Math.PI / 2, { color: pick(grey) });
        }
      }
      const nD = 1 + Math.floor(rng() * 2);
      for (let k = 0; k < nD; k++) {
        const du = qHL * (k === 0 ? -0.95 : 0.95) + (k === 0 ? 0.04 : -0.04), dl = 0.12 + rng() * 0.05;
        Lo.rect('drydock', 'Dry Dock', du, qN - dl / 2 + 0.01, dl / 2, 0.028, Math.PI / 2);
        if (rng() < 0.6) Lo.rect('ship_naval', 'Warship (Refit)', du, qN - dl / 2 + 0.01, dl / 2 - 0.012, 0.013, Math.PI / 2, { color: pick(grey) });
      }
      for (let k = 0; k < 3; k++) Lo.rect('hangar', 'Shipyard Hall', -qHL * 0.5 + k * qHL * 0.5, -yD + 0.07, 0.06, 0.04, 0, { color: [0.56, 0.60, 0.62] });
      Lo.rect('apron', 'Helipad', qHL * 0.7, -yD * 0.45, 0.025, 0.025, 0, { color: [0.36, 0.38, 0.36] });
      const blvdN = -yD - 0.05;
      Lo.road('arterial', `${cityName} Naval Base Rd`, [[-qHL - 0.1, blvdN], [qHL + 0.1, blvdN]]);
      reserve = { u: 0, n: (blvdN + qN) / 2, hl: qHL + 0.06, hw: (qN - blvdN) / 2 };
      landPt = [0, -yD * 0.5]; railPt = [0, -yD + 0.02]; blvd = [[-qHL - 0.1, blvdN], [qHL + 0.1, blvdN]];
      infra.push({ kind: 'naval_base', name: `${cityName} Naval Base`, at: [0, 0.12] });
    } else if (tier === 'marina') {
      const mHL = 0.18 + rng() * 0.16, mD = 0.16 + rng() * 0.12;
      Lo.rect('plaza', `${cityName} Waterfront`, 0, -0.035, mHL + 0.05, 0.035);
      if (sea(0, mD)) {
        Lo.rect('breakwater', 'Marina Mole', -mHL, 0.02 + mD / 2, mD / 2, 0.012, Math.PI / 2);
        Lo.rect('breakwater', 'Marina Mole', -mHL * 0.2, 0.02 + mD, mHL * 0.8 + 0.012, 0.012);
        Lo.rect('tower', 'Marina Light', mHL * 0.6, 0.02 + mD, 0.005, 0.005, 0, { color: [0.18, 0.56, 0.24] });
      }
      const nPont = 3 + Math.floor(rng() * 4), pl = mD * 0.78;
      for (let k = 0; k < nPont; k++) {
        const pu = -mHL + 0.04 + (k + 0.5) * ((mHL * 2 - 0.08) / nPont);
        if (!sea(pu, pl * 0.6)) continue;
        Lo.rect('marina', 'Pontoon', pu, pl / 2 + 0.004, pl / 2, 0.003, Math.PI / 2);
        for (const e of [-1, 1]) for (let n = 0.014; n < pl; n += 0.011) {
          if (rng() < 0.22) continue;
          const bl = 0.005 + rng() * 0.007, bw = bl * 0.34;
          Lo.rect('boat', 'Yacht', pu + e * (0.003 + 0.002 + bl), n, bl, bw, e > 0 ? 0 : Math.PI, { color: pick([[0.94, 0.94, 0.92], [0.92, 0.92, 0.94], [0.20, 0.30, 0.52], [0.86, 0.84, 0.78]]) });
        }
      }
      Lo.rect('terminal', 'Yacht Club', mHL * 0.5, -0.09, 0.03, 0.018, 0, { color: [0.74, 0.62, 0.50] });
      apron('Boatyard', -mHL * 0.55, -0.1, 0.07, 0.03, [0.50, 0.49, 0.46]);
      for (let k = 0; k < 5; k++) Lo.rect('boat', 'Boat on Hardstand', -mHL * 0.55 - 0.05 + k * 0.025, -0.1, 0.009, 0.003, Math.PI / 2, { color: [0.92, 0.92, 0.90] });
      Lo.rect('hangar', 'Boat Shed', -mHL * 0.55 + 0.11, -0.1, 0.03, 0.025, 0, { color: [0.62, 0.66, 0.70] });
      Lo.rect('parking', 'Marina Parking', 0, -0.13, mHL * 0.4, 0.025);
      reserve = { u: 0, n: -0.08, hl: mHL + 0.08, hw: 0.09 };
      landPt = [0, -0.25]; railPt = null; blvd = [[-mHL - 0.1, -0.17], [mHL + 0.1, -0.17]];
      Lo.road('collector', `${cityName} Marina Rd`, blvd);
      infra.push({ kind: 'marina', name: `${cityName} Marina`, at: [0, 0.08] });
    } else if (tier === 'ferry_term') {
      const nS = 1 + Math.floor(rng() * 3);
      for (let k = 0; k < nS; k++) {
        const su = (k - (nS - 1) / 2) * 0.12, sl = 0.1 + rng() * 0.06;
        Lo.rect('pier', `Ferry Slip ${k + 1}`, su, sl / 2, sl / 2, 0.012, Math.PI / 2);
        const fhl = 0.045 + rng() * 0.04, fhw = 0.011 + rng() * 0.007;
        if (rng() < 0.75 && sea(su + 0.012 + 0.006 + fhw, fhl + 0.01)) Lo.rect('ship_ferry', 'Ferry', su + 0.012 + 0.006 + fhw, 0.012 + fhl, fhl, fhw, Math.PI / 2, { color: pick([[0.92, 0.93, 0.95], [0.16, 0.36, 0.62], [0.72, 0.16, 0.14]]) });
      }
      Lo.rect('terminal', `${cityName} Ferry Terminal`, 0, -0.045, 0.08 + nS * 0.02, 0.026, 0, { color: [0.74, 0.78, 0.80] });
      Lo.rect('carlot', 'Vehicle Staging Lanes', 0, -0.11, 0.07 + nS * 0.03, 0.03, 0, { color: [0.28, 0.29, 0.31], uvScale: [(0.14 + nS * 0.06) / 0.0036, 0.06 / 0.012] });
      reserve = { u: 0, n: -0.06, hl: 0.16 + nS * 0.05, hw: 0.1 };
      landPt = [0, -0.22]; railPt = null; blvd = null;
      infra.push({ kind: 'ferry_term', name: `${cityName} Ferry Terminal`, at: [0, 0.05] });
    }

    const em = Lo.emit(bx, by, ang, `pt_${uid}`, cityId);
    parks.push(...em.parks); roads.push(...em.roads);
    for (const f of infra) { const [x, y] = toW(f.at[0], f.at[1]); f.id = `inf_${f.kind}_${uid}`; f.cityId = cityId; f.x = +x.toFixed(3); f.y = +y.toFixed(3); delete f.at; }
    const W2 = p => p && toW(p[0], p[1]);
    if (!noSpur) {
      if (railPt && (tier === 'port_major' || tier === 'naval_base')) {
        const [rx, ry] = W2(railPt), t = spurTo || [cx, cy];
        roads.push({ id: `pt_rl_${uid}`, cityId, kind: 'rail', name: `${cityName} Port Rail Spur`, pts: [[+t[0].toFixed(4), +t[1].toFixed(4)], [+rx.toFixed(4), +ry.toFixed(4)]] });
      } else if (tier === 'ferry_term' || tier === 'marina') {
        const [rx, ry] = toW(0, -0.15);
        roads.push({ id: `pt_rd_${uid}`, cityId, kind: 'collector', name: `${cityName} ${tier === 'marina' ? 'Marina' : 'Ferry Terminal'} Rd`, pts: [[+cx.toFixed(4), +cy.toFixed(4)], [+rx.toFixed(4), +ry.toFixed(4)]] });
      }
    }
    return {
      parks, roads, infra, districts: [], px: bx, py: by, seaward: [sx, sy],
      landPt: W2(landPt), railPt: W2(railPt), blvd: blvd ? blvd.map(W2) : null,
      reserve: reserve ? (() => { const [rx, ry] = toW(reserve.u, reserve.n); return { cx: rx, cy: ry, ux: Ux, uy: Uy, hl: reserve.hl, hw: reserve.hw }; })() : null
    };
  }

  function generateDam(opts) {
    const { cx, cy, angle = 0, rivers = [], seed = 101 } = opts;
    let dx = Math.cos(angle), dy = Math.sin(angle), bx = cx, by = cy, bestD = 3.5;
    for (const rv of rivers) {
      if (rv.kind !== 'river' || !rv.pts) continue;
      for (let i = 1; i < rv.pts.length; i++) {
        const ax = rv.pts[i - 1][0], ay = rv.pts[i - 1][1], ex = rv.pts[i][0], ey = rv.pts[i][1];
        const d = Math.hypot((ax + ex) * 0.5 - cx, (ay + ey) * 0.5 - cy);
        if (d < bestD) {
          bestD = d; bx = (ax + ex) * 0.5; by = (ay + ey) * 0.5;
          const l = Math.hypot(ex - ax, ey - ay) || 1;
          dx = (ex - ax) / l; dy = (ey - ay) / l;
        }
      }
    }
    const nx = -dy, ny = dx;
    const uid = `${seed}_${Math.round(bx * 100)}_${Math.round(by * 100)}`;
    const parks = [
      { id: `dm_w_${uid}`, kind: 'dam', name: 'Hydroelectric Dam', pts: mkRectPts(bx, by, nx, ny, -dx, -dy, 0.42, 0.035) },
      { id: `dm_p_${uid}`, kind: 'terminal', name: 'Powerhouse', color: [0.68, 0.70, 0.72], pts: mkRectPts(bx + nx * 0.25 + dx * 0.06, by + ny * 0.25 + dy * 0.06, nx, ny, -dx, -dy, 0.08, 0.03) }
    ];
    const infra = [{ id: `inf_dm_${uid}`, kind: 'dam', name: 'Hydro Dam', x: +bx.toFixed(3), y: +by.toFixed(3) }];
    return { parks, roads: [], infra };
  }

  function generateLighthouse(opts) {
    const { cx, cy, sdfBil, seed = 101 } = opts;
    let lx = cx, ly = cy;
    if (sdfBil) {
      let bd = 1e9;
      for (let a = 0; a < 16; a++) {
        const th = (a / 16) * Math.PI * 2;
        for (let d = 0.1; d < 4; d += 0.25) {
          const tx = cx + Math.cos(th) * d, ty = cy + Math.sin(th) * d;
          if (sdfBil(tx, ty) <= 0.25) { if (d < bd) { bd = d; lx = tx; ly = ty; } break; }
        }
      }
    }
    const uid = `${seed}_${Math.round(lx * 100)}_${Math.round(ly * 100)}`;
    const parks = [{ id: `lh_b_${uid}`, kind: 'plaza', name: 'Lighthouse Point', pts: mkRectPts(lx, ly, 1, 0, 0, 1, 0.05, 0.05) }];
    const infra = [{ id: `inf_lh_${uid}`, kind: 'lighthouse', name: 'Lighthouse', x: +lx.toFixed(3), y: +ly.toFixed(3) }];
    return { parks, roads: [], infra };
  }

  function generateMall(opts) {
    const { cx, cy, cityId = null, cityName = 'Vennsa', angle = 0, seed = 101 } = opts;
    const ux = Math.cos(angle), uy = Math.sin(angle), nx = -uy, ny = ux;
    const uid = `${seed}_${Math.round(cx * 100)}_${Math.round(cy * 100)}`;
    const parks = [
      { id: `ml_pk_${uid}`, cityId, kind: 'parking', name: 'Mall Parking', pts: mkRectPts(cx, cy, ux, uy, nx, ny, 0.28, 0.20) },
      { id: `ml_b1_${uid}`, cityId, kind: 'mall', name: `${cityName} Galleria`, color: [0.76, 0.75, 0.72], pts: mkRectPts(cx, cy, ux, uy, nx, ny, 0.17, 0.055) },
      { id: `ml_b2_${uid}`, cityId, kind: 'mall', name: 'Anchor Wing', color: [0.72, 0.72, 0.70], pts: mkRectPts(cx + ux * 0.11, cy + uy * 0.11, nx, ny, -ux, -uy, 0.11, 0.045) }
    ];
    const rPts = mkRectPts(cx, cy, ux, uy, nx, ny, 0.30, 0.22);
    rPts.push(rPts[0]);
    const roads = [{ id: `ml_rd_${uid}`, cityId, kind: 'collector', name: `${cityName} Mall Ring`, pts: rPts }];
    const infra = [{ id: `inf_ml_${uid}`, cityId, kind: 'mall', name: `${cityName} Mall`, x: +cx.toFixed(3), y: +cy.toFixed(3) }];
    return { parks, roads, infra };
  }

  function generateStadium(opts) {
    const { cx, cy, cityId = null, cityName = 'Vennsa', angle = 0, seed = 101 } = opts;
    const ux = Math.cos(angle), uy = Math.sin(angle), nx = -uy, ny = ux;
    const uid = `${seed}_${Math.round(cx * 100)}_${Math.round(cy * 100)}`;
    const parks = [
      { id: `sd_pk_${uid}`, cityId, kind: 'parking', name: 'Stadium Parking', pts: mkRectPts(cx, cy, ux, uy, nx, ny, 0.26, 0.20) },
      { id: `sd_pl_${uid}`, cityId, kind: 'plaza', name: 'Stadium Plaza', pts: mkRectPts(cx, cy, ux, uy, nx, ny, 0.16, 0.13) },
      { id: `sd_bw_${uid}`, cityId, kind: 'stadium', name: `${cityName} Stadium`, pts: mkRectPts(cx, cy, ux, uy, nx, ny, 0.13, 0.10) }
    ];
    const rPts = mkRectPts(cx, cy, ux, uy, nx, ny, 0.28, 0.22);
    rPts.push(rPts[0]);
    const roads = [{ id: `sd_rd_${uid}`, cityId, kind: 'collector', name: `${cityName} Stadium Way`, pts: rPts }];
    const infra = [{ id: `inf_sd_${uid}`, cityId, kind: 'stadium', name: `${cityName} Stadium`, x: +cx.toFixed(3), y: +cy.toFixed(3) }];
    return { parks, roads, infra };
  }

  function generateIndustrialPark(opts) {
    const { cx, cy, cityId = null, cityName = 'Vennsa', angle = 0, seed = 101 } = opts;
    const ux = Math.cos(angle), uy = Math.sin(angle), nx = -uy, ny = ux;
    const uid = `${seed}_${Math.round(cx * 100)}_${Math.round(cy * 100)}`;
    const parks = [
      { id: `ip_ap_${uid}`, cityId, kind: 'taxiway', name: 'Logistics Apron', pts: mkRectPts(cx, cy, ux, uy, nx, ny, 0.30, 0.20) },
      { id: `ip_w1_${uid}`, cityId, kind: 'warehouse', name: 'Distribution Hub A', color: [0.74, 0.75, 0.76], pts: mkRectPts(cx - nx * 0.08, cy - ny * 0.08, ux, uy, nx, ny, 0.18, 0.055) },
      { id: `ip_w2_${uid}`, cityId, kind: 'warehouse', name: 'Distribution Hub B', color: [0.70, 0.72, 0.74], pts: mkRectPts(cx + nx * 0.08 - ux * 0.06, cy + ny * 0.08 - uy * 0.06, ux, uy, nx, ny, 0.14, 0.05) }
    ];
    for (let s = 0; s < 4; s++) {
      const sx = cx + ux * 0.17 + nx * ((s - 1.5) * 0.045);
      const sy = cy + uy * 0.17 + ny * ((s - 1.5) * 0.045);
      parks.push({ id: `ip_s_${uid}_${s}`, cityId, kind: 'silo', name: 'Storage Tank', color: [0.83, 0.84, 0.85], pts: mkRectPts(sx, sy, ux, uy, nx, ny, 0.018, 0.018) });
    }
    const roads = [{ id: `ip_rd_${uid}`, cityId, kind: 'collector', name: `${cityName} Freight Pkwy`, pts: [[+(cx - ux * 0.30).toFixed(4), +(cy - uy * 0.30).toFixed(4)], [+(cx + ux * 0.30).toFixed(4), +(cy + uy * 0.30).toFixed(4)]] }];
    const infra = [{ id: `inf_ip_${uid}`, cityId, kind: 'ind_park', name: `${cityName} Logistics Park`, x: +cx.toFixed(3), y: +cy.toFixed(3) }];
    return { parks, roads, infra };
  }

  function generatePark(opts) {
    const { cx, cy, type = 'city_park', size = null, angle = 0, cityId = null, cityName = '', name = null, hl: hlIn = null, hw: hwIn = null, seed = 101 } = opts;
    const rng = mulberry32(seed + Math.round(cx * 97 + cy * 131));
    const ux = Math.cos(angle), uy = Math.sin(angle), nx = -uy, ny = ux;
    const uid = `${seed}_${Math.round(cx * 1000)}_${Math.round(cy * 1000)}`;
    const sz = size || (PARK_TYPES[type] && PARK_TYPES[type].defaultSize) || 'medium';
    const scale = sz === 'small' ? 0.55 : sz === 'large' ? 1.55 : 1.0;
    const baseDims = {
      pocket: [0.055, 0.042], plaza: [0.055, 0.048], playground: [0.075, 0.058],
      sports: [0.110, 0.075], garden: [0.080, 0.062], city_park: [0.280, 0.190],
      botanical: [0.210, 0.155], waterfront: [0.260, 0.085], sports_complex: [0.260, 0.180],
      nature_reserve: [0.340, 0.240]
    };
    const [dhl, dhw] = baseDims[type] || [0.14, 0.10];
    const hl = hlIn || dhl * scale, hw = hwIn || dhw * scale;
    const parks = [];
    const add = (kind, nm, lu, ln, lhl, lhw, color) => {
      const px = cx + ux * lu + nx * ln, py = cy + uy * lu + ny * ln;
      const obj = { id: `pk_${type}_${uid}_${parks.length}`, cityId, kind, name: nm, pts: mkRectPts(px, py, ux, uy, nx, ny, lhl, lhw) };
      if (color) obj.color = color;
      parks.push(obj);
    };
    const label = name || (cityName ? `${cityName} ${(PARK_TYPES[type] || { label: 'Park' }).label.split(' (')[0]}` : (PARK_TYPES[type] || { label: 'Park' }).label.split(' (')[0]);

    if (type === 'plaza') {
      add('plaza', label, 0, 0, hl, hw);
      add('park', `${label} Lawn`, -hl * 0.55, 0, hl * 0.24, hw * 0.55, [0.26, 0.43, 0.22]);
      add('park_pond', `${label} Fountain`, hl * 0.12, 0, Math.min(hl, hw) * 0.24, Math.min(hl, hw) * 0.24);
    } else if (type === 'pocket') {
      add('park', label, 0, 0, hl, hw, [0.25, 0.42, 0.21]);
      add('park_path', `${label} Walk`, 0, 0, hl * 0.96, Math.max(0.004, hw * 0.14));
      add('plaza', `${label} Court`, 0, 0, hl * 0.30, hw * 0.32);
    } else if (type === 'playground') {
      add('park', label, 0, 0, hl, hw, [0.26, 0.44, 0.22]);
      add('sports_field', `${label} Pitch`, -hl * 0.28, 0, hl * 0.38, hw * 0.62);
      add('plaza', `${label} Play Area`, hl * 0.42, 0, hl * 0.28, hw * 0.52);
    } else if (type === 'sports') {
      add('park', label, 0, 0, hl, hw, [0.23, 0.39, 0.19]);
      add('sports_field', `${label} Field`, -hl * 0.22, 0, hl * 0.56, hw * 0.72);
      add('plaza', `${label} Courts`, hl * 0.58, 0, hl * 0.22, hw * 0.60);
    } else if (type === 'garden') {
      add('botanical', label, 0, 0, hl, hw);
      add('park_path', `${label} Path`, 0, 0, hl * 0.94, Math.max(0.005, hw * 0.10));
      add('park_path', `${label} Crosswalk`, 0, 0, Math.max(0.005, hl * 0.10), hw * 0.94);
      add('park_pond', `${label} Basin`, 0, 0, hl * 0.22, hw * 0.22);
    } else if (type === 'botanical') {
      add('botanical', label, 0, 0, hl, hw);
      add('park_path', `${label} Promenade`, 0, 0, hl * 0.94, Math.max(0.006, hw * 0.08));
      add('park_path', `${label} Axis`, 0, 0, Math.max(0.006, hl * 0.07), hw * 0.94);
      add('greenhouse', `${label} Conservatory`, -hl * 0.38, 0, hl * 0.22, hw * 0.32);
      add('park_pond', `${label} Lily Pond`, hl * 0.36, 0, hl * 0.26, hw * 0.36);
    } else if (type === 'waterfront') {
      add('park', label, 0, 0, hl, hw, [0.25, 0.43, 0.21]);
      add('park_path', `${label} Boardwalk`, 0, hw * 0.72, hl * 0.96, hw * 0.16);
      add('plaza', `${label} Overlook`, 0, 0, hl * 0.22, hw * 0.52);
    } else if (type === 'sports_complex') {
      add('park', label, 0, 0, hl, hw, [0.22, 0.38, 0.19]);
      add('sports_field', `${label} Main Pitch`, -hl * 0.36, -hw * 0.24, hl * 0.38, hw * 0.44);
      add('sports_field', `${label} Field 2`, -hl * 0.36, hw * 0.38, hl * 0.36, hw * 0.36);
      add('sports_field', `${label} Field 3`, hl * 0.26, -hw * 0.22, hl * 0.36, hw * 0.42);
      add('parking', `${label} Parking`, hl * 0.35, hw * 0.48, hl * 0.28, hw * 0.26);
    } else if (type === 'nature_reserve') {
      add('woodland', label, 0, 0, hl, hw);
      add('park', `${label} Meadow`, -hl * 0.18, hw * 0.12, hl * 0.34, hw * 0.30, [0.27, 0.43, 0.21]);
      add('park_pond', `${label} Lake`, hl * 0.24, -hw * 0.12, hl * 0.28, hw * 0.32);
      add('park_path', `${label} Trail`, 0, 0, hl * 0.90, Math.max(0.006, hw * 0.05));
    } else {
      /* city_park (Central / Metropolitan Park) */
      add('park', label, 0, 0, hl, hw, [0.24, 0.40, 0.20]);
      add('woodland', `${label} Woods`, -hl * 0.46, -hw * 0.26, hl * 0.32, hw * 0.42);
      add('park_path', `${label} Mall`, 0, 0, hl * 0.92, Math.max(0.006, hw * 0.08));
      add('park_path', `${label} Cross Walk`, 0, 0, Math.max(0.006, hl * 0.06), hw * 0.92);
      add('park_pond', `${label} Lake`, hl * 0.26, hw * 0.10, hl * 0.28, hw * 0.38);
      add('plaza', `${label} Memorial`, -hl * 0.06, 0, hl * 0.14, hw * 0.22);
      if (rng() > 0.35) add('sports_field', `${label} Lawn Pitch`, -hl * 0.34, hw * 0.42, hl * 0.24, hw * 0.28);
    }
    return { parks, roads: [], infra: [], districts: [] };
  }

  function generateBuilding(opts) {
    const { cx, cy, kind = 'building', size = 'medium', angle = 0, cityId = null, name = null, color = null } = opts;
    const ux = Math.cos(angle), uy = Math.sin(angle), nx = -uy, ny = ux;
    const meta = BUILDING_TYPES[kind] || BUILDING_TYPES.building;
    const mult = size === 'small' ? 0.72 : size === 'large' ? 1.48 : 1.0;
    const hw = meta.hw * mult, hh = meta.hh * mult;
    const uid = `${Math.round(cx * 1000)}_${Math.round(cy * 1000)}_${Math.floor(Math.random() * 1000)}`;
    const bld = {
      id: `bld_${kind}_${uid}`,
      cityId,
      kind,
      name: name || meta.label.split(' / ')[0],
      pts: mkRectPts(cx, cy, ux, uy, nx, ny, hw, hh)
    };
    if (color) bld.color = color;
    else if (KIND_COLORS[kind]) bld.color = KIND_COLORS[kind];
    return bld;
  }

  function generateIntercityNetwork(opts) {
    const { cities, infra = [], roads = [], rivers = [], mode = 'highway', land, elevL, EW, EH, W, H, HX, HY, seed = 42 } = opts;
    if (!cities || cities.length < 2) return [];
    const inH = (x, y) => x < HX && y >= HY;
    const CW = Math.ceil(W / 4), CH = Math.ceil(H / 4);

    const isFerry = mode === 'ferry';
    const isHsr = mode === 'hsr';
    const isRail = mode === 'rail' || isHsr;

    /* rivers: crossing one costs a bridge; running along one costs a bridge at every step, so routes cross
       square-on instead of following the water */
    const riverCell = new Uint8Array(CW * CH);
    for (const rv of rivers || []) {
      if (!rv || rv.kind !== 'river' || !rv.pts) continue;
      for (let i = 1; i < rv.pts.length; i++) {
        const [x0, y0] = rv.pts[i - 1], [x1, y1] = rv.pts[i], n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 1.5) + 1;
        for (let k = 0; k <= n; k++) { const gx = Math.floor((x0 + (x1 - x0) * k / n) / 4), gy = Math.floor((y0 + (y1 - y0) * k / n) / 4); if (gx >= 0 && gy >= 0 && gx < CW && gy < CH) riverCell[gy * CW + gx] = 1; }
      }
    }
    const costAt = (gx, gy) => {
      const x = Math.min(W - 1, gx * 4 + 2), y = Math.min(H - 1, gy * 4 + 2);
      const isL = !!land[y * W + x];
      if (isFerry) return isL ? 90 : 1;
      if (!isL) return isHsr ? 18 : 45;
      if (riverCell[gy * CW + gx]) return (isRail ? 9 : 6) + (elevL ? 1 : 0);
      if (!elevL) return 1;
      const ex = Math.min(EW - 1, gx * 2), ey = Math.min(EH - 1, gy * 2), e = elevL[ey * EW + ex];
      const ex1 = Math.min(EW - 1, ex + 1), ey1 = Math.min(EH - 1, ey + 1);
      const sl = Math.abs(elevL[ey * EW + ex1] - e) + Math.abs(elevL[ey1 * EW + ex] - e);
      return 1 + sl * (isRail ? 0.85 : 0.45) + Math.max(0, e - 140) * (isRail ? 0.14 : 0.08);
    };

    /* the cost grid is 4 map cells (~2.9 km) a step; 16 headings so long runs aren't stuck at 45° steps */
    const routeAStar = (a, b, mult) => {
      const sx = Math.max(0, Math.min(CW - 1, Math.floor(a.x / 4))), sy = Math.max(0, Math.min(CH - 1, Math.floor(a.y / 4)));
      const tx = Math.max(0, Math.min(CW - 1, Math.floor(b.x / 4))), ty = Math.max(0, Math.min(CH - 1, Math.floor(b.y / 4)));
      const start = sy * CW + sx, goal = ty * CW + tx;
      const gScore = new Float32Array(CW * CH).fill(1e9), parent = new Int32Array(CW * CH).fill(-1), closed = new Uint8Array(CW * CH);
      gScore[start] = 0;
      const heap = [[Math.hypot(tx - sx, ty - sy) * 0.4, start]];
      const push = (f, idx) => { heap.push([f, idx]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p; } };
      const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; while (true) { let l = i * 2 + 1, r = l + 1, m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; const t = heap[i]; heap[i] = heap[m]; heap[m] = t; i = m; } } return top[1]; };
      const dirs = [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1],[2,1],[1,2],[-1,2],[-2,1],[-2,-1],[-1,-2],[1,-2],[2,-1]].map(([dx, dy]) => [dx, dy, Math.hypot(dx, dy)]);
      const cellCost = (x, y) => costAt(x, y) * (mult ? mult(x, y) : 1);
      let iter = 0;
      while (heap.length && iter++ < 160000) {
        const cur = pop(); if (cur === goal) break; if (closed[cur]) continue; closed[cur] = 1;
        const cx = cur % CW, cy = (cur / CW) | 0;
        for (const [dx, dy, d] of dirs) {
          const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= CW || ny >= CH) continue;
          const ni = ny * CW + nx; if (closed[ni]) continue;
          /* a knight's move crosses two cells: pay for both */
          let c = cellCost(nx, ny);
          if (Math.abs(dx) + Math.abs(dy) === 3) c = (c + cellCost(cx + Math.sign(dx) * (Math.abs(dx) > 1 ? 1 : 0), cy + Math.sign(dy) * (Math.abs(dy) > 1 ? 1 : 0))) * 0.5;
          const ng = gScore[cur] + d * c;
          if (ng < gScore[ni]) { gScore[ni] = ng; parent[ni] = cur; push(ng + Math.hypot(tx - nx, ty - ny) * 0.4, ni); }
        }
      }
      if (parent[goal] < 0 && start !== goal) return null;
      const cells = []; let cur = goal;
      while (cur >= 0) { cells.push(cur); if (cur === start) break; cur = parent[cur]; }
      return cells.reverse();
    };
    const cellPt = c => [(c % CW) * 4 + 2, ((c / CW) | 0) * 4 + 2];
    const onLand = (x, y) => { const xi = Math.max(0, Math.min(W - 1, Math.round(x))), yi = Math.max(0, Math.min(H - 1, Math.round(y))); return !!land[yi * W + xi]; };
    /* Ramer–Douglas–Peucker, then corner-cutting: long straights joined by wide curves, as engineers lay them */
    const rdp = (pts, eps) => {
      if (pts.length < 3) return pts.slice();
      const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
      const st = [[0, pts.length - 1]];
      while (st.length) {
        const [i0, i1] = st.pop(); let md = 0, mi = -1;
        for (let i = i0 + 1; i < i1; i++) { const d = Math.sqrt(segDistSq(pts[i][0], pts[i][1], pts[i0][0], pts[i0][1], pts[i1][0], pts[i1][1])); if (d > md) { md = d; mi = i; } }
        if (mi >= 0 && md > eps) { keep[mi] = 1; st.push([i0, mi], [mi, i1]); }
      }
      return pts.filter((_, i) => keep[i]);
    };
    const chaikin = (pts, passes) => {
      let sm = pts;
      for (let p = 0; p < passes && sm.length > 2; p++) {
        const q = [sm[0]];
        for (let i = 0; i < sm.length - 1; i++) { q.push([0.75 * sm[i][0] + 0.25 * sm[i + 1][0], 0.75 * sm[i][1] + 0.25 * sm[i + 1][1]]); q.push([0.25 * sm[i][0] + 0.75 * sm[i + 1][0], 0.25 * sm[i][1] + 0.75 * sm[i + 1][1]]); }
        q.push(sm[sm.length - 1]); sm = q;
      }
      return sm;
    };
    const wetShare = pts => { let w = 0, n = 0; for (let i = 1; i < pts.length; i++) for (let t = 0; t < 1; t += 0.25) { n++; if (!onLand(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t)) w++; } return n ? w / n : 0; };
    const smoothRoute = (raw, eps) => {
      const base = wetShare(raw);
      for (const [e, ps] of [[eps, 3], [eps * 0.5, 3], [eps * 0.25, 2]]) {
        const sm = chaikin(rdp(raw, e), ps);
        if (isFerry || wetShare(sm) <= base + 0.01) return sm;
      }
      return chaikin(raw, 2);
    };

    const stationFor = (c, other) => {
      const st = infra.find(f => f.cityId === c.id && (f.kind === 'station_main' || f.kind === 'station_local'));
      if (!st) return c;
      const stTracks = roads.filter(r => r.cityId === c.id && r.kind === 'rail' && r.pts && r.pts.length >= 2 && !/Port Rail Spur/i.test(r.name || ''));
      if (stTracks.length && other) {
        let bestPt = null, bestD = 1e9;
        for (const r of stTracks) {
          for (const p of [r.pts[0], r.pts[r.pts.length - 1]]) {
            const d = Math.hypot(p[0] - other.x, p[1] - other.y);
            if (d < bestD) { bestD = d; bestPt = p; }
          }
        }
        if (bestPt) return { x: bestPt[0], y: bestPt[1], name: c.name };
      }
      return { x: st.x, y: st.y, name: c.name };
    };
    const portFor = c => {
      const pt = infra.find(f => f.cityId === c.id && (f.kind === 'port_major' || f.kind === 'ferry_term' || f.kind === 'marina'));
      return pt ? { x: pt.x, y: pt.y, name: c.name } : c;
    };

    const out = []; let num = 1;
    if (isFerry) {
      const ports = cities.filter(c => c.kind === 'port' || infra.some(f => f.cityId === c.id && (f.kind === 'port_major' || f.kind === 'ferry_term')));
      const list = ports.length >= 2 ? ports : cities;
      const n = list.length;
      if (n < 2) return [];
      const inMst = new Uint8Array(n); inMst[0] = 1; const edges = [];
      for (let step = 1; step < n; step++) {
        let ba = -1, bb = -1, bd = 1e9;
        for (let i = 0; i < n; i++) if (inMst[i]) for (let j = 0; j < n; j++) if (!inMst[j]) { const d = Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y); if (d < bd) { bd = d; ba = i; bb = j; } }
        if (ba >= 0) { inMst[bb] = 1; edges.push([ba, bb]); }
      }
      for (const [ia, ib] of edges) {
        const pa = portFor(list[ia]), pb = portFor(list[ib]), cells = routeAStar(pa, pb);
        const raw = cells ? cells.map(cellPt) : [[pa.x, pa.y], [pb.x, pb.y]];
        raw[0] = [pa.x, pa.y]; raw[raw.length - 1] = [pb.x, pb.y];
        const pts = smoothRoute(raw, 2).map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]);
        out.push({ id: `net_f_${seed}_${num}`, kind: 'ferry', name: `${list[ia].name}–${list[ib].name} Ferry`, shield: '', pts });
        num++;
      }
      return out;
    }

    const baseCities = isHsr ? cities.filter(c => c.kind === 'capital' || c.kind === 'city' || c.kind === 'port') : cities;
    const useCities = baseCities.length >= 2 ? baseCities : cities;
    const groups = [useCities.filter(c => !inH(c.x, c.y)), useCities.filter(c => inH(c.x, c.y))];

    /* the existing network of this kind and each city's own streets */
    const sameKind = r => r && r.pts && r.pts.length >= 2 && (isHsr ? r.kind === 'hsr' : isRail ? r.kind === 'rail' : r.kind === 'highway');
    const cityMajor = c => roads.filter(r => r && r.cityId === c.id && r.pts && r.pts.length >= 2 && (isRail ? r.kind === 'rail' : (r.kind === 'highway' || r.kind === 'arterial')));
    /* a town's outline counts only while it has streets: cleared towns keep theirs, and are met at the marker instead */
    const grown = new Set(roads.map(r => r && r.cityId)), fr = c => grown.has(c.id) && validFringe(c.fringe) ? c.fringe : null;
    /* the loose ends of a city's highways and main roads (points no other street of that city uses) */
    const endCache = new Map(), ends = new Set(), roadEnds = c => {
      let e = endCache.get(c.id); if (e) return e; const seen = new Map(), key = p => p[0] + ',' + p[1]; for (const r of roads) if (r && r.cityId === c.id && r.pts) for (const p of r.pts) seen.set(key(p), (seen.get(key(p)) || 0) + 1);
      e = []; for (const r of cityMajor(c)) for (const p of [r.pts[0], r.pts[r.pts.length - 1]]) if (seen.get(key(p)) === 1) e.push(p); endCache.set(c.id, e); return e;
    };
    /* where a route meets a town: a generated city is met where one of its main roads leads out of town, or failing that at
       the nearest one; rail goes to the station; a town with no streets yet is met at its marker */
    const gateway = (c, other) => {
      if (isRail) return stationFor(c, other);
      const f = fr(c);
      if (!f) return { x: c.x, y: c.y, name: c.name };
      const th = Math.atan2(other.y - c.y, other.x - c.x), R = fringeRadiusAt(f, th);
      /* best: carry on from the end of a main road that already leads out of town that way */
      let end = null, best = 1e9; for (const [x, y] of roadEnds(c)) { const d = Math.hypot(x - c.x, y - c.y); if (d < R * 0.6 || !onLand(x, y)) continue; let da = Math.abs(Math.atan2(y - c.y, x - c.x) - th); if (da > Math.PI) da = 2 * Math.PI - da; const s = da + (ends.has(x + ',' + y) ? 0.5 : 0); if (da < 1.2 && s < best) { best = s; end = [x, y]; } }
      if (end) { ends.add(end[0] + ',' + end[1]); return { x: end[0], y: end[1], name: c.name }; }
      let gx = c.x + Math.cos(th) * R * 0.9, gy = c.y + Math.sin(th) * R * 0.9; for (let k = 0.8; k > 0.1 && !onLand(gx, gy); k -= 0.1) { gx = c.x + Math.cos(th) * R * k; gy = c.y + Math.sin(th) * R * k; }
      const sn = snapToRoads(gx, gy, cityMajor(c), Math.max(1.2, R * 0.35));
      return sn ? { x: sn.x, y: sn.y, name: c.name } : { x: gx, y: gy, name: c.name };
    };
    /* towns that are not this route's ends are bypassed: their built-up area is expensive to cross */
    const urban = useCities.map(c => ({ c, r: fr(c) ? Math.max(...fr(c).r) * 1.05 : Math.max(0.8, (c.radius || 1.2) * 0.8) }));
    const occ = new Uint8Array(CW * CH); /* 2 = on an already-built route of this kind, 1 = right beside one */
    const mark = pts => {
      for (let i = 1; i < pts.length; i++) {
        const n = Math.ceil(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) / 1.5) + 1;
        for (let k = 0; k <= n; k++) {
          const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k / n, y = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k / n;
          const gx = Math.floor(x / 4), gy = Math.floor(y / 4);
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const X = gx + dx, Y = gy + dy; if (X < 0 || Y < 0 || X >= CW || Y >= CH) continue;
            const ci = Y * CW + X; if (dx === 0 && dy === 0) occ[ci] = 2; else if (!occ[ci]) occ[ci] = 1;
          }
        }
      }
    };
    const built = roads.filter(sameKind).map(r => r.pts);
    for (const p of built) mark(p);
    const emitted = [];
    const snapNet = (x, y, rad) => snapToRoads(x, y, built.concat(emitted.map(e => e.pts)).map(pts => ({ pts })), rad);
    const eps = isHsr ? 3.2 : isRail ? 2.4 : 1.6;

    for (const grp of groups) {
      if (grp.length < 2) continue;
      const n = grp.length, inMst = new Uint8Array(n); inMst[0] = 1; const edges = [];
      for (let step = 1; step < n; step++) {
        let ba = -1, bb = -1, bd = 1e9;
        for (let i = 0; i < n; i++) if (inMst[i]) for (let j = 0; j < n; j++) if (!inMst[j]) { const d = Math.hypot(grp[i].x - grp[j].x, grp[i].y - grp[j].y); if (d < bd) { bd = d; ba = i; bb = j; } }
        if (ba >= 0) { inMst[bb] = 1; edges.push([ba, bb]); }
      }
      const extra = [];
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (edges.some(([a, b]) => (a === i && b === j) || (a === j && b === i))) continue;
        if (Math.hypot(grp[i].x - grp[j].x, grp[i].y - grp[j].y) < 160) extra.push([i, j]);
      }
      const len = ([a, b]) => Math.hypot(grp[a].x - grp[b].x, grp[a].y - grp[b].y);
      edges.sort((p, q) => len(p) - len(q)); extra.sort((p, q) => len(p) - len(q));

      for (const [ia, ib] of edges.concat(extra)) {
        const A = grp[ia], B = grp[ib];
        const aNode = gateway(A, B), bNode = gateway(B, A);
        const mult = (x, y) => {
          const ci = y * CW + x; let m = occ[ci] === 2 ? 0.42 : occ[ci] === 1 ? 1.6 : 1;
          const px = x * 4 + 2, py = y * 4 + 2;
          for (const u of urban) if (u.c !== A && u.c !== B && Math.hypot(px - u.c.x, py - u.c.y) < u.r + 2) { m *= isRail ? 2.5 : 4; break; }
          return m;
        };
        const cells = routeAStar(aNode, bNode, mult);
        if (!cells) continue;
        /* keep only the parts that aren't already served: where the route runs along an existing one, it joins it */
        const runs = []; let cur = null;
        cells.forEach((c, k) => {
          const shared = occ[c] === 2 && k > 0 && k < cells.length - 1;
          if (!shared) { if (!cur) { cur = { k0: k, pts: [] }; runs.push(cur); } cur.pts.push(cellPt(c)); cur.k1 = k; }
          else cur = null;
        });
        for (const run of runs) {
          const pts = run.pts.slice();
          /* ends: the gateway, or a junction on the route it joins */
          if (run.k0 === 0) pts[0] = [aNode.x, aNode.y];
          else { const j = cellPt(cells[run.k0 - 1]), sn = snapNet(j[0], j[1], 8); pts.unshift(sn ? [sn.x, sn.y] : j); }
          if (run.k1 === cells.length - 1) pts[pts.length - 1] = [bNode.x, bNode.y];
          else { const j = cellPt(cells[run.k1 + 1]), sn = snapNet(j[0], j[1], 8); pts.push(sn ? [sn.x, sn.y] : j); }
          if (pts.length < 2) continue;
          let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
          if (L < (run.k0 === 0 || run.k1 === cells.length - 1 ? 1.5 : 6)) continue;
          const sm = smoothRoute(pts, eps).map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]);
          emitted.push({ pts: sm }); mark(sm);
          const nm = `${A.name}–${B.name}`;
          if (mode === 'highway' || mode === 'both') out.push({ id: `net_h_${seed}_${num}`, kind: 'highway', name: `${nm} Hwy`, shield: `V-${num}`, pts: sm });
          if (mode === 'rail' || mode === 'both') out.push({ id: `net_r_${seed}_${num}`, kind: 'rail', name: `${nm} Rail`, shield: '', pts: sm });
          if (mode === 'hsr') out.push({ id: `net_hsr_${seed}_${num}`, kind: 'hsr', name: `${nm} HSR`, shield: `HSR-${num}`, pts: sm });
          num++;
        }
      }
    }
    return out;
  }

  global.VMStreets = {
    ROAD_CLASSES,
    POLY_KIND_MAP,
    KIND_COLORS,
    hash2,
    DISTRICT_ZONES,
    PARK_TYPES,
    PARK_STYLES,
    BUILDING_TYPES,
    CITY_PRESETS,
    CITY_PROFILES,
    cityProfile,
    INFRA_TYPES,
    snapToRoads,
    triangulate,
    splitPolylineAt,
    buildRoadLabels,
    generatePark,
    generateBuilding,
    generateAirport,
    generateTrainStation,
    generatePort,
    generateDam,
    generateLighthouse,
    generateMall,
    generateStadium,
    generateIndustrialPark,
    generateIntercityNetwork,
    fringeE,
    fringeRadiusAt,
    cityReach,
    validFringe,
    FRINGE_OUT
  };
})(window);
