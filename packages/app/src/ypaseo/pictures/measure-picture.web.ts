// YPaseo fork: see YPASEO.md. React Native Web's Image.getSize sends a referrer, which would tell
// the picture's site where the reader has YPaseo open.
import type { ImageDecoder } from "@/components/markdown/image-decoding";

export const measurePicture: ImageDecoder = (uri, success, failure) => {
  const image = new window.Image();
  image.referrerPolicy = "no-referrer";
  image.addEventListener("load", () => success(image.naturalWidth, image.naturalHeight));
  image.addEventListener("error", failure);
  image.src = uri;
};
