'use strict';
/* The countries drawn on the world map. Everything country-specific lives here; every tool (true size, flight
   paths, distance rings, military reach, forces) reads this list, so adding a country is one entry, no tool changes.

   id        short id, used in saved settings
   name      display name
   editor    the country's map editor (it runs hidden as this map's renderer at <editor>?render=1)
   color     the country's colour on the map (true-size copies, panel dots)
   country   its id in arsenal.js (weapons and forces), or null if it has none yet
   capital   optional pattern picking the capital among the editor's cities; otherwise the first city marked
             capital, then the first city, then the centre of the land
   regions   the editor's landmasses: 'main', plus 'harper' for an inset island. name: shown in the panel;
             levels: km per pixel of the full-island pictures (coarse to fine)
   notes     optional, per region: area (km²) and centre point (lat/lon) from the notes. The editor's cells are fitted
             to them exactly. Without it the editor's own placement is used (as Zaraya's map does).
   tz        optional time zone: utc offset in hours and its name. The International Date Line bends around a
             country that sits near 180° so all of it keeps one date (east for a UTC+ country, west for UTC−).
   view      where "Go to" flies before the map has been drawn */
const LAND_DEFS=[
  {id:'vennsa',name:'Vennsa',editor:'/vennsa-map/',color:'#ffd166',country:'VNS',capital:/kalon/i,
    regions:{main:{name:'Vennsa mainland',levels:[4,1.5,.55]},harper:{name:'Harper Island',levels:[1.6,.6,.22]}},
    notes:{main:{km2:291705,lat:33.27,lon:179+55/60},harper:{km2:1106,lat:23.48,lon:143+53/60}},
    tz:{utc:11,name:'Vennsa Standard Time'},
    view:{center:[179.9,33.3],zoom:5}},
  {id:'zaraya',name:'Zaraya',editor:'/zaraya-map/',color:'#ff8fab',country:null,
    regions:{main:{name:'Zaraya',levels:[4,1.5,.55]}},
    view:{center:[77.9,-6.7],zoom:5.5}}
];
