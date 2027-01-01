"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, MapPin, SwitchCamera, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  captureAndWatermarkFromVideo,
  type CompressedPhotoResult,
} from "@/lib/image-compress";

interface GpsSnapshot {
  lat: number;
  lon: number;
  location: string | null;
}

interface LiveCameraCaptureProps {
  branchName: string;
  subjectLabel?: string;
  includeGps?: boolean;
  defaultFacingMode?: "environment" | "user";
  previewUrl: string;
  sizeKb: number;
  buttonLabel: string;
  retakeLabel: string;
  onCapture: (result: CompressedPhotoResult) => void;
  onError?: (message: string) => void;
  onBusyChange?: (busy: boolean) => void;
}

export function LiveCameraCapture({
  branchName,
  subjectLabel,
  includeGps = false,
  defaultFacingMode = "environment",
  previewUrl,
  sizeKb,
  buttonLabel,
  retakeLabel,
  onCapture,
  onError,
  onBusyChange,
}: LiveCameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const gpsPromiseRef = useRef<Promise<GpsSnapshot | null> | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [facingMode, setFacingMode] = useState<"environment" | "user">(
    defaultFacingMode
  );
  const [starting, setStarting] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [localError, setLocalError] = useState("");
  const [gpsStatus, setGpsStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [gpsInfo, setGpsInfo] = useState<GpsSnapshot | null>(null);

  const isGpsLoading = includeGps && gpsStatus === "loading";
  const isMediaBusy = cameraOpen || starting || capturing || isGpsLoading;

  useEffect(() => {
    onBusyChange?.(isMediaBusy);
  }, [isMediaBusy, onBusyChange]);

  useEffect(() => {
    return () => {
      onBusyChange?.(false);
    };
  }, [onBusyChange]);

  function fetchGpsSnapshot(): Promise<GpsSnapshot | null> {
    if (!includeGps || typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus("error");
      return Promise.resolve(null);
    }
    setGpsStatus("loading");
    const promise = new Promise<GpsSnapshot | null>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          let location: string | null = null;
          try {
            const res = await fetch(
              `/api/geocode/reverse?lat=${encodeURIComponent(
                lat.toFixed(6)
              )}&lon=${encodeURIComponent(lon.toFixed(6))}`
            );
            if (res.ok) {
              const data = (await res.json()) as { location?: string | null };
              location = data.location || null;
            }
          } catch {
            // Abaikan jika reverse geocode gagal, koordinat tetap ditampilkan
          }
          const snap: GpsSnapshot = { lat, lon, location };
          setGpsInfo(snap);
          setGpsStatus("ready");
          resolve(snap);
        },
        () => {
          setGpsInfo(null);
          setGpsStatus("error");
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
      );
    });
    gpsPromiseRef.current = promise;
    return promise;
  }

  function stopStream() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }

  useEffect(() => {
    if (cameraOpen && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [cameraOpen]);

  useEffect(() => {
    return () => stopStream();
  }, []);

  async function startCamera(mode: "environment" | "user") {
    setLocalError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      const msg =
        "Browser ini tidak mendukung kamera langsung atau halaman belum memakai HTTPS.";
      setLocalError(msg);
      onError?.(msg);
      return;
    }

    stopStream();
    setStarting(true);
    setCameraOpen(true);
    if (includeGps) {
      void fetchGpsSnapshot();
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      stopStream();
      setCameraOpen(false);
      const msg =
        "Izin kamera ditolak atau kamera tidak ditemukan. Izinkan akses kamera di browser untuk mengambil foto.";
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setStarting(false);
    }
  }

  async function handleSnap() {
    if (!videoRef.current || capturing) return;
    setCapturing(true);
    setLocalError("");
    try {
      let extraLines: string[] | undefined;
      if (includeGps) {
        const snap =
          gpsInfo ??
          (gpsPromiseRef.current
            ? await Promise.race([
                gpsPromiseRef.current,
                new Promise<null>((r) => setTimeout(() => r(null), 3000)),
              ])
            : await fetchGpsSnapshot());

        if (snap) {
          extraLines = [`GPS: ${snap.lat.toFixed(6)}, ${snap.lon.toFixed(6)}`];
          if (snap.location) {
            extraLines.push(snap.location);
          }
        } else {
          extraLines = ["GPS: Lokasi tidak tersedia"];
        }
      }

      const result = await captureAndWatermarkFromVideo(videoRef.current, {
        branchName,
        subjectLabel,
        extraLines,
      });
      stopStream();
      setCameraOpen(false);
      onCapture(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal mengambil foto.";
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setCapturing(false);
    }
  }

  function handleFlip() {
    const next = facingMode === "environment" ? "user" : "environment";
    setFacingMode(next);
    startCamera(next);
  }

  function handleClose() {
    stopStream();
    setCameraOpen(false);
  }

  return (
    <div className="space-y-2">
      {!cameraOpen ? (
        <Button
          type="button"
          variant="outline"
          className="w-full h-12 border-dashed"
          onClick={() => startCamera(facingMode)}
          disabled={starting}
        >
          <Camera className="h-4 w-4 text-primary" />
          {previewUrl ? retakeLabel : buttonLabel}
        </Button>
      ) : (
        <div className="overflow-hidden rounded-lg border border-primary bg-black">
          <div className="relative aspect-[4/3] w-full bg-black">
            <video
              ref={videoRef}
              playsInline
              autoPlay
              muted
              className="h-full w-full object-cover"
            />
            {starting && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-white">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Membuka kamera...
              </div>
            )}
          </div>
          {includeGps && (
            <div className="flex items-center gap-1.5 border-t border-border bg-secondary/70 px-2.5 py-1.5 text-xs text-muted-foreground">
              {gpsStatus === "loading" ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
              ) : (
                <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
              )}
              <span className="truncate">
                {gpsStatus === "loading"
                  ? "Mencari koordinat GPS & alamat..."
                  : gpsStatus === "ready" && gpsInfo
                  ? `${gpsInfo.lat.toFixed(6)}, ${gpsInfo.lon.toFixed(6)}${
                      gpsInfo.location ? ` • ${gpsInfo.location}` : ""
                    }`
                  : "GPS tidak aktif (foto tetap dapat diambil)"}
              </span>
            </div>
          )}
          <div className="flex items-center gap-2 bg-card p-2.5">
            <Button
              type="button"
              className="flex-1"
              onClick={handleSnap}
              disabled={starting || capturing || isGpsLoading}
            >
              {capturing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Memproses Foto...
                </>
              ) : isGpsLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Mengambil Lokasi...
                </>
              ) : (
                <>
                  <Camera className="h-4 w-4" />
                  Jepret Foto
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={handleFlip}
              disabled={starting || capturing}
              title="Balik kamera depan/belakang"
              aria-label="Balik kamera"
            >
              <SwitchCamera className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={handleClose}
              disabled={capturing}
              title="Tutup kamera"
              aria-label="Tutup kamera"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      {localError && (
        <p role="alert" className="text-xs text-destructive">
          {localError}
        </p>
      )}

      {!cameraOpen && previewUrl && (
        <div className="overflow-hidden rounded-lg border border-border bg-secondary">
          <img
            src={previewUrl}
            alt="Pratinjau foto kamera"
            className="max-h-72 w-full object-contain"
          />
          <div className="flex items-center justify-between gap-2 px-3 py-1 text-xs text-muted-foreground tabular-nums">
            <span>Foto kamera langsung • {sizeKb} KB</span>
            <button
              type="button"
              onClick={() => startCamera(facingMode)}
              className="inline-flex min-h-11 items-center px-2 font-semibold text-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md cursor-pointer"
            >
              Foto Ulang
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
