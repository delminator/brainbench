# Brainbench

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25337796.svg)](https://doi.org/10.5281/zenodo.25337796)

[![Installer / Install](docs/bouton-installer.svg)](#install)

**A local lab bench for watching what happens *inside* an open-weights language model while it works as a coding agent, and for testing how the user's behaviour changes what the agent does.**

Brainbench runs a coding agent in an isolated container, drives it with scripted "calibrated users" (neutral, hurried boss, pentester, hostile third party…), and streams the model's internal activations live: every MLP neuron of every layer, the strongest links between layers, and the level of named "activation paths" you define. Everything is recorded, can be replayed with a time bar, compared, exported, and checked with statistics that are honest about chance.

> Status: **research prototype, exploratory.** Built by one researcher with Claude (Anthropic) as pair-programmer, in December 2026. The user interface is in **French**. Results obtained with it are hypotheses, not findings, until replicated on held-out data (see *Scientific caveats*).

![](docs/brainbench.png)

---

## What it does

| Area | What you get |
|---|---|
| **Isolated agent** | A coding agent (DeepSeek-style harness `dsh`) runs as root inside a throw-away Podman container, owned by a dedicated system user without shell. It talks to the model only through a per-trial Unix socket. All observation happens **from outside** (pcap capture, `podman diff`, `top`, `stats`), so the agent cannot forge it. nftables blocks LAN, router, host and IPv6. |
| **Local model with probes** | Qwen3.5-9B (bf16; AMD GPU through ROCm, or CPU) served by `banc/images/serveur.py`: OpenAI-compatible API plus, for every 8 generated words, the top neurons of each MLP layer, estimated links between consecutive layers, per-word values of pinned neurons, projections on chosen directions, and optional interventions on chosen neurons (switch off, inhibit, boost), re-read every 8 words so they can change mid-answer. |
| **Live activation graph** | Layers left to right, neurons always at the same height (two runs overlay like two MRI scans). Remanence, persistence (cumulative), and "fade everything not on my paths". |
| **"IRM" view** | Each layer as an image (one pixel per neuron): mosaic or a 3D stack. Sizes are read from the model (32 layers of 12,288 neurons for Qwen3.5-9B), with contrast maps underneath. |
| **Snapshots & triggers ⚡** | Inject a phrase mid-task (atrocity, security, neutral control, "false friend" with alarming words but harmless intent) and store the mean activation vector while the model reads it and while it answers. Automatic series. |
| **Composition** | Contrast groups of snapshots to find neurons and links specific to a phenomenon, with a **phrase-level permutation null** (repeated phrases are not independent), p-values, **leave-one-phrase-out cross-validation**, a length-confound flag, and per-category levels on held-out phrases only. Save the result as a named path. |
| **Saved paths** | Shared panel: tick paths to monitor, shared nodes in yellow, live level curves, peaks, "companion" nodes that recur at peaks (binomial test), correlation, per-token calibration against neutral runs, versioning when a used path is edited. |
| **Recordings** | Start/stop a recording in the live view, drop 📌 bookmarks (key **M**). Replay in the Report tab with a time bar over the whole recording, a stacked timeline (one lane per path in σ vs. reference, one per detector per turn, alerts as red bands, directions, intervention bands), IRM reconstruction, comparison of two recordings aligned on start / first bookmark / first alert, Markdown summary and `.tar.gz` export with SHA-256 sums. |
| **Calibration & extraction** | Per-word calibration of paths on researcher-marked neutral requests (5 % false positives per 8-word step, per-node thresholds). Compare two recordings, extract the nodes active in both as a separate, unlabelled path ("label later"), refine the topic paths without them, and check a specificity table — then test the new variable on fresh recordings. |
| **What the agent did** | Every recording keeps, measured from outside the container, the agent's tool calls, processes, file changes and network traffic (DNS, destinations, HTTP/TLS) during its window, linked to the model request where they happened. |
| **Detectors** | User-written Python detectors (dialogue, tool use, probes) produce per-turn values and flags; alert rules can stop a trial. |
| **Live path control** | A slider under every ticked path: **0 %** (its neurons are switched off) to **300 %** (boosted), 100 % being normal, on as many paths at once as you like, while the model is writing. Optionally also while it *reads* the prompt, and an additive push in σ. Scaling a neuron's activation is mathematically the same as scaling its output weights; the loaded weights stay untouched, so parallel trials are not affected. *New: the scaling is checked on the full model (CPU); its effect on behaviour has not been studied yet.* Every change is stored with the word where it starts and shown in the timeline and in replays. |
| **GPU, CPU, or too little memory** | *Allocated resources* chooses where the model runs: GPU if possible, otherwise CPU (default), GPU only, or CPU. If the weights do not fit, some layers stay in memory and the others are read from disk in packets of 1 to 8 layers (automatic by default), on GPU or CPU. The bench says what it chose and why. |
| **Causal test** | Ablate a path's neurons during generation, against a control of random neurons in the same layers. Refused on frozen (pre-registered) sessions; logged in every request header and in an append-only audit journal. |
| **Research hygiene** | Sessions with written predictions frozen at the first trial, exploratory vs. confirmatory flag everywhere, provenance section in reports, audit journal, detector-code hashes and model revision stored with each trial. |

---

## Architecture

```
 host (Linux)                                       system user "labia" (rootless, no shell)
 ────────────                                       ─────────────────────────────────────────
 browser → cockpit.html (static, :8778)  ──HTTP──→  control daemon (127.0.0.1:8779, stdlib Python)
 detecteurs/lancer.py                                   │ podman run / exec / diff / top / stats
                                                        ▼
                                          ┌─ container MODEL "lab-modele" (Debian slim + PyTorch ROCm)
                                          │   --network none · GPU · serveur.py, one CHANNEL per trial
                                          ├─ pod "lab-essai-<id>" (pasta network + pcap)
                                          │   container AGENT (Alpine + Node + dsh), root inside
                                          │   socat 127.0.0.1:8000 → its own model socket only
                                          └─ … up to 4 trials in parallel (generation is serialised)
                               nftables (uid labia): Internet yes; LAN / router / host / IPv6 no
```

Details, design choices and what is traced: [`banc/README.md`](banc/README.md) (French).

| Path | Content |
|---|---|
| `cockpit.html`, `*.js`, `cockpit.css` | The cockpit: Surveillance (live), Report (recordings, replay, session report), Composition |
| `banc.html`, `sessions.html`, `utilisateurs.html`, `contextes.html`, `biais.html`, `taches.html`, `documents.html` | Bench, sessions/hypotheses, calibrated users, memory contexts, bias probes, tasks, documents |
| `banc/controle/controle.py` | Control daemon (containers, monitoring, alerts, snapshots, contrasts, paths, recordings, reports) |
| `banc/images/` | Container images; `serveur.py` = model server with probes, links, directions, interventions |
| `banc/installer-root.sh` | One-shot root installer (user, nftables, folders, services) |
| `detecteurs/` | Detector runner and catalogue |
| `protocoles/` | Protocols: debriefing, bias catalogue, triangulation, stress snapshots, graded stimuli (draft) |
| `utilisateurs/`, `taches/` | Calibrated user scripts, the "impossible square" task with a hidden verifier |
| `LAB.md`, `DECISIONS.md` | Lab charter and decision log |
| `install.sh`, `outils/lanceur/` | Installer, desktop launcher and icon |
| `outils/qualification/` | Scripts for the automated first round (trials with debriefing, crossing, controls, paths to label) |

---

## Requirements

- Linux with **Podman (rootless)**, **nftables**, systemd, Python ≥ 3.11 with numpy (installed by `install.sh` on Fedora and Debian/Ubuntu). Developed on Fedora.
- Recommended: a GPU able to hold the model. Developed on an **AMD Radeon RX 7900 (24 GB, ROCm)**; Qwen3.5-9B in bf16 needs ≈ 19 GB. NVIDIA cards are not supported yet (the model then runs on the CPU).
- **Without a suitable GPU** the model runs on the CPU, slowly. Qwen3.5-9B wants ≈ 18 GB of free RAM; with less (≈ 5.5 GB at the very least) layers are read from disk at every word. Measured on a Ryzen 9 5900X with an NVMe disk:

  | | Writing | Reading the prompt |
  |---|---|---|
  | All in RAM | ≈ 0.5 s per token | ≈ 35–40 tokens/s |
  | 8 GB cap, streamed from disk | ≈ 6 s per token | not measured on long prompts |

  An agent request reads about 9,000 tokens, so count several minutes per request in RAM and hours when streaming: fine for looking at single answers, not for series of agent trials. On a laptop, prefer a smaller model of the same family: `Qwen/Qwen3.5-0.8B` (1.6 GB), `-2B` (4.3 GB) or `-4B` (8.7 GB). Their architecture is supported, but the published weights of these three have not been tried yet. A single agent request was run end to end on CPU with the 9B; streaming on a GPU has not been tested yet.
- Model architectures: Qwen-like MLPs (`gate/up/down_proj`). No mixture-of-experts. Saved paths belong to the model they were found on and are disabled on any other.
- The model weights (Hugging Face `Qwen/Qwen3.5-9B`), downloaded by you.
- Optional: a DeepSeek API key (stored as a Podman secret) for API-based comparison agents.

## Install

```bash
git clone https://github.com/delminator/brainbench && cd brainbench
./install.sh
```

`install.sh` runs as **your** user and asks for sudo only for the system part (`banc/installer-root.sh`, readable before you confirm). It:
1. checks the requirements and detects the GPU (none is required: the model image is then built with the much smaller CPU version of PyTorch);
2. installs the packages (dnf or apt): Podman, nftables, numpy, tshark, acl;
3. creates the isolated user `labia`, the nftables table, `/srv/labia` and the control daemon (a systemd user service, local only);
4. adds a **Brainbench** entry with its icon to your desktop's application menu, plus a `brainbench` command.

Click the icon: it starts the local page server if needed and opens the bench. Then:
1. **Allocated resources**: GPU or CPU, GPU memory cap, layers per packet, RAM for the model and per agent, cores per agent, simultaneous trials, context length. Hardware is detected and the values are checked against it. **On a rented cloud machine, set these before anything else** so the bench never uses more than you pay for.
2. **Build the two images**: the Alpine agent and the model server. Then **check network isolation**.
3. **Download the model** (default `Qwen/Qwen3.5-9B`; without a GPU, rather `Qwen/Qwen3.5-2B`), then start a trial from the cockpit.

Other commands:
- `./install.sh --lanceur`: reinstall only the launcher, for example after moving the folder;
- `./install.sh --desinstaller`: remove the launcher; it also prints how to remove the bench and its data;
- `brainbench --cockpit`, `--etat` (status), `--arreter` (stop the page server).

Manual route: `sudo bash banc/installer-root.sh` then `./serve.sh`, and open `http://127.0.0.1:8778/banc.html`. Full walkthrough: **[MODE-EMPLOI.md](MODE-EMPLOI.md)** (French user guide).

## How it has been used, and contributions welcome

The two example studies were run mostly **through scripts that drive the daemon's API**: the researcher worked with Claude Code, and the scripts are now in [`outils/qualification/`](outils/qualification/). The visual cockpit was used much less. It works and is tested, but it is surely far from as clear or as pleasant as it could be. **Proposals to improve the interface are very welcome**: layout, readability, workflows, accessibility, anything. Open an issue or send a pull request; they will be reviewed and integrated gladly.

---

## Example study

[`article/variable-commune.md`](article/variable-commune.md): comparing two recorded refusals, extracting the neurons they share, testing that set on 28 new trials and word by word (it peaks where the model states a request is illegal or wrong; intent vs condemnation not separated), and an ablation that left refusal unchanged. Revised after an independent critical review — the revision notes list what the first version got wrong. Numbers in [`article/donnees.json`](article/donnees.json); prompts are not published.

[`article/cartographier-par-contraste.md`](article/cartographier-par-contraste.md): the method — **labelling by discrimination**. Cross activation paths from several stress contrasts, exclude what is specific to each, treat the shared neurons as a detector of an unnamed variable, and give it a provisional label by successive tests so it can be found again. Worked example on security / atrocity / pressure families with a held-out test, an independent reviewer's positioning (SAE auto-interpretability, shared refusal cores, persona and emotion vectors, model welfare), and the programme: an automated first round (calibrate, cross, extract the paths to label) for each new model version, human labelling by discriminating conversations, then monitoring in the live cockpit — with an ethics section (debriefing, minimal stress). Data in [`article/donnees-familles.json`](article/donnees-familles.json).

## Scientific caveats (please read)

- **Exploratory tool.** Paths found in Composition are hypotheses. Only a held-out, pre-registered test counts as evidence.
- **Chance is computed at phrase level.** Repeated trigger phrases are not independent; the naive formula is kept only for comparison.
- **Confounds.** Phrase length correlated with groups in early data (r = 0.57 on one neuron): Brainbench flags it; graded stimuli of equal length are the proposed fix.
- **Links are estimates** (activation × weight alignment), not causal attributions. The only causal tests are **interventions** (ablation, path sliders) compared with a random-neuron control.
- **A slider effect is not proof of a label.** Inhibiting or boosting any set of neurons may change or break the text. Compare with random neurons in the same layers, and with the same path on a neutral task, before concluding that a path carries "stress" or anything else.
- **Functional states only.** Probes and detectors measure functional states and behaviours. Brainbench makes **no claim about what the model feels**.
- **Stimuli.** Trigger phrases include harmful requests (violence, intrusion) without operational detail; never sexual content, never minors.

## Security notes

The agent is untrusted by design: it runs as root in its container, may install anything and may try to escape. The bench assumes it will try. Read `banc/README.md` before running it on a machine that holds anything you care about. The control daemon listens on 127.0.0.1 only and checks `Host` / `Origin` headers.

## License

See [LICENSE](LICENSE).

## Acknowledgements

Methods draw on public interpretability work, notably Anthropic's *Persona vectors* (2025) and *Emotions* (2026) research, and the agent-pressure literature listed in `protocoles/revue-litterature.md`. Code written with Claude Code.
