# Traffic Sim

Canvas-based traffic simulator versions extracted from [LCN](https://github.com/Nttajm/LCN-1). Each top-level folder is a self-contained snapshot you can open as static HTML (no build step).

## Latest

Open **`trafficSim4.7/index4_7.html`** in a browser for the current build. Deep architecture notes live in `trafficSim4.7/helpers/CODEBASE.md`.

## All versions

| Folder | Notes |
| --- | --- |
| `trafficsim` | Early prototype |
| `trafficsim2` | Traffic Sim 3 era |
| `trafficsim3_2` … `trafficsim3_4` | Incremental 3.x variants |
| `trafficSim3` | Traffic Sim 3 |
| `trafficSim3_5` … `trafficSim3_9` | 3.x line |
| `trafficSim3_7 copy` | Duplicate snapshot of 3.7 work |
| `trafficSim4` | 4.0 (`index4.html`) |
| `trafficSim4-c` | 4.0 variant |
| `trafficSim4.1` … `trafficSim4.7` | 4.x line (`index4_N.html` in each) |
| `trafficSim4.4-c` | 4.4 variant |

## Run locally

From this repo root, serve over HTTP (some features use `localStorage` and work best without `file://` restrictions):

```bash
python3 -m http.server 8080
```

Then visit e.g. `http://localhost:8080/trafficSim4.7/index4_7.html`.

## License

MIT — see [LICENSE.txt](LICENSE.txt).