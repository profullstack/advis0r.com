// AI read on /crypto/<PAIR>: start or find a job at /api/crypto/ai, poll until
// it is ready, then reload so the server renders the cached read (one renderer).
(() => {
  const section = document.getElementById("ai-read");
  if (!section) return;
  const symbol = section.dataset.symbol;
  const body = section.querySelector("[data-ai-body]");
  const button = section.querySelector("[data-ai-run]");
  const say = (text) => { body.innerHTML = ""; const p = document.createElement("p"); p.className = "rp-note"; p.textContent = text; body.append(p); };
  let started = 0;

  async function poll() {
    let data;
    try {
      const res = await fetch(`/api/crypto/ai?symbol=${encodeURIComponent(symbol)}`, { headers: { accept: "application/json" } });
      data = await res.json();
    } catch {
      say("Could not reach the server. Try again in a moment.");
      if (button) button.disabled = false;
      return;
    }
    if (data.status === "ready") return location.reload();
    if (data.status === "failed") {
      say(`The AI read failed (${data.error}). It can be retried after ${new Date(data.retryAt).toLocaleTimeString()}.`);
      if (button) button.disabled = false;
      return;
    }
    if (data.status === "disabled") return say("AI analysis is not configured on this server.");
    const secs = Math.round((Date.now() - started) / 1000);
    say(data.status === "busy"
      ? "The c0mpute network is busy with other reads; queued, retrying shortly."
      : `Writing on the c0mpute network… ${secs}s. The c0mpute network queues jobs; this can take several minutes.`);
    setTimeout(poll, data.status === "busy" ? (data.retryAfterSeconds || 20) * 1000 : 5000);
  }

  function run() {
    if (button) button.disabled = true;
    started = Date.now();
    poll();
  }

  button?.addEventListener("click", run);
  // A job already running (someone else asked) resumes polling on load.
  if (section.dataset.status === "pending") run();
})();
