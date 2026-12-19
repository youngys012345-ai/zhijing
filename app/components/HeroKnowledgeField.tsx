"use client";

import { Pause, Play } from "@phosphor-icons/react";
import { useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

type MotionMode = "auto" | "on" | "off";
type MotionQuality = "high" | "balanced" | "static";
type ParticleTone = "amber" | "blue" | "white";

type BrainParticle = {
  route: "fan" | "edge";
  phase: number;
  speed: number;
  size: number;
  side: -1 | 1;
  reach: number;
  bandOffset: number;
  curlAmount: number;
  curlPhase: number;
  luminosity: number;
  tail: number;
  targetX: number;
  targetY: number;
  controlAX: number;
  controlAY: number;
  controlBX: number;
  controlBY: number;
};

type FlowField = {
  start: [number, number];
  controlA: [number, number];
  controlB: [number, number];
  end: [number, number];
  width: number;
  strength: number;
  tones: ParticleTone[];
};

type AmbientParticle = {
  field: number;
  phase: number;
  speed: number;
  size: number;
  lateral: number;
  tone: ParticleTone;
  driftPhase: number;
  tail: number;
};

const motionPreferenceKey = "zhijing-hero-motion-v1";
const sourceSize = { width: 3200, height: 1800 };
const sourceOrigin = { x: .495, y: .684 };
const cloudBoundary = [
  [0, .285], [.075, .34], [.16, .405], [.25, .45], [.34, .505],
  [.42, .58], [.485, .665], [.52, .642], [.61, .565], [.7, .505],
  [.79, .445], [.9, .355], [1, .292],
] as const;

const flowFields: FlowField[] = [
  { start: [.045, .15], controlA: [.09, .075], controlB: [.15, .08], end: [.205, .145], width: .018, strength: .62, tones: ["white", "blue", "white"] },
  { start: [.145, .29], controlA: [.205, .205], controlB: [.27, .31], end: [.325, .205], width: .025, strength: .72, tones: ["blue", "white", "blue"] },
  { start: [.18, .37], controlA: [.13, .305], controlB: [.285, .285], end: [.25, .39], width: .022, strength: .92, tones: ["amber", "amber", "white"] },
  { start: [.34, .255], controlA: [.405, .175], controlB: [.49, .18], end: [.565, .105], width: .019, strength: .78, tones: ["amber", "white", "blue"] },
  { start: [.47, .34], controlA: [.535, .24], controlB: [.62, .31], end: [.69, .205], width: .021, strength: .7, tones: ["amber", "blue", "white"] },
  { start: [.635, .405], controlA: [.71, .33], controlB: [.79, .405], end: [.87, .31], width: .018, strength: .68, tones: ["white", "blue", "white"] },
  { start: [.765, .16], controlA: [.83, .105], controlB: [.9, .18], end: [.972, .1], width: .016, strength: .52, tones: ["blue", "white", "white"] },
];

function seededRandom(seed: number) {
  let value = seed >>> 0;
  return () => {
    value += 0x6D2B79F5;
    let next = value;
    next = Math.imul(next ^ next >>> 15, next | 1);
    next ^= next + Math.imul(next ^ next >>> 7, next | 61);
    return ((next ^ next >>> 14) >>> 0) / 4294967296;
  };
}

function pointOnCurve(start: number, controlA: number, controlB: number, end: number, progress: number) {
  const inverse = 1 - progress;
  return inverse ** 3 * start
    + 3 * inverse ** 2 * progress * controlA
    + 3 * inverse * progress ** 2 * controlB
    + progress ** 3 * end;
}

function boundaryAt(x: number) {
  const clampedX = Math.min(1, Math.max(0, x));
  for (let index = 1; index < cloudBoundary.length; index += 1) {
    const [rightX, rightY] = cloudBoundary[index];
    if (clampedX <= rightX) {
      const [leftX, leftY] = cloudBoundary[index - 1];
      const progress = (clampedX - leftX) / (rightX - leftX);
      const organicOffset = Math.sin(clampedX * 31) * .004 + Math.sin(clampedX * 67 + .8) * .0025;
      return leftY + (rightY - leftY) * progress + organicOffset;
    }
  }
  return cloudBoundary[cloudBoundary.length - 1][1];
}

function isInsideCloud(x: number, y: number, margin = .006) {
  return x >= 0 && x <= 1 && y >= 0 && y <= boundaryAt(x) - margin;
}

function initialQuality() {
  const capabilities = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { effectiveType?: string; saveData?: boolean };
  };
  const connection = capabilities.connection;
  const constrainedNetwork = connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || "");
  const constrainedDevice = (capabilities.deviceMemory !== undefined && capabilities.deviceMemory <= 4)
    || (capabilities.hardwareConcurrency !== undefined && capabilities.hardwareConcurrency <= 4);
  return constrainedNetwork || constrainedDevice ? "balanced" : "high";
}

function createGlowSprite(tone: ParticleTone) {
  const sprite = document.createElement("canvas");
  sprite.width = 48;
  sprite.height = 48;
  const context = sprite.getContext("2d");
  if (!context) return sprite;
  const colors = tone === "amber"
    ? ["rgba(255,249,220,.98)", "rgba(255,190,80,.86)", "rgba(238,120,30,.28)"]
    : tone === "blue"
      ? ["rgba(240,252,255,.98)", "rgba(112,202,255,.78)", "rgba(29,111,211,.24)"]
      : ["rgba(255,255,255,1)", "rgba(220,241,255,.78)", "rgba(150,205,255,.2)"];
  const glow = context.createRadialGradient(24, 24, 0, 24, 24, 24);
  glow.addColorStop(0, colors[0]);
  glow.addColorStop(.14, colors[1]);
  glow.addColorStop(.44, colors[2]);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = glow;
  context.fillRect(0, 0, 48, 48);
  return sprite;
}

function particleColor(tone: ParticleTone, alpha: number) {
  if (tone === "amber") return `rgba(255,178,72,${alpha})`;
  if (tone === "blue") return `rgba(124,211,255,${alpha})`;
  return `rgba(244,250,255,${alpha})`;
}

export function HeroKnowledgeField() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const preferenceReadyRef = useRef(false);
  const reduceMotion = useReducedMotion();
  const [mode, setMode] = useState<MotionMode>("auto");
  const [quality, setQuality] = useState<MotionQuality>("static");

  useEffect(() => {
    const saved = window.localStorage.getItem(motionPreferenceKey);
    const restoredMode = saved === "on" || saved === "off" ? saved : "auto";
    const frame = window.requestAnimationFrame(() => {
      preferenceReadyRef.current = true;
      setMode(restoredMode);
      const shouldAnimate = restoredMode === "on" || (restoredMode === "auto" && reduceMotion === false);
      setQuality(shouldAnimate ? initialQuality() : "static");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [reduceMotion]);

  useEffect(() => {
    if (!preferenceReadyRef.current) return;
    if (mode === "auto") window.localStorage.removeItem(motionPreferenceKey);
    else window.localStorage.setItem(motionPreferenceKey, mode);

    const shouldAnimate = mode === "on" || (mode === "auto" && reduceMotion === false);
    setQuality(shouldAnimate ? initialQuality() : "static");
  }, [mode, reduceMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const field = fieldRef.current;
    if (!canvas || !field || quality === "static") return;
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) return;

    const random = seededRandom(20261013);
    const brainCount = quality === "high" ? 440 : 176;
    const ambientCount = quality === "high" ? 225 : 90;
    const brainParticles: BrainParticle[] = Array.from({ length: brainCount }, () => {
      const route = random() < .72 ? "fan" : "edge";
      const side: -1 | 1 = random() < .61 ? -1 : 1;
      const reachLimit = side === -1 ? .455 : .445;
      const centeredSpread = ((random() + random()) / 2 - .5) * .82;
      const targetX = Math.min(.94, Math.max(.06, sourceOrigin.x + centeredSpread));
      const targetY = Math.max(.055, boundaryAt(targetX) - (.085 + random() * .235));
      const deltaX = targetX - sourceOrigin.x;
      return {
        route,
        phase: random(),
        speed: .023 + random() * .044,
        size: .34 + Math.pow(random(), 2.45) * 2.25,
        side,
        reach: .085 + Math.pow(random(), .72) * reachLimit,
        bandOffset: .006 + Math.pow(random(), 1.35) * .072,
        curlAmount: .0018 + random() * .008,
        curlPhase: random() * Math.PI * 2,
        luminosity: .62 + random() * .38,
        tail: .01 + random() * .027,
        targetX,
        targetY,
        controlAX: sourceOrigin.x + deltaX * (.025 + random() * .08) + (random() - .5) * .018,
        controlAY: .595 + random() * .035,
        controlBX: sourceOrigin.x + deltaX * (.43 + random() * .25) + (random() - .5) * .035,
        controlBY: sourceOrigin.y + (targetY - sourceOrigin.y) * (.5 + random() * .19),
      };
    });
    const ambientParticles: AmbientParticle[] = Array.from({ length: ambientCount }, (_, index) => {
      const field = Math.min(flowFields.length - 1, Math.floor(random() * flowFields.length));
      const config = flowFields[field];
      return {
        field,
        phase: random(),
        speed: .018 + random() * .052,
        size: .28 + Math.pow(random(), 2.7) * 2.15,
        lateral: (random() - .5) * 2,
        tone: config.tones[Math.floor(random() * config.tones.length)],
        driftPhase: random() * Math.PI * 2 + index * .117,
        tail: .011 + random() * .024,
      };
    });
    field.dataset.brainParticleCount = String(brainCount);
    field.dataset.ambientParticleCount = String(ambientCount);
    const glowSprites = {
      amber: createGlowSprite("amber"),
      blue: createGlowSprite("blue"),
      white: createGlowSprite("white"),
    };
    const targetFrameDuration = quality === "high" ? 1000 / 60 : 1000 / 30;
    const startedAt = performance.now();
    let animationFrame = 0;
    let lastPaint = 0;
    let measuredFrames = 0;
    let accumulatedRenderCost = 0;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    let motionStage = "";

    const resize = () => {
      const bounds = field.getBoundingClientRect();
      width = Math.max(1, bounds.width);
      height = Math.max(1, bounds.height);
      pixelRatio = Math.min(window.devicePixelRatio || 1, quality === "high" ? 1.5 : 1.15);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(field);
    resize();

    const imageScale = () => Math.max(width / sourceSize.width, height / sourceSize.height);
    const mapPoint = (x: number, y: number) => {
      const scale = imageScale();
      const drawnWidth = sourceSize.width * scale;
      const drawnHeight = sourceSize.height * scale;
      return {
        x: (width - drawnWidth) / 2 + x * drawnWidth,
        y: height - drawnHeight + y * drawnHeight,
      };
    };

    const drawParticle = (x: number, y: number, previousX: number, previousY: number, size: number, tone: ParticleTone, alpha: number) => {
      if (!isInsideCloud(x, y) || !isInsideCloud(previousX, previousY, -.006)) return;
      const current = mapPoint(x, y);
      const previous = mapPoint(previousX, previousY);
      context.strokeStyle = particleColor(tone, alpha * (tone === "amber" ? .28 : .2));
      context.lineWidth = Math.max(.32, size * .5);
      context.beginPath();
      context.moveTo(previous.x, previous.y);
      context.lineTo(current.x, current.y);
      context.stroke();

      const glowSize = size * (tone === "white" ? 7.4 : 6.1);
      context.globalAlpha = alpha * (tone === "white" ? .5 : .4);
      context.drawImage(glowSprites[tone], current.x - glowSize, current.y - glowSize, glowSize * 2, glowSize * 2);
      context.globalAlpha = alpha;
      context.fillStyle = particleColor(tone, .96);
      context.beginPath();
      context.arc(current.x, current.y, size, 0, Math.PI * 2);
      context.fill();
      context.globalAlpha = 1;
    };

    const brainPosition = (particle: BrainParticle, progress: number, seconds: number) => {
      const travel = 1 - Math.pow(1 - progress, 1.18);
      if (particle.route === "fan") {
        const x = pointOnCurve(sourceOrigin.x, particle.controlAX, particle.controlBX, particle.targetX, travel);
        const y = pointOnCurve(sourceOrigin.y, particle.controlAY, particle.controlBY, particle.targetY, travel);
        const curl = Math.sin(travel * 14 + particle.curlPhase + seconds * .36)
          * particle.curlAmount * Math.sin(Math.PI * progress);
        return { x: x + curl * .52, y: y - Math.abs(curl) * .44 };
      }
      const x = sourceOrigin.x + particle.side * particle.reach * travel;
      const launchBlend = Math.min(1, progress / .085);
      const streamY = boundaryAt(x) - .006 - particle.bandOffset * (.18 + travel * .82);
      const curl = Math.sin(travel * 15 + particle.curlPhase + seconds * .38)
        * particle.curlAmount * Math.sin(Math.PI * progress);
      return {
        x: x + curl * .35,
        y: sourceOrigin.y + (streamY - sourceOrigin.y) * launchBlend - curl,
      };
    };

    const ambientPosition = (particle: AmbientParticle, progress: number, seconds: number) => {
      const config = flowFields[particle.field];
      const x = pointOnCurve(config.start[0], config.controlA[0], config.controlB[0], config.end[0], progress);
      const y = pointOnCurve(config.start[1], config.controlA[1], config.controlB[1], config.end[1], progress);
      const ahead = Math.min(1, progress + .004);
      const aheadX = pointOnCurve(config.start[0], config.controlA[0], config.controlB[0], config.end[0], ahead);
      const aheadY = pointOnCurve(config.start[1], config.controlA[1], config.controlB[1], config.end[1], ahead);
      const dx = aheadX - x;
      const dy = aheadY - y;
      const length = Math.max(.0001, Math.hypot(dx, dy));
      const breathing = .7 + Math.sin(progress * Math.PI * 2 + particle.driftPhase + seconds * .2) * .3;
      const lateral = particle.lateral * config.width * breathing;
      const drift = Math.sin(progress * 11 + particle.driftPhase + seconds * .31) * .0028;
      return {
        x: x - dy / length * lateral + drift,
        y: y + dx / length * lateral + drift * .55,
      };
    };

    const paint = (timestamp: number) => {
      animationFrame = window.requestAnimationFrame(paint);
      if (document.visibilityState === "hidden" || timestamp - lastPaint < targetFrameDuration - 1) return;
      const paintStarted = performance.now();
      lastPaint = timestamp;
      context.clearRect(0, 0, width, height);
      context.save();
      context.globalCompositeOperation = "screen";

      const seconds = (timestamp - startedAt) / 1000;
      const origin = mapPoint(sourceOrigin.x, sourceOrigin.y);
      const sourcePulse = 11 + Math.sin(seconds * 1.17) * 2.4;
      context.globalAlpha = .38;
      context.drawImage(glowSprites.amber, origin.x - sourcePulse, origin.y - sourcePulse, sourcePulse * 2, sourcePulse * 2);
      context.globalAlpha = 1;

      const streamFront = Math.min(1, seconds / 10.2);
      const nextMotionStage = streamFront < 1 ? "intro" : "steady";
      if (nextMotionStage !== motionStage) {
        field.dataset.motionStage = nextMotionStage;
        motionStage = nextMotionStage;
      }
      for (const particle of brainParticles) {
        const progress = (particle.phase + seconds * particle.speed) % 1;
        if (progress > streamFront) continue;
        const previousProgress = Math.max(0, progress - particle.tail);
        const current = brainPosition(particle, progress, seconds);
        const previous = brainPosition(particle, previousProgress, seconds);
        const launchFade = Math.min(1, progress / .09);
        const arrivalFade = Math.min(1, (1 - progress) / .2);
        const frontFade = streamFront < 1 ? Math.min(1, (streamFront - progress) / .045) : 1;
        const flicker = .76 + Math.sin(seconds * (1.15 + particle.speed * 7) + particle.curlPhase) * .16;
        const alpha = launchFade * arrivalFade * frontFade * flicker * particle.luminosity;
        drawParticle(current.x, current.y, previous.x, previous.y, particle.size, "amber", alpha);
      }

      for (const particle of ambientParticles) {
        const config = flowFields[particle.field];
        const progress = (particle.phase + seconds * particle.speed) % 1;
        const previousProgress = Math.max(0, progress - particle.tail);
        const current = ambientPosition(particle, progress, seconds);
        const previous = ambientPosition(particle, previousProgress, seconds);
        const alpha = Math.pow(Math.sin(Math.PI * progress), .62)
          * config.strength
          * (.7 + Math.sin(seconds * .83 + particle.driftPhase) * .16);
        drawParticle(current.x, current.y, previous.x, previous.y, particle.size, particle.tone, alpha);
      }

      for (let index = 0; index < flowFields.length; index += 1) {
        const config = flowFields[index];
        const sourceX = pointOnCurve(config.start[0], config.controlA[0], config.controlB[0], config.end[0], .12);
        const sourceY = pointOnCurve(config.start[1], config.controlA[1], config.controlB[1], config.end[1], .12);
        const point = mapPoint(sourceX, sourceY);
        const pulse = (3.8 + Math.sin(seconds * (.61 + index * .055) + index * 1.7) * 1.35) * config.strength;
        const primaryTone = config.tones[0];
        context.globalAlpha = .075 + config.strength * .065;
        context.drawImage(glowSprites[primaryTone], point.x - pulse * 3.25, point.y - pulse * 3.25, pulse * 6.5, pulse * 6.5);
      }

      context.restore();
      accumulatedRenderCost += performance.now() - paintStarted;
      measuredFrames += 1;
      if (measuredFrames === (quality === "high" ? 100 : 70)) {
        const averageRenderCost = accumulatedRenderCost / measuredFrames;
        if (quality === "high" && averageRenderCost > 9) setQuality("balanced");
        if (quality === "balanced" && averageRenderCost > 14 && mode === "auto") setQuality("static");
      }
    };

    animationFrame = window.requestAnimationFrame(paint);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(animationFrame);
    };
  }, [mode, quality]);

  const motionActive = quality !== "static";
  const toggleMotion = () => setMode(motionActive ? "off" : "on");

  return <>
    <div ref={fieldRef} className="showcase-knowledge-field" data-motion-mode={mode} data-motion-quality={quality} aria-hidden="true">
      <picture className="showcase-knowledge-field-picture">
        <source srcSet="/media/motionsites/hero-knowledge-path-v2.avif" type="image/avif" />
        <img className="showcase-knowledge-field-image" src="/media/motionsites/hero-knowledge-path-v2.webp" alt="" />
      </picture>
      <canvas ref={canvasRef} className="showcase-knowledge-field-canvas" />
    </div>
    <button type="button" className="showcase-motion-toggle showcase-glass" aria-pressed={motionActive} aria-label={motionActive ? "暂停背景动效" : "开启背景动效"} title={motionActive ? "暂停背景动效" : "开启背景动效"} onClick={toggleMotion}>
      {motionActive ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />}
      <span>{motionActive ? "暂停动效" : "开启动效"}</span>
    </button>
  </>;
}
