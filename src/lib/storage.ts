import crypto from "crypto";
import { Files } from "files-sdk";
import { neon } from "files-sdk/neon";

export const UPLOADS_BUCKET = "uploads";

export function isObjectStorageConfigured(): boolean {
  return Boolean(
    process.env.AWS_ACCESS_KEY_ID &&
      process.env.AWS_SECRET_ACCESS_KEY &&
      process.env.AWS_ENDPOINT_URL_S3 &&
      process.env.AWS_REGION
  );
}

let cachedFiles: Files | null = null;

export function getUploadsBucket(): Files {
  if (cachedFiles) return cachedFiles;
  cachedFiles = new Files({
    adapter: neon({ bucket: UPLOADS_BUCKET }),
  });
  return cachedFiles;
}

const ALLOWED_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);
const MAX_UPLOAD_BYTES = 1024 * 1024; // 1 MB batas setelah kompresi di browser

export async function uploadPhotoToStorage(
  fileBuffer: Buffer,
  contentType: string,
  folder: "attendance" | "reports"
): Promise<{ key: string; storage: "neon-object-storage" | "inline-fallback" }> {
  if (!ALLOWED_TYPES.has(contentType)) {
    throw new Error("Format foto harus WebP, JPEG, atau PNG.");
  }
  if (fileBuffer.byteLength > MAX_UPLOAD_BYTES) {
    throw new Error("Ukuran foto melebihi batas 1 MB setelah kompresi.");
  }

  if (!isObjectStorageConfigured()) {
    const base64 = fileBuffer.toString("base64");
    return {
      key: `data:${contentType};base64,${base64}`,
      storage: "inline-fallback",
    };
  }

  const ext =
    contentType === "image/webp"
      ? "webp"
      : contentType === "image/png"
      ? "png"
      : "jpg";
  const now = new Date();
  const ym = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const randomId = crypto.randomBytes(8).toString("hex");
  const key = `${folder}/${ym}/${Date.now()}-${randomId}.${ext}`;

  const files = getUploadsBucket();
  await files.upload(key, fileBuffer, { contentType });

  return {
    key,
    storage: "neon-object-storage",
  };
}

export async function resolvePhotoUrl(
  storedKeyOrUrl: string | null | undefined
): Promise<string | null> {
  if (!storedKeyOrUrl) return null;
  if (
    storedKeyOrUrl.startsWith("http://") ||
    storedKeyOrUrl.startsWith("https://") ||
    storedKeyOrUrl.startsWith("data:")
  ) {
    return storedKeyOrUrl;
  }
  if (!isObjectStorageConfigured()) return storedKeyOrUrl;

  const files = getUploadsBucket();
  return files.url(storedKeyOrUrl, { expiresIn: 3600 });
}

export async function fetchPhotoBuffer(
  storedKeyOrUrl: string | null | undefined
): Promise<Buffer | null> {
  if (!storedKeyOrUrl) return null;
  try {
    if (storedKeyOrUrl.startsWith("data:")) {
      const commaIdx = storedKeyOrUrl.indexOf(",");
      if (commaIdx === -1) return null;
      return Buffer.from(storedKeyOrUrl.slice(commaIdx + 1), "base64");
    }
    const url = await resolvePhotoUrl(storedKeyOrUrl);
    if (!url || (!url.startsWith("http://") && !url.startsWith("https://"))) {
      return null;
    }
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
}

export async function deletePhotoFromStorage(
  storedKeyOrUrl: string | null | undefined
): Promise<void> {
  if (
    !storedKeyOrUrl ||
    storedKeyOrUrl.startsWith("http://") ||
    storedKeyOrUrl.startsWith("https://") ||
    storedKeyOrUrl.startsWith("data:") ||
    !isObjectStorageConfigured()
  ) {
    return;
  }
  try {
    const files = getUploadsBucket();
    await files.delete(storedKeyOrUrl);
  } catch {
    // Abaikan jika objek sudah terhapus di bucket
  }
}
