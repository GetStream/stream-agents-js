import { Skia, type SkRuntimeEffect } from '@shopify/react-native-skia';

/**
 * The glow's shader, SkSL. Every pixel is computed on the GPU: color masses warped by simplex noise, concentric waves, ripples from a tap or a hovering
 * pointer, light and a halo. Pixels past the halo return at once, so only the glow itself costs.
 */
const SOURCE = `
uniform float2 resolution;
uniform float time;
uniform float sat;
uniform float flowSpin;
uniform float scale;
uniform float2 tap;
uniform float tapTime;
uniform float2 hover;
uniform float hoverAmt;
uniform float radius;
uniform float energy;
uniform float noiseTime;
uniform float4 orbs01;
uniform float4 orbs23;
uniform float2 orbWeights;
uniform float3 colBase;
uniform float3 colK0;
uniform float3 colB;
uniform float3 colC;
uniform float3 colD;
uniform float3 colE;
uniform float3 colRim;
uniform float3 colHalo;
uniform float haloMix;
uniform float gain;

float sq(float x) { return x * x; }
float ss(float e0, float e1, float x) {
    float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}
float3 desat(float3 c, float s) {
    float l = dot(c, float3(0.299, 0.587, 0.114));
    return mix(float3(l), c, s);
}
float3 saturate3(float3 c, float s) {
    float l = dot(c, float3(0.299, 0.587, 0.114));
    return clamp(mix(float3(l), c, s), 0.0, 1.0);
}
float2 rot2(float2 p, float a) {
    float s = sin(a); float c = cos(a);
    return float2(c * p.x + s * p.y, -s * p.x + c * p.y);
}
// Waves spreading out from the last tap, fading within a second and a half.
float tapRipple(float2 p) {
    float age = tapTime;
    if (age > 1.5) return 0.0;
    float d = distance(p, tap);
    float front = age * 0.75;
    float env = exp(-sq((d - front) / 0.14));
    float decay = exp(-age * 2.6);
    return sin(d * 34.0 - age * 24.0) * env * decay;
}
// A gentle ripple following a hovering pointer.
float hoverRipple(float2 p) {
    if (hoverAmt <= 0.001) return 0.0;
    float d = distance(p, hover);
    float env = exp(-sq(d / 0.22));
    return sin(d * 30.0 - time * 7.0) * env * hoverAmt * 0.6;
}
float4 permute(float4 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float4 taylorInvSqrt(float4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(float3 v) {
    const float2 C = float2(1.0 / 6.0, 1.0 / 3.0);
    const float4 D = float4(0.0, 0.5, 1.0, 2.0);
    float3 i = floor(v + dot(v, C.yyy));
    float3 x0 = v - i + dot(i, C.xxx);
    float3 g = step(x0.yzx, x0.xyz);
    float3 l = 1.0 - g;
    float3 i1 = min(g.xyz, l.zxy);
    float3 i2 = max(g.xyz, l.zxy);
    float3 x1 = x0 - i1 + 1.0 * C.xxx;
    float3 x2 = x0 - i2 + 2.0 * C.xxx;
    float3 x3 = x0 - 1.0 + 3.0 * C.xxx;
    i = mod(i, 289.0);
    float4 p = permute(permute(permute(
                i.z + float4(0.0, i1.z, i2.z, 1.0))
              + i.y + float4(0.0, i1.y, i2.y, 1.0))
              + i.x + float4(0.0, i1.x, i2.x, 1.0));
    float n_ = 1.0 / 7.0;
    float3 ns = n_ * D.wyz - D.xzx;
    float4 j = p - 49.0 * floor(p * ns.z * ns.z);
    float4 x_ = floor(j * ns.z);
    float4 y_ = floor(j - 7.0 * x_);
    float4 x = x_ * ns.x + ns.yyyy;
    float4 y = y_ * ns.x + ns.yyyy;
    float4 h = 1.0 - abs(x) - abs(y);
    float4 b0 = float4(x.xy, y.xy);
    float4 b1 = float4(x.zw, y.zw);
    float4 s0 = floor(b0) * 2.0 + 1.0;
    float4 s1 = floor(b1) * 2.0 + 1.0;
    float4 sh = -step(h, float4(0.0));
    float4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    float4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    float3 p0 = float3(a0.xy, h.x);
    float3 p1 = float3(a0.zw, h.y);
    float3 p2 = float3(a1.xy, h.z);
    float3 p3 = float3(a1.zw, h.w);
    float4 norm = taylorInvSqrt(float4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    float4 m = max(0.6 - float4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, float4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
float2 coords(float2 pos) {
    float m = min(resolution.x, resolution.y);
    return float2(pos.x - 0.5 * resolution.x, 0.5 * resolution.y - pos.y) / m / scale;
}

half4 main(float2 fragCoord) {
    float2 q = coords(fragCoord);
    float t = time;
    float r = length(q);
    float R = radius;
    float p = r / R;
    if (p > 2.2) return half4(0.0);

    float core = exp(-2.0 * p * p);
    float body = ss(1.06, 0.62, p);

    float2 P = q / R;
    float pl = length(P);
    float nAmp = 0.20 + 0.28 * energy;
    float2 sp = P + nAmp * float2(snoise(float3(P * 0.7, noiseTime)), snoise(float3(P * 0.7 + 4.7, noiseTime)));
    float2 tangent = pl > 0.0 ? float2(-P.y, P.x) / pl : float2(0.0, 1.0);
    float wave = (0.018 + 0.025 * energy) * sin(pl * 5.0 - t * 2.0) * ss(0.0, 0.4, pl);
    sp += wave * tangent;
    sp = rot2(sp, flowSpin * 0.30);
    float2 gtoP = q - (hoverAmt > 0.001 ? hover : tap);
    sp += (gtoP / (length(gtoP) + 1e-4)) * (tapRipple(q) + hoverRipple(q)) * 0.5;
    float b0 = ss(1.15, 0.1, length(sp - orbs01.xy));
    float b1 = ss(1.30, 0.1, length(sp - orbs01.zw));
    float b2 = ss(1.20, 0.1, length(sp - orbs23.xy));
    float b3 = ss(1.25, 0.1, length(sp - orbs23.zw));

    float3 col = colBase;
    col = mix(col, colK0, b0);
    col = mix(col, colB, b1);
    col = mix(col, colC, b0 * 0.5);
    col = mix(col, colD, b2 * orbWeights.x);
    col = mix(col, colE, b3 * orbWeights.y);
    col = saturate3(col, 1.15);
    col = clamp(col * 1.12, 0.0, 1.0);
    col = desat(col, sat);

    float z = sqrt(max(1.0 - p * p, 0.0));
    float3 nrm = normalize(float3(q / R, z + 1e-4));
    float3 Ld = normalize(float3(-0.35, 0.45, 0.85));
    float diff = clamp(dot(nrm, Ld), 0.0, 1.0);
    col *= 0.80 + 0.20 * diff;
    float fres = pow(1.0 - clamp(nrm.z, 0.0, 1.0), 2.5);
    col += fres * 0.10 * colRim;

    float halo = exp(-sq(max(r - R * 0.8, 0.0) / 0.09));
    float haloA = halo * haloMix;
    float waves = clamp(b0 + 0.8 * b1, 0.0, 1.0);
    float bodyA = clamp(body * (0.15 + 0.60 * waves + 0.06 * core) * (0.92 + 0.08 * fres), 0.0, 1.0);
    float3 pm = col * bodyA + colHalo * haloA * (1.0 - bodyA);
    float al = bodyA + haloA * (1.0 - bodyA);
    return half4(half3(pm * gain), half(al * gain));
}
`;

let effect: SkRuntimeEffect | null | undefined;

/**
 * The compiled shader, shared by every glow: it compiles once, the first time a glow draws. Null
 * if Skia cannot compile it, in which case the glow draws nothing.
 */
export const getGlowEffect = () => {
  if (effect === undefined) {
    effect = Skia.RuntimeEffect.Make(SOURCE);
    if (!effect && __DEV__) {
      console.warn(
        '[@stream-io/stream-agents-react-native] VoiceGlow could not compile its shader, so it draws nothing. Please report this with your @shopify/react-native-skia version.',
      );
    }
  }
  return effect;
};
