"use browser";

import { expect, it } from "bun:test";

/**
 * Web Audio inside the WebView.
 *
 * A live `AudioContext` is subject to the browser autoplay policy. Headless
 * Chrome starts one in the `suspended` state and never resumes it without a
 * user gesture: `currentTime` stays at 0, scheduled nodes never run, and
 * `onended` never fires. `OfflineAudioContext` is exempt — it renders as fast
 * as it can and behaves the same on every backend, so audio assertions belong
 * there.
 */

const SAMPLE_RATE = 44_100;
const FRAMES = SAMPLE_RATE / 2;
const STOP_SECONDS = 0.25;

it("renders an oscillator offline and fires onended", async () => {
	const ctx = new OfflineAudioContext(1, FRAMES, SAMPLE_RATE);
	const osc = ctx.createOscillator();
	osc.frequency.value = 440;
	osc.connect(ctx.destination);
	osc.start();
	osc.stop(STOP_SECONDS);

	const ended = new Promise<void>((resolve) => {
		osc.onended = () => resolve();
	});

	const buffer = await ctx.startRendering();
	await ended;

	expect(buffer.length).toBe(FRAMES);
	expect(buffer.sampleRate).toBe(SAMPLE_RATE);

	// Real DSP ran: a full-scale sine before the stop time, silence after it.
	const samples = buffer.getChannelData(0);
	let peak = 0;
	for (let i = 0; i < STOP_SECONDS * SAMPLE_RATE; i++) {
		peak = Math.max(peak, Math.abs(samples[i]));
	}
	expect(peak).toBeGreaterThan(0.9);
	expect(samples[FRAMES - 1]).toBe(0);
});

it("exposes a live AudioContext with a real graph", async () => {
	const ctx = new AudioContext();
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	osc.connect(gain);
	gain.connect(ctx.destination);

	expect(ctx.sampleRate).toBeGreaterThan(0);
	expect(gain.gain.value).toBe(1);
	expect(osc.type).toBe("sine");

	await ctx.close();
	expect(ctx.state).toBe("closed");
});
