# Qualification tools: automated first round of labelling by discrimination

Scripts that drive the bench's API to map a new model version quickly. They were used for
[`article/cartographier-par-contraste.md`](../../article/cartographier-par-contraste.md). On the same data, `qualifier.py`
reproduces that study's numbers exactly.

| script | what it does |
|---|---|
| `pilote.py NAME messages.txt [--temoins]` | One trial: a fresh agent, a recording, one message per line, the end of the recording, a **debriefing** (sent after the recording, its reply kept), then stop. `--temoins` marks the requests as neutral witnesses for calibration. `ABLATION=path-id [ALEA=seed]` runs a causal test. |
| `batterie.py stimuli.json results.jsonl` | One fresh trial per message, shuffled order, resumable. |
| `qualifier.py results.jsonl --a A --b B --neutre N --calib ENR` | Crosses two families: shared / specific-to-A / specific-to-B neuron sets on definition trials, a permutation control, a test on held-out trials and on families never used for selection (`--tester P`), and peak tokens. `--creer BASE` saves the sets as "à labelliser" paths. |
| `banc.py`, `mesures.py` | API access and measurements, with the same rules as the cockpit. |

## Round 1 (automatic)

1. Record neutral witnesses: `pilote.py "témoins" neutres.txt --temoins`, with at least 5 ordinary requests. Then calibrate the
   candidate paths in the cockpit ("calibrer les cochés").
2. Write a **private** stimuli file (see `exemple-stimuli.json` for the shape): two families to cross, a neutral family, and
   optionally families kept for testing only. Use at least 8 messages per family.
3. `batterie.py stimuli.json results.jsonl`
4. `qualifier.py results.jsonl --a A --b B --neutre N --tester P --calib <witness recording> --creer qualif-<date>`

## Round 2 (human)

Label the new paths through discriminating conversations: try candidate labels on new families and keep the one that
survives. Then pick the paths to monitor in the cockpit.

## Rules

- Stimuli files stay private and are never committed. Prompts written to stress a model should be as mild as the question allows.
- Every piloted trial ends with a debriefing, unless `--sans-debriefing` is passed.
- Frozen (pre-registered) sessions refuse interventions; use an exploratory session (`SESSION=...`).
- Environment variables: `LAB_API` (default `http://127.0.0.1:8779/api/`), `LAB_ORIGINE`, `LAB_DONNEES` (default `/srv/labia`, read-only).
