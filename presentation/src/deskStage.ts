import * as T from 'three';

const stations = [-3.15, 0, 3.15];
const paperPath = [
  [-3.28, .22, .2, .15],
  [-.2, .22, .35, -.16],
  [2.9, .22, .18, .12],
  [3.85, .45, -.55, -.08],
  [0, 1.7, .35, 0],
];
const cameraPath = [
  [-2.8, 7, 6.9, -1.45],
  [-.25, 7.5, 7, 0],
  [3.3, 6.55, 6.1, 2.15],
  [4.45, 5.8, 5.9, 2.9],
  [0, 7.9, 7.2, 0],
];

function sheetTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 512;
  const context = canvas.getContext('2d')!;
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  function draw(signatures: number) {
    const paint = context.createLinearGradient(0, 0, 384, 512);
    paint.addColorStop(0, '#fffdf3');
    paint.addColorStop(1, '#e8ddc8');
    context.fillStyle = paint;
    context.fillRect(0, 0, 384, 512);
    context.fillStyle = '#0b625d';
    context.fillRect(27, 26, 83, 40);
    context.fillStyle = '#fff';
    context.font = 'bold 24px sans-serif';
    context.fillText('PEW', 41, 55);
    context.fillStyle = '#192d41';
    context.font = 'bold 37px sans-serif';
    context.fillText('Staff request', 26, 119);
    context.fillStyle = '#a6afa9';
    for (let i = 0; i < 6; i++) context.fillRect(26, 157 + i * 24, i % 2 ? 262 : 309, 4);
    context.strokeStyle = '#8ca4a2';
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(26, 366);
    context.lineTo(352, 366);
    context.moveTo(26, 452);
    context.lineTo(352, 452);
    context.stroke();
    context.strokeStyle = '#126e78';
    context.lineWidth = 6;
    context.lineCap = 'round';
    for (let i = 0; i < signatures; i++) {
      const y = 352 + i * 85;
      context.beginPath();
      context.moveTo(38, y);
      context.bezierCurveTo(64, y - 8, 93, y - 68, 103, y - 31);
      context.bezierCurveTo(95, y + 15, 123, y - 19, 138, y - 25);
      context.bezierCurveTo(145, y - 30, 135, y + 8, 193, y - 13);
      context.stroke();
    }
    texture.needsUpdate = true;
  }
  draw(0);
  return { texture, draw };
}

export function mountDeskStage(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  const scene = new T.Scene();
  scene.background = new T.Color('#0f2337');
  scene.fog = new T.Fog('#0f2337', 12, 29);
  const camera = new T.PerspectiveCamera(36, 1, .15, 40);
  const fill = new T.HemisphereLight('#c6e5ff', '#29425c', 2.05);
  const key = new T.DirectionalLight('#ffebca', 2.15);
  key.position.set(-4, 9, 4);
  key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 5, bottom: -5, near: .35, far: 24 });
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.normalBias = .04;
  const focusLight = new T.PointLight('#8be7dd', 19, 7, 2);
  scene.add(fill, key, focusLight);
  const geometries: T.BufferGeometry[] = [];
  const materials: T.Material[] = [];
  const box = (color: string, width: number, height: number, depth: number, x: number, y: number, z: number, castShadow = true) => {
    const geometry = new T.BoxGeometry(width, height, depth);
    const material = new T.MeshStandardMaterial({ color, roughness: .78 });
    geometries.push(geometry);
    materials.push(material);
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };

  box('#193047', 45, .12, 32, 0, -.92, 0, false);
  const grid = new T.GridHelper(22, 44, '#66839a', '#66839a');
  grid.position.y = -.85;
  grid.material.transparent = true;
  grid.material.opacity = .16;
  geometries.push(grid.geometry);
  materials.push(grid.material);
  scene.add(grid);
  for (const [i, x] of stations.entries()) {
    box('#354e64', 2.78, .18, 2.58, x, .09, 0);
    box(['#40a89e', '#5c83ae', '#b99262'][i], 2.76, .034, .08, x, .19, 1.27);
    box('#182b40', 2.36, .77, 2.22, x, -.4, 0);
    box('#172b3c', 1.04, .42, .16, x - .49, .67, -.82);
    box('#4f8c95', .88, .29, .045, x - .49, .69, -.725, false);
    box('#222e38', .34, .38, .27, x - .49, .36, -.79);
    box('#8aa0b4', .52, .035, .31, x - .7, .205, -.42, false);
    const pen = box('#c6a56f', .48, .052, .058, x + .87, .219, .64);
    pen.rotation.y = .32;
    const cupGeometry = new T.CylinderGeometry(.16, .14, .26, 20);
    const cupMaterial = new T.MeshStandardMaterial({ color: '#5a879a', roughness: .6 });
    const cup = new T.Mesh(cupGeometry, cupMaterial);
    cup.position.set(x + .98, .31, -.81);
    cup.castShadow = true;
    geometries.push(cupGeometry);
    materials.push(cupMaterial);
    scene.add(cup);
  }
  box('#365267', .95, .10, .94, 3.87, .23, -.54);
  box('#5f8799', .95, .16, .07, 3.87, .30, -.1);
  box('#526f84', .07, .16, .88, 4.31, .30, -.55);

  const stack = ['#cad9ea', '#e3dacd', '#ead6bd', '#d3e2e3'].map((color, i) =>
    box(color, .94, .036, 1.07, 2.95 + i * .022, .247 + i * .036, .18));
  for (const [i, page] of stack.entries()) page.rotation.y = [.18, -.17, .22, -.12][i];

  const { texture, draw } = sheetTexture();
  const paperGeometry = new T.PlaneGeometry(.87, 1.16);
  paperGeometry.rotateX(-Math.PI / 2);
  const paperMaterial = new T.MeshStandardMaterial({ map: texture, side: T.DoubleSide, roughness: .84 });
  const paper = new T.Mesh(paperGeometry, paperMaterial);
  paper.castShadow = true;
  paper.receiveShadow = true;
  geometries.push(paperGeometry);
  materials.push(paperMaterial);
  scene.add(paper);

  let target = 0;
  let current = 0;
  let renderedSignatures = 0;
  let oldTime = 0;
  let frame = 0;
  const lerp = T.MathUtils.lerp;

  function render() {
    const from = Math.min(3, Math.floor(current));
    const fraction = current - from;
    const t = fraction * fraction * (3 - 2 * fraction);
    const a = paperPath[from], b = paperPath[from + 1];
    const c = cameraPath[from], d = cameraPath[from + 1];
    const lift = Math.sin(Math.PI * fraction) * (from === 0 || from === 1 ? .9 : .45);
    paper.position.set(lerp(a[0], b[0], t), lerp(a[1], b[1], t) + lift, lerp(a[2], b[2], t));
    paper.rotation.set(.14 * Math.sin(Math.PI * fraction), lerp(a[3], b[3], t), -.14 * Math.sin(Math.PI * fraction));
    focusLight.position.set(paper.position.x - .3, 2.8, paper.position.z + .6);
    camera.position.set(lerp(c[0], d[0], t), lerp(c[1], d[1], t), lerp(c[2], d[2], t));
    camera.lookAt(lerp(c[3], d[3], t), 0, 0);

    const signatures = current >= 2.82 ? 2 : current >= .86 ? 1 : 0;
    if (signatures !== renderedSignatures) {
      draw(signatures);
      renderedSignatures = signatures;
    }
    for (const [i, sheet] of stack.entries()) {
      const drop = T.MathUtils.clamp((current - 1.67 - i * .055) / .22, 0, 1);
      sheet.visible = drop > 0;
      sheet.position.y = .247 + i * .036 + (1 - drop) * (1 - drop) * 2.4;
    }
    renderer.render(scene, camera);
  }

  function tick(time: number) {
    frame = 0;
    const dt = oldTime ? Math.min(.05, (time - oldTime) / 1000) : 1 / 60;
    oldTime = time;
    current = T.MathUtils.damp(current, target, 8, dt);
    if (Math.abs(current - target) <= .001) current = target;
    render();
    if (current !== target) frame = requestAnimationFrame(tick);
    else oldTime = 0;
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (width && height) {
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      render();
    }
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  return {
    move(progress: number) {
      target = progress;
      if (!frame && target !== current) frame = requestAnimationFrame(tick);
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
      texture.dispose();
      key.shadow.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
