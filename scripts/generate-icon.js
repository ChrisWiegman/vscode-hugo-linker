#!/usr/bin/env node
"use strict";

// Generates assets/icon.png, a 128x128 PNG, using only built-in Node.js modules.

const zlib = require("zlib");
const fs = require("fs");
const path = require("path");

const SIZE = 128;
const SAMPLES = 4; // per axis, for smooth edges

const BG = [0x1e, 0x1e, 0x2e];
const LEFT = [0xe2, 0xe2, 0xe2];
const RIGHT = [0x4a, 0x90, 0xd9];

// ── Icon design ──────────────────────────────────────────────────────────────
// Two interlocked chain links on a diagonal.

const HALF_LENGTH = 15; // from the centre of a link to the centre of its round end
const RADIUS = 17;
const HALF_STROKE = 5;
const OFFSET = 19; // from the centre of the icon to the centre of a link
const GAP = 3; // around the link that passes in front

/** Distance from a point to the centre line of the link centred at (cx, 0). */
function distanceToLink(x, y, cx) {
	const dx = Math.max(Math.abs(x - cx) - HALF_LENGTH, 0);

	return Math.abs(Math.hypot(dx, y) - RADIUS);
}

function colorAt(px, py) {
	// Rotate by 45 degrees so the links run from bottom left to top right
	const x = (px - SIZE / 2 - (py - SIZE / 2)) * Math.SQRT1_2;
	const y = (px - SIZE / 2 + (py - SIZE / 2)) * Math.SQRT1_2;
	const left = distanceToLink(x, y, -OFFSET);
	const right = distanceToLink(x, y, OFFSET);

	// Each link is in front on one side of the axis, which interlocks them
	const [front, frontColor, back, backColor] = y < 0 ? [left, LEFT, right, RIGHT] : [right, RIGHT, left, LEFT];

	if (front <= HALF_STROKE) return frontColor;

	if (front <= HALF_STROKE + GAP) return BG;

	return back <= HALF_STROKE ? backColor : BG;
}

// ── PNG ──────────────────────────────────────────────────────────────────────

function chunk(type, data) {
	const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
	const length = Buffer.alloc(4);
	const crc = Buffer.alloc(4);

	length.writeUInt32BE(data.length);
	crc.writeUInt32BE(zlib.crc32(body));

	return Buffer.concat([length, body, crc]);
}

const header = Buffer.alloc(13);

header.writeUInt32BE(SIZE, 0);
header.writeUInt32BE(SIZE, 4);
header[8] = 8; // bit depth
header[9] = 2; // RGB

const rowLength = 1 + SIZE * 3; // a filter byte, then the pixels
const raw = Buffer.alloc(SIZE * rowLength);

for (let y = 0; y < SIZE; y++) {
	for (let x = 0; x < SIZE; x++) {
		const sum = [0, 0, 0];

		for (let s = 0; s < SAMPLES * SAMPLES; s++) {
			const color = colorAt(x + ((s % SAMPLES) + 0.5) / SAMPLES, y + (Math.floor(s / SAMPLES) + 0.5) / SAMPLES);

			color.forEach((value, i) => {
				sum[i] += value;
			});
		}

		sum.forEach((value, i) => {
			raw[y * rowLength + 1 + x * 3 + i] = Math.round(value / (SAMPLES * SAMPLES));
		});
	}
}

const outPath = path.resolve(__dirname, "../assets/icon.png");

fs.writeFileSync(outPath, Buffer.concat([
	Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
	chunk("IHDR", header),
	chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
	chunk("IEND", Buffer.alloc(0)),
]));
console.log(`Icon written to ${outPath}`);
