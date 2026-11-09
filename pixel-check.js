async (page) => {
  const out = [];
  for (const p of page.context().pages()) {
    try {
      const r = await p.evaluate(() => {
        const cv = document.getElementById('cv');
        if (!cv) return 'nocab';
        const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        let c = 0;
        // P2 color = #4ad9ff (74,217,255); ghost blue #2f6bff is outside these windows

        for (let i = 0; i < d.length; i += 4) {
          if (d[i] > 50 && d[i] < 100 && d[i + 1] > 190 && d[i + 2] > 235) c++;
        }
        const pr = window.__PAC.net.probe();
        return { t: pr.tick, s: pr.state, heroes: pr.hs && pr.hs.length, cyan: c };
      });
      out.push(r);
    } catch (e) {
      out.push('dead: ' + String(e).slice(0, 40));
    }
  }
  return out;
}