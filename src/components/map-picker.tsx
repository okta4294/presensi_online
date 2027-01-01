"use client";

import { useEffect, useRef, useState } from "react";
import type L from "leaflet";
import "leaflet/dist/leaflet.css";
import { LocateFixed, MapPin, Search, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface MapPickerProps {
  latitude: number | null;
  longitude: number | null;
  onChange: (lat: number, lng: number, suggestedAddress?: string) => void;
  onBusyChange?: (busy: boolean) => void;
}

interface SearchResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

const DEFAULT_CENTER: [number, number] = [-6.2088, 106.8456]; // Jakarta default

export function MapPicker({ latitude, longitude, onChange, onBusyChange }: MapPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const suppressMoveRef = useRef(false);

  const [searchText, setSearchText] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [locating, setLocating] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");

  useEffect(() => {
    onBusyChange?.(searching || locating);
  }, [searching, locating, onBusyChange]);

  useEffect(() => {
    return () => {
      onBusyChange?.(false);
    };
  }, [onBusyChange]);

  // Initialize Leaflet map once on mount (client-only, zero React-19 wrapper issues)
  useEffect(() => {
    let mounted = true;
    let mapInstance: L.Map | null = null;

    async function initMap() {
      const leaflet = (await import("leaflet")).default;
      if (!mounted || !containerRef.current || mapRef.current) return;

      const initialLat = latitude ?? DEFAULT_CENTER[0];
      const initialLng = longitude ?? DEFAULT_CENTER[1];
      const initialZoom = latitude !== null && longitude !== null ? 16 : 12;

      mapInstance = leaflet.map(containerRef.current, {
        center: [initialLat, initialLng],
        zoom: initialZoom,
        zoomControl: true,
        attributionControl: true,
      });

      leaflet
        .tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap",
          maxZoom: 19,
        })
        .addTo(mapInstance);

      mapInstance.on("moveend", () => {
        if (!mapInstance || suppressMoveRef.current) {
          suppressMoveRef.current = false;
          return;
        }
        const center = mapInstance.getCenter();
        onChange(
          Number(center.lat.toFixed(6)),
          Number(center.lng.toFixed(6))
        );
      });

      mapInstance.on("click", (ev: L.LeafletMouseEvent) => {
        if (!mapInstance) return;
        mapInstance.panTo(ev.latlng);
      });

      mapRef.current = mapInstance;
    }

    initMap();

    return () => {
      mounted = false;
      if (mapInstance) {
        mapInstance.remove();
        mapRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external lat/lng changes (e.g., when clicking Edit on a branch)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || latitude === null || longitude === null) return;
    const current = map.getCenter();
    const diff =
      Math.abs(current.lat - latitude) + Math.abs(current.lng - longitude);
    if (diff > 0.00005) {
      suppressMoveRef.current = true;
      map.setView([latitude, longitude], Math.max(map.getZoom(), 16), {
        animate: true,
      });
    }
  }, [latitude, longitude]);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = searchText.trim();
    if (!q) return;
    setSearching(true);
    setStatusMsg("");
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=id&q=${encodeURIComponent(
          q
        )}`,
        {
          headers: { Accept: "application/json" },
        }
      );
      if (!res.ok) throw new Error("Pencarian gagal.");
      const data: SearchResult[] = await res.json();
      setResults(data);
      if (data.length === 0) {
        setStatusMsg("Lokasi tidak ditemukan. Coba kata kunci nama jalan atau kecamatan.");
      }
    } catch {
      setStatusMsg("Gagal mencari lokasi. Geser peta secara manual untuk memilih titik.");
    } finally {
      setSearching(false);
    }
  }

  function handleSelectResult(item: SearchResult) {
    const lat = Number(Number(item.lat).toFixed(6));
    const lng = Number(Number(item.lon).toFixed(6));
    setResults([]);
    setSearchText("");
    setStatusMsg("");
    if (mapRef.current) {
      suppressMoveRef.current = true;
      mapRef.current.setView([lat, lng], 17, { animate: true });
    }
    onChange(lat, lng, item.display_name);
  }

  function handleLocateMe() {
    if (!navigator.geolocation) {
      setStatusMsg("Browser tidak mendukung GPS.");
      return;
    }
    setLocating(true);
    setStatusMsg("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        if (mapRef.current) {
          suppressMoveRef.current = true;
          mapRef.current.setView([lat, lng], 17, { animate: true });
        }
        onChange(lat, lng);
        setLocating(false);
      },
      () => {
        setStatusMsg("Izin lokasi ditolak atau GPS tidak aktif. Geser peta manual.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-1.5">
        <div className="relative flex-1">
          <Input
            type="text"
            enterKeyHint="search"
            placeholder="Cari alamat / nama tempat..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.keyCode === 229) {
                  return;
                }
                handleSearch(e);
              }
            }}
            className="h-11 text-xs pr-11"
          />
          <button
            type="button"
            onClick={handleSearch}
            disabled={searching}
            aria-label="Cari lokasi"
            className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          >
            {searching ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
          </button>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={handleLocateMe}
          disabled={locating}
          title="Gunakan lokasi GPS saat ini"
        >
          {locating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <LocateFixed className="h-3.5 w-3.5 text-primary" />
          )}
          GPS
        </Button>
      </div>

      {results.length > 0 && (
        <div className="max-h-36 overflow-y-auto rounded-lg border border-border bg-card divide-y divide-border text-xs">
          {results.map((item) => (
            <button
              key={item.place_id}
              type="button"
              onClick={() => handleSelectResult(item)}
              className="flex w-full items-start gap-2 px-2.5 py-2 text-left hover:bg-secondary cursor-pointer"
            >
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="line-clamp-2 text-foreground">{item.display_name}</span>
            </button>
          ))}
        </div>
      )}

      {statusMsg && (
        <p role="alert" className="text-xs text-warning">
          {statusMsg}
        </p>
      )}

      <div className="relative h-56 w-full overflow-hidden rounded-lg border border-border bg-secondary">
        <div ref={containerRef} className="h-full w-full z-0" />
        {/* Pin tetap di tengah layar seperti aplikasi e-commerce */}
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="-translate-y-4 flex flex-col items-center">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md ring-2 ring-white">
              <MapPin className="h-4 w-4" />
            </div>
            <div className="h-1.5 w-1.5 rounded-full bg-black/40 mt-0.5" />
          </div>
        </div>
      </div>

      <p className="text-[11px] text-muted-foreground">
        Geser peta atau ketuk lokasi tujuan agar pin hijau tepat di titik cabang.
      </p>
    </div>
  );
}
