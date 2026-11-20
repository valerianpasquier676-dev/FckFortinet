import fs from 'fs';
const d = JSON.parse(fs.readFileSync('data/osm-raw.json','utf8'));
const LAT=46.18603, LON=6.24335, kx=111320*Math.cos(LAT*Math.PI/180), ky=110574;
const P=(g)=>({x:(g.lon-LON)*kx, y:(g.lat-LAT)*ky});
const c={};for(const e of d.elements){const k=e.type+':'+(e.tags?Object.keys(e.tags).filter(k=>['building','highway','amenity','leisure','natural','landuse'].includes(k)).map(k=>k+'='+e.tags[k]).join(','):'');c[k]=(c[k]||0)+1}
console.log(c);
for(const e of d.elements){ if(e.type==='way'&&e.tags&&e.tags.building){const pts=e.geometry.map(P);const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y);console.log('B',e.id,e.tags.building,e.tags['building:levels']||'-',e.tags.name||'',Math.round(Math.min(...xs)),Math.round(Math.max(...xs)),Math.round(Math.min(...ys)),Math.round(Math.max(...ys)),pts.length)}}
for(const e of d.elements){ if(e.type==='way'&&e.tags&&e.tags.highway){const pts=e.geometry.map(P);console.log('H',e.id,e.tags.highway,e.tags.name||'',e.tags.lanes||'',pts.length,Math.round(pts[0].x),Math.round(pts[0].y),Math.round(pts.at(-1).x),Math.round(pts.at(-1).y))}}
for(const e of d.elements){ if(e.type==='node'&&e.tags&&e.tags.amenity){const p=P(e);console.log('N',e.tags.amenity,e.tags.name||'',Math.round(p.x),Math.round(p.y))}}
