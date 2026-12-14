(() => {
  "use strict";
  const config = window.SURVEY_CONFIG, root = document.getElementById("overview");
  async function load() {
    if (!config.supabaseUrl || !config.supabaseAnonKey) {
      root.textContent = "Aggregate results are unavailable in local preview. Connect Supabase to collect classroom results.";
      return;
    }
    try {
      const response = await fetch(config.supabaseUrl.replace(/\/$/, "") + "/rest/v1/rpc/manual_study_aggregates", { method: "POST", headers: { "Content-Type": "application/json", apikey: config.supabaseAnonKey, Authorization: "Bearer " + config.supabaseAnonKey }, body: "{}" });
      const data = await response.json();
      if (!response.ok) throw Error(data.message || "Unable to load aggregate results.");
      root.innerHTML = `<div class="result-grid">${data.map((r, i) => `<div class="metric"><span>${i ? "Small" : "Large"} manual · average</span><strong>${r.average_ms == null ? "N/A" : (Number(r.average_ms) / 1000).toFixed(1) + "s"}</strong><span>${Number(r.correct_count)} correct · ${Number(r.under_60)} under 60s<br>${Number(r.timeouts)} timeouts · ${Number(r.interrupted)} interruptions</span></div>`).join("")}</div>`;
    } catch (error) { root.textContent = error.message; }
  }
  load();
})();
