import { useEffect, useRef } from "react";
import type { Map as LeafletMap, LayerGroup } from "leaflet";
import type { PanelMapItem } from "../api/types";
import mirtsamLogo from "../assets/mirtsam-logo.png";
import "leaflet.markercluster/dist/MarkerCluster.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";

interface Props {
  devices: PanelMapItem[];
  className?: string;
}

const ONLINE = "#10b981";
const OFFLINE = "#64748b";
const MARKER_W = 72;
const MARKER_H = 46;

function makeLogoIcon(L: typeof import("leaflet"), online: boolean) {
  const filter = online
    ? "drop-shadow(0 2px 8px rgba(16,185,129,0.8))"
    : "grayscale(1) opacity(0.65) blur(0.6px)";
  const border = online ? "2px solid #10b981" : "2px solid #64748b";
  return L.divIcon({
    className: "",
    iconSize: [MARKER_W, MARKER_H],
    iconAnchor: [MARKER_W / 2, MARKER_H / 2],
    popupAnchor: [0, -(MARKER_H / 2 + 4)],
    html: `<img src="${mirtsamLogo}" style="width:${MARKER_W}px;height:${MARKER_H}px;object-fit:contain;background:#fff;border-radius:6px;border:${border};filter:${filter};display:block;" />`,
  });
}

export default function DeviceMap({ devices, className = "h-72 sm:h-96" }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const clusterRef = useRef<any>(null);
  const layerFallbackRef = useRef<LayerGroup | null>(null);
  const fittedRef = useRef(false);
  const devicesRef = useRef(devices);
  devicesRef.current = devices;

  useEffect(() => {
    if (!containerRef.current) return;

    let cancelled = false;

    import("leaflet").then(async (L) => {
      if (cancelled || mapRef.current || !containerRef.current) return;

      const map = L.map(containerRef.current, { scrollWheelZoom: true }).setView([41.2995, 69.2401], 11);
      mapRef.current = map;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://openstreetmap.org">OpenStreetMap</a>',
      }).addTo(map);

      // markercluster ni L yuklanganidan KEYIN import qilamiz
      try {
        await import("leaflet.markercluster");
        const cluster = (L as any).markerClusterGroup({
          maxClusterRadius: 60,
          showCoverageOnHover: false,
          spiderfyOnMaxZoom: true,
        });
        clusterRef.current = cluster;
        map.addLayer(cluster);
      } catch {
        // markercluster yuklanmasa oddiy layerGroup ishlatiladi
        const layer = L.layerGroup().addTo(map);
        layerFallbackRef.current = layer;
      }

      drawMarkers(L, devicesRef.current);
    });

    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      clusterRef.current = null;
      layerFallbackRef.current = null;
      fittedRef.current = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    import("leaflet").then((L) => drawMarkers(L, devices));
  }, [devices]);

  function drawMarkers(L: typeof import("leaflet"), items: PanelMapItem[]) {
    const map = mapRef.current;
    const cluster = clusterRef.current;
    const fallback = layerFallbackRef.current;
    if (!map || (!cluster && !fallback)) return;

    if (cluster) cluster.clearLayers();
    if (fallback) fallback.clearLayers();

    const seen = new Map<string, number>();
    const bounds: [number, number][] = [];

    items.forEach((d) => {
      const key = `${d.latitude.toFixed(4)},${d.longitude.toFixed(4)}`;
      const n = seen.get(key) ?? 0;
      seen.set(key, n + 1);
      const angle = (n * Math.PI * 2) / 8;
      const lat = d.latitude + (n ? Math.sin(angle) * 0.0008 : 0);
      const lng = d.longitude + (n ? Math.cos(angle) * 0.0008 : 0);
      bounds.push([lat, lng]);

      const online = d.status === "online";
      const color = online ? ONLINE : OFFLINE;

      const marker = L.marker([lat, lng], { icon: makeLogoIcon(L, online) }).bindPopup(
        `<div style="min-width:190px;max-width:260px">
          <a href="/panels/${d.id}" style="font-weight:700">${esc(d.name)}</a><br/>
          <span style="color:${color};font-weight:600">●</span> ${d.status}
          <span style="float:right;font-size:10px;border-radius:6px;padding:1px 6px;background:${d.source === "gps" ? "#10b98122" : "#f59e0b22"};color:${d.source === "gps" ? "#059669" : "#b45309"}">${d.source === "gps" ? "GPS" : "IP"}</span><br/>
          ${d.address ? `📍 ${esc(d.address)}<br/>` : d.city ? `${esc(d.city)}${d.country ? ", " + esc(d.country) : ""}<br/>` : ""}
          ${d.ip_address ? `IP: <code>${esc(d.ip_address)}</code><br/>` : ""}
          ${d.location_name ? `🏢 ${esc(d.location_name)}` : ""}
        </div>`
      );

      if (cluster) cluster.addLayer(marker);
      else fallback!.addLayer(marker);
    });

    if (!fittedRef.current && bounds.length) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
      fittedRef.current = true;
    }
  }

  return (
    <div
      ref={containerRef}
      className={`w-full overflow-hidden rounded-xl border border-white/10 ${className}`}
    />
  );
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
