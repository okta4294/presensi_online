"use client";

export interface WatermarkOptions {
  branchName: string;
  subjectLabel?: string;
  maxDimension?: number;
  targetMaxBytes?: number;
}

export interface CompressedPhotoResult {
  file: File;
  previewUrl: string;
  sizeKb: number;
  mimeType: string;
}

function getWibWatermarkTime(): string {
  const now = new Date();
  const datePart = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(now);
  const timePart = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(now);
  return `${datePart} • ${timePart} WIB`;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function watermarkAndCompressCanvas(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  options: WatermarkOptions
): Promise<CompressedPhotoResult> {
  const maxDimension = options.maxDimension ?? 960;
  const targetMaxBytes = options.targetMaxBytes ?? 140 * 1024;

  let width = srcWidth;
  let height = srcHeight;
  if (width > maxDimension || height > maxDimension) {
    const ratio = Math.min(maxDimension / width, maxDimension / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Browser tidak mendukung pemrosesan gambar.");

  ctx.drawImage(source, 0, 0, width, height);

  const fontSize = Math.max(13, Math.round(width * 0.026));
  const lineHeight = Math.round(fontSize * 1.35);
  const lines = [getWibWatermarkTime(), `Cabang: ${options.branchName}`];
  if (options.subjectLabel) lines.push(options.subjectLabel);

  const padX = Math.round(fontSize * 0.8);
  const padY = Math.round(fontSize * 0.55);
  const boxHeight = lines.length * lineHeight + padY * 2;

  ctx.fillStyle = "rgba(18, 18, 16, 0.72)";
  ctx.fillRect(0, height - boxHeight, width, boxHeight);

  ctx.fillStyle = "#fafaf9";
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.textBaseline = "top";

  lines.forEach((line, idx) => {
    ctx.fillText(line, padX, height - boxHeight + padY + idx * lineHeight);
  });

  let mimeType = "image/webp";
  let blob = await canvasToBlob(canvas, mimeType, 0.72);
  if (!blob || blob.type !== "image/webp") {
    mimeType = "image/jpeg";
    blob = await canvasToBlob(canvas, mimeType, 0.72);
  }

  for (const q of [0.58, 0.45, 0.35]) {
    if (!blob || blob.size <= targetMaxBytes) break;
    const nextBlob = await canvasToBlob(canvas, mimeType, q);
    if (nextBlob) blob = nextBlob;
  }

  if (!blob) throw new Error("Gagal mengompresi foto.");

  const ext = mimeType === "image/webp" ? "webp" : "jpg";
  const file = new File([blob], `presensi-${Date.now()}.${ext}`, {
    type: mimeType,
  });

  return {
    file,
    previewUrl: URL.createObjectURL(file),
    sizeKb: Math.max(1, Math.round(file.size / 1024)),
    mimeType,
  };
}

export async function captureAndWatermarkFromVideo(
  video: HTMLVideoElement,
  options: WatermarkOptions
): Promise<CompressedPhotoResult> {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) {
    throw new Error("Kamera belum siap. Tunggu sebentar lalu jepret lagi.");
  }
  return watermarkAndCompressCanvas(video, width, height, options);
}
