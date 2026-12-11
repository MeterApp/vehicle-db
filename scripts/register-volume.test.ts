import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  compilePopularity,
  loadRegisterVolumes,
  popularityBucket,
  VolumeCounter,
  writeRegisterVolume,
  type RegisterVolume,
} from "./register-volume";

const volume = (sourceId: string, models: RegisterVolume["models"]): RegisterVolume => ({
  sourceId,
  sourceUrl: "https://example.test/register",
  retrievedAt: "2026-12-11",
  basis: "vehicles",
  models,
});

describe("popularityBucket", () => {
  it("gives the largest count 15 and drops one bucket per halving, never below 1", () => {
    expect(popularityBucket(1000, 1000)).toBe(15);
    expect(popularityBucket(501, 1000)).toBe(15);
    expect(popularityBucket(500, 1000)).toBe(14);
    expect(popularityBucket(250, 1000)).toBe(13);
    expect(popularityBucket(1, 1_000_000)).toBe(1);
  });

  it("is 0 when nothing was counted", () => {
    expect(popularityBucket(0, 1000)).toBe(0);
    expect(popularityBucket(5, 0)).toBe(0);
  });
});

describe("compilePopularity", () => {
  const makeIds = new Map([["FORD", 1], ["PERODUA", 2], ["HONDA", 3]]);
  const input = { makeId: (_sourceId: string, makeName: string) => makeIds.get(makeName) };

  it("ranks each register against its own largest and keeps a model's best register", () => {
    const popularity = compilePopularity(
      [
        volume("big", [["FORD", "FIESTA", 2, 1_000_000], ["HONDA", "CIVIC", 2, 250_000], ["PERODUA", "MYVI", 2, 10]]),
        volume("small", [["PERODUA", "MYVI", 2, 5_000], ["HONDA", "CIVIC", 2, 2_500]]),
      ],
      input,
    );
    expect(popularity.models.get("1\u0000FIESTA\u00002")).toBe(15);
    expect(popularity.models.get("2\u0000MYVI\u00002")).toBe(15);
    expect(popularity.models.get("3\u0000CIVIC\u00002")).toBe(14);
    expect(popularity.makes.get(1)).toBe(15);
    expect(popularity.makes.get(2)).toBe(15);
  });

  it("keeps vehicle types apart, adds up spellings of one name and skips makes the catalog lacks", () => {
    const popularity = compilePopularity(
      [volume("big", [["HONDA", "Civic", 2, 600], ["HONDA", "CIVIC", 2, 400], ["HONDA", "CIVIC", 1, 1], ["NOBODY", "X", 2, 9_999]])],
      input,
    );
    expect(popularity.models.get("3\u0000CIVIC\u00002")).toBe(15);
    expect(popularity.models.get("3\u0000CIVIC\u00001")).toBe(6);
    expect(popularity.models.size).toBe(2);
    expect(popularity.makes.size).toBe(1);
  });
});

describe("writeRegisterVolume", () => {
  it("writes sorted rows, one per line, and only for models the snapshot publishes", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "register-volume-"));
    try {
      const counter = new VolumeCounter();
      counter.add("HONDA", "CIVIC", 2, 3);
      counter.add("HONDA", "CIVIC", 2, 4);
      counter.add("FORD", "FIESTA", 2, 9);
      counter.add("FORD", "UNPUBLISHED", 2, 5);
      counter.add("FORD", "NONE", 2, 0);
      const outPath = path.join(directory, "register.json");
      const { models: _models, ...head } = volume("register", []);
      writeRegisterVolume(outPath, head, counter, {
        makes: [{ make_id: 10, make_name: "FORD" }, { make_id: 11, make_name: "HONDA" }],
        modelNames: ["CIVIC", "FIESTA"],
        models: [[2020, 10, 100, 1, 2], [2020, 11, 101, 0, 2]],
      });
      expect(loadRegisterVolumes(directory)).toEqual([
        volume("register", [["FORD", "FIESTA", 2, 9], ["HONDA", "CIVIC", 2, 7]]),
      ]);
      expect(fs.readFileSync(outPath, "utf8").split("\n")).toContain('    ["FORD","FIESTA",2,9],');
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});
