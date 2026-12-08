// THUNDER CURL — input: keyboard + mouse, canvas-relative. The game loop
// polls this object; nothing here touches match state.
export function createInput(canvas) {
  const input = {
    keys: new Set(),
    mouseX: 640,
    mouseY: 360,
    mouseDown: false,
    mouseDownAt: 0,
    chargeStart: 0,
    pressed: new Set(), // edge-triggered keys, consumed by the loop
    clicked: false,
    clickX: 0,
    clickY: 0,
  };

  function canvasPos(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * 1280,
      y: ((e.clientY - r.top) / r.height) * 720,
    };
  }

  window.addEventListener("keydown", (e) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if ([" ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(e.key)) e.preventDefault();
    if (!input.keys.has(k)) input.pressed.add(k);
    input.keys.add(k);
  });
  window.addEventListener("keyup", (e) => {
    input.keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
  });
  canvas.addEventListener("mousemove", (e) => {
    const p = canvasPos(e);
    input.mouseX = p.x;
    input.mouseY = p.y;
  });
  canvas.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    const p = canvasPos(e);
    input.mouseDown = true;
    input.mouseX = p.x;
    input.mouseY = p.y;
    input.chargeStart = performance.now();
    input.clicked = true;
    input.clickX = p.x;
    input.clickY = p.y;
  });
  window.addEventListener("mouseup", (e) => {
    if (e.button === 0) input.mouseDown = false;
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  input.moveVector = function moveVector() {
    let x = 0;
    let y = 0;
    if (input.keys.has("a") || input.keys.has("ArrowLeft")) x -= 1;
    if (input.keys.has("d") || input.keys.has("ArrowRight")) x += 1;
    if (input.keys.has("w") || input.keys.has("ArrowUp")) y -= 1;
    if (input.keys.has("s") || input.keys.has("ArrowDown")) y += 1;
    const len = Math.hypot(x, y) || 1;
    return { x: x / len, y: y / len, active: x !== 0 || y !== 0 };
  };
  input.isDown = function isDown(k) {
    return input.keys.has(k);
  };
  input.wasPressed = function wasPressed(k) {
    return input.pressed.has(k);
  };
  input.endFrame = function endFrame() {
    input.pressed.clear();
    input.clicked = false;
  };
  // 0..1 charge while the mouse is held, from TUNE.chargeTime.
  input.charge = function charge(chargeTime) {
    if (!input.mouseDown) return 0;
    return Math.min(1, (performance.now() - input.chargeStart) / (chargeTime * 1000));
  };
  return input;
}
