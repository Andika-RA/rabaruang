import { expect, test } from "bun:test";
import { linkParams, ocrRequested, photoFromParams } from "./photo-link";

test("a test link is decoded by hand, hash and repeats included", () => {
  const params = linkParams("rabaruang://?photo=file%3A%2F%2F%2Fdata%2Fimage.png&width=899&width=1&nama=Raba+Ruang#layar");
  expect(params).toEqual({ photo: "file:///data/image.png", width: "899", nama: "Raba Ruang" });
  expect(linkParams("rabaruang://board")).toEqual({});
  expect(linkParams(null)).toEqual({});
  expect(linkParams("rabaruang://?nama=%E0%A4%A")).toEqual({ nama: "%E0%A4%A" });
});

test("the text reader can be asked for by link", () => {
  expect(ocrRequested("rabaruang://?photo=file:///a.png&ocr=1")).toBe(true);
  expect(ocrRequested("rabaruang://?ocr=true")).toBe(true);
  expect(ocrRequested("rabaruang://?ocr=0")).toBe(false);
  expect(ocrRequested("rabaruang://?photo=file:///a.png")).toBe(false);
  expect(ocrRequested(null)).toBe(false);
});

test("a test photo must be a local file with usable sides", () => {
  expect(photoFromParams({ photo: "file:///cache/image.png", width: "899", height: "1599" })).toEqual({ uri: "file:///cache/image.png", width: 899, height: 1599 });
  expect(photoFromParams({ photo: "file:///cache/image.png" })).toEqual({ uri: "file:///cache/image.png", width: undefined, height: undefined });
  expect(photoFromParams({ photo: "file:///cache/image.png", width: "0", height: "-3" })).toEqual({ uri: "file:///cache/image.png", width: undefined, height: undefined });
  expect(photoFromParams({ photo: "https://contoh.test/papan.png" })).toBeNull();
  expect(photoFromParams({ photo: "  " })).toBeNull();
  expect(photoFromParams({})).toBeNull();
});