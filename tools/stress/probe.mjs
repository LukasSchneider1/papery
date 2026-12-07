// Separate process: /healthz latency every 100 ms until killed; prints max and p99 on SIGTERM.
const base = process.argv[2]; const l = []; let fails = 0;
process.on('SIGTERM', () => { l.sort((a, b) => a - b); console.log(`probe: n=${l.length} max=${l.at(-1)?.toFixed(0)} p99=${l[Math.floor(l.length * .99)]?.toFixed(0)} fails=${fails}`); process.exit(0); });
for (;;) { const s = performance.now(); try { await fetch(base + '/healthz').then(r => r.text()); l.push(performance.now() - s); } catch { fails++; } await new Promise(r => setTimeout(r, 100)); }
