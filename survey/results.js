(() => {
  "use strict";
  const config = window.SURVEY_CONFIG, root = document.getElementById("overview");
  async function request(path, token, body) {
    const response = await fetch(config.supabaseUrl.replace(/\/$/, "") + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: config.supabaseAnonKey, Authorization: "Bearer " + token },
      body: JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.msg || data.message || "Unable to load aggregate results.");
    return data;
  }
  document.getElementById("login").onsubmit = async event => {
    event.preventDefault();
    const error = document.getElementById("login-error");
    error.textContent = "";
    if (!config.supabaseUrl || !config.supabaseAnonKey) {
      error.textContent = "Aggregate results are unavailable in local preview.";
      return;
    }
    try {
      const auth = await request("/auth/v1/token?grant_type=password", config.supabaseAnonKey, {
        email: document.getElementById("email").value.trim(),
        password: document.getElementById("password").value
      });
      const data = await request("/rest/v1/rpc/manual_study_aggregates", auth.access_token, {});
      root.innerHTML = `<div class="result-grid">${data.map((r, i) => `<div class="metric"><span>${i ? "Small" : "Large"} manual · average</span><strong>${r.average_ms == null ? "N/A" : (Number(r.average_ms) / 1000).toFixed(1) + "s"}</strong><span>${Number(r.correct_count)} correct · ${Number(r.under_60)} under 60s<br>${Number(r.timeouts)} timeouts · ${Number(r.interrupted)} interruptions</span></div>`).join("")}</div>`;
      document.getElementById("login").hidden = true;
    } catch (e) {
      error.textContent = e.message;
    }
  };
})();
