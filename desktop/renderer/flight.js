/**
 * The book-opening moment: a cover lifts off the shelf, the room dims to its
 * colours, and it opens onto the page. Closing plays it backwards. Only
 * transforms and opacity move, so it stays smooth while the book loads.
 */
const PAPER_TILT = -104;
const flight = { active: false };

const calmMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function flightStage({ rect, cover, color, title, author }) {
  const path = ShelfCore.flightPath(rect, { width: innerWidth, height: innerHeight });
  const stage = document.createElement('div');
  stage.className = 'flight';
  stage.setAttribute('aria-hidden', 'true');
  const make = (className, parent = stage) => {
    const el = document.createElement('div');
    el.className = className;
    parent.appendChild(el);
    return el;
  };
  const room = make('flightRoom');
  room.style.backgroundColor = color;
  const page = make('flightPage');
  const words = make('flightWords');
  make('flightTitle', words).textContent = title;
  make('flightAuthor', words).textContent = author;
  const front = make('flightCover');
  front.style.backgroundColor = color;
  if (cover) {
    make('flightGlow', room).style.backgroundImage = `url("${cover}")`;
    const image = new Image();
    image.src = cover;
    front.appendChild(image);
  }
  for (const el of [page, front]) {
    el.style.width = `${path.width}px`;
    el.style.height = `${path.height}px`;
  }
  document.body.appendChild(stage);

  const at = (stop, scaleX = stop.scale, scaleY = stop.scale) =>
    `translate(${stop.x}px, ${stop.y}px) scale(${scaleX}, ${scaleY})`;
  const hinge = (stop, angle) =>
    `translate(${stop.x}px, ${stop.y}px) perspective(2000px) scale(${stop.scale}) rotateY(${angle}deg)`;
  const { shelf, centre, open } = path;
  return {
    stage,
    room,
    page,
    front,
    words,
    pageStops: [at(shelf), at(centre), at(open, open.pageScaleX, open.pageScaleY)],
    coverStops: [hinge(shelf, 0), hinge(centre, 0), hinge(open, PAPER_TILT)],
  };
}

const LIFT_EASE = 'cubic-bezier(0.3, 0, 0.2, 1)';
const OPEN_EASE = 'cubic-bezier(0.5, 0, 0.15, 1)';

/** Holds the last frame, and never leaves the caller waiting. */
function move(el, frames, duration, easing = 'ease') {
  return el.animate(frames, { duration, easing, fill: 'forwards' }).finished.catch(() => {});
}

/**
 * `load` runs once the shelf is out of sight and resolves when the first page
 * can be shown.
 */
async function flyOpen(look, load) {
  if (flight.active) return;
  if (calmMotion() || !look.rect.width) return load();
  flight.active = true;
  const f = flightStage(look);
  // The cover leaves its place on the shelf.
  look.el.style.visibility = 'hidden';
  try {
    const [p0, p1, p2] = f.pageStops;
    const [c0, c1, c2] = f.coverStops;
    move(f.room, { opacity: [0, 1] }, 340);
    move(f.page, { transform: [p0, p1] }, 400, LIFT_EASE);
    await move(f.front, { transform: [c0, c1] }, 400, LIFT_EASE);
    const loaded = Promise.resolve(load()).catch(() => {});
    move(f.page, { transform: [p1, p2] }, 560, OPEN_EASE);
    await move(f.front, { transform: [c1, c2] }, 560, OPEN_EASE);
    // Slow books show their title page meanwhile.
    f.words.classList.add('waiting');
    await Promise.race([loaded, new Promise((resolve) => setTimeout(resolve, 6000))]);
    await move(f.stage, { opacity: [1, 0] }, 240);
  } finally {
    f.stage.remove();
    look.el.style.visibility = '';
    flight.active = false;
  }
}

/**
 * `leave` swaps the reader for the shelf behind the page and returns the cover
 * to land on, or null when it is not on screen.
 */
async function flyClosed(look, leave) {
  if (flight.active) return;
  if (calmMotion()) {
    leave();
    return;
  }
  flight.active = true;
  const sheet = document.createElement('div');
  sheet.className = 'flight flightSheet';
  document.body.appendChild(sheet);
  let f = null;
  let target = null;
  try {
    await move(sheet, { opacity: [0, 1] }, 130);
    target = leave();
    if (!target) {
      await move(sheet, { opacity: [1, 0] }, 260);
      return;
    }
    target.style.visibility = 'hidden';
    f = flightStage({ ...look, rect: target.getBoundingClientRect() });
    const [p0, p1, p2] = f.pageStops;
    const [c0, c1, c2] = f.coverStops;
    f.room.style.opacity = '1';
    f.page.style.transform = p2;
    f.front.style.transform = c2;
    sheet.remove();
    move(f.page, { transform: [p2, p1] }, 400, OPEN_EASE);
    await move(f.front, { transform: [c2, c1] }, 400, OPEN_EASE);
    move(f.room, { opacity: [1, 0] }, 360);
    move(f.page, { transform: [p1, p0] }, 380, LIFT_EASE);
    await move(f.front, { transform: [c1, c0] }, 380, LIFT_EASE);
  } finally {
    if (target) target.style.visibility = '';
    sheet.remove();
    f?.stage.remove();
    flight.active = false;
  }
}
