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
  const KIND_BY_ID = Object.fromEntries(Object.entries(POLY_KIND_MAP).map(([k, v]) => [v, k]));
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
  /* generated districts paint their own ground (shader kind 40 + index); order matters, keep appending */
  const GROUND_FEATHER = 0.3; /* map cells (~210 m) of block-by-block interleave at district borders */
  const BORDER_BAND = 0.42; /* how far (cells, ~185 m) a district's lots reach into its neighbour's, thinning out */
  const ZONE_INDEX = { cbd: 0, historic: 1, midrise: 2, commercial: 3, asian: 4, residential: 5, industrial: 6, port: 7, civic: 8, transit: 9, airport: 10, financial: 11, highrise: 12 };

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

  /* smooth value noise in [0,1] */
  function vnoise2(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  /* ---------- Urban fringe: cities thin out instead of stopping at a hard line ----------
     e = distance from the centre / footprint radius at that angle (1 = the footprint edge). Development starts
     thinning at FRINGE_IN and is gone by FRINGE_OUT; in between, a clumpy noise field decides which patches are
     built up, so the edge breaks into straggling streets, ribbon development along the roads out, and isolated
     clusters. fringeP(e) is the share of land still built up, and it falls off evenly across the whole band.
     A city stores { x, y, r: footprint radii (72 angles), s: noise seed } as city.fringe. */
  const FRINGE_IN = 0.72, FRINGE_OUT = 1.9, FRINGE_N = 72;
  const smooth01 = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const fringeP = e => 1 - smooth01(FRINGE_IN, FRINGE_OUT, e);
  const fringeNoise = (x, y, s) => 0.62 * vnoise2(x * 1.3 + (s % 997) * 0.37, y * 1.3 - (s % 991) * 0.21) + 0.38 * vnoise2(x * 3.7 - 17, y * 3.7 + 29 + (s % 89));
  /* the noise bunches around 0.5, so thresholds come from its measured quantiles: keeping a share p of the land
     really keeps about p of it, and the taper follows fringeP instead of collapsing over a short distance */
  const FRINGE_Q = (() => {
    const n = 4096, v = new Float64Array(n);
    for (let i = 0; i < n; i++) v[i] = fringeNoise(hash2(i, 7) * 97.3, hash2(i, 13) * 97.3, 0);
    return v.sort();
  })();
  /* boost > 1 keeps a little more (buildings use it so built-up streets keep their houses) */
  function fringeKeep(x, y, e, s, boost = 1) {
    if (e <= FRINGE_IN) return true;
    if (e >= FRINGE_OUT) return false;
    const p = Math.min(1, fringeP(e) * boost);
    if (p >= 1) return true;
    return fringeNoise(x, y, s) > FRINGE_Q[Math.min(FRINGE_Q.length - 1, Math.floor((1 - p) * FRINGE_Q.length))];
  }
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

  function pointInPoly(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) inside = !inside;
    }
    return inside;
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

  function polyArea(pts) {
    let a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    return Math.abs(a) * 0.5;
  }

  /* parameter intervals [t0,t1] of segment a→b that lie inside polygon pts (even-odd) */
  function segInsideIntervals(x0, y0, x1, y1, pts) {
    const ts = [0, 1];
    const dx = x1 - x0, dy = y1 - y0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const ax = pts[j][0], ay = pts[j][1], sx = pts[i][0] - ax, sy = pts[i][1] - ay;
      const den = dx * sy - dy * sx;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((ax - x0) * sy - (ay - y0) * sx) / den;
      const u = ((ax - x0) * dy - (ay - y0) * dx) / den;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
    }
    ts.sort((a, b) => a - b);
    const out = [];
    for (let k = 1; k < ts.length; k++) {
      const a = ts[k - 1], b = ts[k];
      if (b - a < 1e-6) continue;
      const m = (a + b) * 0.5;
      if (pointInPoly(x0 + dx * m, y0 + dy * m, pts)) {
        if (out.length && Math.abs(out[out.length - 1][1] - a) < 1e-6) out[out.length - 1][1] = b;
        else out.push([a, b]);
      }
    }
    return out;
  }

  /* split segment a→b into the pieces where pred(x,y) holds; transitions found by bisection */
  function splitByPred(x0, y0, x1, y1, pred, step = 0.045) {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
    if (len < 1e-6) return [];
    const n = Math.max(1, Math.ceil(len / step));
    const at = t => pred(x0 + dx * t, y0 + dy * t);
    const edge = (ta, tb, va) => {
      for (let it = 0; it < 12; it++) { const tm = (ta + tb) * 0.5; if (at(tm) === va) ta = tm; else tb = tm; }
      return va ? ta : tb;
    };
    const out = [];
    let prevT = 0, prevV = at(0), start = prevV ? 0 : -1;
    for (let k = 1; k <= n; k++) {
      const t = k / n, v = at(t);
      if (v !== prevV) {
        const te = edge(prevT, t, prevV);
        if (prevV) { out.push([start, te]); start = -1; } else start = te;
      }
      prevT = t; prevV = v;
    }
    if (prevV && start >= 0) out.push([start, 1]);
    return out.filter(([a, b]) => (b - a) * len > 0.012).map(([a, b]) => [x0 + dx * a, y0 + dy * a, x0 + dx * b, y0 + dy * b]);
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

  function buildRoadMesh(roads, land, rivers, W, H, opts = {}) {
    if (!roads || !roads.length) return new Float32Array(0);
    const showRoads = opts.showRoads !== false;
    const showRail = opts.showRail !== false;
    const rBoxes = [];
    if (rivers && rivers.length) {
      for (const rv of rivers) {
        if (rv.kind !== 'river' || !rv.pts || rv.pts.length < 2) continue;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const p of rv.pts) {
          if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
          if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
        }
        const pad = (rv.width || 1) + 0.5;
        rBoxes.push({ x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad, pts: rv.pts, r2: ((rv.width || 0.9) * 0.65 + 0.08) ** 2 });
      }
    }
    const isBridge = (mx, my) => {
      const ix = Math.floor(mx), iy = Math.floor(my);
      if (ix >= 0 && iy >= 0 && ix < W && iy < H && !land[iy * W + ix]) return true;
      for (let i = 0; i < rBoxes.length; i++) {
        const rb = rBoxes[i];
        if (mx < rb.x0 || mx > rb.x1 || my < rb.y0 || my > rb.y1) continue;
        const pts = rb.pts;
        for (let j = 1; j < pts.length; j++) {
          if (segDistSq(mx, my, pts[j - 1][0], pts[j - 1][1], pts[j][0], pts[j][1]) < rb.r2) return true;
        }
      }
      return false;
    };

    const isRailKind = k => k === 'rail' || k === 'hsr' || k === 'metro';
    const filtered = roads.filter(R => (isRailKind(R.kind) ? showRail : showRoads));
    const sorted = filtered.slice().sort((a, b) => {
      const za = (ROAD_CLASSES[a.kind] || ROAD_CLASSES.local).z;
      const zb = (ROAD_CLASSES[b.kind] || ROAD_CLASSES.local).z;
      return za - zb;
    });

    const out = [];
    const pushV = (cx, cy, nx, ny, side, along, hw, minPx, metaZ) => {
      out.push(cx, cy, nx, ny, side, along, hw, minPx, metaZ);
    };

    for (const R of sorted) {
      const pts = R.pts;
      if (!pts || pts.length < 2) continue;
      const rc = ROAD_CLASSES[R.kind] || ROAD_CLASSES.local;
      const hw = (R.width ? R.width * 0.5 : rc.width * 0.5);
      const minPx = rc.minPx;
      const cls = rc.classId;
      let along = 0;

      for (let i = 1; i < pts.length; i++) {
        const ax = pts[i - 1][0], ay = pts[i - 1][1];
        const bx = pts[i][0], by = pts[i][1];
        const dx = bx - ax, dy = by - ay;
        const len = Math.hypot(dx, dy);
        if (len < 1e-5) continue;
        const nx = -dy / len, ny = dx / len;
        const br = (R.kind === 'ferry' || isBridge((ax + bx) * 0.5, (ay + by) * 0.5)) ? 16 : 0;
        const mz = cls + br;
        const a0 = along, a1 = along + len;
        along = a1;

        pushV(ax, ay, nx, ny, -1, a0, hw, minPx, mz);
        pushV(ax, ay, nx, ny,  1, a0, hw, minPx, mz);
        pushV(bx, by, nx, ny,  1, a1, hw, minPx, mz);

        pushV(ax, ay, nx, ny, -1, a0, hw, minPx, mz);
        pushV(bx, by, nx, ny,  1, a1, hw, minPx, mz);
        pushV(bx, by, nx, ny, -1, a1, hw, minPx, mz);

        if (i < pts.length - 1) {
          const cx = pts[i + 1][0], cy = pts[i + 1][1];
          const dx2 = cx - bx, dy2 = cy - by, l2 = Math.hypot(dx2, dy2);
          if (l2 > 1e-5) {
            const nx2 = -dy2 / l2, ny2 = dx2 / l2;
            const cross = dx * dy2 - dy * dx2;
            const sgn = cross >= 0 ? -1 : 1;
            pushV(bx, by, 0, 0, 0, a1, hw, minPx, mz);
            pushV(bx, by, nx, ny, sgn, a1, hw, minPx, mz);
            pushV(bx, by, nx2, ny2, sgn, a1, hw, minPx, mz);
          }
        }
      }
    }
    return new Float32Array(out);
  }

  /* ---------- 14-Archetype Procedural Building & Landmark Footprint Engine ---------- */
  function deriveBuildingsAndParks(roads, parks, cities, districts, land, W, H) {
    const parkOut = [];
    const polyBoxes = [];
    const bakedCity = new Set(); for (const c of cities || []) if (c && c.bakedBuildings) bakedCity.add(c.id);
    /* 0. Generated district ground. Per vertex colour: r = how far across a border band or the fringe ring (0 → 1),
       g = city's buildings are baked (ground only), b = distance from the city centre relative to its edge (0 centre,
       1 edge, ~1.8 outer fringe), a = 1 inside a district, 0.5 in a band reaching into a neighbouring district,
       0.25 in the outer fringe ring. Interiors are drawn first, then bands and rings on top of them. */
    if (districts && districts.length) {
      const fringeById = new Map();
      for (const c of cities || []) if (c && c.id != null && validFringe(c.fringe)) fringeById.set(c.id, c.fringe);
      const bands = [];
      /* which district lies across a border: the denser one's lots spill over into the less dense one (a downtown
         thinning out into the midtown around it), never the other way round */
      const gds = districts.filter(D => D.ground && D.pts && D.pts.length >= 3).map(D => {
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of D.pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
        return { D, x0, y0, x1, y1 };
      });
      const densOf = D => (DISTRICT_ZONES[D.zone || D.style] || { density: 0.5 }).density;
      const across = (D, x, y) => { for (const g of gds) if (g.D !== D && g.D.cityId === D.cityId && x >= g.x0 && x <= g.x1 && y >= g.y0 && y <= g.y1 && pointInPoly(x, y, g.D.pts)) return g.D; return null; };
      for (const D of districts) {
        if (!D.ground || !D.pts || D.pts.length < 3) continue;
        const zi = ZONE_INDEX[D.zone || D.style];
        if (zi == null) continue;
        const kind = 40 + zi;
        const bk = bakedCity.has(D.cityId) ? 1 : 0;
        const fr = fringeById.get(D.cityId);
        const eAt = (x, y) => fr ? Math.min(3, fringeE(fr, x, y)) : 0.5;
        const V = (x, y, r, a) => [x, y, r, bk, eAt(x, y), a, kind, x, y];
        /* interior, finely tessellated so the centre-to-edge gradient is smooth across it */
        const { pts, tris } = triangulate(D.pts);
        const bad = (a, b, c) => !pointInPoly((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, D.pts) || !pointInPoly((a[0] * 4 + b[0] + c[0]) / 6, (a[1] * 4 + b[1] + c[1]) / 6, D.pts) || !pointInPoly((a[0] + b[0] * 4 + c[0]) / 6, (a[1] + b[1] * 4 + c[1]) / 6, D.pts) || !pointInPoly((a[0] + b[0] + c[0] * 4) / 6, (a[1] + b[1] + c[1] * 4) / 6, D.pts);
        const tri = (a, b, c, depth) => {
          const lab = Math.hypot(a[0] - b[0], a[1] - b[1]), lbc = Math.hypot(b[0] - c[0], b[1] - c[1]), lca = Math.hypot(c[0] - a[0], c[1] - a[1]);
          if (depth < 4 && Math.max(lab, lbc, lca) > 1.4 || depth < 3 && bad(a, b, c)) {
            const m1 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], m2 = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2], m3 = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2];
            tri(a, m1, m3, depth + 1); tri(m1, b, m2, depth + 1); tri(m3, m2, c, depth + 1); tri(m1, m2, m3, depth + 1); return;
          }
          /* a wiggled border can fold over itself, and the triangulation then spills over the neighbour: drop any piece
             that lies outside the district */
          if (!pointInPoly((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, D.pts)) return;
          parkOut.push(...V(a[0], a[1], 0, 1), ...V(b[0], b[1], 0, 1), ...V(c[0], c[1], 0, 1));
        };
        for (let t = 0; t < tris.length; t += 3) tri(pts[tris[t]], pts[tris[t + 1]], pts[tris[t + 2]], 0);
        const n = pts.length;
        let area2 = 0; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area2 += a[0] * b[1] - b[0] * a[1]; }
        const sgn = area2 >= 0 ? 1 : -1; /* CCW: outward normal of edge (dx,dy) is (dy,-dx) */
        const outer = pts.map(p => !!fr && fringeE(fr, p[0], p[1]) > 0.985);
        /* the fringe ring goes straight out from the city centre (robust however ragged the edge is) */
        const ringOut = pts.map(p => {
          if (!fr) return p;
          const dx = p[0] - fr.x, dy = p[1] - fr.y, l = Math.hypot(dx, dy) || 1;
          const f = Math.max(GROUND_FEATHER, Math.min(6, fringeRadiusAt(fr, Math.atan2(dy, dx)) * (FRINGE_OUT - 1) * 0.95));
          return [p[0] + dx / l * f, p[1] + dy / l * f];
        });
        const myDens = densOf(D);
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n, a = pts[i], b = pts[j];
          const typ = outer[i] && outer[j] ? 0.25 : 0.5;
          let A, B;
          if (typ < 0.4) { A = ringOut[i]; B = ringOut[j]; }
          else {
            /* border band: straight out from this edge, on the side away from the district */
            const ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey);
            if (l < 1e-5) continue;
            let nx = ey / l, ny = -ex / l;
            const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
            if (pointInPoly(mx + nx * 0.03, my + ny * 0.03, D.pts)) { nx = -nx; ny = -ny; }
            const N = across(D, mx + nx * 0.06, my + ny * 0.06);
            if (!N || densOf(N) >= myDens - 0.04) continue;
            A = [a[0] + nx * BORDER_BAND, a[1] + ny * BORDER_BAND]; B = [b[0] + nx * BORDER_BAND, b[1] + ny * BORDER_BAND];
          }
          bands.push(...V(a[0], a[1], 0, typ), ...V(b[0], b[1], 0, typ), ...V(B[0], B[1], 1, typ));
          bands.push(...V(a[0], a[1], 0, typ), ...V(B[0], B[1], 1, typ), ...V(A[0], A[1], 1, typ));
        }
      }
      for (let i = 0; i < bands.length; i++) parkOut.push(bands[i]);
    }
    if (parks && parks.length) {
      for (const P of parks) {
        const pts = P.pts;
        if (!pts || pts.length < 3) continue;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
        /* vehicles, cranes & ships sit on/over other features: they don't block buildings */
        if (!/^(aircraft|crane|boat|ship_)/.test(P.kind || '')) polyBoxes.push({ x0, y0, x1, y1, pts });
        const kind = POLY_KIND_MAP[P.kind] ?? 0;
        const col = P.color || KIND_COLORS[P.kind] || KIND_COLORS.park;
        const jh = hash2(Math.round((x0 + x1) * 197), Math.round((y0 + y1) * 233));
        const jh2 = hash2(Math.round((x0 + x1) * 311), Math.round((y0 + y1) * 173));
        const jit = (jh - 0.5) * 0.032, jit2 = (jh2 - 0.5) * 0.024;
        const clamp01 = v => Math.max(0.02, Math.min(0.98, v));
        const r = clamp01(col[0] + jit), g = clamp01(col[1] + jit2), b = clamp01(col[2] - jit * 0.5);
        const a = P.kind === 'park' || !P.kind ? 0.96 : 1;
        const su = P.uvScale ? P.uvScale[0] : (P.kind === 'container' ? 8 : 1);
        const sv = P.uvScale ? P.uvScale[1] : (P.kind === 'container' ? 12 : 1);
        if (pts.length === 4) {
          const uvs = [[0, 0], [su, 0], [su, sv], [0, sv]];
          parkOut.push(
            pts[0][0], pts[0][1], r, g, b, a, kind, uvs[0][0], uvs[0][1],
            pts[1][0], pts[1][1], r, g, b, a, kind, uvs[1][0], uvs[1][1],
            pts[2][0], pts[2][1], r, g, b, a, kind, uvs[2][0], uvs[2][1],
            pts[0][0], pts[0][1], r, g, b, a, kind, uvs[0][0], uvs[0][1],
            pts[2][0], pts[2][1], r, g, b, a, kind, uvs[2][0], uvs[2][1],
            pts[3][0], pts[3][1], r, g, b, a, kind, uvs[3][0], uvs[3][1]
          );
        } else {
          const dw = (x1 - x0) || 1, dh = (y1 - y0) || 1;
          const tri = triangulate(pts);
          for (let t = 0; t < tri.tris.length; t++) {
            const p = tri.pts[tri.tris[t]];
            parkOut.push(p[0], p[1], r, g, b, a, kind, (p[0] - x0) / dw * su, (p[1] - y0) / dh * sv);
          }
        }
      }
    }

    const distBoxes = [];
    if (districts && districts.length) {
      for (const D of districts) {
        if (!D.pts || D.pts.length < 3) continue;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const p of D.pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
        distBoxes.push({ x0, y0, x1, y1, pts: D.pts, zone: D.zone || D.style || 'midrise', ground: !!D.ground, cityId: D.cityId });
      }
    }

    const bldOut = [], shOut = [];
    if (roads && roads.length) {
      const pushQuad = (cx, cy, ux, uy, vx, vy, hw, hh, r, g, b, a, kind) => {
        const x0 = cx - ux * hw - vx * hh, y0 = cy - uy * hw - vy * hh;
        const x1 = cx + ux * hw - vx * hh, y1 = cy + uy * hw - vy * hh;
        const x2 = cx + ux * hw + vx * hh, y2 = cy + uy * hw + vy * hh;
        const x3 = cx - ux * hw + vx * hh, y3 = cy - uy * hw + vy * hh;
        /* shadows go in their own list, drawn under every roof so they never darken a neighbouring building */
        (kind === 1 ? shOut : bldOut).push(
          x0, y0, r, g, b, a, kind, 0, 0,
          x1, y1, r, g, b, a, kind, 1, 0,
          x2, y2, r, g, b, a, kind, 1, 1,
          x0, y0, r, g, b, a, kind, 0, 0,
          x2, y2, r, g, b, a, kind, 1, 1,
          x3, y3, r, g, b, a, kind, 0, 1
        );
      };
      const groundBoxes = distBoxes.filter(d => d.ground && !bakedCity.has(d.cityId));
      const groundFringe = new Map();
      for (const c of cities || []) if (c && validFringe(c.fringe) && !bakedCity.has(c.id) && groundBoxes.some(d => d.cityId === c.id)) groundFringe.set(c.id, c.fringe);
      runProceduralBuildings(roads, polyBoxes, distBoxes, cities, land, W, H, {
        skipBaked: true,
        skipGround: groundBoxes.length ? (x, y, R) => {
          /* a generated city's own streets: the ground covers its districts and the ragged ring around them */
          /* a generated city's own streets: its ground (districts, border bands and fringe ring) builds them all */
          if (R.cityId && groundFringe.has(R.cityId)) return true;
          return groundBoxes.some(d => x >= d.x0 && x <= d.x1 && y >= d.y0 && y <= d.y1 && pointInPoly(x, y, d.pts));
        } : null,
        onEmit: (cx, cy, ux, uy, nx, ny, hw, hh, shOff, r, g, b, kind) => {
          if (shOff > 0) pushQuad(cx + shOff, cy + shOff, ux, uy, nx, ny, hw, hh, 0, 0, 0, 1, 1);
          pushQuad(cx, cy, ux, uy, nx, ny, hw, hh, r, g, b, 0.96, kind);
        }
      });
    }

    const bld = new Float32Array(shOut.length + bldOut.length);
    bld.set(shOut, 0); bld.set(bldOut, shOut.length);
    return { parkData: new Float32Array(parkOut), bldData: bld };
  }

  function extractCityBuildings(roads, parks, cities, districts, land, W, H, city) {
    if (!roads || !roads.length || !city) return [];
    const polyBoxes = [];
    if (parks && parks.length) {
      for (const P of parks) {
        const pts = P.pts;
        if (!pts || pts.length < 3 || /^(aircraft|crane|boat|ship_)/.test(P.kind || '')) continue;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
        polyBoxes.push({ x0, y0, x1, y1, pts });
      }
    }
    const distBoxes = [];
    if (districts && districts.length) {
      for (const D of districts) {
        if (!D.pts || D.pts.length < 3) continue;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const p of D.pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
        distBoxes.push({ x0, y0, x1, y1, pts: D.pts, zone: D.zone || D.style || 'midrise' });
      }
    }
    const out = [];
    let seq = 1;
    const rad = Math.max((city.radius || 5) * 1.45, cityReach(city));
    runProceduralBuildings(roads, polyBoxes, distBoxes, cities, land, W, H, {
      onlyCityId: city.id,
      nearCity: city,
      maxDist: rad,
      maxCount: 3500,
      onEmit: (cx, cy, ux, uy, nx, ny, hw, hh, shOff, r, g, b, kind) => {
        if (kind === 1) return;
        const kName = KIND_BY_ID[kind] || 'building';
        const meta = BUILDING_TYPES[kName];
        out.push({
          id: `cb_${city.id}_${seq++}`,
          cityId: city.id,
          kind: kName,
          name: meta ? meta.label.split(' / ')[0] : 'Building',
          color: [+r.toFixed(3), +g.toFixed(3), +b.toFixed(3)],
          pts: mkRectPts(cx, cy, ux, uy, nx, ny, hw, hh)
        });
      }
    });
    return out;
  }

  function runProceduralBuildings(roads, polyBoxes, distBoxes, cities, land, W, H, opts) {
    const { skipBaked = false, onlyCityId = null, nearCity = null, maxDist = 1e9, maxCount = 95000, onEmit, skipGround = null } = opts;
    const bakedIds = new Set();
    if (skipBaked && cities) for (const c of cities) if (c.bakedBuildings) bakedIds.add(c.id);

    const segHash = new Map();
    const allSegs = [];
    const railSegs = [];
    for (const R of roads) {
      if (!R.pts || R.pts.length < 2 || R.kind === 'ferry') continue;
      const rc = ROAD_CLASSES[R.kind] || ROAD_CLASSES.local;
      const rhw = (R.width ? R.width * 0.5 : rc.width * 0.5);
      const isRail = R.kind === 'rail' || R.kind === 'hsr';
      for (let i = 1; i < R.pts.length; i++) {
        const ax = R.pts[i - 1][0], ay = R.pts[i - 1][1], bx = R.pts[i][0], by = R.pts[i][1];
        const si = allSegs.length;
        allSegs.push([ax, ay, bx, by, rhw]);
        if (isRail) railSegs.push([ax, ay, bx, by]);
        const gx0 = Math.floor(Math.min(ax, bx) * 4), gx1 = Math.floor(Math.max(ax, bx) * 4);
        const gy0 = Math.floor(Math.min(ay, by) * 4), gy1 = Math.floor(Math.max(ay, by) * 4);
        for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
          const k = (gx + 2000) * 8192 + (gy + 2000);
          let arr = segHash.get(k);
          if (!arr) { arr = []; segHash.set(k, arr); }
          arr.push(si);
        }
      }
    }

    const clearOfRoadsAndPolys = (cx, cy, rad) => {
      for (let i = 0; i < polyBoxes.length; i++) {
        const pb = polyBoxes[i];
        if (cx >= pb.x0 - rad && cx <= pb.x1 + rad && cy >= pb.y0 - rad && cy <= pb.y1 + rad) {
          if (pointInPoly(cx, cy, pb.pts) || pointInPoly(cx + rad, cy, pb.pts) || pointInPoly(cx - rad, cy, pb.pts) ||
              pointInPoly(cx, cy + rad, pb.pts) || pointInPoly(cx, cy - rad, pb.pts)) return false;
        }
      }
      const gx = Math.floor(cx * 4), gy = Math.floor(cy * 4);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const arr = segHash.get((gx + dx + 2000) * 8192 + (gy + dy + 2000));
        if (!arr) continue;
        for (let k = 0; k < arr.length; k++) {
          const s = allSegs[arr[k]];
          const minD = s[4] + rad;
          if (segDistSq(cx, cy, s[0], s[1], s[2], s[3]) < minD * minD) return false;
        }
      }
      return true;
    };

    const occ = new Set();
    const markOcc = (cx, cy, r) => {
      const x0 = Math.floor((cx - r) * 55), x1 = Math.floor((cx + r) * 55);
      const y0 = Math.floor((cy - r) * 55), y1 = Math.floor((cy + r) * 55);
      for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) occ.add(gx * 131072 + gy);
    };
    const isOcc = (cx, cy, r) => {
      const x0 = Math.floor((cx - r) * 55), x1 = Math.floor((cx + r) * 55);
      const y0 = Math.floor((cy - r) * 55), y1 = Math.floor((cy + r) * 55);
      for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
        if (occ.has(gx * 131072 + gy)) return true;
      }
      return false;
    };

    const nearestCity = (x, y) => {
      let best = null, bd = 1e9;
      for (let i = 0; i < cities.length; i++) {
        const c = cities[i], d = Math.hypot(c.x - x, c.y - y);
        if (d < bd) { bd = d; best = c; }
      }
      return { city: best, dist: bd };
    };
    const railHash = new Map();
    for (let si = 0; si < railSegs.length; si++) {
      const s = railSegs[si], n = Math.max(1, Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]) / 0.5));
      for (let k = 0; k <= n; k++) {
        const key = (Math.floor(s[0] + (s[2] - s[0]) * k / n) + 2000) * 8192 + (Math.floor(s[1] + (s[3] - s[1]) * k / n) + 2000);
        let arr = railHash.get(key);
        if (!arr) { arr = []; railHash.set(key, arr); }
        if (arr[arr.length - 1] !== si) arr.push(si);
      }
    }
    const nearRailCheck = (x, y) => {
      const gx = Math.floor(x), gy = Math.floor(y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const arr = railHash.get((gx + dx + 2000) * 8192 + (gy + dy + 2000));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const s = railSegs[arr[i]];
          if (segDistSq(x, y, s[0], s[1], s[2], s[3]) < 0.09) return true;
        }
      }
      return false;
    };
    const zoneAt = (x, y, fallback) => {
      for (let i = distBoxes.length - 1; i >= 0; i--) {
        const db = distBoxes[i];
        if (x >= db.x0 && x <= db.x1 && y >= db.y0 && y <= db.y1 && pointInPoly(x, y, db.pts)) return db.zone;
      }
      return fallback;
    };

    let count = 0;
    for (let ri = 0; ri < roads.length && count < maxCount; ri++) {
      const R = roads[ri];
      if (R.kind !== 'local' && R.kind !== 'collector' && R.kind !== 'arterial') continue;
      if (skipBaked && R.cityId && bakedIds.has(R.cityId)) continue;
      if (onlyCityId && R.cityId && R.cityId !== onlyCityId) continue;
      const rc = ROAD_CLASSES[R.kind];
      const rhw = (R.width ? R.width * 0.5 : rc.width * 0.5);
      const pts = R.pts;
      for (let i = 1; i < pts.length && count < maxCount; i++) {
        const ax = pts[i - 1][0], ay = pts[i - 1][1], bx = pts[i][0], by = pts[i][1];
        if (nearCity && Math.hypot((ax + bx) * 0.5 - nearCity.x, (ay + by) * 0.5 - nearCity.y) > maxDist) continue;
        const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
        if (len < 0.020) continue;
        /* inside a generated district the ground shader builds the lots and buildings from the street field */
        if (skipGround && skipGround((ax + bx) * 0.5, (ay + by) * 0.5, R)) continue;
        const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
        const step = R.kind === 'local' ? 0.015 : 0.022;
        const nSteps = Math.max(1, Math.floor(len / step));
        for (let s = 0; s < nSteps && count < maxCount; s++) {
          const t = (s + 0.5) / nSteps, px = ax + dx * t, py = ay + dy * t;
          const { city, dist } = nearestCity(px, py);
          if (skipBaked && city && city.bakedBuildings && dist < cityReach(city)) continue;
          /* urban fringe: past the footprint the lots thin out and turn into scattered houses */
          let fT = 0, inFringe = false;
          if (city && validFringe(city.fringe)) {
            const e = fringeE(city.fringe, px, py);
            if (e > FRINGE_IN) {
              if (!fringeKeep(px, py, e, city.fringe.s, 1.12)) continue;
              fT = 1 - fringeP(e); inFringe = e > 1;
            }
          }
          const cRad = city && city.radius ? city.radius : 4.6;
          const dCore = dist / Math.max(1, cRad);
          let subPeak = 0;
          if (city && city.subCenters) {
            for (let sc = 0; sc < city.subCenters.length; sc++) {
              const sub = city.subCenters[sc];
              const ds = Math.hypot(px - sub[0], py - sub[1]) / Math.max(0.8, cRad * 0.42);
              subPeak = Math.max(subPeak, 0.80 * Math.exp(-ds * ds * 3.8));
            }
          }
          const urbanPeak = Math.max(Math.exp(-dCore * dCore * 5.2), subPeak);
          const fallbackZone = inFringe ? 'residential' : city ? (city.style || 'midrise') : 'midrise';
          const frontArt = (R.kind === 'arterial' || R.kind === 'collector');
          const nearRail = nearRailCheck(px, py);

          for (let side = -1; side <= 1; side += 2) {
            const h1 = hash2(Math.round((px + side * 0.08) * 900), Math.round((py + side * 0.08) * 900));
            const h2 = hash2(Math.round((px - side * 0.11) * 1300), Math.round((py + side * 0.09) * 1300));
            const h3 = hash2(Math.round(px * 1700 + side * 19), Math.round(py * 1700 + s * 7));
            const h4 = hash2(Math.round(px * 2100 - side * 31), Math.round(py * 2100 + s * 13));
            const zone = zoneAt(px + nx * side * 0.03 + (h4 - 0.5) * 0.42, py + ny * side * 0.03 + (h3 - 0.5) * 0.42, fallbackZone);
            if (zone === 'airport') continue;
            if (fT > 0 && hash2(Math.round(px * 733 + side * 41), Math.round(py * 733 - side * 23)) < fT * 0.3) continue;

            if (zone === 'residential' && h1 < (frontArt ? 0.14 : 0.07)) continue;
            if (zone !== 'residential' && h1 < 0.02) continue;

            const railZone = zone === 'midrise' || zone === 'commercial' || zone === 'industrial' || zone === 'transit' || zone === 'port';
            const isInd = zone === 'industrial' || zone === 'transit' || zone === 'port' || (nearRail && h2 < 0.45 && railZone);
            const isComm = zone === 'commercial' || (frontArt && (zone === 'midrise' || zone === 'asian') && h2 > 0.56);
            const towerZone = zone === 'midrise' || zone === 'commercial' || zone === 'asian';
            const isCBD = (zone === 'cbd' || zone === 'financial' || (towerZone && urbanPeak > 0.7) || (!DISTRICT_ZONES[zone] && urbanPeak > 0.58)) && !isInd;
            const isHis = zone === 'historic';
            const isAsian = zone === 'asian';
            const isCivic = zone === 'civic';

            const chk = (cx, cy, rad) => {
              const ix = Math.floor(cx), iy = Math.floor(cy);
              if (ix < 0 || iy < 0 || ix >= W || iy >= H || !land[iy * W + ix]) return false;
              return !isOcc(cx, cy, rad) && clearOfRoadsAndPolys(cx, cy, rad);
            };

            if (isCBD && h2 > 0.10) {
              /* 1. Downtown Mix: Skyscraper, Modern Stepped Office, Hotel, or Parking Garage */
              const pw = 0.012 + h1 * 0.011, ph = 0.011 + h3 * 0.010;
              const off = rhw + ph + 0.003;
              const cx = px + nx * side * off, cy = py + ny * side * off;
              if (!chk(cx, cy, Math.min(pw, ph) * 0.72)) continue;
              markOcc(cx, cy, Math.max(pw, ph) * 0.54);
              const rr = 0.28 + h3 * 0.24;
              if (h4 < 0.12) {
                onEmit(cx, cy, ux, uy, nx, ny, pw * 0.95, ph * 0.95, 0.005, 0.56, 0.56, 0.54, 62); /* parking_garage */
                count++;
              } else if (h4 < 0.26) {
                onEmit(cx, cy, ux, uy, nx, ny, pw, ph, 0.009, 0.54 + h1 * 0.12, 0.52 + h1 * 0.10, 0.50 + h1 * 0.08, 59); /* hotel */
                count++;
              } else if (h4 < 0.46) {
                onEmit(cx, cy, ux, uy, nx, ny, pw * 1.05, ph, 0.010, rr + 0.08, rr + 0.14, rr + 0.20, 65); /* modern_office */
                count++;
              } else {
                onEmit(cx, cy, ux, uy, nx, ny, pw, ph, 0.007, rr * 0.9, rr * 0.92, rr * 0.96, 2);
                onEmit(cx, cy, ux, uy, nx, ny, pw * 0.72, ph * 0.72, 0.014, rr, rr + 0.02, rr + 0.06, 13);
                if (h1 > 0.55) onEmit(cx, cy, ux, uy, nx, ny, pw * 0.44, ph * 0.44, 0.020, rr + 0.06, rr + 0.08, rr + 0.12, 13);
                count += 3;
              }
            } else if (isInd) {
              /* 2. Industrial Mix: Warehouse, Sawtooth Factory, Power Plant, or Silo Cluster */
              const wh = 0.013 + h1 * 0.012, ww = 0.019 + h3 * 0.018;
              const off = rhw + wh + 0.004;
              const cx = px + nx * side * off, cy = py + ny * side * off;
              if (!chk(cx, cy, Math.min(ww, wh) * 0.72)) continue;
              markOcc(cx, cy, Math.max(ww, wh) * 0.56);
              if (h2 > 0.80) {
                for (let sk = -1; sk <= 1; sk += 2) {
                  onEmit(cx + ux * sk * 0.008, cy + uy * sk * 0.008, ux, uy, nx, ny, 0.006, 0.006, 0.004, 0.80, 0.81, 0.82, 18);
                }
                count += 2;
              } else if (h4 < 0.34) {
                const g = 0.52 + h3 * 0.12;
                onEmit(cx, cy, ux, uy, nx, ny, ww, wh, 0.005, g, g + 0.01, g + 0.02, 60); /* factory */
                count++;
              } else if (h4 > 0.86) {
                onEmit(cx, cy, ux, uy, nx, ny, ww * 0.92, wh * 0.92, 0.006, 0.48, 0.50, 0.52, 61); /* power_plant */
                count++;
              } else {
                const g = 0.66 + h3 * 0.16;
                onEmit(cx, cy, ux, uy, nx, ny, ww, wh, 0.005, g, g + 0.01, g + 0.02, 14);
                count++;
              }
            } else if (isComm && h3 > 0.16) {
              /* 3. Commercial Retail / Supermarket / Mall behind Surface Parking */
              const rw = 0.015 + h1 * 0.012, rh = 0.009 + h2 * 0.006;
              const parkOff = rhw + 0.005 + 0.002;
              const bldOff = rhw + 0.011 + rh + 0.003;
              const pcx = px + nx * side * parkOff, pcy = py + ny * side * parkOff;
              const cx = px + nx * side * bldOff, cy = py + ny * side * bldOff;
              if (!chk(cx, cy, Math.min(rw, rh) * 0.70)) continue;
              markOcc(cx, cy, Math.max(rw, rh) * 0.55);
              onEmit(pcx, pcy, ux, uy, nx, ny, rw * 0.95, 0.0055, 0, 0.26, 0.27, 0.29, 16);
              const kind = h4 > 0.5 ? 63 : 15; /* supermarket or mall */
              onEmit(cx, cy, ux, uy, nx, ny, rw, rh, 0.004, 0.72 + h1 * 0.1, 0.71 + h1 * 0.1, 0.69 + h1 * 0.1, kind);
              count += 2;
            } else if ((isHis || zone === 'midrise' || isAsian || (zone === 'residential' && urbanPeak > 0.25 && h2 > 0.55)) && h2 > 0.14) {
              /* 4. Courtyard Block / Cathedral / Midrise Slab */
              const bw = 0.010 + h1 * 0.009, bh = 0.009 + h3 * 0.008;
              const off = rhw + bh + 0.003;
              const cx = px + nx * side * off, cy = py + ny * side * off;
              if (!chk(cx, cy, Math.min(bw, bh) * 0.72)) continue;
              markOcc(cx, cy, Math.max(bw, bh) * 0.56);
              const rCol = isHis ? [0.67, 0.36, 0.27] : isAsian ? [0.64, 0.67, 0.70] : [0.54 + h3 * 0.16, 0.51 + h3 * 0.14, 0.47 + h3 * 0.12];
              if (isHis && h4 < 0.08) {
                onEmit(cx, cy, ux, uy, nx, ny, bw * 1.1, bh * 0.9, 0.007, 0.68, 0.64, 0.58, 58); /* church */
                count++;
              } else if (h1 > 0.42 && bw > 0.011) {
                onEmit(cx, cy, ux, uy, nx, ny, bw, bh, 0.005, rCol[0], rCol[1], rCol[2], 38); /* courtyard block */
                count++;
              } else {
                onEmit(cx, cy, ux, uy, nx, ny, bw, bh, 0.005 + urbanPeak * 0.006, rCol[0], rCol[1], rCol[2], isAsian && h3 > 0.5 ? 13 : 2);
                count++;
              }
            } else if (isCivic) {
              /* 5. Civic / Campus Mix: Civic Hall, Hospital, School, Fire/Police, or Terminal */
              const bw = 0.014 + h1 * 0.009, bh = 0.009 + h2 * 0.006;
              const off = rhw + bh + 0.004;
              const cx = px + nx * side * off, cy = py + ny * side * off;
              if (!chk(cx, cy, Math.min(bw, bh) * 0.72)) continue;
              markOcc(cx, cy, Math.max(bw, bh) * 0.56);
              if (h4 < 0.22) onEmit(cx, cy, ux, uy, nx, ny, bw * 1.15, bh * 1.05, 0.007, 0.84, 0.85, 0.86, 56); /* hospital */
              else if (h4 < 0.52) onEmit(cx, cy, ux, uy, nx, ny, bw * 1.15, bh * 1.05, 0.005, 0.66, 0.48, 0.40, 57); /* school */
              else if (h4 < 0.66) onEmit(cx, cy, ux, uy, nx, ny, bw * 0.75, bh * 0.85, 0.004, 0.68, 0.66, 0.64, 66); /* fire_police */
              else onEmit(cx, cy, ux, uy, nx, ny, bw, bh, 0.006, 0.75, 0.72, 0.66, 39); /* civic_hall */
              count++;
            } else if (zone === 'residential' && urbanPeak > 0.16 && h3 < 0.38) {
              /* 6. Rowhouses / Townhouses */
              const uw = 0.0085, uh = 0.0052;
              const off = rhw + uh + 0.0035;
              const cx = px + nx * side * off, cy = py + ny * side * off;
              if (!chk(cx, cy, uw * 0.9)) continue;
              markOcc(cx, cy, uw * 0.9);
              const sh = 0.46 + h1 * 0.18;
              onEmit(cx, cy, ux, uy, nx, ny, uw, uh, 0.0028, sh + 0.06, sh, sh - 0.05, 64); /* townhouse */
              count++;
            } else {
              /* 7. Small Detached Pitched-Roof Single-Family House (or occasional neighborhood school/church) */
              const hw = 0.0045 + h1 * 0.0022, hh = 0.0050 + h3 * 0.0024;
              const off = rhw + hh + 0.003 + h2 * 0.0020;
              const cx = px + nx * side * off, cy = py + ny * side * off;
              if (!chk(cx, cy, Math.min(hw, hh) * 0.70)) continue;
              markOcc(cx, cy, Math.max(hw, hh) * 0.62);
              if (h4 < 0.03) {
                onEmit(cx, cy, ux, uy, nx, ny, hw * 1.4, hh * 1.2, 0.004, 0.68, 0.64, 0.58, 58); /* neighborhood church */
                count++;
              } else if (h4 > 0.97) {
                onEmit(cx, cy, ux, uy, nx, ny, hw * 1.6, hh * 1.3, 0.004, 0.66, 0.48, 0.40, 57); /* neighborhood school */
                count++;
              } else {
                const rTone = h2 < 0.25 ? [0.55, 0.37, 0.30] : h2 < 0.50 ? [0.38, 0.39, 0.41] : h2 < 0.75 ? [0.58, 0.52, 0.44] : [0.46, 0.41, 0.36];
                onEmit(cx, cy, ux, uy, nx, ny, hw, hh, 0.0024, rTone[0], rTone[1], rTone[2], 12);
                if (h3 > 0.72) {
                  onEmit(cx + ux * hw * 0.75 - nx * side * hh * 0.45, cy + uy * hw * 0.75 - ny * side * hh * 0.45, ux, uy, nx, ny, hw * 0.45, hh * 0.45, 0.0018, rTone[0] * 0.92, rTone[1] * 0.92, rTone[2] * 0.92, 12);
                }
                count++;
              }
            }
          }
        }
      }
    }
  }

  /* Street field geometry (see shaders.js VS_FIELD): one quad per road segment, wide enough to cover every pixel
     within FIELD_E of the road's edge. Per vertex: x, y, segment start (ax, ay), segment vector (abx, aby),
     distance along the road at the start, half-width, and the road's id (1-63; 0 = no frontage: motorways, railways)
     plus 256 / 512 when the segment starts / ends the road. */
  const FIELD_P = 0.5, FIELD_E = 0.3;
  function buildStreetFieldMesh(roads) {
    const out = [];
    let n = 0;
    for (const R of roads || []) {
      if (!R || !R.pts || R.pts.length < 2) continue;
      if (R.kind === 'ferry' || R.kind === 'metro' || R.kind === 'canal') continue;
      const rc = ROAD_CLASSES[R.kind] || ROAD_CLASSES.local;
      const hw = R.width ? R.width * 0.5 : rc.width * 0.5;
      const front = R.kind === 'local' || R.kind === 'collector' || R.kind === 'arterial' || !R.kind;
      const id = front ? 1 + (n++ % 63) : 0;
      const ext = hw + FIELD_E;
      let s0 = 0;
      const last = R.pts.length - 1;
      for (let i = 1; i < R.pts.length; i++) {
        /* road ends (junctions, dead ends) are flagged so the shader can hand corners to the cross street */
        const flags = (i === 1 ? 256 : 0) + (i === last ? 512 : 0);
        const ax = R.pts[i - 1][0], ay = R.pts[i - 1][1], bx = R.pts[i][0], by = R.pts[i][1];
        const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
        if (L < 1e-6) continue;
        const ux = dx / L * ext, uy = dy / L * ext, nx = -uy, ny = ux;
        const c = [[ax - ux + nx, ay - uy + ny], [bx + ux + nx, by + uy + ny], [bx + ux - nx, by + uy - ny], [ax - ux - nx, ay - uy - ny]];
        for (const k of [0, 1, 2, 0, 2, 3]) out.push(c[k][0], c[k][1], ax, ay, dx, dy, s0 % 4096, hw, id + flags);
        s0 += L;
      }
    }
    return new Float32Array(out);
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

  const STREET_NAMES_A = ['Market', 'Grand', 'Harbor', 'Central', 'Park', 'Oak', 'Cedar', 'Maple', 'Victoria', 'King', 'Union', 'Bay', 'Hill', 'River', 'Prospect', 'Summit', 'Station', 'Commerce', 'Liberty', 'Beacon', 'North', 'South', 'East', 'West'];
  const STREET_NAMES_B = ['St', 'Ave', 'Blvd', 'Rd', 'Way', 'Pkwy', 'Ln'];
  const EU_NAMES = ['Ringstrasse', 'Via Roma', 'Rue de la Paix', 'Konigsallee', 'Corso Vittorio', 'Plaza Mayor', 'Boulevard Saint-Michel', 'Avenida Central', 'Old Town Ln', 'Cathedral Sq', 'Canal St', 'Castle Way'];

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

  /* ---------- Connected Planar Street Graph Builder ---------- */
  function createRoadGraph(opts = {}) {
    const CELL = 0.25;
    const nodes = [];
    const edges = [];
    const segHash = new Map();
    const nodeHash = new Map();
    const nKey = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;

    const addNode = (x, y) => {
      const idx = nodes.length;
      nodes.push({ x, y, edges: [] });
      const k = nKey(x, y);
      let arr = nodeHash.get(k);
      if (!arr) { arr = []; nodeHash.set(k, arr); }
      arr.push(idx);
      return idx;
    };

    const hashEdge = ei => {
      const E = edges[ei], a = nodes[E.a], b = nodes[E.b];
      const gx0 = Math.floor(Math.min(a.x, b.x) / CELL), gx1 = Math.floor(Math.max(a.x, b.x) / CELL);
      const gy0 = Math.floor(Math.min(a.y, b.y) / CELL), gy1 = Math.floor(Math.max(a.y, b.y) / CELL);
      for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
        const k = `${gx},${gy}`;
        let arr = segHash.get(k);
        if (!arr) { arr = []; segHash.set(k, arr); }
        arr.push(ei);
      }
    };

    const insertRawEdge = (a, b, kind, name, shield) => {
      if (a === b) return -1;
      for (const ei of nodes[a].edges) {
        const E = edges[ei];
        if (!E.dead && ((E.a === a && E.b === b) || (E.a === b && E.b === a))) {
          const za = (ROAD_CLASSES[E.kind] || ROAD_CLASSES.local).z;
          const zb = (ROAD_CLASSES[kind] || ROAD_CLASSES.local).z;
          if (zb > za) { E.kind = kind; E.name = name || E.name; E.shield = shield || E.shield; }
          return ei;
        }
      }
      const ei = edges.length;
      edges.push({ a, b, kind, name, shield: shield || '', dead: false });
      nodes[a].edges.push(ei);
      nodes[b].edges.push(ei);
      hashEdge(ei);
      return ei;
    };

    const splitEdgeAt = (ei, ni) => {
      const E = edges[ei];
      if (E.dead || E.a === ni || E.b === ni) return;
      E.dead = true;
      insertRawEdge(E.a, ni, E.kind, E.name, E.shield);
      insertRawEdge(ni, E.b, E.kind, E.name, E.shield);
    };

    const nearbyEdges = (x0, y0, x1, y1, pad = 0.08) => {
      const gx0 = Math.floor((Math.min(x0, x1) - pad) / CELL), gx1 = Math.floor((Math.max(x0, x1) + pad) / CELL);
      const gy0 = Math.floor((Math.min(y0, y1) - pad) / CELL), gy1 = Math.floor((Math.max(y0, y1) + pad) / CELL);
      const seen = new Set(), out = [];
      for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
        const arr = segHash.get(`${gx},${gy}`);
        if (!arr) continue;
        for (const ei of arr) {
          if (seen.has(ei) || edges[ei].dead) continue;
          seen.add(ei); out.push(ei);
        }
      }
      return out;
    };

    const findOrAddNode = (x, y, snapR = 0.032) => {
      const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
      let bestN = -1, bestD = snapR;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const arr = nodeHash.get(`${gx + dx},${gy + dy}`);
        if (!arr) continue;
        for (const ni of arr) {
          const d = Math.hypot(nodes[ni].x - x, nodes[ni].y - y);
          if (d < bestD) { bestD = d; bestN = ni; }
        }
      }
      if (bestN >= 0) return { ni: bestN, snapped: true };

      const nearE = nearbyEdges(x, y, x, y, snapR);
      let bestE = -1, bestT = 0, bestED = snapR * 0.85;
      for (const ei of nearE) {
        const E = edges[ei], A = nodes[E.a], B = nodes[E.b];
        const dx = B.x - A.x, dy = B.y - A.y, l2 = dx * dx + dy * dy;
        if (l2 < 1e-8) continue;
        const t = (x - A.x) * dx / l2 + (y - A.y) * dy / l2;
        if (t <= 0.04 || t >= 0.96) continue;
        const px = A.x + t * dx, py = A.y + t * dy;
        const d = Math.hypot(px - x, py - y);
        if (d < bestED) { bestED = d; bestE = ei; bestT = t; }
      }
      if (bestE >= 0) {
        const E = edges[bestE], A = nodes[E.a], B = nodes[E.b];
        const ni = addNode(A.x + (B.x - A.x) * bestT, A.y + (B.y - A.y) * bestT);
        splitEdgeAt(bestE, ni);
        return { ni, snapped: true };
      }
      return { ni: addNode(x, y), snapped: false };
    };

    const addSegment = (x0, y0, x1, y1, kind, name, shield, segOpts = {}) => {
      if (Math.hypot(x1 - x0, y1 - y0) < 0.012) return null;
      const stopAtFirstHit = !!segOpts.stopAtFirstHit;
      const cand = nearbyEdges(x0, y0, x1, y1, 0.04);
      const dx = x1 - x0, dy = y1 - y0;
      const hits = [];
      for (const ei of cand) {
        const E = edges[ei], A = nodes[E.a], B = nodes[E.b];
        const sx = B.x - A.x, sy = B.y - A.y;
        const den = dx * sy - dy * sx;
        if (Math.abs(den) < 1e-8) continue;
        const t = ((A.x - x0) * sy - (A.y - y0) * sx) / den;
        const u = ((A.x - x0) * dy - (A.y - y0) * dx) / den;
        if (t > 0.03 && t < 0.97 && u >= -0.02 && u <= 1.02) {
          hits.push({ t, u, ei, x: x0 + t * dx, y: y0 + t * dy });
        }
      }
      hits.sort((a, b) => a.t - b.t);

      const n0 = findOrAddNode(x0, y0, 0.030).ni;
      if (stopAtFirstHit && hits.length) {
        const h = hits[0];
        const hn = findOrAddNode(h.x, h.y, 0.025).ni;
        if (!edges[h.ei].dead) splitEdgeAt(h.ei, hn);
        insertRawEdge(n0, hn, kind, name, shield);
        return hn;
      }

      let prev = n0;
      for (const h of hits) {
        const hn = findOrAddNode(h.x, h.y, 0.024).ni;
        if (!edges[h.ei].dead) splitEdgeAt(h.ei, hn);
        if (hn !== prev) { insertRawEdge(prev, hn, kind, name, shield); prev = hn; }
      }
      const n1 = findOrAddNode(x1, y1, 0.030).ni;
      if (n1 !== prev) insertRawEdge(prev, n1, kind, name, shield);
      return n1;
    };

    const addPolyline = (pts, kind, name, shield, segOpts = {}) => {
      if (!pts || pts.length < 2) return;
      for (let i = 1; i < pts.length; i++) {
        addSegment(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], kind, name, shield, segOpts);
      }
    };

    const pruneDisconnected = (rootIndices) => {
      const vis = new Uint8Array(nodes.length);
      const q = [];
      for (const r of rootIndices) {
        if (r >= 0 && r < nodes.length && !vis[r]) { vis[r] = 1; q.push(r); }
      }
      for (let head = 0; head < q.length; head++) {
        const u = q[head];
        for (const ei of nodes[u].edges) {
          const E = edges[ei]; if (E.dead) continue;
          const v = E.a === u ? E.b : E.a;
          if (!vis[v]) { vis[v] = 1; q.push(v); }
        }
      }
      for (const E of edges) {
        if (!E.dead && (!vis[E.a] || !vis[E.b])) E.dead = true;
      }
    };

    const toRoads = (seed, cityId) => {
      const used = new Uint8Array(edges.length);
      const deg = new Int32Array(nodes.length);
      for (let i = 0; i < edges.length; i++) {
        if (edges[i].dead) continue;
        deg[edges[i].a]++; deg[edges[i].b]++;
      }
      const out = [];
      let rid = 1;
      const pushChain = (startEi) => {
        const E0 = edges[startEi];
        used[startEi] = 1;
        const pts = [[+nodes[E0.a].x.toFixed(4), +nodes[E0.a].y.toFixed(4)], [+nodes[E0.b].x.toFixed(4), +nodes[E0.b].y.toFixed(4)]];
        let cur = E0.b;
        while (deg[cur] === 2) {
          let nextEi = -1;
          for (const ei of nodes[cur].edges) {
            if (!edges[ei].dead && !used[ei] && edges[ei].kind === E0.kind) { nextEi = ei; break; }
          }
          if (nextEi < 0) break;
          used[nextEi] = 1;
          const NE = edges[nextEi];
          cur = NE.a === cur ? NE.b : NE.a;
          pts.push([+nodes[cur].x.toFixed(4), +nodes[cur].y.toFixed(4)]);
        }
        out.push({ id: `gen_r_${seed}_${rid++}`, cityId, kind: E0.kind, name: E0.name, shield: E0.shield, pts });
      };
      for (let i = 0; i < edges.length; i++) {
        if (edges[i].dead || used[i]) continue;
        if (deg[edges[i].a] !== 2) pushChain(i);
      }
      for (let i = 0; i < edges.length; i++) {
        if (!edges[i].dead && !used[i]) pushChain(i);
      }
      /* join chains of the same street that meet end to end and carry straight on */
      const key = p => `${Math.round(p[0] * 2000)},${Math.round(p[1] * 2000)}`;
      const ends = new Map(), add = (k, r) => { let a = ends.get(k); if (!a) ends.set(k, a = []); a.push(r); };
      for (const r of out) { add(key(r.pts[0]), r); add(key(r.pts[r.pts.length - 1]), r); }
      const dirAt = (pts, atEnd) => { const a = atEnd ? pts[pts.length - 2] : pts[1], b = atEnd ? pts[pts.length - 1] : pts[0]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
      for (const r of out) {
        if (r.dead) continue;
        for (let guard = 0; guard < 400; guard++) {
          const k = key(r.pts[r.pts.length - 1]), cand = ends.get(k) || [];
          /* the same street carrying on through a joint or a crossing (not a different street that happens to meet it) */
          const same = cand.filter(c => c !== r && !c.dead && c.kind === r.kind && c.name === r.name);
          if (same.length !== 1) break;
          const o = same[0];
          const flip = key(o.pts[0]) !== k, opts = flip ? o.pts.slice().reverse() : o.pts;
          const d1 = dirAt(r.pts, true), d2 = [opts[1][0] - opts[0][0], opts[1][1] - opts[0][1]], l2 = Math.hypot(d2[0], d2[1]) || 1;
          if ((d1[0] * d2[0] + d1[1] * d2[1]) / l2 < 0.7) break;
          r.pts = r.pts.concat(opts.slice(1)); o.dead = true;
          add(key(r.pts[r.pts.length - 1]), r);
        }
      }
      for (let i = out.length - 1; i >= 0; i--) if (out[i].dead) out.splice(i, 1);
      for (const r of out) r.pts = r.pts.map(p => [+p[0].toFixed(3), +p[1].toFixed(3)]);
      return out;
    };

    /* Tidy-up: a street that runs alongside another one a few metres away (two grids meeting, a grid line next
       to a seam road) is dropped in favour of the bigger road; then short dead-end stubs left by clipping go. */
    const cleanOverlaps = () => {
      const zOf = E => (ROAD_CLASSES[E.kind] || ROAD_CLASSES.local).z;
      for (let ei = 0; ei < edges.length; ei++) {
        const E = edges[ei]; if (E.dead) continue;
        const A = nodes[E.a], B = nodes[E.b], dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy);
        if (L < 1e-6) { E.dead = true; continue; }
        const ux = dx / L, uy = dy / L, zE = zOf(E);
        for (const fi of nearbyEdges(Math.min(A.x, B.x), Math.min(A.y, B.y), Math.max(A.x, B.x), Math.max(A.y, B.y), 0.05)) {
          if (fi === ei) continue;
          const G = edges[fi]; if (G.dead || G.a === E.a && G.b === E.b) continue;
          const zG = zOf(G); if (zG < zE || (zG === zE && fi > ei)) continue;
          const C = nodes[G.a], D = nodes[G.b], gx = D.x - C.x, gy = D.y - C.y, gl = Math.hypot(gx, gy);
          if (gl < 1e-6 || Math.abs(ux * gy / gl - uy * gx / gl) > 0.26) continue;
          const d = m => Math.sqrt(segDistSq(m[0], m[1], C.x, C.y, D.x, D.y));
          if (d([(A.x + B.x) / 2, (A.y + B.y) / 2]) < 0.03 && d([A.x * 0.8 + B.x * 0.2, A.y * 0.8 + B.y * 0.2]) < 0.035 && d([A.x * 0.2 + B.x * 0.8, A.y * 0.2 + B.y * 0.8]) < 0.035) { E.dead = true; break; }
        }
      }
      for (let pass = 0; pass < 4; pass++) {
        const deg = new Int32Array(nodes.length);
        for (const E of edges) if (!E.dead) { deg[E.a]++; deg[E.b]++; }
        let n = 0;
        for (const E of edges) {
          if (E.dead || (deg[E.a] > 1 && deg[E.b] > 1)) continue;
          const A = nodes[E.a], B = nodes[E.b];
          if (Math.hypot(B.x - A.x, B.y - A.y) < 0.06 && (ROAD_CLASSES[E.kind] || ROAD_CLASSES.local).z <= 2) { E.dead = true; n++; }
        }
        if (!n) break;
      }
    };

    return { nodes, edges, findOrAddNode, addSegment, addPolyline, pruneDisconnected, toRoads, cleanOverlaps, nearbyEdges };
  }

  /* Sutherland–Hodgman clip of a convex polygon by the half-plane ax·x + ay·y <= b.
     Every vertex carries e = tag of the edge leaving it (the neighbouring seed index, or -1 for the frame). */
  function clipHalfPlane(poly, ax, ay, b, tag) {
    const out = [], n = poly.length;
    for (let k = 0; k < n; k++) {
      const P = poly[k], Q = poly[(k + 1) % n];
      const fp = ax * P.x + ay * P.y - b, fq = ax * Q.x + ay * Q.y - b;
      const pin = fp <= 0, qin = fq <= 0;
      if (pin) out.push({ x: P.x, y: P.y, e: P.e });
      if (pin !== qin) {
        const t = fp / (fp - fq);
        out.push({ x: P.x + (Q.x - P.x) * t, y: P.y + (Q.y - P.y) * t, e: pin ? tag : P.e });
      }
    }
    return out;
  }

  function generateCity(opts) {
    const preset = CITY_PRESETS[opts.preset] || CITY_PRESETS.us_metro;
    const {
      cx, cy, cityId = null,
      style = preset.style || 'grid',
      size = 'city',
      detail = 'full',
      seed = 101,
      paintTerrain = true,
      includePort = opts.includePiers !== false,
      includeStation = true,
      includeMetro = size === 'city' || size === 'metro' || size === 'megacity',
      includeAirport = false,
      irregularity = preset.irregularity ?? 0.55,
      imperfection = preset.imperfection ?? 0.50,
      density = preset.density ?? 0.72,
      sprawl = preset.sprawl ?? 0.55,
      greenery = preset.greenery ?? 0.38,
      historic = preset.historic ?? 0.25,
      industrial = preset.industrial ?? 0.40,
      sizeScale = preset.sizeScale ?? 1.0,
      windDeg = 270,
      land, sdfBil, elevL, EW, EH, W, H, rivers = [], existingRoads = [], cityName = 'City', otherCities = []
    } = opts;
    /* features from a city's written description (see CITY_PROFILES); all optional */
    const F = opts.features || {};
    /* landmarks already in the city (stations, ports...) to build around: { station:{x,y,ang}, port, ind_park, stadium, mall:[] } */
    const A = opts.anchors || {};
    void density;

    const rng = mulberry32(seed + Math.round(cx * 31 + cy * 17));
    const sizeMap = { hamlet: 0.85, town: 1.6, small: 2.8, city: 4.6, metro: 7.2, megacity: 10.5 };
    const radius = (sizeMap[size] || 4.6) * sizeScale;
    const big = size === 'city' || size === 'metro' || size === 'megacity';

    const isLand = (x, y) => x >= 1 && y >= 1 && x < W - 1 && y < H - 1 && (sdfBil ? sdfBil(x, y) > 0.30 : !!land[Math.floor(y) * W + Math.floor(x)]);
    const elevAt = (x, y) => elevL ? elevL[Math.max(0, Math.min(EH - 1, Math.floor(y * 0.5))) * EW + Math.max(0, Math.min(EW - 1, Math.floor(x * 0.5)))] : 128;
    const slopeOk = (x, y) => {
      if (!elevL) return true;
      const e0 = elevAt(x, y);
      return Math.abs(elevAt(x + 2, y) - e0) < 20 && Math.abs(elevAt(x, y + 2) - e0) < 20;
    };

    const nearRivers = [];
    for (const rv of rivers || []) {
      if (rv.kind !== 'river' || !rv.pts || rv.pts.length < 2) continue;
      if (rv.pts.some(p => Math.hypot(p[0] - cx, p[1] - cy) < radius * 1.6)) {
        nearRivers.push({ pts: rv.pts, r2: ((rv.width || 0.9) * 0.72 + 0.10) ** 2, width: rv.width || 0.9 });
      }
    }
    /* Detect primary river passing through/near the city so we can center around it, split districts, and add bridges/boats */
    let primaryRiver = null;
    {
      let bestD2 = (radius * 0.95) ** 2;
      for (const rv of nearRivers) {
        for (let i = 1; i < rv.pts.length; i++) {
          const ax = rv.pts[i - 1][0], ay = rv.pts[i - 1][1], bx = rv.pts[i][0], by = rv.pts[i][1];
          const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
          if (l2 < 1e-8) continue;
          let t = ((cx - ax) * dx + (cy - ay) * dy) / l2;
          t = Math.max(0, Math.min(1, t));
          const px = ax + dx * t, py = ay + dy * t;
          const d2 = (cx - px) ** 2 + (cy - py) ** 2;
          if (d2 < bestD2) {
            bestD2 = d2;
            const l = Math.sqrt(l2);
            const tx = dx / l, ty = dy / l;
            primaryRiver = { rv, rx: px, ry: py, tx, ty, nx: -ty, ny: tx, width: rv.width, ang: Math.atan2(ty, tx) };
          }
        }
      }
    }
    const hitsRiver = (x, y) => {
      for (let i = 0; i < nearRivers.length; i++) {
        const pts = nearRivers[i].pts, r2 = nearRivers[i].r2;
        for (let j = 1; j < pts.length; j++) if (segDistSq(x, y, pts[j - 1][0], pts[j - 1][1], pts[j][0], pts[j][1]) < r2) return true;
      }
      return false;
    };
    /* the river's direction (unit) and width nearest a point */
    const riverAt = (x, y) => {
      let best = 1e9, tx = 1, ty = 0, w = 0.9;
      for (const rv of nearRivers) for (let j = 1; j < rv.pts.length; j++) {
        const a = rv.pts[j - 1], b = rv.pts[j], d = segDistSq(x, y, a[0], a[1], b[0], b[1]);
        if (d < best) { best = d; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; tx = (b[0] - a[0]) / l; ty = (b[1] - a[1]) / l; w = rv.width; }
      }
      return { tx, ty, w };
    };
    /* Terrain-aware routing for roads and rail: a line may cross water only as a bridge (or tunnel) — a short
       span that meets a river roughly square-on, or a narrow inlet. Lengthwise runs along a river, long crossings
       and lines that end in the water are cut. Returns the dry pieces, with their allowed crossings kept in. */
    const clipWater = (pts, o = {}) => {
      const minAng = o.minAng ?? 0.85, seaSpan = o.seaSpan ?? 0.28, riverSpan = o.riverSpan ?? 2.6, step = 0.03;
      const S = [];
      for (let k = 1; k < pts.length; k++) {
        const [x0, y0] = pts[k - 1], [x1, y1] = pts[k], L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(L / step));
        for (let i = k === 1 ? 0 : 1; i <= n; i++) {
          const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n, sea = !isLand(x, y), riv = !sea && hitsRiver(x, y);
          S.push({ x, y, wet: sea || riv, sea, riv });
        }
      }
      const keep = S.map(p => !p.wet);
      for (let i = 0; i < S.length;) {
        if (!S[i].wet) { i++; continue; }
        let j = i; let sea = false, riv = false;
        while (j < S.length && S[j].wet) { sea = sea || S[j].sea; riv = riv || S[j].riv; j++; }
        /* [i, j) is a wet run; it may stay only if it is bounded by land on both sides */
        if (i > 0 && j < S.length) {
          const a = S[i - 1], b = S[j], span = Math.hypot(b.x - a.x, b.y - a.y);
          let ok = sea ? span <= seaSpan && !riv : span <= riverSpan;
          if (ok && riv) {
            const m = S[(i + j) >> 1], r = riverAt(m.x, m.y), dx = (b.x - a.x) / (span || 1), dy = (b.y - a.y) / (span || 1);
            ok = Math.abs(dx * r.ty - dy * r.tx) >= Math.sin(minAng) && span <= r.w * 1.9 + 0.45;
          }
          if (ok) for (let q = i; q < j; q++) keep[q] = true;
        }
        i = j;
      }
      const out = []; let cur = null;
      S.forEach((p, i) => {
        if (keep[i]) { if (!cur) { cur = []; out.push(cur); } cur.push([p.x, p.y]); }
        else cur = null;
      });
      /* thin the resampled points back down: keep turns and the ends of every crossing */
      return out.filter(c => c.length >= 2).map(c => {
        if (c.length <= 2) return c;
        const r = [c[0]];
        for (let i = 1; i < c.length - 1; i++) {
          const a = r[r.length - 1], b = c[i + 1], p = c[i];
          if (segDistSq(p[0], p[1], a[0], a[1], b[0], b[1]) > 0.0004 || Math.hypot(p[0] - a[0], p[1] - a[1]) > 0.6) r.push(p);
        }
        r.push(c[c.length - 1]);
        return r;
      });
    };

    /* ---------- Diverse, truly random city footprint (corridor, polycentric, organic, star, or crescent) ---------- */
    const shapeRoll = rng();
    const nArms = 2 + Math.floor(rng() * 6);
    const armAngles = [], armWeights = [], armWidths = [];
    for (let i = 0; i < nArms; i++) {
      armAngles.push((i / nArms) * Math.PI * 2 + (rng() - 0.5) * (0.9 + irregularity * 0.6));
      armWeights.push(0.45 + rng() * 0.85);
      armWidths.push(1.4 + rng() * 2.8);
    }
    const majorAxisAng = primaryRiver ? primaryRiver.ang : (rng() * Math.PI * 2);
    const stretch = primaryRiver ? (1.18 + rng() * 0.25) : shapeRoll < 0.28 ? (1.28 + rng() * 0.45) : shapeRoll < 0.58 ? (1.08 + rng() * 0.25) : 1.0;
    const lobeAng = rng() * Math.PI * 2, lobeOff = shapeRoll > 0.62 ? (0.35 + rng() * 0.35) : 0;
    const ph1 = rng() * 6.28, ph2 = rng() * 6.28, ph3 = rng() * 6.28, ph4 = rng() * 6.28;
    const greenWedge = rng() * Math.PI * 2;
    const footprintRadius = th => {
      let arm = 0;
      for (let i = 0; i < nArms; i++) {
        const d = Math.abs(Math.atan2(Math.sin(th - armAngles[i]), Math.cos(th - armAngles[i])));
        arm = Math.max(arm, armWeights[i] * Math.exp(-d * d * armWidths[i]));
      }
      const cA = Math.cos(th - majorAxisAng), sA = Math.sin(th - majorAxisAng);
      const ellip = stretch / Math.hypot(cA, sA * stretch);
      const polyLobe = lobeOff > 0 ? lobeOff * Math.max(0, Math.cos(th - lobeAng)) ** 2 : 0;
      const harm = Math.sin(th * 2 + ph1) * 0.16 + Math.cos(th * 3 + ph2) * 0.14 + Math.sin(th * 5 + ph3) * 0.09 + Math.cos(th * 7 + ph4) * 0.06;
      const wedge = greenery > 0.45 ? Math.exp(-Math.pow(Math.atan2(Math.sin(th - greenWedge), Math.cos(th - greenWedge)), 2) * 5.5) * (greenery - 0.35) * 0.55 : 0;
      const base = 0.68 + sprawl * 0.24;
      return radius * Math.max(0.36, ellip * (base + polyLobe + irregularity * (arm * 0.48 + harm) - wedge));
    };
    /* ---------- Street warp: one smooth displacement field for the whole city. Every street is bent by the same
       field, so streets stay apart and blocks keep their shape, but European and organic towns get the curving,
       irregular streets of a place that grew rather than was planned (a grid city barely bends). ---------- */
    const warpA = (style === 'european' ? 0.13 + 0.1 * irregularity : style === 'organic' ? 0.15 + 0.1 * irregularity : style === 'coastal' ? 0.07 + 0.04 * irregularity : style === 'asian' ? 0.045 : 0.02) * Math.min(1.6, Math.max(0.6, radius / 4.6));
    const wf = 1 / 2.1, wo = (seed % 977) * 0.37;
    const warpPt = (x, y) => [x + warpA * (vnoise2(x * wf + wo, y * wf - wo) * 2 - 1 + 0.5 * (vnoise2(x * wf * 2.3 - wo, y * wf * 2.3 + 3) * 2 - 1)) * 0.75,
                              y + warpA * (vnoise2(x * wf + 17 + wo, y * wf + 5) * 2 - 1 + 0.5 * (vnoise2(x * wf * 2.3 + 9, y * wf * 2.3 - wo) * 2 - 1)) * 0.75];
    const warpLine = pts => {
      if (warpA < 0.03) return pts; /* a planned grid stays straight */
      const out = [];
      for (let k = 1; k < pts.length; k++) {
        const [x0, y0] = pts[k - 1], [x1, y1] = pts[k], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.08));
        for (let i = k === 1 ? 0 : 1; i <= n; i++) out.push(warpPt(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n));
      }
      /* keep only the points the curve needs (a few metres of tolerance): fewer vertices to store and draw */
      const r = [out[0]];
      for (let i = 1; i < out.length - 1; i++) {
        const a = r[r.length - 1], b = out[i + 1], p = out[i];
        if (segDistSq(p[0], p[1], a[0], a[1], b[0], b[1]) > 0.0035 * 0.0035) r.push(p);
      }
      r.push(out[out.length - 1]);
      return r;
    };
    const euro = style === 'european' || style === 'organic';

    /* ---------- Port first: its site is fixed by the coast, and the built-up area reaches out to it ---------- */
    let port = null;
    if (includePort && sdfBil && size !== 'hamlet') {
      const pTier = big ? 'port_major' : size === 'small' ? 'ferry_term' : 'marina';
      const pa = A.port;
      const pr = pa ? generatePort({ cx: pa.x, cy: pa.y, radius, cityId, cityName, tier: pTier, sdfBil, seed, maxDist: 1.2, noSpur: true })
                    : generatePort({ cx, cy, radius, cityId, cityName, tier: pTier, sdfBil, seed, maxDist: radius * 1.35, noSpur: true });
      if (pr.infra.length && pr.reserve && pr.landPt) { port = pr; }
    }
    const portAng = port ? Math.atan2(port.landPt[1] - cy, port.landPt[0] - cx) : 0;
    const portDist = port ? Math.hypot(port.landPt[0] - cx, port.landPt[1] - cy) : 0;

    /* Neighbouring towns: this city's built-up edge (and so its fringe, which scales with it) stops short of
       the line it shares with each neighbour, weighted by size, leaving open country between them */
    const nbrs = [];
    for (const O of otherCities || []) {
      if (!O || !isFinite(O.x) || !isFinite(O.y) || (O.id != null && O.id === cityId)) continue;
      const d = Math.hypot(O.x - cx, O.y - cy);
      if (d < 0.5 || d > radius * FRINGE_OUT * 3 + 40) continue;
      const oR = Math.max(0.8, O.radius || (O.kind === 'capital' ? 4 : O.kind === 'city' ? 2.5 : 1.4));
      nbrs.push({ x: O.x, y: O.y, d, oR, reach: Math.max(oR, O.fringe ? cityReach(O) / FRINGE_OUT : oR) });
    }
    const neighbourLimit = th => {
      let lim = 1e9;
      const ux = Math.cos(th), uy = Math.sin(th);
      for (const n of nbrs) {
        const along = ((n.x - cx) * ux + (n.y - cy) * uy) / n.d;
        if (along <= 0.05) continue;
        /* share of the gap this city gets, by size; the fringe (FRINGE_OUT × the edge) must fit inside it */
        const share = radius / (radius + n.oR);
        const free = Math.max(0.4, n.d - n.reach * 0.35 - 1.2);
        const r = free * share / Math.max(along, 0.35) / (0.5 + 0.5 * FRINGE_OUT);
        if (r < lim) lim = r;
      }
      return Math.max(0.6, lim);
    };
    const NF = 72, footprintPts = [], fpR = [];
    for (let k = 0; k < NF; k++) {
      const th = (k / NF) * Math.PI * 2;
      let r = footprintRadius(th);
      if (port) {
        const d = Math.atan2(Math.sin(th - portAng), Math.cos(th - portAng));
        if (Math.abs(d) < 0.55) {
          const tgt = (portDist + 0.4) * (1 - 0.45 * (d / 0.55) ** 2);
          if (tgt > r) { r = tgt; while (r > 0.4 && !isLand(cx + Math.cos(th) * r, cy + Math.sin(th) * r)) r -= 0.05; }
        }
      }
      if (!isLand(cx + Math.cos(th) * r, cy + Math.sin(th) * r)) {
        for (let f = 0.9; f >= 0.15; f -= 0.08) {
          if (isLand(cx + Math.cos(th) * r * f, cy + Math.sin(th) * r * f)) { r *= f; break; }
        }
      }
      r = Math.min(r, neighbourLimit(th));
      fpR.push(r);
      footprintPts.push([+(cx + Math.cos(th) * r).toFixed(4), +(cy + Math.sin(th) * r).toFixed(4)]);
    }
    const fpRadiusAt = th => {
      let t = th / (Math.PI * 2); t -= Math.floor(t);
      const f = t * NF, i0 = Math.floor(f) % NF, w = f - Math.floor(f);
      return fpR[i0] * (1 - w) + fpR[(i0 + 1) % NF] * w;
    };
    const inFootprint = (x, y) => {
      const dx = x - cx, dy = y - cy;
      return Math.hypot(dx, dy) <= fpRadiusAt(Math.atan2(dy, dx)) * 0.999;
    };
    /* urban fringe (see fringeKeep): where development survives near and past the footprint edge */
    const fringe = { x: +cx.toFixed(4), y: +cy.toFixed(4), r: fpR.map(r => +r.toFixed(3)), s: (seed * 7919 + Math.round(cx * 131 + cy * 71)) >>> 0 };
    const fpE = (x, y) => fringeE(fringe, x, y);
    let fpMax = 0; for (const r of fpR) if (r > fpMax) fpMax = r;

    const extraRoads = [], parks = [], districts = [], infra = [];
    let rid = 1;

    /* reserved boxes (port, landmarks, parks): street grids stop at their edge, a ring road runs along it */
    const reserved = [];
    const inBox = (r, x, y, pad) => {
      const dx = x - r.cx, dy = y - r.cy;
      return Math.abs(dx * r.ux + dy * r.uy) <= r.hl + pad && Math.abs(-dx * r.uy + dy * r.ux) <= r.hw + pad;
    };
    const resHit = (x, y, pad = 0) => { for (const r of reserved) if (inBox(r, x, y, pad)) return true; return false; };
    const resInside = (x, y) => resHit(x, y, -2e-4);

    if (port) {
      reserved.push(port.reserve);
      parks.push(...port.parks); infra.push(...port.infra);
      for (const r of port.roads) if (r.kind === 'rail') extraRoads.push(r);
    }

    /* ---------- District seeds (river-aware: center on riverbank and split across both banks) ---------- */
    const seeds = [], subCenters = [];
    const ang0 = primaryRiver ? primaryRiver.ang : (rng() - 0.5) * (0.25 + imperfection * 0.65);
    const minSep = radius * 0.16;
    const addSeed = (sx, sy, zone, name, rotAng, weight = 1.0, force = false) => {
      if (!isLand(sx, sy) || !inFootprint(sx, sy)) return false;
      if (!force) for (const s of seeds) if (Math.hypot(s.x - sx, s.y - sy) < minSep) return false;
      seeds.push({ x: sx, y: sy, zone, name, ang: rotAng, weight });
      return true;
    };

    /* a height cap (e.g. Santa Clara's 200 m) keeps the core from becoming a skyscraper district */
    const cbdZone = !F.noFinancial && (size === 'metro' || size === 'megacity' || density > 0.78) ? 'financial' : 'cbd';
    if (primaryRiver) {
      const bankOff = primaryRiver.width * 0.70 + 0.28;
      const b1x = primaryRiver.rx + primaryRiver.nx * bankOff, b1y = primaryRiver.ry + primaryRiver.ny * bankOff;
      const b2x = primaryRiver.rx - primaryRiver.nx * bankOff, b2y = primaryRiver.ry - primaryRiver.ny * bankOff;
      if (!addSeed(b1x, b1y, cbdZone, `${cityName} Financial Core`, ang0, 1.12, true)) {
        addSeed(cx, cy, cbdZone, `${cityName} Financial Core`, ang0, 1.12, true);
      }
      /* Split opposite bank with Historic / Riverfront Midtown */
      /* a split city keeps a skyline on both banks */
      const oppZone = F.splitCore ? 'cbd' : historic > 0.15 ? 'historic' : 'midrise';
      if (addSeed(b2x, b2y, oppZone, F.splitCore ? (F.eastCoreName || `${cityName} East Bank`) : oppZone === 'historic' ? 'Old River Quarter' : 'Southbank Midtown', ang0, F.splitCore ? 1.1 : 1.0, true)) {
        subCenters.push([+b2x.toFixed(3), +b2y.toFixed(3)]);
      }
    } else {
      addSeed(cx, cy, cbdZone, `${cityName} Financial Core`, ang0, 1.12, true);
    }
    if (port && port.landPt) {
      const pa = Math.atan2(-port.seaward[0], port.seaward[1]);
      /* walk from the docks toward the centre until the seed sits on land inside the built-up area */
      const [lx, ly] = port.landPt, dl = Math.hypot(cx - lx, cy - ly) || 1;
      for (let k = 0; k < 14; k++) {
        const t = Math.min(0.85, (k * 0.12) / dl);
        if (addSeed(lx + (cx - lx) * t, ly + (cy - ly) * t, 'port', port.infra[0].kind === 'port_major' ? 'Harbourside Docks' : 'Waterfront', pa, 0.95, true)) break;
      }
    }
    if (historic > 0.15) {
      const ha = ang0 + (rng() - 0.5) * 1.5;
      addSeed(cx + Math.cos(ha) * radius * 0.26, cy + Math.sin(ha) * radius * 0.26, 'historic', 'Old Quarter', ha, 0.9);
    }
    if (includeStation) {
      /* where the station sits: central by default; on the outskirts or by the sea if the description says so */
      const sa = F.stationCoast && port ? portAng + 0.5 : ang0 + Math.PI * 0.55;
      const sr = F.stationEdge ? 0.84 : F.stationCoast && port ? Math.min(0.7, portDist / radius * 0.8) : 0.34;
      if (opts.anchors && opts.anchors.station) addSeed(opts.anchors.station.x, opts.anchors.station.y, 'transit', F.stationQuarter || 'Station Quarter', ang0, 0.9, true);
      else addSeed(cx + Math.cos(sa) * radius * sr, cy + Math.sin(sa) * radius * sr, 'transit', F.stationQuarter || 'Station Quarter', ang0, 0.9);
    }
    /* sub-centres; a polycentric city (no single downtown) gets several, spread well out */
    const nSub = F.cores || ((size === 'small') ? 1 : (size === 'city') ? 2 : (size === 'metro' || size === 'megacity') ? 3 : 0);
    const subNames = F.coreNames || ['Midtown Plaza', 'Westgate Center', 'Northpoint', 'Bayfront Hub'];
    for (let i = 0; i < nSub; i++) {
      const sa = F.cores ? ang0 + (i / nSub) * Math.PI * 2 + 0.4 + (rng() - 0.5) * 0.4 : armAngles[i % armAngles.length] + (rng() - 0.5) * 0.25;
      const sr = radius * (F.cores ? 0.5 + rng() * 0.2 : 0.44 + rng() * 0.18);
      const sx = cx + Math.cos(sa) * sr, sy = cy + Math.sin(sa) * sr;
      if (addSeed(sx, sy, 'commercial', subNames[i % subNames.length], ang0 + (rng() - 0.5) * 0.5, 0.95)) subCenters.push([+sx.toFixed(3), +sy.toFixed(3)]);
    }
    /* high-rise towers (residential and office skyscrapers on podiums with plazas), near the core and transit */
    const nHigh = F.highrise ?? (size === 'megacity' ? 3 : size === 'metro' ? 2 : size === 'city' && density > 0.7 ? 1 : 0);
    const highNames = F.highriseNames || ['Skyline Towers', 'Harbour Heights', 'Parkside Towers', 'Riverside Towers'];
    for (let i = 0; i < nHigh; i++) {
      const ha = ang0 + Math.PI * (0.25 + i * 0.83) + (rng() - 0.5) * 0.4, hr = radius * (0.3 + rng() * 0.14);
      addSeed(cx + Math.cos(ha) * hr, cy + Math.sin(ha) * hr, 'highrise', highNames[i % highNames.length], ang0 + (rng() - 0.5) * 0.3, 1.0);
    }
    if (big) {
      const ca = ang0 - Math.PI * 0.68;
      addSeed(cx + Math.cos(ca) * radius * 0.38, cy + Math.sin(ca) * radius * 0.38, 'civic', 'University & Civic', ang0 + 0.18, 0.95);
    }
    const nInd = industrial > 0.1 ? (industrial > 0.55 && radius > 3.5 ? 2 : 1) : 0;
    const indNames = ['Railside Industrial', 'Eastport Logistics'];
    for (let i = 0; i < nInd; i++) {
      const ia = ang0 + Math.PI * (0.85 + i * 0.65);
      addSeed(cx + Math.cos(ia) * radius * 0.66, cy + Math.sin(ia) * radius * 0.66, 'industrial', indNames[i % indNames.length], ang0 + i * 0.25, 1.0);
    }
    const midNames = ['Midtown', 'Westbrook', 'Eastgate', 'Northside', 'Southbank', 'Lakeside'];
    const nMid = size === 'hamlet' || size === 'town' ? 1 : size === 'small' ? 2 : size === 'city' ? 4 : 6;
    for (let i = 0; i < nMid; i++) {
      const ma = ang0 + (i / nMid) * Math.PI * 2 + 0.35 + (rng() - 0.5) * 0.3;
      const dAng = style === 'grid' && rng() > imperfection ? ang0 : ang0 + (rng() - 0.5) * imperfection * (style === 'grid' ? 0.25 : 0.7);
      const z = (i % 4 === 1 && style !== 'asian') ? 'commercial' : (style === 'asian' ? 'asian' : 'midrise');
      const md = radius * (0.36 + rng() * 0.18);
      addSeed(cx + Math.cos(ma) * md, cy + Math.sin(ma) * md, z, midNames[i % midNames.length], dAng, z === 'commercial' ? 0.95 : 1.08);
    }
    const resNames = ['Cedar Heights', 'Oakwood', 'Bayview', 'Meadowbrook', 'Riverside', 'Highland Park', 'Elmwood', 'Sunnyside', 'Fairview', 'Willowdale'];
    const nRes = size === 'hamlet' ? 1 : size === 'town' ? 3 : size === 'small' ? 4 : size === 'city' ? 7 : 10;
    for (let i = 0; i < nRes; i++) {
      const ra = (i / nRes) * Math.PI * 2 + (rng() - 0.5) * 0.4;
      const rDist = Math.min(fpRadiusAt(ra) * 0.82, radius * (0.62 + sprawl * 0.2 + (rng() - 0.5) * 0.1));
      addSeed(cx + Math.cos(ra) * rDist, cy + Math.sin(ra) * rDist, 'residential', resNames[i % resNames.length], ang0 + (rng() - 0.5) * (style === 'grid' ? 0.3 : 0.9) * (0.4 + imperfection), 0.9);
    }

    /* ---------- Exact, non-overlapping partition: power diagram clipped to the footprint ----------
       Shared borders are wiggled identically from both sides, so neighbouring districts meet exactly. */
    const BOX = Math.max(radius * 1.75, fpMax * FRINGE_OUT + 0.3); /* cells reach past the footprint: their outer parts hold the fringe */
    const Wt = seeds.map(s => (s.weight - 1) * radius * radius * 0.3);
    const cells = seeds.map((si, i) => {
      let poly = [{ x: cx - BOX, y: cy - BOX, e: -1 }, { x: cx + BOX, y: cy - BOX, e: -1 }, { x: cx + BOX, y: cy + BOX, e: -1 }, { x: cx - BOX, y: cy + BOX, e: -1 }];
      for (let j = 0; j < seeds.length && poly.length >= 3; j++) {
        if (j === i) continue;
        const sj = seeds[j];
        poly = clipHalfPlane(poly, 2 * (sj.x - si.x), 2 * (sj.y - si.y), (sj.x * sj.x + sj.y * sj.y) - (si.x * si.x + si.y * si.y) + Wt[i] - Wt[j], j);
      }
      return poly;
    });
    const wig = (A, B, i, j) => {
      const lo = Math.min(i, j), hi = Math.max(i, j), flip = i > j;
      const Pp = flip ? B : A, Qq = flip ? A : B;
      const dx = Qq.x - Pp.x, dy = Qq.y - Pp.y, len = Math.hypot(dx, dy);
      const out = [[Pp.x, Pp.y]];
      if (len > 1e-6) {
        const n = Math.max(2, Math.min(28, Math.round(len / 0.09)));
        const nx = -dy / len, ny = dx / len;
        const ph1 = hash2(lo * 131 + seed, hi * 977 + 7) * 6.283, ph2 = hash2(hi * 31 + seed, lo * 17 + 3) * 6.283;
        const amp = Math.min(len * 0.09, radius * 0.035, 0.16) * (0.45 + irregularity * 0.8);
        for (let k = 1; k < n; k++) {
          const t = k / n, tap = Math.sin(Math.PI * t);
          const o = amp * tap * (Math.sin(t * Math.PI * 2 + ph1) * 0.65 + Math.sin(t * Math.PI * 5 + ph2) * 0.35);
          out.push([Pp.x + dx * t + nx * o, Pp.y + dy * t + ny * o]);
        }
      }
      out.push([Qq.x, Qq.y]);
      if (flip) out.reverse();
      return out;
    };
    const lin = (A, B) => {
      const n = Math.max(1, Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) / 0.1)), out = [];
      for (let k = 0; k <= n; k++) out.push([A.x + (B.x - A.x) * k / n, A.y + (B.y - A.y) * k / n]);
      return out;
    };
    const clampPt = ([x, y]) => {
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
      if (d < 1e-9) return [x, y];
      const R = fpRadiusAt(Math.atan2(dy, dx));
      return d > R ? [cx + dx / d * R, cy + dy / d * R] : [x, y];
    };
    const seams = [], kept = new Set();
    cells.forEach((poly, i) => {
      if (poly.length < 3) return;
      const raw = [];
      for (let k = 0; k < poly.length; k++) {
        const A = poly[k], B = poly[(k + 1) % poly.length];
        const seg = A.e >= 0 ? wig(A, B, i, A.e) : lin(A, B);
        if (A.e > i) seams.push({ i, j: A.e, pts: seg });
        for (let q = 0; q < seg.length - 1; q++) raw.push(seg[q]);
      }
      const pts = [];
      for (const p of raw) {
        const c = clampPt(p), l = pts[pts.length - 1];
        if (!l || Math.hypot(l[0] - c[0], l[1] - c[1]) > 0.003) pts.push(c);
      }
      if (pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 0.003) pts.pop();
      if (pts.length < 3 || polyArea(pts) < 0.03) return;
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
      let tot = 0, ln = 0;
      for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) {
        const x = x0 + (x1 - x0) * (a + 0.5) / 9, y = y0 + (y1 - y0) * (b + 0.5) / 9;
        if (!pointInPoly(x, y, pts)) continue;
        tot++; if (isLand(x, y)) ln++;
      }
      if (!tot || ln / tot < 0.35) return; /* mostly sea: no district (its name would float offshore) */
      kept.add(i);
      districts.push({
        id: `dist_${seed}_${cityId || 'c'}_${i}`, cityId, name: seeds[i].name, zone: seeds[i].zone, style: seeds[i].zone,
        ang: seeds[i].ang, ground: true, _lm: 0, _ci: i,
        pts: pts.map(p => [+p[0].toFixed(4), +p[1].toFixed(4)])
      });
    });

    /* ---------- Connected street network on a planar graph ---------- */
    const graph = createRoadGraph();
    const mkName = (kind, i) => {
      if (kind === 'highway') return `${cityName} Beltway`;
      if (style === 'european') return EU_NAMES[i % EU_NAMES.length];
      return `${STREET_NAMES_A[Math.floor(rng() * STREET_NAMES_A.length)]} ${STREET_NAMES_B[Math.floor(rng() * STREET_NAMES_B.length)]}`;
    };
    const predStreet = (x, y) => isLand(x, y) && inFootprint(x, y) && !hitsRiver(x, y) && slopeOk(x, y) && !resInside(x, y);
    const predMajor = (x, y) => isLand(x, y) && !resInside(x, y);
    /* streets that thin out toward the edge and carry on, patchily, past it */
    const predGrow = (x, y) => { const e = fpE(x, y); return e < FRINGE_OUT && fringeKeep(x, y, e, fringe.s) && isLand(x, y) && !hitsRiver(x, y) && slopeOk(x, y) && !resInside(x, y); };
    /* only the part past the footprint (inside it, the district polygon clip already applies) */
    const predFringe = (x, y) => { const e = fpE(x, y); return e > 0.995 && e < FRINGE_OUT && fringeKeep(x, y, e, fringe.s) && isLand(x, y) && !hitsRiver(x, y) && slopeOk(x, y) && !resInside(x, y); };
    /* add a polyline, clipped to a polygon (its district) and to where pred holds; transitions are exact */
    const addClipped = (pts, kind, name, poly, pred, shield = '', segOpts = {}) => {
      const nm = name || mkName(kind, rid++);
      for (let k = 1; k < pts.length; k++) {
        const x0 = pts[k - 1][0], y0 = pts[k - 1][1], x1 = pts[k][0], y1 = pts[k][1];
        const ivs = poly ? segInsideIntervals(x0, y0, x1, y1, poly) : [[0, 1]];
        for (const [ta, tb] of ivs) {
          const ax = x0 + (x1 - x0) * ta, ay = y0 + (y1 - y0) * ta, bx = x0 + (x1 - x0) * tb, by = y0 + (y1 - y0) * tb;
          for (const pc of splitByPred(ax, ay, bx, by, pred)) graph.addSegment(pc[0], pc[1], pc[2], pc[3], kind, nm, shield, segOpts);
        }
      }
    };

    const rootNodes = [];

    /* Backbone geometry first (also used to keep landmarks off the main roads).
       Real towns aren't wheels of spokes meeting at one point: the main roads are a loose lattice of through routes
       (a high street through the centre, cross routes a block or two off it), bent by terrain and history, with the
       old country roads coming in from outside and ending where they meet that lattice or a ring road. */
    const backbone = [];
    const artSp = size === 'hamlet' ? radius * 0.9 : size === 'town' ? Math.max(0.55, radius * 0.48) : Math.max(0.75, radius * (big ? 0.30 : 0.38));
    const latticeSkew = style === 'grid' ? (rng() - 0.5) * 0.08 : (rng() - 0.5) * (0.35 + irregularity * 0.55);
    const famAngs = [ang0 + (rng() - 0.5) * 0.06, ang0 + Math.PI / 2 + latticeSkew];
    /* phase: the high street runs close to the centre; the cross routes don't all meet it at the same spot */
    const famPhase = [(rng() - 0.5) * 0.25, 0.5 + (rng() - 0.5) * 0.3];
    const latticeEdge = 1.18; /* through routes stop a little past the built-up edge (approach roads carry on) */
    const bendAmp = artSp * (style === 'grid' ? 0.05 : 0.10 + irregularity * 0.16);
    famAngs.forEach((fa, fi) => {
      const ux = Math.cos(fa), uy = Math.sin(fa), nx = -uy, ny = ux;
      const reachR = fpMax * latticeEdge + artSp;
      const nL = Math.ceil(reachR / artSp) + 1;
      for (let i = -nL; i <= nL; i++) {
        const off = (i + famPhase[fi]) * artSp;
        if (Math.abs(off) > reachR) continue;
        /* long, gentle bends (a few kilometres), not a wiggle every block */
        const ph = rng() * 6.283, ph2 = rng() * 6.283, fq = 0.22 + rng() * 0.18;
        /* where along its length this route starts and stops: not every one crosses the whole town */
        const cut0 = rng() < 0.3 * irregularity ? (rng() * 0.45) * reachR : 0, cut1 = rng() < 0.3 * irregularity ? (rng() * 0.45) * reachR : 0;
        const pts = [];
        /* European through-routes also drift in heading along their length, so they wander between the quarters */
        const drift = euro ? (rng() - 0.5) * 0.5 : 0;
        for (let t = -reachR + cut0; t <= reachR - cut1 + 1e-6; t += 0.18) {
          const b = bendAmp * (Math.sin(t / artSp * fq * 2.1 + ph) * 0.7 + Math.sin(t / artSp * fq * 4.7 + ph2) * 0.3) + drift * t * t / Math.max(1, reachR) * 0.5;
          const x = cx + nx * (off + b) + ux * t, y = cy + ny * (off + b) + uy * t;
          pts.push(warpPt(x, y));
        }
        if (pts.length < 2) continue;
        const main = fi === 0 && i === 0;
        backbone.push({ pts, kind: 'arterial', name: main ? (F.mainStreet || (style === 'european' ? 'Grand Rue' : style === 'asian' ? 'Chuo-dori' : 'Main Street')) : mkName('arterial', fi * 100 + i + 50), shield: '', lattice: true });
      }
    });
    if (F.freewayGrid) {
      const fs = F.freewayGrid, reachR = fpMax * 1.25;
      famAngs.forEach((fa, fi) => {
        const ux = Math.cos(fa), uy = Math.sin(fa), nx = -uy, ny = ux, nL = Math.ceil(reachR / fs);
        for (let i = -nL; i <= nL; i++) {
          const off = (i + 0.5) * fs + (rng() - 0.5) * fs * 0.2; if (Math.abs(off) > reachR) continue;
          const pts = [], ph = rng() * 6.28;
          for (let t = -reachR; t <= reachR + 1e-6; t += 0.25) { const b = Math.sin(t / fs * 0.7 + ph) * fs * 0.08; pts.push([cx + nx * (off + b) + ux * t, cy + ny * (off + b) + uy * t]); }
          backbone.push({ pts, kind: 'highway', name: `${F.freewayPrefix || cityName} ${fi ? 'Crosstown' : 'Freeway'} ${i + nL + 1}`, shield: `${F.freewayShield || 'M'}-${fi * 10 + i + nL + 1}`, lattice: true });
        }
      });
    }
    /* approach roads: the old routes in from the countryside, aimed at the town but ending on the outermost ring
       or lattice road they reach, never all at the same point */
    const nApp = size === 'hamlet' ? 2 : size === 'town' ? 3 : big ? 6 : 4;
    const appAngles = [];
    for (let i = 0; i < nApp; i++) appAngles.push(armAngles[i % armAngles.length] + (i >= armAngles.length ? Math.PI / nApp : 0) + (rng() - 0.5) * 0.3);
    appAngles.forEach((th, aIdx) => {
      const R0 = fpRadiusAt(th), pts = [];
      /* from far out to about half way in; the street lattice takes over from there */
      const aim = (rng() - 0.5) * artSp * 1.2; /* lateral miss: it heads for the town, not its exact centre */
      const tx = cx - Math.sin(th) * aim, ty = cy + Math.cos(th) * aim;
      const ox = cx + Math.cos(th) * R0 * FRINGE_OUT * 1.05, oy = cy + Math.sin(th) * R0 * FRINGE_OUT * 1.05;
      const ph = rng() * 6.283, L = Math.hypot(tx - ox, ty - oy), stop = 0.45 + rng() * 0.15;
      for (let k = 0; k <= 24; k++) {
        const f = (k / 24) * stop, wob = Math.sin(f * Math.PI * 2.2 + ph) * L * 0.035 * (0.5 + irregularity);
        const x = ox + (tx - ox) * f, y = oy + (ty - oy) * f, nx = -(ty - oy) / L, ny = (tx - ox) / L;
        pts.push([x + nx * wob, y + ny * wob]);
      }
      backbone.push({ pts, kind: 'arterial', name: mkName('arterial', 300 + aIdx), shield: '', approach: true });
    });
    const ringFracs = size === 'hamlet' || size === 'town' || size === 'small' ? [] : size === 'city' ? [0.34, 0.88] : [0.30, 0.60, 0.88];
    ringFracs.forEach((frac, rf) => {
      const isBeltway = rf === ringFracs.length - 1 && big;
      const rPts = fpR.map((r, k) => { const th = (k / NF) * Math.PI * 2; return [cx + Math.cos(th) * r * frac, cy + Math.sin(th) * r * frac]; });
      rPts.push(rPts[0]);
      backbone.push({ pts: rPts, kind: isBeltway ? 'highway' : 'arterial', name: isBeltway ? `${cityName} Beltway` : `${cityName} Ring Rd`, shield: isBeltway ? `V-${Math.floor(rng() * 90 + 10)}` : '', ring: frac });
    });
    const quays = [];
    for (const rv of nearRivers) {
      const off = rv.width * 0.65 + 0.16;
      for (const side of [-1, 1]) {
        const qPts = [];
        for (let i = 0; i < rv.pts.length; i++) {
          const p = rv.pts[i], a = rv.pts[Math.max(0, i - 1)], b = rv.pts[Math.min(rv.pts.length - 1, i + 1)];
          const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
          const qx = p[0] + (-dy / l) * off * side, qy = p[1] + (dx / l) * off * side;
          if (Math.hypot(qx - cx, qy - cy) < radius * 1.1) qPts.push([qx, qy]);
        }
        if (qPts.length >= 2) quays.push(qPts);
      }
    }
    const seamLines = seams.filter(s => kept.has(s.i) && kept.has(s.j));

    /* spatial hash of every planned road line, for landmark clearance tests */
    const LH = 0.25, lineHash = new Map();
    const hashLine = pts => {
      for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1], b = pts[k];
        const gx0 = Math.floor((Math.min(a[0], b[0]) - 0.05) / LH), gx1 = Math.floor((Math.max(a[0], b[0]) + 0.05) / LH);
        const gy0 = Math.floor((Math.min(a[1], b[1]) - 0.05) / LH), gy1 = Math.floor((Math.max(a[1], b[1]) + 0.05) / LH);
        for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
          const key = gx * 65536 + gy;
          let arr = lineHash.get(key);
          if (!arr) { arr = []; lineHash.set(key, arr); }
          arr.push([a[0], a[1], b[0], b[1]]);
        }
      }
    };
    for (const b of backbone) hashLine(b.pts);
    for (const s of seamLines) hashLine(s.pts);
    for (const q of quays) hashLine(q);
    const nearLine = (x, y, m) => {
      const arr = lineHash.get(Math.floor(x / LH) * 65536 + Math.floor(y / LH));
      if (!arr) return false;
      for (const s of arr) if (segDistSq(x, y, s[0], s[1], s[2], s[3]) < m * m) return true;
      return false;
    };

    /* ---------- Landmarks: each gets its own clear site inside one district ---------- */
    const fits = box => {
      for (let a = -1; a <= 1.0001; a += 0.25) for (let b = -1; b <= 1.0001; b += 0.5) {
        const x = box.cx + box.ux * box.hl * a - box.uy * box.hw * b, y = box.cy + box.uy * box.hl * a + box.ux * box.hw * b;
        if (!isLand(x, y) || !inFootprint(x, y) || hitsRiver(x, y) || resHit(x, y, 0.025) || nearLine(x, y, 0.03) || !slopeOk(x, y)) return false;
      }
      return true;
    };
    const boxOf = (res, ox, oy, rot, pad) => {
      const ux = Math.cos(rot), uy = Math.sin(rot);
      let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      const acc = p => { const dx = p[0] - ox, dy = p[1] - oy, a = dx * ux + dy * uy, b = -dx * uy + dy * ux; if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b; };
      for (const P of res.parks || []) for (const p of P.pts) acc(p);
      for (const R of res.roads || []) for (const p of R.pts) acc(p);
      const am = (a0 + a1) / 2, bm = (b0 + b1) / 2;
      return { cx: ox + ux * am - uy * bm, cy: oy + uy * am + ux * bm, ux, uy, hl: (a1 - a0) / 2 + pad, hw: (b1 - b0) / 2 + pad };
    };
    const centroid = pts => { let x = 0, y = 0; for (const p of pts) { x += p[0]; y += p[1]; } return [x / pts.length, y / pts.length]; };
    const landmarks = [];
    let grpN = 0;
    const tagGroup = (res, tag, rot) => {
      const g = `${cityId || 'c'}:${tag}:${grpN++}`;
      for (const P of res.parks || []) P.group = g;
      for (const I of res.infra || []) { I.group = g; I.ang = +(rot || 0).toFixed(4); }
      for (const R of res.roads || []) if (R.kind) R.group = g;
      for (const D of res.districts || []) D.group = g;
      return g;
    };
    const placeLandmark = (zones, make, ringKind = 'collector', pad = 0.01, lo = {}) => {
      /* a landmark that is already there (kept from the last build, or moved by hand) is built where it is, and
         the city is laid out around it */
      if (lo.anchor) {
        const x = lo.anchor.x, y = lo.anchor.y, rot = lo.anchor.ang ?? (lo.rots ? lo.rots[0] : 0);
        const res = make(x, y, rot), box = boxOf(res, x, y, rot, pad);
        reserved.push(box);
        const lm = { res, box, ringKind };
        landmarks.push(lm); tagGroup(res, lo.tag || 'lm', rot);
        parks.push(...(res.parks || [])); infra.push(...(res.infra || []));
        for (const R of res.roads || []) if (R.kind === 'rail' || R.kind === 'metro') extraRoads.push(R);
        return lm;
      }
      const cands = [];
      zones.forEach((z, zi) => { for (const D of districts) if (D.zone === z) cands.push({ D, zi }); });
      cands.sort((a, b) => (a.D._lm - b.D._lm) || (a.zi - b.zi));
      for (const { D } of cands) {
        const c = centroid(D.pts);
        for (const r of [0, 0.1, 0.2, 0.32, 0.45, 0.6, 0.8]) {
          const nA = r === 0 ? 1 : 8, a0 = rng() * 6.283;
          for (let k = 0; k < nA; k++) {
            const x = c[0] + Math.cos(a0 + (k / nA) * 6.283) * r, y = c[1] + Math.sin(a0 + (k / nA) * 6.283) * r;
            if (!pointInPoly(x, y, D.pts)) continue;
            for (const rot of lo.rots || [D.ang || 0, (D.ang || 0) + Math.PI / 2]) {
              const res = make(x, y, rot);
              const box = boxOf(res, x, y, rot, pad);
              if (!fits(box)) continue;
              reserved.push(box); D._lm++;
              const lm = { res, box, ringKind };
              landmarks.push(lm); tagGroup(res, lo.tag || 'lm', rot);
              parks.push(...(res.parks || []));
              infra.push(...(res.infra || []));
              for (const R of res.roads || []) if (R.kind === 'rail' || R.kind === 'metro') extraRoads.push(R);
              return lm;
            }
          }
        }
      }
      return null;
    };
    const rectPark = (name, hl, hw) => (x, y, rot) => ({
      parks: [{ id: `gen_pk_${seed}_${rid++}`, cityId, kind: 'park', name, pts: mkRectPts(x, y, Math.cos(rot), Math.sin(rot), -Math.sin(rot), Math.cos(rot), hl, hw) }]
    });

    /* A grand circular plaza at the heart (Santa Clara's Grand Rotunda): a round paved square ringed by a road,
       with smaller rotundas along the main street either side of it */
    const rotundas = [];
    if (F.rotunda) {
      const core = districts.find(D => D.zone === cbdZone || D.zone === 'cbd') || null;
      const [rx, ry] = core ? centroid(core.pts) : [cx, cy];
      const mk = (x, y, r, name, big) => {
        if (!isLand(x, y) || hitsRiver(x, y)) return;
        const ring = [];
        for (let k = 0; k <= 36; k++) { const th = k / 36 * Math.PI * 2; ring.push([x + Math.cos(th) * r, y + Math.sin(th) * r]); }
        const plaza = ring.slice(0, 36).map(([px, py]) => [+(x + (px - x) * 0.82).toFixed(4), +(y + (py - y) * 0.82).toFixed(4)]);
        parks.push({ id: `rot_${seed}_${rid++}`, cityId, kind: 'plaza', name, pts: plaza });
        reserved.push({ cx: x, cy: y, ux: 1, uy: 0, hl: r * 0.9, hw: r * 0.9 });
        rotundas.push({ ring, name, big });
      };
      mk(rx, ry, 0.15, F.rotundaName || `${cityName} Rotunda`, true);
      const ux = Math.cos(famAngs[0]), uy = Math.sin(famAngs[0]);
      for (const d of [-0.75, 0.75, -1.5, 1.5]) mk(rx + ux * d, ry + uy * d, 0.055, `${F.rotundaName || cityName} ${d < 0 ? 'West' : 'East'} Circle`, false);
    }

    let station = null;
    if (includeStation && size !== 'hamlet') {
      let toward = ang0;
      { let bd = 1e9; for (const n of nbrs) if (n.d < bd) { bd = n.d; toward = Math.atan2(n.y - cy, n.x - cx); } }
      station = placeLandmark(['transit', 'midrise', 'commercial', 'cbd'], (x, y, rot) =>
        generateTrainStation({ cx: x, cy: y, cityId, cityName, tier: size === 'town' ? 'local' : 'main', angle: rot, seed }), 'collector', 0.01,
        { anchor: A.station, tag: 'station', rots: [toward, toward + Math.PI / 2, ang0, ang0 + Math.PI / 2] });
    }
    if (industrial > 0.25 && size !== 'hamlet' && size !== 'town') {
      placeLandmark(['industrial', 'transit', 'port'], (x, y, rot) => {
        const ip = generateIndustrialPark({ cx: x, cy: y, cityId, cityName, angle: rot, seed });
        return { parks: ip.parks, infra: ip.infra, roads: [] };
      }, 'collector', 0.01, { anchor: A.ind_park, tag: 'ind' });
    }
    if (big) {
      placeLandmark(['civic', 'midrise', 'commercial', 'residential'], (x, y, rot) => {
        const sd = generateStadium({ cx: x, cy: y, cityId, cityName, angle: rot, seed });
        return { parks: sd.parks, infra: sd.infra, roads: sd.roads.map(r => ({ pts: r.pts })) };
      }, 'collector', 0.01, { anchor: A.stadium, tag: 'stadium' });
    }
    if (size !== 'hamlet' && size !== 'town') {
      const nMalls = (size === 'metro' || size === 'megacity') ? 2 : 1;
      for (let m = 0; m < nMalls; m++) {
        placeLandmark(['commercial', 'midrise', 'residential'], (x, y, rot) => {
          const ml = generateMall({ cx: x, cy: y, cityId, cityName, angle: rot, seed: seed + m * 17 });
          return { parks: ml.parks, infra: ml.infra, roads: ml.roads.map(r => ({ pts: r.pts })) };
        }, 'collector', 0.01, { anchor: (A.mall || [])[m], tag: 'mall' });
      }
    }
    const cpHL = Math.min(0.55, radius * 0.095 * (0.65 + greenery));
    placeLandmark(['cbd', 'historic', 'midrise', 'civic'], (x, y, rot) =>
      generatePark({ cx: x, cy: y, type: 'city_park', size: big ? 'large' : 'medium', angle: rot, cityId, cityName, name: `${cityName} Central Park`, hl: cpHL, hw: cpHL * 0.68, seed: seed + 11 }), 'local');

    /* Larger signature parks (Botanical Gardens, Sports Complex, Nature Reserve) */
    if (big || greenery > 0.45) {
      placeLandmark(['civic', 'historic', 'midrise', 'residential'], (x, y, rot) =>
        generatePark({ cx: x, cy: y, type: 'botanical', size: big ? 'large' : 'medium', angle: rot, cityId, cityName, name: `${cityName} Botanical Gardens`, seed: seed + 23 }), 'local');
    }
    if (big) {
      placeLandmark(['residential', 'civic', 'midrise'], (x, y, rot) =>
        generatePark({ cx: x, cy: y, type: 'sports_complex', size: 'medium', angle: rot, cityId, cityName, name: `${cityName} Athletic Complex`, seed: seed + 37 }), 'local');
    }
    if (size !== 'hamlet' && greenery >= 0.30) {
      placeLandmark(['residential', 'historic', 'civic'], (x, y, rot) =>
        generatePark({ cx: x, cy: y, type: 'nature_reserve', size: big ? 'large' : 'medium', angle: rot, cityId, cityName, name: `${cityName} Nature Reserve`, seed: seed + 53 }), 'local');
    }

    /* Medium neighborhood parks */
    const nParks = size === 'hamlet' ? 0 : Math.max(2, Math.round(2 + greenery * 5));
    const medTypes = ['playground', 'sports', 'garden', 'city_park'];
    for (let p = 0; p < nParks; p++) {
      const pType = medTypes[p % medTypes.length];
      placeLandmark(['residential', 'civic', 'midrise', 'historic', 'asian'], (x, y, rot) =>
        generatePark({ cx: x, cy: y, type: pType, size: 'small', angle: rot, cityId, cityName, name: `${cityName} ${pType === 'sports' ? 'Rec Field' : pType === 'garden' ? 'Gardens' : 'Park'} ${p + 1}`, seed: seed + 101 + p * 19 }), 'local');
    }

    /* Smaller intra-city pocket parks & civic plazas inside dense districts */
    const nPocket = size === 'hamlet' ? 1 : size === 'town' ? 3 : big ? Math.round(6 + greenery * 6) : 4;
    for (let p = 0; p < nPocket; p++) {
      const pType = p % 3 === 0 ? 'plaza' : p % 3 === 1 ? 'pocket' : 'garden';
      placeLandmark(['cbd', 'financial', 'historic', 'midrise', 'commercial', 'asian', 'residential'], (x, y, rot) =>
        generatePark({ cx: x, cy: y, type: pType, size: 'small', angle: rot, cityId, cityName, name: `${pType === 'plaza' ? 'Civic Square' : 'Pocket Park'} ${p + 1}`, seed: seed + 307 + p * 29 }), 'local', 0.004);
    }

    if (port) tagGroup({ parks: port.parks, infra: port.infra, roads: port.roads }, 'port', 0);

    /* River bridges, riverfront parks, river boats, and integrated river port/harbour */
    const bridges = [];
    if (primaryRiver) {
      /* the river resampled every ~70 m, so crossings and landings can go anywhere along it, not just at its vertices */
      const rv0 = primaryRiver.rv, dense = [rv0.pts[0]];
      for (let i = 1; i < rv0.pts.length; i++) {
        const [x0, y0] = rv0.pts[i - 1], [x1, y1] = rv0.pts[i], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.1));
        for (let k = 1; k <= n; k++) dense.push([x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n]);
      }
      /* a little smoothing so each crossing is square to the river's real course, not to one kink of it */
      const rv = { ...rv0, pts: dense.map((p, i) => { let sx = 0, sy = 0, n = 0; for (let k = Math.max(0, i - 6); k <= Math.min(dense.length - 1, i + 6); k++) { sx += dense[k][0]; sy += dense[k][1]; n++; } return i === 0 || i === dense.length - 1 ? p : [sx / n, sy / n]; }) };
      const inPts = [];
      for (let i = 0; i < rv.pts.length; i++) {
        const p = rv.pts[i];
        if (F.bridgeSpacing ? inFootprint(p[0], p[1]) && fpE(p[0], p[1]) < 0.95 : Math.hypot(p[0] - cx, p[1] - cy) < radius * 0.92) inPts.push(i);
      }
      /* how many crossings: from the description (e.g. a city of drawbridges), else by size */
      let inLen = 0; for (let k = 1; k < inPts.length; k++) inLen += Math.hypot(rv.pts[inPts[k]][0] - rv.pts[inPts[k - 1]][0], rv.pts[inPts[k]][1] - rv.pts[inPts[k - 1]][1]);
      const nBr = F.bridgeSpacing ? Math.max(2, Math.min(40, Math.round(inLen / F.bridgeSpacing))) : size === 'hamlet' ? 1 : size === 'town' ? 2 : big ? 4 : 3;
      const brOff = rv.width * 0.72 + 0.24;
      for (let b = 0; b < nBr && inPts.length; b++) {
        const idx = inPts[Math.min(inPts.length - 1, Math.floor(((b + 0.5) / nBr) * inPts.length))];
        const p = rv.pts[idx], a = rv.pts[Math.max(0, idx - 3)], q = rv.pts[Math.min(rv.pts.length - 1, idx + 3)];
        const dx = q[0] - a[0], dy = q[1] - a[1], l = Math.hypot(dx, dy) || 1;
        const nx = -dy / l, ny = dx / l;
        const p0 = [p[0] - nx * brOff, p[1] - ny * brOff], p1 = [p[0] + nx * brOff, p[1] + ny * brOff];
        if (isLand(p0[0], p0[1]) && isLand(p1[0], p1[1])) {
          const bn = F.bridgeNames && F.bridgeNames[b] ? F.bridgeNames[b] : `${cityName} ${F.bridgeWord || 'River Bridge'} ${b + 1}`;
          bridges.push({ pts: [p0, p1], kind: b % 3 === 0 ? 'arterial' : 'collector', name: bn });
        }
      }
      /* Riverfront parks, piers, boats, and river harbour */
      const bankStep = Math.max(1, Math.floor(inPts.length / 4));
      for (let k = 0; k < inPts.length; k += bankStep) {
        const idx = inPts[k], p = rv.pts[idx], a = rv.pts[Math.max(0, idx - 1)], q = rv.pts[Math.min(rv.pts.length - 1, idx + 1)];
        const dx = q[0] - a[0], dy = q[1] - a[1], l = Math.hypot(dx, dy) || 1;
        const tx = dx / l, ty = dy / l, nx = -ty, ny = tx, ang = Math.atan2(ty, tx);
        const side = (k / bankStep) % 2 === 0 ? 1 : -1;
        const bx = p[0] + nx * side * (rv.width * 0.52 + 0.08), by = p[1] + ny * side * (rv.width * 0.52 + 0.08);
        if (isLand(bx, by) && !resHit(bx, by, 0.02)) {
          const wf = generatePark({ cx: bx, cy: by, type: 'waterfront', size: big ? 'medium' : 'small', angle: ang, cityId, cityName, name: `${cityName} Riverwalk`, seed: seed + 503 + k });
          parks.push(...wf.parks);
          reserved.push({ cx: bx, cy: by, ux: tx, uy: ty, hl: 0.16, hw: 0.06 });
        }
        /* Boats / barges / ferries in the river channel */
        const boatKind = k === 0 && big ? 'ship_ferry' : (k % 2 === 0 ? 'boat' : 'ship_cargo');
        const bLen = boatKind === 'boat' ? 0.024 : 0.055, bWid = boatKind === 'boat' ? 0.010 : 0.018;
        parks.push({ id: `rv_bt_${seed}_${rid++}`, cityId, kind: boatKind, name: boatKind === 'ship_ferry' ? 'River Ferry' : boatKind === 'ship_cargo' ? 'River Barge' : 'River Boat', pts: mkRectPts(p[0], p[1], tx, ty, nx, ny, bLen, bWid) });
      }
      /* River Pier / Marina or River Harbour */
      if (inPts.length && size !== 'hamlet') {
        const midIdx = inPts[Math.floor(inPts.length * 0.72)];
        const p = rv.pts[midIdx], a = rv.pts[Math.max(0, midIdx - 1)], q = rv.pts[Math.min(rv.pts.length - 1, midIdx + 1)];
        const dx = q[0] - a[0], dy = q[1] - a[1], l = Math.hypot(dx, dy) || 1;
        const tx = dx / l, ty = dy / l, nx = -ty, ny = tx;
        const px = p[0] + nx * (rv.width * 0.45), py = p[1] + ny * (rv.width * 0.45);
        parks.push({ id: `rv_pr_${seed}_${rid++}`, cityId, kind: 'pier', name: `${cityName} River Quay`, pts: mkRectPts(px, py, tx, ty, nx, ny, 0.14, 0.025) });
        if (includePort && !port && (big || rv.width >= 0.75)) {
          const hx = p[0] + nx * (rv.width * 0.65 + 0.12), hy = p[1] + ny * (rv.width * 0.65 + 0.12);
          if (isLand(hx, hy)) {
            parks.push({ id: `rv_wh_${seed}_${rid++}`, cityId, kind: 'warehouse', name: 'River Terminal Warehouse', pts: mkRectPts(hx, hy, tx, ty, nx, ny, 0.08, 0.035) });
            infra.push({ id: `inf_rvp_${seed}_${rid++}`, cityId, kind: 'ferry_term', name: `${cityName} River Port`, x: +px.toFixed(3), y: +py.toFixed(3) });
          }
        } else {
          infra.push({ id: `inf_rvm_${seed}_${rid++}`, cityId, kind: 'marina', name: `${cityName} River Landing`, x: +px.toFixed(3), y: +py.toFixed(3) });
        }
      }
    }

    /* ---------- Streets: backbone → seams → landmark rings → district grids → connectors ---------- */
    /* lattice routes stay in and just past the built-up area */
    for (const b of backbone) {
      if (b.approach) continue;
      const lim = b.lattice ? latticeEdge : 9;
      for (const piece of clipWater(b.pts)) addClipped(piece, b.kind, b.name, null, (x, y) => !resInside(x, y) && fpE(x, y) < lim, b.shield);
    }
    /* approach roads run in from the countryside and end at the first road they meet once inside the town */
    for (const b0 of backbone) {
      if (!b0.approach) continue;
      const piece = clipWater(b0.pts)[0]; if (!piece) continue;
      const b = { ...b0, pts: piece };
      for (let k = 1; k < b.pts.length; k++) {
        const [x0, y0] = b.pts[k - 1], [x1, y1] = b.pts[k];
        if (resInside(x0, y0) || resInside(x1, y1)) continue;
        const inside = fpE(x0, y0) < 1.0;
        const n = graph.addSegment(x0, y0, x1, y1, b.kind, b.name, b.shield, { stopAtFirstHit: inside });
        if (inside && n != null) { const N0 = graph.nodes[n]; if (Math.hypot(N0.x - x1, N0.y - y1) > 0.012) break; }
      }
    }
    rootNodes.push(graph.findOrAddNode(cx, cy, artSp * 0.75).ni);
    for (const br of bridges) {
      /* a bridge runs straight across and lands on the bank streets: carry it a little inland at both ends */
      const [p0, p1] = br.pts, dx = p1[0] - p0[0], dy = p1[1] - p0[1], l = Math.hypot(dx, dy) || 1, e = 0.22;
      br.pts = [[p0[0] - dx / l * e, p0[1] - dy / l * e], p0, p1, [p1[0] + dx / l * e, p1[1] + dy / l * e]];
      graph.addPolyline(br.pts, br.kind, br.name, '');
      rootNodes.push(graph.findOrAddNode(br.pts[0][0], br.pts[0][1], 0.04).ni);
      rootNodes.push(graph.findOrAddNode(br.pts[1][0], br.pts[1][1], 0.04).ni);
    }
    for (const q of quays) {
      addClipped(q, 'collector', `${cityName} River Quay`, null, predStreet);
      rootNodes.push(graph.findOrAddNode(q[0][0], q[0][1], 0.05).ni);
    }
    if (port && port.blvd) addClipped(port.blvd, 'arterial', `${cityName} Harbour Blvd`, null, (x, y) => isLand(x, y));
    for (const s of seamLines) addClipped(s.pts, 'collector', null, null, predGrow);
    const ringPts = b => [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([a, c]) => [b.cx + b.ux * b.hl * a - b.uy * b.hw * c, b.cy + b.uy * b.hl * a + b.ux * b.hw * c]);
    for (const lm of landmarks) addClipped(ringPts(lm.box), lm.ringKind, lm.ringKind === 'local' ? 'Park Dr' : null, null, (x, y) => isLand(x, y));
    for (const r of rotundas) {
      addClipped(r.ring, r.big ? 'arterial' : 'collector', r.name, null, (x, y) => isLand(x, y));
      /* avenues leave the grand rotunda on the lattice's axes and meet the street grid */
      if (r.big) {
        const [x, y] = [(r.ring[0][0] + r.ring[18][0]) / 2, (r.ring[0][1] + r.ring[18][1]) / 2], rr = Math.hypot(r.ring[0][0] - x, r.ring[0][1] - y);
        for (let k = 0; k < 4; k++) {
          const th = famAngs[k % 2] + (k >= 2 ? Math.PI : 0), ux = Math.cos(th), uy = Math.sin(th);
          graph.addSegment(x + ux * rr, y + uy * rr, x + ux * (rr + 1.2), y + uy * (rr + 1.2), 'arterial', `${r.name} Avenue ${k + 1}`, '', { stopAtFirstHit: true });
        }
      }
    }
    /* a seafront boardwalk and the ocean road behind it, along the city's own coast */
    if (F.boardwalk) {
      const runs = []; let cur = null;
      for (let k = 0; k <= NF; k++) {
        const th = (k % NF) / NF * Math.PI * 2, ux = Math.cos(th), uy = Math.sin(th), R0 = fpR[k % NF] * 1.08;
        let rc = -1;
        for (let r = radius * 0.25; r <= R0; r += 0.04) if (!isLand(cx + ux * r, cy + uy * r)) { rc = r; break; }
        if (rc > 0 && !hitsRiver(cx + ux * (rc - 0.1), cy + uy * (rc - 0.1))) { if (!cur) { cur = []; runs.push(cur); } cur.push({ th, rc }); }
        else cur = null;
      }
      for (const run of runs) {
        if (run.length < 3) continue;
        const at = (q, d) => [cx + Math.cos(q.th) * (q.rc - d), cy + Math.sin(q.th) * (q.rc - d)];
        const outer = run.map(q => at(q, 0.03)), inner = run.map(q => at(q, 0.09));
        parks.push({ id: `bw_${seed}_${rid++}`, cityId, kind: 'plaza', name: F.boardwalkName || `${cityName} Boardwalk`, pts: outer.concat(inner.reverse()).map(p => [+p[0].toFixed(4), +p[1].toFixed(4)]) });
        addClipped(run.map(q => at(q, 0.13)), 'collector', F.oceanRoad || 'Ocean Avenue', null, (x, y) => isLand(x, y));
      }
    }

    /* District streets. Each line is laid out once, long enough to cross the district's fringe too, then clipped
       twice: to the district (thinning near the edge) and to the part of its cell past the footprint, where it
       breaks up into straggling streets. Pieces cut off from the network are pruned later. */
    for (const D of districts) {
      const poly = D.pts;
      let dx0 = 1e9, dy0 = 1e9, dx1 = -1e9, dy1 = -1e9;
      for (const p of poly) { if (p[0] < dx0) dx0 = p[0]; if (p[0] > dx1) dx1 = p[0]; if (p[1] < dy0) dy0 = p[1]; if (p[1] > dy1) dy1 = p[1]; }
      const [dcx, dcy] = centroid(poly);
      const dRad = Math.max(Math.hypot(dx1 - dx0, dy1 - dy0) * 0.62, 0.5);
      const ca = Math.cos(D.ang || 0), sa = Math.sin(D.ang || 0);
      const drot = (lx, ly) => [dcx + lx * ca - ly * sa, dcy + lx * sa + ly * ca];

      /* the district's power cell beyond the footprint, cut back to the fringe's outer limit */
      let cellPoly = null, fRad = 0;
      const raw = D._ci != null ? cells[D._ci] : null;
      if (raw && raw.length >= 3 && raw.some(p => fpE(p.x, p.y) > 1.0)) {
        cellPoly = raw.map(p => [p.x, p.y]);
        for (const p of raw) {
          const dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy), lim = fpRadiusAt(Math.atan2(dy, dx)) * FRINGE_OUT;
          const k = d > lim ? lim / d : 1;
          fRad = Math.max(fRad, Math.hypot(cx + dx * k - dcx, cy + dy * k - dcy));
        }
      }
      const ext = Math.max(dRad * 1.1, fRad * 1.04);
      const lay = (pts, kind, name, inner = false) => {
        const nm = name || mkName(kind, rid++);
        const wp = warpLine(pts);
        addClipped(wp, kind, nm, poly, predGrow);
        if (cellPoly && !inner) addClipped(wp, kind, nm, cellPoly, predFringe);
      };

      if (D.zone === 'historic') {
        const rb = [];
        for (let k = 0; k <= 12; k++) { const th = (k / 12) * Math.PI * 2; rb.push([dcx + Math.cos(th) * 0.16, dcy + Math.sin(th) * 0.16]); }
        lay(rb, 'collector', `${D.name} Sq`, true);
        /* old town: crooked lanes in two loose directions, each one bending on its own and some stopping short,
           so blocks are irregular and no lane runs into the square from every side */
        const sp = detail === 'major' ? 0.34 : 0.125, nL = Math.ceil(ext / sp) + 1;
        for (let fam = 0; fam < 2; fam++) {
          const fa = (D.ang || 0) + fam * (Math.PI / 2 + (rng() - 0.5) * 0.6);
          const ux = Math.cos(fa), uy = Math.sin(fa), nx = -uy, ny = ux;
          for (let i = -nL; i <= nL; i++) {
            if (Math.abs(i) < 1 && fam === 1) continue; /* the square interrupts one of the middle lanes */
            const off = (i + (fam ? 0.5 : 0) + (rng() - 0.5) * 0.35) * sp, a1 = (rng() - 0.5) * 0.9, a2 = (rng() - 0.5) * 0.9, ph = rng() * 6.28;
            const t0 = -ext * (0.55 + rng() * 0.6), t1 = ext * (0.55 + rng() * 0.6), lane = [];
            for (let t = t0; t <= t1 + 1e-6; t += 0.035) {
              const f = t / ext, b = (a1 * f * f + a2 * Math.sin(f * 2.4 + ph) * 0.5) * sp;
              lane.push([dcx + nx * (off + b) + ux * t, dcy + ny * (off + b) + uy * t]);
            }
            lay(lane, Math.abs(i) % 3 === 0 ? 'collector' : 'local', null);
          }
        }
      } else if (D.zone === 'residential') {
        const lr = dRad * 0.42, loopPts = [];
        for (let k = 0; k <= 16; k++) {
          const th = (k / 16) * Math.PI * 2, wob = 1 + 0.15 * Math.sin(th * 2 + seed + dcx);
          loopPts.push([dcx + Math.cos(th) * lr * wob, dcy + Math.sin(th) * lr * wob]);
        }
        lay(loopPts, 'collector', `${D.name} Loop`, true);
        const toC = Math.atan2(cy - dcy, cx - dcx), da = D.ang || 0;
        const axis = Math.abs(Math.cos(toC - da)) >= Math.abs(Math.sin(toC - da)) ? da : da + Math.PI / 2;
        lay([[dcx - Math.cos(axis) * dRad * 1.3, dcy - Math.sin(axis) * dRad * 1.3], [dcx + Math.cos(axis) * dRad * 1.3, dcy + Math.sin(axis) * dRad * 1.3]], 'collector', `${D.name} Ave`, true);
        if (detail === 'full') {
          const sp = 0.21, nL = Math.max(2, Math.floor(dRad / sp)), nLx = Math.max(nL, Math.floor(ext / sp));
          for (let i = -nLx; i <= nLx; i++) {
            const off = i * sp, far = Math.abs(i) > nL;
            const L = far ? ext : Math.max(dRad * 1.1, ext);
            const a1 = [drot(-L, off), drot(L, off)];
            if (far) { if (cellPoly) addClipped(warpLine(a1), 'local', mkName('local', rid++), cellPoly, predFringe); }
            else lay(a1, 'local', null);
            if (i % 2 === 0) {
              const a2 = [drot(off, -L), drot(off, L)];
              if (far) { if (cellPoly) addClipped(warpLine(a2), 'local', mkName('local', rid++), cellPoly, predFringe); }
              else lay(a2, 'local', null);
            }
          }
        }
      } else {
        const sp = (D.zone === 'cbd' || D.zone === 'financial' ? (F.alleys ? 0.105 : 0.15) : (D.zone === 'industrial' || D.zone === 'port') ? 0.28 : D.zone === 'commercial' ? 0.22 : D.zone === 'asian' ? 0.2 : D.zone === 'civic' ? 0.24 : D.zone === 'highrise' ? 0.24 : 0.19) * (euro && D.zone !== 'industrial' && D.zone !== 'port' ? 0.82 : 1);
        const majorEvery = D.zone === 'cbd' ? 3 : 4;
        const nL = Math.max(2, Math.floor(dRad / sp)), nLx = Math.max(nL, Math.floor(ext / sp));
        for (let i = -nLx; i <= nLx; i++) {
          const isArt = Math.abs(i) % majorEvery === 0;
          if (detail === 'major' && !isArt) continue;
          const off = i * sp, far = Math.abs(i) > nL;
          /* past the footprint the dense grid opens up: only every other minor street carries on */
          const thin = !isArt && i % 2 !== 0;
          if (far && thin) continue;
          const L = far ? ext : Math.max(dRad * 1.1, ext);
          const kind = isArt ? 'collector' : 'local';
          for (const ln of [[drot(-L, off), drot(L, off)], [drot(off, -L), drot(off, L)]]) {
            if (far) { if (cellPoly) addClipped(warpLine(ln), kind, mkName(kind, rid++), cellPoly, predFringe); }
            else lay(ln, kind, null, thin);
          }
        }
      }
    }

    /* every landmark ring gets a link road toward the centre, ending at the first street it meets */
    for (const lm of landmarks) {
      const b = lm.box, toC = [cx - b.cx, cy - b.cy];
      const a = toC[0] * b.ux + toC[1] * b.uy, c = -toC[0] * b.uy + toC[1] * b.ux;
      const [sx, sy] = Math.abs(a) / b.hl > Math.abs(c) / b.hw
        ? [b.cx + b.ux * b.hl * Math.sign(a || 1), b.cy + b.uy * b.hl * Math.sign(a || 1)]
        : [b.cx - b.uy * b.hw * Math.sign(c || 1), b.cy + b.ux * b.hw * Math.sign(c || 1)];
      const d = Math.hypot(cx - sx, cy - sy);
      if (d > 0.05) graph.addSegment(sx, sy, cx, cy, lm.ringKind === 'local' ? 'local' : 'collector', mkName('collector', rid++), '', { stopAtFirstHit: true });
    }
    if (port && port.reserve && !port.blvd) {
      const r = port.reserve, sx = r.cx - port.seaward[0] * r.hw, sy = r.cy - port.seaward[1] * r.hw;
      graph.addSegment(sx, sy, cx, cy, 'collector', `${cityName} Ferry Rd`, '', { stopAtFirstHit: true });
    }

    /* ---------- Airport outside the built-up area, joined at the first road it meets ---------- */
    if (includeAirport) {
      const apTier = big ? 'intl' : 'reg';
      const ap = generateAirport({
        cx, cy, radius, cityId, cityName, tier: apTier, windDeg, land, sdfBil, elevL, EW, EH, W, H, seed, findSite: true, connect: false,
        avoid: (x, y) => { const dx = x - cx, dy = y - cy; return Math.hypot(dx, dy) < fpRadiusAt(Math.atan2(dy, dx)) + 0.35; }
      });
      if (ap.parks.length) {
        /* fringe streets may have strayed onto the airfield: drop them (anything cut off is pruned below) */
        const apPolys = ap.districts.map(d => d.pts).filter(p => p && p.length >= 3);
        if (apPolys.length) {
          const onAp = (x, y) => apPolys.some(p => pointInPoly(x, y, p));
          for (const E of graph.edges) {
            if (E.dead) continue;
            const A = graph.nodes[E.a], B = graph.nodes[E.b];
            if (onAp(A.x, A.y) || onAp(B.x, B.y) || onAp((A.x + B.x) * 0.5, (A.y + B.y) * 0.5)) E.dead = true;
          }
        }
        parks.push(...ap.parks); extraRoads.push(...ap.roads); districts.push(...ap.districts); infra.push(...ap.infra);
        graph.addSegment(ap.entrance[0], ap.entrance[1], cx, cy, 'arterial', `${cityName} Airport Pkwy`, '', { stopAtFirstHit: true });
      }
    }

    /* ---------- Connect city streets to existing roads & outgoing highways ---------- */
    const extRoads = (existingRoads || []).filter(r => r && r.cityId !== cityId && r.kind !== 'rail' && r.kind !== 'hsr' && r.kind !== 'metro' && r.kind !== 'ferry' && r.pts && r.pts.length >= 2);
    if (extRoads.length) {
      const maxSearch = radius * 2.2;
      /* 1. For existing roads passing through/near the city, tie them into our radial/ring graph */
      for (const R of extRoads) {
        let lastTie = null; /* an outside road is tied in at junctions a couple of kilometres apart, not at every vertex */
        for (let k = 1; k < R.pts.length; k++) {
          const [ax, ay] = R.pts[k - 1], [bx, by] = R.pts[k];
          if (Math.hypot((ax + bx) * 0.5 - cx, (ay + by) * 0.5 - cy) > maxSearch) continue;
          const samples = 3;
          for (let s = 0; s <= samples; s++) {
            const t = s / samples, px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
            if (!isLand(px, py)) continue;
            const dC = Math.hypot(px - cx, py - cy);
            if (dC < radius * 1.45) {
              /* Link existing road point into the city graph if a city street is within 0.45 cells */
              if (lastTie && Math.hypot(px - lastTie[0], py - lastTie[1]) < 2.2) continue;
              const snap = graph.findOrAddNode(px, py, 0.04);
              rootNodes.push(snap.ni); lastTie = [px, py];
              if (!snap.snapped) {
                /* tie in to the nearest street junction, not the city centre */
                let bn = -1, bd = 1.2;
                for (let ni = 0; ni < graph.nodes.length; ni++) {
                  const N0 = graph.nodes[ni]; if (ni === snap.ni || !N0.edges.some(ei => !graph.edges[ei].dead)) continue;
                  const d = Math.hypot(N0.x - px, N0.y - py); if (d < bd) { bd = d; bn = ni; }
                }
                if (bn >= 0) graph.addSegment(px, py, graph.nodes[bn].x, graph.nodes[bn].y, R.kind === 'highway' ? 'arterial' : 'collector', `${cityName} Connector`, '', { stopAtFirstHit: true });
              }
            }
          }
        }
      }
      /* 2. Extend each radial arterial tip to meet any nearby outgoing road/highway */
      for (const b of backbone) {
        if (!b.approach) continue;
        const tip = b.pts[0];
        const snapExt = snapToRoads(tip[0], tip[1], extRoads, radius * 0.75);
        if (snapExt && snapExt.dist > 0.02 && isLand(snapExt.x, snapExt.y)) {
          const midX = (tip[0] + snapExt.x) * 0.5, midY = (tip[1] + snapExt.y) * 0.5;
          if (isLand(midX, midY)) {
            graph.addSegment(tip[0], tip[1], snapExt.x, snapExt.y, 'arterial', b.name || `${cityName} Link Rd`, '');
          }
        }
      }
    }

    graph.cleanOverlaps();
    /* keep the main street network (the largest connected piece) plus whatever links to the bridges, quays and
       outside roads; drop scraps cut off from everything */
    {
      const N0 = graph.nodes.length, comp = new Int32Array(N0).fill(-1), len = [];
      for (let s0 = 0; s0 < N0; s0++) {
        if (comp[s0] >= 0 || !graph.nodes[s0].edges.some(ei => !graph.edges[ei].dead)) continue;
        const id = len.length; len.push(0); comp[s0] = id; const q = [s0];
        for (let h = 0; h < q.length; h++) for (const ei of graph.nodes[q[h]].edges) {
          const E = graph.edges[ei]; if (E.dead) continue;
          const v = E.a === q[h] ? E.b : E.a, A0 = graph.nodes[E.a], B0 = graph.nodes[E.b];
          if (q[h] === E.a) len[id] += Math.hypot(B0.x - A0.x, B0.y - A0.y);
          if (comp[v] < 0) { comp[v] = id; q.push(v); }
        }
      }
      let best = -1; for (let i = 0; i < len.length; i++) if (best < 0 || len[i] > len[best]) best = i;
      for (let n = 0; n < N0; n++) if (comp[n] >= 0 && (comp[n] === best || len[comp[n]] > len[best] * 0.12)) rootNodes.push(n);
    }
    graph.pruneDisconnected(rootNodes);
    const roads = graph.toRoads(seed, cityId);

    /* ---------- Rail: connect station throats to existing rail lines or extend mainline out of city ---------- */
    const extRails = (existingRoads || []).filter(r => r && r.cityId !== cityId && (r.kind === 'rail' || r.kind === 'hsr') && r.pts && r.pts.length >= 2);
    if (station && station.res && station.res.throats) {
      const [th0, th1] = station.res.throats;
      const [dux, duy] = station.res.dir || [1, 0];
      const traceRail = (startPt, dirX, dirY, tag) => {
        const snapR = extRails.length ? snapToRoads(startPt[0] + dirX * 0.8, startPt[1] + dirY * 0.8, extRails, radius * 2.4) : null;
        if (snapR && isLand(snapR.x, snapR.y)) {
          const mx = (startPt[0] + snapR.x) * 0.5 + dirX * 0.25, my = (startPt[1] + snapR.y) * 0.5 + dirY * 0.25;
          const pts = [[+startPt[0].toFixed(4), +startPt[1].toFixed(4)]];
          if (isLand(mx, my)) pts.push([+mx.toFixed(4), +my.toFixed(4)]);
          pts.push([+snapR.x.toFixed(4), +snapR.y.toFixed(4)]);
          extraRoads.push({ id: `gen_rl_${seed}_${rid++}`, cityId, kind: 'rail', name: `${cityName} ${tag} Rail`, pts });
          return;
        }
        const pts = [[+startPt[0].toFixed(4), +startPt[1].toFixed(4)]];
        let rx = startPt[0], ry = startPt[1], vx = dirX, vy = dirY;
        const stepLen = 0.35, targetDist = radius * 1.45;
        const steps = Math.max(4, Math.ceil(targetDist / stepLen));
        for (let s = 1; s <= steps; s++) {
          const nx = rx + vx * stepLen, ny = ry + vy * stepLen;
          if (!isLand(nx, ny)) {
            /* gently steer along coast instead of running into water */
            let steered = false;
            for (const da of [0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
              const ca = Math.cos(da), sa = Math.sin(da);
              const tx = vx * ca - vy * sa, ty = vx * sa + vy * ca;
              if (isLand(rx + tx * stepLen, ry + ty * stepLen)) { vx = tx; vy = ty; steered = true; break; }
            }
            if (!steered) break;
          }
          rx += vx * stepLen; ry += vy * stepLen;
          pts.push([+rx.toFixed(4), +ry.toFixed(4)]);
          const curSnap = extRails.length ? snapToRoads(rx, ry, extRails, 0.55) : null;
          if (curSnap) { pts.push([+curSnap.x.toFixed(4), +curSnap.y.toFixed(4)]); break; }
        }
        /* railways bend gently: round off the steering steps */
        let dry = pts.length >= 2 ? clipWater(pts, { minAng: 0.9 })[0] : null;
        for (let pass = 0; dry && pass < 3 && dry.length > 2; pass++) {
          const q = [dry[0]];
          for (let i = 0; i < dry.length - 1; i++) { const a = dry[i], b = dry[i + 1]; q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
          q.push(dry[dry.length - 1]); dry = q;
        }
        if (dry && dry.length >= 2) extraRoads.push({ id: `gen_rl_${seed}_${rid++}`, cityId, kind: 'rail', name: `${cityName} ${tag} Mainline`, pts: dry.map(p => [+p[0].toFixed(4), +p[1].toFixed(4)]) });
      };
      traceRail(th0, -dux, -duy, 'West');
      traceRail(th1, dux, duy, 'East');
    }
    if (port && port.railPt && station) {
      const [th0, th1] = (station.res && station.res.throats) || [[station.box.cx, station.box.cy], [station.box.cx, station.box.cy]];
      const d0 = Math.hypot(th0[0] - port.railPt[0], th0[1] - port.railPt[1]);
      const d1 = Math.hypot(th1[0] - port.railPt[0], th1[1] - port.railPt[1]);
      const stPt = d0 <= d1 ? th0 : th1;
      /* the port spur leaves the station in line with its tracks and swings round to the quays */
      const [dux2, duy2] = (station.res && station.res.dir) || [1, 0], sgn = stPt === th0 ? -1 : 1, L = Math.hypot(port.railPt[0] - stPt[0], port.railPt[1] - stPt[1]);
      const c1 = [stPt[0] + dux2 * sgn * L * 0.35, stPt[1] + duy2 * sgn * L * 0.35], sp = [];
      for (let k = 0; k <= 16; k++) { const t = k / 16, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t; sp.push([a * stPt[0] + b * c1[0] + c * port.railPt[0], a * stPt[1] + b * c1[1] + c * port.railPt[1]]); }
      const spur = clipWater(sp, { minAng: 0.9, seaSpan: 0.4 })[0];
      if (spur && spur.length >= 2) extraRoads.push({ id: `gen_prs_${seed}_${rid++}`, cityId, kind: 'rail', name: `${cityName} Port Rail Spur`, pts: spur.map(p => [+p[0].toFixed(4), +p[1].toFixed(4)]) });
    }
    /* ---------- Urban rail: lines laid across the city, square-on to its river, never along it ---------- */
    const T = F.transit || (includeMetro && radius >= 4.0 ? { kind: 'subway', lines: size === 'megacity' ? 3 : 2 } : null);
    if (T && T.lines > 0) {
      const tName = T.name || `${cityName} Metro`, tunnel = T.kind === 'subway';
      const rL = radius * (T.reach ?? 0.78);
      /* line directions: spread around, and kept off the river's own direction */
      const riverAng = primaryRiver ? primaryRiver.ang : null;
      const lineAngs = [];
      for (let ml = 0; ml < T.lines; ml++) {
        let ma = (riverAng != null ? riverAng + Math.PI / 2 : ang0) + (ml / T.lines) * Math.PI + (rng() - 0.5) * 0.25;
        if (riverAng != null && Math.abs(Math.sin(ma - riverAng)) < 0.6) ma = riverAng + Math.PI / 2 + (ml % 2 ? 0.45 : -0.45);
        lineAngs.push(ma);
      }
      const addLine = (raw, ml) => {
        /* subways may tunnel under water (any angle, but not lengthwise); surface lines need a proper bridge */
        const pieces = clipWater(raw, tunnel ? { minAng: 0.6, riverSpan: 3.5, seaSpan: 0.6 } : { minAng: 0.9 });
        let n = 0;
        for (const pc of pieces) {
          let L = 0; for (let i = 1; i < pc.length; i++) L += Math.hypot(pc[i][0] - pc[i - 1][0], pc[i][1] - pc[i - 1][1]);
          if (L < 0.6) continue;
          extraRoads.push({ id: `gen_m_${seed}_${rid++}`, cityId, kind: 'metro', name: `${tName} ${T.loop ? 'Loop' : 'Line ' + (ml + 1)}`, pts: pc.map(p => [+p[0].toFixed(4), +p[1].toFixed(4)]) });
          /* stops every ~1 km, on land */
          const spacing = T.stopEvery ?? 1.35; let acc = spacing * 0.5;
          for (let i = 1; i < pc.length; i++) {
            const sl = Math.hypot(pc[i][0] - pc[i - 1][0], pc[i][1] - pc[i - 1][1]);
            while (acc <= sl) {
              const f = acc / sl, x = pc[i - 1][0] + (pc[i][0] - pc[i - 1][0]) * f, y = pc[i - 1][1] + (pc[i][1] - pc[i - 1][1]) * f;
              if (isLand(x, y) && !hitsRiver(x, y) && n < 40) { infra.push({ id: `inf_m_${seed}_${rid++}`, cityId, kind: 'station_local', name: tName, x: +x.toFixed(3), y: +y.toFixed(3) }); n++; }
              acc += spacing;
            }
            acc -= sl;
          }
        }
      };
      if (T.loop) {
        /* an elevated loop around the core (monorail) */
        const lp = [];
        for (let k = 0; k <= 48; k++) { const th = (k / 48) * Math.PI * 2; const r = fpRadiusAt(th) * 0.48 * (1 + 0.08 * Math.sin(th * 3 + seed)); lp.push([cx + Math.cos(th) * r, cy + Math.sin(th) * r]); }
        addLine(lp, 0);
      }
      const nStraight = T.loop ? Math.max(0, T.lines - 1) : T.lines;
      for (let ml = 0; ml < nStraight; ml++) {
        const ma = lineAngs[ml], ux = Math.cos(ma), uy = Math.sin(ma), off = (ml - (nStraight - 1) / 2) * radius * 0.12;
        const raw = [];
        for (let t = -1; t <= 1.0001; t += 0.05) {
          const b = Math.sin(t * 2.6 + ml * 1.7) * radius * 0.05;
          raw.push([cx + ux * rL * t - uy * (off + b), cy + uy * rL * t + ux * (off + b)]);
        }
        addLine(raw, ml);
      }
    }
    /* commuter / heavy rail lines out of the main station to the suburbs (S-Bahn, Metra) */
    if (F.commuterRail && station) {
      const sx = station.box.cx, sy = station.box.cy;
      for (let k = 0; k < F.commuterRail; k++) {
        const th = (k / F.commuterRail) * Math.PI * 2 + 0.3 + (rng() - 0.5) * 0.3, R0 = fpRadiusAt(th) * 1.15, raw = [];
        for (let f = 0.08; f <= 1.0001; f += 0.04) {
          const w = Math.sin(f * 3 + k) * 0.06 * f;
          raw.push([sx + Math.cos(th + w) * R0 * f, sy + Math.sin(th + w) * R0 * f]);
        }
        const pc = clipWater(raw, { minAng: 0.9 })[0];
        if (pc && pc.length >= 2) extraRoads.push({ id: `gen_cr_${seed}_${rid++}`, cityId, kind: 'rail', name: `${F.commuterName || cityName + ' Commuter'} Line ${k + 1}`, pts: pc.map(p => [+p[0].toFixed(4), +p[1].toFixed(4)]) });
      }
    }
    /* river ferry and water-taxi landings along the banks */
    if (F.ferryStops && primaryRiver) {
      const rv = { pts: [] }; for (let i = 1; i < primaryRiver.rv.pts.length; i++) { const [x0, y0] = primaryRiver.rv.pts[i - 1], [x1, y1] = primaryRiver.rv.pts[i], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.1)); for (let k = 0; k < n; k++) rv.pts.push([x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n]); }
      rv.width = primaryRiver.rv.width || 0.9;
      const inPts = [];
      for (let i = 0; i < rv.pts.length; i++) if (inFootprint(rv.pts[i][0], rv.pts[i][1])) inPts.push(i);
      for (let k = 0; k < F.ferryStops && inPts.length; k++) {
        const idx = inPts[Math.min(inPts.length - 1, Math.floor((k + 0.5) / F.ferryStops * inPts.length))];
        const p = rv.pts[idx], a = rv.pts[Math.max(0, idx - 1)], q = rv.pts[Math.min(rv.pts.length - 1, idx + 1)];
        const dx = q[0] - a[0], dy = q[1] - a[1], l = Math.hypot(dx, dy) || 1, tx = dx / l, ty = dy / l, side = k % 2 ? 1 : -1;
        const px = p[0] - ty * side * rv.width * 0.42, py = p[1] + tx * side * rv.width * 0.42;
        parks.push({ id: `rv_fs_${seed}_${rid++}`, cityId, kind: 'pier', name: `${F.ferryName || cityName + ' River Ferry'} Landing`, pts: mkRectPts(px, py, tx, ty, -ty, tx, 0.05, 0.012) });
        infra.push({ id: `inf_fs_${seed}_${rid++}`, cityId, kind: 'ferry_term', name: `${F.ferryName || 'River Ferry'} ${k + 1}`, x: +px.toFixed(3), y: +py.toFixed(3) });
      }
    }

    for (const D of districts) { delete D._lm; delete D._ci; }
    /* Block-level pocket parks tucked directly along generated streets inside the city */
    if (size !== 'hamlet' && roads.length) {
      const nBlk = Math.min(18, Math.round((big ? 8 : 3) + greenery * 10));
      let added = 0;
      for (let i = 0; i < roads.length && added < nBlk; i += Math.max(1, Math.floor(roads.length / (nBlk * 2)))) {
        const R = roads[i];
        if ((R.kind !== 'local' && R.kind !== 'collector') || !R.pts || R.pts.length < 2) continue;
        const a = R.pts[0], b = R.pts[1];
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
        if (len < 0.08) continue;
        const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
        const side = added % 2 === 0 ? 1 : -1;
        const px = (a[0] + b[0]) * 0.5 + nx * side * 0.032, py = (a[1] + b[1]) * 0.5 + ny * side * 0.032;
        if (!isLand(px, py) || !inFootprint(px, py) || hitsRiver(px, py) || resHit(px, py, 0.02)) continue;
        const kind = added % 4 === 0 ? 'plaza' : added % 4 === 1 ? 'botanical' : 'park';
        parks.push({
          id: `blk_pk_${seed}_${rid++}`,
          cityId,
          kind,
          name: kind === 'plaza' ? `${cityName} Plaza` : `Neighborhood ${kind === 'botanical' ? 'Garden' : 'Green'}`,
          pts: mkRectPts(px, py, ux, uy, nx, ny, 0.024, 0.018)
        });
        added++;
      }
    }
    if (F.stationName) { const st = infra.find(f => f.kind === 'station_main' || f.kind === 'station_local' && /Central/.test(f.name || '')); if (st) st.name = F.stationName; }
    if (F.mallName) { const m = infra.find(f => f.kind === 'mall'); if (m) m.name = F.mallName; }
    if (F.cbdName) { const d = districts.find(D => D.zone === cbdZone); if (d) d.name = F.cbdName; }
    if (F.portName) { const pt = infra.find(f => f.kind === 'port_major' || f.kind === 'ferry_term' || f.kind === 'marina'); if (pt) pt.name = F.portName; }
    const urbanStyleId = style === 'european' ? 2 : style === 'asian' ? 3 : style === 'coastal' ? 4 : style === 'industrial' ? 5 : 1;
    return { roads: roads.concat(extraRoads), parks, districts, infra, radius, footprintPts, subCenters, urbanStyleId, paintTerrain, fringe };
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
    const fr = c => validFringe(c.fringe) ? c.fringe : null;
    /* where a route meets a town: a generated city is met on its outer ring (the beltway) or the arterial nearest it,
       not at its centre point; rail goes to the station; a town with no streets yet is met at its marker */
    const gateway = (c, other) => {
      if (isRail) return stationFor(c, other);
      const f = fr(c);
      if (!f) return { x: c.x, y: c.y, name: c.name };
      const th = Math.atan2(other.y - c.y, other.x - c.x), R = fringeRadiusAt(f, th);
      const gx = c.x + Math.cos(th) * R * 0.9, gy = c.y + Math.sin(th) * R * 0.9;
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
    DISTRICT_ZONES,
    PARK_TYPES,
    PARK_STYLES,
    BUILDING_TYPES,
    CITY_PRESETS,
    CITY_PROFILES,
    cityProfile,
    INFRA_TYPES,
    snapToRoads,
    splitPolylineAt,
    buildRoadMesh,
    buildStreetFieldMesh,
    FIELD_P,
    FIELD_E,
    deriveBuildingsAndParks,
    extractCityBuildings,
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
    generateCity,
    generateIntercityNetwork,
    fringeE,
    fringeKeep,
    cityReach,
    validFringe,
    FRINGE_OUT
  };
})(window);
