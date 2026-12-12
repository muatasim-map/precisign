# PreciSign management walkthrough

This standalone site explains a PreciRoute, the people involved, and the handoff from signing to processing. The screenshots come from PreciSign’s local showcase. The practice workspace uses fictional requests and runs entirely in the browser.

Start the presentation from the repository root.

```powershell
node node_modules/vite/bin/vite.js presentation --host 127.0.0.1 --port 33272 --strictPort
```

Open [the local presentation](http://127.0.0.1:33272/). Advance each handoff with **Next scene**. At the outgoing tray, choose **Reveal PreciSign** and pause on the workspace. Choose **Explore PreciSign** to continue to the product, then open **Try a request**. Submit the Iqama Renewal sample, return it for correction, and resubmit it as version 2. Pause at **Signing complete · Payment pending** to explain the handoff from signing to Payment and GRO.

On a wide display, scrolling also follows the paper through the 3D scene. The scene controls work with both the 3D stage and the SVG fallback.

The click-to-open laptop and the scroll-driven product frame adapt the animation patterns from [MacBook Scroll](https://ui.aceternity.com/components/macbook-scroll) and [Container Scroll Animation](https://ui.aceternity.com/components/container-scroll-animation).

Build the static site from the repository root.

```powershell
node node_modules/vite/bin/vite.js build presentation --base ./
node node_modules/vite/bin/vite.js preview presentation --host 127.0.0.1 --port 33272 --strictPort
```

The static output is in `presentation/dist/`. Serve that directory to run the built site. The walkthrough works without external services. The **Sign in to PreciSign** links open the separate live application over HTTPS.
