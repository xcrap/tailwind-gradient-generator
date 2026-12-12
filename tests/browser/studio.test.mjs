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
async function pixels(page, bytes) {
	return page.evaluate(async (data) => {
		const image = new Image();
		image.src = `data:image/png;base64,${data}`;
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
	}, bytes.toString("base64"));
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
			const open = async () => {
				const page = await ctx.newPage();
				page.on("pageerror", (error) => errors.push(error.message));
				await page.goto(origin);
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
				assert.equal(
					await p.getByLabel("Gradient type", { exact: true }).inputValue(),
					"pattern",
				);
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
			await p
				.getByLabel("Gradient type", { exact: true })
				.selectOption("still");
			await click(p, "Conic");
			await click(p, "Presets");
			assert.equal(await p.locator(".gp-preset").count(), 1);
			await click(p, "Adjust");
			assert.equal(
				await button(p, "Conic").getAttribute("aria-pressed"),
				"true",
			);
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
			await click(p, "PNG");
			await p.locator(".gp-png__preview img").waitFor();
			await p.evaluate(() => {
				window.oldGL = window.studioGL;
				window.oldGL.getExtension("WEBGL_lose_context").loseContext();
			});
			const file = await download(p, "Download PNG");
			assert.equal(
				await p.evaluate(() => window.oldGL !== window.studioGL),
				true,
			);
			const sample = await pixels(p, file.bytes);
			assert.equal(sample.opaque, true);
			assert.ok(sample.minimum > 100);
			assert.deepEqual(sample.size, [1920, 823]);
			await click(p, "Close export");
			await p.getByRole("slider", { name: "Position X" }).press("End");
			await click(p, "Export");
			await click(p, "PNG");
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
				await click(p, "PNG");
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

		test("full code, separate PNG, and editable backgrounds match their labels", async (t) => {
			const { page: p } = await setup(t);
			await preset(p, "Daybreak paper");
			await click(p, "Export");
			await button(p, "Show full code").waitFor();
			assert.match(
				await p.locator(".gp-dialog__meta").textContent(),
				/1280 × 800/,
			);
			assert.ok((await code(p)).length < 1000);
			const css = (await download(p, "Download CSS")).bytes.toString();
			const embedded = Buffer.from(
				css.match(/base64,([A-Za-z0-9+/=]+)/)[1],
				"base64",
			);
			assert.deepEqual((await pixels(p, embedded)).size, [1280, 800]);
			await click(p, "Separate PNG");
			const asset = await download(p, "Download PNG");
			assert.equal(asset.bytes.equals(embedded), true);
			assert.ok((await code(p)).includes(asset.name));
			await click(p, "Editable CSS");
			for (const type of ["CSS", "Tailwind v4"]) {
				await click(p, type);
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
			await click(p, "JSON");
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
			await p.locator("summary").click();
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
			await click(p, "JSON");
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
			assert.equal(
				await p
					.getByLabel("Gradient type", { exact: true })
					.locator("option:checked")
					.textContent(),
				"Light sheet",
			);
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
			await click(p, "SVG");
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

		test("headline reads moving and still backgrounds, previews tint and stays out of exports", async (t) => {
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
			await click(p, "HTML");
			const output = await code(p);
			assert.doesNotMatch(output, /Atlantic morning/);
			const exported = await p.context().newPage();
			await exported.setContent(output);
			await exported.waitForFunction(
				() => document.querySelector("canvas")?.width === innerWidth,
			);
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
			await click(p, "PNG");
			await p.locator(".gp-export__error").waitFor();
			assert.ok(await button(p, "Download PNG").isDisabled());
			await click(p, "JSON");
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
	});
}
