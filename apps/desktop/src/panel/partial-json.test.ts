import { expect, test } from "bun:test";
import { parsePartialJson } from "./partial-json.ts";

test("complete json parses as is", () => {
  expect(parsePartialJson('{"a":1,"b":[1,2]}')).toEqual({ a: 1, b: [1, 2] });
});

test("open string and arrays are closed", () => {
  expect(parsePartialJson('{"text":"I haven\'t had ti')).toEqual({ text: "I haven't had ti" });
  expect(parsePartialJson('{"versions":[{"label":"Neutral","text":"I\'ll be')).toEqual({ versions: [{ label: "Neutral", text: "I'll be" }] });
});

test("dangling keys fall back to the last complete field", () => {
  expect(parsePartialJson('{"term":"nitpick","ipa":')).toEqual({ term: "nitpick", ipa: null });
  expect(parsePartialJson('{"term":"nitpick","ip')).toEqual({ term: "nitpick" });
});

test("nothing useful yet", () => {
  expect(parsePartialJson("")).toBeNull();
  expect(parsePartialJson("hello")).toBeNull();
});
