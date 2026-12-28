/* words.js: the words of the film, in the language of lang.js. They arrive on the beat and leave on a cut. */
window.Words = (() => {
  const L = window.NUIT.lang, TX = window.TEXT, host = document.getElementById("words");
  const el = (cls, html, id) => { const d = document.createElement("div"); d.className = cls; d.innerHTML = html; d.id = id; host.append(d); return d; };
  const lines = (a) => a.map((s) => `<span class="ln"><span>${s}</span></span>`).join("");
  function build(tl) {
    document.documentElement.lang = L;
    const sleep = el("title sleep", lines(TX.sleep[L]), "w-sleep"), dep = el("time dep", `<b>${TX.dep[L]}</b> Lyon`, "w-dep");
    const bed = el("title bed", lines(TX.bed[L]), "w-bed"), mark = el("mark", TX.name[L], "w-mark");
    const clock = el("clock", "19:40", "w-clock");
    const wake = el("title wake", lines(TX.wake[L]), "w-wake"), arr = el("time arr", `<b>${TX.arr[L]}</b> ${L === "fr" ? "Copenhague" : "Copenhagen"}`, "w-arr");
    const name = el("name", `<span>${TX.name[L]}</span>`, "w-name"), date = el("date", TX.date[L], "w-date"), route = el("route", TX.route[L], "w-route");
    const all = [sleep, dep, mark, bed, clock, wake, arr, name, date, route];
    gsap.set(all, { autoAlpha: 0 });
    all.forEach((n) => { const s = n.querySelectorAll(".ln > span, :scope > span:not(.ln)"); if (s.length) gsap.set(s, { yPercent: 135 }); });
    const rise = (node, t, stag = 0.14) => { const s = node.querySelectorAll(".ln > span, :scope > span:not(.ln)");
      tl.set(node, { autoAlpha: 1 }, t); if (s.length) tl.to(s, { yPercent: 0, duration: 0.55, stagger: stag, ease: "power4.out" }, t); };
    const off = (nodes, t) => tl.set(nodes, { autoAlpha: 0 }, t);
    rise(sleep, 0, 0.3); tl.set(dep, { autoAlpha: 1 }, 0.9); tl.set(mark, { autoAlpha: 1 }, 1.5);
    off([sleep, dep, mark], 5);
    rise(bed, 5.02, 0.48); off(bed, 7);
    // the night goes by on a clock while the train is under the pillow
    const T0 = 23 * 60 + 8, T1 = 24 * 60 + 6 * 60 + 52, state = { m: T0 };
    tl.set(clock, { autoAlpha: 1 }, 7);
    tl.fromTo(state, { m: T0 }, { m: T1, duration: 2.75, ease: "power1.inOut", immediateRender: false, onUpdate: () => { const m = Math.round(state.m / 1) % 1440; clock.textContent = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; } }, 7);
    off(clock, 9.75);
    rise(wake, 9.75, 0.3); tl.set(arr, { autoAlpha: 1 }, 10.4);
    off([wake, arr], 12);
    rise(name, 12.12); tl.set(date, { autoAlpha: 1 }, 12.75); tl.set(route, { autoAlpha: 1 }, 13.1);
    // the sounds of things (kit, CC0); the wheels, the chord and the chime are computed by rails.py
    kCue(tl, "night", 0, { dur: 9, gain: 0.8 });
    kCue(tl, "cloth", 2.5, { gain: 0.9 });
    kCue(tl, "metal", 5.0, { gain: 0.55 });
    kCue(tl, "cloth", 7.75, { gain: 1.1 });
    kCue(tl, "wind", 7.8, { dur: 1.6, gain: 0.7 });
    kCue(tl, "cloth", 9.75, { gain: 0.7 });
    kCue(tl, "birds", 10.5, { dur: 4.5, gain: 0.7 });
    kCue(tl, "cloth", 12.0, { gain: 0.9 });
  }
  return { build };
})();
