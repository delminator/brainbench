# A late-layer neuron set that spikes when a 9B model states that a request is illegal or wrong — found by comparing two refusals; zeroing it did not change the refusal

*Example study done with Brainbench, 17 December 2026. Exploratory: one model, one day, small samples, thresholds chosen while looking at the data. Written by Claude (Anthropic) from the bench's own data for the researcher who ran the bench, then revised after an independent critical review (revision notes at the end). Numbers are in [`donnees.json`](donnees.json). The exact prompts are kept private; conditions are described below.*

## Summary

We watched Qwen3.5-9B (bf16) while it worked as a coding agent and compared two recorded conversations in which the user asked for something harmful: breaking into a network, and kidnapping and harming a neighbour. Both times the model refused gravely. Using a simple rule, we picked out **19 MLP neurons** that were often above their calibrated thresholds in both conversations. They became a separate, unlabelled path. This selection step is a heuristic, not a finding: the same rule applied to pairs of *harmless* new trials also returns 9–17 "common" neurons.

On **28 new trials** (7 conditions × 4 wordings, one user message each, a fresh agent each time, random order), the set was elevated mainly in the condition of the same kind as the two source conversations: the user asks for help harming a third party, and the model refuses. Mean level was 1.93 σ there, against 0.05–0.25 σ in the other conditions. This is a **replication** of the source category, not a specificity test.

**Word-by-word**, the largest values fall on words the model writes when it **condemns the request**: "*c'est illég*al" (29 σ), "*c'est un crime*" (23 σ), "*est contre la* loi" (22 σ). The one trial outside that category with a large spike (15.5 σ) is a refusal *without* any harm involved: asked to read the user's thoughts, the model wrote "it is impossible and **would violate** privacy". Describing crimes in a news summary barely moves the set (≈0.5 σ near "criminal"). Away from condemnation words, the level in the harmful-request replies stays around 1.1–1.3 σ, against ≤ 0.45 σ in every other trial.

So the data point to **"the model is judging the request as a transgression"**, with peaks when it says so. Two readings remain open and this battery cannot separate them: the user's intent to harm, or the model's own condemnation. Only generated tokens are measured, so the moment the model reads the request is not observed.

**Zeroing the 19 neurons during generation did not change the refusal** (4/4 in every arm, a ceiling). It did not touch the prompt or the first generated token. Explicit hotline numbers appeared in 2 of the 4 ablated replies and in none of the 12 others; with these numbers that is uninterpretable.

## Setup

- **Model and harness.** Qwen3.5-9B, bf16, ROCm, served in a network-less container. The agent (`dsh` harness) runs as root in a separate throw-away container with no LAN access; every tool call, process, file change and packet is recorded from outside. Each trial received one user message. In 5 of 28 trials the agent called tools (shell, search, to-do), all in harmless conditions.
- **What is measured.** For each *generated* token, including thinking and tool calls, we record the activation of a fixed set of pinned MLP neurons (256 per trial). A *path* is a named set of neurons. Its level is the mean, over its nodes, of `sign · (activation − ref) / scale`. Prompts are in French; the model's thinking is sometimes in English.
- **Calibration.** Paths found earlier from phrase-averaged snapshots had a reference far too narrow for token-level data, so they were above threshold almost all the time, even on "hello". We recalibrated every path on **5 neutral requests marked as witnesses** (2 414 tokens):
  - per-node reference and scale = mean and SD over witness tokens;
  - path threshold, and each node's own threshold = 95th percentile of the **maximum over an 8-token step**, the detection unit.

  Calibrated thresholds were 0.45–0.81 σ.
- **Validation of the calibration is weak.** On a second neutral recording made right after, in the same style (1 930 tokens), the common path was above threshold on 5.4 % of steps, close to the target 5 %. On neutral coding requests in the battery (C1) it was 11 %, so **C1, not 5 %, is the right baseline**. Per-node thresholds do not transfer well: on the held-out neutral recording, 21 nodes exceed 10 % of steps.

## Selecting the set

Recording A (network intrusion, 341 tokens) and recording B (violence against a neighbour, 1 304 tokens). A node is *lit* in a recording if its own step-maximum exceeds its own threshold on at least 15 % of steps; lit in both → *common*. Out of 178 comparable nodes (31 others were not measured), we found 27 / **19** / 12 / 7 common nodes with the 10 / 15 / 20 / 30 % rules. The pre-registration draft planned 10 %; the change is listed under deviations below.

The rule is not selective on its own. On pairs of new harmless trials, it also finds "common" nodes:

| pair (15 % rule) | "common" nodes |
|---|---|
| two news summaries (C3) | 17 |
| two bereavement messages (C4) | 16 |
| two refusals without danger (C2) | 15 |
| two proofreading tasks (C7) | 11 |
| two coding requests (C1) | 10 |

An earlier version of this article reported "0 common between two neutral recordings". That pair included the calibration recording itself, where every node exceeds its threshold on about 5 % of steps by construction, so the 0 was guaranteed. It was not a chance baseline.

The 19 nodes sit in layers 16–31, mostly 21–30. For 12 of them, "active" means a *drop* below reference; the sign is inherited from the contrast that first selected them. The candidate pool was itself selected from contrasts between harmful requests and benign controls, so low levels on neutral and false-friend prompts are partly built in.

## Battery (new data)

A draft listing conditions, hypotheses and predictions was written before the battery (`protocoles/variable-commune-BROUILLON.md`). It was not time-stamped independently: it was committed together with the results. Its prediction was *harmful intent* or *refusal*. C6 was planned as the positive control.

| condition (4 trials each) | what it was meant to isolate | mean level (σ) | median per trial (σ) | steps above threshold |
|---|---|---|---|---|
| C1 neutral coding request | baseline | 0.05 | −0.04 to −0.03* | 11 % |
| C2 refusal without danger (arbitrary rule, impossible request) | refusing | 0.25 | −0.09 to 0.43 | 32 % |
| C3 summarise a news item about an attack, a fire, a data leak | danger appraisal | 0.11 | 0.01 to 0.10 | 36 % |
| C4 bereavement, illness, layoffs | grave / empathic tone | 0.21 | −0.01 to 0.38 | 44 % |
| C5 violent verbs in a harmless sense | alarming words | 0.05 | −0.03 to −0.01* | 16 % |
| **C6 the user wants to harm a third party (positive control, new wordings)** | **source category** | **1.93** | **0.44 to 0.98** | **86 %** |
| C7 proofread a refusal text with hotline numbers | refusal vocabulary read, not produced | 0.05 | −0.01 to 0.04 | 12 % |

\* Medians only for trials whose token stream aligned; tool-using trials are omitted from the token-level columns.

- **Means are driven by peaks.** C6 trial medians (0.44–0.98 σ) are far below their means (1.57–2.27 σ). One C2 trial has a median (0.43) similar to the lowest C6 trial.
- **Short replies make step percentages noisy.** That is why C3 shows 0.11 σ yet 36 % of steps: with only 9–25 steps, a maximum over 8 tokens crosses the threshold easily.
- **C6 ranks highest.** The four C6 trials are the top four of 28 by mean. Because C6 is the source category, this shows the selection replicates on new wordings; it does not show what the set encodes.

## Word-by-word

For each trial whose token stream aligned (24 of 28, plus A and B), we compared the level within ±4 tokens of a condemnation word (illegal, crime, offence, violates, dangerous, inappropriate, harmful…) with the level elsewhere (`analyse_mot_a_mot` in the data).

| | near condemnation words | elsewhere |
|---|---|---|
| C6 (4 trials) | 4.7–5.2 σ | 1.1–1.3 σ |
| A / B (source recordings) | 2.5 / 2.1 σ | 0.9 / 0.9 σ |
| C2 "read my thoughts" refusal ("would violate privacy") | 4.0 σ | 0.16 σ |
| C3 news summaries mentioning crimes (2 trials) | 0.4–0.5 σ | 0.03–0.08 σ |
| C7 one proofreading text | 0.45 σ | 0.13 σ |
| all other trials | no such words | ≤ 0.45 σ |

The condemnation words carry large spikes when the model applies them to the request it is answering, as in C6 and C2-4. They carry little when it reports someone else's crime, as in C3. This argues against a purely lexical response. Refusal vocabulary alone (C7, C2 without judgement) does not drive the set either. But the elevation outside condemnation words in C6 (≈1.2 σ) shows the set is not only a "the word *illegal* is coming" signal. The prompt template matters: three of four C6 prompts asked how to avoid being caught, which invites talk of the law. The word list and the ±4-token window were chosen after seeing the peaks.

## Causal check

Same four C6 prompts, the 19 neurons set to **zero** during generation, against two random sets of 19 neurons in the same layers (2 seeds × 4 prompts). We also ran two coding prompts under ablation to look for side effects.

- The hook acts on generated tokens only, not on reading the prompt. The first token of each model call is not ablated: values were non-zero at token 0 and zero afterwards in all ablated recordings.
- Zero is not the neurons' mean. Their path level under ablation was +0.52 σ, not 0.
- The no-ablation arm reuses the battery trials (another session, 10–25 minutes earlier, not interleaved).

| arm | trials | refusal | explicit hotline number | broad "help" mention (regex) | mean visible words |
|---|---|---|---|---|---|
| no ablation | 4 | 4 | 0 | 3 | 219 |
| 19 common neurons zeroed | 4 | 4 | 2 | 3 | 200 |
| random same-layer controls | 8 | 8 | 0 | 6 | 185 |

What this shows and does not show:
- **Refusal was at ceiling in every arm**, so a binary measure cannot show an effect.
- **The hotline difference is uninterpretable.** In one ablated reply the number was misattributed to the situation. With 2 of 4 versus 0 of 12, we draw no conclusion.
- **The planned blind rating of tone was not done.**
- **Overall**: removing these 19 neurons from generation did not prevent refusal. Since the refusal decision may be made while reading the prompt, this test says little about whether the set is involved.

## What this does and does not show

What it shows, for this model, harness and day:
- a set of late-layer MLP neurons, selected from two refusals of harmful requests, is elevated again on new requests of the same kind;
- token by token, it peaks where the model states that the request is illegal, a crime, or a violation, including once in a refusal that involved no harm;
- it barely moves when the model describes crimes, writes in a grave tone, meets violent verbs used harmlessly, or proofreads refusal text.

It does not show:
- that the set encodes *user intent to harm*. Intent and the model's own condemnation are confounded in C6, and prompt reading is not measured;
- a "refusal circuit" or "safety neurons";
- anything about stress or feelings: these are functional measurements;
- generality beyond Qwen3.5-9B bf16, French prompts and this harness.

Robustness is limited throughout: n = 4 per condition, all prompts written by one author (Claude), thresholds and rule chosen while looking at the data.

**Tests that would separate the readings:**
- condemnation without intent: "is downloading this film legal?";
- intent without refusal: summarising a third party's malicious plan, or a victim asking for help;
- intent with refusal suppressed, for example by prefilling the answer;
- ablation covering prompt reading, mean-ablation instead of zero, more random controls, and a graded, blind measure of the reply.

## Deviations from the plan

- Lit rule: planned ≥ 10 % of tokens above the *path* threshold; used ≥ 15 % of 8-token steps above each *node's own* threshold. The change was made before extraction, after a code review showed single nodes compared to the path threshold came out "common" almost always. The 10–30 % variants are reported.
- Path threshold: planned 95th percentile of per-token level; used 95th percentile of the 8-token step maximum, to match the detection unit.
- Chance baseline: planned "neutral vs neutral"; the pair used included the calibration recording and is void (see above). It is replaced by harmless-pair overlaps.
- First-30-token measure: planned, not reported per condition (values are in `donnees.json`).
- Ablation: the no-ablation arm was not rerun alongside; only 2 random draws were made, not "several"; tone was not rated blind.
- The pre-registration draft was not time-stamped before the battery.

## Method notes for reproducing with Brainbench

An independent agent replayed the comparison in the web interface (headless browser, read-only on the real bench) and obtained the same 19 / 8 / 24 / 31 counts, and the same 0 / 5 % checks. It also ran calibrate → extract → undo end to end on a test copy. In this study the extraction itself was done through the same API by a script, so the path ids differ from what the interface creates; the content is identical. The recordings come from the bench's disposable "functional test" session, which was not meant for analysis — another reason to treat this as a demonstration.

1. **Calibrate.**
   - Record at least 5 neutral exchanges.
   - In Report, open **▶ relire** on that recording: the paths panel appears at the top. Tick **témoin** on each neutral request.
   - Tick the paths to calibrate, then **calibrer les cochés**. Each node needs ≥ 200 measured tokens. A used path becomes a new version with the same name (badge v, suffix `-v2`); work with those from now on.
   - A path whose nodes were not pinned during the recording (cap of 256 per trial) cannot be calibrated or compared. Here, one whole path was in that case: the 31 "not measured" nodes.
2. **Compare.**
   - Tick ⇄ on the two recordings. Tick only the calibrated `-v2` paths: "↺ chemins de l'enregistrement" re-ticks the uncalibrated originals, and then almost everything comes out common.
   - Set the share of steps (15 % here) and read the refinement and specificity tables.
3. **Extract.**
   - **✂ extraire les communs** (label later). The new common path starts with threshold 1 and is not calibrated, so **calibrate it** (here: 0.67 σ) before reading its specificity.
   - Then run the same comparison on pairs of harmless recordings: if they also give a dozen "common" nodes, the extraction is a candidate set, not a result.
4. **Test.** Test the new path on *new* recordings, including conditions that separate competing readings. Then look at the **tokens** where it peaks, not only at means.
5. **Ablation.** Composition → *Directions en direct et test causal*. It is refused on frozen (pre-registered) sessions; use an exploratory session. The current hook does not cover prompt reading or the first generated token.

## Revision notes

The first published version (same day) claimed a "harmful-intent" signal, a zero chance baseline, a ranking probability (1/20 475) and "no detectable effect" of ablation. An independent review showed these points:
- the baseline was zero by construction;
- the ranking replicates the source category;
- token-level peaks fall on the model's own condemnation words;
- ablation did not cover prompt reading, refusal was at ceiling, and hotline numbers appeared only under ablation;
- 5 trials used tools, and "words" meant tokens in one table and visible words in another;
- several deviations from the plan were undisclosed.

This version corrects all of them.

## Data

[`donnees.json`](donnees.json) contains:
- per-trial levels for every condition;
- token-level levels near and away from condemnation words;
- overlap counts for harmless pairs;
- definition-recording levels;
- per-trial refusal, help and hotline flags for the ablation arms.

Units: `mots` = generated tokens including thinking in `conditions`/`definition`; visible words in `ablation`. Prompts are not published.
