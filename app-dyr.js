/* Barnas reisekart — hovedlogikk */
(function () {
  "use strict";

  var STORE_KEY = "barnas_reisekart_v1";
  var THEME_KEY = "barnas_reisekart_theme";
  var FLAG = function (iso, w) { return "https://flagcdn.com/w" + (w || 40) + "/" + iso + ".png"; };

  // ---- State ----
  var places = [];
  var theme = localStorage.getItem(THEME_KEY) || "pastell";

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) { places = JSON.parse(raw); return true; }
    } catch (e) {}
    return false;
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(places)); } catch (e) {}
  }

  // ---- DOM ----
  var $ = function (s) { return document.querySelector(s); };
  var stage = $("#stage");
  var svg = $("#map");
  var markerLayer = $("#markers");
  var tooltip = $("#tooltip");

  // ---- d3 / map ----
  var d3 = window.d3;
  var svgNS = "http://www.w3.org/2000/svg";
  var projection = d3.geoNaturalEarth1();
  var pathGen = d3.geoPath(projection);
  var countriesFeatures = [];
  var nameToIso = {};
  var W = 0, H = 0;
  var gWorld = null;
  var zoom = null;
  var currentTransform = d3.zoomIdentity;

  // Hele verden — inkludert Antarktis og Polhavet
  var FRAME = { type: "Polygon", coordinates: [[[-178, -84], [178, -84], [178, 84], [-178, 84], [-178, -84]]] };

  // Pynt: søte dyr, trær og fjell plassert på ekte koordinater. [lng, lat, emoji, størrelse]
  var DECOR = [
    // Nord-Amerika
    [-100,71,"🐻‍❄️",24],[-116,60,"🦌",24],[-100,33,"🦬",26],[-122,47,"🌲",20],[-74,53,"🌲",18],[-110,31,"🌵",20],[-90,29,"🐊",22],[-132,58,"🦅",22],[-42,71,"❄️",18],
    // Mellom-Amerika
    [-86,14,"🦜",18],
    // Sør-Amerika
    [-66,3,"🦜",24],[-50,1,"🐆",24],[-73,0,"🐒",20],[-57,4,"🌴",20],[-64,-24,"🦩",24],[-70,-34,"🏔️",22],[-58,-40,"🐧",16],
    // Europa
    [16,61,"🦌",20],[30,63,"🐻",22],[5,44,"🏔️",20],[28,58,"🌲",18],[3,49,"🦊",20],
    // Afrika
    [15,-6,"🦁",30],[29,1,"🐘",28],[31,-4,"🦒",26],[26,-13,"🦓",22],[30,-23,"🦏",22],[19,-3,"🦛",20],[33,13,"🐊",20],[14,21,"🐪",24],[23,-28,"🌴",20],[8,-2,"🌴",18],
    // Asia
    [104,32,"🐼",28],[80,21,"🐯",24],[101,14,"🐒",20],[110,42,"🐫",24],[85,31,"🏔️",22],[78,25,"🦚",20],[98,61,"🌲",20],[122,53,"🌲",18],[131,46,"🐻",20],[95,9,"🐘",22],
    // Australia
    [117,-24,"🦘",28],[147,-33,"🐨",22],[135,-14,"🐊",20],[145,-19,"🌴",18],
    // Antarktis
    [-30,-75,"🐧",22],[78,-73,"🐧",20],[125,-72,"🦭",20],
    // Hav
    [-12,-2,"🐳",28],[-40,-28,"🐢",22],[-30,38,"🐟",16],[-46,12,"🐠",16],
    [-150,18,"🐋",26],[-122,2,"🐬",22],[-112,-26,"🐬",20],[-158,-18,"🐢",20],[-140,42,"🐟",16],
    [171,8,"🦈",24],[164,-13,"🐠",16],
    [73,-12,"🐙",26],[82,2,"🪼",20],[88,-26,"🐠",16],[60,-32,"🐢",18],
    [40,-58,"🐋",22],[-22,-52,"🦭",18],
    [30,77,"🐋",18]
  ];
  // Verdensdeler (mørk tekst på land) og hav (lys tekst)
  var LABELS = [
    { x:-100, y:47, c:"land", s:23, l:["Nord-","Amerika"] },
    { x:-60, y:-13, c:"land", s:16, l:["Sør-","Amerika"] },
    { x:18, y:48, c:"land", s:16, l:["Europa"] },
    { x:95, y:46, c:"land", s:30, l:["Asia"] },
    { x:13, y:11, c:"land", s:27, l:["Afrika"] },
    { x:134, y:-27, c:"land", s:18, l:["Australia"] },
    { x:25, y:-76, c:"land", s:22, l:["Antarktis"] },
    { x:8, y:79, c:"ocean", l:["Polhavet"] },
    { x:-150, y:6, c:"ocean", l:["Stillehavet"] },
    { x:165, y:12, c:"ocean", l:["Stillehavet"] },
    { x:-34, y:27, c:"ocean", l:["Atlanterhavet"] },
    { x:78, y:-30, c:"ocean", l:["Indiahavet"] },
    { x:6, y:-62, c:"ocean", l:["Sørishavet"] }
  ];
  // Små bølgemerker i havet [lng, lat]
  var WAVES = [
    [-150,-5],[-135,30],[-120,-35],[-90,8],[-45,-12],[-35,45],[-20,-30],[-60,-50],
    [5,-40],[50,-15],[65,15],[90,-12],[110,-30],[150,-25],[165,30],[40,68],[-100,55],[125,8]
  ];
  // Myke mørkere havflater — fjernet for et rent, ensfarget hav
  var OCEAN_BLOBS = [];
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function buildNameLookup() {
    window.COUNTRIES.forEach(function (c) { nameToIso[c.en] = c.iso2; });
    var al = window.COUNTRY_NAME_ALIASES || {};
    Object.keys(al).forEach(function (en) {
      var iso = nameToIso[en];
      if (iso) al[en].forEach(function (alt) { nameToIso[alt] = iso; });
    });
  }

  function isoForFeature(f) {
    var n = (f.properties && (f.properties.name || f.properties.NAME)) || "";
    return nameToIso[n] || null;
  }

  function visitedIsoSet() {
    var s = {};
    places.forEach(function (p) { s[p.countryIso] = true; });
    return s;
  }

  function sizeStage() {
    var r = stage.getBoundingClientRect();
    W = Math.max(320, r.width);
    H = Math.max(320, r.height);
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("width", W);
    svg.setAttribute("height", H);
    projection.fitExtent([[6, 4], [W - 6, H - 4]], FRAME);
    if (zoom) zoom.translateExtent([[0, 0], [W, H]]);
  }

  function drawMap() {
    // ocean sphere
    var ocean = svg.querySelector("#ocean");
    var sphereD = pathGen({ type: "Sphere" });
    ocean.setAttribute("d", sphereD);
    svg.querySelector("#sphere-clip-path").setAttribute("d", sphereD);

    var visited = visitedIsoSet();
    var g = svg.querySelector("#countries");
    // (re)build paths once, update classes always
    if (!g.dataset.built) {
      var frag = document.createDocumentFragment();
      countriesFeatures.forEach(function (f) {
        var p = document.createElementNS(svgNS, "path");
        p.setAttribute("class", "country");
        f.__iso = isoForFeature(f);
        if (f.__iso) p.setAttribute("data-iso", f.__iso);
        f.__el = p;
        frag.appendChild(p);
      });
      g.appendChild(frag);
      g.dataset.built = "1";
    }
    countriesFeatures.forEach(function (f) {
      f.__el.setAttribute("d", pathGen(f) || "");
      if (f.__iso && visited[f.__iso]) f.__el.classList.add("visited");
      else f.__el.classList.remove("visited");
    });

    drawDecor();
    drawRoutes();
    placeMarkers();
  }

  // ---- pynt: dyr, etiketter, b\u00f8lger og myke havflater ----
  function shapeFn(seed, amp) {
    var rnd = mulberry32(seed);
    var fr = [2, 3, 5], am = [0.5, 0.32, 0.2];
    var harm = fr.map(function (f, i) {
      return { f: f, a: am[i] * (0.6 + 0.8 * rnd()), p: rnd() * Math.PI * 2 };
    });
    return function (th) {
      var h = 0;
      harm.forEach(function (k) { h += k.a * Math.sin(k.f * th + k.p); });
      return Math.max(0.4, 1 + amp * h);
    };
  }
  function blobPath(b) {
    var n = 60, d = "";
    for (var i = 0; i <= n; i++) {
      var th = (i % n) / n * Math.PI * 2;
      var rad = b.__f(th);
      var xy = projection([b.x + rad * b.rx * Math.cos(th), b.y + rad * b.ry * Math.sin(th)]);
      if (!xy) continue;
      d += (d ? "L" : "M") + xy[0].toFixed(1) + "," + xy[1].toFixed(1) + " ";
    }
    return d ? d + "Z" : "";
  }
  function drawDecor() {
    var blobG = svg.querySelector("#ocean-blobs");
    var waveG = svg.querySelector("#waves");
    var decorG = svg.querySelector("#decor");
    var labelG = svg.querySelector("#labels");
    if (!decorG.dataset.built) {
      OCEAN_BLOBS.forEach(function (b, i) {
        b.__f = shapeFn(i * 99991 + 7, 0.22);
        b.__el = blobG.appendChild(document.createElementNS(svgNS, "path"));
      });
      WAVES.forEach(function (w) {
        var p = document.createElementNS(svgNS, "path");
        p.setAttribute("d", "M-8,0 q4,-5 8,0 t8,0");
        w.__el = waveG.appendChild(p);
      });
      DECOR.forEach(function (o) {
        var t = document.createElementNS(svgNS, "text");
        t.setAttribute("font-size", o[3]);
        t.textContent = o[2];
        o.__el = decorG.appendChild(t);
      });
      LABELS.forEach(function (L) {
        var t = document.createElementNS(svgNS, "text");
        t.setAttribute("class", L.c === "ocean" ? "label-ocean" : "label-land");
        var fs = L.s || (L.c === "ocean" ? 21 : 26);
        t.setAttribute("font-size", fs);
        L.l.forEach(function (line, i) {
          var ts = document.createElementNS(svgNS, "tspan");
          ts.setAttribute("dy", i === 0 ? 0 : (fs * 1.02).toFixed(1));
          ts.textContent = line;
          t.appendChild(ts);
        });
        L.__fs = fs;
        L.__el = labelG.appendChild(t);
      });
      decorG.dataset.built = "1";
    }
    OCEAN_BLOBS.forEach(function (b) { b.__el.setAttribute("d", blobPath(b)); });
    WAVES.forEach(function (w) {
      var xy = projection([w[0], w[1]]);
      if (!xy) { w.__el.setAttribute("display", "none"); return; }
      w.__el.removeAttribute("display");
      w.__el.setAttribute("transform", "translate(" + xy[0].toFixed(1) + "," + xy[1].toFixed(1) + ")");
    });
    DECOR.forEach(function (o) {
      var xy = projection([o[0], o[1]]);
      if (!xy) { o.__el.setAttribute("display", "none"); return; }
      o.__el.removeAttribute("display");
      o.__el.setAttribute("x", xy[0].toFixed(1));
      o.__el.setAttribute("y", xy[1].toFixed(1));
    });
    LABELS.forEach(function (L) {
      var xy = projection([L.x, L.y]);
      if (!xy) { L.__el.setAttribute("display", "none"); return; }
      L.__el.removeAttribute("display");
      var y0 = xy[1] - (L.l.length - 1) * L.__fs * 1.02 / 2;
      L.__el.setAttribute("x", xy[0].toFixed(1));
      L.__el.setAttribute("y", y0.toFixed(1));
      Array.prototype.forEach.call(L.__el.querySelectorAll("tspan"), function (ts) {
        ts.setAttribute("x", xy[0].toFixed(1));
      });
    });
  }

  function drawRoutes() {
    var g = svg.querySelector("#routes");
    g.innerHTML = "";
    // sorted cities by date for a travel line (eventyr theme)
    var pts = places.slice().filter(function (p) { return p.lat != null; })
      .sort(function (a, b) { return (a.date || "") < (b.date || "") ? -1 : 1; });
    if (pts.length < 2) return;
    var d = "";
    pts.forEach(function (p, i) {
      var xy = projection([p.lng, p.lat]);
      if (!xy) return;
      d += (i === 0 ? "M" : "L") + xy[0].toFixed(1) + "," + xy[1].toFixed(1) + " ";
    });
    var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("class", "route");
    path.setAttribute("d", d);
    g.appendChild(path);
  }

  // ---- markers ----
  function placeMarkers() {
    // remove markers whose place is gone
    var ids = {};
    places.forEach(function (p) { ids[p.id] = true; });
    Array.prototype.forEach.call(markerLayer.children, function (el) {
      if (!ids[el.dataset.id]) el.remove();
    });

    places.forEach(function (p) {
      var el = markerLayer.querySelector('[data-id="' + p.id + '"]');
      if (!el) el = createMarker(p);
      positionMarker(el, p);
    });
  }

  function positionMarker(el, p) {
    var base = projection([p.lng, p.lat]);
    if (!base) { el.style.display = "none"; return; }
    var xy = currentTransform.apply(base);
    el.style.display = "";
    el.style.left = xy[0] + "px";
    el.style.top = xy[1] + "px";
  }

  function repositionMarkers() {
    Array.prototype.forEach.call(markerLayer.children, function (el) {
      var p = places.find(function (x) { return x.id === el.dataset.id; });
      if (p) positionMarker(el, p);
    });
  }

  function markerVisual(p) {
    var inner = '<div class="marker-inner">';
    inner += '<div class="balloon">';
    if (p.photo) {
      inner += '<img class="photo" src="' + p.photo + '" alt="">';
      inner += '<img class="flag-badge" src="' + FLAG(p.countryIso, 40) + '" alt="">';
    } else {
      inner += '<img class="flag-fill" src="' + FLAG(p.countryIso, 80) + '" alt="">';
    }
    if (p.home) inner += '<span class="home-heart">♥</span>';
    inner += '</div>';
    inner += '<div class="pointer"></div>';
    inner += '<div class="dot"></div>';
    inner += '</div>';
    return inner;
  }

  function createMarker(p) {
    var el = document.createElement("div");
    el.className = "marker new";
    el.dataset.id = p.id;
    el.innerHTML = markerVisual(p);
    markerLayer.appendChild(el);

    el.addEventListener("mouseenter", function () {
      showTooltip(p, el);
      el.style.zIndex = 50;
    });
    el.addEventListener("mouseleave", function () {
      hideTooltip();
      el.style.zIndex = "";
    });
    el.addEventListener("click", function (e) {
      if (el.__dragged) { el.__dragged = false; return; }
      openDetail(p);
    });
    enableDrag(el, p);
    el.addEventListener("animationend", function () { el.classList.remove("new"); });
    return el;
  }

  function refreshMarker(p) {
    var el = markerLayer.querySelector('[data-id="' + p.id + '"]');
    if (el) el.innerHTML = markerVisual(p);
  }

  function enableDrag(el, p) {
    var startX, startY, moved, dragging = false;
    el.addEventListener("pointerdown", function (e) {
      if (e.button !== 0) return;
      dragging = true; moved = false;
      startX = e.clientX; startY = e.clientY;
      el.setPointerCapture(e.pointerId);
      el.classList.add("dragging");
      hideTooltip();
    });
    el.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      if (Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) > 4) moved = true;
      if (!moved) return;
      var r = stage.getBoundingClientRect();
      el.style.left = (e.clientX - r.left) + "px";
      el.style.top = (e.clientY - r.top) + "px";
    });
    el.addEventListener("pointerup", function (e) {
      if (!dragging) return;
      dragging = false;
      el.classList.remove("dragging");
      if (moved) {
        el.__dragged = true;
        var r = stage.getBoundingClientRect();
        var world = currentTransform.invert([e.clientX - r.left, e.clientY - r.top]);
        var ll = projection.invert(world);
        if (ll) { p.lng = ll[0]; p.lat = ll[1]; save(); }
      }
    });
  }

  // ---- tooltip ----
  function showTooltip(p, el) {
    var title = p.name ? p.name : p.countryNo;
    var sub = p.name ? p.countryNo : "";
    tooltip.innerHTML = '<strong>' + esc(title) + '</strong>' +
      (sub ? '<span>' + esc(sub) + '</span>' : '') +
      (p.date ? '<em>' + formatDate(p.date) + '</em>' : '');
    tooltip.classList.add("show");
    var r = el.getBoundingClientRect();
    var sr = stage.getBoundingClientRect();
    tooltip.style.left = (r.left - sr.left + r.width / 2) + "px";
    tooltip.style.top = (r.top - sr.top - 8) + "px";
  }
  function hideTooltip() { tooltip.classList.remove("show"); }

  // ---- detail popup ----
  function openDetail(p) {
    var d = $("#detail");
    var title = p.name ? p.name : p.countryNo;
    var html = '<button class="detail-close" aria-label="Lukk">×</button>';
    html += '<div class="detail-media">';
    if (p.photo) html += '<img src="' + p.photo + '" alt="">';
    else html += '<img class="flagbig" src="' + FLAG(p.countryIso, 320) + '" alt="">';
    html += '</div>';
    html += '<div class="detail-body">';
    html += '<div class="detail-flagrow"><img src="' + FLAG(p.countryIso, 40) + '"><span>' + esc(p.countryNo) + '</span></div>';
    html += '<h3>' + esc(title) + '</h3>';
    if (p.date) html += '<p class="detail-date">📅 ' + formatDate(p.date) + '</p>';
    html += '<div class="detail-actions">';
    html += '<button class="btn-ghost" data-act="photo">' + (p.photo ? "Bytt bilde" : "Legg til bilde") + '</button>';
    html += '<button class="btn-danger" data-act="del">Fjern</button>';
    html += '</div></div>';
    d.innerHTML = html;
    d.classList.add("show");

    d.querySelector(".detail-close").onclick = closeDetail;
    d.querySelector('[data-act="del"]').onclick = function () {
      places = places.filter(function (x) { return x.id !== p.id; });
      save(); closeDetail(); drawMap(); updateCounts(true);
    };
    d.querySelector('[data-act="photo"]').onclick = function () {
      pickPhoto(function (dataUrl) {
        p.photo = dataUrl; save(); refreshMarker(p); openDetail(p);
      });
    };
  }
  function closeDetail() { $("#detail").classList.remove("show"); }

  function pickPhoto(cb) {
    var inp = document.createElement("input");
    inp.type = "file"; inp.accept = "image/*";
    inp.onchange = function () {
      if (inp.files && inp.files[0]) resizeImage(inp.files[0], cb);
    };
    inp.click();
  }

  // ---- counts ----
  function updateCounts(animate) {
    var isos = {}, cityCount = 0;
    places.forEach(function (p) {
      isos[p.countryIso] = true;
      if (p.name) cityCount++;
    });
    var nc = Object.keys(isos).length;
    countTo($("#count-countries"), nc, animate);
    countTo($("#count-cities"), cityCount, animate);
  }
  function countTo(el, to, animate) {
    var from = parseInt(el.textContent, 10) || 0;
    if (!animate || from === to) { el.textContent = to; return; }
    var t0 = performance.now(), dur = 600;
    function step(t) {
      var k = Math.min(1, (t - t0) / dur);
      var e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  // ---- add flow ----
  function openModal() {
    $("#modal").classList.add("show");
    $("#f-country").focus();
  }
  function closeModal() {
    $("#modal").classList.remove("show");
    $("#modal-form").reset();
    $("#photo-preview").style.backgroundImage = "";
    $("#photo-preview").classList.remove("has");
    pendingPhoto = null;
    $("#f-city").value = "";
    updateCityList();
  }
  var pendingPhoto = null;

  function buildCountryOptions() {
    var sel = $("#f-country");
    var list = window.COUNTRIES.slice().sort(function (a, b) {
      return a.no.localeCompare(b.no, "nb");
    });
    sel.innerHTML = '<option value="">Velg land …</option>' + list.map(function (c) {
      return '<option value="' + c.iso2 + '">' + c.no + '</option>';
    }).join("");
  }
  function updateCityList() {
    var iso = $("#f-country").value;
    var dl = $("#city-list");
    var cities = iso ? window.GEO.citiesForIso(iso) : [];
    dl.innerHTML = cities.map(function (c) {
      return '<option value="' + c.name + '">';
    }).join("");
  }

  function submitPlace(e) {
    e.preventDefault();
    var iso = $("#f-country").value;
    if (!iso) { flashField("#f-country"); return; }
    var country = window.GEO.countryByIso(iso);
    var cityName = $("#f-city").value.trim();
    var date = $("#f-date").value;

    var lat, lng, placedByCountry = false;
    if (cityName) {
      var hit = window.GEO.findCity(cityName, iso);
      if (hit) { lat = hit.lat; lng = hit.lng; }
      else { lat = country.lat; lng = country.lng; placedByCountry = true; }
    } else {
      lat = country.lat; lng = country.lng;
    }
    // liten spredning hvis flere på samme punkt
    var dup = places.filter(function (p) {
      return Math.abs(p.lat - lat) < 0.05 && Math.abs(p.lng - lng) < 0.05;
    }).length;
    if (dup) { lat += (Math.random() - 0.5) * 2.2; lng += (Math.random() - 0.5) * 2.6; }

    var place = {
      id: "p" + Date.now() + Math.floor(Math.random() * 999),
      type: cityName ? "city" : "country",
      name: cityName,
      countryIso: iso,
      countryNo: country.no,
      lat: lat, lng: lng,
      date: date || "",
      photo: pendingPhoto || null,
      createdAt: Date.now()
    };
    places.push(place);
    save();
    closeModal();
    drawMap();
    updateCounts(true);

    var el = markerLayer.querySelector('[data-id="' + place.id + '"]');
    if (el) {
      var xy = projection([place.lng, place.lat]);
      if (xy) { xy = currentTransform.apply(xy); burstConfetti(xy[0], xy[1]); }
    }
    if (placedByCountry) {
      showToast("«" + cityName + "» plassert i " + country.no + ". Dra nålen for å justere plasseringen ✋");
    }
  }

  function flashField(sel) {
    var el = $(sel);
    el.classList.add("flash");
    setTimeout(function () { el.classList.remove("flash"); }, 600);
  }

  // ---- photo resize ----
  function resizeImage(file, cb) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 520;
        var s = Math.min(1, max / Math.max(img.width, img.height));
        var w = Math.round(img.width * s), h = Math.round(img.height * s);
        var c = document.createElement("canvas");
        c.width = w; c.height = h;
        c.getContext("2d").drawImage(img, 0, 0, w, h);
        cb(c.toDataURL("image/jpeg", 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  // ---- confetti ----
  var conf = $("#confetti");
  var cctx = conf.getContext("2d");
  var particles = [];
  var confRunning = false;
  function sizeConfetti() {
    conf.width = stage.clientWidth; conf.height = stage.clientHeight;
  }
  function burstConfetti(x, y) {
    sizeConfetti();
    var colors = ["#ff9aa2", "#ffd6a5", "#fdffb6", "#caffbf", "#9bf6ff", "#bdb2ff", "#ffc6ff"];
    for (var i = 0; i < 60; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 2 + Math.random() * 6;
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 3,
        g: 0.12 + Math.random() * 0.1,
        size: 5 + Math.random() * 6,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3,
        color: colors[i % colors.length],
        life: 70 + Math.random() * 30
      });
    }
    if (!confRunning) { confRunning = true; requestAnimationFrame(tickConfetti); }
  }
  function tickConfetti() {
    cctx.clearRect(0, 0, conf.width, conf.height);
    particles = particles.filter(function (p) { return p.life > 0; });
    particles.forEach(function (p) {
      p.vy += p.g; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life--;
      cctx.save();
      cctx.translate(p.x, p.y); cctx.rotate(p.rot);
      cctx.fillStyle = p.color;
      cctx.globalAlpha = Math.max(0, Math.min(1, p.life / 40));
      cctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
      cctx.restore();
    });
    if (particles.length) requestAnimationFrame(tickConfetti);
    else { confRunning = false; cctx.clearRect(0, 0, conf.width, conf.height); }
  }

  // ---- toast ----
  var toastTimer;
  function showToast(msg) {
    var t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, 4200);
  }

  // ---- theme ----
  function setTheme(name) {
    theme = name;
    document.documentElement.setAttribute("data-theme", name);
    localStorage.setItem(THEME_KEY, name);
    Array.prototype.forEach.call(document.querySelectorAll("#theme-seg button"), function (b) {
      b.classList.toggle("active", b.dataset.theme === name);
    });
  }

  // ---- helpers ----
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  var MONTHS = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];
  function formatDate(iso) {
    var p = iso.split("-");
    if (p.length < 2) return iso;
    var d = p[2] ? parseInt(p[2], 10) + ". " : "";
    return d + MONTHS[parseInt(p[1], 10) - 1] + " " + p[0];
  }

  // ---- seed ----
  function seed() {
    var s = [
      { c: "no", city: "Oslo", date: "2023-05-17", home: true },
      { c: "se", city: "Stockholm", date: "2023-07-08" },
      { c: "dk", city: "Billund", date: "2024-04-02" },
      { c: "es", city: "Barcelona", date: "2024-10-12" },
      { c: "gr", city: "Kreta", date: "2025-08-03" }
    ];
    s.forEach(function (o) {
      var country = window.GEO.countryByIso(o.c);
      var hit = window.GEO.findCity(o.city, o.c);
      places.push({
        id: "p" + Math.random().toString(36).slice(2, 9),
        type: "city", name: o.city,
        countryIso: o.c, countryNo: country.no,
        lat: hit.lat, lng: hit.lng,
        date: o.date, photo: null, home: !!o.home,
        createdAt: Date.now()
      });
    });
    save();
  }

  // ---- zoom / pan ----
  function onZoom(event) {
    currentTransform = event.transform;
    if (gWorld) gWorld.setAttribute("transform", currentTransform.toString());
    repositionMarkers();
    hideTooltip();
  }
  function smoothZoom(factor) {
    var steps = 12, i = 0, per = Math.pow(factor, 1 / steps);
    var sel = d3.select(svg);
    (function tick() {
      sel.call(zoom.scaleBy, per);
      if (++i < steps) requestAnimationFrame(tick);
    })();
  }
  function setupZoom() {
    gWorld = svg.querySelector("#world");
    zoom = d3.zoom().scaleExtent([1, 9]).translateExtent([[0, 0], [W, H]]).on("zoom", onZoom);
    d3.select(svg).call(zoom);
    $("#zoom-in").onclick = function () { smoothZoom(1.8); };
    $("#zoom-out").onclick = function () { smoothZoom(1 / 1.8); };
    $("#zoom-reset").onclick = function () { d3.select(svg).call(zoom.transform, d3.zoomIdentity); };
  }

  // ---- init ----
  function init() {
    buildNameLookup();
    setTheme(theme);
    buildCountryOptions();

    // events
    $("#btn-add").onclick = openModal;
    $("#modal-close").onclick = closeModal;
    $("#modal-cancel").onclick = closeModal;
    $("#modal").addEventListener("click", function (e) {
      if (e.target.id === "modal") closeModal();
    });
    $("#modal-form").addEventListener("submit", submitPlace);
    $("#f-country").addEventListener("change", updateCityList);
    $("#f-photo-btn").onclick = function () {
      pickPhoto(function (dataUrl) {
        pendingPhoto = dataUrl;
        var pv = $("#photo-preview");
        pv.style.backgroundImage = "url(" + dataUrl + ")";
        pv.classList.add("has");
      });
    };
    Array.prototype.forEach.call(document.querySelectorAll("#theme-seg button"), function (b) {
      b.onclick = function () { setTheme(b.dataset.theme); };
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { closeModal(); closeDetail(); }
    });

    var resizeT;
    window.addEventListener("resize", function () {
      clearTimeout(resizeT);
      resizeT = setTimeout(function () { sizeStage(); drawMap(); }, 120);
    });

    if (!load()) seed();

    // load world atlas
    var ATLAS = "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json";
    fetch(ATLAS).then(function (r) { return r.json(); }).then(function (topo) {
      countriesFeatures = window.topojson.feature(topo, topo.objects.countries).features;
      $("#loading").style.display = "none";
      sizeStage();
      setupZoom();
      drawMap();
      updateCounts(false);
    }).catch(function () {
      $("#loading").innerHTML = "Klarte ikke å laste kartet. Sjekk nettforbindelsen og last siden på nytt.";
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
