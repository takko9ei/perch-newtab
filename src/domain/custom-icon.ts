export const maxIconBytes = 256 * 1024;

export interface CustomIcon {
  source: "custom";
  dataUrl: string;
}

const dataUrlPattern =
  /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/u;
const sizeLimit = Math.ceil(maxIconBytes / 3) * 4;

function imageType(header: string) {
  if (header.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (header.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (header.startsWith("RIFF") && header.slice(8, 12) === "WEBP") {
    return "image/webp";
  }
}

function parseDataUrl(dataUrl: unknown) {
  if (typeof dataUrl !== "string" || dataUrl.length > sizeLimit + 24) return;
  const match = dataUrlPattern.exec(dataUrl);
  if (!match) return;
  const [, type, base64] = match;
  const padding = base64.endsWith("==") ? 2 : Number(base64.endsWith("="));
  if (base64.length % 4 || (base64.length / 4) * 3 - padding > maxIconBytes) {
    return;
  }
  if (imageType(atob(base64.slice(0, 16))) === type) return { type, base64 };
}

export function isCustomIcon(value: unknown): value is CustomIcon {
  return (
    typeof value === "object" &&
    value !== null &&
    "source" in value &&
    value.source === "custom" &&
    "dataUrl" in value &&
    Boolean(parseDataUrl(value.dataUrl))
  );
}

export function binaryString(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return binary;
}

export function makeCustomIcon(bytes: Uint8Array): CustomIcon | undefined {
  if (bytes.length > maxIconBytes) return;
  const type = imageType(binaryString(bytes.subarray(0, 12)));
  if (type) {
    return {
      source: "custom",
      dataUrl: `data:${type};base64,${btoa(binaryString(bytes))}`,
    };
  }
}

export async function canDecodeIcon(icon: CustomIcon): Promise<boolean> {
  const data = parseDataUrl(icon.dataUrl);
  if (!data) return false;
  try {
    const bytes = Uint8Array.from(atob(data.base64), (byte) =>
      byte.charCodeAt(0),
    );
    const bitmap = await createImageBitmap(
      new Blob([bytes], { type: data.type }),
    );
    bitmap.close();
    return true;
  } catch {
    return false;
  }
}

export async function verifyCustomIcons(
  icons: Iterable<CustomIcon>,
): Promise<boolean> {
  const verified = new Set<string>();
  for (const icon of icons) {
    if (verified.has(icon.dataUrl)) continue;
    if (!(await canDecodeIcon(icon))) return false;
    verified.add(icon.dataUrl);
  }
  return true;
}
