// Client-side image preparation: decode, downscale to a bounded long edge,
// and re-encode as WebP (JPEG fallback) so uploads stay small and strip
// original metadata. Runs only in the browser.

export const MAX_IMAGE_DIMENSION_PX = 2048;
export const MAX_COMPRESSED_IMAGE_BYTES = 3 * 1024 * 1024;
export const MAX_IMAGES_PER_MESSAGE = 4;

const ACCEPTED_INPUT_MIME_TYPES = new Set([
  "image/avif",
  "image/bmp",
  "image/gif",
  "image/heic",
  "image/heif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export type CompressedImage = {
  blob: Blob;
  byteSize: number;
  height: number;
  mimeType: "image/jpeg" | "image/webp";
  originalName: string;
  width: number;
};

export class ImageCompressionError extends Error {
  constructor(message: string) {
    super(message);
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
) {
  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, mimeType, quality);
  });
}

export async function compressImageFile(
  file: File,
): Promise<CompressedImage> {
  if (!ACCEPTED_INPUT_MIME_TYPES.has(file.type)) {
    throw new ImageCompressionError(
      "この形式の画像には対応していません。JPEG/PNG/WebPなどを選択してください。",
    );
  }

  let bitmap: ImageBitmap;

  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ImageCompressionError("画像を読み込めませんでした。");
  }

  try {
    const scale = Math.min(
      1,
      MAX_IMAGE_DIMENSION_PX / Math.max(bitmap.width, bitmap.height),
    );
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");

    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");

    if (!context) {
      throw new ImageCompressionError("画像を変換できませんでした。");
    }

    // Transparent PNGs land on white instead of black when flattened to JPEG.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);

    let mimeType: CompressedImage["mimeType"] = "image/webp";
    let blob = await canvasToBlob(canvas, "image/webp", 0.85);

    if (!blob || blob.type !== "image/webp") {
      mimeType = "image/jpeg";
      blob = await canvasToBlob(canvas, "image/jpeg", 0.85);
    }

    if (!blob) {
      throw new ImageCompressionError("画像を変換できませんでした。");
    }

    if (blob.size > MAX_COMPRESSED_IMAGE_BYTES) {
      // Photographic screenshots at 2048px rarely exceed the cap; one lower
      // quality retry before giving up.
      const retry = await canvasToBlob(canvas, mimeType, 0.7);

      if (retry && retry.size <= MAX_COMPRESSED_IMAGE_BYTES) {
        blob = retry;
      } else {
        throw new ImageCompressionError(
          "圧縮後も画像が大きすぎます。小さい画像を選択してください。",
        );
      }
    }

    return {
      blob,
      byteSize: blob.size,
      height,
      mimeType,
      originalName: file.name,
      width,
    };
  } finally {
    bitmap.close();
  }
}
