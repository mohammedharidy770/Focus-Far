import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { IslandLightingMode, RenderQuality } from '../types/focus';

interface TropicalIslandSceneProps {
  quality: RenderQuality;
  lightingMode: IslandLightingMode;
  completedSessions: number;
  sessionActive: boolean;
  paused: boolean;
  onBearingChange?: (degrees: number) => void;
}

type ResolvedPhase = 'dawn' | 'noon' | 'sunset' | 'night';

interface PhasePalette {
  skyStops: [string, string, string, string, string, string];
  sunGlow: [string, string];
  fogHex: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  sunHex: number;
  sunIntensity: number;
  sunPos: [number, number, number];
  rimHex: number;
  rimIntensity: number;
  oceanHex: number;
  beaconBase: number;
  moteOpacity: number;
}

const PHASE_PALETTES: Record<ResolvedPhase, PhasePalette> = {
  dawn: {
    skyStops: ['#122229', '#254448', '#526557', '#C97B56', '#F4AF76', '#FBD69D'],
    sunGlow: ['rgba(255, 224, 178, 0.9)', 'rgba(244, 152, 94, 0.42)'],
    fogHex: 0x3b4d47,
    hemiSkyHex: 0xb7d9cf,
    hemiGroundHex: 0x2e3524,
    hemiIntensity: 1.0,
    sunHex: 0xffb978,
    sunIntensity: 2.35,
    sunPos: [-24, 13, -42],
    rimHex: 0x89c4d1,
    rimIntensity: 0.72,
    oceanHex: 0x1a6868,
    beaconBase: 3.6,
    moteOpacity: 0.65,
  },
  noon: {
    skyStops: ['#0E2C38', '#1A4E5A', '#2E7072', '#6AA59A', '#A8D1BA', '#D7E8D5'],
    sunGlow: ['rgba(255, 252, 232, 0.85)', 'rgba(170, 225, 210, 0.3)'],
    fogHex: 0x385c57,
    hemiSkyHex: 0xbde8e5,
    hemiGroundHex: 0x384a2a,
    hemiIntensity: 1.15,
    sunHex: 0xfff0cc,
    sunIntensity: 2.8,
    sunPos: [-16, 32, -26],
    rimHex: 0x7bd3c8,
    rimIntensity: 0.8,
    oceanHex: 0x167a73,
    beaconBase: 2.0,
    moteOpacity: 0.45,
  },
  sunset: {
    skyStops: ['#09181A', '#143332', '#2B4C40', '#9B5636', '#DE8A4B', '#F2BE79'],
    sunGlow: ['rgba(255, 232, 178, 0.92)', 'rgba(242, 165, 90, 0.45)'],
    fogHex: 0x314a3e,
    hemiSkyHex: 0x9bd1c5,
    hemiGroundHex: 0x2a3520,
    hemiIntensity: 0.95,
    sunHex: 0xffc982,
    sunIntensity: 2.6,
    sunPos: [-28, 18, -38],
    rimHex: 0x7ac5b8,
    rimIntensity: 0.75,
    oceanHex: 0x186c66,
    beaconBase: 4.8,
    moteOpacity: 0.72,
  },
  night: {
    skyStops: ['#04090D', '#08131A', '#0D2129', '#142F36', '#1B3D42', '#234A4B'],
    sunGlow: ['rgba(182, 224, 235, 0.42)', 'rgba(92, 155, 168, 0.14)'],
    fogHex: 0x112021,
    hemiSkyHex: 0x527a88,
    hemiGroundHex: 0x121b15,
    hemiIntensity: 0.75,
    sunHex: 0x9fcbe0,
    sunIntensity: 1.15,
    sunPos: [20, 26, -34],
    rimHex: 0x458086,
    rimIntensity: 0.65,
    oceanHex: 0x0e3d42,
    beaconBase: 7.4,
    moteOpacity: 0.9,
  },
};

function resolvePhase(mode: IslandLightingMode): ResolvedPhase {
  if (mode !== 'auto') return mode;
  const hour = new Date().getHours();
  if (hour >= 5 && hour <= 8) return 'dawn';
  if (hour >= 9 && hour <= 16) return 'noon';
  if (hour >= 17 && hour <= 19) return 'sunset';
  return 'night';
}

const _vec3 = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _targetFog = new THREE.Color();
const _targetOcean = new THREE.Color();
const _targetSun = new THREE.Color();
const _targetHemiSky = new THREE.Color();
const _targetHemiGround = new THREE.Color();
const _targetRim = new THREE.Color();

function detectWebGLProfile(): { supported: boolean; isSoftware: boolean; isLowPowerGpu: boolean } {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl =
      (probeCanvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (probeCanvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return { supported: false, isSoftware: true, isLowPowerGpu: true };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftware = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    const isLowPowerGpu =
      isSoftware ||
      /Intel\(R\) HD Graphics|HD Graphics 4\d{3}|UHD Graphics|Microsoft Basic/i.test(gpu) ||
      (typeof navigator !== 'undefined' && navigator.hardwareConcurrency <= 4);
    return { supported: true, isSoftware, isLowPowerGpu };
  } catch {
    return { supported: false, isSoftware: true, isLowPowerGpu: true };
  }
}

function groundHeightAt(x: number, z: number): number {
  const dx1 = x - 3.5;
  const dz1 = z + 11.5;
  const dist1 = Math.sqrt(dx1 * dx1 + dz1 * dz1);
  const mask1 = Math.max(0, 1 - dist1 / 21);

  const dx2 = x + 14;
  const dz2 = z + 21;
  const dist2 = Math.sqrt(dx2 * dx2 + dz2 * dz2);
  const mask2 = Math.max(0, 1 - dist2 / 18);

  const combined = Math.max(mask1, mask2 * 0.9);
  const ridge =
    Math.sin(x * 0.16 + 0.5) * Math.cos(z * 0.14) * 2.1 +
    Math.sin(x * 0.35 + 1.1) * 0.55;
  const bluff = Math.exp(-((x - 4.5) * (x - 4.5) + (z + 10.5) * (z + 10.5)) / 42) * 4.8;
  return combined * combined * 4.9 + ridge * combined + bluff - 0.55;
}

function paintSkyCanvas(canvas: HTMLCanvasElement, phase: ResolvedPhase): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const palette = PHASE_PALETTES[phase];
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  const stops = [0, 0.28, 0.52, 0.72, 0.87, 1.0];
  palette.skyStops.forEach((hex, idx) => grad.addColorStop(stops[idx], hex));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const sunX = phase === 'night' ? 340 : 180;
  const sunY = phase === 'noon' ? 280 : phase === 'night' ? 240 : 415;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, 190);
  sunGrad.addColorStop(0, palette.sunGlow[0]);
  sunGrad.addColorStop(0.28, palette.sunGlow[1]);
  sunGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 120, 512, 392);
}

function createWatchtowerOutpost(): {
  group: THREE.Group;
  radarDish: THREE.Object3D;
  beaconLight: THREE.PointLight;
  lighthouseGlow: THREE.Mesh;
  campfireGlow: THREE.PointLight;
  campfireGroup: THREE.Group;
  fireMat: THREE.MeshBasicMaterial;
} {
  const outpost = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x5d442f,
    roughness: 0.85,
    metalness: 0.05,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x3b4732,
    roughness: 0.38,
    metalness: 0.62,
  });
  const rustMat = new THREE.MeshStandardMaterial({
    color: 0xb9683c,
    roughness: 0.45,
    metalness: 0.35,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    color: 0x162b3b,
    roughness: 0.18,
    metalness: 0.85,
  });

  // 1-4: Timber stilts
  const postGeo = new THREE.CylinderGeometry(0.11, 0.15, 4.1, 6);
  for (const [px, pz] of [
    [-1.15, -1.15],
    [1.15, -1.15],
    [-1.15, 1.15],
    [1.15, 1.15],
  ] as const) {
    const post = new THREE.Mesh(postGeo, woodMat);
    post.position.set(px, 2.05, pz);
    post.castShadow = true;
    post.receiveShadow = true;
    outpost.add(post);
  }

  // 5: Timber deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.22, 3.0), woodMat);
  deck.position.set(0, 2.45, 0);
  deck.castShadow = true;
  deck.receiveShadow = true;
  outpost.add(deck);

  // 6: Guardrails
  const railGeo = new THREE.BoxGeometry(2.8, 0.08, 0.08);
  for (const rz of [-1.35, 1.35]) {
    const r = new THREE.Mesh(railGeo, woodMat);
    r.position.set(0, 3.1, rz);
    outpost.add(r);
  }

  // 7: Tactical canopy roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.5, 1.2, 4), metalMat);
  roof.position.set(0, 4.5, 0);
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  outpost.add(roof);

  // 8: Solar panel
  const solar = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.07, 0.8), solarMat);
  solar.position.set(0.75, 4.7, 0.55);
  solar.rotation.set(0.42, 0.25, -0.22);
  outpost.add(solar);

  // 9: Radio relay mast + rotating dish + beacon lantern
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 2.5, 6), metalMat);
  mast.position.set(-0.65, 5.5, -0.4);
  outpost.add(mast);

  const radarPivot = new THREE.Group();
  radarPivot.position.set(-0.65, 6.2, -0.4);
  const dish = new THREE.Mesh(
    new THREE.ConeGeometry(0.36, 0.24, 8, 1, true),
    rustMat
  );
  dish.rotation.z = Math.PI / 2;
  dish.position.x = 0.16;
  radarPivot.add(dish);
  outpost.add(radarPivot);

  const fireMat = new THREE.MeshBasicMaterial({ color: 0xff9a44 });
  const beaconTip = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), fireMat);
  beaconTip.position.set(-0.65, 6.82, -0.4);
  outpost.add(beaconTip);

  const lighthouseGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.45, 12, 12),
    new THREE.MeshBasicMaterial({
      color: 0xff9e4a,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    })
  );
  lighthouseGlow.position.set(-0.65, 6.82, -0.4);
  outpost.add(lighthouseGlow);

  // 10: Deck lantern
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.26, 6), fireMat);
  lantern.position.set(0.7, 2.7, 0.85);
  outpost.add(lantern);

  const beaconLight = new THREE.PointLight(0xff8e3c, 5.0, 18, 1.7);
  beaconLight.position.set(0.7, 3.0, 0.85);
  outpost.add(beaconLight);

  // 11: Progress-unlocked Campfire Ring right beside outpost headland
  const campfireGroup = new THREE.Group();
  campfireGroup.position.set(-2.3, 0.15, 1.8);
  const stoneGeo = new THREE.DodecahedronGeometry(0.18, 0);
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x4b4e45, roughness: 0.92, flatShading: true });
  for (let s = 0; s < 6; s++) {
    const a = (s / 6) * Math.PI * 2;
    const stone = new THREE.Mesh(stoneGeo, stoneMat);
    stone.position.set(Math.cos(a) * 0.42, 0.08, Math.sin(a) * 0.42);
    campfireGroup.add(stone);
  }
  const flameMesh = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.62, 5), fireMat);
  flameMesh.position.y = 0.34;
  campfireGroup.add(flameMesh);
  const campfireGlow = new THREE.PointLight(0xff7722, 0, 11, 2);
  campfireGlow.position.set(0, 0.6, 0);
  campfireGroup.add(campfireGlow);
  outpost.add(campfireGroup);

  // 12: Contact shadow disc
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 64;
  shadowCanvas.height = 64;
  const sCtx = shadowCanvas.getContext('2d');
  if (sCtx) {
    const grad = sCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(5, 8, 6, 0.55)');
    grad.addColorStop(1, 'rgba(5, 8, 6, 0)');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, 64, 64);
  }
  const contactDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 4.6),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(shadowCanvas),
      transparent: true,
      depthWrite: false,
    })
  );
  contactDisc.rotation.x = -Math.PI / 2;
  contactDisc.position.y = 0.04;
  outpost.add(contactDisc);

  return {
    group: outpost,
    radarDish: radarPivot,
    beaconLight,
    lighthouseGlow,
    campfireGlow,
    campfireGroup,
    fireMat,
  };
}

export const TropicalIslandScene: React.FC<TropicalIslandSceneProps> = ({
  quality,
  lightingMode,
  completedSessions,
  sessionActive,
  paused,
  onBearingChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef(sessionActive);
  const pausedRef = useRef(paused);
  const qualityRef = useRef(quality);
  const lightingModeRef = useRef<IslandLightingMode>(lightingMode);
  const completedRef = useRef<number>(completedSessions);
  const bearingCbRef = useRef(onBearingChange);
  const resumeLoopRef = useRef<(() => void) | null>(null);
  const phaseUpdaterRef = useRef<((phase: ResolvedPhase) => void) | null>(null);
  const [fallbackMode, setFallbackMode] = useState(false);

  const resolvedPhase = resolvePhase(lightingMode);

  useEffect(() => {
    activeRef.current = sessionActive;
  }, [sessionActive]);

  useEffect(() => {
    pausedRef.current = paused;
    if (!paused) {
      resumeLoopRef.current?.();
    }
  }, [paused]);

  useEffect(() => {
    qualityRef.current = quality;
  }, [quality]);

  useEffect(() => {
    lightingModeRef.current = lightingMode;
    phaseUpdaterRef.current?.(resolvePhase(lightingMode));
  }, [lightingMode]);

  useEffect(() => {
    completedRef.current = completedSessions;
  }, [completedSessions]);

  useEffect(() => {
    bearingCbRef.current = onBearingChange;
  }, [onBearingChange]);

  useEffect(() => {
    if (quality === 'off') {
      setFallbackMode(true);
      return;
    }

    const probe = detectWebGLProfile();
    if (!probe.supported) {
      setFallbackMode(true);
      return;
    }
    setFallbackMode(false);

    const mount = containerRef.current;
    if (!mount) return;

    const isSoftwareGl = probe.isSoftware;
    const isEco = quality === 'eco' || (quality === 'auto' && probe.isLowPowerGpu);
    let currentPhase = resolvePhase(lightingModeRef.current);
    const initialPalette = PHASE_PALETTES[currentPhase];

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(initialPalette.fogHex, 0.0115);

    const width = mount.clientWidth || window.innerWidth;
    const height = mount.clientHeight || window.innerHeight;
    const camera = new THREE.PerspectiveCamera(50, width / height, 0.2, 260);
    camera.position.set(12.5, 5.4, 16.5);
    camera.lookAt(-1.5, 2.3, -11);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: quality === 'high' && !isSoftwareGl,
        powerPreference: isEco ? 'low-power' : 'high-performance',
      });
    } catch {
      setFallbackMode(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : isEco ? 1 : Math.min(window.devicePixelRatio, 1.5)
    );
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = quality === 'high' && !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvasEl = renderer.domElement;
    canvasEl.style.width = '100%';
    canvasEl.style.height = '100%';
    canvasEl.style.display = 'block';
    mount.appendChild(canvasEl);

    let envTex: THREE.Texture | null = null;
    if (!isEco) {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      pmremGenerator.dispose();
    }

    // 1. Dynamic Time-of-Day Tropical Sky Dome
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 512;
    skyCanvas.height = 512;
    paintSkyCanvas(skyCanvas, currentPhase);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyGeo = new THREE.SphereGeometry(140, 24, 16);
    const skyMat = new THREE.MeshBasicMaterial({
      map: skyTex,
      side: THREE.BackSide,
      fog: false,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyDome);

    // 2. Three-Point Dynamic Atmospheric Lighting
    const hemiLight = new THREE.HemisphereLight(
      initialPalette.hemiSkyHex,
      initialPalette.hemiGroundHex,
      isEco ? initialPalette.hemiIntensity + 0.18 : initialPalette.hemiIntensity
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(initialPalette.sunHex, initialPalette.sunIntensity);
    sunLight.position.set(...initialPalette.sunPos);
    if (!isEco) {
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 2;
      sunLight.shadow.camera.far = 95;
      const d = 24;
      sunLight.shadow.camera.left = -d;
      sunLight.shadow.camera.right = d;
      sunLight.shadow.camera.top = d;
      sunLight.shadow.camera.bottom = -d;
      sunLight.shadow.bias = -0.0005;
      sunLight.shadow.normalBias = 0.02;
    }
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(initialPalette.rimHex, initialPalette.rimIntensity);
    rimLight.position.set(18, 9, 20);
    scene.add(rimLight);

    phaseUpdaterRef.current = (nextPhase: ResolvedPhase) => {
      if (nextPhase !== currentPhase) {
        currentPhase = nextPhase;
        paintSkyCanvas(skyCanvas, nextPhase);
        skyTex.needsUpdate = true;
      }
    };

    // 3. Sculpted Tropical Island Terrain
    const terrainSegs = isEco ? 36 : 54;
    const terrainGeo = new THREE.PlaneGeometry(80, 80, terrainSegs, terrainSegs);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    const colors = new Float32Array(posAttr.count * 3);

    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      const vy = groundHeightAt(vx, vz);
      posAttr.setY(i, vy);

      if (vy < 0.25) {
        _color.setHex(0xb89d72);
      } else if (vy < 1.0) {
        _color.setHex(0x6d7d47);
      } else if (vy < 3.2) {
        _color.setHex(0x314a26);
      } else {
        _color.setHex(0x24361d);
      }
      colors[i * 3] = _color.r;
      colors[i * 3 + 1] = _color.g;
      colors[i * 3 + 2] = _color.b;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();

    const terrainMesh = new THREE.Mesh(
      terrainGeo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.04,
        flatShading: true,
      })
    );
    terrainMesh.receiveShadow = renderer.shadowMap.enabled;
    scene.add(terrainMesh);

    // 4. Tropical Ocean with Animated PBR Waves
    const oceanGeo = new THREE.PlaneGeometry(240, 240, isEco ? 20 : 34, isEco ? 20 : 34);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanUniforms = { uTime: { value: 0 } };
    const oceanMat = new THREE.MeshStandardMaterial({
      color: initialPalette.oceanHex,
      roughness: isEco ? 0.34 : 0.14,
      metalness: isEco ? 0.32 : 0.78,
    });
    oceanMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = oceanUniforms.uTime;
      shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed.y += sin(transformed.x * 0.28 + uTime * 1.1) * 0.13 + cos(transformed.z * 0.34 + uTime * 0.85) * 0.11;`
      );
    };
    const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    oceanMesh.position.y = 0.02;
    scene.add(oceanMesh);

    // 5. Distant Volcanic Peaks
    const mountainGeo = new THREE.ConeGeometry(16, 24, 6);
    const mountainMat = new THREE.MeshStandardMaterial({
      color: 0x1e332d,
      roughness: 0.94,
      metalness: 0.03,
      flatShading: true,
    });
    const mountainSpots: Array<[number, number, number, number]> = [
      [-46, -58, 1.4, 1.35],
      [-20, -68, 1.8, 1.7],
      [8, -74, 1.9, 1.45],
      [38, -64, 1.5, 1.25],
      [-62, -32, 1.3, 1.15],
      [54, -40, 1.4, 1.2],
      [-6, -88, 2.3, 2.0],
      [-34, -82, 1.8, 1.5],
    ];
    const mountains = new THREE.InstancedMesh(mountainGeo, mountainMat, mountainSpots.length);
    mountainSpots.forEach(([mx, mz, sx, sy], idx) => {
      _dummy.position.set(mx, 8.2 * sy - 2, mz);
      _dummy.rotation.set(0, idx * 0.7, 0);
      _dummy.scale.set(sx, sy, sx);
      _dummy.updateMatrix();
      mountains.setMatrixAt(idx, _dummy.matrix);
    });
    mountains.instanceMatrix.needsUpdate = true;
    mountains.computeBoundingSphere();
    scene.add(mountains);

    // 6. Curved Tropical Palm Trees (InstancedMesh)
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.22, 1.6, 0.08),
      new THREE.Vector3(0.55, 3.2, 0.16),
      new THREE.Vector3(0.95, 4.7, 0.22),
    ]);
    const trunkGeo = new THREE.TubeGeometry(trunkCurve, 7, 0.14, 5, false);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x6b4e35,
      roughness: 0.88,
      metalness: 0.04,
      flatShading: true,
    });

    const palmCount = isEco ? 18 : 28;
    const trunksMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, palmCount);
    trunksMesh.castShadow = renderer.shadowMap.enabled;

    const frondsPerPalm = 6;
    const frondGeo = new THREE.ConeGeometry(0.42, 2.7, 4);
    frondGeo.rotateX(Math.PI / 2.2);
    frondGeo.translate(0, 0, 1.2);
    const frondMat = new THREE.MeshStandardMaterial({
      color: 0x4b7434,
      roughness: 0.72,
      metalness: 0.06,
      flatShading: true,
    });
    const frondsMesh = new THREE.InstancedMesh(frondGeo, frondMat, palmCount * frondsPerPalm);

    const palmData: Array<{
      x: number;
      y: number;
      z: number;
      rotY: number;
      scale: number;
      tipX: number;
      tipY: number;
      tipZ: number;
    }> = [];

    for (let i = 0; i < palmCount; i++) {
      const onWestIsle = i % 3 === 0;
      const centerX = onWestIsle ? -14 : 3.5;
      const centerZ = onWestIsle ? -21 : -11.5;
      const angle = (i * 2.39996) % (Math.PI * 2);
      const radius = 3.6 + ((i * 3.7) % 10.5);
      const px = centerX + Math.cos(angle) * radius;
      const pz = centerZ + Math.sin(angle) * radius;
      const py = Math.max(0.22, groundHeightAt(px, pz));
      const scale = 0.82 + (i % 5) * 0.1;
      const rotY = angle + (i % 2 === 0 ? 0.5 : -0.5);

      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);
      const localTipX = 0.95 * scale;
      const localTipZ = 0.22 * scale;
      const tipX = px + localTipX * cosR + localTipZ * sinR;
      const tipZ = pz - localTipX * sinR + localTipZ * cosR;
      const tipY = py + 4.65 * scale;

      palmData.push({ x: px, y: py, z: pz, rotY, scale, tipX, tipY, tipZ });

      _dummy.position.set(px, py - 0.1, pz);
      _dummy.rotation.set(0, rotY, 0);
      _dummy.scale.setScalar(scale);
      _dummy.updateMatrix();
      trunksMesh.setMatrixAt(i, _dummy.matrix);
    }
    trunksMesh.instanceMatrix.needsUpdate = true;
    trunksMesh.computeBoundingSphere();
    scene.add(trunksMesh);

    palmData.forEach((p, idx) => {
      for (let f = 0; f < frondsPerPalm; f++) {
        const frondIdx = idx * frondsPerPalm + f;
        _dummy.position.set(p.tipX, p.tipY, p.tipZ);
        _dummy.rotation.set(0.28, (f / frondsPerPalm) * Math.PI * 2 + idx * 0.3, 0.12);
        _dummy.scale.setScalar(p.scale);
        _dummy.updateMatrix();
        frondsMesh.setMatrixAt(frondIdx, _dummy.matrix);
        _color.setHSL(0.25 + ((idx + f) % 4) * 0.015, 0.44, 0.27 + (f % 2) * 0.05);
        frondsMesh.setColorAt(frondIdx, _color);
      }
    });
    frondsMesh.instanceMatrix.needsUpdate = true;
    if (frondsMesh.instanceColor) frondsMesh.instanceColor.needsUpdate = true;
    frondsMesh.computeBoundingSphere();
    scene.add(frondsMesh);

    // 7. Coastal Boulders
    const rockGeo = new THREE.DodecahedronGeometry(0.95, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x474a40,
      roughness: 0.9,
      metalness: 0.06,
      flatShading: true,
    });
    const rockCount = 20;
    const rocksMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    for (let i = 0; i < rockCount; i++) {
      const a = (i / rockCount) * Math.PI * 2;
      const r = 10.5 + (i % 4) * 2.8;
      const rx = 3.5 + Math.cos(a) * r;
      const rz = -11.5 + Math.sin(a) * r;
      const ry = Math.max(-0.1, groundHeightAt(rx, rz));
      _dummy.position.set(rx, ry, rz);
      _dummy.rotation.set(i * 0.4, i * 0.9, i * 0.2);
      _dummy.scale.set(1.1 + (i % 3) * 0.35, 0.6 + (i % 2) * 0.25, 1.0);
      _dummy.updateMatrix();
      rocksMesh.setMatrixAt(i, _dummy.matrix);
    }
    rocksMesh.instanceMatrix.needsUpdate = true;
    rocksMesh.computeBoundingSphere();
    scene.add(rocksMesh);

    // 8. Hero Watchtower Outpost & Progress Campfire
    const outpost = createWatchtowerOutpost();
    const outpostY = groundHeightAt(4.6, -10.4);
    outpost.group.position.set(4.6, outpostY - 0.1, -10.4);
    outpost.group.rotation.y = -0.58;
    scene.add(outpost.group);

    // 9. Soaring Tropical Seabirds (count scales with completed sessions: 3..10)
    const birdGeo = new THREE.ConeGeometry(0.18, 0.55, 3);
    birdGeo.rotateX(Math.PI / 2);
    birdGeo.scale(2.4, 0.2, 1.0);
    const birdMat = new THREE.MeshBasicMaterial({ color: 0x151e19 });
    const maxBirds = 10;
    const birdsMesh = new THREE.InstancedMesh(birdGeo, birdMat, maxBirds);
    birdsMesh.frustumCulled = false;
    scene.add(birdsMesh);

    // 10. Floating Golden Jungle Fireflies / Embers
    const moteCount = isEco ? 45 : 95;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = -12 + ((i * 7.1) % 30);
      motePos[i * 3 + 1] = 1.4 + ((i * 2.3) % 7);
      motePos[i * 3 + 2] = -22 + ((i * 5.9) % 24);
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0xf7c57c,
      size: 0.15,
      transparent: true,
      opacity: initialPalette.moteOpacity,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let pointerX = 0;
    let pointerY = 0;
    let camX = 12.5;
    let camY = 5.4;
    let camZ = 16.5;

    const onPointerMove = (e: PointerEvent) => {
      if (pausedRef.current || document.hidden) return;
      pointerX = (e.clientX / window.innerWidth - 0.5) * 2;
      pointerY = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const onResize = () => {
      if (!mount) return;
      const w = mount.clientWidth || window.innerWidth;
      const h = mount.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFallbackMode(true);
    };
    const onContextRestored = () => {
      setFallbackMode(false);
    };
    canvasEl.addEventListener('webglcontextlost', onContextLost);
    canvasEl.addEventListener('webglcontextrestored', onContextRestored);

    let disposed = false;
    let frameId = 0;
    let frameCounter = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let lastReportedBearing = -1;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync && gl.deleteSync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function scheduleNext() {
      if (disposed || document.hidden || pausedRef.current || qualityRef.current === 'off') {
        return;
      }
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    function tick() {
      if (disposed) return;
      if (document.hidden || pausedRef.current || qualityRef.current === 'off') {
        frameId = 0;
        return;
      }

      const now = performance.now();
      const delta = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      frameCounter += 1;

      elapsed += delta;
      oceanUniforms.uTime.value = elapsed;

      // Smoothly transition atmosphere to match Dawn/Noon/Sunset/Night
      const activePhase = resolvePhase(lightingModeRef.current);
      if (activePhase !== currentPhase) {
        currentPhase = activePhase;
        paintSkyCanvas(skyCanvas, activePhase);
        skyTex.needsUpdate = true;
      }
      const pal = PHASE_PALETTES[currentPhase];
      const fog = scene.fog as THREE.FogExp2;
      _targetFog.setHex(pal.fogHex);
      fog.color.lerp(_targetFog, 1 - Math.exp(-2.2 * delta));
      _targetOcean.setHex(pal.oceanHex);
      oceanMat.color.lerp(_targetOcean, 1 - Math.exp(-2.2 * delta));
      _targetSun.setHex(pal.sunHex);
      sunLight.color.lerp(_targetSun, 1 - Math.exp(-2.2 * delta));
      sunLight.intensity = THREE.MathUtils.damp(sunLight.intensity, pal.sunIntensity, 2.2, delta);
      sunLight.position.x = THREE.MathUtils.damp(sunLight.position.x, pal.sunPos[0], 2.0, delta);
      sunLight.position.y = THREE.MathUtils.damp(sunLight.position.y, pal.sunPos[1], 2.0, delta);
      sunLight.position.z = THREE.MathUtils.damp(sunLight.position.z, pal.sunPos[2], 2.0, delta);
      _targetHemiSky.setHex(pal.hemiSkyHex);
      hemiLight.color.lerp(_targetHemiSky, 1 - Math.exp(-2.2 * delta));
      _targetHemiGround.setHex(pal.hemiGroundHex);
      hemiLight.groundColor.lerp(_targetHemiGround, 1 - Math.exp(-2.2 * delta));
      _targetRim.setHex(pal.rimHex);
      rimLight.color.lerp(_targetRim, 1 - Math.exp(-2.2 * delta));
      moteMat.opacity = THREE.MathUtils.damp(
        moteMat.opacity,
        Math.min(0.95, pal.moteOpacity + Math.min(0.2, completedRef.current * 0.03)),
        2.0,
        delta
      );

      // Smooth cinematic camera glide + mouse parallax
      const targetX = (activeRef.current ? 10.2 : 12.5) + pointerX * 1.9 + Math.sin(elapsed * 0.18) * 0.6;
      const targetY = (activeRef.current ? 4.8 : 5.4) - pointerY * 0.7;
      const targetZ = activeRef.current ? 13.8 : 16.5;

      camX = THREE.MathUtils.damp(camX, targetX, 3.0, delta);
      camY = THREE.MathUtils.damp(camY, targetY, 3.0, delta);
      camZ = THREE.MathUtils.damp(camZ, targetZ, 3.0, delta);

      camera.position.set(camX, camY, camZ);
      _vec3.set(activeRef.current ? 1.8 : -0.8, 2.3, -10.8);
      camera.lookAt(_vec3);

      // Compass bearing update
      const rawDeg = Math.round(((315 + pointerX * 22 + Math.sin(elapsed * 0.18) * 4) % 360 + 360) % 360);
      if (rawDeg !== lastReportedBearing) {
        lastReportedBearing = rawDeg;
        bearingCbRef.current?.(rawDeg);
      }

      // Outpost beacon & progress-driven campfire + lighthouse intensity
      const sessionBoost = activeRef.current ? 1.8 : 0;
      const progressBoost = Math.min(3.5, completedRef.current * 0.55);
      outpost.radarDish.rotation.y = elapsed * (activeRef.current ? 1.35 : 0.75);
      outpost.beaconLight.intensity =
        pal.beaconBase + sessionBoost + progressBoost + Math.sin(elapsed * 5.2) * 0.7 + Math.cos(elapsed * 9.0) * 0.35;
      const glowScale = 0.85 + Math.min(0.85, completedRef.current * 0.12) + Math.sin(elapsed * 3.5) * 0.1;
      outpost.lighthouseGlow.scale.setScalar(glowScale);
      const campfireVisible = completedRef.current >= 1 || activeRef.current;
      outpost.campfireGroup.visible = campfireVisible;
      outpost.campfireGlow.intensity = campfireVisible
        ? 3.2 + Math.sin(elapsed * 7.4) * 0.85 + (activeRef.current ? 1.4 : 0)
        : 0;

      // Palm canopy sway
      if (!isEco || frameCounter % 2 === 0) {
        for (let i = 0; i < palmCount; i++) {
          const p = palmData[i];
          const sway = Math.sin(elapsed * 1.15 + i * 0.7) * 0.055;
          for (let f = 0; f < frondsPerPalm; f++) {
            const frondIdx = i * frondsPerPalm + f;
            _dummy.position.set(p.tipX, p.tipY, p.tipZ);
            _dummy.rotation.set(0.28 + sway, (f / frondsPerPalm) * Math.PI * 2 + i * 0.3, 0.12 + sway * 0.5);
            _dummy.scale.setScalar(p.scale);
            _dummy.updateMatrix();
            frondsMesh.setMatrixAt(frondIdx, _dummy.matrix);
          }
        }
        frondsMesh.instanceMatrix.needsUpdate = true;
      }

      // Soaring seabirds scaling with completed sessions (min 3, max 10)
      const visibleBirds = Math.min(maxBirds, 3 + completedRef.current);
      birdsMesh.count = visibleBirds;
      for (let b = 0; b < visibleBirds; b++) {
        const orbitAngle = elapsed * (0.18 + b * 0.025) + b * 1.1;
        const r = 13 + (b % 3) * 4.5;
        const bx = -2 + Math.cos(orbitAngle) * r;
        const bz = -15 + Math.sin(orbitAngle) * r;
        const by = 8.5 + Math.sin(elapsed * 1.2 + b) * 0.7;
        _dummy.position.set(bx, by, bz);
        _dummy.rotation.set(0, -orbitAngle, Math.sin(elapsed * 4.5 + b) * 0.14);
        _dummy.scale.setScalar(0.85 + (b % 2) * 0.25);
        _dummy.updateMatrix();
        birdsMesh.setMatrixAt(b, _dummy.matrix);
      }
      birdsMesh.instanceMatrix.needsUpdate = true;

      motes.position.y = Math.sin(elapsed * 0.45) * 0.35;
      motes.rotation.y = elapsed * 0.02;

      renderer.render(scene, camera);
      scheduleNext();
    }

    resumeLoopRef.current = () => {
      if (!disposed && !document.hidden && !pausedRef.current && qualityRef.current !== 'off' && frameId === 0) {
        lastTime = performance.now();
        tick();
      }
    };

    const onVisibilityChange = () => {
      if (!document.hidden) {
        resumeLoopRef.current?.();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    renderer.render(scene, camera);
    if (!pausedRef.current && !document.hidden) {
      scheduleNext();
    }

    return () => {
      disposed = true;
      resumeLoopRef.current = null;
      phaseUpdaterRef.current = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      canvasEl.removeEventListener('webglcontextlost', onContextLost);
      canvasEl.removeEventListener('webglcontextrestored', onContextRestored);

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          obj.geometry?.dispose();
          const mat = obj.material;
          if (Array.isArray(mat)) {
            mat.forEach((m) => {
              if ('map' in m && m.map instanceof THREE.Texture) m.map.dispose();
              m.dispose();
            });
          } else if (mat) {
            if ('map' in mat && mat.map instanceof THREE.Texture) mat.map.dispose();
            mat.dispose();
          }
        }
      });
      envTex?.dispose();
      renderer.dispose();
      if (canvasEl.parentNode === mount) {
        mount.removeChild(canvasEl);
      }
    };
  }, [quality]);

  const fallbackBg =
    resolvedPhase === 'night'
      ? 'radial-gradient(ellipse 75% 55% at 50% 30%, rgba(72, 130, 145, 0.25), transparent 65%), linear-gradient(180deg, #060D12 0%, #0D1E22 50%, #0B100D 100%)'
      : resolvedPhase === 'noon'
      ? 'radial-gradient(ellipse 75% 55% at 30% 30%, rgba(168, 215, 200, 0.35), transparent 65%), linear-gradient(180deg, #103239 0%, #1F514F 50%, #0B100D 100%)'
      : 'radial-gradient(ellipse 75% 55% at 24% 38%, rgba(222, 138, 75, 0.35), transparent 65%), radial-gradient(ellipse 80% 60% at 75% 70%, rgba(22, 94, 90, 0.4), transparent 70%), linear-gradient(180deg, #0D201F 0%, #17332F 50%, #0B100D 100%)';

  return (
    <div className="fixed inset-0 z-0 overflow-hidden bg-[#0B100D]" aria-hidden="true">
      {fallbackMode ? (
        <div className="absolute inset-0" style={{ background: fallbackBg }}>
          <svg
            viewBox="0 0 1440 900"
            preserveAspectRatio="xMidYMid slice"
            className="h-full w-full opacity-55"
          >
            <circle cx="420" cy="430" r="110" fill="rgba(242,190,121,0.18)" />
            <path
              d="M0 640 L180 540 L370 590 L580 460 L790 555 L1030 475 L1260 560 L1440 500 L1440 900 L0 900 Z"
              fill="#14231D"
            />
            <path
              d="M0 740 Q320 660 660 715 T1440 680 L1440 900 L0 900 Z"
              fill="#0B100D"
            />
          </svg>
        </div>
      ) : (
        <div ref={containerRef} className="h-full w-full" />
      )}
      <div
        className="pointer-events-none absolute inset-0 tactical-grain"
        style={{
          background:
            'radial-gradient(ellipse 70% 62% at 50% 45%, rgba(11,16,13,0.06) 0%, rgba(11,16,13,0.52) 78%, rgba(11,16,13,0.82) 100%)',
        }}
      />
    </div>
  );
};
