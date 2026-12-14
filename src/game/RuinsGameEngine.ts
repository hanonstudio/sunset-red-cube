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
import {
  normalizeFourCharCode,
  PeerMultiplayerClient,
  type PeerMessage,
} from './peerMultiplayer';
import { createOudMusicianNpc, type OudMusicianNpc } from './oudMusician';
import {
  createContactShadowSystem,
  type AttachedContactShadow,
  type ContactShadowSystem,
} from './shaders';
import { createEvilLobsterRig, type EvilLobsterRig } from './lobsterCharacter';
import {
  createInitialLobsterBoss,
  canPlayerGrabDuck,
  canPlayerGrabRedCube,
  computePlacementPreview,
  computeStackMetrics,
  type ConeTargetCandidate,
  deriveInteractHint,
  DUCK_GRAVITY,
  DUCK_THROW_SPEED,
  DUCK_THROW_UP,
  findConeTargetOpponent,
  findDuckGrabCandidate,
  findPickupCandidate,
  getEnvironmentFloorAt,
  GREEN_WATER_SPEED,
  hasStoneOnTop,
  LOBSTER_BOSS_ID,
  LOBSTER_HEIGHT,
  LOBSTER_HIT_RADIUS,
  MAX_DUCKS_PER_HAND,
  MAX_HP,
  MAX_LOBSTER_HP,
  normalizeAngle,
  stepDuckProjectile,
  stepGreenWaterProjectile,
  stepLobsterBoss,
  stepPlayerPhysics,
} from './rules';
import { buildRuinsEnvironment, type RuinsSceneAssets } from './ruinsEnvironment';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import type {
  CharacterKind,
  DuckEntity,
  DuckProjectile,
  GamePhase,
  GreenWaterProjectile,
  HudSnapshot,
  LobsterBossState,
  PeerConnectionStatus,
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
  TEAMMATE_SPAWN,
  WATERFALL_SOURCE,
  WORLD_COLLIDERS,
} from './worldLayout';

const _camTarget = new THREE.Vector3();
const _camHeadOrigin = new THREE.Vector3();
const _camShoulderDesired = new THREE.Vector3();
const _camPivot = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _camRayDir = new THREE.Vector3();
const _camEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _playerVec = new THREE.Vector3();
const _stoneWorldPos = new THREE.Vector3();
const _lookTargetPos = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _tapNdc = new THREE.Vector2();
const _camRight = new THREE.Vector3();
const _spatialOffset = new THREE.Vector3();
const _projWorldPos = new THREE.Vector3();
const _aimDir = new THREE.Vector3();
const _aimTarget = new THREE.Vector3();
const _camFwdVec = new THREE.Vector3();

const MIN_CAM_PITCH = THREE.MathUtils.degToRad(-60);
const MAX_CAM_PITCH = THREE.MathUtils.degToRad(75);
const SHOULDER_RIGHT_OFFSET = 0.95;
const SHOULDER_PIVOT_HEIGHT = 1.58;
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

interface ImpactBounceVisual {
  mesh: THREE.Group;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  duration: number;
  spinX: number;
  spinZ: number;
}

interface GreenWaterVisual {
  data: GreenWaterProjectile;
  mesh: THREE.Group;
  trail: DuckYellowTrailEffect;
}

type NameplateStyle = CharacterKind | 'lobster';

interface RemotePlayerActor {
  snapshot: RemotePlayerSnapshot;
  rig: BoyCharacterRig;
  shadow: AttachedContactShadow;
  targetRing: THREE.Mesh;
  targetRingMat: THREE.MeshBasicMaterial;
  highlightAmount: number;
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

const GUEST_SPAWN = TEAMMATE_SPAWN;

function sanitizeRoomInput(raw: string): string {
  const cleaned = normalizeFourCharCode(raw);
  return cleaned || 'ABCD';
}

function fixedCharacterName(character: CharacterKind): string {
  return character === 'girl' ? 'Girl' : 'Boy';
}

function createNameplateSprite(name: string, style: NameplateStyle, hp = MAX_HP): {
  sprite: THREE.Sprite;
  texture: THREE.CanvasTexture;
  material: THREE.SpriteMaterial;
  label: string;
} {
  const label = `${name} · ${hp} HP`;
  const canvas = document.createElement('canvas');
  canvas.width = 340;
  canvas.height = 68;
  const ctx = canvas.getContext('2d')!;
  drawNameplateCanvas(ctx, canvas.width, canvas.height, label, style);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.position.set(0, style === 'lobster' ? 1.92 : 1.72, 0);
  sprite.scale.set(style === 'lobster' ? 1.78 : 1.5, 0.34, 1);
  return { sprite, texture, material, label };
}

function drawNameplateCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  label: string,
  style: NameplateStyle,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.font = 'bold 23px "Plus Jakarta Sans", system-ui, sans-serif';
  const textWidth = Math.min(300, Math.ceil(ctx.measureText(label).width));
  const boxW = Math.max(96, textWidth + 30);
  const boxH = 42;
  const boxX = (width - boxW) * 0.5;
  const boxY = (height - boxH) * 0.5;

  ctx.fillStyle =
    style === 'lobster'
      ? 'rgba(255, 236, 224, 0.96)'
      : style === 'girl'
        ? 'rgba(255, 245, 224, 0.94)'
        : 'rgba(247, 238, 220, 0.94)';
  ctx.strokeStyle = style === 'lobster' ? '#9e2318' : style === 'girl' ? '#c96525' : '#3a495e';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = style === 'lobster' ? '#6e1c16' : '#253244';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, width * 0.5, height * 0.5 + 1, 290);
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
  private impactBounces: ImpactBounceVisual[] = [];
  private greenWaterProjectiles = new Map<string, GreenWaterVisual>();
  private greenWaterCoreGeo: THREE.SphereGeometry;
  private greenWaterHaloGeo: THREE.SphereGeometry;
  private greenWaterMat: THREE.MeshStandardMaterial;
  private greenWaterHaloMat: THREE.MeshBasicMaterial;
  private lobsterState: LobsterBossState = createInitialLobsterBoss();
  private lobsterRig: EvilLobsterRig;
  private lobsterShadow: AttachedContactShadow;
  private lobsterTargetRing: THREE.Mesh;
  private lobsterTargetRingMat: THREE.MeshBasicMaterial;
  private lobsterHighlightAmount = 0;
  private lobsterNameplate: THREE.Sprite;
  private lobsterNameplateTex: THREE.CanvasTexture;
  private lobsterNameplateMat: THREE.SpriteMaterial;
  private lastLobsterLabel = '';
  private lobsterHitFlashTimer = 0;
  private lobsterEmergeBubbleTimer = 0;
  private lobsterNetSyncAccum = 0;
  private lobsterDefeats = 0;
  private lockedTargetId: string | null = null;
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
  private playerName = 'Boy';
  private roomCode = '';
  private roomMode: RoomMode = 'ai';
  private localPlayerId: string = 'local';
  private mpConnected = false;
  private peerClient: PeerMultiplayerClient;
  private peerStatus: PeerConnectionStatus = 'idle';
  private peerError: string | null = null;
  private peerRole: 'host' | 'guest' | null = null;
  private localScore = 0;
  private opponentScore = 0;
  private remotePlayers = new Map<string, RemotePlayerActor>();
  private netSyncTimer = 0;
  private lastSentCarryId: string | null = null;
  private lastSentGrounded = true;
  private lastSentLeftDucks = 0;
  private lastSentRightDucks = 0;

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
  private wasPointerLocked = false;
  private lastPointerLockExitAt = 0;

  private cameraYaw = 0;
  private cameraPitch = -0.18;
  private cameraDistance = 5.2;
  private camFov = 56;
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
    this.camera.rotation.order = 'YXZ';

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
      this.playerName = 'Girl';
    }
    const urlPeer = params.get('peer');
    if (urlPeer) {
      this.roomCode = sanitizeRoomInput(urlPeer);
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
      './assets/aistudio/Oud_Adventure_2026-12-10T151242_c359f66f.mp3',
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

    // Evil Lobster Kid unplayable boss (emerges from pond & shoots green water)
    this.lobsterRig = createEvilLobsterRig();
    this.lobsterRig.root.position.set(this.lobsterState.x, this.lobsterState.y, this.lobsterState.z);
    this.lobsterRig.root.rotation.y = this.lobsterState.yaw;
    this.lobsterRig.root.visible = false;
    const lobsterNp = createNameplateSprite(this.lobsterState.name, 'lobster', this.lobsterState.hp);
    this.lobsterNameplate = lobsterNp.sprite;
    this.lobsterNameplateTex = lobsterNp.texture;
    this.lobsterNameplateMat = lobsterNp.material;
    this.lastLobsterLabel = lobsterNp.label;
    this.lobsterRig.root.add(this.lobsterNameplate);

    const lobsterRingGeo = new THREE.RingGeometry(0.56, 0.69, 28);
    lobsterRingGeo.rotateX(-Math.PI / 2);
    this.lobsterTargetRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd84d,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.lobsterTargetRing = new THREE.Mesh(lobsterRingGeo, this.lobsterTargetRingMat);
    this.lobsterTargetRing.position.set(0, 0.25, 0);
    this.lobsterTargetRing.visible = false;
    this.lobsterRig.root.add(this.lobsterTargetRing);

    this.scene.add(this.lobsterRig.root);
    this.lobsterShadow = this.contactShadowSystem.attachShadow(this.lobsterRig.root, { radius: 1.25 });
    this.lobsterShadow.mesh.visible = false;

    this.greenWaterCoreGeo = new THREE.SphereGeometry(0.16, 12, 10);
    this.greenWaterHaloGeo = new THREE.SphereGeometry(0.24, 10, 8);
    this.greenWaterMat = new THREE.MeshStandardMaterial({
      color: 0x3ef068,
      emissive: 0x1fc445,
      emissiveIntensity: 0.72,
      roughness: 0.18,
      metalness: 0.04,
      transparent: true,
      opacity: 0.92,
    });
    this.greenWaterHaloMat = new THREE.MeshBasicMaterial({
      color: 0x9bff73,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });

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

    // Seed AI opponent only when starting directly in AI mode (e.g., ?autostart=1)
    if (this.roomMode === 'ai') {
      this.ensureOfflineBotSynced();
    }

    this.peerClient = new PeerMultiplayerClient({
      onStatusChange: (status, roomCode, error, role) => {
        this.peerStatus = status;
        if (roomCode) this.roomCode = roomCode;
        this.peerError = error;
        this.peerRole = role;
        this.mpConnected = status === 'connected';
        this.pushHudSnapshot(true);
      },
      onGuestConnected: (_guestPeerId, guestName, guestCharacter) => {
        if (this.peerRole !== 'host') return;
        this.roomMode = 'multiplayer';
        this.localPlayerId = 'peer-host';
        this.ensureOfflineBotSynced();
        this.resetArenaState(true);

        const guestSnap: RemotePlayerSnapshot = {
          id: 'peer-guest',
          name: fixedCharacterName(guestCharacter),
          character: guestCharacter,
          x: GUEST_SPAWN.x,
          y: GUEST_SPAWN.y,
          z: GUEST_SPAWN.z,
          yaw: GUEST_SPAWN.yaw,
          vx: 0,
          vy: 0,
          vz: 0,
          grounded: true,
          carriedStoneId: null,
          squashY: 1,
          squashXZ: 1,
          hp: MAX_HP,
          leftHandDucks: 0,
          rightHandDucks: 0,
        };
        this.clearRemotePlayers();
        this.upsertRemotePlayer(guestSnap);

        const hostSnap = this.buildLocalNetworkSnapshot();
        this.peerClient.send({
          type: 'p2p:init',
          roomCode: this.roomCode,
          hostId: 'peer-host',
          guestId: 'peer-guest',
          guestSpawn: GUEST_SPAWN,
          stones: this.stones.map((s) => ({ ...s })),
          ducks: this.ducks.map((d) => ({ ...d })),
          hostSnapshot: hostSnap,
          lobster: { ...this.lobsterState },
          hostScore: this.localScore,
          guestScore: this.opponentScore,
          winnerName: null,
        });

        this.enterPlayingMatch(PLAYER_SPAWN.yaw);
      },
      onMessage: (msg) => {
        this.handlePeerMessage(msg);
      },
      onDisconnect: () => {
        this.mpConnected = false;
        this.clearRemotePlayers();
        this.clearAllProjectiles();
        this.pushHudSnapshot(true);
      },
    });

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
        this.cameraYaw = normalizeAngle(this.cameraYaw - dx * 0.0052);
        this.cameraPitch = THREE.MathUtils.clamp(
          this.cameraPitch - dy * 0.0038,
          MIN_CAM_PITCH,
          MAX_CAM_PITCH,
        );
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

  private requestCanvasPointerLock(): void {
    const dom = this.renderer.domElement;
    if (document.pointerLockElement === dom) return;
    if (typeof dom.requestPointerLock !== 'function') return;
    try {
      const maybePromise = dom.requestPointerLock() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {
      // Ignore pointer lock rejection in restricted/headless contexts
    }
  }

  private exitCanvasPointerLock(): void {
    this.wasPointerLocked = false;
    if (document.pointerLockElement === this.renderer.domElement) {
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore if already unlocked
      }
    }
  }

  private handlePointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (locked) {
      this.wasPointerLocked = true;
      this.hasPointerSample = false;
      return;
    }

    if (this.wasPointerLocked) {
      this.wasPointerLocked = false;
      this.lastPointerLockExitAt = performance.now();
      if (this.phase === 'playing') {
        this.pauseGame();
      }
    }
  };

  private computeShoulderCameraGoal(pitch: number, yaw: number, dist: number): void {
    _camHeadOrigin.set(this.player.x, this.player.y + SHOULDER_PIVOT_HEIGHT, this.player.z);
    _camRight.set(Math.cos(yaw), 0, -Math.sin(yaw));
    _camShoulderDesired.copy(_camHeadOrigin).addScaledVector(_camRight, SHOULDER_RIGHT_OFFSET);

    // Prevent shoulder pivot from clipping sideways into pillars/walls
    _camPivot.copy(_camShoulderDesired);
    _raycaster.set(_camHeadOrigin, _camRight);
    _raycaster.near = 0.02;
    _raycaster.far = SHOULDER_RIGHT_OFFSET;
    const lateralHits = _raycaster.intersectObjects(this.envAssets.environmentCollidersForCamera, true);
    if (lateralHits.length > 0 && lateralHits[0].distance < SHOULDER_RIGHT_OFFSET) {
      const safeRight = Math.max(0.12, lateralHits[0].distance - 0.22);
      _camPivot.copy(_camHeadOrigin).addScaledVector(_camRight, safeRight);
    }

    _camEuler.set(pitch, yaw, 0, 'YXZ');
    _camRayDir.set(0, 0, -1).applyEuler(_camEuler); // camera look forward

    // Position camera behind shoulder pivot along -forward
    _camDesired.copy(_camPivot).addScaledVector(_camRayDir, -dist);

    // Spring-arm wall pull-in raycast from shoulder pivot back toward camera
    const backDirX = -_camRayDir.x;
    const backDirY = -_camRayDir.y;
    const backDirZ = -_camRayDir.z;
    _camTarget.set(backDirX, backDirY, backDirZ);
    _raycaster.set(_camPivot, _camTarget);
    _raycaster.near = 0.05;
    _raycaster.far = dist;
    const backHits = _raycaster.intersectObjects(this.envAssets.environmentCollidersForCamera, true);
    if (backHits.length > 0 && backHits[0].distance < dist) {
      const pullDist = Math.max(0.75, backHits[0].distance - 0.26);
      _camDesired.copy(_camPivot).addScaledVector(_camTarget, pullDist);
    }

    // Clamp camera above courtyard floor / water so looking up (+pitch) never clips beneath the ground
    const envFloor = getEnvironmentFloorAt(
      _camDesired.x,
      _camDesired.z,
      _camDesired.y + 1.2,
      WORLD_COLLIDERS,
      POND_ZONES,
    );
    const minCamY = envFloor.y + 0.32;
    if (_camDesired.y < minCamY) {
      if (_camPivot.y > _camDesired.y + 0.01) {
        const t = THREE.MathUtils.clamp(
          (_camPivot.y - minCamY) / (_camPivot.y - _camDesired.y),
          0.18,
          1,
        );
        _camDesired.lerpVectors(_camPivot, _camDesired, t);
      }
      _camDesired.y = Math.max(minCamY, _camDesired.y);
    }
  }

  private buildLocalNetworkSnapshot(): RemotePlayerSnapshot {
    return {
      id: this.localPlayerId,
      name: this.playerName,
      character: this.characterKind,
      x: this.player.x,
      y: this.player.y,
      z: this.player.z,
      yaw: this.player.yaw,
      vx: this.player.vx,
      vy: this.player.vy,
      vz: this.player.vz,
      grounded: this.player.grounded,
      carriedStoneId: this.player.carriedStoneId,
      squashY: this.player.squashY,
      squashXZ: this.player.squashXZ,
      hp: this.player.hp,
      leftHandDucks: this.player.leftHandDucks,
      rightHandDucks: this.player.rightHandDucks,
    };
  }

  private handlePeerMessage(msg: PeerMessage): void {
    switch (msg.type) {
      case 'p2p:init': {
        this.roomMode = 'multiplayer';
        this.roomCode = msg.roomCode;
        this.localPlayerId = msg.guestId;
        this.winnerName = msg.winnerName;
        this.localScore = msg.guestScore;
        this.opponentScore = msg.hostScore;
        this.offlineBot = null;
        this.clearRemotePlayers();
        this.clearAllProjectiles();

        this.player = this.createInitialPlayer();
        this.player.x = msg.guestSpawn.x;
        this.player.y = msg.guestSpawn.y;
        this.player.z = msg.guestSpawn.z;
        this.player.yaw = msg.guestSpawn.yaw;
        this.boy.updateHeldDucks(0, 0);

        this.applyServerStones(msg.stones);
        this.applyServerDucks(msg.ducks);
        if (msg.lobster) {
          this.applyServerLobster(msg.lobster);
        }
        this.upsertRemotePlayer(msg.hostSnapshot);
        this.enterPlayingMatch(msg.guestSpawn.yaw);
        break;
      }
      case 'p2p:player_state': {
        if (msg.player.id === this.localPlayerId) return;
        const prev = this.remotePlayers.get(msg.player.id);
        // Guest preserves Host's authoritative HP for opponent; Host preserves its own authoritative HP tracking for Guest
        const nextSnap: RemotePlayerSnapshot =
          this.peerRole === 'host' && prev
            ? { ...msg.player, hp: prev.snapshot.hp }
            : msg.player;
        this.upsertRemotePlayer(nextSnap);
        this.pushHudSnapshot(false);
        break;
      }
      case 'p2p:lobster_state': {
        if (this.peerRole !== 'guest') return;
        this.applyServerLobster(msg.lobster);
        this.pushHudSnapshot(false);
        break;
      }
      case 'p2p:green_water_spawned': {
        this.spawnGreenWaterProjectile(msg.projectile);
        this.lobsterRig.triggerShootAnim();
        this.audio.playGreenWaterShoot();
        break;
      }
      case 'p2p:green_water_impact': {
        this.handleGreenWaterImpact(msg.id, msg.hit, msg.x, msg.y, msg.z, msg.targetPlayerId);
        if (this.peerRole === 'guest') {
          this.player.hp = msg.guestHp;
          this.localScore = msg.guestScore;
          this.opponentScore = msg.hostScore;
          const hostActor = this.remotePlayers.get('peer-host');
          if (hostActor) {
            hostActor.snapshot.hp = msg.hostHp;
            this.refreshRemoteNameplate(hostActor);
          }
          if (msg.winnerName && !this.winnerName) {
            this.winnerName = msg.winnerName;
          }
        }
        this.pushHudSnapshot(true);
        break;
      }
      case 'p2p:duck_grab': {
        if (this.peerRole !== 'host') return;
        const duck = this.ducks.find((d) => d.id === msg.duckId);
        if (duck && duck.active) {
          duck.active = false;
          duck.respawnTimer = 7.5;
          this.applyServerDucks(this.ducks);
          this.peerClient.send({ type: 'p2p:ducks_sync', ducks: this.ducks });
          this.pushHudSnapshot(false);
        }
        break;
      }
      case 'p2p:ducks_sync': {
        this.applyServerDucks(msg.ducks);
        this.pushHudSnapshot(false);
        break;
      }
      case 'p2p:duck_throw': {
        if (this.peerRole !== 'host') return;
        this.spawnVisualProjectile(msg.projectile);
        const remote = this.remotePlayers.get(msg.projectile.ownerId);
        remote?.rig.triggerThrowAnim(msg.hand);
        this.audio.playDuckThrow();
        break;
      }
      case 'p2p:projectile_spawned': {
        this.spawnVisualProjectile(msg.projectile);
        if (msg.throwerId !== this.localPlayerId) {
          const remote = this.remotePlayers.get(msg.throwerId);
          remote?.rig.triggerThrowAnim(msg.hand);
          this.audio.playDuckThrow();
        }
        break;
      }
      case 'p2p:projectile_impact': {
        this.handleVisualProjectileImpact(msg.id, msg.hit, msg.x, msg.y, msg.z, msg.targetPlayerId);
        if (msg.targetPlayerId === LOBSTER_BOSS_ID) {
          this.lobsterHitFlashTimer = 0.28;
        }
        if (this.peerRole === 'guest') {
          this.player.hp = msg.guestHp;
          this.localScore = msg.guestScore;
          this.opponentScore = msg.hostScore;
          const hostActor = this.remotePlayers.get('peer-host');
          if (hostActor) {
            hostActor.snapshot.hp = msg.hostHp;
            this.refreshRemoteNameplate(hostActor);
          }
          if (typeof msg.lobsterHp === 'number') {
            this.lobsterState.hp = msg.lobsterHp;
          }
          if (msg.lobsterPhase) {
            if (msg.lobsterPhase === 'defeated' && this.lobsterState.phase !== 'defeated') {
              this.audio.playCairnCelebration();
              this.envAssets.spawnBurst(this.lobsterState.x, 0.45, this.lobsterState.z, 0xdcf7fc, 14, 3.6);
              this.envAssets.spawnBurst(this.lobsterState.x, 0.75, this.lobsterState.z, 0xffd24a, 10, 3.0);
            }
            this.lobsterState.phase = msg.lobsterPhase;
          }
          if (typeof msg.lobsterDefeats === 'number') {
            this.lobsterDefeats = msg.lobsterDefeats;
          }
          this.refreshLobsterNameplate();
          if (msg.winnerName && !this.winnerName) {
            this.winnerName = msg.winnerName;
            if (msg.winnerName === 'Team Victory') {
              this.audio.playCairnCelebration();
            }
          }
        }
        this.pushHudSnapshot(true);
        break;
      }
      case 'p2p:stone_pickup':
      case 'p2p:stone_place':
      case 'p2p:stone_updated': {
        const stone = msg.type === 'p2p:stone_pickup'
          ? this.stones.find((s) => s.id === msg.stoneId)
          : msg.stone;
        if (stone) {
          if (msg.type === 'p2p:stone_pickup') {
            stone.carriedBy = msg.playerId;
            stone.discovered = true;
            this.applySingleServerStone(stone);
          } else {
            this.applySingleServerStone(stone);
          }
          this.pushHudSnapshot(true);
        }
        break;
      }
      case 'p2p:stones_reset': {
        this.applyServerStones(msg.stones);
        this.prevTallestStack = 1;
        this.cairnNotified = false;
        this.pushHudSnapshot(true);
        break;
      }
      case 'p2p:round_reset': {
        this.winnerName = null;
        this.offlineResetTimer = 0;
        this.clearAllProjectiles();
        this.player = {
          ...this.createInitialPlayer(),
          x: GUEST_SPAWN.x,
          y: GUEST_SPAWN.y,
          z: GUEST_SPAWN.z,
          yaw: GUEST_SPAWN.yaw,
        };
        this.localScore = msg.guestScore;
        this.opponentScore = msg.hostScore;
        this.boy.updateHeldDucks(0, 0);
        this.applyServerStones(msg.stones);
        this.applyServerDucks(msg.ducks);
        if (msg.lobster) {
          this.applyServerLobster(msg.lobster);
        }
        for (const remote of this.remotePlayers.values()) {
          remote.snapshot.hp = MAX_HP;
          remote.snapshot.leftHandDucks = 0;
          remote.snapshot.rightHandDucks = 0;
          remote.snapshot.carriedStoneId = null;
          this.refreshRemoteNameplate(remote);
        }
        this.pushHudSnapshot(true);
        break;
      }
    }
  }

  private resetArenaState(clearScores: boolean): void {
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
    this.lobsterState = createInitialLobsterBoss();
    this.lobsterHitFlashTimer = 0;
    this.lobsterEmergeBubbleTimer = 0;
    this.lobsterHighlightAmount = 0;
    this.lobsterNetSyncAccum = 0;
    this.refreshLobsterNameplate();
    this.player = this.createInitialPlayer();
    this.boy.updateHeldDucks(0, 0);
    this.prevTallestStack = 1;
    this.cairnNotified = false;
    if (clearScores) {
      this.localScore = 0;
      this.opponentScore = 0;
      this.lobsterDefeats = 0;
    }
    this.sunLight.shadow.needsUpdate = true;
  }

  private enterPlayingMatch(initialCamYaw: number): void {
    this.unlockAudio();
    this.audio.setPaused(false);
    this.keysHeld.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.gestureControls?.reset();
    this.jumpJustPressed = false;
    this.touchJumpHoldTimer = 0;
    this.interactJustPressed = false;
    this.throwJustPressed = false;
    this.hasPointerSample = false;
    this.timer.reset();

    this.phase = 'playing';
    this.cameraYaw = initialCamYaw;
    this.cameraPitch = -0.18;
    this.cameraDistance = 5.2;
    this.camFov = 56;
    this.camera.fov = this.camFov;
    this.camera.updateProjectionMatrix();
    this.computeShoulderCameraGoal(this.cameraPitch, this.cameraYaw, this.cameraDistance);
    this.camera.position.copy(_camDesired);
    this.camera.quaternion.setFromEuler(_camEuler);

    this.syncListenerMasterVolume();
    this.requestCanvasPointerLock();
    this.onStateChange('playing');
    this.pushHudSnapshot(true);
  }

  private snapCameraForPhase(): void {
    this.camera.rotation.order = 'YXZ';
    if (this.phase === 'title') {
      this.camFov = 56;
      this.camera.fov = 56;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(4.1, 2.75, 13.0);
      this.camera.lookAt(-2.2, 3.6, -7.2);
    } else {
      this.cameraYaw = this.player.yaw;
      this.cameraPitch = -0.18;
      this.cameraDistance = 5.2;
      this.camFov = 56;
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
      this.computeShoulderCameraGoal(this.cameraPitch, this.cameraYaw, this.cameraDistance);
      this.camera.position.copy(_camDesired);
      this.camera.quaternion.setFromEuler(_camEuler);
    }
  }

  public playVsAi(): void {
    this.peerClient.disconnect();
    this.roomMode = 'ai';
    this.localPlayerId = 'local';
    this.roomCode = '';
    this.mpConnected = false;
    this.clearRemotePlayers();
    this.resetArenaState(true);
    this.offlineBot = null;
    this.ensureOfflineBotSynced();
    this.enterPlayingMatch(PLAYER_SPAWN.yaw);
  }

  public createPeerRoom(): string {
    this.roomMode = 'multiplayer';
    this.localPlayerId = 'peer-host';
    this.offlineBot = null;
    this.clearRemotePlayers();
    this.resetArenaState(true);
    const code = this.peerClient.createRoom();
    this.roomCode = code;
    this.pushHudSnapshot(true);
    return code;
  }

  public joinPeerRoom(code: string): void {
    this.roomMode = 'multiplayer';
    this.localPlayerId = 'peer-guest';
    this.offlineBot = null;
    this.clearRemotePlayers();
    this.peerClient.joinRoom(code, this.playerName, this.characterKind);
    this.pushHudSnapshot(true);
  }

  public cancelPeerRoom(): void {
    this.peerClient.disconnect();
    this.roomCode = '';
    this.mpConnected = false;
    this.clearRemotePlayers();
    this.pushHudSnapshot(true);
  }

  public startGame(): void {
    if (this.phase === 'paused') {
      this.resumeGame();
      return;
    }
    this.playVsAi();
  }

  public pauseGame(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.exitCanvasPointerLock();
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
    this.timer.reset();
    this.unlockAudio();
    this.audio.setPaused(false);
    this.syncListenerMasterVolume();
    this.requestCanvasPointerLock();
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
    this.throwJustPressed = false;
    this.hasPointerSample = false;
    this.timer.reset();

    if (this.roomMode === 'multiplayer' && this.mpConnected && this.peerRole === 'host') {
      this.resetArenaState(false);
      for (const remote of this.remotePlayers.values()) {
        remote.snapshot.hp = MAX_HP;
        remote.snapshot.leftHandDucks = 0;
        remote.snapshot.rightHandDucks = 0;
        remote.snapshot.carriedStoneId = null;
        this.refreshRemoteNameplate(remote);
      }
      this.peerClient.send({
        type: 'p2p:round_reset',
        stones: this.stones.map((s) => ({ ...s })),
        ducks: this.ducks.map((d) => ({ ...d })),
        lobster: { ...this.lobsterState },
        hostScore: this.localScore,
        guestScore: this.opponentScore,
      });
      this.enterPlayingMatch(PLAYER_SPAWN.yaw);
    } else if (this.roomMode === 'multiplayer' && this.mpConnected && this.peerRole === 'guest') {
      // Guest keeps synchronized round; only unpause cleanly
      this.phase = 'playing';
      this.syncListenerMasterVolume();
      this.requestCanvasPointerLock();
      this.onStateChange('playing');
      this.pushHudSnapshot(true);
    } else {
      this.resetArenaState(false);
      this.offlineBot = null;
      this.ensureOfflineBotSynced();
      this.enterPlayingMatch(PLAYER_SPAWN.yaw);
    }
  }

  public returnToTitle(): void {
    this.exitCanvasPointerLock();
    this.peerClient.disconnect();
    this.mpConnected = false;
    this.clearRemotePlayers();
    this.offlineBot = null;
    this.roomMode = 'ai';
    this.roomCode = '';
    this.resetArenaState(true);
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

  public setCharacter(character: CharacterKind): void {
    const nextName = fixedCharacterName(character);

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
      if (this.roomMode === 'ai' && this.offlineBot) {
        this.ensureOfflineBotSynced();
      }
    }

    if (this.mpConnected) {
      this.peerClient.send({
        type: 'p2p:player_state',
        player: this.buildLocalNetworkSnapshot(),
      });
    }
    this.pushHudSnapshot(true);
  }

  public setRoomMode(mode: RoomMode): void {
    this.roomMode = mode;
    if (mode === 'ai') {
      this.peerClient.disconnect();
      this.mpConnected = false;
      this.ensureOfflineBotSynced();
    } else {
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
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      e.preventDefault();
      if (code === 'Escape' && performance.now() - this.lastPointerLockExitAt < 300) {
        return;
      }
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
    this.timer.reset();
  };

  private handlePointerLeave = (): void => {
    this.hasPointerSample = false;
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' || this.phase !== 'playing') return;
    this.unlockAudio();
    this.requestCanvasPointerLock();

    if (e.button === 0) {
      if (
        this.player.leftHandDucks + this.player.rightHandDucks > 0 &&
        this.player.carriedStoneId === null
      ) {
        this.throwJustPressed = true;
      } else if (document.pointerLockElement !== this.renderer.domElement) {
        this.handleTapWorld(e.clientX, e.clientY);
      }
    } else if (e.button === 2) {
      e.preventDefault();
      this.interactJustPressed = true;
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

    dx = THREE.MathUtils.clamp(dx, -64, 64);
    dy = THREE.MathUtils.clamp(dy, -64, 64);

    this.cameraYaw = normalizeAngle(this.cameraYaw - dx * 0.0028);
    this.cameraPitch = THREE.MathUtils.clamp(
      this.cameraPitch - dy * 0.0024,
      MIN_CAM_PITCH,
      MAX_CAM_PITCH,
    );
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
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);

    const dom = this.renderer.domElement;
    dom.addEventListener('contextmenu', this.handleContextMenu);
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

      this.stepImpactBounces(dt);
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

    const isKnockedOut = this.player.hp <= 0 || Boolean(this.winnerName);

    // Transform WASD / Arrow / Touch input strictly relative to camera horizontal facing
    const sinY = Math.sin(this.cameraYaw);
    const cosY = Math.cos(this.cameraYaw);
    const worldMoveX = isKnockedOut ? 0 : rawRight * cosY - rawForward * sinY;
    const worldMoveZ = isKnockedOut ? 0 : -rawRight * sinY - rawForward * cosY;

    this.touchJumpHoldTimer = Math.max(0, this.touchJumpHoldTimer - dt);
    const jumpHeld = !isKnockedOut && (this.keysHeld.has('Space') || this.touchJumpHoldTimer > 0);
    const stepRes = stepPlayerPhysics(
      this.player,
      worldMoveX,
      worldMoveZ,
      !isKnockedOut && this.jumpJustPressed,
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

    // Step active flying duck projectiles + yellow glowing trail ribbons & green water shots
    this.stepVisualProjectiles(dt);
    this.stepGreenWaterProjectiles(dt);

    // Offline AI bot simulation when in AI mode, OR Host duck respawns/round timer in PeerJS P2P
    if (this.roomMode === 'ai') {
      this.stepOfflineSimulation(dt);
      if (!this.winnerName) {
        this.stepLobsterBossServer(dt);
      }
    } else if (this.mpConnected && this.peerRole === 'host') {
      this.stepPeerHostTimers(dt);
      if (!this.winnerName) {
        this.stepLobsterBossServer(dt);
      }
    }

    // Throttled PeerJS P2P state broadcast (~25Hz + immediate on carry/grounded/held-duck edge)
    this.netSyncTimer += dt;
    const edgeChanged =
      this.player.carriedStoneId !== this.lastSentCarryId ||
      this.player.grounded !== this.lastSentGrounded ||
      this.player.leftHandDucks !== this.lastSentLeftDucks ||
      this.player.rightHandDucks !== this.lastSentRightDucks;
    if (this.mpConnected && (edgeChanged || this.netSyncTimer >= 0.04)) {
      this.netSyncTimer = 0;
      this.lastSentCarryId = this.player.carriedStoneId;
      this.lastSentGrounded = this.player.grounded;
      this.lastSentLeftDucks = this.player.leftHandDucks;
      this.lastSentRightDucks = this.player.rightHandDucks;
      this.peerClient.send({
        type: 'p2p:player_state',
        player: this.buildLocalNetworkSnapshot(),
      });
    }
  }

  private handleTapWorld(clientX: number, clientY: number): boolean {
    if (this.phase !== 'playing' || this.player.hp <= 0 || this.winnerName) return false;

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
    if (this.player.hp <= 0 || this.winnerName) return;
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
          if (this.peerRole === 'host') {
            this.peerClient.send({ type: 'p2p:ducks_sync', ducks: this.ducks });
          } else {
            this.peerClient.send({ type: 'p2p:duck_grab', duckId: duckCandidate.id });
          }
          this.peerClient.send({ type: 'p2p:player_state', player: this.buildLocalNetworkSnapshot() });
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
      candidate.carriedBy = this.localPlayerId;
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
        this.peerClient.send({
          type: 'p2p:stone_pickup',
          stoneId: candidate.id,
          playerId: this.localPlayerId,
        });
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
      this.peerClient.send({
        type: 'p2p:stone_place',
        stone: { ...carried },
      });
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

  private isLobsterAttackable(): boolean {
    return (
      (this.lobsterState.phase === 'emerging' || this.lobsterState.phase === 'active') &&
      this.lobsterState.warpState !== 'vanishing' &&
      this.lobsterState.hp > 0
    );
  }

  private getTargetPosition(targetId: string | null): { id: string; x: number; y: number; z: number } | null {
    if (!targetId) return null;
    if (targetId === LOBSTER_BOSS_ID) {
      if (!this.isLobsterAttackable()) return null;
      return {
        id: LOBSTER_BOSS_ID,
        x: this.lobsterState.x,
        y: this.lobsterState.y,
        z: this.lobsterState.z,
      };
    }
    const remote = this.remotePlayers.get(targetId);
    if (!remote) return null;
    return {
      id: remote.snapshot.id,
      x: remote.x,
      y: remote.y,
      z: remote.z,
    };
  }

  private updateLockedTarget(): void {
    const hasDuck =
      this.phase === 'playing' &&
      !this.winnerName &&
      this.player.carriedStoneId === null &&
      this.player.leftHandDucks + this.player.rightHandDucks > 0;

    if (!hasDuck || (this.remotePlayers.size === 0 && !this.isLobsterAttackable())) {
      this.lockedTargetId = null;
      return;
    }

    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(_camFwdVec);

    const candidates: ConeTargetCandidate[] = [];
    for (const remote of this.remotePlayers.values()) {
      if ((remote.snapshot.hp ?? MAX_HP) <= 0) continue;
      candidates.push({
        id: remote.snapshot.id,
        x: remote.x,
        y: remote.y,
        z: remote.z,
      });
    }
    if (this.isLobsterAttackable()) {
      candidates.push({
        id: LOBSTER_BOSS_ID,
        x: this.lobsterState.x,
        y: this.lobsterState.y,
        z: this.lobsterState.z,
      });
    }

    const match = findConeTargetOpponent(
      { x: this.player.x, y: this.player.y, z: this.player.z },
      { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
      { x: _camFwdVec.x, y: _camFwdVec.y, z: _camFwdVec.z },
      candidates,
      this.stones,
      WORLD_COLLIDERS,
    );
    this.lockedTargetId = match ? match.id : null;
  }

  private handleThrowDuck(): void {
    if (this.winnerName || this.player.hp <= 0) return;
    if (this.player.carriedStoneId !== null) return;
    const total = this.player.leftHandDucks + this.player.rightHandDucks;
    if (total <= 0) return;

    // Refresh forward-cone target lock right as the player releases the throw
    this.updateLockedTarget();
    const lockedTarget = this.getTargetPosition(this.lockedTargetId);
    const targetId = lockedTarget ? lockedTarget.id : null;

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

    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(_camFwdVec);

    if (lockedTarget) {
      const targetCenterOffset = lockedTarget.id === LOBSTER_BOSS_ID ? 0.94 : 0.88;
      const dx = lockedTarget.x - this.player.x;
      const dy = lockedTarget.y + targetCenterOffset - (this.player.y + 1.05);
      const dz = lockedTarget.z - this.player.z;
      const horizDist = Math.hypot(dx, dz);

      if (horizDist > 0.5) {
        const effHorizDist = Math.max(0.3, horizDist - 0.45);
        let flightTime = THREE.MathUtils.clamp(effHorizDist / DUCK_THROW_SPEED, 0.06, 1.85);
        let neededVy = dy / flightTime + 0.5 * DUCK_GRAVITY * flightTime + 0.35;
        let dirY = THREE.MathUtils.clamp(
          (neededVy - DUCK_THROW_UP * 0.35) / DUCK_THROW_SPEED,
          -0.38,
          0.82,
        );
        const cosPitch = Math.sqrt(Math.max(0.04, 1 - dirY * dirY));

        flightTime = THREE.MathUtils.clamp(
          effHorizDist / (DUCK_THROW_SPEED * cosPitch),
          0.06,
          1.85,
        );
        neededVy = dy / flightTime + 0.5 * DUCK_GRAVITY * flightTime + 0.35;
        dirY = THREE.MathUtils.clamp(
          (neededVy - DUCK_THROW_UP * 0.35) / DUCK_THROW_SPEED,
          -0.38,
          0.82,
        );
        const finalCos = Math.sqrt(Math.max(0.04, 1 - dirY * dirY));

        _aimDir
          .set((dx / horizDist) * finalCos, dirY, (dz / horizDist) * finalCos)
          .normalize();
      } else {
        _aimDir.set(dx, dy + 0.35, dz);
        if (_aimDir.lengthSq() < 0.0001) {
          _aimDir.copy(_camFwdVec);
        } else {
          _aimDir.normalize();
        }
      }
    } else {
      // Free throw in camera facing direction with a natural upward arc
      const flatLen = Math.hypot(_camFwdVec.x, _camFwdVec.z);
      const fx = flatLen > 0.04 ? _camFwdVec.x : -Math.sin(this.cameraYaw);
      const fz = flatLen > 0.04 ? _camFwdVec.z : -Math.cos(this.cameraYaw);
      const invFlat = 1 / Math.max(0.04, Math.hypot(fx, fz));
      const arcY = THREE.MathUtils.clamp(_camFwdVec.y + 0.22, -0.18, 0.72);
      const cosArc = Math.sqrt(Math.max(0.04, 1 - arcY * arcY));
      _aimDir.set(fx * invFlat * cosArc, arcY, fz * invFlat * cosArc).normalize();
    }

    const flatHoriz = Math.hypot(_aimDir.x, _aimDir.z);
    if (flatHoriz > 0.02) {
      this.player.yaw = Math.atan2(-_aimDir.x, -_aimDir.z);
    }

    this.audio.playDuckThrow();

    const proj: DuckProjectile = {
      id: `proj-${this.localPlayerId}-${Date.now()}-${Math.floor(Math.random() * 1e5)}`,
      ownerId: this.localPlayerId,
      x: this.player.x + _aimDir.x * 0.45,
      y: this.player.y + 1.05,
      z: this.player.z + _aimDir.z * 0.45,
      vx: _aimDir.x * DUCK_THROW_SPEED,
      vy: _aimDir.y * DUCK_THROW_SPEED + DUCK_THROW_UP * 0.35,
      vz: _aimDir.z * DUCK_THROW_SPEED,
      age: 0,
      targetId,
    };
    this.spawnVisualProjectile(proj);

    if (this.mpConnected) {
      if (this.peerRole === 'host') {
        this.peerClient.send({
          type: 'p2p:projectile_spawned',
          projectile: proj,
          throwerId: this.localPlayerId,
          hand,
        });
      } else {
        this.peerClient.send({
          type: 'p2p:duck_throw',
          projectile: proj,
          hand,
        });
      }
      this.peerClient.send({ type: 'p2p:player_state', player: this.buildLocalNetworkSnapshot() });
    }
    this.pushHudSnapshot(true);
  }

  private updateGameplayCamera(dt: number): void {
    const carrying = this.player.carriedStoneId !== null;
    const inColonnadeOrStairs = Math.abs(this.player.x) > 10.2 || this.player.standingOnStoneId !== null;
    const nearPickup = !carrying && findPickupCandidate(this.player, this.stones) !== null;
    const useFocusedFraming = carrying || inColonnadeOrStairs || nearPickup;

    const targetDist = useFocusedFraming ? 4.35 : 5.2;
    const targetFov = useFocusedFraming ? 51.0 : 56.0;

    this.cameraDistance = THREE.MathUtils.damp(this.cameraDistance, targetDist, 5.5, dt);
    const nextFov = THREE.MathUtils.damp(this.camFov, targetFov, 4.5, dt);
    if (Math.abs(nextFov - this.camera.fov) > 0.02) {
      this.camFov = nextFov;
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    this.computeShoulderCameraGoal(this.cameraPitch, this.cameraYaw, this.cameraDistance);

    const camDamp = 1 - Math.exp(-15.5 * dt);
    this.camera.position.lerp(_camDesired, camDamp);

    if (this.trauma > 0.001) {
      const shake = this.trauma * this.trauma * 0.1;
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake;
      this.trauma = Math.max(0, this.trauma - dt * 2.4);
    }

    this.camera.quaternion.setFromEuler(_camEuler);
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

    this.updateLockedTarget();
    const lockedActor = this.getTargetPosition(this.lockedTargetId);
    if (lockedActor) {
      _aimTarget.set(
        lockedActor.x,
        lockedActor.y + (lockedActor.id === LOBSTER_BOSS_ID ? 0.98 : 0.95),
        lockedActor.z,
      );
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
      aimTargetPos: lockedActor ? _aimTarget : null,
    });

    // Update grounded contact shadow for the boy (fades & shrinks cleanly during jumps)
    const boyGroundY = this.getShadowSupportY(this.player.x, this.player.z, this.player.y, null);
    this.boyShadow.update(boyGroundY);

    // Update Evil Lobster Kid boss transform, emergence/warp splash, cone lock highlight, & animations
    this.lobsterHitFlashTimer = Math.max(0, this.lobsterHitFlashTimer - safeDt);
    const warpState = this.lobsterState.warpState ?? 'none';
    const lobsterVisible =
      this.lobsterState.phase === 'emerging' ||
      (this.lobsterState.phase === 'active' &&
        (warpState === 'none' || warpState === 'spawning' || this.lobsterState.y > -1.35)) ||
      (this.lobsterState.phase === 'defeated' && this.lobsterState.y > -1.55);
    this.lobsterRig.root.visible = lobsterVisible;
    if (lobsterVisible) {
      this.lobsterRig.root.position.set(this.lobsterState.x, this.lobsterState.y, this.lobsterState.z);
      this.lobsterRig.root.rotation.y = this.lobsterState.yaw;

      let warpScale = 1;
      if (warpState === 'vanishing') {
        const dur = this.lobsterState.hp <= 10 ? 0.16 : 0.20;
        const p = 1 - Math.max(0, Math.min(1, (this.lobsterState.warpTimer ?? 0) / dur));
        warpScale = Math.max(0.25, 1 - p * 0.72);
      } else if (warpState === 'spawning') {
        const dur = this.lobsterState.hp <= 10 ? 0.18 : 0.24;
        const p = 1 - Math.max(0, Math.min(1, (this.lobsterState.warpTimer ?? 0) / dur));
        warpScale = 0.45 + 0.55 * (1 - Math.pow(1 - p, 2)) + Math.sin(p * Math.PI) * 0.12;
      }
      this.lobsterRig.root.scale.setScalar(warpScale);

      const isLobsterTargeted = this.phase === 'playing' && this.lockedTargetId === LOBSTER_BOSS_ID;
      this.lobsterHighlightAmount = THREE.MathUtils.damp(
        this.lobsterHighlightAmount,
        isLobsterTargeted ? 1 : 0,
        12,
        safeDt,
      );
      this.lobsterRig.setTargetHighlight(this.lobsterHighlightAmount);
      this.lobsterTargetRing.visible = this.lobsterHighlightAmount > 0.02;
      if (this.lobsterTargetRing.visible) {
        this.lobsterTargetRingMat.opacity =
          this.lobsterHighlightAmount * (0.48 + Math.sin(this.elapsed * 5.2) * 0.12);
        this.lobsterTargetRing.scale.setScalar(0.96 + Math.sin(this.elapsed * 4.2) * 0.05);
      }

      const targetLookup = this.lobsterState.targetPlayerId
        ? this.lobsterState.targetPlayerId === this.localPlayerId
          ? this.player
          : this.remotePlayers.get(this.lobsterState.targetPlayerId)
        : undefined;
      if (targetLookup) {
        _lookTargetPos.set(targetLookup.x, targetLookup.y + 1.0, targetLookup.z);
      }

      this.lobsterRig.updateAnimation({
        dt: safeDt,
        elapsed: this.elapsed,
        speed: Math.hypot(this.lobsterState.vx, this.lobsterState.vz),
        grounded: this.lobsterState.grounded,
        emerging: this.lobsterState.phase === 'emerging' || warpState === 'spawning',
        windingUp: this.lobsterState.windupTimer > 0,
        hitFlash: Math.min(1, this.lobsterHitFlashTimer / 0.25),
        lookTargetPos: targetLookup ? _lookTargetPos : null,
      });

      this.lobsterNameplate.visible = this.isLobsterAttackable();
      const lobsterGroundY = this.getShadowSupportY(
        this.lobsterState.x,
        this.lobsterState.z,
        this.lobsterState.y,
        null,
      );
      const showShadow = warpState !== 'vanishing' && this.lobsterState.y > lobsterGroundY - 0.35;
      this.lobsterShadow.mesh.visible = showShadow;
      if (showShadow) {
        this.lobsterShadow.update(lobsterGroundY);
      }
    } else {
      this.lobsterShadow.mesh.visible = false;
      this.lobsterTargetRing.visible = false;
    }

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

      // Subtle rim-highlight + soft ground ring cue when locked inside our forward cone
      const isTargeted = this.phase === 'playing' && remote.snapshot.id === this.lockedTargetId;
      remote.highlightAmount = THREE.MathUtils.damp(remote.highlightAmount, isTargeted ? 1 : 0, 12, safeDt);
      remote.rig.setTargetHighlight(remote.highlightAmount);
      remote.targetRing.visible = remote.highlightAmount > 0.02;
      if (remote.targetRing.visible) {
        remote.targetRingMat.opacity = remote.highlightAmount * (0.44 + Math.sin(this.elapsed * 5.2) * 0.12);
        remote.targetRing.scale.setScalar(0.96 + Math.sin(this.elapsed * 4.2) * 0.05);
      }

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
        aimTargetPos: null,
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
    for (const gw of this.greenWaterProjectiles.values()) {
      this.scene.remove(gw.mesh);
      this.scene.remove(gw.trail.mesh);
      gw.trail.dispose();
    }
    this.greenWaterProjectiles.clear();
    for (const b of this.impactBounces) {
      this.scene.remove(b.mesh);
    }
    this.impactBounces.length = 0;
  }

  private refreshLobsterNameplate(): void {
    const label = `${this.lobsterState.name} · ${this.lobsterState.hp}/${this.lobsterState.maxHp} HP`;
    if (this.lastLobsterLabel === label) return;
    this.lastLobsterLabel = label;
    const img = this.lobsterNameplateTex.image as HTMLCanvasElement | undefined;
    if (!img) return;
    const ctx = img.getContext('2d');
    if (!ctx) return;
    drawNameplateCanvas(ctx, img.width, img.height, label, 'lobster');
    this.lobsterNameplateTex.needsUpdate = true;
  }

  private applyServerLobster(srv: LobsterBossState): void {
    const prevPhase = this.lobsterState.phase;
    const prevWarpState = this.lobsterState.warpState ?? 'none';
    const prevX = this.lobsterState.x;
    const prevY = this.lobsterState.y;
    const prevZ = this.lobsterState.z;
    this.lobsterState = { ...srv };
    this.refreshLobsterNameplate();
    if (prevPhase !== 'emerging' && srv.phase === 'emerging') {
      this.audio.playLobsterEmerge();
      this.envAssets.spawnBurst(srv.x, 0.06, srv.z, 0xdcf7fc, 12, 3.2);
    } else if (prevWarpState !== 'vanishing' && srv.warpState === 'vanishing') {
      this.envAssets.spawnBurst(prevX, Math.max(0.08, prevY + 0.45), prevZ, 0x62e3ff, 12, 3.3);
      this.envAssets.spawnBurst(prevX, Math.max(0.08, prevY + 0.25), prevZ, 0xdcf7fc, 8, 2.5);
    } else if (prevWarpState !== 'spawning' && srv.warpState === 'spawning') {
      const spawnY = Math.max(0.08, srv.warpTargetY ?? srv.y);
      this.audio.playLobsterEmerge();
      this.envAssets.spawnBurst(srv.x, spawnY + 0.25, srv.z, 0x62e3ff, 14, 3.8);
      this.envAssets.spawnBurst(srv.x, spawnY + 0.45, srv.z, 0xff5a3c, 8, 2.8);
    }
  }

  private spawnGreenWaterProjectile(proj: GreenWaterProjectile): void {
    if (this.greenWaterProjectiles.has(proj.id)) return;
    const group = new THREE.Group();
    const core = new THREE.Mesh(this.greenWaterCoreGeo, this.greenWaterMat);
    const halo = new THREE.Mesh(this.greenWaterHaloGeo, this.greenWaterHaloMat);
    group.add(core, halo);
    group.position.set(proj.x, proj.y, proj.z);
    this.scene.add(group);

    const trail = new DuckYellowTrailEffect({ headHex: 0xc2ff6e, tailHex: 0x26c74a });
    this.scene.add(trail.mesh);

    this.greenWaterProjectiles.set(proj.id, {
      data: { ...proj },
      mesh: group,
      trail,
    });
  }

  private handleGreenWaterImpact(
    id: string,
    hit: 'player' | 'stone' | 'building' | 'ground',
    x: number,
    y: number,
    z: number,
    targetPlayerId?: string,
  ): void {
    const gw = this.greenWaterProjectiles.get(id);
    if (gw) {
      this.scene.remove(gw.mesh);
      this.scene.remove(gw.trail.mesh);
      gw.trail.dispose();
      this.greenWaterProjectiles.delete(id);
    }

    this.envAssets.spawnBurst(x, y, z, 0x3ef068, hit === 'player' ? 12 : 8, 3.1);
    this.envAssets.spawnBurst(x, y, z, 0xc2ff6e, 6, 2.5);

    if (hit === 'player') {
      const isLocal = targetPlayerId === this.localPlayerId || targetPlayerId === 'local';
      this.audio.playGreenWaterHit(isLocal);
      this.trauma = Math.min(1, this.trauma + (isLocal ? 0.32 : 0.14));
    } else if (hit === 'stone' || hit === 'building') {
      this.audio.playDuckBlock();
    }
  }

  private stepLobsterBossServer(dt: number): void {
    const prevPhase = this.lobsterState.phase;
    const prevHp = this.lobsterState.hp;
    const prevWarpState = this.lobsterState.warpState ?? 'none';

    const targets = [
      {
        id: this.localPlayerId,
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
        hp: this.player.hp,
      },
      ...Array.from(this.remotePlayers.values()).map((r) => ({
        id: r.snapshot.id,
        x: r.x,
        y: r.y,
        z: r.z,
        hp: r.snapshot.hp ?? MAX_HP,
      })),
    ];

    stepLobsterBoss(
      this.lobsterState,
      targets,
      this.stones,
      dt,
      {
        onStartEmerge: () => {
          this.audio.playLobsterEmerge();
          this.envAssets.spawnBurst(this.lobsterState.x, 0.06, this.lobsterState.z, 0xdcf7fc, 14, 3.4);
          this.pushHudSnapshot(true);
        },
        onShootGreenWater: (dirX, dirY, dirZ) => {
          const proj: GreenWaterProjectile = {
            id: `gw-${Date.now()}-${Math.floor(Math.random() * 1e5)}`,
            ownerId: LOBSTER_BOSS_ID,
            x: this.lobsterState.x + dirX * 0.45,
            y: this.lobsterState.y + 1.08,
            z: this.lobsterState.z + dirZ * 0.45,
            vx: dirX * GREEN_WATER_SPEED,
            vy: dirY * GREEN_WATER_SPEED,
            vz: dirZ * GREEN_WATER_SPEED,
            age: 0,
          };
          this.spawnGreenWaterProjectile(proj);
          this.lobsterRig.triggerShootAnim();
          this.audio.playGreenWaterShoot();
          if (this.mpConnected && this.peerRole === 'host') {
            this.peerClient.send({ type: 'p2p:green_water_spawned', projectile: proj });
          }
        },
        onRespawnFromWater: () => {
          this.refreshLobsterNameplate();
          this.pushHudSnapshot(true);
        },
        onWarpVanish: (vx, vy, vz) => {
          this.envAssets.spawnBurst(vx, Math.max(0.08, vy + 0.45), vz, 0x62e3ff, 12, 3.3);
          this.envAssets.spawnBurst(vx, Math.max(0.08, vy + 0.25), vz, 0xdcf7fc, 8, 2.5);
        },
        onWarpSpawn: (sx, sy, sz) => {
          this.audio.playLobsterEmerge();
          this.envAssets.spawnBurst(sx, Math.max(0.08, sy + 0.25), sz, 0x62e3ff, 14, 3.8);
          this.envAssets.spawnBurst(sx, Math.max(0.08, sy + 0.45), sz, 0xff5a3c, 8, 2.8);
        },
      },
      WORLD_COLLIDERS,
    );

    if (this.lobsterState.phase === 'emerging') {
      this.lobsterEmergeBubbleTimer -= dt;
      if (this.lobsterEmergeBubbleTimer <= 0) {
        this.lobsterEmergeBubbleTimer = 0.12;
        this.envAssets.spawnBurst(this.lobsterState.x, 0.04, this.lobsterState.z, 0xdcf7fc, 4, 1.9);
      }
    }

    if (this.mpConnected && this.peerRole === 'host') {
      this.lobsterNetSyncAccum += dt;
      if (
        prevPhase !== this.lobsterState.phase ||
        prevHp !== this.lobsterState.hp ||
        prevWarpState !== (this.lobsterState.warpState ?? 'none') ||
        this.lobsterNetSyncAccum >= 0.06
      ) {
        this.lobsterNetSyncAccum = 0;
        this.peerClient.send({
          type: 'p2p:lobster_state',
          lobster: { ...this.lobsterState },
        });
      }
    }

    if (prevPhase !== this.lobsterState.phase) {
      this.refreshLobsterNameplate();
      this.pushHudSnapshot(true);
    }
  }

  private stepGreenWaterProjectiles(dt: number): void {
    const actors = [
      {
        id: this.localPlayerId ?? 'local',
        x: this.player.x,
        y: this.player.y,
        z: this.player.z,
        yaw: this.player.yaw,
        carriedStoneId: this.player.carriedStoneId,
      },
      ...Array.from(this.remotePlayers.values()).map((remote) => ({
        id: remote.snapshot.id,
        x: remote.x,
        y: remote.y,
        z: remote.z,
        yaw: remote.yaw,
        carriedStoneId: remote.snapshot.carriedStoneId,
      })),
    ];

    for (const [id, gw] of this.greenWaterProjectiles) {
      const res = stepGreenWaterProjectile(
        gw.data,
        dt,
        this.stones,
        actors,
        WORLD_COLLIDERS,
        POND_ZONES,
      );
      gw.mesh.position.set(gw.data.x, gw.data.y, gw.data.z);
      const pulse = 1 + Math.sin(gw.data.age * 20) * 0.14;
      gw.mesh.scale.set(pulse, 1 / Math.sqrt(pulse), pulse);

      _projWorldPos.set(gw.data.x, gw.data.y, gw.data.z);
      gw.trail.pushPoint(_projWorldPos, this.camera.position);

      if (res.impact) {
        const isAuthoritative = this.roomMode === 'ai' || !this.mpConnected || this.peerRole === 'host';
        if (isAuthoritative) {
          if (res.impact.hit === 'player' && res.impact.targetPlayerId && !this.winnerName) {
            if (res.impact.targetPlayerId === this.localPlayerId) {
              this.player.hp = Math.max(0, this.player.hp - 1);
            } else if (this.offlineBot && res.impact.targetPlayerId === this.offlineBot.id) {
              this.offlineBot.hp = Math.max(0, this.offlineBot.hp - 1);
            } else {
              const remote = this.remotePlayers.get(res.impact.targetPlayerId);
              if (remote) {
                remote.snapshot.hp = Math.max(0, remote.snapshot.hp - 1);
                this.refreshRemoteNameplate(remote);
              }
            }
            this.checkTeamDefeat();
          }

          this.handleGreenWaterImpact(
            id,
            res.impact.hit,
            res.impact.x,
            res.impact.y,
            res.impact.z,
            res.impact.targetPlayerId,
          );

          if (this.mpConnected && this.peerRole === 'host') {
            const guestRemote = this.remotePlayers.get('peer-guest');
            this.peerClient.send({
              type: 'p2p:green_water_impact',
              id,
              hit: res.impact.hit,
              x: res.impact.x,
              y: res.impact.y,
              z: res.impact.z,
              targetPlayerId: res.impact.targetPlayerId,
              hostHp: this.player.hp,
              guestHp: guestRemote ? guestRemote.snapshot.hp : MAX_HP,
              hostScore: this.localScore,
              guestScore: this.opponentScore,
              winnerName: this.winnerName,
            });
          }
          this.pushHudSnapshot(true);
        } else {
          gw.mesh.visible = false;
        }
      } else if (gw.data.age > 4.5) {
        this.scene.remove(gw.mesh);
        this.scene.remove(gw.trail.mesh);
        gw.trail.dispose();
        this.greenWaterProjectiles.delete(id);
      }
    }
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
    const inVx = pv ? pv.data.vx : 0;
    const inVz = pv ? pv.data.vz : 0;
    if (pv) {
      this.scene.remove(pv.mesh);
      this.scene.remove(pv.trail.mesh);
      pv.trail.dispose();
      this.projectiles.delete(id);
    }

    // Fun cartoon impact bounce + squash-and-stretch duck pop
    const bounceMesh = this.duckFactory.createDuckMesh(0.76);
    bounceMesh.position.set(x, Math.max(0.14, y), z);
    bounceMesh.scale.set(1.38, 0.54, 1.38);
    this.scene.add(bounceMesh);
    const reboundSign = hit === 'ground' ? 0.25 : -0.22;
    this.impactBounces.push({
      mesh: bounceMesh,
      vx: inVx * reboundSign + (Math.random() - 0.5) * 2.4,
      vy: hit === 'ground' ? 3.8 : 4.5,
      vz: inVz * reboundSign + (Math.random() - 0.5) * 2.4,
      age: 0,
      duration: 0.48,
      spinX: (Math.random() > 0.5 ? 1 : -1) * 14,
      spinZ: (Math.random() - 0.5) * 18,
    });

    if (hit === 'player') {
      const isLocal = targetPlayerId === this.localPlayerId || targetPlayerId === 'local';
      this.audio.playDuckHit(isLocal);
      this.trauma = Math.min(1, this.trauma + (isLocal ? 0.36 : 0.16));
      // Golden yellow + orange + cream feather burst on opponent impact
      this.envAssets.spawnBurst(x, y, z, 0xffe252, 12, 3.4);
      this.envAssets.spawnBurst(x, y, z, 0xf69a2e, 6, 2.8);
      this.envAssets.spawnBurst(x, y, z, 0xfff6d2, 7, 3.8);
    } else if (hit === 'stone' || hit === 'building') {
      this.audio.playDuckBlock();
      this.envAssets.spawnBurst(x, y, z, 0xffe252, 7, 2.6);
      this.envAssets.spawnBurst(x, y, z, hit === 'stone' ? 0xf6b974 : 0xfff6d2, 5, 2.1);
    } else {
      this.envAssets.spawnBurst(x, y, z, 0xffe252, 6, 2.0);
      this.envAssets.spawnBurst(x, y, z, 0xfff6d2, 4, 1.8);
    }
  }

  private stepImpactBounces(dt: number): void {
    for (let i = this.impactBounces.length - 1; i >= 0; i--) {
      const b = this.impactBounces[i];
      b.age += dt;
      if (b.age >= b.duration) {
        this.scene.remove(b.mesh);
        this.impactBounces.splice(i, 1);
        continue;
      }

      b.vy -= 16.0 * dt;
      b.mesh.position.x += b.vx * dt;
      b.mesh.position.y += b.vy * dt;
      b.mesh.position.z += b.vz * dt;
      if (b.mesh.position.y < 0.14) {
        b.mesh.position.y = 0.14;
        b.vy = Math.abs(b.vy) * 0.45;
      }

      b.mesh.rotation.x += b.spinX * dt;
      b.mesh.rotation.z += b.spinZ * dt;

      const t = b.age / b.duration;
      // Squash on hit -> spring stretch -> smooth vanish
      if (t < 0.25) {
        const k = t / 0.25;
        const sxz = THREE.MathUtils.lerp(1.38, 0.88, k);
        const sy = THREE.MathUtils.lerp(0.54, 1.24, k);
        b.mesh.scale.set(sxz, sy, sxz);
      } else {
        const k = (t - 0.25) / 0.75;
        const fade = Math.max(0.01, 1 - k * k);
        b.mesh.scale.set(fade * 0.96, fade * 1.04, fade * 0.96);
      }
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
      hitRadius?: number;
      hitHeight?: number;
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
    if (this.isLobsterAttackable()) {
      actors.push({
        id: LOBSTER_BOSS_ID,
        x: this.lobsterState.x,
        y: this.lobsterState.y,
        z: this.lobsterState.z,
        yaw: this.lobsterState.yaw,
        carriedStoneId: null,
        hitRadius: LOBSTER_HIT_RADIUS,
        hitHeight: LOBSTER_HEIGHT,
      });
    }

    for (const [id, pv] of this.projectiles) {
      const res = stepDuckProjectile(pv.data, dt, this.stones, actors, WORLD_COLLIDERS, POND_ZONES);
      pv.mesh.position.set(pv.data.x, pv.data.y, pv.data.z);

      // Playful tumbling spin & subtle lively squash/stretch in flight
      pv.mesh.rotation.x += pv.spinRate * dt;
      pv.mesh.rotation.y += pv.spinRate * 0.72 * dt;
      pv.mesh.rotation.z += Math.sin(pv.data.age * 14) * 8.5 * dt;
      const flyPulse = 1 + Math.sin(pv.data.age * 18) * 0.06;
      pv.mesh.scale.set(flyPulse, 1 / Math.sqrt(flyPulse), flyPulse);

      _projWorldPos.set(pv.data.x, pv.data.y, pv.data.z);
      pv.trail.pushPoint(_projWorldPos, this.camera.position);

      if (res.impact) {
        const isAuthoritative = this.roomMode === 'ai' || !this.mpConnected || this.peerRole === 'host';
        if (isAuthoritative) {
          let impactedHp: number | undefined;
          if (res.impact.hit === 'player' && res.impact.targetPlayerId && !this.winnerName) {
            if (res.impact.targetPlayerId === LOBSTER_BOSS_ID) {
              this.lobsterState.hp = Math.max(0, this.lobsterState.hp - 1);
              impactedHp = this.lobsterState.hp;
              this.lobsterHitFlashTimer = 0.28;
              if (this.lobsterState.hp > 0 && (this.lobsterState.warpState ?? 'none') === 'none') {
                this.lobsterState.warpCooldown = Math.max(
                  0.15,
                  (this.lobsterState.warpCooldown ?? 3.0) - (this.lobsterState.hp <= 10 ? 1.4 : 1.0),
                );
              }
              if (this.lobsterState.hp === 0) {
                this.lobsterState.phase = 'defeated';
                this.lobsterState.timer = 0;
                this.lobsterState.windupTimer = 0;
                this.lobsterDefeats += 1;
                this.winnerName = 'Team Victory';
                this.localScore += 1;
                this.offlineResetTimer = 4.5;
                this.audio.playCairnCelebration();
                this.trauma = Math.min(1, this.trauma + 0.28);
                this.envAssets.spawnBurst(this.lobsterState.x, 0.45, this.lobsterState.z, 0xdcf7fc, 14, 3.6);
                this.envAssets.spawnBurst(this.lobsterState.x, 0.75, this.lobsterState.z, 0xffd24a, 10, 3.0);
              }
              this.refreshLobsterNameplate();
            } else if (res.impact.targetPlayerId === this.localPlayerId) {
              this.player.hp = Math.max(0, this.player.hp - 1);
              impactedHp = this.player.hp;
              this.checkTeamDefeat();
            } else if (this.offlineBot && res.impact.targetPlayerId === this.offlineBot.id) {
              this.offlineBot.hp = Math.max(0, this.offlineBot.hp - 1);
              impactedHp = this.offlineBot.hp;
              this.checkTeamDefeat();
            } else {
              const remote = this.remotePlayers.get(res.impact.targetPlayerId);
              if (remote) {
                remote.snapshot.hp = Math.max(0, remote.snapshot.hp - 1);
                impactedHp = remote.snapshot.hp;
                this.refreshRemoteNameplate(remote);
                this.checkTeamDefeat();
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

          if (this.mpConnected && this.peerRole === 'host') {
            const guestRemote = this.remotePlayers.get('peer-guest');
            this.peerClient.send({
              type: 'p2p:projectile_impact',
              id,
              hit: res.impact.hit,
              x: res.impact.x,
              y: res.impact.y,
              z: res.impact.z,
              targetPlayerId: res.impact.targetPlayerId,
              targetHp: impactedHp,
              hostHp: this.player.hp,
              guestHp: guestRemote ? guestRemote.snapshot.hp : MAX_HP,
              hostScore: this.localScore,
              guestScore: this.opponentScore,
              winnerName: this.winnerName,
              lobsterHp: this.lobsterState.hp,
              lobsterPhase: this.lobsterState.phase,
              lobsterDefeats: this.lobsterDefeats,
            });
          }
          this.pushHudSnapshot(true);
        } else {
          // Guest waits briefly for Host authoritative impact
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

  private stepPeerHostTimers(dt: number): void {
    if (this.winnerName) {
      this.offlineResetTimer -= dt;
      if (this.offlineResetTimer <= 0) {
        this.restartGame();
      }
      return;
    }

    let respawned = false;
    for (const d of this.ducks) {
      if (!d.active && (d.respawnTimer ?? 0) > 0) {
        d.respawnTimer = (d.respawnTimer ?? 0) - dt;
        if (d.respawnTimer <= 0) {
          d.respawnTimer = 0;
          d.active = true;
          respawned = true;
        }
      }
    }
    if (respawned) {
      this.applyServerDucks(this.ducks);
      this.peerClient.send({ type: 'p2p:ducks_sync', ducks: this.ducks });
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
      this.offlineBot.name = botChar === 'girl' ? 'AI Girl' : 'AI Boy';
    }
  }

  private checkTeamDefeat(): void {
    if (this.winnerName) return;
    const localAlive = this.player.hp > 0;
    let teammateAlive = false;
    if (this.roomMode === 'ai' && this.offlineBot) {
      teammateAlive = this.offlineBot.hp > 0;
    } else if (this.remotePlayers.size > 0) {
      for (const r of this.remotePlayers.values()) {
        if ((r.snapshot.hp ?? MAX_HP) > 0) {
          teammateAlive = true;
          break;
        }
      }
    }
    if (!localAlive && !teammateAlive) {
      this.winnerName = 'Evil Lobster Kid';
      this.opponentScore += 1;
      this.offlineResetTimer = 4.0;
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

    const bossTarget = this.isLobsterAttackable()
      ? {
          id: LOBSTER_BOSS_ID,
          x: this.lobsterState.x,
          y: this.lobsterState.y,
          z: this.lobsterState.z,
          vx: this.lobsterState.vx,
          vz: this.lobsterState.vz,
          hp: this.lobsterState.hp,
          totalDucks: 0,
        }
      : null;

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
            targetId: this.isLobsterAttackable() ? LOBSTER_BOSS_ID : undefined,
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
      bossTarget,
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
        existing.rig.root.remove(existing.targetRing);
        existing.nameplateTex.dispose();
        existing.nameplateMat.dispose();
        existing.shadow.dispose();
        this.scene.remove(existing.rig.root);
        existing.rig.dispose();

        const newRig = createCharacterRig(snap.character, this.duckFactory);
        newRig.root.position.set(existing.x, existing.y, existing.z);
        newRig.root.rotation.y = existing.yaw;
        newRig.setTargetHighlight(existing.highlightAmount);
        newRig.root.add(existing.targetRing);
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

    const ringGeo = new THREE.RingGeometry(0.46, 0.57, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const targetRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe262,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const targetRing = new THREE.Mesh(ringGeo, targetRingMat);
    targetRing.position.set(0, 0.025, 0);
    targetRing.visible = false;
    rig.root.add(targetRing);

    this.scene.add(rig.root);
    const shadow = this.contactShadowSystem.attachShadow(rig.root, { radius: 1.08 });

    this.remotePlayers.set(snap.id, {
      snapshot: snap,
      rig,
      shadow,
      targetRing,
      targetRingMat,
      highlightAmount: 0,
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
    actor.rig.root.remove(actor.targetRing);
    actor.targetRing.geometry.dispose();
    actor.targetRingMat.dispose();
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
    const lobsterSpawnSeconds =
      this.lobsterState.phase === 'submerged'
        ? Math.max(0, Math.ceil(this.lobsterState.timer))
        : null;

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
      this.localScore,
      this.opponentScore,
      this.peerStatus,
      this.peerError ?? '',
      this.peerRole ?? '',
      this.lobsterState.hp,
      this.lobsterState.phase,
      lobsterSpawnSeconds ?? -1,
      this.lobsterDefeats,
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
      localScore: this.localScore,
      opponentScore: this.opponentScore,
      peerStatus: this.peerStatus,
      peerError: this.peerError,
      peerRole: this.peerRole,
      lobsterHp: this.lobsterState.hp,
      lobsterMaxHp: MAX_LOBSTER_HP,
      lobsterPhase: this.lobsterState.phase,
      lobsterSpawnSeconds,
      lobsterDefeats: this.lobsterDefeats,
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
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);

    const dom = this.renderer.domElement;
    dom.removeEventListener('contextmenu', this.handleContextMenu);
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('pointerleave', this.handlePointerLeave);
    window.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.gestureControls?.destroy();
    this.gestureControls = null;

    this.peerClient.dispose();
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
    this.lobsterShadow.dispose();
    this.lobsterRig.root.remove(this.lobsterNameplate);
    this.lobsterRig.root.remove(this.lobsterTargetRing);
    this.lobsterTargetRing.geometry.dispose();
    this.lobsterTargetRingMat.dispose();
    this.lobsterNameplateTex.dispose();
    this.lobsterNameplateMat.dispose();
    this.scene.remove(this.lobsterRig.root);
    this.lobsterRig.dispose();
    this.greenWaterCoreGeo.dispose();
    this.greenWaterHaloGeo.dispose();
    this.greenWaterMat.dispose();
    this.greenWaterHaloMat.dispose();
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
