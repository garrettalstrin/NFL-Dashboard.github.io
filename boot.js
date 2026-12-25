// Starts Python (MicroPython) in the browser, then runs app/main.py.
// This is the only JavaScript in the project; the app itself is in app/*.py.
import { loadMicroPython } from "./vendor/micropython/micropython.mjs";

const FILES = ["config", "util", "espn", "polymarket", "views", "browser", "main"];

try {
  const [python, ...sources] = await Promise.all([
    loadMicroPython({
      heapsize: 16 * 1024 * 1024,
      stdout: (line) => console.log(line),
      stderr: (line) => console.error(line),
      linebuffer: true,
    }),
    ...FILES.map(async (name) => {
      const reply = await fetch(`./app/${name}.py`, { cache: "no-cache" });
      if (!reply.ok) throw new Error(`app/${name}.py: ${reply.status}`);
      return reply.text();
    }),
  ]);
  FILES.forEach((name, i) => python.FS.writeFile(`/${name}.py`, sources[i]));
  await python.runPythonAsync("import sys\nsys.path.insert(0, '/')\nimport main");
} catch (error) {
  console.error(error);
  document.getElementById("board").innerHTML =
    '<p class="empty">The dashboard could not start. Reload the page to try again.</p>';
}
