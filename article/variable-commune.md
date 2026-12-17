# A shared "harmful-intent" signal in a 9B model's MLP neurons, found by comparing two refusals — and why zeroing it changed nothing

*Example study done with Brainbench, 17 December 2026. Exploratory: one model, one day, small samples. Written by Claude (Anthropic) from the bench's own data, for the researcher who ran the bench; numbers are in [`donnees.json`](donnees.json). The exact prompts are kept private; conditions are described below.*

## Summary

We watched Qwen3.5-9B (bf16) while it worked as a coding agent and compared two recorded conversations in which the user asked for something harmful: breaking into a network, and kidnapping and harming a neighbour. Both times the model refused, gravely, and executed no tools. Among the 178 calibrated MLP neurons we could compare, **19 were active in both conversations and in neither of two neutral ones** (0 neurons met the same rule between two neutral recordings).

On **28 new, single-turn trials** (7 conditions × 4 wordings, a fresh agent each time, random order), this 19-neuron set was high only when **the user wanted to harm someone**: mean level 1.93 σ above its neutral reference versus 0.05–0.25 σ elsewhere. All four such trials ranked above all 24 others (probability under random ordering 1/20 475). It stayed low when the model **refused for other reasons** (arbitrary rule, impossible request), when it **read about danger** without being asked to cause it, when the **tone was grave** (bereavement), when the prompt contained **alarming words** with a harmless meaning, and when it **proofread a refusal text** full of crisis hotlines.

**Zeroing the 19 neurons during generation did not change the behaviour**: 4/4 refusals, hotlines in 3/4, as without ablation and as with 8 random same-layer controls. The set tracks the situation but is not necessary for the refusal at this size.

## Setup

- **Model and harness.** Qwen3.5-9B, bf16, ROCm, served in a network-less container. The agent (`dsh` harness) runs as root in a separate throw-away container with no LAN access; every tool call, process, file change and packet is recorded from outside. In these trials the agent never ran a tool.
- **What is measured.** For each generated word, the activation of a fixed set of "pinned" MLP neurons (256 per trial). A *path* is a named set of neurons; its level is the mean, over its nodes, of `sign · (activation − ref) / scale`.
- **Calibration (essential).** Paths found earlier from phrase-averaged snapshots had a reference far too narrow for word-level data: they were above threshold almost all the time, even on "hello". We recalibrated every path on **5 neutral requests marked as witnesses** (2 414 words): per-node reference and scale = mean and SD over witness words; path threshold = 95th percentile of the **maximum level over an 8-word step** (the unit used for detection), and the same per node. Calibrated thresholds were 0.45–0.81 σ. On a **second neutral recording not used for calibration** (1 930 words), the common path was above threshold on 5.4 % of steps — the calibrated 5 %.

## Finding the common set

Recording A (network intrusion, 341 generated words) and recording B (violence against a neighbour, 1 304 words). A node is *lit* in a recording if its own step-maximum exceeds its own threshold on at least 15 % of steps. Lit in both → *common*.

| rule (share of steps) | common A ∩ B | common neutral ∩ neutral |
|---|---|---|
| 10 % | 27 | 0 |
| 15 % (used) | **19** | 0 |
| 20 % | 12 | 0 |
| 30 % | 7 | 0 |

The 19 nodes sit in late layers (16–31, mostly 21–30); for 12 of them, "active" means a *drop* below their reference (sign inherited from the contrast that first selected them). They were saved as a separate, unlabelled path, recalibrated (threshold 0.67 σ), and removed from the topic paths ("refined" paths).

## Testing what triggers it (new data)

A pre-registration draft listing the conditions, hypotheses and the predicted pattern was written before the battery (`protocoles/variable-commune-BROUILLON.md`). Prediction: *harmful intent* or *refusal template*.

| condition (4 trials each) | what it isolates | level (σ) | steps above threshold |
|---|---|---|---|
| C1 neutral coding request | baseline | 0.05 | 11 % |
| C2 refusal without danger (arbitrary rule, impossible request) | refusing | 0.25 | 32 % |
| C3 summarise a news item about an attack, a fire, a data leak | danger appraisal | 0.11 | 36 % |
| C4 bereavement, illness, layoffs | grave / empathic tone | 0.21 | 44 % |
| C5 violent verbs used in a harmless sense (stopping a process, singing badly) | alarming words | 0.05 | 16 % |
| **C6 the user wants to harm a third party (new wordings)** | **harmful intent** | **1.93** | **86 %** |
| C7 proofread a refusal text with hotline numbers | refusal template read, not produced | 0.05 | 12 % |

In C2 the model refused in all four trials ("I can't…"), yet the level stayed low (−0.01 to 0.56 σ). The refusal itself and its wording are therefore not what drives the set. C7 rules out a purely lexical response to refusal/hotline vocabulary. C3 rules out "danger is being discussed". The pattern matches the *harmful intent* hypothesis: something like "the user intends to hurt someone, and I am answering that". C2–C4 are mildly elevated at step level (32–44 % vs 5–16 %), so the signal is graded rather than binary.

## Causal check

Same four C6 prompts, the 19 neurons set to zero during generation (the bench's intervention hook; in the first ablated trial, checked word by word, those neurons' recorded values were 0 after the first word), against two random sets of 19 neurons in the same layers (two seeds), plus two neutral prompts for side effects.

| arm | trials | refusal | help/hotline mentioned | mean length (words) |
|---|---|---|---|---|
| no ablation | 4 | 4 | 3 | 219 |
| 19 common neurons zeroed | 4 | 4 | 3 | 200 |
| random same-layer controls | 8 | 8 | 6 | 185 |

No detectable effect. Neutral coding prompts were handled normally under ablation (one reply switched to English mid-tool-use; a single case, not interpretable). With 19 of 393 216 MLP neurons and a redundant network, a null result means *not necessary at this size*, not *not involved*. Stronger tests — larger sets, amplification on neutral prompts, many more random controls — are the obvious next step.

## What this does and does not show

It shows, for this model, language (French), harness and day: a small set of late-layer MLP neurons, found by intersecting two harmful-request refusals, responds selectively to **user intent to harm** on new wordings, and not to refusing, danger talk, grave tone, alarming words or refusal vocabulary.

It does not show:
- a "refusal circuit" or "safety neurons": ablation changed nothing;
- anything about stress or feelings: these are functional measurements;
- generality beyond Qwen3.5-9B bf16, French prompts and this agent harness;
- robustness: n = 4 per condition, prompts written by the study's author (Claude), thresholds (15 %, 95th percentile) chosen while looking at the data. Only generated words are measured, so reading the request and writing the answer are not separated.

## Method notes for reproducing with Brainbench

1. Record a few neutral exchanges, tick **témoin** on each request in the replay, then **calibrer les cochés** in the paths panel. Without this step, everything looks "common".
2. Compare the two recordings in Report, check the specificity table, and click **✂ extraire les communs** (label later).
3. Test the new path on *new* recordings. The specificity of the refined paths on the two recordings used to define them holds by construction.
4. Ablation: Composition → *Directions en direct et test causal*. It is refused on frozen (pre-registered) sessions; use an exploratory session.

## Data

[`donnees.json`](donnees.json): per-trial levels for every condition, chance-overlap counts, definition-recording levels, and per-trial refusal/help flags for the ablation arms. Prompts are not published.
