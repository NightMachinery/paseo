// YPaseo fork: see YPASEO.md.
import { Image } from "react-native";
import type { ImageDecoder } from "@/components/markdown/image-decoding";

export const measurePicture: ImageDecoder = (uri, success, failure) =>
  Image.getSize(uri, success, failure);
