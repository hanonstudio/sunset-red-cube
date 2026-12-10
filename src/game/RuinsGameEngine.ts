import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  type BotAgentState,
  createBotAgentState,
  stepBotAgent,
} from './aiController';
import { RuinsAudioEngine } from './audio';
import { createCharacterRig, type BoyCharacterRig } from './boyCharacter';
import {
  createRubberDuckFactory,
  DuckYellowTrailEffect,
  type DuckAssetFactory,
} from './duckModel';
import { setupGestureControls, type GestureControlsHandle } from './gestureControls';
import { MultiplayerClient } from './multiplayerClient';
import { createOudMusicianNpc, type OudMusicianNpc } from './oudMusician';
import {
  createContactShadowSystem,
  type AttachedContactShadow,
  type ContactShadowSystem,
} from './shaders';
import {
  canPlayerGrabDuck,
  canPlayerGrabRedCube,
  computePlacementPreview,
  computeStackMetrics,
  deriveInteractHint,
  DUCK_THROW_SPEED,
  DUCK_THROW_UP,
  findDuckGrabCandidate,
  findPickupCandidate,
  getEnvironmentFloorAt,
  hasStoneOnTop,
  MAX_DUCKS_PER_HAND,
  MAX_HP,
  normalizeAngle,
  stepDuckProjectile,
  stepPlayerPhysics,
} from './rules';
import { buildRuinsEnvironment, type RuinsSceneAssets } from './ruinsEnvironment';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import type {
  CharacterKind,
  DuckEntity,
  DuckProjectile,
  GamePhase,
  HudSnapshot,
  PlayerState,
  RemotePlayerSnapshot,
  RoomMode,
  StoneEntity,
} from './types';
import {
  createInitialDucks,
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
const _projWorldPos = new THREE.Vector3();
const _aimDir = new THREE.Vector3();
const COURTYARD_TREE_SPOTS = [
  { x: 8.0, z: 12.0 },
  { x: -9.2, z: 13.4 },
  { x: 12.0, z: -10.0 },
];

interface DuckVisual {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
}

interface ProjectileVisual {
  data: DuckProjectile;
  mesh: THREE.Group;
  trail: DuckYellowTrailEffect;
  spinRate: number;
}

interface RemotePlayerActor {
  snapshot: RemotePlayerSnapshot;
  rig: BoyCharacterRig;
  shadow: AttachedContactShadow;
  nameplate: THREE.Sprite;
  nameplateTex: THREE.CanvasTexture;
  nameplateMat: THREE.SpriteMaterial;
  lastNameplateLabel: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  walkDistance: number;
  turnRate: number;
  justLandedTimer: number;
  prevGrounded: boolean;
}

function sanitizeRoomInput(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16);
  return cleaned || 'ruins';
}

function sanitizeDisplayName(raw: string, fallbackChar: CharacterKind): string {
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return cleaned || (fallbackChar === 'girl' ? 'Maya' : 'Leo');
}

function createNameplateSprite(name: string, character: CharacterKind, hp = MAX_HP): {
  sprite: THREE.Sprite;
  texture: THREE.CanvasTexture;
  material: THREE.SpriteMaterial;
  label: string;
} {
  const label = `${name} · ${hp} HP`;
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 68;
  const ctx = canvas.getContext('2d')!;
  drawNameplateCanvas(ctx, canvas.width, canvas.height, label, character);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.position.set(0, 1.72, 0);
  sprite.scale.set(1.5, 0.32, 1);
  return { sprite, texture, material, label };
}

function drawNameplateCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  label: string,
  character: CharacterKind,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.font = 'bold 24px "Plus Jakarta Sans", system-ui, sans-serif';
  const textWidth = Math.min(280, Math.ceil(ctx.measureText(label).width));
  const boxW = Math.max(96, textWidth + 30);
  const boxH = 42;
  const boxX = (width - boxW) * 0.5;
  const boxY = (height - boxH) * 0.5;

  ctx.fillStyle = character === 'girl' ? 'rgba(255, 245, 224, 0.94)' : 'rgba(247, 238, 220, 0.94)';
  ctx.strokeStyle = character === 'girl' ? '#c96525' : '#3a495e';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#253244';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, width * 0.5, height * 0.5 + 1, 270);
}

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
  private duckFactory: DuckAssetFactory;
  private oudMusician: OudMusicianNpc;
  private contactShadowSystem: ContactShadowSystem;
  private boyShadow: AttachedContactShadow;
  private oudShadow: AttachedContactShadow;
  private stoneShadows = new Map<string, AttachedContactShadow>();
  private ducks: DuckEntity[] = [];
  private duckVisuals = new Map<string, DuckVisual>();
  private projectiles = new Map<string, ProjectileVisual>();
  private offlineBot: BotAgentState | null = null;
  private winnerName: string | null = null;
  private offlineResetTimer = 0;
  private audio: RuinsAudioEngine;
  private audioListener: THREE.AudioListener;
  private playerAudioAnchor: THREE.Object3D;
  private oudAudio: THREE.PositionalAudio;
  private audioUnlocked = false;

  private phase: GamePhase = 'title';
  private stones: StoneEntity[] = [];
  private player: PlayerState;

  private characterKind: CharacterKind = 'boy';
  private playerName = 'Leo';
  private roomCode = 'ruins';
  private roomMode: RoomMode = 'ai';
  private localPlayerId: string | null = null;
  private mpConnected = false;
  private mpClient: MultiplayerClient;
  private remotePlayers = new Map<string, RemotePlayerActor>();
  private netSyncTimer = 0;
  private lastSentCarryId: string | null = null;
  private lastSentGrounded = true;

  private keysHeld = new Set<string>();
  private jumpJustPressed = false;
  private touchJumpHoldTimer = 0;
  private interactJustPressed = false;
  private throwJustPressed = false;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private gestureControls: GestureControlsHandle | null = null;
  private tapRaycastTargets: THREE.Object3D[] = [];
  private hasPointerSample = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private mouseEdgeTurn = 0;
  private lastMouseLookAt = -10;
  private pendingThrowScreenPos: { x: number; y: number } | null = null;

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

    const params = new URLSearchParams(window.location.search);
    if (params.get('char') === 'girl') {
      this.characterKind = 'girl';
      this.playerName = 'Maya';
    }
    const urlRoom = params.get('room');
    if (urlRoom) {
      this.roomCode = sanitizeRoomInput(urlRoom);
    }
    const urlName = params.get('name');
    if (urlName) {
      this.playerName = sanitizeDisplayName(urlName, this.characterKind);
    }
    if (params.get('mode') === 'multiplayer') {
      this.roomMode = 'multiplayer';
    }

    this.duckFactory = createRubberDuckFactory();
    this.boy = createCharacterRig(this.characterKind, this.duckFactory);
    this.scene.add(this.boy.root);

    // Spawn floating rubber ducks across both ponds
    this.ducks = createInitialDucks();
    this.initDuckVisuals();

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

    // Seed offline AI companion when playing in AI mode before/without server
    this.ensureOfflineBotSynced();

    this.mpClient = new MultiplayerClient(
      {
        roomCode: this.roomCode,
        roomMode: this.roomMode,
        name: this.playerName,
        character: this.characterKind,
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
        yaw: this.player.yaw,
      },
      {
        onConnectionChange: (connected) => {
          this.mpConnected = connected;
          if (!connected) {
            this.ensureOfflineBotSynced();
          }
          this.pushHudSnapshot(true);
        },
        onRoomInit: (msg) => {
          this.localPlayerId = msg.playerId;
          this.roomCode = msg.roomCode;
          this.roomMode = msg.roomMode;
          this.winnerName = msg.winnerName;
          this.offlineBot = null;
          this.clearRemotePlayers();
          this.clearAllProjectiles();
          for (const p of msg.players) {
            this.upsertRemotePlayer(p);
          }
          this.applyServerStones(msg.stones);
          this.applyServerDucks(msg.ducks);
          for (const proj of msg.projectiles) {
            this.spawnVisualProjectile(proj);
          }
          this.pushHudSnapshot(true);
        },
        onRoomModeChange: (roomMode) => {
          this.roomMode = roomMode;
          this.pushHudSnapshot(true);
        },
        onPlayerJoined: (player) => {
          if (player.id === this.localPlayerId) return;
          this.upsertRemotePlayer(player);
          this.pushHudSnapshot(true);
        },
        onPlayerUpdated: (player) => {
          if (player.id === this.localPlayerId) {
            this.player.hp = player.hp;
            this.player.leftHandDucks = player.leftHandDucks;
            this.player.rightHandDucks = player.rightHandDucks;
            this.boy.updateHeldDucks(this.player.leftHandDucks, this.player.rightHandDucks);
            this.pushHudSnapshot(false);
            return;
          }
          this.upsertRemotePlayer(player);
        },
        onPlayerLeft: (playerId) => {
          this.removeRemotePlayer(playerId);
          this.pushHudSnapshot(true);
        },
        onStoneUpdated: (stone) => {
          this.applySingleServerStone(stone);
          this.pushHudSnapshot(true);
        },
        onStonesReset: (stones) => {
          this.applyServerStones(stones);
          this.prevTallestStack = 1;
          this.cairnNotified = false;
          this.pushHudSnapshot(true);
        },
        onDucksSync: (ducks) => {
          this.applyServerDucks(ducks);
          this.pushHudSnapshot(false);
        },
        onProjectileSpawned: (msg) => {
          this.spawnVisualProjectile(msg.projectile);
          if (msg.throwerId === this.localPlayerId) {
            this.boy.triggerThrowAnim(msg.hand);
          } else {
            const remote = this.remotePlayers.get(msg.throwerId);
            remote?.rig.triggerThrowAnim(msg.hand);
            this.audio.playDuckThrow();
          }
        },
        onProjectileImpact: (msg) => {
          this.handleVisualProjectileImpact(msg.id, msg.hit, msg.x, msg.y, msg.z, msg.targetPlayerId);
          if (msg.targetPlayerId === this.localPlayerId && typeof msg.targetHp === 'number') {
            this.player.hp = msg.targetHp;
          } else if (msg.targetPlayerId && typeof msg.targetHp === 'number') {
            const remote = this.remotePlayers.get(msg.targetPlayerId);
            if (remote) {
              remote.snapshot.hp = msg.targetHp;
              this.refreshRemoteNameplate(remote);
            }
          }
          this.pushHudSnapshot(true);
        },
        onRoundOver: (msg) => {
          this.winnerName = msg.winnerName;
          this.audio.playCairnCelebration();
          this.pushHudSnapshot(true);
        },
        onRoundReset: (msg) => {
          this.winnerName = null;
          this.clearAllProjectiles();
          this.player.hp = MAX_HP;
          this.player.leftHandDucks = 0;
          this.player.rightHandDucks = 0;
          this.player.carriedStoneId = null;
          this.boy.updateHeldDucks(0, 0);
          this.applyServerStones(msg.stones);
          this.applyServerDucks(msg.ducks);
          for (const p of msg.players) {
            if (p.id !== this.localPlayerId) {
              this.upsertRemotePlayer(p);
            }
          }
          this.pushHudSnapshot(true);
        },
        onActionRejected: (msg) => {
          this.player.carriedStoneId = msg.carriedStoneId;
          this.applyServerStones(msg.stones);
          this.pushHudSnapshot(true);
        },
      },
    );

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
      hp: MAX_HP,
      leftHandDucks: 0,
      rightHandDucks: 0,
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
    this.hasPointerSample = false;
    this.mouseEdgeTurn = 0;
    this.pendingThrowScreenPos = null;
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
    this.hasPointerSample = false;
    this.mouseEdgeTurn = 0;
    this.pendingThrowScreenPos = null;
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
    this.hasPointerSample = false;
    this.mouseEdgeTurn = 0;
    this.pendingThrowScreenPos = null;
    this.timer.reset();

    if (this.mpConnected) {
      this.mpClient.sendResetRound();
    } else {
      // Reset stones, pond ducks, HP, and offline bot locally
      this.winnerName = null;
      this.offlineResetTimer = 0;
      this.clearAllProjectiles();
      for (const s of this.stones) {
        const vis = this.envAssets.stoneVisuals.get(s.id);
        if (vis && vis.group.parent !== this.scene) {
          this.scene.add(vis.group);
        }
        s.x = s.initialX;
        s.y = s.initialY;
        s.z = s.initialZ;
        s.carriedBy = null;
        s.discovered = false;
      }
      this.ducks = createInitialDucks();
      this.applyServerDucks(this.ducks);
      this.offlineBot = null;
      this.ensureOfflineBotSynced();
      this.sunLight.shadow.needsUpdate = true;
    }

    this.player = this.createInitialPlayer();
    this.boy.updateHeldDucks(0, 0);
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

  public triggerThrowDuck(): void {
    if (this.phase === 'playing') {
      this.throwJustPressed = true;
    }
  }

  public setCharacter(character: CharacterKind, name?: string): void {
    const nextName =
      name !== undefined
        ? sanitizeDisplayName(name, character)
        : this.playerName === 'Leo' || this.playerName === 'Maya'
          ? character === 'girl'
            ? 'Maya'
            : 'Leo'
          : this.playerName;

    const characterChanged = character !== this.characterKind;
    this.characterKind = character;
    this.playerName = nextName;

    if (characterChanged) {
      const carriedId = this.player.carriedStoneId;
      const carriedVis = carriedId ? this.envAssets.stoneVisuals.get(carriedId) : undefined;
      if (carriedVis && carriedVis.group.parent === this.boy.carryAnchor) {
        this.scene.add(carriedVis.group);
      }

      this.boy.root.remove(this.playerAudioAnchor);
      this.boyShadow.dispose();
      this.scene.remove(this.boy.root);
      this.boy.dispose();

      this.boy = createCharacterRig(this.characterKind, this.duckFactory);
      this.boy.updateHeldDucks(this.player.leftHandDucks, this.player.rightHandDucks);
      this.boy.root.position.set(this.player.x, this.player.y, this.player.z);
      this.boy.root.rotation.y = this.player.yaw;
      this.boy.root.add(this.playerAudioAnchor);
      this.scene.add(this.boy.root);
      this.boyShadow = this.contactShadowSystem.attachShadow(this.boy.root, { radius: 1.08 });

      if (carriedVis) {
        this.boy.carryAnchor.add(carriedVis.group);
        carriedVis.group.position.set(0, -STONE_SIZE * 0.45, 0);
        carriedVis.group.rotation.set(0, 0, 0);
        carriedVis.group.scale.setScalar(0.62);
      }
      if (!this.mpConnected) {
        this.ensureOfflineBotSynced();
      }
    }

    this.mpClient.sendCharacterChange(this.characterKind, this.playerName);
    this.pushHudSnapshot(true);
  }

  public setRoomMode(mode: RoomMode): void {
    this.roomMode = mode;
    if (this.mpConnected) {
      this.mpClient.sendRoomMode(mode);
    } else {
      this.ensureOfflineBotSynced();
    }
    this.pushHudSnapshot(true);
  }

  public setRoom(roomCode: string, playerName?: string, roomMode?: RoomMode): void {
    const nextRoom = sanitizeRoomInput(roomCode);
    const nextName =
      playerName !== undefined
        ? sanitizeDisplayName(playerName, this.characterKind)
        : this.playerName;
    if (roomMode) {
      this.roomMode = roomMode;
    }
    this.roomCode = nextRoom;
    this.playerName = nextName;

    if (this.player.carriedStoneId) {
      const vis = this.envAssets.stoneVisuals.get(this.player.carriedStoneId);
      if (vis) {
        this.scene.add(vis.group);
        vis.group.scale.setScalar(1);
      }
      this.player.carriedStoneId = null;
    }

    this.mpClient.joinRoom({
      roomCode: this.roomCode,
      roomMode: this.roomMode,
      name: this.playerName,
      character: this.characterKind,
      x: this.player.x,
      y: this.player.y,
      z: this.player.z,
      yaw: this.player.yaw,
    });
    if (!this.mpConnected) {
      this.ensureOfflineBotSynced();
    }
    this.pushHudSnapshot(true);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (document.querySelector('[data-testid="legal-modal"]')) {
      return;
    }

    const targetTag = (e.target as HTMLElement | null)?.tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') {
      return;
    }
    if (this.phase !== 'playing' && (targetTag === 'BUTTON' || targetTag === 'A')) {
      return;
    }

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
    this.hasPointerSample = false;
    this.mouseEdgeTurn = 0;
    this.pendingThrowScreenPos = null;
    this.timer.reset();
  };

  private handlePointerLeave = (): void => {
    this.hasPointerSample = false;
    this.mouseEdgeTurn = 0;
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' || this.phase !== 'playing') return;
    this.unlockAudio();
    if (e.button === 0) {
      if (
        this.player.leftHandDucks + this.player.rightHandDucks > 0 &&
        this.player.carriedStoneId === null
      ) {
        this.pendingThrowScreenPos = { x: e.clientX, y: e.clientY };
        this.throwJustPressed = true;
      } else {
        this.handleTapWorld(e.clientX, e.clientY);
      }
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' || this.phase !== 'playing') return;

    let dx = 0;
    let dy = 0;
    if (document.pointerLockElement === this.renderer.domElement) {
      dx = e.movementX;
      dy = e.movementY;
    } else {
      if (!this.hasPointerSample) {
        this.hasPointerSample = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        return;
      }
      dx = e.clientX - this.lastPointerX;
      dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }

    dx = THREE.MathUtils.clamp(dx, -42, 42);
    dy = THREE.MathUtils.clamp(dy, -42, 42);

    if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) {
      this.lastMouseLookAt = this.elapsed;
    }

    this.cameraYaw = normalizeAngle(this.cameraYaw - dx * 0.0038);
    this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch + dy * 0.0026, 0.14, 0.72);

    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const nx = (e.clientX - rect.left) / rect.width;
      const ny = (e.clientY - rect.top) / rect.height;
      const inVerticalPlayBand = ny > 0.14 && ny < 0.88;
      if (!inVerticalPlayBand) {
        this.mouseEdgeTurn = 0;
      } else if (nx < 0.14) {
        this.mouseEdgeTurn = (0.14 - Math.max(0, nx)) / 0.14;
      } else if (nx > 0.86) {
        this.mouseEdgeTurn = -((Math.min(1, nx) - 0.86) / 0.14);
      } else {
        this.mouseEdgeTurn = 0;
      }
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.keysHeld.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchJumpHoldTimer = 0;
    this.gestureControls?.reset();
    this.hasPointerSample = false;
    this.mouseEdgeTurn = 0;
    this.pendingThrowScreenPos = null;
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
    dom.addEventListener('pointerleave', this.handlePointerLeave);
    window.addEventListener('pointermove', this.handlePointerMove);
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

    // Continuous effortless camera flow without holding any mouse button:
    // 1) Smooth edge-turn when cursor glides near left/right edges
    if (this.mouseEdgeTurn !== 0) {
      this.cameraYaw = normalizeAngle(this.cameraYaw + this.mouseEdgeTurn * 1.45 * dt);
    }

    // 2) Auto-follow behind character movement when mouse isn't actively turning
    const mouseIdle = this.elapsed - this.lastMouseLookAt > 0.45;
    if (mouseIdle && this.mouseEdgeTurn === 0 && rawMag > 0.08 && rawForward >= -0.15) {
      const followDiff = normalizeAngle(this.player.yaw - this.cameraYaw);
      const followSpeed = rawRight !== 0 ? 1.85 : 1.25;
      this.cameraYaw = normalizeAngle(
        this.cameraYaw + followDiff * (1 - Math.exp(-followSpeed * dt)),
      );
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

    // Handle Stone / Duck Pick Up & Place edge trigger
    if (this.interactJustPressed) {
      this.interactJustPressed = false;
      this.handleInteract();
    }

    // Handle Duck Grenade Throw edge trigger
    if (this.throwJustPressed) {
      this.throwJustPressed = false;
      this.handleThrowDuck();
    }

    // Step active flying duck projectiles + yellow glowing trail ribbons
    this.stepVisualProjectiles(dt);

    // Offline fallback simulation when running without WebSocket server
    if (!this.mpConnected) {
      this.stepOfflineSimulation(dt);
    }

    // Throttled multiplayer state broadcast (~20Hz + immediate on jump/land/carry state edge)
    this.netSyncTimer += dt;
    const edgeChanged =
      this.player.carriedStoneId !== this.lastSentCarryId ||
      this.player.grounded !== this.lastSentGrounded;
    if (this.mpConnected && (edgeChanged || this.netSyncTimer >= 0.05)) {
      this.netSyncTimer = 0;
      this.lastSentCarryId = this.player.carriedStoneId;
      this.lastSentGrounded = this.player.grounded;
      this.mpClient.sendPlayerUpdate({
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
        yaw: this.player.yaw,
        vx: this.player.vx,
        vy: this.player.vy,
        vz: this.player.vz,
        grounded: this.player.grounded,
        squashY: this.player.squashY,
        squashXZ: this.player.squashXZ,
      });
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
      // 1. Check tapped pond ducks first
      for (const d of this.ducks) {
        if (!d.active) continue;
        const dv = this.duckVisuals.get(d.id);
        if (dv) this.tapRaycastTargets.push(dv.hitMesh);
      }
      const duckHits = _raycaster.intersectObjects(this.tapRaycastTargets, false);
      if (duckHits.length > 0) {
        const hitObj = duckHits[0].object;
        for (const [id, dv] of this.duckVisuals) {
          if (dv.hitMesh === hitObj) {
            const candidate = findDuckGrabCandidate(this.player, this.ducks);
            if (candidate && candidate.id === id) {
              this.handleInteract();
              return true;
            }
          }
        }
      }

      // 2. Otherwise check tapped Red Cubes
      this.tapRaycastTargets.length = 0;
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
      // 1. Prioritize grabbing a pond duck when near pond and hand slots (<2 per hand) are free
      const duckCandidate = findDuckGrabCandidate(this.player, this.ducks);
      if (duckCandidate && canPlayerGrabDuck(this.player)) {
        if (this.player.leftHandDucks <= this.player.rightHandDucks && this.player.leftHandDucks < MAX_DUCKS_PER_HAND) {
          this.player.leftHandDucks += 1;
        } else if (this.player.rightHandDucks < MAX_DUCKS_PER_HAND) {
          this.player.rightHandDucks += 1;
        } else {
          this.player.leftHandDucks += 1;
        }
        duckCandidate.active = false;
        duckCandidate.respawnTimer = 7.5;
        this.boy.updateHeldDucks(this.player.leftHandDucks, this.player.rightHandDucks);
        this.applyServerDucks(this.ducks);
        if (this.mpConnected) {
          this.mpClient.sendGrabDuck(duckCandidate.id, this.player.x, this.player.y, this.player.z);
        }
        this.audio.playDuckSqueak();
        this.envAssets.spawnBurst(duckCandidate.x, duckCandidate.y + 0.25, duckCandidate.z, 0xffe46b, 6, 2.0);
        this.pushHudSnapshot(true);
        return;
      }

      // 2. Otherwise pick up Red Cube ONLY if both hands are completely free of ducks
      const candidate = findPickupCandidate(this.player, this.stones);
      if (!candidate) return;
      if (!canPlayerGrabRedCube(this.player)) {
        this.audio.playDuckBlock();
        this.pushHudSnapshot(true);
        return;
      }

      this.player.carriedStoneId = candidate.id;
      candidate.carriedBy = this.localPlayerId ?? 'local';
      candidate.discovered = true;
      const vis = this.envAssets.stoneVisuals.get(candidate.id);
      if (vis) {
        this.boy.carryAnchor.add(vis.group);
        vis.group.position.set(0, -STONE_SIZE * 0.45, 0);
        vis.group.rotation.set(0, 0, 0);
        vis.group.scale.setScalar(0.62);
        vis.highlightRing.visible = false;
      }

      if (this.mpConnected) {
        this.mpClient.sendPickupStone(candidate.id, this.player.x, this.player.y, this.player.z);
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
    carried.carriedBy = null;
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

    if (this.mpConnected) {
      this.mpClient.sendPlaceStone(carried.id, this.player.x, this.player.y, this.player.z, this.player.yaw);
    }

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

  private handleThrowDuck(): void {
    if (this.winnerName) return;
    if (this.player.carriedStoneId !== null) return;
    const total = this.player.leftHandDucks + this.player.rightHandDucks;
    if (total <= 0) return;

    let hand: 'left' | 'right' = 'left';
    if (this.player.leftHandDucks >= this.player.rightHandDucks && this.player.leftHandDucks > 0) {
      this.player.leftHandDucks -= 1;
      hand = 'left';
    } else if (this.player.rightHandDucks > 0) {
      this.player.rightHandDucks -= 1;
      hand = 'right';
    } else {
      this.player.leftHandDucks -= 1;
    }

    this.boy.updateHeldDucks(this.player.leftHandDucks, this.player.rightHandDucks);
    this.boy.triggerThrowAnim(hand);

    // Aim toward clicked cursor ray (or camera center when triggered from HUD/touch)
    const throwPos = this.pendingThrowScreenPos;
    this.pendingThrowScreenPos = null;
    if (throwPos) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        _tapNdc.set(
          ((throwPos.x - rect.left) / rect.width) * 2 - 1,
          -((throwPos.y - rect.top) / rect.height) * 2 + 1,
        );
        _raycaster.setFromCamera(_tapNdc, this.camera);
        _aimDir.copy(_raycaster.ray.direction);
      } else {
        this.camera.getWorldDirection(_aimDir);
      }
    } else {
      this.camera.getWorldDirection(_aimDir);
    }

    const flatYaw = Math.atan2(-_aimDir.x, -_aimDir.z);
    this.player.yaw = flatYaw;
    _aimDir.y = THREE.MathUtils.clamp(_aimDir.y + 0.18, -0.22, 0.72);
    _aimDir.normalize();

    this.audio.playDuckThrow();

    if (this.mpConnected) {
      this.mpClient.sendThrowDuck(
        _aimDir.x,
        _aimDir.y,
        _aimDir.z,
        this.player.x,
        this.player.y,
        this.player.z,
      );
    } else {
      const proj: DuckProjectile = {
        id: `local-proj-${Date.now()}-${Math.random()}`,
        ownerId: 'local',
        x: this.player.x + _aimDir.x * 0.45,
        y: this.player.y + 1.05,
        z: this.player.z + _aimDir.z * 0.45,
        vx: _aimDir.x * DUCK_THROW_SPEED,
        vy: _aimDir.y * DUCK_THROW_SPEED + DUCK_THROW_UP * 0.35,
        vz: _aimDir.z * DUCK_THROW_SPEED,
        age: 0,
      };
      this.spawnVisualProjectile(proj);
    }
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

    const camDamp = 1 - Math.exp(-11.5 * dt);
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

    // Smoothly interpolate & animate all remote multiplayer companions
    for (const remote of this.remotePlayers.values()) {
      const interp = 1 - Math.exp(-13 * safeDt);
      const prevRx = remote.x;
      const prevRz = remote.z;
      remote.x = THREE.MathUtils.lerp(remote.x, remote.snapshot.x, interp);
      remote.y = THREE.MathUtils.lerp(remote.y, remote.snapshot.y, interp);
      remote.z = THREE.MathUtils.lerp(remote.z, remote.snapshot.z, interp);

      const rYawDiff = normalizeAngle(remote.snapshot.yaw - remote.yaw);
      remote.yaw = normalizeAngle(remote.yaw + rYawDiff * interp);
      remote.turnRate = THREE.MathUtils.damp(remote.turnRate, rYawDiff / safeDt, 10, safeDt);

      const stepDist = Math.hypot(remote.x - prevRx, remote.z - prevRz);
      if (remote.snapshot.grounded) {
        remote.walkDistance += stepDist;
      }
      if (!remote.prevGrounded && remote.snapshot.grounded) {
        remote.justLandedTimer = 0.22;
      } else {
        remote.justLandedTimer = Math.max(0, remote.justLandedTimer - safeDt);
      }
      remote.prevGrounded = remote.snapshot.grounded;

      remote.rig.root.position.set(remote.x, remote.y, remote.z);
      remote.rig.root.rotation.y = remote.yaw;
      remote.rig.updateHeldDucks(remote.snapshot.leftHandDucks ?? 0, remote.snapshot.rightHandDucks ?? 0);
      remote.rig.updateAnimation({
        dt: safeDt,
        elapsed: this.elapsed,
        speed: Math.hypot(remote.snapshot.vx, remote.snapshot.vz),
        walkDistance: remote.walkDistance,
        grounded: remote.snapshot.grounded,
        carrying: remote.snapshot.carriedStoneId !== null,
        squashY: remote.snapshot.squashY,
        squashXZ: remote.snapshot.squashXZ,
        vy: remote.snapshot.vy,
        turnRate: remote.turnRate,
        justLanded: remote.justLandedTimer > 0,
        isNearCube: false,
        lookTargetPos: null,
      });

      const remoteGroundY = this.getShadowSupportY(remote.x, remote.z, remote.y, null);
      remote.shadow.update(remoteGroundY);
    }

    // Animate bobbing rubber ducks in ponds and highlight grab candidate
    const duckCandidate = this.phase === 'playing' ? findDuckGrabCandidate(this.player, this.ducks) : null;
    for (const d of this.ducks) {
      const dv = this.duckVisuals.get(d.id);
      if (!dv) continue;
      dv.group.visible = d.active;
      if (!d.active) continue;
      const bob = Math.sin(this.elapsed * 2.6 + d.x * 1.3 + d.z * 0.9) * 0.025;
      const tilt = Math.cos(this.elapsed * 2.1 + d.z) * 0.06;
      dv.group.position.set(d.x, d.y + bob, d.z);
      dv.group.rotation.set(tilt, d.yaw + Math.sin(this.elapsed * 0.9 + d.x) * 0.14, 0);
      const isDuckTarget = duckCandidate?.id === d.id;
      dv.ringMat.opacity = isDuckTarget ? 0.65 + Math.sin(this.elapsed * 5) * 0.2 : 0.0;
      dv.ring.scale.setScalar(isDuckTarget ? 1.0 + Math.sin(this.elapsed * 4) * 0.08 : 1.0);
    }

    // Highlight nearest pickupable stone, position stone meshes & update grounded stone shadows
    for (const s of this.stones) {
      const stoneShadow = this.stoneShadows.get(s.id);
      if (s.id === this.player.carriedStoneId || Boolean(s.carriedBy)) {
        if (stoneShadow) stoneShadow.mesh.visible = false;
        const vis = this.envAssets.stoneVisuals.get(s.id);
        if (vis && s.carriedBy && s.carriedBy !== this.localPlayerId) {
          vis.group.position.set(0, -STONE_SIZE * 0.45 + Math.sin(this.elapsed * 3) * 0.015, 0);
        }
        continue;
      }

      const vis = this.envAssets.stoneVisuals.get(s.id);
      if (!vis) continue;

      if (vis.group.parent !== this.scene) {
        this.scene.add(vis.group);
        vis.group.scale.setScalar(1);
        vis.highlightRing.visible = true;
      }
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

  private initDuckVisuals(): void {
    const ringGeo = new THREE.RingGeometry(0.24, 0.31, 20);
    ringGeo.rotateX(-Math.PI / 2);
    const hitGeo = new THREE.SphereGeometry(0.32, 10, 8);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    for (const d of this.ducks) {
      const group = new THREE.Group();
      const mesh = this.duckFactory.createDuckMesh(0.88);
      group.add(mesh);

      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.position.set(0, 0.16, 0);
      group.add(hitMesh);

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffe45e,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(0, 0.015, 0);
      group.add(ring);

      group.position.set(d.x, d.y, d.z);
      group.rotation.y = d.yaw;
      this.scene.add(group);
      this.duckVisuals.set(d.id, { group, hitMesh, ring, ringMat });
    }
  }

  private applyServerDucks(serverDucks: DuckEntity[]): void {
    this.ducks = serverDucks.map((d) => ({ ...d }));
    for (const d of this.ducks) {
      const dv = this.duckVisuals.get(d.id);
      if (dv) {
        dv.group.visible = d.active;
      }
    }
  }

  private spawnVisualProjectile(proj: DuckProjectile): void {
    if (this.projectiles.has(proj.id)) return;
    const mesh = this.duckFactory.createDuckMesh(0.74);
    mesh.position.set(proj.x, proj.y, proj.z);
    this.scene.add(mesh);

    const trail = new DuckYellowTrailEffect();
    this.scene.add(trail.mesh);

    this.projectiles.set(proj.id, {
      data: { ...proj },
      mesh,
      trail,
      spinRate: 10.5,
    });
  }

  private clearAllProjectiles(): void {
    for (const pv of this.projectiles.values()) {
      this.scene.remove(pv.mesh);
      this.scene.remove(pv.trail.mesh);
      pv.trail.dispose();
    }
    this.projectiles.clear();
  }

  private handleVisualProjectileImpact(
    id: string,
    hit: 'player' | 'stone' | 'building' | 'ground',
    x: number,
    y: number,
    z: number,
    targetPlayerId?: string,
  ): void {
    const pv = this.projectiles.get(id);
    if (pv) {
      this.scene.remove(pv.mesh);
      this.scene.remove(pv.trail.mesh);
      pv.trail.dispose();
      this.projectiles.delete(id);
    }

    if (hit === 'player') {
      const isLocal = targetPlayerId === this.localPlayerId || targetPlayerId === 'local';
      this.audio.playDuckHit(isLocal);
      this.trauma = Math.min(1, this.trauma + (isLocal ? 0.36 : 0.16));
      this.envAssets.spawnBurst(x, y, z, 0xffd84a, 14, 3.2);
    } else if (hit === 'stone' || hit === 'building') {
      this.audio.playDuckBlock();
      this.envAssets.spawnBurst(x, y, z, hit === 'stone' ? 0xf6b974 : 0xffe484, 8, 2.3);
    } else {
      this.envAssets.spawnBurst(x, y, z, 0xf7e188, 6, 1.8);
    }
  }

  private stepVisualProjectiles(dt: number): void {
    const actors: Array<{
      id: string;
      x: number;
      y: number;
      z: number;
      yaw: number;
      carriedStoneId: string | null;
    }> = [
      {
        id: this.localPlayerId ?? 'local',
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
        yaw: this.player.yaw,
        carriedStoneId: this.player.carriedStoneId,
      },
    ];
    for (const remote of this.remotePlayers.values()) {
      actors.push({
        id: remote.snapshot.id,
        x: remote.x,
        y: remote.y,
        z: remote.z,
        yaw: remote.yaw,
        carriedStoneId: remote.snapshot.carriedStoneId,
      });
    }

    for (const [id, pv] of this.projectiles) {
      const res = stepDuckProjectile(pv.data, dt, this.stones, actors, WORLD_COLLIDERS, POND_ZONES);
      pv.mesh.position.set(pv.data.x, pv.data.y, pv.data.z);
      pv.mesh.rotation.x += pv.spinRate * dt;
      pv.mesh.rotation.y += pv.spinRate * 0.65 * dt;
      _projWorldPos.set(pv.data.x, pv.data.y, pv.data.z);
      pv.trail.pushPoint(_projWorldPos, this.camera.position);

      if (res.impact) {
        if (!this.mpConnected) {
          if (res.impact.hit === 'player' && res.impact.targetPlayerId && !this.winnerName) {
            if (res.impact.targetPlayerId === 'local') {
              this.player.hp = Math.max(0, this.player.hp - 1);
              if (this.player.hp === 0 && this.offlineBot) {
                this.winnerName = this.offlineBot.name;
                this.offlineResetTimer = 3.5;
              }
            } else if (this.offlineBot && res.impact.targetPlayerId === this.offlineBot.id) {
              this.offlineBot.hp = Math.max(0, this.offlineBot.hp - 1);
              if (this.offlineBot.hp === 0) {
                this.winnerName = this.playerName;
                this.offlineResetTimer = 3.5;
                this.audio.playCairnCelebration();
              }
            }
          }
          this.handleVisualProjectileImpact(
            id,
            res.impact.hit,
            res.impact.x,
            res.impact.y,
            res.impact.z,
            res.impact.targetPlayerId,
          );
          this.pushHudSnapshot(true);
        } else {
          // Wait briefly for server authoritative impact, or clean up if aged out
          pv.mesh.visible = false;
        }
      } else if (pv.data.age > 5.0) {
        this.scene.remove(pv.mesh);
        this.scene.remove(pv.trail.mesh);
        pv.trail.dispose();
        this.projectiles.delete(id);
      }
    }
  }

  private ensureOfflineBotSynced(): void {
    if (this.roomMode !== 'ai') {
      if (this.offlineBot) {
        if (this.offlineBot.carriedStoneId) {
          const carried = this.stones.find((s) => s.id === this.offlineBot!.carriedStoneId);
          if (carried) {
            carried.carriedBy = null;
            const vis = this.envAssets.stoneVisuals.get(carried.id);
            if (vis) {
              this.scene.add(vis.group);
              vis.group.position.set(carried.x, carried.y, carried.z);
              vis.group.scale.setScalar(1);
              vis.highlightRing.visible = true;
            }
          }
        }
        this.removeRemotePlayer(this.offlineBot.id);
        this.offlineBot = null;
      }
      return;
    }

    const botChar: CharacterKind = this.characterKind === 'boy' ? 'girl' : 'boy';
    if (!this.offlineBot) {
      this.offlineBot = createBotAgentState(botChar, 'offline-bot');
      this.upsertRemotePlayer({
        id: this.offlineBot.id,
        name: this.offlineBot.name,
        character: this.offlineBot.character,
        x: this.offlineBot.x,
        y: this.offlineBot.y,
        z: this.offlineBot.z,
        yaw: this.offlineBot.yaw,
        vx: 0,
        vy: 0,
        vz: 0,
        grounded: true,
        carriedStoneId: null,
        squashY: 1,
        squashXZ: 1,
        hp: this.offlineBot.hp,
        leftHandDucks: 0,
        rightHandDucks: 0,
        isBot: true,
      });
    } else if (this.offlineBot.character !== botChar) {
      this.offlineBot.character = botChar;
      this.offlineBot.name = botChar === 'girl' ? 'Maya (Bot)' : 'Leo (Bot)';
    }
  }

  private stepOfflineSimulation(dt: number): void {
    if (this.winnerName) {
      this.offlineResetTimer -= dt;
      if (this.offlineResetTimer <= 0) {
        this.restartGame();
      }
      return;
    }

    // Duck respawn timers
    for (const d of this.ducks) {
      if (!d.active && (d.respawnTimer ?? 0) > 0) {
        d.respawnTimer = (d.respawnTimer ?? 0) - dt;
        if (d.respawnTimer <= 0) {
          d.respawnTimer = 0;
          d.active = true;
        }
      }
    }

    this.ensureOfflineBotSynced();
    const bot = this.offlineBot;
    if (!bot) return;

    stepBotAgent(
      bot,
      {
        id: 'local',
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
        vx: this.player.vx,
        vz: this.player.vz,
        hp: this.player.hp,
        totalDucks: this.player.leftHandDucks + this.player.rightHandDucks,
      },
      this.ducks,
      this.stones,
      dt,
      {
        onGrabDuck: (duck) => {
          if (!duck.active) return;
          if (bot.leftHandDucks <= bot.rightHandDucks && bot.leftHandDucks < MAX_DUCKS_PER_HAND) {
            bot.leftHandDucks += 1;
          } else if (bot.rightHandDucks < MAX_DUCKS_PER_HAND) {
            bot.rightHandDucks += 1;
          } else if (bot.leftHandDucks < MAX_DUCKS_PER_HAND) {
            bot.leftHandDucks += 1;
          } else {
            return;
          }
          duck.active = false;
          duck.respawnTimer = 7.5;
        },
        onThrowDuck: (dirX, dirY, dirZ) => {
          let hand: 'left' | 'right' = 'left';
          if (bot.leftHandDucks >= bot.rightHandDucks && bot.leftHandDucks > 0) {
            bot.leftHandDucks -= 1;
            hand = 'left';
          } else if (bot.rightHandDucks > 0) {
            bot.rightHandDucks -= 1;
            hand = 'right';
          } else {
            return;
          }
          const proj: DuckProjectile = {
            id: `bot-proj-${Date.now()}-${Math.random()}`,
            ownerId: bot.id,
            x: bot.x + dirX * 0.45,
            y: bot.y + 1.05,
            z: bot.z + dirZ * 0.45,
            vx: dirX * DUCK_THROW_SPEED,
            vy: dirY * DUCK_THROW_SPEED + DUCK_THROW_UP * 0.35,
            vz: dirZ * DUCK_THROW_SPEED,
            age: 0,
          };
          this.spawnVisualProjectile(proj);
          this.remotePlayers.get(bot.id)?.rig.triggerThrowAnim(hand);
          this.audio.playDuckThrow();
        },
        onPickupStone: (stone) => {
          if (stone.carriedBy || !canPlayerGrabRedCube(bot) || hasStoneOnTop(stone, this.stones, null)) return;
          stone.carriedBy = bot.id;
          stone.discovered = true;
          bot.carriedStoneId = stone.id;
          this.applySingleServerStone(stone);
        },
        onPlaceStone: (stoneId) => {
          const stone = this.stones.find((s) => s.id === stoneId);
          if (!stone || bot.carriedStoneId !== stone.id) return;
          const preview = computePlacementPreview(
            { x: bot.x, y: bot.y, z: bot.z, yaw: bot.yaw, carriedStoneId: stone.id },
            this.stones,
            WORLD_COLLIDERS,
            POND_ZONES,
          );
          if (preview.valid) {
            stone.x = preview.x;
            stone.y = preview.y;
            stone.z = preview.z;
            stone.yaw = preview.isStacking ? 0 : bot.yaw;
            stone.carriedBy = null;
            bot.carriedStoneId = null;
            this.applySingleServerStone(stone);
          }
        },
      },
    );

    this.upsertRemotePlayer({
      id: bot.id,
      name: bot.name,
      character: bot.character,
      x: bot.x,
      y: bot.y,
      z: bot.z,
      yaw: bot.yaw,
      vx: bot.vx,
      vy: bot.vy,
      vz: bot.vz,
      grounded: bot.grounded,
      carriedStoneId: bot.carriedStoneId,
      squashY: bot.squashY,
      squashXZ: bot.squashXZ,
      hp: bot.hp,
      leftHandDucks: bot.leftHandDucks,
      rightHandDucks: bot.rightHandDucks,
      isBot: true,
    });
  }

  private refreshRemoteNameplate(actor: RemotePlayerActor): void {
    const label = `${actor.snapshot.name} · ${actor.snapshot.hp} HP`;
    if (actor.lastNameplateLabel === label) return;
    actor.lastNameplateLabel = label;
    const img = actor.nameplateTex.image as HTMLCanvasElement | undefined;
    if (!img) return;
    const ctx = img.getContext('2d');
    if (!ctx) return;
    drawNameplateCanvas(ctx, img.width, img.height, label, actor.snapshot.character);
    actor.nameplateTex.needsUpdate = true;
  }

  private upsertRemotePlayer(snap: RemotePlayerSnapshot): void {
    const existing = this.remotePlayers.get(snap.id);
    if (existing) {
      const charChanged = existing.snapshot.character !== snap.character;
      const nameChanged = existing.snapshot.name !== snap.name;
      const hpChanged = existing.snapshot.hp !== snap.hp;
      existing.snapshot = snap;
      if (charChanged) {
        const carriedVis = snap.carriedStoneId ? this.envAssets.stoneVisuals.get(snap.carriedStoneId) : undefined;
        if (carriedVis && carriedVis.group.parent === existing.rig.carryAnchor) {
          this.scene.add(carriedVis.group);
        }

        existing.rig.root.remove(existing.nameplate);
        existing.nameplateTex.dispose();
        existing.nameplateMat.dispose();
        existing.shadow.dispose();
        this.scene.remove(existing.rig.root);
        existing.rig.dispose();

        const newRig = createCharacterRig(snap.character, this.duckFactory);
        newRig.root.position.set(existing.x, existing.y, existing.z);
        newRig.root.rotation.y = existing.yaw;
        const np = createNameplateSprite(snap.name, snap.character, snap.hp);
        newRig.root.add(np.sprite);
        this.scene.add(newRig.root);

        existing.rig = newRig;
        existing.shadow = this.contactShadowSystem.attachShadow(newRig.root, { radius: 1.08 });
        existing.nameplate = np.sprite;
        existing.nameplateTex = np.texture;
        existing.nameplateMat = np.material;
        existing.lastNameplateLabel = np.label;

        if (carriedVis) {
          newRig.carryAnchor.add(carriedVis.group);
          carriedVis.group.position.set(0, -STONE_SIZE * 0.45, 0);
          carriedVis.group.rotation.set(0, 0, 0);
          carriedVis.group.scale.setScalar(0.62);
        }
      } else if (nameChanged || hpChanged) {
        this.refreshRemoteNameplate(existing);
      }
      return;
    }

    const rig = createCharacterRig(snap.character, this.duckFactory);
    rig.root.position.set(snap.x, snap.y, snap.z);
    rig.root.rotation.y = snap.yaw;
    const np = createNameplateSprite(snap.name, snap.character, snap.hp);
    rig.root.add(np.sprite);
    this.scene.add(rig.root);
    const shadow = this.contactShadowSystem.attachShadow(rig.root, { radius: 1.08 });

    this.remotePlayers.set(snap.id, {
      snapshot: snap,
      rig,
      shadow,
      nameplate: np.sprite,
      nameplateTex: np.texture,
      nameplateMat: np.material,
      lastNameplateLabel: np.label,
      x: snap.x,
      y: snap.y,
      z: snap.z,
      yaw: snap.yaw,
      walkDistance: 0,
      turnRate: 0,
      justLandedTimer: 0,
      prevGrounded: snap.grounded,
    });
  }

  private removeRemotePlayer(playerId: string): void {
    const actor = this.remotePlayers.get(playerId);
    if (!actor) return;
    for (const s of this.stones) {
      if (s.carriedBy === playerId) {
        s.carriedBy = null;
        const vis = this.envAssets.stoneVisuals.get(s.id);
        if (vis && vis.group.parent !== this.scene) {
          this.scene.add(vis.group);
          vis.group.scale.setScalar(1);
          vis.highlightRing.visible = true;
        }
      }
    }
    actor.rig.root.remove(actor.nameplate);
    actor.nameplateTex.dispose();
    actor.nameplateMat.dispose();
    actor.shadow.dispose();
    this.scene.remove(actor.rig.root);
    actor.rig.dispose();
    this.remotePlayers.delete(playerId);
  }

  private clearRemotePlayers(): void {
    for (const id of [...this.remotePlayers.keys()]) {
      this.removeRemotePlayer(id);
    }
  }

  private applyServerStones(serverStones: StoneEntity[]): void {
    for (const srv of serverStones) {
      this.applySingleServerStone(srv);
    }
  }

  private applySingleServerStone(srv: StoneEntity): void {
    let local = this.stones.find((s) => s.id === srv.id);
    if (!local) {
      local = { ...srv };
      this.stones.push(local);
    } else {
      local.x = srv.x;
      local.y = srv.y;
      local.z = srv.z;
      local.yaw = srv.yaw;
      local.discovered = srv.discovered;
      local.carriedBy = srv.carriedBy ?? null;
    }

    const vis = this.envAssets.stoneVisuals.get(local.id);
    if (!vis) return;

    if (local.carriedBy && local.carriedBy === this.localPlayerId) {
      this.player.carriedStoneId = local.id;
      if (vis.group.parent !== this.boy.carryAnchor) {
        this.boy.carryAnchor.add(vis.group);
        vis.group.position.set(0, -STONE_SIZE * 0.45, 0);
        vis.group.rotation.set(0, 0, 0);
        vis.group.scale.setScalar(0.62);
        vis.highlightRing.visible = false;
      }
    } else if (local.carriedBy) {
      if (this.player.carriedStoneId === local.id) {
        this.player.carriedStoneId = null;
      }
      const carrier = this.remotePlayers.get(local.carriedBy);
      if (carrier && vis.group.parent !== carrier.rig.carryAnchor) {
        carrier.rig.carryAnchor.add(vis.group);
        vis.group.position.set(0, -STONE_SIZE * 0.45, 0);
        vis.group.rotation.set(0, 0, 0);
        vis.group.scale.setScalar(0.62);
        vis.highlightRing.visible = false;
      }
    } else {
      if (this.player.carriedStoneId === local.id) {
        this.player.carriedStoneId = null;
      }
      if (vis.group.parent !== this.scene) {
        this.scene.add(vis.group);
        vis.group.scale.setScalar(1);
        vis.highlightRing.visible = true;
      }
      vis.group.position.set(local.x, local.y, local.z);
      vis.group.rotation.set(0, local.yaw, 0);
    }
    this.sunLight.shadow.needsUpdate = true;
  }

  private pushHudSnapshot(force: boolean): void {
    const pickupCandidate = this.phase === 'playing' ? findPickupCandidate(this.player, this.stones) : null;
    const duckCandidate = this.phase === 'playing' ? findDuckGrabCandidate(this.player, this.ducks) : null;
    const placementPreview =
      this.phase === 'playing' && this.player.carriedStoneId !== null
        ? computePlacementPreview(this.player, this.stones)
        : null;

    const interactHint = deriveInteractHint(
      this.player,
      pickupCandidate,
      placementPreview,
      duckCandidate,
    );
    const metrics = computeStackMetrics(this.stones, this.player.carriedStoneId);
    const remoteList = Array.from(this.remotePlayers.values()).map((r) => ({
      id: r.snapshot.id,
      name: r.snapshot.name,
      character: r.snapshot.character,
      hp: r.snapshot.hp ?? MAX_HP,
      isBot: Boolean(r.snapshot.isBot),
    }));

    const primaryOpponent = remoteList[0] ?? null;
    const ducksInPonds = this.ducks.reduce((acc, d) => acc + (d.active ? 1 : 0), 0);

    const key = [
      this.phase,
      metrics.stonesFound,
      metrics.tallestStack,
      this.player.carriedStoneId ? 1 : 0,
      this.player.standingOnStoneId ? 1 : 0,
      this.audio.isMuted() ? 1 : 0,
      interactHint.mode,
      interactHint.label,
      this.characterKind,
      this.playerName,
      this.roomCode,
      this.roomMode,
      this.mpConnected ? 1 : 0,
      this.player.hp,
      this.player.leftHandDucks,
      this.player.rightHandDucks,
      this.winnerName ?? '',
      ducksInPonds,
      remoteList.map((r) => `${r.id}:${r.name}:${r.character}:${r.hp}`).join(','),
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
      character: this.characterKind,
      playerName: this.playerName,
      roomCode: this.roomCode,
      roomMode: this.roomMode,
      playerCount: 1 + remoteList.length,
      connected: this.mpConnected,
      remotePlayers: remoteList,
      hp: this.player.hp,
      maxHp: MAX_HP,
      leftHandDucks: this.player.leftHandDucks,
      rightHandDucks: this.player.rightHandDucks,
      opponentHp: primaryOpponent ? primaryOpponent.hp : null,
      opponentName: primaryOpponent ? primaryOpponent.name : null,
      opponentIsBot: Boolean(primaryOpponent?.isBot),
      winnerName: this.winnerName,
      ducksInPonds,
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
    dom.removeEventListener('pointerleave', this.handlePointerLeave);
    window.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.gestureControls?.destroy();
    this.gestureControls = null;

    this.mpClient.dispose();
    this.clearRemotePlayers();
    this.clearAllProjectiles();
    for (const dv of this.duckVisuals.values()) {
      this.scene.remove(dv.group);
      dv.ring.geometry.dispose();
      dv.ringMat.dispose();
      dv.hitMesh.geometry.dispose();
      (dv.hitMesh.material as THREE.Material).dispose();
    }
    this.duckVisuals.clear();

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
    this.duckFactory.dispose();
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
      if (s.id === excludeStoneId || s.id === this.player.carriedStoneId || Boolean(s.carriedBy)) continue;
      const topY = s.y + STONE_SIZE;
      if (topY <= currentY + 0.14 && Math.abs(x - s.x) <= half && Math.abs(z - s.z) <= half) {
        if (topY > floorY) floorY = topY;
      }
    }
    return floorY;
  }
}
