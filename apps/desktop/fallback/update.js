// The update window of the desktop shell. All update logic is in Rust (src-tauri/src/updater.rs);
// this page shows the status and sends the button presses. Rust calls
// window.personalUpdateChanged() whenever the status changes. Text from release notes is only
// ever set as text, never as HTML.
;(function () {
  "use strict"

  // Lucide icons (lucide.dev, ISC licence), drawn as SVG elements.
  var ICONS = {
    download: [
      ["path", { d: "M12 15V3" }],
      ["path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }],
      ["path", { d: "m7 10 5 5 5-5" }],
    ],
    check: [
      ["circle", { cx: "12", cy: "12", r: "10" }],
      ["path", { d: "m16 9-5.5 5.5L8 12" }],
    ],
    alert: [
      ["circle", { cx: "12", cy: "12", r: "10" }],
      ["line", { x1: "12", x2: "12", y1: "8", y2: "12" }],
      ["line", { x1: "12", x2: "12.01", y1: "16", y2: "16" }],
    ],
    list: [
      ["path", { d: "M13 5h8" }],
      ["path", { d: "M13 12h8" }],
      ["path", { d: "M13 19h8" }],
      ["path", { d: "m3 17 2 2 4-4" }],
      ["path", { d: "m3 7 2 2 4-4" }],
    ],
  }
  var SVG = "http://www.w3.org/2000/svg"

  var el = {
    icon: document.getElementById("icon"),
    title: document.getElementById("title"),
    subtitle: document.getElementById("subtitle"),
    body: document.getElementById("body"),
    error: document.getElementById("error"),
    actions: document.getElementById("actions"),
  }
  var busy = false
  var lastKey = ""
  // The last button press that failed, shown until the next press.
  var actError = ""

  function invoke(cmd) {
    var t = window.__TAURI_INTERNALS__
    return t ? t.invoke(cmd, {}) : Promise.reject(new Error("Not running in Personal"))
  }

  function message(e) {
    return typeof e === "string" ? e : (e && e.message) || "Something went wrong. Try again."
  }

  function setIcon(name) {
    var svg = document.createElementNS(SVG, "svg")
    var attrs = {
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    }
    Object.keys(attrs).forEach(function (k) {
      svg.setAttribute(k, attrs[k])
    })
    ICONS[name].forEach(function (node) {
      var child = document.createElementNS(SVG, node[0])
      Object.keys(node[1]).forEach(function (k) {
        child.setAttribute(k, node[1][k])
      })
      svg.appendChild(child)
    })
    el.icon.replaceChildren(svg)
  }

  function showError(text) {
    el.error.textContent = text || ""
    el.error.hidden = !text
  }

  function list(items) {
    var ul = document.createElement("ul")
    items.forEach(function (runs) {
      var li = document.createElement("li")
      runs.forEach(function (run) {
        var node = run.bold ? document.createElement("strong") : document.createElement("span")
        node.textContent = run.text
        li.appendChild(node)
      })
      ul.appendChild(li)
    })
    return ul
  }

  function button(label, kind, onClick) {
    var b = document.createElement("button")
    b.type = "button"
    b.className = "btn btn-" + kind
    b.textContent = label
    b.disabled = busy
    b.addEventListener("click", onClick)
    return b
  }

  // Runs a command from a button; a failure is shown in the window.
  function act(cmd) {
    return function () {
      if (busy) return
      busy = true
      actError = ""
      invoke(cmd)
        .then(function () {
          busy = false
          return refresh()
        })
        .catch(function (e) {
          busy = false
          actError = message(e)
          refresh()
        })
    }
  }

  var close = act("close_update_window")

  function render(s) {
    var p = s.phase
    var title
    var subtitle = ""
    var icon = "download"
    var body = []
    var actions = []
    var problem = ""

    if (s.view === "whatsNew") {
      icon = "list"
      title = "What's new in Personal " + s.currentVersion
      subtitle = "Personal was updated. Your notes stay as they are."
      var entry = s.whatsNew
      ;(entry ? entry.sections : []).forEach(function (section) {
        var wrap = document.createElement("section")
        var h = document.createElement("h2")
        h.textContent = section.title
        wrap.appendChild(h)
        wrap.appendChild(list(section.items))
        body.push(wrap)
      })
      actions.push(button("OK", "primary", close))
    } else if (p.kind === "available") {
      title = "Update available: Personal " + p.version
      subtitle = "You have " + s.currentVersion + "."
      if (s.highlights.length) {
        body.push(
          list(
            s.highlights.map(function (h) {
              return [{ text: h, bold: false }]
            }),
          ),
        )
      }
      problem = p.downloadError || ""
      var read = button("Read all changes", "ghost", act("open_changelog"))
      read.classList.add("push")
      actions.push(read)
      actions.push(button("Later", "secondary", close))
      actions.push(button("Download and install", "primary", act("download_update")))
    } else if (p.kind === "downloading") {
      title = "Downloading Personal " + p.version + "…"
      subtitle = "You can keep working. Personal tells you when it is ready."
      var bar = document.createElement("div")
      bar.className = "progress"
      bar.setAttribute("role", "progressbar")
      bar.setAttribute("aria-label", "Download progress")
      var fill = document.createElement("span")
      if (p.percent !== null) {
        bar.setAttribute("aria-valuenow", String(p.percent))
        fill.style.width = p.percent + "%"
      }
      bar.appendChild(fill)
      var pct = document.createElement("p")
      pct.className = "meta"
      pct.textContent = p.percent === null ? "Starting…" : p.percent + "%"
      body.push(bar, pct)
      actions.push(button("Hide", "secondary", close))
    } else if (p.kind === "ready") {
      icon = "check"
      title = "Personal " + p.version + " is ready. Restart to update."
      subtitle = "Your notes stay as they are."
      actions.push(button("Later", "secondary", close))
      actions.push(button("Restart now", "primary", act("install_update")))
    } else if (p.kind === "installing") {
      title = "Installing Personal " + p.version + "…"
      subtitle = "Personal will open again by itself."
    } else if (p.kind === "upToDate") {
      icon = "check"
      title = "Personal is up to date"
      subtitle = "You have the latest version, " + s.currentVersion + "."
      actions.push(button("OK", "primary", close))
    } else if (p.kind === "failed") {
      icon = "alert"
      title = "Could not check for updates"
      problem = p.message
      actions.push(button("Close", "secondary", close))
      actions.push(button("Try again", "primary", act("check_for_updates")))
    } else {
      // "checking", or not started yet.
      title = "Checking for updates…"
      subtitle = "You have " + s.currentVersion + "."
      actions.push(button("Close", "secondary", close))
    }

    setIcon(icon)
    el.title.textContent = title
    el.subtitle.textContent = subtitle
    // Keep the scroll position while the same thing is shown (download progress).
    var key = s.view + ":" + p.kind
    if (key !== lastKey || p.kind === "downloading") el.body.replaceChildren.apply(el.body, body)
    lastKey = key
    showError(actError || problem)
    el.actions.replaceChildren.apply(el.actions, actions)
    document.title = title
  }

  function refresh() {
    return invoke("update_status")
      .then(render)
      .catch(function (e) {
        showError(message(e))
      })
  }

  window.personalUpdateChanged = refresh
  refresh()
})()
