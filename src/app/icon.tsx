import { ImageResponse } from "next/og";
import { AppIconImage } from "@/lib/app-icon";

/** App icons for the browser tab and the install-to-home-screen manifest. */
export function generateImageMetadata() {
  return [192, 512].map((size) => ({
    id: String(size),
    size: { width: size, height: size },
    contentType: "image/png",
  }));
}

export default async function Icon({ id }: { id: Promise<string> }) {
  const size = Number(await id);
  return new ImageResponse(<AppIconImage size={size} padded />, {
    width: size,
    height: size,
  });
}
