import assert from "node:assert/strict";
import { test } from "node:test";
import { brandPalette, findColors } from "../src/lib/gradients/brand";

const light = (hex: string) =>
	[0.2126, 0.7152, 0.0722].reduce(
		(sum, weight, i) =>
			sum +
			weight *
				(Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255) ** 2.2,
		0,
	);

test("brand colours survive exactly in a dark to light ramp of six", () => {
	for (const colors of [
		["#e11d48", "#0ea5e9"],
		["#ffd400", "#1a1a40"],
		["#336699"],
		["#000000"],
		["#ffffff"],
		["#ffffff", "#000000"],
		["#ff0000", "#00ff00", "#0000ff"],
		["#111111", "#222222", "#333333", "#444444", "#555555", "#666666"],
	]) {
		const { palette, locks } = brandPalette(colors);
		assert.equal(palette.length, 6);
		for (const hex of palette) assert.match(hex, /^#[\da-f]{6}$/);
		assert.deepEqual(
			palette.filter((_, i) => locks[i]).sort(),
			[...colors].sort(),
		);
	}
	const { palette } = brandPalette(["#e11d48", "#0ea5e9"]);
	assert.deepEqual(palette.slice(2, 4), ["#e11d48", "#0ea5e9"]);
	for (let i = 1; i < 6; i++)
		assert.ok(light(palette[i]) > light(palette[i - 1]), palette.join(" "));
	assert.equal(new Set(palette).size, 6);
});

test("HEX codes are found in brand notes and nowhere else", () => {
	assert.deepEqual(
		findColors("Primary: #E11D48, accent (0EA5E9)\n#fff; again #e11d48"),
		["#e11d48", "#0ea5e9", "#ffffff"],
	);
	for (const text of ["", "crimson", "#ff", "#12345678", "id-1234567", "#ggg"])
		assert.deepEqual(findColors(text), [], text);
	assert.equal(findColors("#111 #222 #333 #444 #555 #666 #777 #888").length, 6);
});
