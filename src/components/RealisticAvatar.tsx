import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { AssistantState, PersonalityMode } from "../config/apiConfig";
import type { AudioEngine } from "../audio/audioEngine";
import { loadAvatarMedia, type AvatarMediaKey } from "../utils/avatarStorage";

interface RealisticAvatarProps {
  assistantState: AssistantState;
  mode: PersonalityMode;
  audioEngine: AudioEngine;
  mediaVersion: number;
}

const MODE_COLORS: Record<PersonalityMode, number> = {
  professional: 0x00f0ff,
  girlfriend: 0xff4d94,
  friendly: 0x00e5a3
};

async function checkStaticVideo(path: string): Promise<string | null> {
  try {
    const res = await fetch(path, { method: "HEAD" });
    const ct = res.headers.get("content-type") || "";
    if (res.ok && ct.startsWith("video/")) {
      return path;
    }
  } catch {
    // static file absent
  }
  return null;
}

export const RealisticAvatar: React.FC<RealisticAvatarProps> = ({
  assistantState,
  mode,
  audioEngine,
  mediaVersion
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const idleVideoRef = useRef<HTMLVideoElement | null>(null);
  const listenVideoRef = useRef<HTMLVideoElement | null>(null);
  const speakVideoRef = useRef<HTMLVideoElement | null>(null);

  const [idleVideoUrl, setIdleVideoUrl] = useState<string | null>(null);
  const [listenVideoUrl, setListenVideoUrl] = useState<string | null>(null);
  const [speakVideoUrl, setSpeakVideoUrl] = useState<string | null>(null);
  const [customGlbUrl, setCustomGlbUrl] = useState<string | null>(null);

  const stateRef = useRef(assistantState);
  const modeRef = useRef(mode);
  stateRef.current = assistantState;
  modeRef.current = mode;

  // ১. ফোনের IndexedDB বা public/avatars/ থেকে রিয়েলিস্টিক ভিডিও/মডেল লোড
  useEffect(() => {
    let active = true;
    const urlsToRevoke: string[] = [];

    async function loadMedia() {
      const [idleBlob, listenBlob, speakBlob, glbBlob] = await Promise.all([
        loadAvatarMedia("idleVideo"),
        loadAvatarMedia("listeningVideo" as AvatarMediaKey),
        loadAvatarMedia("speakingVideo"),
        loadAvatarMedia("customGlb")
      ]);
      if (!active) return;

      const staticIdle = !idleBlob
        ? await checkStaticVideo("./avatars/idle.mp4")
        : null;
      const staticListen = !listenBlob
        ? await checkStaticVideo("./avatars/listening.mp4")
        : null;
      const staticSpeak = !speakBlob
        ? await checkStaticVideo("./avatars/speaking.mp4")
        : null;
      if (!active) return;

      if (idleBlob) {
        const u = URL.createObjectURL(idleBlob);
        urlsToRevoke.push(u);
        setIdleVideoUrl(u);
      } else {
        setIdleVideoUrl(staticIdle);
      }

      if (listenBlob) {
        const u = URL.createObjectURL(listenBlob);
        urlsToRevoke.push(u);
        setListenVideoUrl(u);
      } else {
        setListenVideoUrl(staticListen);
      }

      if (speakBlob) {
        const u = URL.createObjectURL(speakBlob);
        urlsToRevoke.push(u);
        setSpeakVideoUrl(u);
      } else {
        setSpeakVideoUrl(staticSpeak);
      }

      if (glbBlob) {
        const u = URL.createObjectURL(glbBlob);
        urlsToRevoke.push(u);
        setCustomGlbUrl(u);
      } else {
        setCustomGlbUrl(null);
      }
    }

    void loadMedia();
    return () => {
      active = false;
      urlsToRevoke.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [mediaVersion]);

  const hasVideoMode = Boolean(idleVideoUrl || listenVideoUrl || speakVideoUrl);

  useEffect(() => {
    if (!hasVideoMode) return;
    idleVideoRef.current?.play().catch(() => {});
    listenVideoRef.current?.play().catch(() => {});
    speakVideoRef.current?.play().catch(() => {});
  }, [hasVideoMode, idleVideoUrl, listenVideoUrl, speakVideoUrl, assistantState]);

  // ২. Three.js 3D অবতার ইঞ্জিন (ভিডিও না থাকলে বা 3D .glb দিলে চলবে)
  useEffect(() => {
    if (hasVideoMode || !mountRef.current) return;
    const container = mountRef.current;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      36,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      50
    );
    camera.position.set(0, 1.35, 3.6);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xffffff, 1.15);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfff0e6, 1.6);
    keyLight.position.set(2, 3.5, 3);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(MODE_COLORS[modeRef.current], 3.5, 8);
    rimLight.position.set(-1.8, 2.2, -1.2);
    scene.add(rimLight);

    const frontGlow = new THREE.PointLight(MODE_COLORS[modeRef.current], 1.8, 6);
    frontGlow.position.set(1.5, 1.2, 2.2);
    scene.add(frontGlow);

    const ringMat = new THREE.MeshBasicMaterial({
      color: MODE_COLORS[modeRef.current],
      transparent: true,
      opacity: 0.75
    });
    const ring1 = new THREE.Mesh(
      new THREE.TorusGeometry(0.85, 0.014, 12, 64),
      ringMat
    );
    ring1.rotation.x = Math.PI / 2;
    ring1.position.y = 0.02;
    scene.add(ring1);

    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.01, 12, 48),
      ringMat.clone()
    );
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = 0.04;
    scene.add(ring2);

    const pCount = 70;
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      pPos[i * 3] = (Math.random() - 0.5) * 2.6;
      pPos[i * 3 + 1] = Math.random() * 2.4;
      pPos[i * 3 + 2] = (Math.random() - 0.5) * 1.8;
    }
    pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
    const pMat = new THREE.PointsMaterial({
      color: MODE_COLORS[modeRef.current],
      size: 0.032,
      transparent: true,
      opacity: 0.7
    });
    const particles = new THREE.Points(pGeo, pMat);
    scene.add(particles);

    const avatarGroup = new THREE.Group();
    scene.add(avatarGroup);

    let customMixer: THREE.AnimationMixer | null = null;
    const morphMeshes: THREE.Mesh[] = [];

    let torsoGroup: THREE.Group | null = null;
    let headGroup: THREE.Group | null = null;
    let leftArmGroup: THREE.Group | null = null;
    let rightArmGroup: THREE.Group | null = null;
    let leftForearm: THREE.Group | null = null;
    let rightForearm: THREE.Group | null = null;
    let mouthMesh: THREE.Mesh | null = null;
    let leftEyelid: THREE.Mesh | null = null;
    let rightEyelid: THREE.Mesh | null = null;
    let chestCoreMat: THREE.MeshBasicMaterial | null = null;

    if (customGlbUrl) {
      const loader = new GLTFLoader();
      loader.load(
        customGlbUrl,
        (gltf) => {
          const model = gltf.scene;
          const box = new THREE.Box3().setFromObject(model);
          const size = new THREE.Vector3();
          box.getSize(size);
          const scale = 2.1 / Math.max(0.1, size.y);
          model.scale.setScalar(scale);

          const centeredBox = new THREE.Box3().setFromObject(model);
          const center = new THREE.Vector3();
          centeredBox.getCenter(center);
          model.position.x -= center.x;
          model.position.z -= center.z;
          model.position.y -= centeredBox.min.y;

          model.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const m = obj as THREE.Mesh;
              if (m.morphTargetDictionary && m.morphTargetInfluences) {
                morphMeshes.push(m);
              }
            }
          });

          if (gltf.animations.length > 0) {
            customMixer = new THREE.AnimationMixer(model);
            customMixer.clipAction(gltf.animations[0]).play();
          }
          avatarGroup.add(model);
        },
        undefined,
        (err) => console.error("[Avatar] Custom GLB load error:", err)
      );
    } else {
      const skinMat = new THREE.MeshStandardMaterial({
        color: 0xf7cbb2,
        roughness: 0.48,
        metalness: 0.05
      });
      const suitMat = new THREE.MeshStandardMaterial({
        color: 0x102242,
        roughness: 0.3,
        metalness: 0.55
      });
      const hairMat = new THREE.MeshStandardMaterial({
        color: 0x131728,
        roughness: 0.55,
        metalness: 0.15
      });
      chestCoreMat = new THREE.MeshBasicMaterial({
        color: MODE_COLORS[modeRef.current]
      });

      const legGeo = new THREE.CapsuleGeometry(0.068, 0.72, 8, 16);
      const bootGeo = new THREE.CylinderGeometry(0.078, 0.068, 0.36, 16);

      const leftLeg = new THREE.Mesh(legGeo, skinMat);
      leftLeg.position.set(-0.12, 0.45, 0);
      avatarGroup.add(leftLeg);

      const leftBoot = new THREE.Mesh(bootGeo, suitMat);
      leftBoot.position.set(-0.12, 0.19, 0);
      avatarGroup.add(leftBoot);

      const rightLeg = new THREE.Mesh(legGeo, skinMat);
      rightLeg.position.set(0.12, 0.45, 0);
      avatarGroup.add(rightLeg);

      const rightBoot = new THREE.Mesh(bootGeo, suitMat);
      rightBoot.position.set(0.12, 0.19, 0);
      avatarGroup.add(rightBoot);

      const skirt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.27, 0.38, 24),
        suitMat
      );
      skirt.position.set(0, 0.96, 0);
      avatarGroup.add(skirt);

      torsoGroup = new THREE.Group();
      torsoGroup.position.set(0, 1.15, 0);
      avatarGroup.add(torsoGroup);

      const torso = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.14, 0.46, 24),
        suitMat
      );
      torso.position.y = 0.22;
      torsoGroup.add(torso);

      const coreRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.055, 0.012, 10, 28),
        chestCoreMat
      );
      coreRing.position.set(0, 0.31, 0.17);
      torsoGroup.add(coreRing);

      const neck = new THREE.Mesh(
        new THREE.CylinderGeometry(0.052, 0.058, 0.14, 16),
        skinMat
      );
      neck.position.set(0, 0.48, 0);
      torsoGroup.add(neck);

      headGroup = new THREE.Group();
      headGroup.position.set(0, 0.62, 0);
      torsoGroup.add(headGroup);

      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.165, 28, 28),
        skinMat
      );
      head.scale.set(0.92, 1.08, 0.96);
      headGroup.add(head);

      const hairCap = new THREE.Mesh(
        new THREE.SphereGeometry(0.175, 24, 24, 0, Math.PI * 2, 0, Math.PI * 0.62),
        hairMat
      );
      hairCap.position.set(0, 0.02, -0.01);
      hairCap.rotation.x = -0.22;
      headGroup.add(hairCap);

      const hairBack = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.2, 0.56, 20),
        hairMat
      );
      hairBack.position.set(0, -0.18, -0.09);
      hairBack.scale.set(1.05, 1, 0.65);
      headGroup.add(hairBack);

      const eyeWhiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const irisMat = new THREE.MeshBasicMaterial({ color: 0x162a54 });

      [-0.058, 0.058].forEach((xPos, idx) => {
        const eye = new THREE.Mesh(
          new THREE.SphereGeometry(0.024, 14, 14),
          eyeWhiteMat
        );
        eye.position.set(xPos, 0.02, 0.142);
        eye.scale.set(1.1, 0.85, 0.5);
        headGroup!.add(eye);

        const iris = new THREE.Mesh(
          new THREE.SphereGeometry(0.014, 12, 12),
          irisMat
        );
        iris.position.set(xPos, 0.02, 0.152);
        headGroup!.add(iris);

        const lid = new THREE.Mesh(
          new THREE.SphereGeometry(0.026, 14, 14),
          skinMat
        );
        lid.position.set(xPos, 0.02, 0.145);
        lid.scale.set(1.15, 0.02, 0.55);
        headGroup!.add(lid);
        if (idx === 0) leftEyelid = lid;
        else rightEyelid = lid;
      });

      mouthMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.032, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0xc94a6a })
      );
      mouthMesh.position.set(0, -0.072, 0.145);
      mouthMesh.scale.set(1.2, 0.28, 0.4);
      headGroup.add(mouthMesh);

      const upperArmGeo = new THREE.CapsuleGeometry(0.042, 0.24, 8, 12);
      const forearmGeo = new THREE.CapsuleGeometry(0.034, 0.23, 8, 12);
      const handGeo = new THREE.SphereGeometry(0.042, 12, 12);

      leftArmGroup = new THREE.Group();
      leftArmGroup.position.set(-0.22, 0.4, 0);
      torsoGroup.add(leftArmGroup);
      const lUpper = new THREE.Mesh(upperArmGeo, suitMat);
      lUpper.position.y = -0.14;
      leftArmGroup.add(lUpper);

      leftForearm = new THREE.Group();
      leftForearm.position.set(0, -0.28, 0);
      leftArmGroup.add(leftForearm);
      const lFore = new THREE.Mesh(forearmGeo, skinMat);
      lFore.position.y = -0.13;
      leftForearm.add(lFore);
      const lHand = new THREE.Mesh(handGeo, skinMat);
      lHand.position.y = -0.27;
      leftForearm.add(lHand);

      rightArmGroup = new THREE.Group();
      rightArmGroup.position.set(0.22, 0.4, 0);
      torsoGroup.add(rightArmGroup);
      const rUpper = new THREE.Mesh(upperArmGeo, suitMat);
      rUpper.position.y = -0.14;
      rightArmGroup.add(rUpper);

      rightForearm = new THREE.Group();
      rightForearm.position.set(0, -0.28, 0);
      rightArmGroup.add(rightForearm);
      const rFore = new THREE.Mesh(forearmGeo, skinMat);
      rFore.position.y = -0.13;
      rightForearm.add(rFore);
      const rHand = new THREE.Mesh(handGeo, skinMat);
      rHand.position.y = -0.27;
      rightForearm.add(rHand);
    }

    const clock = new THREE.Clock();
    let animId = 0;

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const dt = clock.getDelta();
      const t = clock.elapsedTime;
      const curState = stateRef.current;
      const themeHex = MODE_COLORS[modeRef.current];

      rimLight.color.setHex(themeHex);
      frontGlow.color.setHex(themeHex);
      ringMat.color.setHex(themeHex);
      (ring2.material as THREE.MeshBasicMaterial).color.setHex(themeHex);
      pMat.color.setHex(themeHex);
      if (chestCoreMat) chestCoreMat.color.setHex(themeHex);

      const outLvl = audioEngine.getOutputLevel();
      const micLvl = audioEngine.getMicLevel();
      const speakingNow = curState === "SPEAKING" || outLvl > 0.04;

      ring1.rotation.z += dt * (speakingNow ? 1.1 : 0.35);
      ring2.rotation.z -= dt * (curState === "LISTENING" ? 1.4 : 0.55);
      ring1.scale.setScalar(1 + outLvl * 0.16 + micLvl * 0.12);
      particles.rotation.y += dt * 0.12;

      if (customMixer) customMixer.update(dt);

      if (morphMeshes.length > 0) {
        const mouthWeight = speakingNow ? Math.min(1, 0.15 + outLvl * 1.3) : 0;
        for (const m of morphMeshes) {
          const dict = m.morphTargetDictionary!;
          const inf = m.morphTargetInfluences!;
          const idx =
            dict["jawOpen"] ??
            dict["mouthOpen"] ??
            dict["viseme_aa"] ??
            dict["MouthOpen"];
          if (idx !== undefined) {
            inf[idx] = THREE.MathUtils.lerp(inf[idx], mouthWeight, 0.35);
          }
        }
      }

      if (torsoGroup && headGroup) {
        torsoGroup.position.y = 1.15 + Math.sin(t * 2.2) * 0.015;
        avatarGroup.rotation.y = Math.sin(t * 0.6) * 0.06;

        const blinkCycle = t % 4.2;
        const blinkScale = blinkCycle > 4.02 ? 0.95 : 0.02;
        if (leftEyelid && rightEyelid) {
          leftEyelid.scale.y = blinkScale;
          rightEyelid.scale.y = blinkScale;
        }

        if (speakingNow) {
          const talkAmt = Math.max(0.25, outLvl);
          headGroup.rotation.y = Math.sin(t * 3.1) * 0.09;
          headGroup.rotation.z = Math.sin(t * 2.2) * 0.05;
          if (mouthMesh) mouthMesh.scale.y = 0.25 + talkAmt * 1.1;
          if (rightArmGroup && rightForearm && leftArmGroup && leftForearm) {
            rightArmGroup.rotation.z = -0.18 - Math.sin(t * 2.4) * 0.14;
            rightArmGroup.rotation.x = -0.35 - Math.sin(t * 2.8) * 0.22;
            rightForearm.rotation.x = -0.85 - Math.cos(t * 3.2) * 0.3;
            leftArmGroup.rotation.z = 0.16 + Math.cos(t * 2.1) * 0.1;
            leftArmGroup.rotation.x = -0.22 - Math.cos(t * 2.5) * 0.15;
            leftForearm.rotation.x = -0.55 - Math.sin(t * 2.6) * 0.2;
          }
        } else if (curState === "LISTENING") {
          headGroup.rotation.z = THREE.MathUtils.lerp(headGroup.rotation.z, 0.09, 0.08);
          headGroup.rotation.y = THREE.MathUtils.lerp(headGroup.rotation.y, 0, 0.08);
          if (mouthMesh) mouthMesh.scale.y = 0.22;
          if (rightArmGroup && rightForearm && leftArmGroup && leftForearm) {
            rightArmGroup.rotation.z = THREE.MathUtils.lerp(rightArmGroup.rotation.z, -0.12, 0.08);
            rightArmGroup.rotation.x = THREE.MathUtils.lerp(rightArmGroup.rotation.x, -0.15, 0.08);
            rightForearm.rotation.x = THREE.MathUtils.lerp(rightForearm.rotation.x, -0.35, 0.08);
            leftArmGroup.rotation.z = 0.12;
            leftArmGroup.rotation.x = -0.1;
            leftForearm.rotation.x = -0.25;
          }
        } else {
          headGroup.rotation.z = Math.sin(t * 0.8) * 0.03;
          headGroup.rotation.y = Math.sin(t * 0.5) * 0.04;
          if (mouthMesh) mouthMesh.scale.y = 0.22;
          if (rightArmGroup && rightForearm && leftArmGroup && leftForearm) {
            rightArmGroup.rotation.z = -0.1 + Math.sin(t * 1.4) * 0.02;
            rightArmGroup.rotation.x = -0.06;
            rightForearm.rotation.x = -0.22;
            leftArmGroup.rotation.z = 0.1 - Math.sin(t * 1.4) * 0.02;
            leftArmGroup.rotation.x = -0.06;
            leftForearm.rotation.x = -0.22;
          }
        }
      }

      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
      renderer.dispose();
    };
  }, [hasVideoMode, customGlbUrl, audioEngine]);

  const accentBorder =
    mode === "girlfriend"
      ? "border-pink-500/45 shadow-[0_0_45px_rgba(255,77,148,0.28)]"
      : mode === "friendly"
      ? "border-emerald-400/45 shadow-[0_0_45px_rgba(0,229,163,0.28)]"
      : "border-cyan-400/45 shadow-[0_0_45px_rgba(0,240,255,0.28)]";

  const showSpeak =
    assistantState === "SPEAKING" && Boolean(speakVideoUrl);
  const showListen =
    !showSpeak && assistantState === "LISTENING" && Boolean(listenVideoUrl);
  const showIdle = !showSpeak && !showListen;

  return (
    <div className="relative w-full max-w-[340px] h-[48vh] min-h-[280px] flex items-center justify-center">
      <div
        className={`absolute w-[90%] aspect-square rounded-full border border-dashed pointer-events-none animate-spin-slow ${
          mode === "girlfriend"
            ? "border-pink-500/35"
            : mode === "friendly"
            ? "border-emerald-400/35"
            : "border-cyan-400/35"
        }`}
      />
      <div
        className={`absolute w-[74%] aspect-square rounded-full border-2 border-transparent pointer-events-none animate-spin-reverse ${
          mode === "girlfriend"
            ? "border-t-pink-400 border-b-purple-500"
            : mode === "friendly"
            ? "border-t-emerald-400 border-b-sky-500"
            : "border-t-cyan-400 border-b-blue-600"
        } ${assistantState === "LISTENING" ? "opacity-95" : "opacity-45"}`}
      />

      {mode === "girlfriend" && (
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          <span className="absolute left-[14%] bottom-[25%] text-sm animate-float-heart" style={{ animationDelay: "0s" }}>💖</span>
          <span className="absolute right-[15%] bottom-[32%] text-sm animate-float-heart" style={{ animationDelay: "1.4s" }}>💕</span>
          <span className="absolute left-[24%] bottom-[52%] text-xs animate-float-heart" style={{ animationDelay: "2.3s" }}>✨</span>
        </div>
      )}

      {hasVideoMode ? (
        <div
          className={`relative w-[245px] h-[325px] rounded-[34px] overflow-hidden border-2 bg-slate-950/85 transition-all duration-500 ${accentBorder}`}
        >
          {idleVideoUrl && (
            <video
              ref={idleVideoRef}
              src={idleVideoUrl}
              loop
              muted
              playsInline
              autoPlay
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                showIdle ? "opacity-100" : "opacity-0"
              }`}
            />
          )}
          {listenVideoUrl && (
            <video
              ref={listenVideoRef}
              src={listenVideoUrl}
              loop
              muted
              playsInline
              autoPlay
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                showListen ? "opacity-100" : "opacity-0"
              }`}
            />
          )}
          {speakVideoUrl && (
            <video
              ref={speakVideoRef}
              src={speakVideoUrl}
              loop
              muted
              playsInline
              autoPlay
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                showSpeak ? "opacity-100" : "opacity-0"
              }`}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#040814]/70 via-transparent to-transparent pointer-events-none" />
        </div>
      ) : (
        <div ref={mountRef} className="relative z-10 w-full h-full" />
      )}
    </div>
  );
};
