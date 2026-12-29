"use strict";

const byId = (id) => document.getElementById(id);
const { films } = portfolio;
const stage = byId("reel-stage");
const titleLayer = byId("reel-titles");
const reelStatus = byId("reel-status");
const player = byId("player");
const playerReel = byId("player-reel");
const videoFrame = byId("video-frame");
const video = byId("film-video");
const videoError = byId("video-error");
const videoLink = byId("video-link");
const about = byId("about");
const aboutButton = byId("open-about");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const compactPlayer = window.matchMedia("(max-width: 760px)");
const mobileMedia = window.matchMedia("(max-width: 760px), (hover: none) and (pointer: coarse)");
const svgNamespace = "http://www.w3.org/2000/svg";

let activeIndex = 0;
let position = 0;
let destination = 0;
let coverWidth = 0;
let reelWidth = 0;
let pitch = 1;
let animationFrame = 0;
let drag = null;
let ignorePointerClick = false;
let wheelTimer = 0;
let wheelStart = 0;
let wheelDistance = 0;
let previewTimer = 0;
let previewIndex = -1;
let hasBrowsed = false;
let playerGesture = null;
let ignorePlayerClick = false;
let playerPosition = 0;
let playerTarget = 0;
let playerCardWidth = 1;
let playerCardHeight = 1;
let playerStepWidth = 1;
let playerAnimationFrame = 0;
const playerWheel = { time: -Infinity, distance: 0, stepped: false };

const wrap = (index) => ((index % films.length) + films.length) % films.length;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const assetPath = (folder, film, extension) => "assets/" + folder + "/film-" + film.id + "." + extension;
const videoPath = (film) => assetPath("videos", film, "mp4");
const viewingAsset = (folder, film, extension) => assetPath(mobileMedia.matches ? "mobile/" + folder : folder, film, extension);
const posterPath = (film) => viewingAsset("posters", film, mobileMedia.matches ? "webp" : "jpg");

function loadPoster(image, film) {
  if (image.hasAttribute("src")) return;
  if (mobileMedia.matches) {
    image.addEventListener("error", () => { image.src = assetPath("posters", film, "jpg"); }, { once: true });
  }
  image.src = posterPath(film);
}

function renderProfile() {
  byId("wordmark").textContent = portfolio.name;
  byId("local-wordmark").textContent = portfolio.localName;
  byId("gallery-subtitle").textContent = portfolio.role;
  document.title = portfolio.name + " · " + portfolio.localName + " | 视频作品集";
  byId("about-name").textContent = portfolio.name;
  byId("about-local-name").textContent = portfolio.localName;
  byId("about-role").textContent = portfolio.roleZh;

  for (const paragraph of portfolio.bio) {
    const line = document.createElement("p");
    line.textContent = paragraph;
    byId("about-bio").append(line);
  }
}

const posterTemplate = byId("poster-template");
const posters = films.map((film, index) => {
  const button = posterTemplate.content.firstElementChild.cloneNode(true);
  button.dataset.index = index;
  button.setAttribute("aria-label", "播放 " + film.title);
  button.tabIndex = -1;
  const image = button.querySelector("img");
  image.decoding = "async";
  if (index === 0) image.fetchPriority = "high";
  return button;
});
const posterImages = posters.map((poster) => poster.querySelector("img"));

const playerCards = films.map((film) => {
  const card = document.createElement("div");
  card.className = "player-card";
  card.dataset.film = film.id;
  card.setAttribute("aria-hidden", "true");

  const image = document.createElement("img");
  image.className = "player-card-cover";
  image.alt = "";
  image.decoding = "async";
  image.draggable = false;
  card.append(image);
  return card;
});
const playerImages = playerCards.map((card) => card.querySelector("img"));

const titles = films.map((film) => {
  const group = document.createElementNS(svgNamespace, "g");
  const text = document.createElementNS(svgNamespace, "text");
  text.setAttribute("font-size", "38");
  text.setAttribute("text-anchor", "middle");
  const path = document.createElementNS(svgNamespace, "textPath");
  path.setAttribute("href", "#title-arc");
  path.setAttribute("startOffset", "50%");
  path.textContent = film.title;
  text.append(path);
  group.append(text);
  return group;
});

const preview = document.createElement("video");
preview.className = "poster-preview";
preview.setAttribute("aria-hidden", "true");
preview.preload = "none";
preview.muted = true;
preview.defaultMuted = true;
preview.playsInline = true;

preview.addEventListener("playing", () => preview.classList.add("is-playing"));
preview.addEventListener("ended", () => preview.classList.remove("is-playing"));
preview.addEventListener("error", () => preview.classList.remove("is-playing"));

function stopPreview() {
  clearTimeout(previewTimer);
  preview.classList.remove("is-playing");
  if (preview.hasAttribute("src")) {
    preview.pause();
    preview.removeAttribute("src");
    preview.load();
    preview.remove();
  }
  previewIndex = -1;
}

function queuePreview() {
  clearTimeout(previewTimer);
  const connection = navigator.connection;
  if (reduceMotion.matches || connection?.saveData || document.hidden || player.open || about.open) return;
  if (mobileMedia.matches && (!hasBrowsed || ["slow-2g", "2g"].includes(connection?.effectiveType))) return;
  if (previewIndex === activeIndex) return;

  previewTimer = setTimeout(() => {
    stopPreview();
    previewIndex = activeIndex;
    const art = posters[activeIndex].querySelector(".poster-art");
    art.append(preview);
    preview.src = viewingAsset("previews", films[activeIndex], "mp4");
    preview.play().catch(() => {});
  }, 175);
}

function relativePosition(index, center = position) {
  const half = films.length / 2;
  return wrap(index - center + half) - half;
}

function drawReel() {
  posters.forEach((poster, index) => {
    const offset = relativePosition(index);
    const distance = Math.abs(offset);
    const x = Math.sin(offset * .29) * pitch / .29;
    const opacity = clamp(3 - distance, 0, 1) * (1 - Math.min(distance, 3) * .09);

    poster.style.setProperty("--poster-x", x.toFixed(2) + "px");
    poster.style.setProperty("--poster-angle", clamp(-offset * 16, -49, 49).toFixed(2) + "deg");
    poster.style.setProperty("--poster-opacity", opacity.toFixed(3));
    poster.style.setProperty("--poster-blur", clamp((distance - .38) * 1.38, 0, 2.8).toFixed(2) + "px");
    poster.style.setProperty("--layer", String(20 - Math.round(distance * 5)));

    const outside = opacity < .08 || Math.abs(x) - coverWidth / 2 > reelWidth / 2;
    if (!mobileMedia.matches || !outside || distance <= 1) loadPoster(posterImages[index], films[index]);
    if (poster.dataset.outside !== String(outside)) {
      poster.dataset.outside = String(outside);
      poster.setAttribute("aria-hidden", String(outside));
    }

    const title = titles[index];
    title.setAttribute("transform", "rotate(" + (offset * 78).toFixed(2) + " 300 300)");
    title.setAttribute("opacity", clamp((1.45 - distance) * 3, 0, 1).toFixed(3));
  });
}

function measureReel() {
  coverWidth = posters[0].offsetWidth;
  reelWidth = stage.clientWidth;
  pitch = Math.max(1, coverWidth + clamp(coverWidth * .038, 8, 18));
  drawReel();
}

function settleReel(target) {
  const focusWasInReel = stage.contains(document.activeElement);
  position = target;
  destination = target;
  if (wrap(target) !== activeIndex) hasBrowsed = true;
  activeIndex = wrap(target);
  drawReel();

  posters.forEach((poster, index) => {
    const current = index === activeIndex;
    poster.tabIndex = current ? 0 : -1;
    if (current) poster.setAttribute("aria-current", "true");
    else poster.removeAttribute("aria-current");
  });

  reelStatus.textContent = films[activeIndex].title;
  if (focusWasInReel) posters[activeIndex].focus({ preventScroll: true });
  queuePreview();
}

function stopMotion() {
  cancelAnimationFrame(animationFrame);
  animationFrame = 0;
  clearTimeout(wheelTimer);
  wheelTimer = 0;
  clearTimeout(previewTimer);
  if (mobileMedia.matches && previewIndex !== -1) stopPreview();
}

function moveTo(target, animate = true) {
  stopMotion();
  destination = target;
  const start = position;
  const distance = target - start;
  if (!animate || reduceMotion.matches || Math.abs(distance) < .001) {
    settleReel(target);
    return;
  }

  const duration = clamp(330 + Math.abs(distance) * 105, 360, 620);
  const startTime = performance.now();
  function advance(time) {
    const progress = clamp((time - startTime) / duration, 0, 1);
    position = start + distance * (1 - (1 - progress) ** 4);
    drawReel();
    if (progress < 1) {
      animationFrame = requestAnimationFrame(advance);
    } else {
      animationFrame = 0;
      settleReel(target);
    }
  }
  animationFrame = requestAnimationFrame(advance);
}

function browse(direction) {
  moveTo(Math.round(animationFrame ? destination : position) + direction);
}

function playFilm(index) {
  moveTo(wrap(index), false);
  stopPreview();

  const film = films[activeIndex];
  const title = byId("player-title");
  title.textContent = film.title;
  title.classList.toggle("is-long", film.title.length > 23);
  byId("player-meta").textContent = film.category + " · " + film.duration;
  byId("project-description-zh").textContent = film.descriptionZh;
  byId("project-description-en").textContent = film.description;
  player.scrollTop = 0;
  video.setAttribute("aria-label", film.title);
  videoError.hidden = true;
  videoLink.href = videoPath(film);
  video.poster = posterImages[activeIndex].currentSrc || posterPath(film);
  video.src = viewingAsset("videos", film, "mp4");

  playerCards.forEach((card, cardIndex) => {
    const playing = cardIndex === activeIndex;
    card.toggleAttribute("data-playing", playing);
    card.setAttribute("aria-hidden", String(!playing));
  });
  playerCards[activeIndex].append(videoFrame);

  if (!player.open) player.showModal();
  video.play().catch(() => {});
}

function openFilm(index) {
  cancelAnimationFrame(playerAnimationFrame);
  playerAnimationFrame = 0;
  playerPosition = index;
  playerTarget = index;
  playFilm(index);
  measurePlayerReel();
}

function bindSwipe(surface, { start, move, finish }, touchSurface = surface) {
  const supportsTouchEvents = "ontouchstart" in window || typeof TouchEvent === "function";
  let pointerId = null;
  let touchId = null;

  surface.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0 || touchId !== null) return;
    if (event.pointerType === "touch" && supportsTouchEvents) return;
    if (start(event.clientX, event.clientY, event.target, event.pointerType) !== false) {
      pointerId = event.pointerId;
    }
  });

  surface.addEventListener("pointermove", (event) => {
    if (pointerId !== event.pointerId || !move(event.clientX, event.clientY)) return;
    if (!surface.hasPointerCapture(pointerId)) surface.setPointerCapture(pointerId);
    event.preventDefault();
  });

  function finishPointer(event) {
    if (pointerId !== event.pointerId) return;
    pointerId = null;
    finish(event.clientX, event.type !== "pointerup");
  }

  window.addEventListener("pointerup", finishPointer);
  window.addEventListener("pointercancel", finishPointer);
  surface.addEventListener("lostpointercapture", finishPointer);

  if (!supportsTouchEvents) return;

  touchSurface.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1) {
      if (touchId !== null) finish(0, true);
      touchId = null;
      return;
    }
    if (pointerId !== null) return;
    const touch = event.changedTouches[0];
    touchId = start(touch.clientX, touch.clientY, event.target, "touch") === false
      ? null
      : touch.identifier;
  }, { capture: true, passive: true });

  function trackedTouch(event) {
    if (touchId === null) return;
    return Array.from(event.changedTouches).find((touch) => touch.identifier === touchId);
  }

  touchSurface.addEventListener("touchmove", (event) => {
    const touch = trackedTouch(event);
    if (touch && event.cancelable && move(touch.clientX, touch.clientY)) event.preventDefault();
  }, { capture: true, passive: false });

  function finishTouch(event) {
    const touch = trackedTouch(event);
    if (!touch) return;
    touchId = null;
    const swiped = finish(touch.clientX, event.type === "touchcancel");
    if (swiped && event.cancelable) event.preventDefault();
  }

  touchSurface.addEventListener("touchend", finishTouch, { capture: true, passive: false });
  touchSurface.addEventListener("touchcancel", finishTouch, { capture: true });
}

stage.addEventListener("click", (event) => {
  if (ignorePointerClick && event.detail > 0) return;
  const poster = event.target.closest(".poster");
  if (poster) openFilm(Number(poster.dataset.index));
});

function startReelDrag(x, y) {
  ignorePointerClick = false;
  drag = {
    x,
    y,
    lastX: x,
    lastTime: performance.now(),
    origin: position,
    velocity: 0,
    moving: false
  };
}

function moveReelDrag(x, y) {
  if (!drag) return false;
  const deltaX = x - drag.x;
  const deltaY = y - drag.y;
  if (!drag.moving) {
    if (Math.abs(deltaY) > 12 && Math.abs(deltaY) > Math.abs(deltaX)) {
      drag = null;
      return false;
    }
    if (Math.abs(deltaX) < 7 || Math.abs(deltaX) <= Math.abs(deltaY)) return false;
    stopMotion();
    drag.origin = position;
    drag.moving = true;
    stage.classList.add("is-dragging");
  }

  const now = performance.now();
  const elapsed = Math.max(1, now - drag.lastTime);
  const velocity = (x - drag.lastX) / elapsed;
  drag.velocity = drag.velocity * .45 + velocity * .55;
  drag.lastX = x;
  drag.lastTime = now;
  position = drag.origin - deltaX / pitch;
  drawReel();
  return true;
}

function finishReelDrag(_x, cancelled) {
  const gesture = drag;
  drag = null;
  if (!gesture?.moving) return false;

  ignorePointerClick = true;
  stage.classList.remove("is-dragging");
  const travel = position - gesture.origin;
  const releasedWhileMoving = performance.now() - gesture.lastTime < 110;
  const momentum = !cancelled && releasedWhileMoving
    ? clamp(-gesture.velocity * 115 / pitch, -.72, .72)
    : 0;
  let target = Math.round(position + momentum);
  const originIndex = Math.round(gesture.origin);
  if (!cancelled && target === originIndex && Math.abs(travel * pitch) > Math.min(48, pitch * .2)) {
    target += Math.sign(travel);
  }
  moveTo(target);
  return true;
}

bindSwipe(stage, { start: startReelDrag, move: moveReelDrag, finish: finishReelDrag }, stage.closest(".reel"));

stage.addEventListener("wheel", (event) => {
  if (event.ctrlKey || drag || player.open || about.open) return;
  const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
  const delta = horizontal ? event.deltaX : event.deltaY;
  if (!delta) return;
  event.preventDefault();

  if (!wheelTimer) {
    stopMotion();
    wheelStart = Math.round(position);
    wheelDistance = 0;
  }
  const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? pitch : 1;
  const travel = clamp(delta * units / pitch, -.9, .9);
  wheelDistance += travel;
  if (!reduceMotion.matches) {
    position += travel;
    drawReel();
  }

  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => {
    const projected = reduceMotion.matches ? wheelStart + wheelDistance : position;
    let target = Math.round(projected);
    if (target === wheelStart && Math.abs(wheelDistance) > .12) target += Math.sign(wheelDistance);
    moveTo(target);
  }, 125);
}, { passive: false });

function drawPlayerReel() {
  const narrow = compactPlayer.matches;
  playerCards.forEach((card, index) => {
    const offset = relativePosition(index, playerPosition);
    const distance = Math.abs(offset);
    const direction = Math.sign(offset);
    const near = Math.min(distance, 1);
    const far = Math.max(0, distance - 1);
    const x = direction * (near * playerStepWidth + far * playerCardWidth * .67);
    const y = -direction * playerCardHeight * (near * (narrow ? .205 : .233) + far * .285);
    const scale = 1 - near * (narrow ? .41 : .465) - far * .10;
    const brightness = 1 - near * (narrow ? .60 : .65) - far * .07;
    const blur = near * (narrow ? 2.4 : 2.9) + far * 1.6;

    if (distance < 2.85) loadPoster(playerImages[index], films[index]);
    card.style.setProperty("--screen-x", x.toFixed(2) + "px");
    card.style.setProperty("--screen-y", y.toFixed(2) + "px");
    card.style.setProperty("--screen-scale", scale.toFixed(3));
    card.style.setProperty("--screen-light", brightness.toFixed(3));
    card.style.setProperty("--screen-blur", blur.toFixed(2) + "px");
    card.style.setProperty("--screen-angle", clamp(-offset * 16, -43, 43).toFixed(2) + "deg");
    card.style.setProperty("--screen-opacity", clamp((2.85 - distance) * 1.5, 0, 1).toFixed(3));
    card.style.setProperty("--screen-layer", String(20 - Math.round(distance * 5)));
    card.toggleAttribute("data-curved", distance > .085);
  });
}

function measurePlayerReel() {
  if (!player.open) return;
  playerCardWidth = Math.max(1, playerCards[0].offsetWidth);
  playerCardHeight = Math.max(1, playerCards[0].offsetHeight);
  playerStepWidth = playerCardWidth * (compactPlayer.matches ? .83 : .97);
  drawPlayerReel();
}

function animatePlayerTo(target) {
  cancelAnimationFrame(playerAnimationFrame);
  playerAnimationFrame = 0;
  playerTarget = target;
  const start = playerPosition;
  const distance = target - start;

  if (reduceMotion.matches || Math.abs(distance) < .001) {
    playerPosition = target;
    drawPlayerReel();
    return;
  }

  const startTime = performance.now();
  const duration = clamp(245 + Math.abs(distance) * 95, 260, 380);
  function advance(time) {
    const progress = clamp((time - startTime) / duration, 0, 1);
    playerPosition = start + distance * (1 - (1 - progress) ** 3);
    drawPlayerReel();
    playerAnimationFrame = progress < 1 ? requestAnimationFrame(advance) : 0;
  }
  playerAnimationFrame = requestAnimationFrame(advance);
}

function stepPlayer(direction) {
  const target = playerTarget + direction;
  playFilm(target);
  measurePlayerReel();
  animatePlayerTo(target);
}

function startPlayerGesture(x, y, target, pointerType) {
  ignorePlayerClick = false;
  if (target.closest("button, a") || document.fullscreenElement || video.webkitDisplayingFullscreen) return false;
  if (pointerType === "mouse" && target.closest(".project-description")) return false;
  // Let the native controls handle drags on the video timeline and buttons.
  if (target === video && y > video.getBoundingClientRect().bottom - 62) return false;

  playerGesture = { x, y, moving: false, origin: playerPosition };
}

function movePlayerGesture(x, y) {
  if (!playerGesture) return false;
  const dx = x - playerGesture.x;
  const dy = y - playerGesture.y;

  if (!playerGesture.moving) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
      playerGesture = null;
      return false;
    }
    if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy) * 1.2) return false;
    cancelAnimationFrame(playerAnimationFrame);
    playerAnimationFrame = 0;
    playerGesture.origin = playerPosition;
    playerGesture.moving = true;
    player.classList.add("is-swiping");
  }

  if (!reduceMotion.matches) {
    playerPosition = clamp(playerGesture.origin - dx / playerStepWidth, playerTarget - 1, playerTarget + 1);
    drawPlayerReel();
  }
  return true;
}

function finishPlayerGesture(x, cancelled) {
  const gesture = playerGesture;
  playerGesture = null;
  if (!gesture?.moving) return false;

  ignorePlayerClick = true;
  player.classList.remove("is-swiping");
  const travel = x - gesture.x;
  const threshold = clamp(player.clientWidth * .11, 37, 75);
  if (!cancelled && Math.abs(travel) >= threshold) stepPlayer(-Math.sign(travel));
  else animatePlayerTo(playerTarget);
  return true;
}

bindSwipe(player, { start: startPlayerGesture, move: movePlayerGesture, finish: finishPlayerGesture });

byId("video-swipe-surface")?.addEventListener("click", () => {
  if (ignorePlayerClick || !player.open) return;
  if (video.paused) video.play().catch(() => {});
  else video.pause();
});

player.addEventListener("wheel", (event) => {
  if (event.ctrlKey || playerGesture || document.fullscreenElement || video.webkitDisplayingFullscreen) return;
  if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 1.2) return;
  event.preventDefault();
  const now = performance.now();
  if (now - playerWheel.time > 165) {
    playerWheel.distance = 0;
    playerWheel.stepped = false;
  }
  playerWheel.time = now;
  if (playerWheel.stepped) return;
  const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? player.clientWidth : 1;
  playerWheel.distance += event.deltaX * units;
  if (Math.abs(playerWheel.distance) >= 42) {
    playerWheel.stepped = true;
    stepPlayer(Math.sign(playerWheel.distance));
  }
}, { passive: false });

byId("close-player").addEventListener("click", () => player.close());

player.addEventListener("click", (event) => {
  if (ignorePlayerClick && event.detail > 0) {
    ignorePlayerClick = false;
    event.preventDefault();
    return;
  }
  if (event.target === player || event.target.classList.contains("player-shell")) player.close();
});

player.addEventListener("close", () => {
  playerGesture = null;
  ignorePlayerClick = false;
  playerWheel.time = -Infinity;
  cancelAnimationFrame(playerAnimationFrame);
  playerAnimationFrame = 0;
  player.classList.remove("is-swiping");
  video.pause();
  video.removeAttribute("src");
  video.removeAttribute("poster");
  video.load();
  posters[activeIndex].focus({ preventScroll: true });
  queuePreview();
});

video.addEventListener("error", () => {
  const source = video.getAttribute("src");
  if (!player.open || !source) return;
  const original = videoPath(films[activeIndex]);
  if (source !== original) {
    video.src = original;
    video.play().catch(() => {});
  } else {
    videoError.hidden = false;
  }
});

aboutButton.addEventListener("click", () => {
  moveTo(Math.round(position), false);
  stopPreview();
  about.showModal();
  about.scrollTop = 0;
});
byId("close-about").addEventListener("click", () => about.close());
about.addEventListener("click", (event) => {
  if (event.target === about) about.close();
});
about.addEventListener("close", () => {
  aboutButton.focus({ preventScroll: true });
  queuePreview();
});

document.addEventListener("keydown", (event) => {
  if (about.open || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.target instanceof Element && event.target.closest("video, input, textarea, select, [contenteditable]")) return;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;

  event.preventDefault();
  const direction = event.key === "ArrowRight" ? 1 : -1;
  if (player.open) stepPlayer(direction);
  else browse(direction);
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopPreview();
  else queuePreview();
});
reduceMotion.addEventListener("change", () => {
  if (reduceMotion.matches) stopPreview();
  else queuePreview();
});

renderProfile();
stage.append(...posters);
playerReel.append(...playerCards);
titleLayer.append(...titles);
for (const group of titles) {
  const text = group.firstElementChild;
  const length = text.getComputedTextLength();
  if (length > 345) text.setAttribute("font-size", String(38 * 345 / length));
}
measureReel();
settleReel(0);
new ResizeObserver(measureReel).observe(stage);
new ResizeObserver(measurePlayerReel).observe(playerReel);
