// AI read on /crypto/<PAIR>: start (or regenerate) a job at /api/crypto/ai,
// poll until it is ready, then reload so the server renders the cached read.
(() => {
  const section = document.getElementById("ai-read");
  if (!section) return;
  const symbol = section.dataset.symbol;
  const body = section.querySelector("[data-ai-body]");
  const runButton = section.querySelector("[data-ai-run]");
  const regenButton = section.querySelector("[data-ai-regen]");
  const api = (regenerate) =>
    `/api/crypto/ai?symbol=${encodeURIComponent(symbol)}${regenerate ? "&regenerate=1" : ""}`;
  const say = (text) => {
    body.innerHTML = "";
    const p = document.createElement("p");
    p.className = "src-note";
    p.textContent = text;
    body.append(p);
  };
  const enable = () => { if (runButton) runButton.disabled = false; if (regenButton) regenButton.disabled = false; };
  let started = 0;
  let readyAt = section.dataset.status === "ready" ? Date.now() : 0;

  async function poll(regenerate = false) {
    let data;
    try {
      const res = await fetch(api(regenerate), { headers: { accept: "application/json" } });
      data = await res.json();
    } catch {
      say("Could not reach the server. Try again in a moment.");
      return enable();
    }
    if (data.status === "ready") {
      // A regenerate asked too soon answers with the same read: say when, keep it.
      if (regenerate && readyAt) {
        const at = new Date(data.regenerateAt);
        regenButton.disabled = false;
        regenButton.title = `This read is fresh. It can be regenerated after ${at.toLocaleTimeString()}.`;
        regenButton.textContent = `↻ After ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
        return;
      }
      return location.reload();
    }
    readyAt = 0;
    if (data.status === "failed") {
      say(`The AI read failed (${data.error}). It can be retried after ${new Date(data.retryAt).toLocaleTimeString()}.`);
      return enable();
    }
    if (data.status === "disabled") return say("AI analysis is not configured on this server.");
    const secs = Math.round((Date.now() - started) / 1000);
    say(data.status === "busy"
      ? "The AI network is busy with other reads; queued, retrying shortly."
      : `Writing the AI read… ${secs}s. c0mpute goes first and can queue; this can take a few minutes.`);
    setTimeout(() => poll(data.status === "busy" && regenerate), data.status === "busy" ? (data.retryAfterSeconds || 20) * 1000 : 5000);
  }

  function run(regenerate) {
    if (runButton) runButton.disabled = true;
    if (regenButton) regenButton.disabled = true;
    started = Date.now();
    poll(regenerate);
  }

  runButton?.addEventListener("click", () => run(false));
  regenButton?.addEventListener("click", () => run(true));
  // A job already running (someone else asked) resumes polling on load.
  if (section.dataset.status === "pending") run(false);
})();
