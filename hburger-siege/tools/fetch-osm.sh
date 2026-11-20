#!/bin/sh
# Récupère les données OpenStreetMap autour de l'adresse (21 av. de Verdun, Annemasse)
LAT=46.18603; LON=6.24335; R=170
Q="[out:json][timeout:90];(way(around:$R,$LAT,$LON)[building];way(around:$R,$LAT,$LON)[highway];way(around:$R,$LAT,$LON)[amenity=parking];way(around:$R,$LAT,$LON)[leisure];node(around:$R,$LAT,$LON)[natural=tree];node(around:$R,$LAT,$LON)[amenity];way(around:$R,$LAT,$LON)[landuse];way(around:$R,$LAT,$LON)[natural];);out body geom;"
for U in https://overpass.kumi.systems/api/interpreter https://overpass-api.de/api/interpreter https://maps.mail.ru/osm/tools/overpass/api/interpreter; do curl -s -m 100 -A "lan-game-research/1.0" --data-urlencode "data=$Q" $U -o ../data/osm-raw.json; head -c 1 ../data/osm-raw.json | grep -q "{" && break; done
