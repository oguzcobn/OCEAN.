/** Stage 03: numerically stable dielectric optics shared by the water fragment shader.
 * GLSL library only; no new render pass, texture, or physics dependency.
 * The GGX lobe uses the existing Smith-Schlick visibility approximation.
 */
export const WATER_OPTICS_GLSL = /* glsl */ `
  float dielectricFresnel(float cosThetaI, float n1, float n2) {
    float ci = clamp(cosThetaI, 0.0, 1.0);
    float eta = n1 / max(n2, 1e-5);
    float sinThetaT2 = eta * eta * max(0.0, 1.0 - ci * ci);
    if (sinThetaT2 >= 1.0) return 1.0;
    float ct = sqrt(max(0.0, 1.0 - sinThetaT2));
    float rs = (n1 * ci - n2 * ct) / max(1e-5, n1 * ci + n2 * ct);
    float rp = (n2 * ci - n1 * ct) / max(1e-5, n2 * ci + n1 * ct);
    return clamp(0.5 * (rs * rs + rp * rp), 0.0, 1.0);
  }

  // D * G / (4 N.V), with N.L already included in the incident-light integral.
  float oceanGgxLobe(float nh, float nv, float nl, float roughness) {
    if (nv <= 0.0 || nl <= 0.0 || nh <= 0.0) return 0.0;
    float a = max(0.006, roughness * roughness);
    float a2 = a * a;
    float nh2 = nh * nh;
    // Algebraically identical to 1 + nh2*(a2-1), without cancellation at nh=1.
    float denom = (1.0 - nh2) + nh2 * a2;
    float D = a2 / (3.14159265 * denom * denom);
    float k = (roughness + 1.0) * (roughness + 1.0) * 0.125;
    // Cancel nv analytically instead of dividing by a tiny clamped N.V.
    float visV = 1.0 / max(1e-5, nv * (1.0 - k) + k);
    float visL = nl / max(1e-5, nl * (1.0 - k) + k);
    return D * visV * visL * 0.25;
  }

  // Exact Fresnel at the reflecting microfacet, shared across both artistic lobes.
  float oceanDirectGlint(vec3 N, vec3 V, vec3 L, float roughness, float ior) {
    float nv = clamp(dot(N, V), 0.0, 1.0);
    float nl = clamp(dot(N, L), 0.0, 1.0);
    vec3 sum = V + L;
    float len2 = dot(sum, sum);
    if (nv <= 0.0 || nl <= 0.0 || len2 <= 1e-8) return 0.0;
    vec3 H = sum * inversesqrt(len2);
    float nh = clamp(dot(N, H), 0.0, 1.0);
    float vh = clamp(dot(V, H), 0.0, 1.0);
    float Fh = dielectricFresnel(vh, 1.0, ior);
    return Fh * (oceanGgxLobe(nh, nv, nl, roughness * 0.62) * 0.88 +
      oceanGgxLobe(nh, nv, nl, min(0.60, roughness * 2.0)) * 0.18);
  }
`;
