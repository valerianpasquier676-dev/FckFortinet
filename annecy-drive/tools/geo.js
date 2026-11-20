'use strict';
// Projection locale commune aux outils : mètres autour du centre de la zone.
// x = est, z = sud (le nord est donc vers -z, comme dans Three.js avec une caméra qui regarde -z).
const BBOX = { s: 45.875, w: 6.105, n: 45.935, e: 6.180 };
const LAT0 = 45.905, LON0 = 6.1425;
const KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KZ = 110574;
const toXZ = (lat, lon) => [(lon - LON0) * KX, -(lat - LAT0) * KZ];
const toLL = (x, z) => [LAT0 - z / KZ, LON0 + x / KX];
module.exports = { BBOX, LAT0, LON0, toXZ, toLL };
