import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, describe, test } from "node:test";
import { chromium, webkit } from "playwright";
import { preview } from "vite";

let server, origin;
before(async () => {
	server = await preview({
		configFile: false,
		logLevel: "silent",
		preview: { host: "127.0.0.1", port: 0 },
	});
	origin = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(async () => await server?.close());

const button = (p, name) => p.getByRole("button", { name, exact: true });
const click = (p, name) => button(p, name).click();
const preset = async (p, text) => {
	if (!(await p.getByRole("region", { name: "Preset library" }).isVisible()))
		await click(p, "Presets");
	await p.locator(".gp-preset__apply").filter({ hasText: text }).click();
};
const GROUPS = {
	site: /^Use on a site$/,
	image: /^(Save an image|Image or video)$/,
	project: /^Keep editing$/,
};
/** Picks a format in the export dialog, opening the group that holds it. */
const format = async (p, name) => {
	const group = ["PNG", "WebP", "SVG", "Looping MP4"].includes(name)
		? "image"
		: name === "JSON"
			? "project"
			: "site";
	await p.getByRole("button", { name: GROUPS[group] }).click();
	// JSON is alone in its group, so it needs no second choice.
	if (group !== "project") await click(p, name);
};
const gradientType = (p) =>
	p.getByRole("group", { name: "Gradient type" }).locator("input:checked");
const displayName = (p) => p.locator(".gp-dock__name").textContent();
const code = (p) => p.locator(".gp-export textarea").inputValue();
async function download(p, label) {
	const [file] = await Promise.all([
		p.waitForEvent("download"),
		click(p, label),
	]);
	return {
		name: file.suggestedFilename(),
		bytes: await readFile(await file.path()),
	};
}
async function pixels(page, bytes, type = "png") {
	return page.evaluate(
		async ({ data, type }) => {
			const image = new Image();
			image.src = `data:image/${type};base64,${data}`;
			await image.decode();
			const canvas = document.createElement("canvas");
			canvas.width = 64;
			canvas.height = 32;
			const ctx = canvas.getContext("2d");
			ctx.drawImage(image, 0, 0, 64, 32);
			const rgba = ctx.getImageData(0, 0, 64, 32).data;
			return {
				opaque: rgba.every((channel, i) => i % 4 !== 3 || channel === 255),
				minimum: Math.min(...rgba),
				size: [image.naturalWidth, image.naturalHeight],
			};
		},
		{ data: bytes.toString("base64"), type },
	);
}

for (const engine of [chromium, webkit]) {
	describe(engine.name(), () => {
		let browser;
		before(async () => {
			browser = await engine.launch(
				engine === chromium
					? {
							executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
							args: ["--enable-unsafe-swiftshader"],
						}
					: {},
			);
		});
		after(async () => await browser?.close());
		async function setup(t, init) {
			const ctx = await browser.newContext({
				viewport: { width: 1250, height: 800 },
				reducedMotion: "reduce",
			});
			ctx.setDefaultTimeout(15000);
			const errors = [];
			t.after(async () => {
				await ctx.close();
				assert.deepEqual(errors, []);
			});
			await ctx.route("https://**/*", (route) => route.abort());
			if (init) await ctx.addInitScript(init);
			const open = async (url = origin) => {
				const page = await ctx.newPage();
				page.on("pageerror", (error) => errors.push(error.message));
				await page.goto(url);
				await page.locator("canvas.gp-field-art").waitFor();
				return page;
			};
			return { page: await open(), open };
		}

		test("one panel separates browsing and editing without moving the artwork", async (t) => {
			const { page: p } = await setup(t);
			const presets = p.getByRole("region", { name: "Preset library" });
			const inspector = p.getByRole("region", { name: "Inspector" });
			assert.equal(await p.getByRole("complementary").count(), 1);
			assert.ok((await presets.isVisible()) && (await inspector.isHidden()));
			const skip = button(p, "Skip to artwork controls");
			await skip.press("Enter");
			assert.ok(
				await button(p, "Play motion").evaluate(
					(el) => el === document.activeElement,
				),
			);
			await p.getByLabel("Filter presets by category").selectOption("Patterns");
			assert.equal(await p.locator(".gp-preset").count(), 4);
			await p.locator(".gp-preset__thumb img").first().waitFor();
			await p.getByLabel("Search presets").fill("cafe");
			await preset(p, "Cafe checker");
			await skip.press("Enter");
			assert.ok(
				await button(p, "Preview headline text").evaluate(
					(el) => el === document.activeElement,
				),
			);
			await click(p, "Add Cafe checker to favorites");
			await click(p, "Favorites");
			await p.locator(".gp-preset:only-child").waitFor();
			const canvas = p.locator("canvas.gp-field-art");
			for (const [width, height] of [
				[1519, 922],
				[1024, 750],
				[844, 390],
				[375, 667],
				[320, 568],
			]) {
				await p.setViewportSize({ width, height });
				await click(p, "Presets");
				assert.equal(await p.getByLabel("Search presets").inputValue(), "cafe");
				assert.equal(
					await p.getByLabel("Filter presets by category").inputValue(),
					"Patterns",
				);
				assert.ok((await presets.isVisible()) && (await inspector.isHidden()));
				const initial = await canvas.boundingBox();
				await click(p, "Adjust");
				assert.ok((await inspector.isVisible()) && (await presets.isHidden()));
				assert.deepEqual(await canvas.boundingBox(), initial);
				// A phone shows one tool at a time, so the picker is a tap away.
				if (width <= 760 && height > 520) await click(p, "Type");
				assert.equal(await gradientType(p).inputValue(), "pattern");
				const pane = await p.locator("aside").boundingBox();
				assert.ok(
					pane.x + pane.width <= initial.x ||
						pane.y >= initial.y + initial.height,
				);
				assert.ok(
					await p.evaluate(() =>
						Array.from(
							document.querySelectorAll(
								"header.gp-toolbar,.gp-dock,aside,#gp-adjust",
							),
						).every((el) => el.scrollWidth <= el.clientWidth + 1),
					),
				);
			}
			await p.locator(".gp-type").filter({ hasText: "Still" }).click();
			await click(p, "Conic");
			await click(p, "Presets");
			assert.equal(await p.locator(".gp-preset").count(), 1);
			await click(p, "Adjust");
			assert.equal(
				await button(p, "Conic").getAttribute("aria-pressed"),
				"true",
			);
		});

		test("every gradient type is a tile, and touch keeps a colour and its lock apart", async (t) => {
			const { page: p } = await setup(t);
			await preset(p, "Paper moon");
			await click(p, "Adjust");
			assert.equal(await p.locator(".gp-type").count(), 12);
			assert.equal(await gradientType(p).inputValue(), "glow");
			await p.waitForFunction(
				() => document.querySelectorAll(".gp-type__thumb img").length === 12,
			);
			await gradientType(p).press("ArrowRight");
			assert.equal(await gradientType(p).inputValue(), "plane");
			await button(p, "Undo").click();
			assert.equal(await gradientType(p).inputValue(), "glow");
			// No two names on a row may touch, even on the narrowest panel.
			const gaps = await p.locator(".gp-type__name").evaluateAll((names) => {
				const boxes = names.map((el) => {
					const range = document.createRange();
					range.selectNodeContents(el);
					return range.getBoundingClientRect();
				});
				return boxes
					.slice(1)
					.flatMap((box, i) =>
						Math.abs(box.top - boxes[i].top) < 8
							? [box.left - boxes[i].right]
							: [],
					);
			});
			assert.equal(gaps.length, 10);
			assert.ok(Math.min(...gaps) >= 2, gaps.join());

			// The accent follows the artwork instead of staying one brand colour.
			const accent = () =>
				p.evaluate(() =>
					document.documentElement.style.getPropertyValue("--gp-accent"),
				);
			const moon = await accent();
			await preset(p, "Thin air");
			assert.notEqual(await accent(), moon);
			// Only Chromium can stand in for a finger here.
			if (engine !== chromium) return;
			const touch = await browser.newContext({
				viewport: { width: 390, height: 844 },
				isMobile: true,
				hasTouch: true,
			});
			t.after(() => touch.close());
			await touch.route("https://**/*", (route) => route.abort());
			const phone = await touch.newPage();
			await phone.goto(origin);
			await click(phone, "Adjust");
			const well = phone.locator(".gp-well").nth(1);
			await well.scrollIntoViewIfNeeded();
			const hits = await well.evaluate((el) => {
				const { left, top, width } = el.getBoundingClientRect();
				const at = (y) =>
					document
						.elementFromPoint(left + width / 2, top + y)
						.closest("input, button").tagName;
				return [at(4), at(44), at(52), at(88)];
			});
			assert.deepEqual(hits, ["INPUT", "INPUT", "BUTTON", "BUTTON"]);
		});

		for (const latestFirst of [true, false]) {
			test(`closing an idle tab preserves the newest draft, latest tab closed ${latestFirst ? "first" : "last"}`, async (t) => {
				const { page, open } = await setup(t);
				const second = await open();
				await preset(second, "Amber diffusion");
				await second.waitForFunction(
					() =>
						JSON.parse(localStorage.getItem("gradient-paradise:draft:v2"))
							?.document.name === "Amber diffusion",
				);
				for (const tab of latestFirst ? [second, page] : [page, second])
					await tab.close();
				assert.equal(await displayName(await open()), "Amber diffusion");
			});
		}

		test("conflicting changes in two tabs remain available after reopening", async (t) => {
			const { page: first, open } = await setup(t);
			const second = await open();
			for (const [page, name] of [
				[first, "Rosewater"],
				[second, "Amber diffusion"],
			]) {
				await preset(page, name);
				await page.waitForFunction(
					(name) =>
						JSON.parse(localStorage.getItem("gradient-paradise:draft:v2"))
							?.document.name === name,
					name,
				);
			}
			await first.close();
			await second.close();
			const p = await open();
			assert.equal(await displayName(p), "Amber diffusion");
			await click(p, "My gradients");
			const row = p.locator(".gp-project-row").filter({ hasText: "Rosewater" });
			assert.match(await row.textContent(), /Recovered/);
			await click(row, "Open");
			assert.equal(await displayName(p), "Rosewater");
		});

		test("lost export context is replaced before PNG capture and Mesh stays light at both edges", async (t) => {
			const { page: p } = await setup(t, () => {
				const original = HTMLCanvasElement.prototype.getContext;
				HTMLCanvasElement.prototype.getContext = function (...args) {
					const result = original.apply(this, args);
					if (args[0] === "webgl" && !this.isConnected)
						window.studioGL = result;
					return result;
				};
			});
			await p.waitForSelector(".gp-preset__thumb img");
			await preset(p, "Apricot air");
			await click(p, "Adjust");
			await p.getByRole("slider", { name: "Position X" }).press("Home");
			await p.locator("summary").click();
			await p.getByLabel("Export aspect ratio").selectOption("21:9");
			await click(p, "Export");
			await format(p, "PNG");
			await p.locator(".gp-png__preview img").waitFor();
			await p.evaluate(() => {
				window.oldGL = window.studioGL;
				window.oldGL.getExtension("WEBGL_lose_context").loseContext();
			});
			// The first size is already captured. Another one needs graphics again.
			await p.getByLabel("Size").selectOption("2560");
			await p.locator(".gp-dialog__meta", { hasText: /2560.*B$/ }).waitFor();
			const file = await download(p, "Download PNG");
			assert.equal(
				await p.evaluate(() => window.oldGL !== window.studioGL),
				true,
			);
			const sample = await pixels(p, file.bytes);
			assert.equal(sample.opaque, true);
			assert.ok(sample.minimum > 100);
			assert.deepEqual(sample.size, [2560, 1097]);
			await click(p, "Close export");
			await p.getByRole("slider", { name: "Position X" }).press("End");
			await click(p, "Export");
			await format(p, "PNG");
			const otherEdge = await download(p, "Download PNG");
			const otherSample = await pixels(p, otherEdge.bytes);
			assert.ok(otherSample.opaque && otherSample.minimum > 100);
		});

		test("all six PNG preview ratios fit on desktop and landscape, including long titles", async (t) => {
			const { page: p } = await setup(t);
			await preset(p, "Golden arches");
			await click(p, "Adjust");
			await p.locator("summary").click();
			await p.getByLabel("Artwork name").fill("W".repeat(60));
			for (const ratio of ["9:16", "4:5", "1:1", "16:10", "16:9", "21:9"]) {
				await p.getByLabel("Export aspect ratio").selectOption(ratio);
				await click(p, "Export");
				await format(p, "PNG");
				const img = p.locator(".gp-png__preview img");
				await img.waitFor();
				const [x, y] = ratio.split(":").map(Number);
				for (const [width, height] of [
					[1250, 800],
					[844, 390],
				]) {
					await p.setViewportSize({ width, height });
					const box = await img.boundingBox();
					assert.ok(Math.abs(box.width / box.height - x / y) < 0.01, ratio);
					const hit = await button(p, "Download PNG").evaluate((el) => {
						const r = el.getBoundingClientRect();
						return el.contains(
							document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
						);
					});
					assert.equal(hit, true, "Download must be visible and clickable");
					assert.ok(
						await p
							.locator("dialog[open]")
							.evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
					);
				}
				await p.setViewportSize({ width: 1250, height: 800 });
				await click(p, "Close export");
			}
		});

		test("full code, separate image, and CSS gradients match their labels", async (t) => {
			const { page: p } = await setup(t);
			await preset(p, "Daybreak paper");
			await click(p, "Export");
			await button(p, "Show full code").waitFor();
			assert.ok((await code(p)).length < 1000);
			const css = (await download(p, "Download CSS")).bytes.toString();
			const [, type, data] = css.match(
				/data:image\/(webp|png);base64,([A-Za-z0-9+/=]+)/,
			);
			const embedded = Buffer.from(data, "base64");
			const [width, height] = (await pixels(p, embedded, type)).size;
			assert.ok(Math.abs(width / height - 1.6) < 0.01);
			// Safari cannot write WebP, so its images stay larger.
			if (type === "webp") assert.ok(embedded.length < 400_000);
			await click(p, "Separate image");
			const asset = await download(
				p,
				type === "webp" ? "Download WebP" : "Download PNG",
			);
			assert.equal(asset.bytes.equals(embedded), true);
			assert.ok((await code(p)).includes(asset.name));
			await click(p, "CSS gradients");
			for (const type of ["CSS", "Tailwind v4"]) {
				await format(p, type);
				assert.match(await code(p), /linear-gradient/);
				assert.doesNotMatch(await code(p), /data:image/);
				const preview = p
					.locator(".gp-export__comparison figure")
					.last()
					.locator("div");
				assert.match(
					await preview.evaluate((el) => getComputedStyle(el).backgroundImage),
					/linear-gradient/,
				);
			}
			await format(p, "JSON");
			await p.keyboard.press("Control+z");
			assert.equal(JSON.parse(await code(p)).name, "Daybreak paper");
			await click(p, "Close export");
			assert.equal(await displayName(p), "Daybreak paper");
		});

		test("redo survives unchanged style, clean preview hides handles, and mobile editing keeps artwork visible", async (t) => {
			const { page: p } = await setup(t);
			await preset(p, "Daybreak paper");
			await click(p, "Adjust");
			await click(p, "Radial");
			await click(p, "Undo");
			await click(p, "Linear");
			assert.ok(await button(p, "Redo").isEnabled());
			await click(p, "Clean preview");
			assert.equal(await p.locator(".gp-field-handle").count(), 0);
			await p.keyboard.press("Escape");
			await preset(p, "Cobalt veil");
			await p.setViewportSize({ width: 375, height: 667 });
			await click(p, "Adjust");
			await click(p, "More");
			await p.getByLabel("Export aspect ratio").selectOption("9:16");
			assert.equal(
				await button(p, "Frame to 9:16 export ratio").getAttribute(
					"aria-pressed",
				),
				"true",
			);
			await p.getByRole("slider", { name: "Seed" }).scrollIntoViewIfNeeded();
			const knob = p.locator(".gp-field-handle--angle");
			await knob.click({ trial: true });
			const box = await p.locator("canvas").boundingBox(),
				target = await knob.boundingBox();
			assert.ok(box.y >= 0 && box.y + box.height < 667);
			assert.ok(
				target.x > box.x && target.x + target.width < box.x + box.width,
			);
			await button(p, "Expand artwork").click({ position: { x: 8, y: 8 } });
			await p.locator(".gp-focus-exit").waitFor();
			assert.ok((await p.locator("canvas").boundingBox()).height > box.height);
			await p.keyboard.press("Escape");
			await knob.click({ trial: true });
			await p.getByRole("slider", { name: "Seed" }).scrollIntoViewIfNeeded();
			await click(p, "Presets");
			await click(p, "Preview headline text");
			await p.locator(".gp-contrast").waitFor();
			const inspector = p.getByRole("region", { name: "Inspector" });
			assert.equal(await inspector.evaluate((el) => el.scrollTop), 0);
			const input = await p.getByLabel("Your headline").boundingBox();
			assert.ok(input.y > box.y + box.height && input.y + input.height < 667);
		});

		test("projects preserve named versions, duplicates and valid JSON on drop", async (t) => {
			const { page: p } = await setup(t);
			await click(p, "My gradients");
			await p.getByLabel("Project name").fill("Coast");
			await click(p, "Save gradient");
			await click(p, "Close projects");
			await preset(p, "Golden arches");
			await click(p, "My gradients");
			await p.getByLabel("Project name").fill("Coast");
			await click(p, "Save version");
			await click(p, "Compare");
			await p.getByLabel("Comparison ratio").selectOption("9:16");
			const renders = p.locator(".gp-project-comparison img");
			await renders.last().waitFor();
			await p.waitForFunction(() =>
				Array.from(
					document.querySelectorAll(".gp-project-comparison img"),
				).every((img) => img.naturalHeight > img.naturalWidth),
			);
			assert.equal(await renders.count(), 2);
			assert.notEqual(
				await renders.first().getAttribute("src"),
				await renders.last().getAttribute("src"),
			);
			await click(p, "Back");
			await click(p, "Duplicate Coast");
			await button(p, "Duplicate Coast copy").waitFor();
			await click(p, "Close projects");
			await click(p, "Export");
			await format(p, "JSON");
			const file = await download(p, "Download JSON");
			await click(p, "Close export");
			await p.evaluate((text) => {
				const dataTransfer = new DataTransfer();
				dataTransfer.items.add(
					new File([text], "art.json", { type: "application/json" }),
				);
				window.dispatchEvent(new DragEvent("drop", { dataTransfer }));
			}, file.bytes.toString());
			await p.getByLabel("Project name").fill("Imported");
			await click(p, "Save and open");
			assert.equal(await displayName(p), "Imported");
			await click(p, "My gradients");
			await p.locator("input[type=file]").setInputFiles({
				name: "invalid.json",
				mimeType: "application/json",
				buffer: Buffer.from("{}"),
			});
			await p.locator(".gp-project-error").waitFor();
			assert.equal(await button(p, "Save and open").count(), 0);
			await click(p, "Close projects");
			await p.reload();
			await button(p, "My gradients").waitFor();
			assert.equal(await displayName(p), "Imported");
			await click(p, "My gradients");
			await p
				.getByLabel("Version of Coast", { exact: true })
				.selectOption({ label: "Version 1" });
			await p
				.locator(".gp-project-row")
				.filter({ has: button(p, "Duplicate Coast") })
				.getByRole("button", { name: "Open", exact: true })
				.click();
			assert.equal(await displayName(p), "Coast");
			assert.equal(await gradientType(p).inputValue(), "glow");
		});

		test("legacy layers reopen, retain accessible handles and export as vector SVG", async (t) => {
			const { page: p } = await setup(t, () => {
				Object.defineProperty(crypto, "randomUUID", { value: undefined });
			});
			await click(p, "My gradients");
			await p.locator("input[type=file]").setInputFiles({
				name: "Legacy.json",
				mimeType: "application/json",
				buffer: Buffer.from(
					JSON.stringify({
						version: 1,
						name: "First light",
						aspectRatio: "9:16",
						layers: [
							{
								id: "glow",
								name: "Dawn",
								type: "radial",
								color: "#B98FF7",
								x: 95,
								y: 50,
							},
						],
					}),
				),
			});
			await click(p, "Save and open");
			await click(p, "Duplicate Dawn");
			assert.equal(await p.locator(".gp-layer").count(), 2);
			await p.setViewportSize({ width: 375, height: 667 });
			await click(p, "Adjust");
			const knob = p.locator(".gp-rotor");
			await knob.click({ trial: true });
			const board = await p.locator(".gp-board").boundingBox();
			const target = await knob.boundingBox();
			assert.ok(
				target.x > board.x && target.x + target.width < board.x + board.width,
			);
			await click(p, "Export");
			await format(p, "SVG");
			const svg = (await download(p, "Download SVG")).bytes.toString();
			assert.match(svg, /<radialGradient/);
			assert.doesNotMatch(svg, /data:image\/png/);
			await click(p, "Close export");
			await p.reload();
			await p.locator(".gp-board").waitFor();
			assert.equal(await displayName(p), "First light");
			assert.equal(await p.locator(".gp-layer").count(), 2);
		});

		test("HEX paste and all palette choices honour locks, name and history", async (t) => {
			const { page: p } = await setup(t);
			await preset(p, "Opal current");
			await click(p, "Adjust");
			const palette = () =>
				p
					.locator(".gp-wells input")
					.evaluateAll((inputs) => inputs.map((input) => input.value));
			const first = await palette();
			await click(p, "Lock colour 1");
			await p.getByLabel("Paste HEX colours").fill("#ff0033, #00cc88");
			await click(p, "Apply");
			const pasted = await palette();
			assert.deepEqual(pasted.slice(0, 3), [first[0], "#ff0033", "#00cc88"]);
			await click(p, "Variations");
			assert.equal(await p.locator(".gp-palette__choice img").count(), 6);
			await click(p, "Apply variation 3");
			assert.notDeepEqual(await palette(), pasted);
			assert.equal((await palette())[0], first[0]);
			await click(p, "Undo");
			assert.deepEqual(await palette(), pasted);
			await click(p, "Shuffle colours");
			assert.equal(await displayName(p), "Opal current");
			assert.equal((await palette())[0], first[0]);
			await p.locator("summary").click();
			const seed = () => p.getByRole("slider", { name: "Seed" }).inputValue();
			assert.equal(await seed(), "11");
			await click(p, "Remix");
			assert.notEqual(await seed(), "11");
			assert.equal((await palette())[0], first[0]);
		});

		test("headline reads moving and still backgrounds, and travels only when asked", async (t) => {
			const { page: p } = await setup(t);
			await click(p, "Preview headline text");
			await p.getByLabel("Your headline").fill("W".repeat(100));
			for (const width of [375, 1250]) {
				await p.setViewportSize({ width, height: 667 });
				await p.waitForFunction(() => {
					const area = document.querySelector(".gp-headline__area");
					return (
						area.firstElementChild.getBoundingClientRect().height <=
						area.getBoundingClientRect().height
					);
				});
			}
			await p.getByLabel("Your headline").fill("Atlantic morning");
			await click(p, "Right");
			assert.equal(
				await p.locator(".gp-headline p").textContent(),
				"Atlantic morning",
			);
			await p.getByText(/Weakest of 7 frames/).waitFor();
			await p.getByRole("slider", { name: "Dark overlay" }).press("End");
			await p.getByText("21.00:1", { exact: true }).waitFor();
			await preset(p, "Golden arches");
			await click(p, "Adjust");
			await p.getByText("Still frame", { exact: true }).waitFor();
			await click(p, "Export");
			await format(p, "HTML");
			await p.getByText(/^Contrast stays at/).waitFor();
			assert.match(await code(p), /<h1[^>]*>Atlantic morning<\/h1>/);
			await p.getByLabel("Include the headline").uncheck();
			await p.waitForFunction(
				() =>
					document
						.querySelector(".gp-export textarea")
						?.value.includes("Atlantic morning") === false,
			);
			const output = await code(p);
			const exported = await p.context().newPage();
			await exported.setContent(output);
			await exported.waitForFunction(
				() => document.querySelector("canvas")?.width === innerWidth,
			);
		});

		test("a shared link opens as sent and leaves the visitor's own draft alone", async (t) => {
			const { page: p, open } = await setup(t, () => {
				Object.defineProperty(navigator, "clipboard", {
					value: { writeText: async (text) => (window.copied = text) },
				});
			});
			await preset(p, "Dusk fold");
			await click(p, "Copy link");
			await p.waitForFunction(() => window.copied);
			const link = await p.evaluate(() => window.copied);
			assert.ok(link.startsWith(`${origin}/#g=1&`) && link.length < 400);

			// The visitor already has work of their own.
			await preset(p, "Rosewater");
			const draft = () =>
				p.evaluate(() => localStorage.getItem("gradient-paradise:draft:v2"));
			await p.waitForFunction(() =>
				localStorage
					.getItem("gradient-paradise:draft:v2")
					?.includes("Rosewater"),
			);
			const own = await draft();
			await p.close();
			const visitor = await open(link);
			assert.equal(await displayName(visitor), "Dusk fold");
			await visitor.getByText("Your own draft is untouched.").waitFor();
			await click(visitor, "Play motion");
			await click(visitor, "Pause motion");
			const stored = () =>
				visitor.evaluate(() =>
					localStorage.getItem("gradient-paradise:draft:v2"),
				);
			assert.equal(await stored(), own);

			// The first edit makes it theirs and keeps the earlier draft.
			await click(visitor, "Shuffle colours");
			await visitor.waitForFunction(
				(before) =>
					localStorage.getItem("gradient-paradise:draft:v2") !== before,
				own,
			);
			assert.equal(new URL(visitor.url()).hash, "");
			await click(visitor, "My gradients");
			await button(visitor, "Delete Rosewater").waitFor();
			await visitor.close();

			const damaged = await open(`${origin}/#g=1&mode=laser`);
			await damaged.getByText("This share link is incomplete").waitFor();
			assert.equal(await displayName(damaged), "Dusk fold");
		});

		test("brand colours reach every preset, stay locked and survive a reset", async (t) => {
			const { page: p } = await setup(t);
			assert.equal(
				await p.locator(".gp-preset__name").first().textContent(),
				"Paper moon",
			);
			const field = p.getByLabel("Your colours");
			await field.fill("not a colour");
			await field.press("Enter");
			await p.getByText("Use HEX colours such as").waitFor();
			await field.fill("#2f4858 #e8c79b");
			await field.press("Enter");
			const swatches = () =>
				p
					.locator(".gp-wells input")
					.evaluateAll((inputs) => inputs.map((input) => input.value));
			const kept = async (message) => {
				const now = await swatches();
				for (const hex of ["#2f4858", "#e8c79b"])
					assert.ok(now.includes(hex), `${message}: ${now}`);
			};
			await kept("applied");
			await preset(p, "Milk glass");
			await kept("another preset");
			await click(p, "Shuffle colours");
			await kept("shuffled");
			await click(p, "Reset to Milk glass");
			await kept("reset");
			assert.equal(
				await p.locator('.gp-palette__lock[aria-pressed="true"]').count(),
				2,
			);
			await click(p, "Presets");
			await click(p, "Show original colours");
			await preset(p, "Milk glass");
			assert.ok(!(await swatches()).includes("#e8c79b"));

			// Pasting in Adjust builds around a few colours, with or without a #.
			await click(p, "Adjust");
			await p.getByLabel("Paste HEX colours").fill("36c");
			await click(p, "Apply");
			assert.ok((await swatches()).includes("#3366cc"));
			assert.equal(new Set(await swatches()).size, 6);
		});

		test("single keys work after choosing with the mouse, and never while typing", async (t) => {
			const { page: p } = await setup(t);
			await click(p, "Adjust");
			const type = () => gradientType(p).inputValue();
			await p.locator(".gp-type").filter({ hasText: "Halo" }).click();
			assert.equal(await type(), "halo");
			// Focus is on the tile. Undo and the letters still reach the studio.
			await p.keyboard.press("Control+z");
			assert.equal(await type(), "glow");
			const colours = () =>
				p
					.locator(".gp-wells input")
					.evaluateAll((inputs) => inputs.map((input) => input.value).join());
			const before = await colours();
			await p.keyboard.press("s");
			assert.notEqual(await colours(), before);
			await p.keyboard.press("Space");
			await button(p, "Pause motion").waitFor();

			// F returns the keyboard to where it was.
			const opener = button(p, "Variations");
			await opener.focus();
			await p.keyboard.press("f");
			await button(p, "Exit preview Esc").waitFor();
			await p.keyboard.press("f");
			await p.waitForFunction(
				() => document.activeElement?.textContent === "Variations",
			);

			const typed = await colours();
			await p.getByLabel("Paste HEX colours").pressSequentially("sre");
			assert.equal(await colours(), typed);
			assert.equal(await p.locator("dialog[open]").count(), 0);
			await opener.focus();
			await p.keyboard.press("?");
			await p.getByLabel("Use single-key shortcuts").uncheck();
			await click(p, "Close shortcuts");
			await opener.focus();
			await p.keyboard.press("s");
			assert.equal(await colours(), typed);
		});

		test("startup without randomUUID or WebGL keeps palette feedback and JSON", async (t) => {
			const { page: p } = await setup(t, () => {
				Object.defineProperty(crypto, "randomUUID", { value: undefined });
				const get = HTMLCanvasElement.prototype.getContext;
				HTMLCanvasElement.prototype.getContext = function (...args) {
					return args[0] === "webgl" ? null : get.apply(this, args);
				};
			});
			const fallback = p.locator("div.gp-field-art");
			await fallback.waitFor();
			const background = () =>
				fallback.evaluate((el) => getComputedStyle(el).backgroundImage);
			const original = await background();
			await click(p, "Adjust");
			await p
				.getByLabel("Paste HEX colours")
				.fill("#f00 #f00 #f00 #f00 #f00 #f00");
			await click(p, "Apply");
			assert.notEqual(await background(), original);
			assert.match(await background(), /255, 0, 0/);
			await click(p, "Export");
			await format(p, "PNG");
			await p.locator(".gp-export__error").waitFor();
			assert.ok(await button(p, "Download PNG").isDisabled());
			await format(p, "JSON");
			assert.equal(JSON.parse(await code(p)).field.palette[0], "#ff0000");
		});

		test("preview phase survives framing and resizing", async (t) => {
			const { page: p } = await setup(t);
			await preset(p, "Opal current");
			await click(p, "Play motion");
			const phase = () =>
				p.evaluate(() => {
					const canvas = document.querySelector("canvas");
					const gl = canvas.getContext("webgl"),
						program = gl.getParameter(gl.CURRENT_PROGRAM);
					return gl.getUniform(
						program,
						gl.getUniformLocation(program, "phase"),
					);
				});
			await p.waitForFunction(() => {
				const gl = document.querySelector("canvas").getContext("webgl"),
					program = gl.getParameter(gl.CURRENT_PROGRAM);
				return (
					program &&
					gl.getUniform(program, gl.getUniformLocation(program, "phase")) > 0.06
				);
			});
			const start = await phase();
			await click(p, "Frame to 16:10 export ratio");
			await p.waitForFunction(() => {
				const canvas = document.querySelector("canvas");
				return Math.abs(canvas.width / canvas.height - 1.6) < 0.01;
			});
			assert.ok((await phase()) >= start);
			const width = await p.locator("canvas").evaluate((c) => c.width);
			await p.setViewportSize({ width: 1100, height: 700 });
			await p.waitForFunction(
				(old) => document.querySelector("canvas").width !== old,
				width,
			);
			assert.ok((await phase()) >= start);
		});

		test("a headline over moving colour is exported with the tint it needs", async (t) => {
			const { page: p } = await setup(t);
			await preset(p, "Dusk fold");
			await click(p, "Preview headline text");
			await p.getByLabel("Your headline").fill("Morning, slowly");
			await p.getByRole("slider", { name: "Dark overlay" }).press("Home");
			await click(p, "Export");
			for (const name of ["React", "HTML"]) {
				await format(p, name);
				const note = await p.getByText(/Contrast stays at/).textContent();
				const [, tint] = note.match(/^Added a (\d+)% dark tint/);
				assert.ok(Number(note.match(/([\d.]+):1/)[1]) >= 4.5);
				await p.waitForFunction(
					(value) =>
						document
							.querySelector(".gp-export textarea")
							?.value.includes(`rgba(0, 0, 0, ${value})`),
					Number(tint) / 100,
				);
				assert.match(await code(p), /Morning, slowly/);
			}
			await format(p, "SVG");
			assert.equal(await p.getByLabel("Include the headline").count(), 0);
		});

		test("exported pages show a gradient while graphics are lost, then draw again", async (t) => {
			const { page: p } = await setup(t);
			await preset(p, "Paper moon");
			await click(p, "Export");
			await format(p, "HTML");
			const page = await p.context().newPage();
			await page.setContent(await code(p));
			const drawn = () =>
				page.waitForFunction(() => {
					const canvas = document.querySelector("canvas");
					const gl = canvas.getContext("webgl");
					return (
						canvas.width === innerWidth &&
						canvas.style.opacity === "" &&
						!gl.isContextLost() &&
						gl.getParameter(gl.CURRENT_PROGRAM)
					);
				});
			await drawn();
			await page.evaluate(() => {
				window.loss = document
					.querySelector("canvas")
					.getContext("webgl")
					.getExtension("WEBGL_lose_context");
				window.loss.loseContext();
			});
			await page.waitForFunction(
				() => document.querySelector("canvas").style.opacity === "0",
			);
			assert.match(
				await page
					.locator("main")
					.evaluate((el) => getComputedStyle(el).backgroundImage),
				/radial-gradient/,
			);
			await page.evaluate(() => window.loss.restoreContext());
			await drawn();
		});

		test("the looping video downloads as an MP4 whose ends meet", async (t) => {
			const { page: p } = await setup(t);
			await preset(p, "Opal current");
			await click(p, "Export");
			const h264 = await p.evaluate(
				async () =>
					typeof VideoEncoder === "function" &&
					(
						await VideoEncoder.isConfigSupported({
							codec: "avc1.640033",
							width: 1280,
							height: 800,
						})
					).supported,
			);
			await p.getByRole("button", { name: GROUPS.image }).click();
			if (!h264) {
				t.skip("This browser build cannot encode H.264.");
				return;
			}
			await click(p, "Looping MP4");
			await p.getByLabel("Size").selectOption("1280");
			await click(p, "6 seconds");
			await click(p, "Make video");
			await button(p, "Download MP4").waitFor({ timeout: 60000 });
			const video = p.locator(".gp-export video");
			await p.waitForFunction(
				() => document.querySelector(".gp-export video").readyState > 1,
			);
			const { duration, size, grain, seam, across } = await video.evaluate(
				async (el) => {
					el.pause();
					const canvas = document.createElement("canvas");
					canvas.width = 160;
					canvas.height = 100;
					const ctx = canvas.getContext("2d", { willReadFrequently: true });
					// Compression that softens the first frame shows as a pop.
					const grain = () => {
						ctx.drawImage(el, 560, 350, 160, 100, 0, 0, 160, 100);
						const { data } = ctx.getImageData(0, 0, 160, 100);
						let sum = 0;
						for (let i = 4; i < data.length - 4; i += 4)
							sum += Math.abs(2 * data[i] - data[i - 4] - data[i + 4]);
						return sum / (data.length / 4);
					};
					const at = async (time) => {
						await new Promise((resolve) => {
							el.onseeked = resolve;
							el.currentTime = time;
						});
						ctx.drawImage(el, 0, 0, 160, 100);
						return ctx.getImageData(0, 0, 160, 100).data;
					};
					const difference = (a, b) =>
						a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
					const first = await at(0.001);
					const opening = grain();
					const quarter = await at(1.5);
					const last = await at(el.duration - 0.01);
					const closing = grain();
					return {
						duration: el.duration,
						size: [el.videoWidth, el.videoHeight],
						grain: opening / closing,
						seam: difference(first, last),
						across: difference(first, quarter),
					};
				},
			);
			assert.ok(Math.abs(duration - 6) < 0.05);
			assert.deepEqual(size, [1280, 800]);
			assert.ok(grain > 0.6 && grain < 1.6, `Grain changes by ${grain}`);
			assert.ok(across > 4, `The artwork should move, not ${across}`);
			assert.ok(seam < across / 4, `Ends differ by ${seam} of ${across}`);
			const file = await download(p, "Download MP4");
			assert.equal(file.name, "opal-current.mp4");
			assert.equal(file.bytes.subarray(4, 8).toString(), "ftyp");
		});

		test("favorites chosen in two tabs are all kept", async (t) => {
			const { page: a, open } = await setup(t);
			const b = await open();
			const heart = (p, name) => click(p, `Add ${name} to favorites`);
			await heart(a, "Cobalt veil");
			await heart(b, "Rosewater");
			// Each tab hears about the other without a reload.
			await button(a, "Remove Rosewater from favorites").waitFor();
			await button(b, "Remove Cobalt veil from favorites").waitFor();
			await a.bringToFront();
			await click(a, "Remove Cobalt veil from favorites");
			await button(b, "Add Cobalt veil to favorites").waitFor();
			await b.reload();
			await button(b, "Remove Rosewater from favorites").waitFor();
			await button(b, "Add Cobalt veil to favorites").waitFor();
		});

		test("a saved gradient can be deleted and brought back", async (t) => {
			const { page: p } = await setup(t);
			await click(p, "My gradients");
			for (const [name, save] of [
				["Coast", "Save gradient"],
				["Coast", "Save version"],
			]) {
				await p.getByLabel("Project name").fill(name);
				await click(p, save);
			}
			await click(p, "Delete version 2 of Coast");
			await p.getByText("Deleted version 2 of Coast.").waitFor();
			await click(p, "Delete Coast");
			await p.getByText("Deleted Coast.").waitFor();
			assert.equal(await p.locator(".gp-project-row").count(), 0);
			await p.waitForFunction(
				() => document.activeElement?.textContent === "Undo delete",
			);
			await p.keyboard.press("Enter");
			await button(p, "Delete Coast").waitFor();
			await p.reload();
			await click(p, "My gradients");
			await click(p, "Delete Coast");
			await p.reload();
			await click(p, "My gradients");
			await p.getByText("Saved projects (0)").waitFor();
		});

		test("the studio opens while web fonts are still loading", async (t) => {
			const { page: p } = await setup(t);
			const slow = await p.context().newPage();
			await slow.route("https://fonts.googleapis.com/**", () => {});
			await slow.goto(origin, { waitUntil: "commit" });
			await slow.locator("canvas.gp-field-art").waitFor({ timeout: 5000 });
			await button(slow, "Export").click({ trial: true, timeout: 5000 });
		});

		test("undo keeps moving artwork moving, and clean preview keeps the keyboard", async (t) => {
			const { page: p } = await setup(t);
			await preset(p, "Opal current");
			await click(p, "Adjust");
			await click(p, "Play motion");
			const phase = () =>
				p.locator("canvas").evaluate((canvas) => {
					const gl = canvas.getContext("webgl");
					const program = gl.getParameter(gl.CURRENT_PROGRAM);
					return gl.getUniform(
						program,
						gl.getUniformLocation(program, "phase"),
					);
				});
			await p.getByRole("slider", { name: "Position X" }).press("End");
			await p.waitForTimeout(1200);
			const before = await phase();
			await click(p, "Undo");
			await p.waitForTimeout(100);
			assert.ok((await phase()) >= before);
			await p.keyboard.press("Escape");
			const opener = p.getByRole("button", { name: /clean preview/i }).first();
			await opener.click();
			await p.waitForFunction(() =>
				document.activeElement?.classList.contains("gp-focus-exit"),
			);
			await p.keyboard.press("Enter");
			await p.waitForFunction(() =>
				/clean preview/i.test(
					document.activeElement?.getAttribute("aria-label") ??
						document.activeElement?.textContent ??
						"",
				),
			);
		});

		test("a crash offers the draft back instead of an empty page", async (t) => {
			const { page: p } = await setup(t, () => {
				if (localStorage.getItem("break"))
					IntersectionObserver.prototype.observe = () => {
						throw new Error("Broken on purpose");
					};
			});
			await preset(p, "Rosewater");
			await p.waitForFunction(() =>
				localStorage
					.getItem("gradient-paradise:draft:v2")
					?.includes("Rosewater"),
			);
			await p.evaluate(() => localStorage.setItem("break", "1"));
			await p.reload({ waitUntil: "commit" });
			await p.getByText("The studio stopped working").waitFor();
			const file = await download(p, "Download draft");
			assert.equal(JSON.parse(file.bytes.toString()).name, "Rosewater");
			await p.evaluate(() => localStorage.removeItem("break"));
			await click(p, "Start with a new gradient");
			await p.locator("canvas.gp-field-art").waitFor();
			assert.equal(await displayName(p), "Paper moon");
			await click(p, "My gradients");
			await button(p, "Delete Rosewater").waitFor();
		});
	});
}
