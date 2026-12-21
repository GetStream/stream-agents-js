import { driverReact, type VoiceDriverState } from './driver';
import { clamp, mix, saturate, smoothstep, speechEnv, vivid } from './math';
import { snoise } from './simplex';

/**
 * What the glow's shader reads, worked out once per frame on the UI thread: everything that
 * depends only on time, the motion and the palette, so the GPU computes per pixel only what
 * differs between pixels.
 */
export const glowFrame = (
  d: VoiceDriverState,
  dark: number,
  width: number,
  height: number,
  scale: number,
) => {
  'worklet';
  const t = d.time;
  const react = driverReact(d);
  const talk = 0.55 + 0.25 * Math.sin(t * 1.6);
  const speak = smoothstep(0.6, 1, react);
  const speech = mix(react * mix(talk, speechEnv(t), speak), d.mic, d.voice);
  const speechSmooth = mix(speech, react * talk, 0.5 * speak);
  const energy =
    0.12 + 0.3 * react + 0.18 * d.flow + 0.28 * d.load + 0.06 * speechSmooth;
  const radius =
    0.24 *
    (1 +
      speechSmooth * 0.2 +
      d.load * 0.05 * Math.sin(t * 2) +
      react * 0.04 * Math.sin(t * 1.6));

  const angle0 = d.orbSpin * 0.42 + 2 * snoise(t * 0.12, 0, 0);
  const angle1 = -d.orbSpin * 0.34 + 2 * snoise(t * 0.1, 5, 0) + 2;
  const angle2 = d.orbSpin * 0.3 + 2 * snoise(t * 0.11, 9, 0) + 1;
  const angle3 = -d.orbSpin * 0.26 + 2 * snoise(t * 0.09, 14, 0) + 3.5;

  const color = (i: number) => {
    const out = [0, 0, 0];
    vivid(d.colors[i]!, dark, out);
    return out;
  };
  const saturated = (c: number[], amount: number) => {
    const out = c.slice();
    saturate(out, amount);
    return out;
  };
  const mixed = (a: number[], b: number[], amount: number) =>
    a.map((value, i) => mix(value, b[i]!, amount));
  const scaled = (c: number[], factor: number) =>
    c.map((value) => value * factor);
  const white = [1, 1, 1];

  const primary = color(0);
  const k0 = saturated(primary, 1.7);
  const kL = saturated(
    primary.map((value) => clamp(value * 1.18, 0, 1)),
    1.3,
  );
  const kD = saturated(scaled(primary, 0.85), 1.3);

  return {
    colB: mixed(kL, saturated(color(1), 1.7), clamp(d.count - 1, 0, 1)),
    colBase: saturated(mixed(primary, white, 0.06), 1.3),
    colC: mixed(kD, saturated(color(2), 1.7), clamp(d.count - 2, 0, 1)),
    colD: saturated(color(3), 1.7),
    colE: saturated(color(4), 1.7),
    colHalo: mixed(
      mixed(primary, white, 0.75),
      mixed(primary, white, 0.32),
      dark,
    ),
    colK0: k0,
    colRim: mixed(white, k0, 0.6),
    energy,
    flowSpin: d.flowSpin,
    gain: d.bright * mix(1, 0.45 + 0.35 * Math.sin(t * 2), d.load),
    haloMix: mix(0.05, 0.1, dark) + 0.05 * react,
    hover: [d.hoverX, d.hoverY],
    hoverAmt: d.hoverAmount,
    noiseTime: t * 0.15 + d.flowSpin * 0.05,
    orbWeights: [clamp(d.count - 3, 0, 1), clamp(d.count - 4, 0, 1)],
    orbs01: [
      0.4 * Math.cos(angle0),
      0.4 * Math.sin(angle0),
      0.38 * Math.cos(angle1),
      0.38 * Math.sin(angle1),
    ],
    orbs23: [
      0.36 * Math.cos(angle2),
      0.36 * Math.sin(angle2),
      0.34 * Math.cos(angle3),
      0.34 * Math.sin(angle3),
    ],
    radius,
    resolution: [width, height],
    sat: d.sat,
    scale,
    tap: [d.tapX, d.tapY],
    tapTime: d.tapAge,
    time: t,
  };
};
