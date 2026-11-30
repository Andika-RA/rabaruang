// One photo from the gallery, read exactly like a camera frame: pick it, read
// it, then delete the copy the picker made. Home and the camera screen both
// call this, so the two ways in cannot drift.

import * as ImagePicker from "expo-image-picker";
import { Image } from "react-native";
import { forget, readPhoto, type Reading, type Recognize } from "./read-board";

export type PhotoSource = { uri: string; width: number; height: number };

export type PhotoPick =
  | { kind: "cancelled" }
  | { kind: "read"; reading: Reading }
  | { kind: "failed"; message: string };

// Always maximum quality. Below 1 Android re-encodes the pixels and writes the
// EXIF rotation over them again, so the reader would see the photo rotated
// twice; at 1 the picker copies the original bytes.
const OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], allowsEditing: false, quality: 1 };

// The picker normally reports the size itself; a rare 0 is measured instead.
export async function photoSource(uri: string, width?: number, height?: number): Promise<PhotoSource> {
  if (width && height && width > 0 && height > 0) return { uri, width, height };
  const size = await Image.getSize(uri);
  if (!(size.width > 0 && size.height > 0)) throw new Error("Ukuran foto tidak diketahui.");
  return { uri, width: size.width, height: size.height };
}

export async function pickAndRead(recognize: Recognize): Promise<PhotoPick> {
  let asset: ImagePicker.ImagePickerAsset | null = null;
  try {
    const result = await ImagePicker.launchImageLibraryAsync(OPTIONS);
    if (result.canceled) return { kind: "cancelled" };
    asset = result.assets[0] ?? null;
    if (!asset) return { kind: "cancelled" };
    const source = await photoSource(asset.uri, asset.width, asset.height);
    return { kind: "read", reading: await readPhoto(source, recognize) };
  } catch (error) {
    if (__DEV__) console.log("RabaRuang photo:", error);
    return { kind: "failed", message: "Foto tidak bisa dibaca. Coba pilih foto lain." };
  } finally {
    // Only after readPhoto settles: it re-opens the picked file to read the
    // axis numbers and the marks beside them again.
    if (asset) forget(asset.uri);
  }
}