(() => {
  "use strict";
  const config = window.SURVEY_CONFIG;
  const error = document.getElementById("board-error");
  const refresh = document.getElementById("refresh"), results = document.getElementById("results");
  const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let loaded = false;

  async function load() {
    refresh.disabled = true;
    error.textContent = "";
    try {
      if (!config.supabaseUrl || !config.supabaseAnonKey) throw Error("The leaderboard requires a configured Supabase project.");
      const response = await fetch(config.supabaseUrl.replace(/\/$/, "") + "/rest/v1/rpc/manual_study_leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: config.supabaseAnonKey, Authorization: "Bearer " + config.supabaseAnonKey },
        body: "{}"
      });
      const rows = await response.json();
      if (!response.ok) throw Error(rows.message || "Request failed.");
      results.innerHTML = rows.length
        ? `<div class="table-wrap"><table><thead><tr><th>Rank</th><th>Username</th><th>Small manual average</th><th>Correct</th></tr></thead><tbody>${rows.map((row, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(row.username)}</td><td>${(Number(row.average_ms) / 1000).toFixed(1)}s</td><td>${Number(row.correct_count)} of 3</td></tr>`).join("")}</tbody></table></div>`
        : "<p class=\"hint\">No participants have qualified yet.</p>";
      loaded = true;
    } catch (e) {
      if (!loaded) results.replaceChildren();
      error.textContent = loaded ? `Refresh failed; displayed results may be out of date. ${e.message}` : `Unable to load the leaderboard. ${e.message}`;
    } finally {
      refresh.disabled = false;
    }
  }
  refresh.onclick = load;
  load();
})();
