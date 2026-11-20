import fs from 'fs';
const d = JSON.parse(fs.readFileSync('data/osm-raw.json','utf8'));
const LAT=46.18603, LON=6.24335, kx=111320*Math.cos(LAT*Math.PI/180), ky=110574;
const P=(g)=>[(g.lon-LON)*kx, -(g.lat-LAT)*ky];
let s='<svg xmlns="http://www.w3.org/2000/svg" viewBox="-110 -80 190 150" width="1100" height="870"><rect x="-110" y="-80" width="190" height="150" fill="#fff"/>';
for(const e of d.elements){ if(e.type!=='way'||!e.tags)continue; const pts=e.geometry.map(P).map(p=>p.map(v=>v.toFixed(1)).join(',')).join(' ');
 if(e.tags.building){const c=e.tags.name&&/Perrier/.test(e.tags.name)?'#f99':'#bbb';s+=`<polygon points="${pts}" fill="${c}" stroke="#555" stroke-width=".3"/>`; const m=e.geometry.map(P);const cx=m.reduce((a,p)=>a+p[0],0)/m.length,cy=m.reduce((a,p)=>a+p[1],0)/m.length;s+=`<text x="${cx}" y="${cy}" font-size="3">${e.tags['building:levels']||''}</text>`}
 else if(e.tags.highway){s+=`<polyline points="${pts}" fill="none" stroke="${/tertiary|residential|service/.test(e.tags.highway)?'#e90':'#3a3'}" stroke-width="${/tertiary/.test(e.tags.highway)?6:1.5}" opacity=".6"/>`}
 else if(e.tags.amenity==='parking'){s+=`<polygon points="${pts}" fill="#ccf" opacity=".5"/>`}
}
for(const e of d.elements){ if(e.type==='node'&&e.tags&&e.tags.natural==='tree'){const p=P(e);s+=`<circle cx="${p[0]}" cy="${p[1]}" r="1.5" fill="#4a4"/>`}}
s+='<circle cx="0" cy="0" r="1.5" fill="red"/><path d="M-110 0H80M0 -80V70" stroke="#f00" stroke-width=".1"/></svg>';
fs.writeFileSync('tools/plot.svg',s);
