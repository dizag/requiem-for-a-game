# test-lan4.py — B2-гейт: четирима на LAN/VPN профил, самостоятелен.
#
# ДВА РЕЖИМА:
#  1) емулация (default): собствено реле на :8796 + WS-wrapper per таб.
#     PAC_LAN="lag,jit,loss[,seed]" — lag е ЕДНА ПОСОКА (ms); RTT между два
#     таба = 2*lag + 2*jit-средно. Default "100,80,0" -> ~200-360 ms RTT,
#     без загуби: TCP-вярно (WS е поверх TCP — истинската мрежа закъснява,
#     не губи съобщения; загуба емулира чупен протокол, затова е opt-in).
#     Jitter-ът е FIFO с clamp: реда се пази (както по TCP), закъснението
#     не се натрупва. Seed-ът е фиксиран -> един и същ модел при всяко
#     пускане.
#  2) истински LAN: PAC_TEST_HOST=<IP с реле> — релето НЕ се вдига тук, а
#     се проверява на хоста; PAC_LAN default "0,0,0" (реалната връзка е
#    Measure-та). Пускане долу: ssh <host> 'cd repo && PAC_PORT=8796 node
#     net-server.js', тук: PAC_TEST_HOST=<host> python3 -I test-lan4.py.
#
# ФАЗИ:
#  P1  A съ造давая стаята и играе; B/C/D влизат през разредения-time линк
#      (горещ вход). Искане: и четирите кацат на седалки, play, живи.
#  P2  обща игра с tap-ове; хистовете на 4-те се кръстосват по 6-те двойки
#      (common>8, 0 разлики) — това е доказателството, не темпото.
#  P3  наблюдение от TODO-то: D излиза -> E поема слота на чист линк, после
#      връзката му УМИРА по средата и спира всички. Искане: 0 разлики в
#      хастовете между 4-те (един свят); крайното състояние (прекъсване или
#      продължаване) се ПЕЧАТА, не гейт-ва — вратата за ѝ е описана в TODO.
import subprocess, sys, time, os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
HOST = os.environ.get("PAC_TEST_HOST", "127.0.0.1")
PORT = os.environ.get("PAC_TEST_PORT", "8796")
REMOTE = HOST not in ("127.0.0.1", "localhost")
prof = os.environ.get("PAC_LAN", "0,0,0" if REMOTE else "100,80,0")
part = prof.split(",")
LAG = int(part[0]); JIT = int(part[1] or 0)
LOSS = float(part[2] or 0); SEED = int(part[3]) if len(part) > 3 else 777
if LOSS > 1.0:  # честна грешка на формата, не профил: спри, не пипай код
    sys.exit("ПРОБЛЕМ: PAC_LAN е 'lag,jit,loss[,seed]' — loss е ВЕРОЯТНОСТ "
             "(0..1), а не проценти; получи се %r" % (prof,))
BASE = f'http://{HOST}:{PORT}/{os.environ.get("PAC_PAGE", "pacman-scroll-maze.html")}'
VIS = "Object.defineProperty(document,'visibilityState',{get:()=>'visible'});"

def lagws_js(lag, jit, loss, seed):
    # Използва СЫЩАТА техника като test-rejoin-slow: add_init_script, чист
    # FIFO без CDP. Тук добавя seeded шум + опционална загуба; __LANCFG.drop
    # убива връзката в средата на игра (за P3).
    return """
const LAG=%d, JIT=%d, LOSS=%f, SEED=%d;
(() => {
  if (window.__LAGWS) return;
  window.__LAGWS = 1;
  window.__LANCFG = window.__LANCFG || { drop: false };
  let s = SEED >>> 0;
  const rng = () => { s = (s + 0x6D2B79F5) >>> 0;
    let t = s; t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const Nat = window.WebSocket;
  function LagWS(url){
    const w = this; const so = new Nat(url);
    w.__so = so;
    // FIFO без натрупване:deliver_k >= deliver_(k-1) пази реда (TCP също
    // го пази), а max(now+d, last) не трупа закъснение при постоянен d.
    // Двете грешни модели (верига slot+=d; независим закъснение с размяна
    // на реда) убиха стаята на тик 0-15 — и дветеартефакти на харнеса.
    // Една ОПАШКА, не по таймер на съобщение: два таймера с еднакво `at`,
    // смятани от цели милисекунди (Date.now), могат да се изпълнят в
    // обратен ред. Така V-тата изпревариха welcome-а и вторият играч
    // замръзна на тик 0 (22.11, 1 от 4 пускания) — артефакт на харнеса.
    let last = 0, timer = null;
    const q = [];
    const pump = () => { timer = null;
      while (q.length && q[0].at <= Date.now()) {
        try { q.shift().f(); } catch (e) {} }
      if (q.length && !timer) timer = setTimeout(pump, Math.max(0, q[0].at - Date.now())); };
    const sched = f => { const now = Date.now();
      const d = LAG + (JIT ? rng() * JIT : 0);
      const at = Math.max(now + d, last); last = at;
      q.push({ at: at, f: f });
      if (!timer) timer = setTimeout(pump, Math.max(0, q[0].at - now)); };
    Object.defineProperty(w, 'readyState', { get: () => so.readyState });
    w.send = m => { if (window.__LANCFG.drop || rng() < LOSS) return;
      sched(() => { try { if (so.readyState === 1) so.send(m); } catch (e) {} }); };
    w.close = () => { try { so.close(); } catch (e) {} };
    so.onopen = () => sched(() => { if (w.onopen) w.onopen({}); });
    so.onmessage = ev => { if (window.__LANCFG.drop || rng() < LOSS) return;
      sched(() => { if (w.onmessage) w.onmessage({ data: ev.data }); }); };
    so.onclose = () => sched(() => { if (w.onclose) w.onclose({}); });
  }
  window.WebSocket = LagWS;
})();
""" % (lag, jit, loss, seed)

fails = []
def fail(msg):
    print("ПРОБЛЕМ: " + msg); fails.append(msg)

def stat(page):
    return page.evaluate("() => { try { return window.__PAC.net.stat() }"
                         "catch(e){ return null } }")

def pair_cmp(pa, pb, ha, hb, tag, min_common=8):
    if ha is None or hb is None:
        # таб без записи (напуснал стаята) = провал с име, не срив на теста
        fail("%s: няма записи (табът е напуснал стаята)" % tag)
        return
    common = set(ha) & set(hb)
    bad = [(t, ha[t], hb[t]) for t in sorted(common) if ha[t] != hb[t]]
    print("%s: общи=%d разлики=%d" % (tag, len(common), len(bad)))
    if len(common) < min_common:
        fail(tag + ": малко общи кадри за reliably сравнение "
             "(+%d, common=%d)" % (min_common, len(common)))
    if bad:
        fail(tag + ": РАЗЛИКА в %d общи кадра; първа: %r" % (len(bad), bad[0]))

def wait_all(tabs, secs):
    t0 = time.time()
    while time.time() - t0 < secs:
        for p in tabs:
            s = stat(p)
            if not s or s.get("state") != "play" or s.get("dead"):
                break
        else:
            return True
        time.sleep(0.5)
    return False

def relay_log(pid):
    try:
        return subprocess.run(["ps", "-p", str(pid), "-o", "lstart="],
                              capture_output=True, text=True).stdout
    except Exception:
        return ""

relay = None
if not REMOTE:
    env = dict(os.environ, PAC_DEBUG_OPEN="1", PORT=PORT, PAC_PORT=PORT, PAC_RESUME_MS="2000",
               PAC_LOBBY="6000")
    relay = subprocess.Popen(["node", "net-server.js"], cwd=HERE, env=env,
                             stdout=subprocess.DEVNULL,
                             stderr=subprocess.STDOUT)
    time.sleep(1.2)
else:
    import urllib.request, json
    try:
        with urllib.request.urlopen("http://%s:%s/rooms" % (HOST, PORT),
                                    timeout=3) as r:
            rooms = json.loads(r.read())
        print("remote: релето на %s:%s е жива (%d стаи)"
              % (HOST, PORT, len(rooms) if rooms else 0))
    except Exception as e:
        print("ПРОБЛЕМ: няма достъпно реле на %s:%s (%r) — пусни го там "
              "преди гейта" % (HOST, PORT, e)); sys.exit(1)

try:
    ts = int(time.time())
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=os.environ.get("PAC_HEADED") != "1")
        print("режим: %s | профил lag=%d jit=%d loss=%.3f seed=%d"
              % ("LAN" if REMOTE else "емулация", LAG, JIT, LOSS, SEED))

        def tab(seed_off=0):
            ctx = b.new_context(viewport={"width": 320, "height": 480})
            js = VIS
            if LAG > 0 or JIT > 0 or LOSS > 0:
                js += lagws_js(LAG, JIT, LOSS, SEED + seed_off)
            else:  # чист линк (remote): пак искам __LANCFG за P3 ключа
                js += "window.__LANCFG = window.__LANCFG || {drop:false};"
            ctx.add_init_script(js)
            pg = ctx.new_page()
            pg.set_default_timeout(30000)
            return pg

        # ---- P1: четирима кацат на разредена връзка (горещи влизания) ----
        room = "LAN4-" + str(ts) + "@4"
        A = tab(0); B = tab(1); C = tab(2); D = tab(3)
        A.goto(BASE + "?room=" + room)
        time.sleep(1.5); B.goto(BASE + "?room=" + room)
        # C и D влизат СЛЕД началото — сценарият на собственика е вход
        # по всяко време, не синх start в лобито.
        if wait_all([A, B], 15):
            print("P1: двойката A/B свири; пускам C през лошата връзка")
        else:
            print("P1: двойката A/B не свири към 15 s — пускам C въпреки това")
        time.sleep(5); C.goto(BASE + "?room=" + room)
        time.sleep(6); D.goto(BASE + "?room=" + room)

        t0 = time.time()
        ok = False
        while time.time() - t0 < 45:
            ss = [stat(p) for p in (A, B, C, D)]
            if all(s and s.get("state") == "play" and s.get("hero") == k
                   and not s.get("dead") for k, s in enumerate(ss)):
                ok = True; break
            time.sleep(0.5)
        for k, nm in enumerate("ABCD"):
            s = stat([A, B, C, D][k])
            print("P1 %s: %s" % (nm, s and ("seat=%s state=%s tick=%s"
                  % (s["hero"], s["state"], s["tick"]))))
        if not ok:
            fail("P1: четиримата не кацат на седалки в 45 s на профил "
                 "lag=%d jit=%d loss=%.3f" % (LAG, JIT, LOSS))

        # ---- P2: обща игра + кръстоска на 6-те двойки ==================
        for p in (A, B, C, D):
            p.evaluate("() => { window.__probe = {}; }")
        t0 = time.time(); k = 0
        tabs = [A, B, C, D]
        names = {id(A): "A", id(B): "B", id(C): "C", id(D): "D"}
        tick0 = {id(p): None for p in tabs}
        while time.time() - t0 < 32:
            for p in tabs:
                p.evaluate("(d) => window.__PAC.net.tap(d)", (k + 1) % 3 + 1)
            time.sleep(0.3)
            for p in tabs:
                p.evaluate("() => { const q = window.__PAC.net.probe();"
                           "if (q && q.hist) q.hist.forEach(e =>"
                           "window.__probe[e[0]] = e[1]) }")
            k += 1
        H = {id(p): p.evaluate("() => window.__probe") for p in tabs}
        tPlay = time.time() - t0
        for i in range(4):
            for j in range(i + 1, 4):
                pair_cmp("P2 %s/%s" % (names[id(tabs[i])],
                                       names[id(tabs[j])]), "",
                         H[id(tabs[i])], H[id(tabs[j])],
                         "P2 %s/%s" % (names[id(tabs[i])],
                                       names[id(tabs[j])]))
        fin = {names[id(p)]: stat(p) for p in tabs}
        for nm, s in fin.items():
            if not s or s["state"] != "play" or s["dead"]:
                fail("P2: %s не е жив и в игра в края: %r" % (nm, s))
        if fin["A"]:
            print("P2: %.0f s обща игра; A е доиграл до tick %s"
                  % (tPlay, fin["A"]["tick"]))

        # ---- P3: изход на D -> поемане от E -> смърт на връзката ======
        # Изход = ЗАТВАРЯНЕ на таба, не само leave(): leave освобождава
        # седалката по релето, но живият клиент автоматично се връща по
        # правилото „drop -> resume до 2 пъти" (pac-net.js:265) и си
        # поема стола обратно — това е Наблюдението от TODO-то, не контракт.
        # test-4p-leave тества изход точно като затваряне, и тук е същото.
        D.evaluate("() => window.__PAC.net.leave()")
        D.close()
        time.sleep(4.0)
        E = tab(4)
        E.goto(BASE + "?room=" + room)
        t0 = time.time(); landed = None
        while time.time() - t0 < 30:
            s = stat(E)
            if s and s.get("state") == "play" and s.get("hero") != -1 \
               and not s.get("dead"):
                landed = s; break
            time.sleep(0.5)
        if not landed:
            print("P3a E след 30 s: stat=%r" % stat(E))
            print("P3a E wire: %r" % E.evaluate(
                "() => { try { return window.__PAC.net.wire(25) } "
                "catch(e){ return 'няма мрежа' } }"))
            fail("P3a: E не поема освободения слот в 30 s (изход->поемане "
                 "е contract от test-4p-leave)")
        else:
            print("P3: E поема седалка %s след %.1f s"
                  % (landed["hero"], time.time() - t0))
            # Контракт тук е: 4-мата живеят без разминаване. Да изисквам
            # и „пълен ритъм след дупката“ = червен гейт за Known дефекта
            # от TODO-то (мълчалив линк -> прекъсване); затова темпът само
            # се ПЕЧАТА като постоянен счётчик на наблюдението.
            E.evaluate("() => { window.__LANCFG.drop = true }")
            tInc0 = min(stat(p)["tick"] for p in (A, B, C))
            print("P3: връзката на E умря при tick ~%d — светът трябва да"
                  " остане един за всички" % tInc0)
            for p in (A, B, C, E):
                p.evaluate("() => { window.__probe = {}; }")
            # Никакви tap-ове повече: в истински живот никой не държи
            # клавиша през прекъсването. Първата версия буташе код 0 от
            # харнеса 25 s — това е точно „фалшивата червена следа“ от
            # бележниците и тя маскира крайното състояние. Тук: четиримата
            # getClient-и решават сами — чакат 10 s и обявяват прекъсване
            # (правилото на net-lockstep), или продължават със запечатана
            # дупка. И в двата случая светът трябва да остане ЕДИН.
            t0 = time.time()
            while time.time() - t0 < 32:
                time.sleep(0.6)
                for p in (A, B, C, E):
                    p.evaluate("() => { const q = window.__PAC.net.probe();"
                               "if (q && q.hist) q.hist.forEach(e =>"
                               "window.__probe[e[0]] = e[1]) }")
            st = {nm: stat(pg) for nm, pg in (("A", A), ("B", B),
                          ("C", C), ("E", E))}
            for nm, s in st.items():
                print("P3 %s: %r" % (nm, s))
            live = sum(1 for s in st.values()
                       if s and s["state"] == "play" and not s["dead"])
            dead = sum(1 for s in st.values() if s and s["dead"])
            print("P3: край — %d на живо, %d на прекъсване "
                  "(нормалното по правилото 10 s е 0/4 или 4/0)"
                  % (live, dead))
            hs = {nm: pg.evaluate("() => window.__probe")
                  for nm, pg in (("A", A), ("B", B), ("C", C), ("E", E))}
            for a, bb in (("A", "B"), ("B", "C"), ("A", "C")):
                pair_cmp("P3 %s/%s" % (a, bb), "", hs[a], hs[bb],
                         "P3 %s/%s (живи-до-край)" % (a, bb))
            # С мъртвия таб критерият Е ДРУГ: той спира да изпълнява по
            # правило, затова общите кадри са малко на брой. Каквото и да
            # е сравнимо (>=1) трябва да е ЕДНАКВО — несравнимото не е спорно.
            for a in "ABC":
                pair_cmp("P3 %s/E" % a, "", hs[a], hs["E"],
                         "P3 %s/E (замръзнал срещу живи)" % a, min_common=1)

        b.close()
finally:
    if relay:
        try:
            relay.terminate(); relay.wait(2)
        except Exception:
            pass

print("=" * 64)
print("уСПЕХ: четирима на LAN-профил; 6 двойки без разлика; "
      "след мъртва връзка светът остава ЕДИН (или прекъсва по правилото)"
      if not fails else "ЧЕРВЕНО: " + "; ".join(fails))
sys.exit(1 if fails else 0)
