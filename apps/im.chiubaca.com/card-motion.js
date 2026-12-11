const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const wrapDelta = (angle, base, span) => {
  let d = angle - base;
  const half = span * 0.5;
  if (d > half) d -= span;
  else if (d < -half) d += span;
  return d;
};

const getScreenAngle = () => {
  if (window.screen?.orientation && typeof window.screen.orientation.angle === "number") {
    return window.screen.orientation.angle;
  }
  return typeof window.orientation === "number" ? window.orientation : 0;
};

const springStep = (state, target, stiffness, damping, precision, dt) => {
  if (state.settled || dt === 0) return state.settled;
  const delta = target - state.value;
  const velocity = (state.value - state.previous) / dt;
  const displacement = (velocity + stiffness * delta - damping * velocity) * dt;
  const settled = Math.abs(displacement) < precision && Math.abs(delta) < precision;
  state.previous = state.value;
  state.value = settled ? target : state.value + displacement;
  state.velocity = velocity;
  state.settled = settled;
  return settled;
};

const springState = (value = 0) => ({
  value,
  previous: value,
  velocity: 0,
  settled: true,
});

export const createCardMotion = (surface, card) => {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const coarsePointer = window.matchMedia("(pointer: coarse)");
  const exitDelay = 500;
  const tiltSpring = { stiffness: 0.05, damping: 0.45, precision: 0.002 };
  const detailSpring = { stiffness: 0.066, damping: 0.25, precision: 0.002 };

  // Cache direct GPU compositor layer references so per-frame updates never
  // cascade CSS custom properties across ~80 card DOM descendants.
  const layers = {
    auraFollow: surface.querySelector(".card-aura__follow"),
    shadow: card.querySelector(".card__shadow"),
    rimSheet: card.querySelector(".rim-foil__sheet"),
    rimSheetPhase: card.querySelector(".rim-foil__sheet--phase"),
    rimPrimary: card.querySelector(".rim-foil__spot--primary"),
    rimSecondary: card.querySelector(".rim-foil__spot--rim"),
    spotPrimary: card.querySelector(".card__spot--primary"),
    spotRim: card.querySelector(".card__spot--rim"),
    moire: card.querySelector(".card__moire"),
    moireB: card.querySelector(".card__moire-b"),
    circuits: card.querySelector(".card__circuits"),
    security: card.querySelector(".card__security"),
    securitySheen: card.querySelector(".card__security-sheen"),
    securitySheenPhase: card.querySelector(".card__security-sheen--phase"),
    flare: card.querySelector(".card__flare"),
    landscapeSheen: card.querySelector(".pass--landscape .photo__sheen"),
    landscapeMotif: card.querySelector(".pass--landscape .photo__motif"),
    portraitSheen: card.querySelector(".pass--portrait .photo__sheen"),
    portraitMotif: card.querySelector(".pass--portrait .photo__motif"),
  };

  // Track which layers are visible so rAF never touches hidden/inactive DOM nodes.
  const visible = {
    edge: true,
    rim: true,
    spot: true,
    moire: false,
    circuits: true,
    security: true,
    flare: true,
    portrait: false,
  };

  const syncVisibility = () => {
    visible.edge = !surface.hasAttribute("data-hide-edge");
    visible.rim = !surface.hasAttribute("data-hide-rim");
    visible.spot = !surface.hasAttribute("data-hide-spot");
    visible.moire = !surface.hasAttribute("data-hide-moire");
    visible.circuits = !surface.hasAttribute("data-hide-circuits");
    visible.security = !surface.hasAttribute("data-hide-security");
    visible.flare = !surface.hasAttribute("data-hide-flare");
    visible.portrait = card.dataset.layout === "portrait";
  };

  let tiltFactor = 1.5;
  let scaleFactor = 1.02;
  let parallaxFactor = 1;
  let flareWidth = 1;
  let spotIntensity = 0.25;
  let softSprings = false;
  let frame = null;
  let lastTime = performance.now();
  let exitTimer = null;
  let destroyed = false;

  // Cached layout geometry of the non-transforming surface container so
  // pointermove and rAF never trigger synchronous getBoundingClientRect() reflows.
  let cachedRect = null;
  let cardW = 1000;
  let cardH = 500;
  let rectDirty = true;

  const measureSurface = () => {
    const r = surface.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      cachedRect = r;
      cardW = r.width;
      cardH = r.height;
      rectDirty = false;
    }
  };

  const markRectDirty = () => {
    rectDirty = true;
  };

  const x = springState(0.5);
  const y = springState(0.5);
  const activation = springState(0);
  const target = { x: 0.5, y: 0.5, activation: 0 };

  let lastX = NaN;
  let lastY = NaN;
  let lastOp = NaN;
  let lastTilt = NaN;
  let lastScale = NaN;
  let lastParallax = NaN;
  let lastFlareWidth = NaN;
  let lastSpotIntensity = NaN;
  let lastReduced = null;

  const writeLayers = (force = false) => {
    const isReduced = reducedMotion.matches;
    const xVal = isReduced ? 0.5 : x.value;
    const yVal = isReduced ? 0.5 : y.value;
    const op = isReduced ? 0 : activation.value;
    const rotation = isReduced ? 0 : tiltFactor * 10;
    const scale = isReduced ? 1 : 1 + (scaleFactor - 1) * op;
    const depth = isReduced ? 0 : parallaxFactor;

    if (
      !force &&
      Math.abs(xVal - lastX) < 0.0003 &&
      Math.abs(yVal - lastY) < 0.0003 &&
      Math.abs(op - lastOp) < 0.0005 &&
      rotation === lastTilt &&
      scale === lastScale &&
      depth === lastParallax &&
      flareWidth === lastFlareWidth &&
      spotIntensity === lastSpotIntensity &&
      isReduced === lastReduced
    ) {
      return;
    }

    lastX = xVal;
    lastY = yVal;
    lastOp = op;
    lastTilt = rotation;
    lastScale = scale;
    lastParallax = depth;
    lastFlareWidth = flareWidth;
    lastSpotIntensity = spotIntensity;
    lastReduced = isReduced;

    const dx = xVal - 0.5;
    const dy = yVal - 0.5;
    const px = dx * cardW;
    const py = dy * cardH;

    // 1. Main 3D card tilt + subtle lift scale
    const rx = (yVal * rotation * 2 - rotation).toFixed(3);
    const ry = ((1 - xVal) * rotation * 2 - rotation).toFixed(3);
    card.style.transform = `scale3d(${scale.toFixed(5)},${scale.toFixed(5)},1) rotateX(${rx}deg) rotateY(${ry}deg)`;

    // 2. Ambient background aura (1/4-scale quad scaled 4x on GPU)
    if (visible.edge && layers.auraFollow) {
      layers.auraFollow.style.transform = `translate3d(${(px * 0.28).toFixed(2)}px,${(py * 0.28).toFixed(2)}px,0) scale3d(4,4,1)`;
      layers.auraFollow.style.opacity = (0.45 + op * 0.4).toFixed(3);
    }

    // 3. Dynamic drop shadow (static pre-rasterized shadow moved via translate3d)
    if (layers.shadow) {
      const shX = (dx * 2 * cardW * 0.014).toFixed(2);
      const shY = (dy * 2 * cardW * 0.007).toFixed(2);
      layers.shadow.style.transform = `translate3d(${shX}px,${shY}px,0)`;
    }

    // Smooth angle-based specular lobe (depends on viewing angle, never hand jitter)
    const angleDist = dx * 1.15 + dy * 0.85;
    const specLobe = Math.exp(-(angleDist * angleDist) * 9.5);

    // 5. Colored metallic foil rim sheet + thin-film phase cross-fade + chamfer speculars
    if (visible.rim) {
      const rimPhase = 0.5 + 0.5 * Math.sin((dx * 1.65 + dy * 1.35) * Math.PI);
      if (layers.rimSheet) {
        const rxOff = (-dx * cardW * 0.46).toFixed(2);
        const ryOff = (-dy * cardH * 0.46).toFixed(2);
        layers.rimSheet.style.transform = `translate3d(${rxOff}px,${ryOff}px,0) scale3d(8,8,1)`;
      }
      if (layers.rimSheetPhase) {
        const rxOffB = (dx * cardW * 0.42).toFixed(2);
        const ryOffB = (-dy * cardH * 0.36).toFixed(2);
        layers.rimSheetPhase.style.transform = `translate3d(${rxOffB}px,${ryOffB}px,0) scale3d(8,8,1)`;
        layers.rimSheetPhase.style.opacity = (
          (0.12 + 0.78 * rimPhase) *
          (0.28 + op * 0.72)
        ).toFixed(3);
      }
      if (layers.rimPrimary) {
        layers.rimPrimary.style.transform = `translate3d(${(px * 1.06).toFixed(2)}px,${(py * 1.06).toFixed(2)}px,0) scale3d(4,4,1)`;
        layers.rimPrimary.style.opacity = (0.36 + op * (0.48 + specLobe * 0.16)).toFixed(3);
      }
      if (layers.rimSecondary) {
        layers.rimSecondary.style.transform = `translate3d(${(-px * 1.04).toFixed(2)}px,${(-py * 1.04).toFixed(2)}px,0) scale3d(4,4,1)`;
        layers.rimSecondary.style.opacity = (0.24 + op * (0.46 + specLobe * 0.12)).toFixed(3);
      }
    }

    // 6. Surface pointer spotlight + opposite-corner accent glow (1/4-scale GPU quads)
    if (visible.spot && spotIntensity > 0) {
      if (layers.spotPrimary) {
        layers.spotPrimary.style.transform = `translate3d(${px.toFixed(2)}px,${py.toFixed(2)}px,0) scale3d(4,4,1)`;
        layers.spotPrimary.style.opacity = ((0.26 + op * 0.62) * spotIntensity).toFixed(3);
      }
      if (layers.spotRim) {
        layers.spotRim.style.transform = `translate3d(${(-px).toFixed(2)}px,${(-py).toFixed(2)}px,0) scale3d(4,4,1)`;
        layers.spotRim.style.opacity = ((0.2 + op * 0.52) * spotIntensity).toFixed(3);
      }
    }

    // 6b. Optical moire micro-diffraction (only updated when toggled on)
    if (visible.moire) {
      if (layers.moire) {
        layers.moire.style.opacity = (0.06 + op * (0.14 + specLobe * 0.14)).toFixed(3);
      }
      if (layers.moireB) {
        const mx = (dx * 24).toFixed(2);
        const my = (dy * 16).toFixed(2);
        const mRot = (dx * 4.5 - dy * 2.5).toFixed(2);
        layers.moireB.style.transform = `translate3d(${mx}px,${my}px,0) rotate(${mRot}deg)`;
      }
    }

    // 7. Micro-etched circuit traces (recessed deep plane: counter-parallax)
    if (visible.circuits && layers.circuits) {
      const cxOff = (-dx * cardW * 0.018 * depth).toFixed(2);
      const cyOff = (-dy * cardH * 0.018 * depth).toFixed(2);
      layers.circuits.style.transform = `translate3d(${cxOff}px,${cyOff}px,0)`;
      layers.circuits.style.opacity = (0.03 + op * 0.085).toFixed(3);
    }

    // 8. Guilloche security rosette & geometric linework (1/4-scale GPU sheen quads;
    //    opacity folded into children so the masked container avoids a nested opacity pass)
    if (visible.security) {
      const secOp = 0.1 + op * (0.28 + specLobe * 0.2);
      const secPhase = 0.5 + 0.5 * Math.cos((dx * 1.9 - dy * 1.45) * Math.PI);
      const phaseMix = 0.08 + 0.86 * secPhase * (0.35 + op * 0.65);
      if (layers.security) {
        const gxOff = Math.round(dx * cardW * 0.011 * depth);
        const gyOff = Math.round(dy * cardH * 0.011 * depth);
        layers.security.style.transform = `translate3d(${gxOff}px,${gyOff}px,0)`;
      }
      if (layers.securitySheen) {
        const sxOff = (-dx * cardW * 0.55).toFixed(2);
        const syOff = (-dy * cardH * 0.55).toFixed(2);
        layers.securitySheen.style.transform = `translate3d(${sxOff}px,${syOff}px,0) scale3d(8,8,1)`;
        layers.securitySheen.style.opacity = (secOp * (1 - phaseMix * 0.5)).toFixed(3);
      }
      if (layers.securitySheenPhase) {
        const sxOffB = (dx * cardW * 0.48).toFixed(2);
        const syOffB = (-dy * cardH * 0.42).toFixed(2);
        layers.securitySheenPhase.style.transform = `translate3d(${sxOffB}px,${syOffB}px,0) scale3d(8,8,1)`;
        layers.securitySheenPhase.style.opacity = (secOp * phaseMix).toFixed(3);
      }
    }

    // 9. Soft laminated-glass satin reflection (1/4-scale GPU quad)
    if (visible.flare && layers.flare) {
      const flareAngle = (dy * 20 - dx * 6).toFixed(2);
      const fxOff = (-dx * cardW * 0.55).toFixed(2);
      const fyOff = (-dy * cardH * 0.15).toFixed(2);
      layers.flare.style.transform = `translate3d(${fxOff}px,${fyOff}px,0) rotate(${flareAngle}deg) scale3d(${(8 * flareWidth).toFixed(3)},6.8,1)`;
      layers.flare.style.opacity = (0.03 + op * (0.09 + specLobe * 0.07)).toFixed(3);
    }

    // 10. Active layout portrait sheen + HUD brackets only (skip display:none layout)
    const activeSheen = visible.portrait ? layers.portraitSheen : layers.landscapeSheen;
    const activeMotif = visible.portrait ? layers.portraitMotif : layers.landscapeMotif;
    if (activeSheen) {
      activeSheen.style.transform = `translate3d(${(dx * cardW * 0.24).toFixed(2)}px,${(dy * cardH * 0.3).toFixed(2)}px,0)`;
    }
    if (activeMotif) {
      activeMotif.style.transform = `translate3d(${(dx * cardW * 0.008 * depth).toFixed(2)}px,${(dy * cardH * 0.008 * depth).toFixed(2)}px,0)`;
    }
  };

  const tick = (now) => {
    frame = null;
    if (destroyed) return;

    if (rectDirty) measureSurface();

    const elapsed = clamp(now - lastTime, 0, 1000 / 30);
    const dt = (elapsed * 60) / 1000;
    lastTime = now;

    const positionStiffness = softSprings ? tiltSpring.stiffness * 0.2 : tiltSpring.stiffness;
    const positionDamping = softSprings ? tiltSpring.damping * 0.5 : tiltSpring.damping;
    const activationStiffness = softSprings ? detailSpring.stiffness * 0.2 : detailSpring.stiffness;
    const activationDamping = softSprings ? detailSpring.damping * 0.5 : detailSpring.damping;

    springStep(x, target.x, positionStiffness, positionDamping, tiltSpring.precision, dt);
    springStep(y, target.y, positionStiffness, positionDamping, tiltSpring.precision, dt);
    springStep(
      activation,
      target.activation,
      activationStiffness,
      activationDamping,
      detailSpring.precision,
      dt,
    );

    writeLayers();

    if (!x.settled || !y.settled || !activation.settled) {
      frame = requestAnimationFrame(tick);
    }
  };

  const requestTick = (resetTime = true) => {
    if (frame === null && !destroyed && !document.hidden) {
      if (resetTime) lastTime = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };

  const clearExitTimer = () => {
    if (exitTimer !== null) {
      clearTimeout(exitTimer);
      exitTimer = null;
    }
  };

  const applyActiveTarget = (nextX, nextY) => {
    clearExitTimer();
    softSprings = false;
    const cx = clamp(nextX, 0, 1);
    const cy = clamp(nextY, 0, 1);

    // Avoid re-waking the rAF loop for sub-pixel sensor noise when settled
    if (
      x.settled &&
      y.settled &&
      activation.settled &&
      target.activation === 1 &&
      Math.abs(cx - target.x) < 0.0015 &&
      Math.abs(cy - target.y) < 0.0015
    ) {
      return;
    }

    target.x = cx;
    target.y = cy;
    target.activation = 1;
    x.settled = false;
    y.settled = false;
    activation.settled = false;
    requestTick();
  };

  const setRestTarget = () => {
    softSprings = true;
    target.x = 0.5;
    target.y = 0.5;
    target.activation = 0;
    x.settled = false;
    y.settled = false;
    activation.settled = false;
    requestTick();
  };

  const scheduleRest = () => {
    clearExitTimer();
    exitTimer = setTimeout(() => {
      exitTimer = null;
      setRestTarget();
    }, exitDelay);
  };

  const updatePointerTarget = (event) => {
    if (rectDirty || !cachedRect) measureSurface();
    if (!cachedRect || !cachedRect.width || !cachedRect.height) return;
    applyActiveTarget(
      (event.clientX - cachedRect.left) / cachedRect.width,
      (event.clientY - cachedRect.top) / cachedRect.height,
    );
  };

  const handlePointerMove = (event) => {
    updatePointerTarget(event);
    if (event.isTrusted) gyro.suspend();
  };

  const handlePointerEnter = (event) => {
    measureSurface();
    updatePointerTarget(event);
  };

  const handlePointerLeave = () => {
    scheduleRest();
  };

  const handlePointerDown = (event) => {
    measureSurface();
    if (event.isTrusted) gyro.suspend();
  };

  const gyro = {
    listening: false,
    permissionRequested: false,
    permissionPending: false,
    source: null,
    baseBeta: null,
    baseGamma: null,
    filteredX: 0,
    filteredY: 0,
    lastEventAt: null,
    suspendedUntil: 0,
    orientationListener: null,

    reset() {
      this.source = null;
      this.baseBeta = null;
      this.baseGamma = null;
      this.filteredX = 0;
      this.filteredY = 0;
      this.lastEventAt = null;
    },

    suspend() {
      this.suspendedUntil = performance.now() + 1100;
      this.reset();
    },

    start() {
      if (this.listening || destroyed) return;
      this.listening = true;
      this.orientationListener ??= (event) => this.onOrientation(event);
      window.addEventListener("deviceorientation", this.orientationListener, true);
      window.addEventListener("deviceorientationabsolute", this.orientationListener, true);
    },

    async requestPermission() {
      if (this.listening || this.permissionRequested || this.permissionPending) return;
      if (typeof DeviceOrientationEvent === "undefined") return;
      if (typeof DeviceOrientationEvent.requestPermission !== "function") {
        this.start();
        return;
      }
      this.permissionPending = true;
      try {
        const state = await DeviceOrientationEvent.requestPermission();
        this.permissionRequested = true;
        window.removeEventListener("pointerdown", requestGyroPermission, true);
        if (state === "granted") this.start();
      } catch {
        // Pointer interaction remains fully functional without sensor permission.
      } finally {
        this.permissionPending = false;
      }
    },

    onOrientation(event) {
      if (destroyed || document.hidden || reducedMotion.matches) return;
      if (event.beta == null || event.gamma == null) return;
      const now = performance.now();
      if (now < this.suspendedUntil) return;
      if (this.source && event.type !== this.source) return;
      this.source = event.type;

      if (this.baseBeta === null || this.baseGamma === null) {
        this.baseBeta = event.beta;
        this.baseGamma = event.gamma;
        this.filteredX = 0;
        this.filteredY = 0;
        this.lastEventAt = now;
      }

      // Wrap-safe shortest angular deltas prevent 180-deg gimbal snap/flashing
      const rawGamma = wrapDelta(event.gamma, this.baseGamma, 180);
      const rawBeta = wrapDelta(event.beta, this.baseBeta, 360);

      // Map device axes into current screen orientation (portrait & landscape)
      const angle = ((getScreenAngle() % 360) + 360) % 360;
      let tiltX;
      let tiltY;
      if (angle === 90) {
        tiltX = rawBeta;
        tiltY = -rawGamma;
      } else if (angle === 270) {
        tiltX = -rawBeta;
        tiltY = rawGamma;
      } else if (angle === 180) {
        tiltX = -rawGamma;
        tiltY = -rawBeta;
      } else {
        tiltX = rawGamma;
        tiltY = rawBeta;
      }

      const clampedX = clamp(tiltX, -24, 24);
      const clampedY = clamp(tiltY, -28, 28);

      const elapsed = clamp(now - this.lastEventAt, 0, 64);
      const easing = 1 - Math.exp(-elapsed / 120);
      this.lastEventAt = now;
      this.filteredX += (clampedX - this.filteredX) * easing;
      this.filteredY += (clampedY - this.filteredY) * easing;

      // Feed directly into the single unified spring loop (no duplicate rAF)
      applyActiveTarget(0.5 - (this.filteredX / 24) * 0.38, 0.5 - (this.filteredY / 28) * 0.38);
    },
  };

  const handleVisibility = () => {
    gyro.reset();
    if (document.hidden) {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    } else {
      markRectDirty();
      requestTick(false);
    }
  };

  const handleOrientationChange = () => {
    gyro.reset();
    markRectDirty();
  };

  const handleReducedMotion = () => {
    writeLayers(true);
    if (!reducedMotion.matches) requestTick();
  };

  const requestGyroPermission = () => {
    void gyro.requestPermission();
  };

  let resizeObserver = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => {
      measureSurface();
      writeLayers(true);
    });
    resizeObserver.observe(surface);
  }

  surface.addEventListener("pointerenter", handlePointerEnter, { passive: true });
  surface.addEventListener("pointermove", handlePointerMove, { passive: true });
  surface.addEventListener("pointerleave", handlePointerLeave, { passive: true });
  surface.addEventListener("pointerdown", handlePointerDown, { passive: true });
  window.addEventListener("resize", markRectDirty, { passive: true });
  window.addEventListener("scroll", markRectDirty, { passive: true });
  window.addEventListener("orientationchange", handleOrientationChange);
  document.addEventListener("visibilitychange", handleVisibility);
  reducedMotion.addEventListener("change", handleReducedMotion);

  if (
    coarsePointer.matches ||
    "DeviceOrientationEvent" in window ||
    "ondeviceorientation" in window
  ) {
    if (
      typeof DeviceOrientationEvent !== "undefined" &&
      typeof DeviceOrientationEvent.requestPermission === "function"
    ) {
      window.addEventListener("pointerdown", requestGyroPermission, {
        capture: true,
      });
    } else {
      void gyro.requestPermission();
    }
  }

  syncVisibility();
  measureSurface();
  writeLayers(true);

  return {
    syncVisibility() {
      syncVisibility();
      writeLayers(true);
    },
    setTiltFactor(value) {
      tiltFactor = clamp(Number(value) || 0, 0, 1.5);
      writeLayers(true);
    },
    setScaleFactor(value) {
      scaleFactor = clamp(Number(value) || 1, 1, 1.08);
      writeLayers(true);
    },
    setParallaxFactor(value) {
      parallaxFactor = clamp(Number(value) || 0, 0, 3);
      writeLayers(true);
    },
    setFlareWidth(value) {
      flareWidth = clamp(Number(value) || 1, 0.2, 2.2);
      writeLayers(true);
    },
    setSpotIntensity(value) {
      spotIntensity = clamp(Number(value) || 0, 0, 100) / 100;
      writeLayers(true);
    },
    setFlareSoftness(value) {
      if (!layers.flare) return;
      const t = clamp(Number(value) || 0, 0, 100) / 100;
      const outer = (2.5 + t * 24).toFixed(1);
      const mid = (0.9 + t * 9.5).toFixed(1);
      const peak = (0.38 - t * 0.28).toFixed(3);
      const shoulder = (Number(peak) * (0.32 + t * 0.16)).toFixed(3);
      layers.flare.style.background = `linear-gradient(110deg, transparent ${50 - Number(outer)}%, rgba(255,255,255,${shoulder}) ${50 - Number(mid)}%, rgba(255,255,255,${peak}) 50%, rgba(255,255,255,${shoulder}) ${50 + Number(mid)}%, transparent ${50 + Number(outer)}%)`;
    },
    destroy() {
      destroyed = true;
      clearExitTimer();
      gyro.reset();
      if (frame !== null) cancelAnimationFrame(frame);
      if (resizeObserver) resizeObserver.disconnect();
      surface.removeEventListener("pointerenter", handlePointerEnter);
      surface.removeEventListener("pointermove", handlePointerMove);
      surface.removeEventListener("pointerleave", handlePointerLeave);
      surface.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("resize", markRectDirty);
      window.removeEventListener("scroll", markRectDirty);
      window.removeEventListener("orientationchange", handleOrientationChange);
      window.removeEventListener("pointerdown", requestGyroPermission, true);
      document.removeEventListener("visibilitychange", handleVisibility);
      reducedMotion.removeEventListener("change", handleReducedMotion);
      if (gyro.orientationListener) {
        window.removeEventListener("deviceorientation", gyro.orientationListener, true);
        window.removeEventListener("deviceorientationabsolute", gyro.orientationListener, true);
      }
    },
  };
};
