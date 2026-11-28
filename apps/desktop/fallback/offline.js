// Shown by the desktop shell when the site could not be reached and nothing was cached.
// The shell sets window.personalSiteUrl (src-tauri/src/site.rs). Once the site answers, go back.
;(function () {
  var site = window.personalSiteUrl
  var status = document.getElementById("status")
  var button = document.getElementById("retry")
  var busy = false

  function setStatus(text) {
    if (status) status.textContent = text
  }

  function retry() {
    if (!site || busy) return
    busy = true
    setStatus("Checking…")
    fetch(site, { mode: "no-cors", cache: "no-store" })
      .then(function () {
        setStatus("Opening Personal…")
        window.location.replace(site)
      })
      .catch(function () {
        busy = false
        setStatus("Still offline. Trying again when you are back online.")
      })
  }

  if (button) button.addEventListener("click", retry)
  window.addEventListener("online", retry)
  setInterval(retry, 30000)
})()
