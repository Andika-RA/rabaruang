// The board being explored, the loaded text reader, and the camera's last check
// numbers for the developer menu. One of each is all the app needs; the home
// screen owns the model so it is loaded only once.

import type { Reading, Recognize } from "./read-board";

let current: Reading | null = null;
let recognizer: Recognize | null = null;
let numbers = "";

export const setReading = (reading: Reading) => {
  current = reading;
};
export const getReading = () => current;

export const setRecognizer = (recognize: Recognize | null) => {
  recognizer = recognize;
};
export const getRecognizer = () => recognizer;

export const setNumbers = (text: string) => {
  numbers = text;
};
export const getNumbers = () => numbers;
