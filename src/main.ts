import * as THREE from "three";
import "./styles.css";

type CharacterId = "rufus" | "flora";

type Obstacle = {
  box: THREE.Box3;
  helper?: THREE.Object3D;
};

type Projectile = {
  mesh: THREE.Group;
  velocity: THREE.Vector3;
  life: number;
};

type HeartDrop = {
  mesh: THREE.Group;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
};

type GameState = "menu" | "playing" | "ended";

const app = document.querySelector<HTMLDivElement>("#app");

if (!app) {
  throw new Error("Missing app root");
}

app.innerHTML = `
  <div class="hud hidden" id="hud">
    <div class="hud-item" id="playerLabel">Player</div>
    <div class="hud-item" id="scoreLabel">Hearts 0 / 10</div>
  </div>
  <div class="reticle hidden" id="reticle"></div>
  <section class="overlay" id="menu">
    <div class="panel">
      <p class="eyebrow">Garden Hearts</p>
      <h1>Rufus and Flora</h1>
      <p class="intro-copy">Choose who you want to play, set the heart target, then chase through the garden and throw hearts until love takes over.</p>
      <div class="setup-grid">
        <button class="choice-button" data-character="rufus" type="button">
          <span class="choice-name">Play as Rufus</span>
          <span class="choice-details">Glasses, black jacket, white shirt, and fast garden footwork.</span>
        </button>
        <button class="choice-button" data-character="flora" type="button">
          <span class="choice-name">Play as Flora</span>
          <span class="choice-details">Black hijab and coat, white dress panel, and graceful aim.</span>
        </button>
      </div>
      <div class="hit-row">
        <label>
          Hearts needed to win
          <input id="hitTarget" min="1" max="25" step="1" type="number" value="10" />
        </label>
        <button class="primary-button" id="quickStart" type="button">Start</button>
      </div>
    </div>
  </section>
  <section class="overlay hidden" id="endScreen">
    <div class="panel">
      <p class="eyebrow">Game complete</p>
      <h2 id="endTitle">Hearts landed</h2>
      <p class="end-copy" id="endCopy">The garden is raining hearts.</p>
      <div class="end-actions">
        <button class="primary-button" data-character="rufus" type="button">Play as Rufus</button>
        <button class="primary-button" data-character="flora" type="button">Play as Flora</button>
      </div>
    </div>
  </section>
`;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbfe8ff);
scene.fog = new THREE.Fog(0xbfe8ff, 24, 72);

const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.1, 120);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
app.appendChild(renderer.domElement);

const hud = document.querySelector<HTMLDivElement>("#hud")!;
const reticle = document.querySelector<HTMLDivElement>("#reticle")!;
const menu = document.querySelector<HTMLElement>("#menu")!;
const endScreen = document.querySelector<HTMLElement>("#endScreen")!;
const hitTargetInput = document.querySelector<HTMLInputElement>("#hitTarget")!;
const quickStartButton = document.querySelector<HTMLButtonElement>("#quickStart")!;
const playerLabel = document.querySelector<HTMLDivElement>("#playerLabel")!;
const scoreLabel = document.querySelector<HTMLDivElement>("#scoreLabel")!;
const endTitle = document.querySelector<HTMLHeadingElement>("#endTitle")!;
const endCopy = document.querySelector<HTMLParagraphElement>("#endCopy")!;

const RETICLE_LEFT_PERCENT = 46;
const RETICLE_TOP_PERCENT = 49;
const THROW_AIM_DISTANCE = 70;
const keys = new Set<string>();
const obstacles: Obstacle[] = [];
const projectiles: Projectile[] = [];
const heartDrops: HeartDrop[] = [];
const aiDirection = new THREE.Vector3(1, 0, 0);
const playerVelocity = new THREE.Vector3();
const cameraForward = new THREE.Vector3();
const cameraRight = new THREE.Vector3();
const worldUp = new THREE.Vector3(0, 1, 0);
const playerBounds = new THREE.Box3();
const opponentBounds = new THREE.Box3();
const tempBox = new THREE.Box3();
const tempVec = new THREE.Vector3();
const reticleRaycaster = new THREE.Raycaster();

reticle.style.left = `${RETICLE_LEFT_PERCENT}%`;
reticle.style.top = `${RETICLE_TOP_PERCENT}%`;

let player: THREE.Group;
let opponent: THREE.Group;
let rufus: THREE.Group;
let flora: THREE.Group;
let selectedCharacter: CharacterId = "rufus";
let gameState: GameState = "menu";
let hitTarget = 10;
let hits = 0;
let yaw = 0;
let pitch = 0.02;
let throwCooldown = 0;
let aiTimer = 0;
let opponentHeartEyes = false;
let lastFrameTime = performance.now() / 1000;
let elapsedTime = 0;
let replayMenuTimer = 0;

setupLighting();
setupGarden();
rufus = createRufus();
flora = createFlora();
scene.add(rufus, flora);
resetCharacterPositions();
updateCharacterVisibility(false);
animate();

function setupLighting() {
  const hemi = new THREE.HemisphereLight(0xe9fff3, 0x4d6a43, 2.2);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffffff, 2.1);
  sun.position.set(14, 25, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 70;
  sun.shadow.camera.left = -34;
  sun.shadow.camera.right = 34;
  sun.shadow.camera.top = 34;
  sun.shadow.camera.bottom = -34;
  scene.add(sun);
}

function setupGarden() {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.MeshStandardMaterial({ color: 0x4c9b4a, roughness: 0.9 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const pathMaterial = new THREE.MeshStandardMaterial({ color: 0xdac79c, roughness: 0.86 });
  const pathA = new THREE.Mesh(new THREE.BoxGeometry(58, 0.04, 5.4), pathMaterial);
  pathA.position.set(0, 0.025, 0);
  pathA.receiveShadow = true;
  scene.add(pathA);

  const pathB = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.045, 42), pathMaterial);
  pathB.position.set(0, 0.03, 0);
  pathB.receiveShadow = true;
  scene.add(pathB);

  addFountain(new THREE.Vector3(0, 0, 0));

  addBench(-12, -7, 0.35);
  addBench(14, 8, Math.PI + 0.45);
  addBench(-18, 10, -0.8);

  addGrassWall(-20, 0, 2.4, 15);
  addGrassWall(20, 0, 2.4, 15);
  addGrassWall(0, -18, 19, 2.4);
  addGrassWall(0, 18, 19, 2.4);
  addGrassWall(-8, 11.5, 11, 2.2);
  addGrassWall(10, -11.5, 12, 2.2);

  const treePositions = [
    [-27, -22],
    [-23, 22],
    [-12, -23],
    [16, 23],
    [26, -18],
    [30, 12],
    [-30, 6],
    [7, 27],
    [23, -28],
  ];

  for (const [x, z] of treePositions) {
    addTree(x, z);
  }

  addFlowerPatch(-9, -3, 0xff6f91);
  addFlowerPatch(9, 3, 0xf4d35e);
  addFlowerPatch(-5, 16, 0xffffff);
  addFlowerPatch(16, -4, 0xff8fab);
}

function addObstacle(mesh: THREE.Object3D, padding = 0.25) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(mesh).expandByScalar(padding);
  obstacles.push({ box, helper: mesh });
}

function addFountain(position: THREE.Vector3) {
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(3.8, 4.25, 0.55, 48),
    new THREE.MeshStandardMaterial({ color: 0xd4d0c6, roughness: 0.54 }),
  );
  base.position.copy(position).setY(0.28);
  base.castShadow = true;
  base.receiveShadow = true;
  scene.add(base);

  const water = new THREE.Mesh(
    new THREE.CylinderGeometry(3.25, 3.25, 0.12, 48),
    new THREE.MeshStandardMaterial({ color: 0x59c6db, roughness: 0.18, metalness: 0.1 }),
  );
  water.position.set(position.x, 0.62, position.z);
  scene.add(water);

  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.62, 1.7, 24),
    new THREE.MeshStandardMaterial({ color: 0xc8c3b9, roughness: 0.55 }),
  );
  column.position.set(position.x, 1.22, position.z);
  column.castShadow = true;
  scene.add(column);

  const spray = new THREE.PointLight(0xa9edff, 1.7, 12);
  spray.position.set(position.x, 2.5, position.z);
  scene.add(spray);
  addObstacle(base, 0.7);
}

function addBench(x: number, z: number, rotation: number) {
  const bench = new THREE.Group();
  bench.position.set(x, 0, z);
  bench.rotation.y = rotation;

  const wood = new THREE.MeshStandardMaterial({ color: 0x8f5735, roughness: 0.72 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x243029, roughness: 0.8 });

  const seat = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.34, 1), wood);
  seat.position.y = 0.88;
  seat.castShadow = true;
  seat.receiveShadow = true;
  bench.add(seat);

  const back = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.05, 0.28), wood);
  back.position.set(0, 1.35, -0.48);
  back.rotation.x = -0.16;
  back.castShadow = true;
  bench.add(back);

  for (const lx of [-1.65, 1.65]) {
    for (const lz of [-0.35, 0.35]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.85, 0.22), dark);
      leg.position.set(lx, 0.42, lz);
      leg.castShadow = true;
      bench.add(leg);
    }
  }

  scene.add(bench);
  addObstacle(bench, 0.3);
}

function addGrassWall(x: number, z: number, width: number, depth: number) {
  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(width, 2.4, depth),
    new THREE.MeshStandardMaterial({ color: 0x226b38, roughness: 0.95 }),
  );
  wall.position.set(x, 1.2, z);
  wall.castShadow = true;
  wall.receiveShadow = true;
  scene.add(wall);
  addObstacle(wall, 0.25);
}

function addTree(x: number, z: number) {
  const tree = new THREE.Group();
  tree.position.set(x, 0, z);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.52, 3.5, 10),
    new THREE.MeshStandardMaterial({ color: 0x7a5438, roughness: 0.85 }),
  );
  trunk.position.y = 1.75;
  trunk.castShadow = true;
  tree.add(trunk);

  const crownMaterial = new THREE.MeshStandardMaterial({ color: 0x1f7a42, roughness: 0.9 });
  const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(2.3, 1), crownMaterial);
  crown.position.y = 4.1;
  crown.castShadow = true;
  crown.receiveShadow = true;
  tree.add(crown);

  const crown2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.75, 1), crownMaterial);
  crown2.position.set(0.7, 5.1, -0.2);
  crown2.castShadow = true;
  tree.add(crown2);

  scene.add(tree);
  addObstacle(trunk, 0.5);
}

function addFlowerPatch(x: number, z: number, color: number) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });

  for (let i = 0; i < 18; i += 1) {
    const flower = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 0), material);
    const angle = (i / 18) * Math.PI * 2;
    const radius = 0.4 + (i % 5) * 0.16;
    flower.position.set(x + Math.cos(angle) * radius, 0.18, z + Math.sin(angle) * radius);
    flower.castShadow = true;
    scene.add(flower);
  }
}

function createRufus() {
  const group = new THREE.Group();
  group.name = "Rufus";
  group.userData.baseName = "Rufus";

  const skin = new THREE.MeshStandardMaterial({ color: 0xb97b52, roughness: 0.52 });
  const darkSkin = new THREE.MeshStandardMaterial({ color: 0x8c573c, roughness: 0.58 });
  const hair = new THREE.MeshStandardMaterial({ color: 0x32261f, roughness: 0.82 });
  const black = new THREE.MeshStandardMaterial({ color: 0x16191a, roughness: 0.7 });
  const shirt = new THREE.MeshStandardMaterial({ color: 0xfffdf1, roughness: 0.62 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x202326, roughness: 0.72 });
  const shoeWhite = new THREE.MeshStandardMaterial({ color: 0xf2f3f4, roughness: 0.52 });
  const shoeDark = new THREE.MeshStandardMaterial({ color: 0x111315, roughness: 0.58 });

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.68, 1.45, 8, 18), black);
  body.position.y = 2.05;
  body.scale.set(1.03, 1, 0.72);
  body.castShadow = true;
  group.add(body);

  const shirtPanel = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.65, 0.06), shirt);
  shirtPanel.position.set(0, 2.02, 0.5);
  shirtPanel.castShadow = true;
  group.add(shirtPanel);

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 1.28, 8, 12), black);
    arm.position.set(side * 0.86, 2.03, 0.03);
    arm.rotation.z = side * 0.1;
    arm.castShadow = true;
    group.add(arm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.18, 18, 12), skin);
    hand.position.set(side * 0.92, 1.17, 0.05);
    hand.castShadow = true;
    group.add(hand);
  }

  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.23, 1.4, 8, 12), pants);
    leg.position.set(side * 0.27, 0.85, 0);
    leg.castShadow = true;
    group.add(leg);

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.22, 0.78), side === -1 ? shoeWhite : shoeDark);
    shoe.position.set(side * 0.28, 0.12, 0.16);
    shoe.castShadow = true;
    group.add(shoe);
  }

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.32, 18), skin);
  neck.position.y = 3.02;
  group.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.61, 32, 24), skin);
  head.position.y = 3.58;
  head.scale.set(0.92, 1.08, 0.86);
  head.castShadow = true;
  group.add(head);

  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.64, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2), hair);
  hairCap.position.y = 3.78;
  hairCap.scale.set(0.98, 0.7, 0.92);
  hairCap.castShadow = true;
  group.add(hairCap);

  for (let i = 0; i < 5; i += 1) {
    const curl = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 10), hair);
    curl.position.set(-0.32 + i * 0.16, 4.12 - Math.abs(i - 2) * 0.03, 0.28 + Math.sin(i) * 0.08);
    curl.castShadow = true;
    group.add(curl);
  }

  const beard = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 12), darkSkin);
  beard.position.set(0, 3.34, 0.47);
  beard.scale.set(0.92, 0.45, 0.22);
  beard.castShadow = true;
  group.add(beard);

  addFace(group, "rufus", false);
  addGlasses(group);
  addBrows(group, 0x1d1715);

  group.traverse((child) => {
    child.userData.character = "rufus";
  });

  return group;
}

function createFlora() {
  const group = new THREE.Group();
  group.name = "Flora";
  group.userData.baseName = "Flora";

  const skin = new THREE.MeshStandardMaterial({ color: 0xf1b676, roughness: 0.52 });
  const black = new THREE.MeshStandardMaterial({ color: 0x151718, roughness: 0.76 });
  const white = new THREE.MeshStandardMaterial({ color: 0xfffbef, roughness: 0.63 });
  const shoe = new THREE.MeshStandardMaterial({ color: 0x171819, roughness: 0.58 });

  const dress = new THREE.Mesh(new THREE.CapsuleGeometry(0.74, 2.05, 8, 18), black);
  dress.position.y = 1.78;
  dress.scale.set(0.98, 1, 0.68);
  dress.castShadow = true;
  group.add(dress);

  const whitePanel = new THREE.Mesh(new THREE.BoxGeometry(0.62, 2.18, 0.07), white);
  whitePanel.position.set(0, 1.78, 0.5);
  whitePanel.castShadow = true;
  group.add(whitePanel);

  const coatLeft = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.2, 0.08), black);
  coatLeft.position.set(-0.44, 1.72, 0.55);
  coatLeft.rotation.z = -0.08;
  coatLeft.castShadow = true;
  group.add(coatLeft);

  const coatRight = coatLeft.clone();
  coatRight.position.x = 0.44;
  coatRight.rotation.z = 0.08;
  group.add(coatRight);

  const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 1.24, 8, 12), black);
  leftArm.position.set(-0.88, 1.93, 0.02);
  leftArm.rotation.z = -0.13;
  leftArm.castShadow = true;
  group.add(leftArm);

  const waveHand = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 12), skin);
  waveHand.position.set(-0.95, 1.14, 0.04);
  waveHand.castShadow = true;
  group.add(waveHand);

  for (let i = 0; i < 5; i += 1) {
    const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.16, 5, 6), skin);
    finger.position.set(-1.08 + i * 0.04, 0.98 + Math.sin(i) * 0.015, 0.08);
    finger.rotation.z = -0.2 + i * 0.1;
    finger.castShadow = true;
    group.add(finger);
  }

  const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 1.24, 8, 12), black);
  rightArm.position.set(0.88, 1.93, 0.02);
  rightArm.rotation.z = 0.13;
  rightArm.castShadow = true;
  group.add(rightArm);

  const rightHand = new THREE.Mesh(new THREE.SphereGeometry(0.18, 18, 12), skin);
  rightHand.position.set(0.95, 1.14, 0.04);
  rightHand.castShadow = true;
  group.add(rightHand);

  for (const side of [-1, 1]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.68), shoe);
    foot.position.set(side * 0.28, 0.11, 0.14);
    foot.castShadow = true;
    group.add(foot);
  }

  const face = new THREE.Mesh(new THREE.SphereGeometry(0.62, 32, 24), skin);
  face.position.y = 3.38;
  face.scale.set(0.92, 1.04, 0.82);
  face.castShadow = true;
  group.add(face);

  const hijab = new THREE.Mesh(new THREE.SphereGeometry(0.78, 32, 24), black);
  hijab.position.set(0, 3.42, -0.08);
  hijab.scale.set(0.98, 1.12, 0.92);
  hijab.castShadow = true;
  group.add(hijab);

  const faceOpening = new THREE.Mesh(new THREE.SphereGeometry(0.6, 32, 20), skin);
  faceOpening.position.set(0, 3.37, 0.64);
  faceOpening.scale.set(0.82, 0.95, 0.22);
  faceOpening.castShadow = true;
  group.add(faceOpening);

  const scarfTail = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.08, 8, 12), black);
  scarfTail.position.set(-0.48, 2.67, -0.18);
  scarfTail.rotation.z = 0.2;
  scarfTail.castShadow = true;
  group.add(scarfTail);

  addFace(group, "flora", false);
  addBrows(group, 0x1a1717);

  group.traverse((child) => {
    child.userData.character = "flora";
  });

  return group;
}

function addFace(group: THREE.Group, character: CharacterId, heartEyes: boolean) {
  const eyeColor = new THREE.MeshStandardMaterial({ color: heartEyes ? 0xff4f78 : 0x241c1b, roughness: 0.45 });
  const mouthMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 });
  const lipMaterial = new THREE.MeshStandardMaterial({ color: character === "flora" ? 0x9b1e34 : 0x7a3f2b, roughness: 0.45 });
  const faceFeatureZ = character === "rufus" ? 0.57 : 0.84;
  const mouthZ = character === "rufus" ? 0.59 : 0.86;

  for (const side of [-1, 1]) {
    const eye = heartEyes ? createHeartMesh(0.095, 0xff4f78) : new THREE.Group();
    eye.name = `${character}-eye`;

    if (!heartEyes) {
      const eyeball = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), eyeColor);
      eyeball.scale.set(1.15, 0.75, 0.28);
      eye.add(eyeball);
      const shine = new THREE.Mesh(
        new THREE.SphereGeometry(0.022, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
      );
      shine.position.set(-0.02, 0.025, 0.045);
      eye.add(shine);
    }

    eye.position.set(side * 0.22, character === "rufus" ? 3.65 : 3.45, faceFeatureZ);
    eye.scale.x *= side;
    group.add(eye);
  }

  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.028, 8, 18, Math.PI), lipMaterial);
  smile.name = `${character}-mouth`;
  smile.position.set(0, character === "rufus" ? 3.38 : 3.18, mouthZ);
  smile.rotation.set(Math.PI, 0, 0);
  smile.scale.set(1.25, 0.7, 1);
  group.add(smile);

  const teeth = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.035), mouthMaterial);
  teeth.position.set(0, character === "rufus" ? 3.34 : 3.14, character === "rufus" ? 0.61 : 0.88);
  group.add(teeth);
}

function addGlasses(group: THREE.Group) {
  const material = new THREE.MeshStandardMaterial({ color: 0x222426, roughness: 0.35 });

  for (const side of [-1, 1]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 8, 24), material);
    rim.position.set(side * 0.22, 3.65, 0.61);
    rim.scale.set(1.18, 0.82, 1);
    group.add(rim);
  }

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.025), material);
  bridge.position.set(0, 3.65, 0.61);
  group.add(bridge);

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.02, 0.02), material);
    arm.position.set(side * 0.42, 3.65, 0.53);
    arm.rotation.y = side * 0.52;
    group.add(arm);
  }
}

function addBrows(group: THREE.Group, color: number) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  const character = group.userData.baseName === "Rufus" ? "rufus" : "flora";
  const y = character === "rufus" ? 3.85 : 3.65;

  for (const side of [-1, 1]) {
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.035, 0.035), material);
    brow.position.set(side * 0.22, y, 0.59);
    brow.rotation.z = side * -0.12;
    group.add(brow);
  }
}

function createHeartMesh(size: number, color = 0xff5478) {
  const heart = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({
    color,
    emissive: new THREE.Color(color).multiplyScalar(0.18),
    roughness: 0.35,
  });

  const left = new THREE.Mesh(new THREE.SphereGeometry(size, 16, 12), material);
  left.position.set(-size * 0.5, size * 0.34, 0);
  heart.add(left);

  const right = new THREE.Mesh(new THREE.SphereGeometry(size, 16, 12), material);
  right.position.set(size * 0.5, size * 0.34, 0);
  heart.add(right);

  const bottom = new THREE.Mesh(new THREE.ConeGeometry(size * 1.35, size * 1.8, 4), material);
  bottom.position.set(0, -size * 0.38, 0);
  bottom.rotation.y = Math.PI / 4;
  bottom.rotation.z = Math.PI;
  heart.add(bottom);

  heart.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
    }
  });

  return heart;
}

function resetCharacterPositions() {
  rufus.position.set(-6, 0, -4);
  flora.position.set(7, 0, 5);
  rufus.rotation.y = 0.7;
  flora.rotation.y = -2.35;
  removeHeartEyes(rufus);
  removeHeartEyes(flora);
}

function updateCharacterVisibility(showBoth: boolean) {
  rufus.visible = showBoth;
  flora.visible = showBoth;
}

function startGame(character: CharacterId) {
  window.clearTimeout(replayMenuTimer);
  selectedCharacter = character;
  hitTarget = clamp(Math.round(Number(hitTargetInput.value) || 10), 1, 25);
  hitTargetInput.value = String(hitTarget);
  hits = 0;
  gameState = "playing";
  throwCooldown = 0;
  aiTimer = 2.8;
  aiDirection.set(0, 0, 0);
  opponentHeartEyes = false;

  resetCharacterPositions();
  clearProjectiles();
  clearHeartRain();

  player = selectedCharacter === "rufus" ? rufus : flora;
  opponent = selectedCharacter === "rufus" ? flora : rufus;
  player.position.set(-30, 0, -30);
  opponent.position.set(30, 0, 30);
  yaw = Math.atan2(opponent.position.x - player.position.x, opponent.position.z - player.position.z);
  player.rotation.y = yaw;
  opponent.rotation.y = Math.atan2(player.position.x - opponent.position.x, player.position.z - opponent.position.z);
  pitch = 0.02;

  updateCharacterVisibility(true);
  menu.classList.add("hidden");
  endScreen.classList.add("hidden");
  hud.classList.remove("hidden");
  reticle.classList.remove("hidden");
  playerLabel.textContent = `Playing as ${player.userData.baseName}`;
  updateScore();
  requestPointerLock();
}

function endGame() {
  gameState = "ended";
  hud.classList.add("hidden");
  reticle.classList.add("hidden");
  endScreen.classList.add("hidden");
  document.exitPointerLock?.();
  opponent.rotation.y = Math.atan2(player.position.x - opponent.position.x, player.position.z - opponent.position.z);
  addHeartEyes(opponent, opponent === rufus ? "rufus" : "flora");
  opponentHeartEyes = true;
  spawnHeartRain(90);
  endTitle.textContent = `${opponent.userData.baseName} has heart eyes`;
  endCopy.textContent = `${player.userData.baseName} landed ${hits} hearts. The garden is raining hearts and ready for another round.`;
  replayMenuTimer = window.setTimeout(() => {
    if (gameState === "ended") {
      endScreen.classList.remove("hidden");
    }
  }, 5000);
}

function updateScore() {
  scoreLabel.textContent = `Hearts ${hits} / ${hitTarget}`;
}

function addHeartEyes(group: THREE.Group, character: CharacterId) {
  removeFacePart(group, `${character}-eye`);

  for (const side of [-1, 1]) {
    const heartEye = createHeartMesh(0.115, 0xff4f78);
    heartEye.name = `${character}-eye`;
    heartEye.position.set(side * 0.22, character === "rufus" ? 3.65 : 3.45, character === "rufus" ? 0.63 : 0.9);
    heartEye.scale.x *= side;
    group.add(heartEye);
  }
}

function removeHeartEyes(group: THREE.Group) {
  const character = group === rufus ? "rufus" : "flora";
  removeFacePart(group, `${character}-eye`);
  addFaceEyes(group, character);
}

function addFaceEyes(group: THREE.Group, character: CharacterId) {
  const eyeColor = new THREE.MeshStandardMaterial({ color: 0x241c1b, roughness: 0.45 });

  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.name = `${character}-eye`;
    const eyeball = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), eyeColor);
    eyeball.scale.set(1.15, 0.75, 0.28);
    eye.add(eyeball);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    shine.position.set(-0.02, 0.025, 0.045);
    eye.add(shine);
    eye.position.set(side * 0.22, character === "rufus" ? 3.65 : 3.45, character === "rufus" ? 0.57 : 0.84);
    group.add(eye);
  }
}

function removeFacePart(group: THREE.Group, name: string) {
  const matches: THREE.Object3D[] = [];
  group.traverse((child) => {
    if (child.name === name) {
      matches.push(child);
    }
  });

  for (const child of matches) {
    child.parent?.remove(child);
  }
}

function requestPointerLock() {
  renderer.domElement.focus();
  renderer.domElement.requestPointerLock?.();
}

function clearProjectiles() {
  for (const projectile of projectiles) {
    scene.remove(projectile.mesh);
  }
  projectiles.length = 0;
}

function clearHeartRain() {
  for (const drop of heartDrops) {
    scene.remove(drop.mesh);
  }
  heartDrops.length = 0;
}

function spawnHeartRain(count: number) {
  for (let i = 0; i < count; i += 1) {
    const drop = createHeartMesh(0.14 + Math.random() * 0.12, 0xff4f78);
    drop.position.set((Math.random() - 0.5) * 36, 9 + Math.random() * 12, (Math.random() - 0.5) * 36);
    drop.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    scene.add(drop);
    heartDrops.push({
      mesh: drop,
      velocity: new THREE.Vector3((Math.random() - 0.5) * 0.7, -1.5 - Math.random() * 1.8, (Math.random() - 0.5) * 0.7),
      spin: new THREE.Vector3(Math.random() * 2, Math.random() * 2, Math.random() * 2),
    });
  }
}

function throwHeart() {
  if (gameState !== "playing" || throwCooldown > 0) {
    return;
  }

  const heart = createHeartMesh(0.2, 0xff4f78);
  const aimDirection = getReticleAimDirection();
  const cameraSide = getCameraSide();
  const side = cameraSide.clone().multiplyScalar(0.35);
  const origin = player.position.clone().add(new THREE.Vector3(0, 2.35, 0)).add(side).add(aimDirection.clone().multiplyScalar(0.7));
  const aimPoint = getReticleAimPoint(aimDirection);
  const direction = aimPoint.sub(origin).normalize();
  heart.position.copy(origin);
  heart.rotation.y = yaw;
  scene.add(heart);
  projectiles.push({
    mesh: heart,
    velocity: direction.multiplyScalar(20),
    life: 2.2,
  });
  throwCooldown = 0.32;
}

function getAimDirection() {
  const direction = new THREE.Vector3(
    Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(yaw) * Math.cos(pitch),
  );
  return direction.normalize();
}

function getReticleAimDirection() {
  const x = (RETICLE_LEFT_PERCENT / 100) * 2 - 1;
  const y = -(RETICLE_TOP_PERCENT / 100) * 2 + 1;
  return new THREE.Vector3(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
}

function getReticleAimPoint(direction: THREE.Vector3) {
  reticleRaycaster.set(camera.position, direction);
  const hits = reticleRaycaster.intersectObject(opponent, true);

  if (hits.length > 0) {
    return hits[0].point.clone();
  }

  return camera.position.clone().add(direction.clone().multiplyScalar(THROW_AIM_DISTANCE));
}

function getCameraSide() {
  return new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
}

function update(delta: number) {
  if (gameState === "playing") {
    throwCooldown = Math.max(0, throwCooldown - delta);
    updatePlayer(delta);
    updateAI(delta);
    updateProjectiles(delta);
  }

  if (gameState === "playing" || gameState === "ended") {
    updateCamera();
  }

  updateHeartRain(delta);
}

function updatePlayer(delta: number) {
  playerVelocity.set(0, 0, 0);
  cameraForward.set(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
  cameraRight.crossVectors(worldUp, cameraForward).normalize();

  if (keys.has("KeyW")) playerVelocity.add(cameraForward);
  if (keys.has("KeyS")) playerVelocity.sub(cameraForward);
  if (keys.has("KeyA")) playerVelocity.add(cameraRight);
  if (keys.has("KeyD")) playerVelocity.sub(cameraRight);

  if (playerVelocity.lengthSq() > 0) {
    playerVelocity.normalize().multiplyScalar(7.2 * delta);
    moveWithCollisions(player, playerVelocity);
    player.rotation.y = yaw;
  }
}

function moveWithCollisions(object: THREE.Object3D, movement: THREE.Vector3) {
  const original = object.position.clone();
  object.position.x = clamp(object.position.x + movement.x, -33, 33);
  object.position.z = clamp(object.position.z + movement.z, -33, 33);
  object.updateMatrixWorld(true);
  playerBounds.setFromObject(object).expandByScalar(-0.18);

  for (const obstacle of obstacles) {
    if (playerBounds.intersectsBox(obstacle.box)) {
      object.position.copy(original);
      return;
    }
  }
}

function updateAI(delta: number) {
  aiTimer -= delta;

  if (aiTimer <= 0 || Math.random() < 0.008) {
    pickAIDirection();
  }

  tempVec.copy(aiDirection).multiplyScalar(9.6 * delta);
  const original = opponent.position.clone();
  opponent.position.x = clamp(opponent.position.x + tempVec.x, -29, 29);
  opponent.position.z = clamp(opponent.position.z + tempVec.z, -29, 29);
  if (aiDirection.lengthSq() > 0) {
    opponent.rotation.y = Math.atan2(aiDirection.x, aiDirection.z);
  }
  opponent.updateMatrixWorld(true);
  opponentBounds.setFromObject(opponent).expandByScalar(-0.16);

  const blocked = obstacles.some((obstacle) => opponentBounds.intersectsBox(obstacle.box));

  if (blocked || opponent.position.distanceTo(player.position) < 2.8) {
    opponent.position.copy(original);
    pickAIDirection();
  }

  const bob = Math.sin(elapsedTime * 4) * 0.025;
  opponent.position.y = bob;
}

function pickAIDirection() {
  aiTimer = 1.1 + Math.random() * 2.1;
  const angle = Math.random() * Math.PI * 2;
  aiDirection.set(Math.sin(angle), 0, Math.cos(angle)).normalize();
}

function updateProjectiles(delta: number) {
  opponentBounds.setFromObject(opponent).expandByScalar(0.75);

  for (let i = projectiles.length - 1; i >= 0; i -= 1) {
    const projectile = projectiles[i];
    projectile.life -= delta;
    projectile.mesh.position.addScaledVector(projectile.velocity, delta);
    projectile.mesh.rotation.y += delta * 8;
    projectile.mesh.rotation.z += delta * 4;
    projectile.velocity.y -= 1.4 * delta;

    tempBox.setFromObject(projectile.mesh);

    if (tempBox.intersectsBox(opponentBounds)) {
      scene.remove(projectile.mesh);
      projectiles.splice(i, 1);
      hits += 1;
      updateScore();
      spawnHitBurst(projectile.mesh.position);

      if (hits >= hitTarget && !opponentHeartEyes) {
        endGame();
      }

      continue;
    }

    const hitObstacle = obstacles.some((obstacle) => tempBox.intersectsBox(obstacle.box));

    if (projectile.life <= 0 || hitObstacle || projectile.mesh.position.y < 0.2) {
      scene.remove(projectile.mesh);
      projectiles.splice(i, 1);
    }
  }
}

function spawnHitBurst(origin: THREE.Vector3) {
  for (let i = 0; i < 10; i += 1) {
    const drop = createHeartMesh(0.08 + Math.random() * 0.06, 0xff6f91);
    drop.position.copy(origin);
    drop.position.y += Math.random() * 0.7;
    scene.add(drop);
    heartDrops.push({
      mesh: drop,
      velocity: new THREE.Vector3((Math.random() - 0.5) * 4, 2.2 + Math.random() * 2.2, (Math.random() - 0.5) * 4),
      spin: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
    });
  }
}

function updateHeartRain(delta: number) {
  for (let i = heartDrops.length - 1; i >= 0; i -= 1) {
    const drop = heartDrops[i];
    drop.mesh.position.addScaledVector(drop.velocity, delta);
    drop.mesh.rotation.x += drop.spin.x * delta;
    drop.mesh.rotation.y += drop.spin.y * delta;
    drop.mesh.rotation.z += drop.spin.z * delta;
    drop.velocity.y -= 2.8 * delta;

    if (drop.mesh.position.y < -1) {
      scene.remove(drop.mesh);
      heartDrops.splice(i, 1);
    }
  }

  if (gameState === "ended" && heartDrops.length < 80) {
    spawnHeartRain(10);
  }
}

function updateCamera() {
  if (gameState === "ended") {
    updateEndCamera();
    return;
  }

  const target = player.position.clone().add(new THREE.Vector3(0, 2.75, 0));
  const direction = getAimDirection();
  const side = getCameraSide();
  const cameraOffset = direction.clone().multiplyScalar(-8.1).add(side.multiplyScalar(0.85));
  cameraOffset.y += 1.95;
  camera.position.copy(target).add(cameraOffset);
  camera.lookAt(target.add(direction.multiplyScalar(10)));
}

function updateEndCamera() {
  const target = opponent.position.clone().add(new THREE.Vector3(0, 3.22, 0));
  const front = new THREE.Vector3(Math.sin(opponent.rotation.y), 0, Math.cos(opponent.rotation.y)).normalize();
  const side = new THREE.Vector3(Math.cos(opponent.rotation.y), 0, -Math.sin(opponent.rotation.y)).normalize();
  camera.position.copy(target).add(front.multiplyScalar(4.8)).add(side.multiplyScalar(0.7));
  camera.position.y += 0.55;
  camera.lookAt(target);
}

function animate() {
  requestAnimationFrame(animate);
  const now = performance.now() / 1000;
  const delta = Math.min(now - lastFrameTime, 0.033);
  lastFrameTime = now;
  elapsedTime += delta;
  update(delta);
  renderer.render(scene, camera);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

window.addEventListener("keydown", (event) => {
  keys.add(event.code);

  if (event.code === "Space") {
    event.preventDefault();
    throwHeart();
  }
});

window.addEventListener("keyup", (event) => {
  keys.delete(event.code);
});

window.addEventListener("mousemove", (event) => {
  if (gameState !== "playing" || document.pointerLockElement !== renderer.domElement) {
    return;
  }

  yaw -= event.movementX * 0.0024;
  pitch = clamp(pitch - event.movementY * 0.0022, -0.74, 0.48);
});

renderer.domElement.addEventListener("click", () => {
  if (gameState === "playing") {
    requestPointerLock();
    throwHeart();
  }
});

document.querySelectorAll<HTMLButtonElement>("[data-character]").forEach((button) => {
  button.addEventListener("click", () => {
    const character = button.dataset.character === "flora" ? "flora" : "rufus";
    startGame(character);
  });
});

quickStartButton.addEventListener("click", () => {
  startGame(selectedCharacter);
});
