// The board being explored, and the loaded text reader. One of each is all the
// prototype needs; the home screen owns the model so it is loaded only once.

import type { Reading, Recognize } from "./read-board";

let current: Reading | null = null;
let recognizer: Recognize | null = null;

export const setReading = (reading: Reading) => {
  current = reading;
};
export const getReading = () => current;

export const setRecognizer = (recognize: Recognize | null) => {
  recognizer = recognize;
};
export const getRecognizer = () => recognizer;
