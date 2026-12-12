import assert from "node:assert/strict";
import { test } from "node:test";
import { minimumContrast } from "../src/components/studio/contrast";
import { rotationHandle } from "../src/components/studio/geometry";
import { PRESETS } from "../src/lib/gradients";

test("mobile rotation targets stay inside the frame for every preset and at its corners", () => {
	for (const {
		document: { field },
	} of PRESETS) {
		assert.ok(field);
		for (const [width, height] of [
			[88.6, 157.5],
			[77, 136],
			[320, 137],
		]) {
			for (const [x, y] of [
				[field.x, field.y],
				[0, 0],
				[0, 100],
				[100, 0],
				[100, 100],
			]) {
				const { left, top, length } = rotationHandle(
					width,
					height,
					x,
					y,
					field.angle,
				);
				assert.ok(left >= 18 && left <= width - 18);
				assert.ok(top >= 18 && top <= height - 18);
				assert.ok(length >= 32);
			}
		}
	}
});

test("contrast considers each occupied line only and clips to the image", () => {
	const data = new Uint8ClampedArray([
		0, 0, 0, 255, 255, 255, 255, 255, 128, 128, 128, 255,
	]);
	const image = { width: 3, height: 1, data };
	const black = { left: -5, top: -1, right: 1, bottom: 3 };
	const white = { ...black, left: 1, right: 2 };
	const grey = { ...black, left: 2, right: 3 };
	assert.equal(minimumContrast(image, [black], "light"), 21);
	assert.equal(minimumContrast(image, [white], "dark"), 21);
	assert.equal(minimumContrast(image, [white, black], "dark"), 1);
	assert.equal(
		minimumContrast(image, [black, grey], "light")?.toFixed(2),
		"3.95",
	);
	assert.equal(minimumContrast(image, [], "dark"), null);
});
