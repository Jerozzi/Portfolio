const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const alphabet = "01[]{}+*=#@%/\\";
const effects = Array.from(document.querySelectorAll("[data-cyber]"), prepareEffect);
let frame = null;
let layoutDirty = true;
let lastScheduledStart = -Infinity;
let departure = null;

const chapterLinks = Array.from(document.querySelectorAll('.site-header nav a[href^="#"]'), (link) => ({
  link,
  section: document.getElementById(link.hash.slice(1)),
})).filter(({ section }) => section);


function clamp(value) {
  return Math.max(0, Math.min(1, value));
}

function prepareEffect(element) {
  const hiddenAncestor = element.closest('[aria-hidden="true"]');
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node.textContent.trim() && node.parentElement.closest('[aria-hidden="true"]') === hiddenAncestor
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);

  const words = [];
  const letters = [];
  for (const node of nodes) {
    const fragment = document.createDocumentFragment();

    for (const token of node.textContent.match(/\s+|\S+/g)) {
      if (!token.trim()) {
        fragment.append(token);
        continue;
      }

      const word = document.createElement("span");
      word.className = "cyber-word";
      const original = document.createElement("span");
      original.className = "cyber-original";
      original.textContent = token;
      const display = document.createElement("span");
      display.className = "cyber-display";
      display.setAttribute("aria-hidden", "true");
      const glyphs = Array.from(token, (character) => {
        const letter = document.createElement("span");
        letter.className = "cyber-letter";
        const fixed = document.createElement("span");
        fixed.className = "cyber-fixed";
        fixed.textContent = character;
        const noise = document.createElement("span");
        noise.className = "cyber-noise";
        letter.append(fixed, noise);
        display.append(letter);

        const glyph = { letter, noise, length: character.length, index: letters.length, phase: "" };
        letters.push(glyph);
        return glyph;
      });
      word.append(original, display);
      fragment.append(word);
      words.push({ word, original, display, glyphs });
    }

    node.replaceWith(fragment);
  }

  element.dataset.cyberState = "waiting";
  return {
    element,
    words,
    letters,
    duration: Number(element.dataset.cyberDuration) || Math.min(1120, 380 + letters.length * 9),
    start: null,
    tick: -1,
    measured: false,
    finished: false,
  };
}

function positionLetters(effect) {
  const range = document.createRange();
  const positions = [];

  for (const { word, original, glyphs } of effect.words) {
    const origin = word.getBoundingClientRect().left;
    const text = original.firstChild;
    let offset = 0;

    for (const { letter, length } of glyphs) {
      range.setStart(text, offset);
      offset += length;
      range.setEnd(text, offset);
      const bounds = range.getBoundingClientRect();
      positions.push({ letter, offset: bounds.left - origin, width: bounds.width });
    }
  }

  for (const { letter, offset, width } of positions) {
    letter.style.setProperty("--offset", offset + "px");
    letter.style.setProperty("--width", width + "px");
  }
  effect.measured = true;
}

function finish(effect) {
  if (effect.finished) return;

  effect.finished = true;
  delete effect.element.dataset.cyberState;
  for (const { display } of effect.words) display.remove();
}

function resetEffect(effect) {
  effect.finished = false;
  effect.measured = false;
  effect.start = null;
  effect.tick = -1;
  effect.element.dataset.cyberState = "waiting";

  for (const { word, display } of effect.words) {
    if (!display.parentNode) word.append(display);
  }
  for (const glyph of effect.letters) {
    glyph.phase = "";
    delete glyph.letter.dataset.phase;
  }
}

function paintLetters(effect, progress, tick) {
  if (!effect.measured) positionLetters(effect);
  effect.element.dataset.cyberState = "active";

  for (const glyph of effect.letters) {
    const order = glyph.index / Math.max(1, effect.letters.length - 1);
    const jitter = ((glyph.index * 17 + 3) % 11) / 10;
    const start = order * .17 + jitter * .11;
    const lock = .19 + order * .49 + jitter * .24;
    const phase = progress >= lock ? "fixed" : progress >= start ? "shifting" : "";

    if (phase !== glyph.phase) {
      glyph.phase = phase;
      glyph.letter.dataset.phase = phase;
    }

    if (phase === "shifting") {
      const symbol = (glyph.index * 7 + tick * (5 + glyph.index % 4)) % alphabet.length;
      glyph.noise.textContent = alphabet[symbol];
    }
  }
}

function scramble(effect, time) {
  const elapsed = time - effect.start;
  if (elapsed < 0) return true;
  if (elapsed >= effect.duration) {
    finish(effect);
    return false;
  }

  const tick = Math.floor(elapsed / 33);
  if (tick !== effect.tick) {
    paintLetters(effect, elapsed / effect.duration, tick);
    effect.tick = tick;
  }
  return true;
}

function updateChapterMotion(viewport) {
  const marker = Math.max(110, viewport * .31);
  const current = chapterLinks.filter(({ section }) => section.getBoundingClientRect().top <= marker).at(-1);
  for (const entry of chapterLinks) {
    if (entry === current) {
      if (entry.link.getAttribute("aria-current") !== "location") entry.link.setAttribute("aria-current", "location");
    } else if (entry.link.getAttribute("aria-current") === "location") {
      entry.link.removeAttribute("aria-current");
    }
  }

}

function scheduleVisibleEffects(time, viewport) {
  const atBottom = window.scrollY >= document.documentElement.scrollHeight - viewport - 2;
  const visible = [];

  for (const effect of effects) {
    if (effect.finished || effect.start !== null || effect.element.closest("[hidden]")) continue;
    const bounds = effect.element.getBoundingClientRect();

    if (bounds.bottom <= 0) {
      finish(effect);
    } else if (bounds.top <= viewport * 0.98 || (atBottom && bounds.top <= viewport)) {
      visible.push({ effect, top: bounds.top });
    }
  }

  visible.sort((first, second) => first.top - second.top);
  let rowTop = -Infinity;

  for (const { effect, top } of visible) {
    if (top - rowTop >= 12) {
      rowTop = top;
      lastScheduledStart = Math.max(time, lastScheduledStart + 75);
    }
    effect.start = lastScheduledStart;
  }
}

function initializeCursor() {
  const pointer = window.matchMedia("(any-hover: hover) and (any-pointer: fine)");
  const root = document.documentElement;
  const cursor = document.createElement("span");
  cursor.className = "portfolio-cursor";
  cursor.setAttribute("aria-hidden", "true");
  for (const className of ["cursor-glow", "cursor-arrow"]) {
    const layer = document.createElement("span");
    layer.className = className;
    cursor.append(layer);
  }
  document.body.append(cursor);

  let cursorFrame = null;
  let lastMove;
  let previousTime = null;
  let trailX;
  let trailY;

  function hide() {
    if (cursorFrame !== null) window.cancelAnimationFrame(cursorFrame);
    cursorFrame = null;
    previousTime = null;
    trailX = undefined;
    root.classList.remove("cursor-visible");
  }

  function paint(time) {
    cursorFrame = null;
    const { clientX, clientY, target } = lastMove;
    const elapsed = previousTime === null ? 16 : Math.min(50, time - previousTime);
    previousTime = time;

    if (trailX === undefined || reducedMotion.matches) {
      trailX = clientX;
      trailY = clientY;
    }

    const follow = 1 - Math.exp(-elapsed / 30);
    trailX += (clientX - trailX) * follow;
    trailY += (clientY - trailY) * follow;
    const dx = trailX - clientX;
    const dy = trailY - clientY;
    const distance = Math.hypot(dx, dy);
    const scale = distance > 0 ? Math.min(1, 8 / distance) : 1;

    cursor.style.transform = "translate3d(" + clientX + "px, " + clientY + "px, 0)";
    cursor.style.setProperty("--trail-x", (dx * scale).toFixed(2) + "px");
    cursor.style.setProperty("--trail-y", (dy * scale).toFixed(2) + "px");
    cursor.style.setProperty("--cursor-blur", Math.min(3.75, 2.3 + distance * .07).toFixed(2) + "px");
    cursor.toggleAttribute("data-interactive", !!target.closest("a[href], button:not(:disabled), [role=button]"));
    root.classList.add("cursor-visible");

    if (distance > .15) cursorFrame = window.requestAnimationFrame(paint);
    else previousTime = null;
  }

  window.addEventListener("pointermove", (event) => {
    if (!pointer.matches || event.pointerType !== "mouse" || !(event.target instanceof Element)) {
      hide();
      return;
    }

    lastMove = event;
    if (cursorFrame === null) cursorFrame = window.requestAnimationFrame(paint);
  }, { passive: true });

  window.addEventListener("pointerout", (event) => {
    if (!event.relatedTarget) hide();
  });
  window.addEventListener("blur", hide);
  document.addEventListener("visibilitychange", hide);
  pointer.addEventListener("change", hide);
}

function beginDeparture(href) {
  const visible = effects.filter(({ element }) => {
    const bounds = element.getBoundingClientRect();
    return !element.closest("[hidden]") && bounds.bottom > 0 && bounds.top < window.innerHeight;
  }).sort((first, second) => first.element.getBoundingClientRect().top - second.element.getBoundingClientRect().top);

  document.body.classList.add("page-leaving");
  for (const effect of visible) {
    resetEffect(effect);
    paintLetters(effect, 1, 0);
  }

  departure = { href, visible, start: null };
  requestUpdate();
}

function animateDeparture(time) {
  if (departure.start === null) departure.start = time;
  const elapsed = time - departure.start;
  const tick = Math.floor(elapsed / 28);
  const duration = 390;

  for (const [index, effect] of departure.visible.entries()) {
    const delay = Math.min(110, index * 22);
    const progress = 1 - clamp((elapsed - delay) / duration);
    paintLetters(effect, progress, tick);
  }

  if (reducedMotion.matches || elapsed >= duration + Math.min(110, departure.visible.length * 22)) {
    window.location.assign(departure.href);
  } else {
    requestUpdate();
  }
}

function update(time) {
  frame = null;
  if (departure) {
    animateDeparture(time);
    return;
  }
  const viewport = window.innerHeight;
  const measure = layoutDirty;
  layoutDirty = false;

  if (measure) {
    updateChapterMotion(viewport);

    if (!reducedMotion.matches) scheduleVisibleEffects(time, viewport);
  }

  let running = false;
  for (const effect of effects) {
    if (effect.finished) continue;

    if (reducedMotion.matches) {
      finish(effect);
    } else if (effect.start !== null && scramble(effect, time)) {
      running = true;
    }
  }

  if (running) requestUpdate();
}

function requestUpdate() {
  if (frame === null) frame = window.requestAnimationFrame(update);
}

function layoutChanged() {
  layoutDirty = true;
  requestUpdate();
}

window.addEventListener("scroll", layoutChanged, { passive: true });
window.addEventListener("resize", () => {
  for (const effect of effects) effect.measured = false;
  layoutChanged();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted && departure) {
    departure.visible.forEach(finish);
    departure = null;
    document.body.classList.remove("page-leaving");
  }
  layoutChanged();
});
window.addEventListener("hashchange", layoutChanged);
reducedMotion.addEventListener("change", layoutChanged);
document.addEventListener("focusin", (event) => {
  const effect = effects.find((candidate) => candidate.element === event.target);
  if (effect && !departure) finish(effect);
});

document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-page-link]");
  if (!link || event.defaultPrevented || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || reducedMotion.matches) return;

  event.preventDefault();
  if (!departure) beginDeparture(link.href);
});

function initializeSignal(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const run = canvas.closest(".cover-run");
  const stage = canvas.parentElement;
  const header = document.querySelector(".site-header");
  const caption = run?.querySelector(".signal-caption");
  const opening = run?.querySelector(".cover-copy");
  const mint = "#6bffd6", pink = "#ff93bb", ice = "#caffee";
  const W = 440, H = 264;
  const ease = n => {const t=clamp(n); return t*t*(3-2*t);};
  const mix = (a,b,t) => a+(b-a)*t;

  // Sample the three drawings once. Each character keeps its destination
  // while the drawings turn, separate and register on the same page.
  function drawPlate(g, layer, full) {
    g.save();
    g.strokeStyle = [mint,pink,ice][layer]; g.fillStyle=g.strokeStyle; g.lineWidth=1.6;
    function rule(x,y,u,v){g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.stroke();}
    if (layer===0) {
      g.strokeRect(2,2,W-4,H-4);
      for (let x=22;x<W;x+=44) rule(x,14,x,H-14);
      for (let y=21;y<H;y+=37) rule(14,y,W-14,y);
    } else if (layer===1) {
      g.strokeRect(2,2,W-4,H-4);g.strokeRect(14,15,412,33);
      g.strokeRect(14,64,205,158);g.strokeRect(230,64,196,158);
      for(let y=81;y<205;y+=18) rule(27,y,170+(y%3)*10,y);
      rule(15,238,424,238);
    } else {
      if(full){g.fillStyle="#202a30";g.fillRect(0,0,W,H);g.fillStyle="#effbf6";}
      g.strokeRect(1,1,W-2,H-2);
      g.font="bold 22px Georgia";g.fillText("forma.",18,32);
      g.font="11px Consolas, monospace";g.fillText("STUDIO CREATIVO",327,30);
      rule(17,45,423,45);
      g.font="bold 58px Arial";g.fillText("Forme",16,132);
      g.font="italic 58px Georgia";g.fillText("libere.",19,184);
      for(let i=0;i<5;i++){
        g.save();g.translate(264+i*26,136-i*3);g.rotate(.26);
        const depth=47+19*Math.sin(Math.PI*i/4);
        if(full){const sheen=g.createLinearGradient(-17,0,17,0);sheen.addColorStop(0,"#428c79");sheen.addColorStop(.4,"#cbffef");sheen.addColorStop(.63,mint);sheen.addColorStop(1,"#286154");g.fillStyle=sheen;}
        g.beginPath();g.ellipse(0,0,17,depth,0,0,2*Math.PI);g.fill();g.restore();
      }
      rule(18,225,422,225);g.font="11px Consolas, monospace";g.fillText("IDENTITÀ VISIVA  /  DESIGN EDITORIALE",18,248);
    }
    g.restore();
  }
  const plates = [], points = [];
  for(let layer=0;layer<3;layer++){
    const sheet=document.createElement("canvas");sheet.width=W;sheet.height=H;
    const brush=sheet.getContext("2d");drawPlate(brush,layer,false);
    const pixels=brush.getImageData(0,0,W,H).data, list=[];
    for(let y=1;y<H;y+=2)for(let x=1;x<W;x+=2)if(pixels[(y*W+x)*4+3]>55)list.push([x,y]);
    points.push(list);plates.push(sheet);
  }
  const finished=document.createElement("canvas");finished.width=W*2;finished.height=H*2;
  const finalBrush=finished.getContext("2d");finalBrush.scale(2,2);drawPlate(finalBrush,2,true);
  const atlas=document.createElement("canvas"), glyphs=".:+x#";
  const stamps=atlas.getContext("2d");atlas.width=72;atlas.height=60;
  [mint,pink,ice].forEach((color,row)=>{
    stamps.font="bold 12px Consolas, monospace";stamps.textBaseline="top";stamps.fillStyle=color;
    [...glyphs].forEach((glyph,i)=>stamps.fillText(glyph,i*14,row*18));
  });
  // Compose the entire glyph field in one bitmap, then layer it between the
  // plate drawings. Glyph coverage, palette and wave coefficients are cached.
  const field = document.createElement("canvas");
  const fieldCtx = field.getContext("2d");
  const cover = run?.querySelector(".cover");
  const phrase = caption?.querySelector("h2");
  const description = caption?.querySelector("p");
  let w=1,h=1,narrow=false,visible=true,frame=0,last=null,time=0;
  let mouse=0,follow=0,bands=[],previousCaption="";
  let pixels, words, glyphCache, density=1, margin=0, glyphSize=1;
  let startY=0, travel=1, progress=0, initialized=false;

  function cacheGlyphs() {
    glyphSize=clamp(w/1250)*3.2+(narrow?3.7:4);
    density=Math.min(devicePixelRatio||1,1.5,1600/w);
    const sw=Math.max(2,Math.round(glyphSize*density));
    const sh=Math.max(3,Math.round(glyphSize*1.28*density));
    margin=Math.max(sw,sh);
    field.width=Math.ceil(w*density)+2*margin;
    field.height=Math.ceil(h*density)+2*margin;
    pixels=fieldCtx.createImageData(field.width,field.height);
    words=new Uint32Array(pixels.data.buffer);
    const tile=document.createElement("canvas");
    tile.width=sw;tile.height=sh;
    const brush=tile.getContext("2d",{willReadFrequently:true});
    glyphCache=Array.from({length:3},(_,color)=>Array.from({length:glyphs.length},(_,glyph)=>{
      brush.clearRect(0,0,sw,sh);
      brush.drawImage(atlas,glyph*14,color*18,14,18,0,0,sw,sh);
      const rgba=brush.getImageData(0,0,sw,sh);
      const packed=new Uint32Array(rgba.data.buffer);
      const stamps=[];
      for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){
        const i=y*sw+x;
        if(rgba.data[i*4+3]>8)stamps.push({offset:y*field.width+x,rgba:packed[i]});
      }
      return stamps;
    }));
  }
  function resize(){
    if(run){
      startY=window.scrollY+run.getBoundingClientRect().top-header.offsetHeight;
      travel=Math.max(1,run.offsetHeight-cover.offsetHeight);
    }
    const box=canvas.getBoundingClientRect();
    w=Math.max(1,box.width);h=Math.max(1,box.height);
    narrow=w<650;
    const dpr=Math.min(devicePixelRatio||1,2);
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);
    cacheGlyphs();
    const cols=narrow?88:148;
    bands=Array.from({length:25},(_,band)=>Array.from({length:cols},(_,i)=>{
      const layer=band%3, list=points[layer], index=Math.floor(((i+(Math.floor(band/3)*cols))*.61803398875%1)*list.length);
      const f=i/(cols-1), envelope=.30+.68*Math.exp(-((f-.72)**2)/.048);
      const angleA=f*11+band*.12+.7, angleB=f*19+band*.1;
      const ampA=h*(narrow?.115:.155)*envelope, ampB=h*.052*envelope;
      return {point:list[index],layer,f,x:f*(w-glyphSize),base:h*(run?(narrow?.67:.685):.55)+(band-12)*Math.min(2.7,w*.0025),
        sinA:ampA*Math.sin(angleA),cosA:ampA*Math.cos(angleA),sinB:ampB*Math.sin(angleB),cosB:ampB*Math.cos(angleB),
        glyph:(i+2*band)%5,color:band<3?1:band%4===0?2:0};
    }));
    queue();
  }
  function queue(){if(!frame&&visible&&!document.hidden)frame=requestAnimationFrame(draw);}
  function draw(now){
    frame=0;if(!visible||document.hidden)return;
    const elapsed=last===null?16:Math.min(80,now-last);
    if(!reducedMotion.matches)time+=elapsed*.00048;
    follow+=(mouse-follow)*(1-Math.exp(-elapsed/120));
    const target=run&&!reducedMotion.matches?clamp((window.scrollY-startY)/travel):0;
    // Ease wheel notches without replacing the browser's native scrolling.
    if(!initialized || last===null || reducedMotion.matches || Math.abs(target-progress)>.55) progress=target;
    else progress+=(target-progress)*(1-Math.exp(-elapsed/48));
    if(Math.abs(target-progress)<.00025)progress=target;
    last=now;initialized=true;
    const opened=ease((progress-.06)/.47), flat=ease((progress-.59)/.32), print=ease((progress-.84)/.12);
    if(run){
      const intro=String(1-ease((progress-.1)/.24));
      const fadeTitle=ease(Math.abs(progress-.76)/.043);
      const arrival=String(ease((progress-.27)/.17)*fadeTitle);
      if(opening.style.opacity!==intro) opening.style.opacity=intro;
      if(caption.style.opacity!==arrival) caption.style.opacity=arrival;
      const phase=progress<.76?"exploded":"assembled";
      if(phase!==previousCaption){
        phrase.innerHTML=phase==="exploded"?"Anatomia di<br>una pagina.":"Forma<br>Studio.";
        description.textContent=phase==="exploded"?"Griglia, contenuti e interfaccia.":"Concept di identità e web design editoriale.";
        previousCaption=phase;
      }
      if(caption.inert!==(progress<.4))caption.inert=progress<.4;
      if(opening.inert!==(progress>.32))opening.inert=progress>.32;
    }
    ctx.clearRect(0,0,w,h);
    const centerX=w*(narrow?.50:.695),centerY=h*(narrow?.65:.52);
    const scale=Math.min(w*(narrow?.85:.49)/W,h*(narrow?.44:.68)/H);
    const spread=scale*(narrow?44:65)*(1-flat);
    const transforms=[0,1,2].map(layer=>{
      const z=layer-1, a=scale*mix(.86,1,flat), b=-scale*.21*(1-flat), c=scale*.36*(1-flat),d=scale*mix(.60,1,flat);
      return {a,b,c,d,x:centerX+z*spread*.30-a*W/2-c*H/2,y:centerY-z*spread-b*W/2-d*H/2};
    });
    function paintSheet(sheet,layer,alpha){
      if(alpha<=0)return;const m=transforms[layer];ctx.save();ctx.globalAlpha=alpha;ctx.transform(m.a,m.b,m.c,m.d,m.x,m.y);ctx.drawImage(sheet,0,0,W,H);ctx.restore();
    }
    for(let layer=0;layer<3;layer++)paintSheet(plates[layer],layer,opened*(1-print)*(layer===2?.22:.16)*(1-flat*.9));
    if(print<1){
      words.fill(0);
      const angle=time+follow*.3;
      const ca=Math.cos(angle),sa=Math.sin(angle),cb=Math.cos(angle*.75),sb=Math.sin(angle*.75);
      for(const band of bands){
        for(const p of band){
          const m=transforms[p.layer];
          const targetX=m.x+m.a*p.point[0]+m.c*p.point[1],targetY=m.y+m.b*p.point[0]+m.d*p.point[1];
          const k=ease((progress-.06-.045*p.f)/.43);
          const waveY=p.base+p.sinA*ca+p.cosA*sa+p.sinB*cb-p.cosB*sb;
          const x=Math.round(mix(p.x,targetX,k)*density)+margin;
          const y=Math.round(mix(waveY,targetY,k)*density)+margin;
          if(x<0 || y<0 || x>=field.width-margin || y>=field.height-margin)continue;
          const offset=y*field.width+x;
          const stamp=glyphCache[k>.6?p.layer:p.color][p.glyph];
          for(let i=0;i<stamp.length;i++)words[offset+stamp[i].offset]=stamp[i].rgba;
        }
      }
      fieldCtx.putImageData(pixels,0,0);
      ctx.globalAlpha=1-print;
      ctx.drawImage(field,-margin/density,-margin/density,field.width/density,field.height/density);
    }
    ctx.globalAlpha=1;paintSheet(finished,2,print);
    if(!reducedMotion.matches&&(progress<.54 || progress!==target))queue();
  }
  canvas.closest("section").addEventListener("pointermove",e=>{if(e.pointerType==="mouse")mouse=clamp(e.clientX/innerWidth)*2-1;});
  const geometry=new ResizeObserver(resize);
  geometry.observe(stage);
  if(run){geometry.observe(run);geometry.observe(header);}
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;if(!visible)last=null;queue();}).observe(canvas);
  window.addEventListener("scroll",queue,{passive:true});
  document.addEventListener("visibilitychange",()=>{last=null;queue();});
  function configure(){if(run)document.body.classList.toggle("animated-cover",!reducedMotion.matches);queue();}
  reducedMotion.addEventListener("change",configure);
  configure();resize();
}
document.querySelectorAll(".sculpture canvas").forEach(initializeSignal);
document.querySelectorAll(".notes").forEach(note => {
  let effect;
  note.addEventListener("toggle", () => {
    if (!note.open || reducedMotion.matches) {
      if (effect) finish(effect);
      return;
    }
    if (!effect) {
      effect = prepareEffect(note.querySelector("p"));
      effects.push(effect);
    } else resetEffect(effect);
    effect.start = performance.now();
    requestUpdate();
  });
});

function initializeMethod(specimen) {
  const panel = specimen.querySelector(".mini-window");
  const copy = specimen.querySelector(".mini-layout > div");
  const art = specimen.querySelector(".mini-art");
  const cursors = ["mint", "pink"].map(color => {
    const cursor = document.createElement("i");
    cursor.className = "builder-pointer " + color;
    specimen.append(cursor);
    return cursor;
  });
  let animations = [];
  let visible = false;
  let pending = true;
  let requestedStage = specimen.dataset.stage;
  function stop() {
    animations.forEach(animation => animation.cancel());
    animations = [];
  }
  function build() {
    stop();
    specimen.dataset.stage = requestedStage;
    if (!visible || reducedMotion.matches) return;
    pending = false;
    const origin = specimen.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    const text = copy.getBoundingClientRect();
    const image = art.getBoundingClientRect();
    const right = document.documentElement.clientWidth - origin.left + 32;
    const left = -origin.left - 32;
    const distance = right - (box.left - origin.left);
    const gripX = box.left - origin.left + box.width * .28;
    const gripY = box.top - origin.top + 8;
    const tx = text.left - origin.left, ty = text.top - origin.top + text.height / 2;
    const ax = image.left - origin.left, ay = image.top - origin.top;
    const landing = "cubic-bezier(.22,.68,.26,1)";
    const translate = (x,y) => "translate3d("+x+"px,"+y+"px,0)";
    function route(cursor, stops) {
      const duration = stops.at(-1)[0];
      animations.push(cursor.animate(stops.map(([time,x,y,easing]) => ({
        offset:time/duration, transform:translate(x,y), opacity:1, easing:easing || "ease-in-out"
      })), {duration,fill:"both"}));
    }
    function reveal(element, from, delay, duration) {
      animations.push(element.animate([{clipPath:from},{clipPath:"inset(0)"}],
        {delay,duration,easing:"ease-in-out",fill:"backwards"}));
    }
    reveal(copy,"inset(0 100% 0 0)",1150,600);
    reveal(art,"inset(0 100% 100% 0)",950,790);
    animations.push(panel.animate([{transform:translate(distance,-20)},{transform:translate(0,0)}],
      {duration:840,easing:landing,fill:"backwards"}));
    route(cursors[0],[
      [0,gripX+distance,gripY-20,landing], [840,gripX,gripY],
      [1150,tx,ty], [1750,tx+text.width,ty], [2410,left,ty+46]
    ]);
    route(cursors[1],[
      [0,right,ay-50], [460,right,ay-50], [950,ax,ay],
      [1740,ax+image.width,ay+image.height], [2310,right,ay+image.height-32]
    ]);
    animations.at(-2).onfinish = () => { if (pending && visible) build(); };
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && pending) build();
  }, {threshold:.28}).observe(specimen);
  document.querySelectorAll(".step").forEach((step,index) => step.addEventListener("toggle", () => {
    if (!step.open || requestedStage === String(index)) return;
    const busy = animations.some(animation => animation.playState === "running");
    requestedStage = String(index);
    pending = true;
    if (!busy) build();
  }));
  reducedMotion.addEventListener("change",stop);
  window.addEventListener("resize",stop);
}
const specimen = document.querySelector(".specimen");
if (specimen) initializeMethod(specimen);

const revealProjects = new IntersectionObserver(entries=>{
  for (const {target,isIntersecting} of entries) {
    if (!isIntersecting) continue;
    revealProjects.unobserve(target);
    if (reducedMotion.matches) continue;
    const layer=target.querySelector(".scan");
    layer.textContent=Array.from({length:60},(_,y)=>Array.from({length:160},(_,x)=>{
      const wave=Math.sin(x*.13+y*.15)+Math.sin(x*.08-y*.31);
      return "  .:+#@"[Math.round((wave+2)*1.5)];
    }).join("")).join("\n");
    layer.classList.add("running");
    layer.addEventListener("animationend",()=>{layer.classList.remove("running");layer.textContent="";},{once:true});
  }
},{threshold:.17});
document.querySelectorAll(".preview-wrap").forEach(item=>revealProjects.observe(item));

const gallery = document.querySelector(".projects");
if (gallery) {
  const controls = document.querySelector(".gallery-controls");
  const [previous,next] = controls.querySelectorAll("button");
  const compact = window.matchMedia("(max-width:46rem)");
  const slides = Array.from(gallery.children);
  const offset = slide => slide.getBoundingClientRect().left-gallery.getBoundingClientRect().left;
  function currentSlide() {
    return slides.reduce((nearest,slide)=>Math.abs(offset(slide))<Math.abs(offset(nearest)) ? slide : nearest);
  }
  function syncGallery() {
    controls.hidden = !compact.matches;
    if (!compact.matches) return;
    const active = currentSlide();
    previous.disabled = active===slides[0]; next.disabled = active===slides.at(-1);
    layoutChanged();
  }
  function selectSlide(direction) {
    const index = slides.indexOf(currentSlide())+direction;
    if (!slides[index]) return;
    gallery.scrollBy({left:offset(slides[index]),behavior:reducedMotion.matches ? "instant" : "smooth"});
  }
  previous.addEventListener("click",()=>selectSlide(-1));
  next.addEventListener("click",()=>selectSlide(1));
  gallery.addEventListener("scroll",syncGallery,{passive:true});
  compact.addEventListener("change",syncGallery);
  syncGallery();
}

initializeCursor();
layoutChanged();
