"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, SwitchCamera, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  captureAndWatermarkFromVideo,
  type CompressedPhotoResult,
} from "@/lib/image-compress";

interface LiveCameraCaptureProps {
  branchName: string;
  subjectLabel?: string;
  defaultFacingMode?: "environment" | "user";
  previewUrl: string;
  sizeKb: number;
  buttonLabel: string;
  retakeLabel: string;
  onCapture: (result: CompressedPhotoResult) => void;
  onError?: (message: string) => void;
}

export function LiveCameraCapture({
  branchName,
  subjectLabel,
  defaultFacingMode = "environment",
  previewUrl,
  sizeKb,
  buttonLabel,
  retakeLabel,
  onCapture,
  onError,
}: LiveCameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [facingMode, setFacingMode] = useState<"environment" | "user">(
    defaultFacingMode
  );
  const [starting, setStarting] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [localError, setLocalError] = useState("");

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
      const result = await captureAndWatermarkFromVideo(videoRef.current, {
        branchName,
        subjectLabel,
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
          <div className="flex items-center gap-2 bg-card p-2.5">
            <Button
              type="button"
              className="flex-1"
              onClick={handleSnap}
              disabled={starting || capturing}
            >
              {capturing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Memproses...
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
