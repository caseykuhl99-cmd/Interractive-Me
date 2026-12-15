(() => {
  "use strict";
  const config = window.SURVEY_CONFIG;
  const root = document.getElementById("owner-app");
  let accessToken = "";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  async function request(path, options = {}) {
    const response = await fetch(config.supabaseUrl.replace(/\/$/, "") + path, {
      ...options,
      headers: { apikey: config.supabaseAnonKey, Authorization: "Bearer " + (accessToken || config.supabaseAnonKey), "Content-Type": "application/json", ...options.headers }
    });
    const body = await response.text();
    const data = body ? JSON.parse(body) : null;
    if (!response.ok) throw Error(data?.msg || data?.message || "Request failed.");
    return data;
  }
  document.getElementById("login").onsubmit = async event => {
    event.preventDefault();
    const error = document.getElementById("login-error");
    if (!config.supabaseUrl || !config.supabaseAnonKey) { error.textContent = "Owner access requires a configured Supabase project."; return; }
    try {
      const auth = await request("/auth/v1/token?grant_type=password", { method: "POST", body: JSON.stringify({ email: document.getElementById("email").value.trim(), password: document.getElementById("password").value }) });
      accessToken = auth.access_token;
      const owner = await request("/rest/v1/rpc/manual_study_is_owner", { method: "POST", body: "{}" });
      if (!owner) { accessToken = ""; throw Error("This account is not authorized as the study owner."); }
      await load();
    } catch (e) { error.textContent = e.message; }
  };
  async function load() {
    const rows = await request("/rest/v1/manual_study_results?select=id,question_index,status,elapsed_ms,invalidated,created_at,manual_study_sessions(username)&order=created_at.desc");
    root.innerHTML = `<p class="hint">Only the authorized owner can access these records. Overall questions are numbered 1–6; the participant screen shows questions 1–3 in each manual. Times are milliseconds. Invalidated results have no recorded time and are excluded from averages.</p><div class="actions"><button class="button secondary" id="refresh">Refresh</button><button class="button secondary" id="signout">Sign out</button></div><p class="error" id="message" role="status"></p><div class="table-wrap"><table><thead><tr><th>Username</th><th>Manual</th><th>Question (overall)</th><th>Task</th><th>Status</th><th>Elapsed (ms)</th><th>Recorded (UTC)</th><th></th></tr></thead><tbody>${rows.map(row => `<tr data-id="${row.id}"><td>${esc(row.manual_study_sessions?.username)}</td><td>${row.question_index < 3 ? "Large" : "Small"}</td><td>${row.question_index + 1}</td><td>${["Seat", "Engine", "Headlights"][row.question_index % 3]}</td><td>${row.invalidated ? `${esc(row.status)} (invalidated)` : `<select aria-label="Status for result ${row.id}">${["correct", "timeout", "interrupted"].map(status => `<option ${status === row.status ? "selected" : ""}>${status}</option>`).join("")}</select>`}</td><td>${row.invalidated ? "—" : `<input aria-label="Elapsed milliseconds for result ${row.id}" type="number" min="0" max="120000" value="${esc(row.elapsed_ms)}">`}</td><td>${esc(row.created_at)}</td><td>${row.invalidated ? "" : '<button class="button secondary save">Save</button>'}</td></tr>`).join("")}</tbody></table></div>${rows.length ? "" : '<p class="hint">No results yet.</p>'}`;
    document.getElementById("refresh").onclick = () => load().catch(e => { document.getElementById("message").textContent = e.message; });
    document.getElementById("signout").onclick = () => { accessToken = ""; location.reload(); };
    root.querySelectorAll(".save").forEach(button => button.onclick = async () => {
      const row = button.closest("tr"), status = row.querySelector("select").value, input = row.querySelector("input").value;
      const message = document.getElementById("message");
      if ((status === "correct" && (input === "" || !Number.isInteger(Number(input)) || Number(input) < 0 || Number(input) > 120000)) || (status !== "correct" && input !== "")) { message.textContent = "Correct results require 0–120000 milliseconds; other statuses require a blank time."; return; }
      button.disabled = true;
      try {
        await request("/rest/v1/manual_study_results?id=eq." + encodeURIComponent(row.dataset.id), { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ status, elapsed_ms: input === "" ? null : Number(input) }) });
        message.textContent = "Result saved.";
      } catch (e) { message.textContent = e.message; } finally { button.disabled = false; }
    });
  }
})();
