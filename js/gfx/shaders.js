// Procedural WebGL2 shaders: dusk fog, lamps, flashlight, facade windows, ash. No deps.
export const WORLD_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNorm;
layout(location=2) in vec3 aColor; layout(location=3) in float aType;
uniform mat4 uProj, uView, uModel; uniform float uTime;
out vec3 vWorld, vNorm, vColor; out float vType; out vec3 vLocal; out vec2 vShadow;
void main(){
  vec4 wp = uModel * vec4(aPos,1.0);
  vWorld = wp.xyz; vLocal = aPos; vNorm = mat3(uModel) * aNorm; vShadow = aNorm.xz; vColor = aColor; vType = aType;
  gl_Position = uProj * uView * wp;
}`;
export const WORLD_FS = `#version 300 es
precision highp float;
in vec3 vWorld, vNorm, vColor; in float vType; in vec3 vLocal; in vec2 vShadow;
out vec4 frag;
uniform vec3 uCam; uniform float uTime, uDread, uBlackout;
uniform vec3 uFlashPos, uFlashDir; uniform float uFlashOn;
uniform vec4 uLights[8]; uniform vec3 uLightCol[8]; uniform int uLightCount;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
void main(){
  vec3 N = normalize(vNorm);
  vec3 base = vColor;
  if(vType < 0.5){ // ground: multi-scale asphalt grit + clean road markings
    float n = noise(vWorld.xz*0.7)*0.30 + noise(vWorld.xz*3.1)*0.18 + noise(vWorld.xz*11.0)*0.10;
    base *= 0.68 + n;
    // Distance to nearest road centreline (pitch 36, roadLines are multiples of 36).
    // City grid only: roadLines span -108..108. Without this clamp the
    // round()/36.0 markings repeat forever (144, 180, ...) like train tracks.
    bool inCity = abs(vWorld.x) <= 113.0 && abs(vWorld.z) <= 113.0;
    float dx = abs(vWorld.x - round(vWorld.x/36.0)*36.0);
    float dz = abs(vWorld.z - round(vWorld.z/36.0)*36.0);
    bool inX = dz < 5.0, inZ = dx < 5.0; // inside an intersection box: suppress dashes
    float dashCol = 0.45;
    if(inCity && inZ && !inX && dz < 0.16 && step(0.5, fract(vWorld.z/4.5)) > 0.5) base = mix(base, vec3(0.42,0.36,0.24), dashCol);
    else if(inCity && inX && !inZ && dx < 0.16 && step(0.5, fract(vWorld.x/4.5)) > 0.5) base = mix(base, vec3(0.42,0.36,0.24), dashCol);
    // Crosswalk bars: one orientation only, in the ring just inside an intersection.
    if(inCity && inX && inZ && dx > 2.2 && dz < 4.5 && step(0.6, fract(vWorld.z/1.7)) > 0.5) base = mix(base, vec3(0.4,0.38,0.34), 0.4);
    else if(inCity && inX && inZ && dz > 2.2 && dx < 4.5 && step(0.6, fract(vWorld.x/1.7)) > 0.5) base = mix(base, vec3(0.4,0.38,0.34), 0.4);
    if(max(abs(vWorld.x), abs(vWorld.z)) > 114.0) base *= 0.55; // outer wasteland darkens into fog
    if(abs(vWorld.x) < 30.0 && abs(vWorld.z) < 30.0) base = mix(base, vec3(0.34,0.32,0.29), 0.6); // plaza stone
  } else if(vType < 1.5){ // building facade: concrete + window grid
    float n = noise(vec2(vWorld.x*0.6, vWorld.y*0.6))*0.3 + noise(vec2(vWorld.z*0.6, vWorld.y*0.6))*0.2;
    base *= 0.8 + n;
    float horiz = abs(N.x) > abs(N.z) ? vWorld.z : vWorld.x;
    vec2 g = vec2(horiz/2.3, vWorld.y/3.4);
    vec2 f = fract(g);
    float win = step(0.25,f.x)*step(f.x,0.75)*step(0.3,f.y)*step(f.y,0.8);
    float lit = step(0.72, hash(floor(g)));
    base = mix(base, vec3(0.05,0.05,0.07), win*0.85);
    base = mix(base, vec3(1.0,0.62,0.25), win*lit*0.9);
    // Soft amber glow bleed spilling from lit windows onto the wall around them.
    float bleed = lit * (1.0-win) * step(0.12,f.x)*step(f.x,0.88)*step(0.18,f.y)*step(f.y,0.82);
    base = mix(base, vec3(0.24,0.15,0.06), bleed*0.35);
    if(N.y > 0.5) base *= 0.7; // roof
  } else if(vType < 2.5){ // props: rust streaks
    float n = noise(vWorld.xz*4.0 + vWorld.y*2.0);
    base *= 0.75 + n*0.5;
    base = mix(base, vec3(0.45,0.22,0.1), smoothstep(0.6,0.9,n)*0.5);
  } else if(vType < 3.5){ // sky dome gradient (goes cold/dark in blackout)
    float t = clamp(vLocal.y/120.0 + 0.5, 0.0, 1.0);
    base = mix(vec3(0.42,0.33,0.22), vec3(0.12,0.13,0.18), t);
    base = mix(base, vec3(0.85,0.5,0.2), pow(max(0.0,1.0-t*2.2),3.0)*0.5);
    base = mix(base, vec3(0.04,0.06,0.08), uBlackout);
  } else if(vType < 4.5){ // lamp head / beacon glow: streetlamp heads die in blackout, mast beacons (y>20) stay bright
    base = vec3(1.0,0.62,0.22) * (1.4 + 0.35*sin(uTime*9.0 + vWorld.x*3.1));
    base *= mix(1.0, step(20.0, vWorld.y) > 0.5 ? 1.15 : 0.12, uBlackout);
  } else if(vType < 5.5){ // Hunter eyes: pale glow (kept modest)
    base = vec3(0.85,0.95,1.0) * 1.4;
  } else if(vType > 8.5){ // soft radial contact shadow: feather from dark centre to asphalt at edges (vLocal = normalised footprint)
    float falloff = smoothstep(1.0, 0.4, length(vShadow));
    base = mix(vec3(0.16, 0.15, 0.15), vec3(0.02), falloff);
  } else if(vType > 7.5){ // legacy flat contact-shadow decal
    base = vec3(0.02);
  } else if(vType > 6.5){ // characters: no facade/rust/window patterns, muted only
    base = vColor * (0.85 + 0.3*noise(vWorld.xz*6.0 + vWorld.y*4.0));
  } else { // beacon / emissive amber
    base = vec3(1.0,0.55,0.15) * 1.8;
  }
  if(vType < 1.5) base *= mix(1.0, 0.45, uBlackout); // facades / lit windows go dark in blackout
  vec3 sunDir = normalize(vec3(-0.45,0.28,-0.55));
  // Dim ambient + sun in blackout; flashlight & emissive beacons below are exempt.
  vec3 col = base * (mix(vec3(0.16,0.14,0.12), vec3(0.035,0.045,0.05), uBlackout) + mix(vec3(0.35,0.26,0.16), vec3(0.1,0.11,0.13), uBlackout)*max(dot(N,sunDir),0.0));
  if(vType < 7.5){ // contact shadows stay flat/dark: no sun, lamp or flashlight response
  for(int i=0;i<8;i++){
    if(i>=uLightCount) break;
    vec3 lp = uLights[i].xyz; float inten = uLights[i].w;
    vec3 L = lp - vWorld; float d = length(L); L/=max(d,0.001);
    col += base * uLightCol[i] * inten * max(dot(N,L),0.0) / (1.0 + d*0.22 + d*d*0.03);
    float charMask = step(6.5, vType);
    // Stronger warm spill on ground = visible lamp light-pools on asphalt/sidewalks.
    col += uLightCol[i] * inten * mix(0.22, 0.10, step(0.5, vType)) * (1.0 - charMask*0.75) / (1.0 + d*0.3);
  }
  if(uFlashOn > 0.5){
    vec3 F = vWorld - uFlashPos; float fd = length(F); F/=max(fd,0.001);
    float cone = pow(max(dot(F,uFlashDir),0.0), 18.0);
    float charMask = step(6.5, vType);
    col += base * vec3(1.0,0.9,0.7) * cone * mix(3.0, 0.55, charMask) * mix(1.0, 1.3, uBlackout) / (1.0 + fd*0.12 + fd*fd*0.015); // clamped on characters; kept bright in blackout
  }
  }
  if(step(6.5, vType) > 0.5) col = min(col, vec3(0.55)); // hard cap: never neon
  float dist = length(vWorld - uCam);
  float fog = 1.0 - exp(-dist*dist*(0.00045 + 0.0004*uBlackout));
  vec3 fogCol = mix(vec3(0.36,0.28,0.2), vec3(0.06,0.09,0.10), uBlackout); // darker, cooler dread tint
  col = mix(col, fogCol, clamp(fog + uDread*0.08, 0.0, 0.92));
  float alpha = 1.0;
  if(vType >= 7.5){
    float sr = length(vShadow);
    alpha = (1.0 - smoothstep(0.15, 0.98, sr)) * 0.62;
    if(alpha <= 0.01) discard;
    col = vec3(0.02, 0.015, 0.012);
  }
  frag = vec4(col, alpha);
}`;
// Spotter sweep cone: unlit additive-friendly translucent wash. vFade
// (radial * edge, 0..1 from spotterConeGeometry) scaled by uAlphaScale
// (~0.28 near lens -> 0 at tip / side edges).
export const CONE_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNorm;
layout(location=2) in vec3 aColor; layout(location=3) in float aFade;
uniform mat4 uProj, uView, uModel;
out vec3 vColor; out float vFade;
void main(){ vColor = aColor; vFade = aFade; gl_Position = uProj * uView * uModel * vec4(aPos, 1.0); }`;
export const CONE_FS = `#version 300 es
precision highp float; in vec3 vColor; in float vFade; out vec4 frag;
uniform float uAlphaScale;
void main(){ float a = vFade * uAlphaScale; if(a <= 0.003) discard; frag = vec4(vColor, a); }`;
export const PARTICLE_VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in float aSeed;
uniform mat4 uProj, uView; uniform float uTime;
out float vA;
void main(){
  vec3 p = aPos;
  p.x += sin(uTime*0.35 + aSeed*17.0)*2.0 + uTime*0.6;
  p.z += cos(uTime*0.28 + aSeed*23.0)*2.0;
  p.y += sin(uTime*0.5 + aSeed*31.0)*0.6;
  if(p.x > 125.0) p.x -= 250.0; if(p.x < -125.0) p.x += 250.0;
  vec4 clip = uProj * uView * vec4(p,1.0);
  gl_Position = clip; gl_PointSize = clamp(90.0/-clip.z, 1.0, 5.0); vA = 0.35 + 0.3*sin(aSeed*40.0);
}`;
export const PARTICLE_FS = `#version 300 es
precision highp float; in float vA; out vec4 frag;
void main(){ vec2 c = gl_PointCoord*2.0-1.0; float d = dot(c,c);
  if(d>1.0) discard; frag = vec4(0.75,0.7,0.62, vA*(1.0-d)); }`;
