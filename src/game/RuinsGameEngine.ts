import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RuinsAudioEngine } from './audio';
import { createBoyCharacter, type BoyCharacterRig } from './boyCharacter';
import { setupGestureControls, type GestureControlsHandle } from './gestureControls';
import { createOudMusicianNpc, type OudMusicianNpc } from './oudMusician';
import {
  createContactShadowSystem,
  type AttachedContactShadow,
  type ContactShadowSystem,
} from './shaders';
import {
  computePlacementPreview,
  computeStackMetrics,
  deriveInteractHint,
  findPickupCandidate,
  getEnvironmentFloorAt,
  normalizeAngle,
  stepPlayerPhysics,
} from './rules';
import { buildRuinsEnvironment, type RuinsSceneAssets } from './ruinsEnvironment';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import type { GamePhase, HudSnapshot, PlayerState, StoneEntity } from './types';
import {
  createInitialStones,
  OUD_MUSICIAN_SPOT,
  PLAYER_SPAWN,
  POND_ZONES,
  STONE_SIZE,
  WATERFALL_SOURCE,
  WORLD_COLLIDERS,
} from './worldLayout';

const _camTarget = new THREE.Vector3();
const _camHeadOrigin = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _camRayDir = new THREE.Vector3();
const _playerVec = new THREE.Vector3();
const _stoneWorldPos = new THREE.Vector3();
const _lookTargetPos = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _tapNdc = new THREE.Vector2();
const _camRight = new THREE.Vector3();
const _spatialOffset = new THREE.Vector3();
const COURTYARD_TREE_SPOTS = [
  { x: 8.0, z: 12.0 },
  { x: -9.2, z: 13.4 },
  { x: 12.0, z: -10.0 },
];

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RuinsGameEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private onStateChange: (phase: GamePhase) => void;

  private isSoftwareGl: boolean;
  private contextLost = false;
  private renderer: THREE.WebGLRenderer;
  private sunLight: THREE.DirectionalLight;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextureSet;
  private envAssets: RuinsSceneAssets;
  private boy: BoyCharacterRig;
  private oudMusician: OudMusicianNpc;
  private contactShadowSystem: ContactShadowSystem;
  private boyShadow: AttachedContactShadow;
  private oudShadow: AttachedContactShadow;
  private stoneShadows = new Map<string, AttachedContactShadow>();
  private audio: RuinsAudioEngine;
  private audioListener: THREE.AudioListener;
  private playerAudioAnchor: THREE.Object3D;
  private oudAudio: THREE.PositionalAudio;
  private audioUnlocked = false;

  private phase: GamePhase = 'title';
  private stones: StoneEntity[] = [];
  private player: PlayerState;

  private keysHeld = new Set<string>();
  private jumpJustPressed = false;
  private touchJumpHoldTimer = 0;
  private interactJustPressed = false;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private gestureControls: GestureControlsHandle | null = null;
  private tapRaycastTargets: THREE.Object3D[] = [];
  private draggingCamera = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private cameraYaw = 0;
  private cameraPitch = 0.18;
  private cameraDistance = 8.4;
  private camFov = 56;
  private camLookOffsetY = 1.75;
  private prevPlayerYaw = 0;
  private currentTurnRate = 0;
  private justLandedTimer = 0;
  private trauma = 0;
  private hitstopTimer = 0;
  private stepAccum = 0;
  private prevTallestStack = 1;
  private cairnNotified = false;

  private frameId = 0;
  private disposed = false;
  private timer = new THREE.Timer();
  private elapsed = 0;
  private lastHudKey = '';
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    initialPhase: GamePhase,
    onHudUpdate: (snapshot: HudSnapshot) => void,
    onStateChange: (phase: GamePhase) => void,
  ) {
    this.container = container;
    this.phase = initialPhase;
    this.onHudUpdate = onHudUpdate;
    this.onStateChange = onStateChange;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.audio = new RuinsAudioEngine();
    this.timer.connect(document);

    // Renderer configured for clean single-pass forward rendering with ACESFilmicToneMapping
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.25));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');
    container.appendChild(this.renderer.domElement);

    // Scene + Exponential Teal-Blue Distance Fog + Studio RoomEnvironment
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x90cdd9);
    this.scene.fog = new THREE.FogExp2(0x90cdd9, 0.0068);

    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.4;
      pmrem.dispose();
    } catch (err) {
      console.warn('PMREM environment fallback:', err);
    }

    // High-Contrast Lighting: Cool Blue-Slate Ambient Shadow Fill + Warm Golden Directional Sun
    const ambientFill = new THREE.AmbientLight(0x3a5884, 0.18);
    this.scene.add(ambientFill);

    const hemi = new THREE.HemisphereLight(0x8ec6ec, 0x2c4668, 0.58);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xffda86, 2.48);
    this.sunLight.position.set(28, 19, -5);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 85;
    const d = 26;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.sunLight.shadow.autoUpdate = false;
    this.sunLight.shadow.needsUpdate = true;
    this.scene.add(this.sunLight);

    // Subtle warm bounce rim light from sunlit stone courtyard
    const rimLight = new THREE.DirectionalLight(0xffefc2, 0.36);
    rimLight.position.set(-18, 12, -16);
    this.scene.add(rimLight);

    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.15, 220);

    // Procedural Textures, Environment, Player & Sitting Syrian Oud Musician
    this.textures = createProceduralTextures(Math.min(4, this.renderer.capabilities.getMaxAnisotropy()));
    this.stones = createInitialStones();
    this.envAssets = buildRuinsEnvironment(
      this.scene,
      this.textures,
      this.stones.map((s) => s.id),
    );

    this.boy = createBoyCharacter();
    this.scene.add(this.boy.root);

    // Attach single THREE.AudioListener to player root (at ear height, rotated to camera view)
    this.audioListener = new THREE.AudioListener();
    this.playerAudioAnchor = new THREE.Object3D();
    this.playerAudioAnchor.position.set(0, 1.35, 0);
    this.boy.root.add(this.playerAudioAnchor);
    this.playerAudioAnchor.add(this.audioListener);

    this.oudMusician = createOudMusicianNpc();
    this.oudMusician.root.position.set(OUD_MUSICIAN_SPOT.x, OUD_MUSICIAN_SPOT.y, OUD_MUSICIAN_SPOT.z);
    this.oudMusician.root.rotation.y = OUD_MUSICIAN_SPOT.yaw;
    this.scene.add(this.oudMusician.root);

    // True 3D PositionalAudio attached directly to the Oud Player NPC with gentle 2800 Hz low-pass filter
    this.oudAudio = new THREE.PositionalAudio(this.audioListener);
    this.oudAudio.position.set(0, 0.72, 0.25);
    this.oudAudio.setRefDistance(2.5);
    this.oudAudio.setMaxDistance(18);
    this.oudAudio.setRolloffFactor(1.8);
    this.oudAudio.setDistanceModel('linear');
    this.oudAudio.setLoop(true);
    this.oudAudio.setVolume(0.65);

    const oudLowPass = this.oudAudio.context.createBiquadFilter();
    oudLowPass.type = 'lowpass';
    oudLowPass.frequency.value = 2800;
    oudLowPass.Q.value = 0.7;
    this.oudAudio.setFilter(oudLowPass);
    this.oudMusician.root.add(this.oudAudio);

    const oudLoader = new THREE.AudioLoader();
    oudLoader.load(
      './assets/aistudio/oud_alian_bf896a34.mp3',
      (buffer) => {
        if (this.disposed) return;
        this.oudAudio.setBuffer(buffer);
        if (this.audioUnlocked && !this.oudAudio.isPlaying) {
          this.oudAudio.play();
        }
      },
      undefined,
      (err) => {
        console.warn('Unable to load oud audio:', err);
      },
    );

    // Painterly cool slate-indigo contact shadows with height-based fade & Z-fighting offset
    this.contactShadowSystem = createContactShadowSystem(this.scene);
    this.boyShadow = this.contactShadowSystem.attachShadow(this.boy.root, { radius: 1.08 });
    this.oudShadow = this.contactShadowSystem.attachShadow(this.oudMusician.root, { radius: 1.55 });
    this.oudShadow.update(OUD_MUSICIAN_SPOT.y);
    for (const s of this.stones) {
      const vis = this.envAssets.stoneVisuals.get(s.id);
      if (vis) {
        this.stoneShadows.set(
          s.id,
          this.contactShadowSystem.attachShadow(vis.group, { radius: 1.46, isSquare: true }),
        );
      }
    }

    this.player = this.createInitialPlayer();
    this.prevPlayerYaw = this.player.yaw;
    this.syncVisuals(0);
    this.snapCameraForPhase();

    if (!this.isSoftwareGl) {
      try {
        this.renderer.compile(this.scene, this.camera);
      } catch (err) {
        console.warn('Shader pre-compile warning:', err);
      }
    }

    // Bind events
    this.bindEvents();
    this.gestureControls = setupGestureControls({
      canvas: this.renderer.domElement,
      isEnabled: () => this.phase === 'playing',
      onMove: (moveX, moveY) => {
        this.unlockAudio();
        this.touchMoveX = moveX;
        this.touchMoveY = moveY;
      },
      onCameraLook: (dx, dy) => {
        this.unlockAudio();
        this.cameraYaw = normalizeAngle(this.cameraYaw - dx * 0.0055);
        this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + dy * 0.004, 0.14, 0.78);
      },
      onJump: () => {
        this.unlockAudio();
        this.jumpJustPressed = true;
        this.touchJumpHoldTimer = 0.38;
      },
      onTapWorld: (clientX, clientY) => {
        this.unlockAudio();
        return this.handleTapWorld(clientX, clientY);
      },
    });

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.pushHudSnapshot(true);
    this.renderFrame();
    this.scheduleNextTick();
  }

  private renderFrame(): void {
    if (this.contextLost) return;
    this.renderer.render(this.scene, this.camera);
  }

  private unlockAudio(): void {
    this.audioUnlocked = true;
    const ctx = this.audioListener.context;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    this.audio.ensureStarted(ctx, this.audioListener.getInput());
    if (this.oudAudio.buffer && !this.oudAudio.isPlaying) {
      this.oudAudio.play();
    }
    this.syncListenerMasterVolume();
  }

  private syncListenerMasterVolume(): void {
    const active = !this.audio.isMuted() && this.phase === 'playing';
    this.audioListener.setMasterVolume(active ? 1 : 0);
  }

  private createInitialPlayer(): PlayerState {
    return {
      x: PLAYER_SPAWN.x,
      y: PLAYER_SPAWN.y,
      z: PLAYER_SPAWN.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: PLAYER_SPAWN.yaw,
      grounded: true,
      coyoteTimer: 0.1,
      jumpBufferTimer: 0,
      carriedStoneId: null,
      standingOnStoneId: null,
      walkDistance: 0,
      surface: 'stone',
      squashY: 1,
      squashXZ: 1,
    };
  }

  private snapCameraForPhase(): void {
    if (this.phase === 'title') {
      this.camFov = 56;
      this.camera.fov = 56;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(4.1, 2.75, 13.0);
      this.camera.lookAt(-2.2, 3.6, -7.2);
    } else {
      this.cameraYaw = 0;
      this.cameraPitch = 0.175;
      this.cameraDistance = 8.4;
      this.camFov = 56;
      this.camLookOffsetY = 1.78;
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
      const horizDist = Math.cos(this.cameraPitch) * this.cameraDistance;
      const vertHeight = Math.sin(this.cameraPitch) * this.cameraDistance + 1.08;
      this.camera.position.set(
        this.player.x,
        this.player.y + vertHeight,
        this.player.z + horizDist,
      );
      this.camera.lookAt(this.player.x, this.player.y + this.camLookOffsetY, this.player.z);
    }
  }

  public startGame(): void {
    this.unlockAudio();
    this.audio.setPaused(false);
    this.keysHeld.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.gestureControls?.reset();
    this.jumpJustPressed = false;
    this.touchJumpHoldTimer = 0;
    this.interactJustPressed = false;
    this.timer.reset();

    if (this.phase === 'title') {
      this.phase = 'playing';
      this.cameraYaw = 0;
      this.syncListenerMasterVolume();
      this.onStateChange('playing');
      this.pushHudSnapshot(true);
    } else if (this.phase === 'paused') {
      this.resumeGame();
    }
  }

  public pauseGame(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.keysHeld.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchJumpHoldTimer = 0;
    this.gestureControls?.reset();
    this.audio.setPaused(true);
    this.syncListenerMasterVolume();
    this.onStateChange('paused');
    this.pushHudSnapshot(true);
  }

  public resumeGame(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'playing';
    this.keysHeld.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchJumpHoldTimer = 0;
    this.gestureControls?.reset();
    this.timer.reset();
    this.unlockAudio();
    this.audio.setPaused(false);
    this.syncListenerMasterVolume();
    this.onStateChange('playing');
    this.pushHudSnapshot(true);
  }

  public restartGame(): void {
    this.unlockAudio();
    this.audio.setPaused(false);
    this.keysHeld.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.gestureControls?.reset();
    this.jumpJustPressed = false;
    this.touchJumpHoldTimer = 0;
    this.interactJustPressed = false;
    this.timer.reset();

    // Reset stones back into scene root and initial positions
    for (const s of this.stones) {
      const vis = this.envAssets.stoneVisuals.get(s.id);
      if (vis && vis.group.parent !== this.scene) {
        this.scene.add(vis.group);
      }
      s.x = s.initialX;
      s.y = s.initialY;
      s.z = s.initialZ;
      s.discovered = false;
    }
    this.sunLight.shadow.needsUpdate = true;

    this.player = this.createInitialPlayer();
    this.cameraYaw = 0;
    this.justLandedTimer = 0;
    this.prevTallestStack = 1;
    this.cairnNotified = false;
    this.phase = 'playing';
    this.syncListenerMasterVolume();
    this.snapCameraForPhase();
    this.onStateChange('playing');
    this.pushHudSnapshot(true);
  }

  public returnToTitle(): void {
    this.restartGame();
    this.phase = 'title';
    this.audio.setPaused(true);
    this.syncListenerMasterVolume();
    this.snapCameraForPhase();
    this.onStateChange('title');
    this.pushHudSnapshot(true);
  }

  public toggleMute(): boolean {
    const muted = this.audio.toggleMute();
    this.syncListenerMasterVolume();
    this.pushHudSnapshot(true);
    return muted;
  }

  public triggerInteractAction(): void {
    if (this.phase === 'playing') {
      this.interactJustPressed = true;
    }
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;

    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (this.phase === 'title') {
      if (code === 'Enter' || code === 'Space') {
        e.preventDefault();
        this.startGame();
      }
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      e.preventDefault();
      if (this.phase === 'playing') this.pauseGame();
      else if (this.phase === 'paused') this.resumeGame();
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (this.phase !== 'playing') return;

    this.unlockAudio();

    if (!e.repeat) {
      if (code === 'Space') {
        this.jumpJustPressed = true;
      }
      if (code === 'KeyE' || code === 'Enter' || code === 'KeyF') {
        this.interactJustPressed = true;
      }
    }

    this.keysHeld.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
  };

  private handleWindowBlur = (): void => {
    this.keysHeld.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchJumpHoldTimer = 0;
    this.gestureControls?.reset();
    this.draggingCamera = false;
    this.timer.reset();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' || this.phase !== 'playing') return;
    this.unlockAudio();
    this.draggingCamera = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' || !this.draggingCamera || this.phase !== 'playing') return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    this.cameraYaw = normalizeAngle(this.cameraYaw - dx * 0.0055);
    this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + dy * 0.004, 0.14, 0.78);
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    this.draggingCamera = false;
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.keysHeld.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchJumpHoldTimer = 0;
    this.gestureControls?.reset();
    this.draggingCamera = false;
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.sunLight.shadow.needsUpdate = true;
    this.timer.reset();
    this.renderFrame();
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleWindowBlur);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('webglcontextlost', this.handleContextLost);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private handleResize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.25));
    this.renderer.setSize(width, height);
    this.renderFrame();
  }

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    this.timer.update();
    const dt = Math.min(Math.max(this.timer.getDelta(), 0.001), 0.05);

    if (this.phase === 'title') {
      this.elapsed += dt;
      this.updateTitleCamera(dt);
      this.syncVisuals(dt);
      this.oudMusician.update(dt, this.elapsed);
      _playerVec.set(this.player.x, this.player.y, this.player.z);
      this.envAssets.update(dt, this.elapsed, _playerVec);
    } else if (this.phase === 'playing') {
      this.elapsed += dt;

      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      } else {
        this.stepGameplay(dt);
      }

      this.updateGameplayCamera(dt);
      this.syncVisuals(dt);
      this.oudMusician.update(dt, this.elapsed);
      _playerVec.set(this.player.x, this.player.y, this.player.z);
      this.envAssets.update(dt, this.elapsed, _playerVec);

      // Distance from playable boy to closest pool edge across all ponds
      let poolEdgeDist = Infinity;
      for (const zone of POND_ZONES) {
        const dx = Math.max(zone.minX - this.player.x, 0, this.player.x - zone.maxX);
        const dz = Math.max(zone.minZ - this.player.z, 0, this.player.z - zone.maxZ);
        const d = Math.hypot(dx, dz);
        if (d < poolEdgeDist) poolEdgeDist = d;
      }

      _camRight.set(Math.cos(this.cameraYaw), 0, -Math.sin(this.cameraYaw));
      const panFromWorld = (wx: number, wz: number): number => {
        _spatialOffset.set(wx - this.camera.position.x, 0, wz - this.camera.position.z);
        const len = _spatialOffset.length();
        return len > 0.01 ? _spatialOffset.dot(_camRight) / len : 0;
      };

      const waterfallDist = Math.hypot(
        this.player.x - WATERFALL_SOURCE.x,
        this.player.z - WATERFALL_SOURCE.z,
      );
      const waterfallPan = panFromWorld(WATERFALL_SOURCE.x, WATERFALL_SOURCE.z);

      let nearestTree = COURTYARD_TREE_SPOTS[0];
      let treeDist = Infinity;
      for (const tree of COURTYARD_TREE_SPOTS) {
        const d = Math.hypot(this.player.x - tree.x, this.player.z - tree.z);
        if (d < treeDist) {
          treeDist = d;
          nearestTree = tree;
        }
      }
      const treePan = panFromWorld(nearestTree.x, nearestTree.z);

      this.audio.updateEnvironmentProximities({
        poolEdgeDist,
        waterfallDist,
        waterfallPan,
        treeDist,
        treePan,
      });

      this.pushHudSnapshot(false);
    }

    this.renderFrame();
    this.scheduleNextTick();
  };

  private updateTitleCamera(dt: number): void {
    // Gentle sweeping sunlit ruins pan framing boy, shimmering lily pond, monumental viaduct & waterfall
    const orbitAngle = Math.sin(this.elapsed * 0.16) * 0.18 + 0.24;
    _camDesired.set(
      Math.sin(orbitAngle) * 11.0,
      2.75 + Math.sin(this.elapsed * 0.25) * 0.25,
      Math.cos(orbitAngle) * 13.0,
    );
    _camTarget.set(-2.2, 3.6, -7.2);

    const damp = 1 - Math.exp(-3.2 * dt);
    this.camera.position.lerp(_camDesired, damp);
    this.camera.lookAt(_camTarget);
  }

  private stepGameplay(dt: number): void {
    // Gather continuous movement input (Arrow keys primary + optional WASD + touch thumbstick)
    let rawRight = 0;
    let rawForward = 0;
    if (this.keysHeld.has('ArrowRight') || this.keysHeld.has('KeyD')) rawRight += 1;
    if (this.keysHeld.has('ArrowLeft') || this.keysHeld.has('KeyA')) rawRight -= 1;
    if (this.keysHeld.has('ArrowUp') || this.keysHeld.has('KeyW')) rawForward += 1;
    if (this.keysHeld.has('ArrowDown') || this.keysHeld.has('KeyS')) rawForward -= 1;

    rawRight += this.touchMoveX;
    rawForward -= this.touchMoveY;
    const rawMag = Math.hypot(rawRight, rawForward);
    if (rawMag > 1) {
      rawRight /= rawMag;
      rawForward /= rawMag;
    }

    // Cozy subtle camera turn assist when strafing left/right so exploring feels effortless
    if (!this.draggingCamera && rawRight !== 0) {
      this.cameraYaw = normalizeAngle(this.cameraYaw - rawRight * 0.32 * dt);
    }

    // Transform input relative to camera yaw
    const sinY = Math.sin(this.cameraYaw);
    const cosY = Math.cos(this.cameraYaw);
    const worldMoveX = rawRight * cosY - rawForward * sinY;
    const worldMoveZ = -rawRight * sinY - rawForward * cosY;

    this.touchJumpHoldTimer = Math.max(0, this.touchJumpHoldTimer - dt);
    const jumpHeld = this.keysHeld.has('Space') || this.touchJumpHoldTimer > 0;
    const stepRes = stepPlayerPhysics(
      this.player,
      worldMoveX,
      worldMoveZ,
      this.jumpJustPressed,
      jumpHeld,
      dt,
      this.stones,
    );
    this.jumpJustPressed = false;

    if (stepRes.jumped) {
      this.audio.playJump();
      const burstColor = this.player.surface === 'water' ? 0xdff6fc : 0xe8e0c8;
      this.envAssets.spawnBurst(this.player.x, this.player.y + 0.05, this.player.z, burstColor, 5, 1.8);
    }

    this.justLandedTimer = Math.max(0, this.justLandedTimer - dt);

    if (stepRes.landed) {
      this.justLandedTimer = 0.24;
      this.audio.playLand(this.player.surface, stepRes.impactSpeed);
      const burstColor = this.player.surface === 'water' ? 0xdff6fc : 0xdcd4b4;
      this.envAssets.spawnBurst(this.player.x, this.player.y + 0.05, this.player.z, burstColor, 7, 1.9);
      if (stepRes.impactSpeed > 8.2) {
        this.trauma = Math.min(1, this.trauma + 0.22);
      }
    }

    // Distance-synced footstep SFX
    if (this.player.grounded && Math.hypot(this.player.vx, this.player.vz) > 0.6) {
      const stepInterval = 0.85;
      if (this.player.walkDistance - this.stepAccum >= stepInterval) {
        this.stepAccum = this.player.walkDistance;
        this.audio.playFootstep(this.player.surface);
        if (this.player.surface === 'water') {
          this.envAssets.spawnBurst(this.player.x, this.player.y + 0.06, this.player.z, 0xdcf7fc, 3, 1.2);
        }
      }
    } else {
      this.stepAccum = this.player.walkDistance;
    }

    // Handle Stone Pick Up / Place / Stack edge trigger
    if (this.interactJustPressed) {
      this.interactJustPressed = false;
      this.handleInteract();
    }
  }

  private handleTapWorld(clientX: number, clientY: number): boolean {
    if (this.phase !== 'playing') return false;

    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;

    _tapNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    _raycaster.near = 0;
    _raycaster.far = Infinity;
    _raycaster.setFromCamera(_tapNdc, this.camera);

    this.tapRaycastTargets.length = 0;

    if (this.player.carriedStoneId === null) {
      for (const s of this.stones) {
        const vis = this.envAssets.stoneVisuals.get(s.id);
        if (vis) this.tapRaycastTargets.push(vis.cubeMesh);
      }
      const hits = _raycaster.intersectObjects(this.tapRaycastTargets, false);
      if (hits.length === 0) return false;

      const hitObj = hits[0].object;
      let hitStoneId: string | null = null;
      for (const [id, vis] of this.envAssets.stoneVisuals) {
        if (vis.cubeMesh === hitObj) {
          hitStoneId = id;
          break;
        }
      }

      const candidate = findPickupCandidate(this.player, this.stones);
      if (candidate && hitStoneId === candidate.id) {
        this.handleInteract();
        return true;
      }
      return false;
    }

    if (this.envAssets.placementGhost.visible) {
      this.tapRaycastTargets.push(this.envAssets.placementGhost);
    }
    for (const s of this.stones) {
      if (s.id === this.player.carriedStoneId) continue;
      const vis = this.envAssets.stoneVisuals.get(s.id);
      if (vis) this.tapRaycastTargets.push(vis.cubeMesh);
    }

    const hits = _raycaster.intersectObjects(this.tapRaycastTargets, true);
    if (hits.length === 0) return false;

    const preview = computePlacementPreview(this.player, this.stones);
    if (preview.valid) {
      this.handleInteract();
      return true;
    }
    return hits[0].object === this.envAssets.placementGhost || hits[0].object.parent === this.envAssets.placementGhost;
  }

  private handleInteract(): void {
    if (this.player.carriedStoneId === null) {
      const candidate = findPickupCandidate(this.player, this.stones);
      if (!candidate) return;

      this.player.carriedStoneId = candidate.id;
      candidate.discovered = true;
      const vis = this.envAssets.stoneVisuals.get(candidate.id);
      if (vis) {
        this.boy.carryAnchor.add(vis.group);
        vis.group.position.set(0, -STONE_SIZE * 0.45, 0);
        vis.group.rotation.set(0, 0, 0);
        vis.group.scale.setScalar(0.62);
        vis.highlightRing.visible = false;
      }

      this.audio.playPickupStone();
      this.sunLight.shadow.needsUpdate = true;
      this.envAssets.spawnBurst(candidate.x, candidate.y + 0.45, candidate.z, 0xffe08a, 6, 2.2);
      this.pushHudSnapshot(true);
      return;
    }

    // Currently carrying a stone: place or stack!
    const preview = computePlacementPreview(this.player, this.stones);
    if (!preview.valid) {
      return;
    }

    const carried = this.stones.find((s) => s.id === this.player.carriedStoneId);
    if (!carried) return;

    carried.x = preview.x;
    carried.y = preview.y;
    carried.z = preview.z;
    carried.yaw = preview.isStacking ? 0 : this.player.yaw;
    this.player.carriedStoneId = null;

    const vis = this.envAssets.stoneVisuals.get(carried.id);
    if (vis) {
      this.scene.add(vis.group);
      vis.group.position.set(carried.x, carried.y, carried.z);
      vis.group.rotation.set(0, carried.yaw, 0);
      vis.group.scale.setScalar(1);
      vis.highlightRing.visible = true;
    }
    this.sunLight.shadow.needsUpdate = true;

    this.audio.playPlaceStone(preview.stackLevel);
    this.trauma = Math.min(1, this.trauma + (preview.isStacking ? 0.22 : 0.14));
    this.hitstopTimer = preview.isStacking ? 0.035 : 0;
    this.envAssets.spawnBurst(
      carried.x,
      carried.y + 0.1,
      carried.z,
      preview.stackLevel >= 3 ? 0xffe885 : 0xf2b57e,
      preview.stackLevel >= 3 ? 16 : 9,
      2.6,
    );

    const metrics = computeStackMetrics(this.stones, null);
    if (metrics.tallestStack > this.prevTallestStack && metrics.tallestStack >= 3 && !this.cairnNotified) {
      this.cairnNotified = true;
      this.audio.playCairnCelebration();
    }
    this.prevTallestStack = Math.max(this.prevTallestStack, metrics.tallestStack);
    this.pushHudSnapshot(true);
  }

  private updateGameplayCamera(dt: number): void {
    // Dual Camera Composition (Art Bible §4):
    // - Exploration mode: wider distance (~8.4m), higher look point (boy below center), wider 56 deg FOV
    // - Character mode: closer framing (~5.4m), focused 50 deg FOV when carrying stones, interacting, or inside colonnades
    const carrying = this.player.carriedStoneId !== null;
    const inColonnadeOrStairs = Math.abs(this.player.x) > 10.2 || this.player.standingOnStoneId !== null;
    const nearPickup = !carrying && findPickupCandidate(this.player, this.stones) !== null;
    const useCharacterFraming = carrying || inColonnadeOrStairs || nearPickup;

    const targetDist = useCharacterFraming ? 5.45 : 8.45;
    const targetPitchOffset = useCharacterFraming ? 0.045 : 0.0;
    const targetFov = useCharacterFraming ? 50.5 : 56.0;
    const targetLookOffsetY = useCharacterFraming ? 1.42 : 1.78;

    this.cameraDistance = THREE.MathUtils.damp(this.cameraDistance, targetDist, 3.2, dt);
    this.camLookOffsetY = THREE.MathUtils.damp(this.camLookOffsetY, targetLookOffsetY, 3.6, dt);
    const nextFov = THREE.MathUtils.damp(this.camFov, targetFov, 3.2, dt);
    if (Math.abs(nextFov - this.camera.fov) > 0.02) {
      this.camFov = nextFov;
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    const effectivePitch = THREE.MathUtils.clamp(this.cameraPitch + targetPitchOffset, 0.14, 0.78);
    const horizDist = Math.cos(effectivePitch) * this.cameraDistance;
    const vertHeight = Math.sin(effectivePitch) * this.cameraDistance + 1.08;

    _camTarget.set(this.player.x, this.player.y + this.camLookOffsetY, this.player.z);
    _camHeadOrigin.set(this.player.x, this.player.y + 1.22, this.player.z);
    _camDesired.set(
      this.player.x + Math.sin(this.cameraYaw) * horizDist,
      Math.max(this.player.y + 0.55, this.player.y + vertHeight),
      this.player.z + Math.cos(this.cameraYaw) * horizDist,
    );

    // Wall pull-in raycast from the boy's head to the desired camera position
    _camRayDir.subVectors(_camDesired, _camHeadOrigin);
    const desiredLen = _camRayDir.length();
    if (desiredLen > 0.01) {
      _camRayDir.divideScalar(desiredLen);
      _raycaster.set(_camHeadOrigin, _camRayDir);
      _raycaster.near = 0.05;
      _raycaster.far = desiredLen;
      const hits = _raycaster.intersectObjects(this.envAssets.environmentCollidersForCamera, true);
      if (hits.length > 0 && hits[0].distance < desiredLen) {
        const pullDist = Math.max(1.35, hits[0].distance - 0.35);
        _camDesired.copy(_camHeadOrigin).addScaledVector(_camRayDir, pullDist);
        _camDesired.y = Math.max(this.player.y + 0.55, _camDesired.y);
      }
    }

    const camDamp = 1 - Math.exp(-9.5 * dt);
    this.camera.position.lerp(_camDesired, camDamp);

    // Decaying trauma shake on heavy stone placements
    if (this.trauma > 0.001) {
      const shake = this.trauma * this.trauma * 0.12;
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake;
      this.trauma = Math.max(0, this.trauma - dt * 2.4);
    }

    this.camera.lookAt(_camTarget);
  }

  private syncVisuals(dt: number): void {
    // Update boy world transform & animation
    this.boy.root.position.set(this.player.x, this.player.y, this.player.z);
    this.boy.root.rotation.y = this.player.yaw;
    // Keep Three.js AudioListener oriented to camera view so 3D speaker panning stays screen-accurate
    this.playerAudioAnchor.rotation.y = this.cameraYaw - this.player.yaw;

    const safeDt = Math.max(0.001, dt);
    const yawDiff = normalizeAngle(this.player.yaw - this.prevPlayerYaw);
    this.prevPlayerYaw = this.player.yaw;
    this.currentTurnRate = THREE.MathUtils.damp(this.currentTurnRate, yawDiff / safeDt, 10, safeDt);

    const pickupCandidate = this.phase === 'playing' ? findPickupCandidate(this.player, this.stones) : null;

    // Find nearest unheld red stone within 6.2m so the boy subtly turns his head & eyes toward it
    let closestStone: StoneEntity | null = null;
    let closestDistSq = 6.2 * 6.2;
    if (this.player.carriedStoneId === null) {
      for (const s of this.stones) {
        const dx = s.x - this.player.x;
        const dz = s.z - this.player.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < closestDistSq) {
          closestDistSq = dSq;
          closestStone = s;
        }
      }
    }
    if (closestStone) {
      _lookTargetPos.set(closestStone.x, closestStone.y + STONE_SIZE * 0.5, closestStone.z);
    }

    const horizSpeed = Math.hypot(this.player.vx, this.player.vz);
    this.boy.updateAnimation({
      dt: safeDt,
      elapsed: this.elapsed,
      speed: horizSpeed,
      walkDistance: this.player.walkDistance,
      grounded: this.player.grounded,
      carrying: this.player.carriedStoneId !== null,
      squashY: this.player.squashY,
      squashXZ: this.player.squashXZ,
      vy: this.player.vy,
      turnRate: this.currentTurnRate,
      justLanded: this.justLandedTimer > 0,
      isNearCube: pickupCandidate !== null,
      lookTargetPos: closestStone ? _lookTargetPos : null,
    });

    // Update grounded contact shadow for the boy (fades & shrinks cleanly during jumps)
    const boyGroundY = this.getShadowSupportY(this.player.x, this.player.z, this.player.y, null);
    this.boyShadow.update(boyGroundY);

    // Highlight nearest pickupable stone, position stone meshes & update grounded stone shadows
    for (const s of this.stones) {
      const stoneShadow = this.stoneShadows.get(s.id);
      if (s.id === this.player.carriedStoneId) {
        if (stoneShadow) stoneShadow.mesh.visible = false;
        continue;
      }

      const vis = this.envAssets.stoneVisuals.get(s.id);
      if (!vis) continue;

      vis.group.position.set(s.x, s.y, s.z);
      vis.group.rotation.set(0, s.yaw, 0);
      const isTarget = pickupCandidate?.id === s.id;
      const ringMat = vis.highlightRing.material as THREE.MeshBasicMaterial;
      ringMat.opacity = isTarget ? 0.55 + Math.sin(this.elapsed * 5) * 0.2 : 0.0;
      vis.highlightRing.scale.setScalar(isTarget ? 1.0 + Math.sin(this.elapsed * 4) * 0.06 : 1.0);

      if (stoneShadow) {
        stoneShadow.mesh.visible = true;
        const stoneGroundY = this.getShadowSupportY(s.x, s.z, s.y, s.id);
        stoneShadow.update(stoneGroundY);
      }
    }

    // Update placement preview ghost when carrying a stone
    if (this.phase === 'playing' && this.player.carriedStoneId !== null) {
      const preview = computePlacementPreview(this.player, this.stones);
      this.envAssets.placementGhost.visible = true;
      this.envAssets.placementGhost.position.set(preview.x, preview.y, preview.z);

      if (preview.valid) {
        this.envAssets.placementGhostMat.color.setHex(preview.isStacking ? 0xffe26b : 0xa5e87a);
        this.envAssets.placementWireMat.color.setHex(0xffffff);
        this.envAssets.placementGhostMat.opacity = 0.34 + Math.sin(this.elapsed * 5) * 0.08;
      } else {
        this.envAssets.placementGhostMat.color.setHex(0xe86c5a);
        this.envAssets.placementWireMat.color.setHex(0xffb5a6);
        this.envAssets.placementGhostMat.opacity = 0.28 + Math.sin(this.elapsed * 6) * 0.06;
      }

      // Compute carried stone world pos subtly gentle bob
      _stoneWorldPos.set(0, -STONE_SIZE * 0.45 + Math.sin(this.elapsed * 3) * 0.015, 0);
      const carriedVis = this.envAssets.stoneVisuals.get(this.player.carriedStoneId);
      if (carriedVis) {
        carriedVis.group.position.copy(_stoneWorldPos);
      }
    } else {
      this.envAssets.placementGhost.visible = false;
    }
  }

  private pushHudSnapshot(force: boolean): void {
    const pickupCandidate = this.phase === 'playing' ? findPickupCandidate(this.player, this.stones) : null;
    const placementPreview =
      this.phase === 'playing' && this.player.carriedStoneId !== null
        ? computePlacementPreview(this.player, this.stones)
        : null;

    const interactHint = deriveInteractHint(this.player, pickupCandidate, placementPreview);
    const metrics = computeStackMetrics(this.stones, this.player.carriedStoneId);

    const key = [
      this.phase,
      metrics.stonesFound,
      metrics.tallestStack,
      this.player.carriedStoneId ? 1 : 0,
      this.player.standingOnStoneId ? 1 : 0,
      this.audio.isMuted() ? 1 : 0,
      interactHint.mode,
      interactHint.label,
    ].join('|');

    if (!force && key === this.lastHudKey) return;
    this.lastHudKey = key;

    this.onHudUpdate({
      phase: this.phase,
      stonesFound: metrics.stonesFound,
      totalStones: this.stones.length,
      tallestStack: metrics.tallestStack,
      carryingStone: this.player.carriedStoneId !== null,
      standingOnStone: this.player.standingOnStoneId !== null,
      cairnAchieved: metrics.cairnAchieved,
      muted: this.audio.isMuted(),
      interactHint,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.timer.dispose();
    this.resizeObserver.disconnect();

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleWindowBlur);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.gestureControls?.destroy();
    this.gestureControls = null;

    for (const shadow of this.stoneShadows.values()) {
      shadow.dispose();
    }
    this.stoneShadows.clear();
    this.boyShadow.dispose();
    this.oudShadow.dispose();
    this.contactShadowSystem.dispose();
    if (this.oudAudio.isPlaying) {
      try {
        this.oudAudio.stop();
      } catch {
        // already stopped
      }
    }
    this.oudAudio.disconnect();
    this.oudMusician.root.remove(this.oudAudio);
    this.playerAudioAnchor.remove(this.audioListener);
    this.boy.root.remove(this.playerAudioAnchor);

    this.boy.dispose();
    this.oudMusician.dispose();
    this.envAssets.dispose();
    this.textures.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }

  private getShadowSupportY(
    x: number,
    z: number,
    currentY: number,
    excludeStoneId: string | null,
  ): number {
    const env = getEnvironmentFloorAt(x, z, currentY + 0.05, WORLD_COLLIDERS, POND_ZONES);
    let floorY = env.surface === 'water' ? 0.015 : env.y;
    const half = STONE_SIZE * 0.56;
    for (const s of this.stones) {
      if (s.id === excludeStoneId || s.id === this.player.carriedStoneId) continue;
      const topY = s.y + STONE_SIZE;
      if (topY <= currentY + 0.14 && Math.abs(x - s.x) <= half && Math.abs(z - s.z) <= half) {
        if (topY > floorY) floorY = topY;
      }
    }
    return floorY;
  }
}
